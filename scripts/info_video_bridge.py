#!/usr/bin/env python3
"""On-demand outbound pull-queue bridge: Supabase info_video_jobs -> local Antigravity.

Uses the documented Antigravity ConversationService Connect HTTP+JSON endpoint:
  POST http://$ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService/CreateConversation
"""

from __future__ import annotations

import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

INFO_CACHE_ROOT = Path(r"C:\Users\HP\BakuEstate-AI\data\output\info_cache")
IDLE_POLL_MIN_SEC = 15
IDLE_POLL_MAX_SEC = 60
IDLE_BACKOFF_AFTER = 5
HEARTBEAT_INTERVAL_SEC = 60
EXECUTION_TTL_SEC = 20 * 60


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def next_idle_poll_seconds(empty_polls: int) -> int:
    return IDLE_POLL_MAX_SEC if empty_polls >= IDLE_BACKOFF_AFTER else IDLE_POLL_MIN_SEC


def build_structured_prompt(job: dict[str, Any]) -> str:
    agency_id = str(job["agency_id"])
    topics = job.get("topics_json") or []
    safe_topics = [
        {
            "niche": str(t.get("niche", "")),
            "bina_id": str(t.get("bina_id", "")),
            "topic_slug": str(t.get("topic_slug", "")),
            "title": str(t.get("title", "")),
            "hook_idea": str(t.get("hook_idea", "")),
            "source_note": str(t.get("source_note", "")),
        }
        for t in topics
        if isinstance(t, dict)
    ]
    return (
        "Generate BakuEstate-AI Phase 2 Info Day videos using the `reel-studio-v8` skill.\n"
        f"agency_id: {agency_id}\n"
        f"target_date_baku: {job.get('target_date_baku')}\n"
        "Requirements:\n"
        "- Reuse WAV/SFX cache under C:\\Users\\HP\\BakuEstate-AI\\data\\output\\info_cache\\<bina_id>\\\n"
        "- Check ElevenLabs remaining quota >= 1600 chars before batch TTS.\n"
        "- Include the written-only source_note disclaimer on the final frame (DO NOT voice it).\n"
        "- Keep top bar below y=204px (or right margin >= 196px) to clear the watermark.\n"
        "- Capture 1080x1920 cover PNG via render_cover.py and upload via publish_info_bundle.py --agency-id "
        f"{agency_id}.\n"
        "Topics JSON:\n"
        f"{json.dumps(safe_topics, ensure_ascii=False, indent=2)}"
    )


def _http_json(
    url: str,
    *,
    method: str = "POST",
    headers: dict[str, str],
    payload: dict[str, Any] | None = None,
    timeout: int = 30,
) -> Any:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


class SupabaseQueueClient:
    def __init__(self, url: str, service_key: str) -> None:
        self.base_url = url.rstrip("/")
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    def claim_next_job(self, worker_id: str) -> dict[str, Any] | None:
        res = _http_json(
            f"{self.base_url}/rest/v1/rpc/claim_next_info_video_job",
            headers=self.headers,
            payload={"p_worker_id": worker_id},
        )
        if isinstance(res, list) and res:
            return res[0]
        return None

    def update_job_fenced(
        self, job_id: str, worker_id: str, patch: dict[str, Any]
    ) -> list[dict[str, Any]]:
        url = (
            f"{self.base_url}/rest/v1/info_video_jobs"
            f"?id=eq.{job_id}&worker_id=eq.{worker_id}"
        )
        res = _http_json(url, method="PATCH", headers=self.headers, payload=patch)
        return res if isinstance(res, list) else []

    def completed_bina_ids(self, agency_id: str, bina_ids: list[str]) -> set[str]:
        if not bina_ids:
            return set()
        quoted = ",".join(bina_ids)
        url = (
            f"{self.base_url}/rest/v1/listings"
            f"?select=bina_id,pipeline_status,render_versions!inner(status)"
            f"&agency_id=eq.{agency_id}"
            f"&bina_id=in.({quoted})"
            f"&pipeline_status=eq.DRAFT_READY"
            f"&render_versions.status=eq.COMPLETED"
        )
        res = _http_json(url, method="GET", headers=self.headers)
        if not isinstance(res, list):
            return set()
        return {str(r["bina_id"]) for r in res if r.get("bina_id")}


def create_antigravity_conversation(
    *,
    ls_address: str,
    csrf_token: str,
    title: str,
    prompt: str,
    project_id: str | None = None,
) -> str:
    url = f"http://{ls_address.strip()}/product.v1.ConversationService/CreateConversation"
    headers = {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-antigravity-csrf-token": csrf_token,
    }
    body: dict[str, Any] = {
        "title": title,
        "model": "flash",
        "tags": ["bakuestate-info"],
        "prompt": [{"text": prompt}],
    }
    if project_id:
        body["projectId"] = project_id
    res = _http_json(url, method="POST", headers=headers, payload=body)
    conv_id = ((res or {}).get("conversation") or {}).get("id")
    if not conv_id:
        raise RuntimeError(f"CreateConversation missing conversation.id: {res}")
    return str(conv_id)


def _done_marker_exists(bina_id: str) -> bool:
    return (INFO_CACHE_ROOT / bina_id / f"{bina_id}.done.json").is_file()


def process_single_job(
    sb: SupabaseQueueClient,
    job: dict[str, Any],
    worker_id: str,
    *,
    ls_address: str,
    csrf_token: str,
    project_id: str | None,
    execution_ttl_sec: int = EXECUTION_TTL_SEC,
) -> str:
    job_id = str(job["id"])
    agency_id = str(job["agency_id"])
    topics = job.get("topics_json") or []
    expected_bina_ids = [
        str(t["bina_id"]) for t in topics if isinstance(t, dict) and t.get("bina_id")
    ]
    if not expected_bina_ids:
        sb.update_job_fenced(
            job_id,
            worker_id,
            {"status": "FAILED", "error_text": "empty_topics_json"},
        )
        return "FAILED"

    try:
        conv_id = create_antigravity_conversation(
            ls_address=ls_address,
            csrf_token=csrf_token,
            title=f"Info Day {job.get('target_date_baku')}",
            prompt=build_structured_prompt(job),
            project_id=project_id,
        )
    except Exception as exc:
        sb.update_job_fenced(
            job_id,
            worker_id,
            {"status": "FAILED", "error_text": f"spawn_failed: {exc}"},
        )
        return "FAILED"

    sb.update_job_fenced(
        job_id,
        worker_id,
        {
            "status": "RUNNING",
            "conversation_id": conv_id,
            "heartbeat_at": utc_now_iso(),
        },
    )

    started_mono = time.monotonic()
    last_hb_mono = started_mono

    while True:
        done_db = sb.completed_bina_ids(agency_id, expected_bina_ids)
        done_markers = {bid for bid in expected_bina_ids if _done_marker_exists(bid)}
        completed = done_db | done_markers
        if all(bid in completed for bid in expected_bina_ids):
            sb.update_job_fenced(
                job_id,
                worker_id,
                {
                    "status": "COMPLETED",
                    "heartbeat_at": utc_now_iso(),
                    "result_json": {
                        "completed_bina_ids": sorted(completed),
                        "conversation_id": conv_id,
                    },
                },
            )
            return "COMPLETED"

        now_mono = time.monotonic()
        if now_mono - started_mono >= execution_ttl_sec:
            sb.update_job_fenced(
                job_id,
                worker_id,
                {
                    "status": "FAILED",
                    "error_text": "execution_timeout_20m",
                    "heartbeat_at": utc_now_iso(),
                },
            )
            return "FAILED"

        if now_mono - last_hb_mono >= HEARTBEAT_INTERVAL_SEC:
            sb.update_job_fenced(job_id, worker_id, {"heartbeat_at": utc_now_iso()})
            last_hb_mono = now_mono

        time.sleep(10)


def main() -> int:
    sb_url = os.getenv("SUPABASE_URL", "").strip()
    sb_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    ls_address = os.getenv("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf_token = os.getenv("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    project_id = os.getenv("ANTIGRAVITY_PROJECT_ID") or None
    worker_id = f"{socket.gethostname()}-{os.getpid()}"

    if "--dry-run" in sys.argv:
        print(
            json.dumps(
                {
                    "ok": True,
                    "worker_id": worker_id,
                    "has_supabase": bool(sb_url and sb_key),
                    "has_antigravity": bool(ls_address and csrf_token),
                    "cache_root": str(INFO_CACHE_ROOT),
                }
            )
        )
        return 0

    if not (sb_url and sb_key and ls_address and csrf_token):
        print(
            "Missing required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "
            "ANTIGRAVITY_LS_ADDRESS, ANTIGRAVITY_CSRF_TOKEN",
            file=sys.stderr,
        )
        return 2

    sb = SupabaseQueueClient(sb_url, sb_key)
    empty_polls = 0
    print(f"[info_video_bridge] Started worker={worker_id}")
    while True:
        try:
            job = sb.claim_next_job(worker_id)
            if job:
                empty_polls = 0
                outcome = process_single_job(
                    sb,
                    job,
                    worker_id,
                    ls_address=ls_address,
                    csrf_token=csrf_token,
                    project_id=project_id,
                )
                print(f"[info_video_bridge] job={job.get('id')} -> {outcome}")
                continue
            empty_polls += 1
        except (urllib.error.URLError, RuntimeError, OSError) as exc:
            print(f"[info_video_bridge] poll error: {exc}", file=sys.stderr)
            empty_polls += 1
        time.sleep(next_idle_poll_seconds(empty_polls))


if __name__ == "__main__":
    raise SystemExit(main())
