#!/usr/bin/env python3
"""On-demand outbound pull-queue bridge: Supabase info_video_jobs -> local Antigravity.

Uses the documented Antigravity ConversationService Connect HTTP+JSON endpoint:
  POST http://$ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService/CreateConversation
"""

from __future__ import annotations

import json
import logging
import os
import socket
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

INFO_CACHE_ROOT = Path(r"C:\Users\HP\BakuEstate-AI\data\output\info_cache")
IDLE_POLL_MIN_SEC = 15
IDLE_POLL_MAX_SEC = 60
IDLE_BACKOFF_AFTER = 5
HEARTBEAT_INTERVAL_SEC = 60
EXECUTION_TTL_SEC = 20 * 60
STAGE_STALL_TIMEOUTS_SEC: dict[str, int] = {
    "REF_EXTRACT": 5 * 60,
    "UPLOAD": 5 * 60,
    "TTS": 10 * 60,
    "RENDER": 10 * 60,
    "QA": 10 * 60,
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def next_idle_poll_seconds(empty_polls: int) -> int:
    return IDLE_POLL_MAX_SEC if empty_polls >= IDLE_BACKOFF_AFTER else IDLE_POLL_MIN_SEC


def compute_execution_ttl(variant_count: int) -> int:
    return max(1200, max(1, int(variant_count)) * 720)


def _is_v2_contract(contract_version: Any) -> bool:
    raw = str(contract_version or "1.0").strip()
    parts = raw.split(".")
    try:
        major = int(parts[0])
        minor = int(parts[1]) if len(parts) > 1 else 0
    except ValueError:
        return False
    return (major, minor) >= (2, 0)


def check_stage_stall(
    stage: str | None,
    stage_updated_at: str | datetime | None,
    now: datetime | None = None,
) -> bool:
    if not stage or not stage_updated_at:
        return False
    limit = STAGE_STALL_TIMEOUTS_SEC.get(str(stage).upper())
    if limit is None:
        return False
    if isinstance(stage_updated_at, datetime):
        updated_dt = stage_updated_at
    else:
        raw = str(stage_updated_at).strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        try:
            updated_dt = datetime.fromisoformat(raw)
        except ValueError:
            return False
    if updated_dt.tzinfo is None:
        updated_dt = updated_dt.replace(tzinfo=timezone.utc)
    now_dt = now if now is not None else datetime.now(timezone.utc)
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=timezone.utc)
    return (now_dt - updated_dt).total_seconds() >= limit


def build_structured_prompt(job: dict[str, Any]) -> str:
    agency_id = str(job["agency_id"])
    contract_version = str(job.get("contract_version") or "1.0")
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
    if _is_v2_contract(contract_version):
        expected_variants = job.get("expected_variants_json") or []
        variant_count = max(1, len(expected_variants) or len(safe_topics))
        min_quota = max(1600, variant_count * 600)
        assigned_skills = sorted(
            {
                str(
                    v.get("skill_name")
                    or v.get("renderer_version")
                    or (v.get("creative_brief") or {}).get("skill_name")
                    or "reel-studio-v8"
                )
                for v in expected_variants
                if isinstance(v, dict)
            }
            or {"reel-studio-v8"}
        )
        skills_str = ", ".join(f"`{s}`" for s in assigned_skills)
        return (
            f"Generate BakuEstate-AI Phase 2 Info Day videos using the assigned style skill(s): {skills_str}.\n"
            f"contract_version: {contract_version}\n"
            f"job_id: {job.get('id')}\n"
            f"agency_id: {agency_id}\n"
            f"target_date_baku: {job.get('target_date_baku')}\n"
            "Requirements:\n"
            "- MULTI-STYLE ROUTING: For EACH item in Expected Variants JSON, read and follow its exact assigned `skill_name` / `renderer_version` (`reel-studio-v8`, `diorama-doc-25d`, or future registered style).\n"
            "- STRICT STYLE LOCK: Preserve the core visual language of the assigned skill. NEVER invent a different video style. Apply ONLY the bounded `creative_brief` parameters (`format_blueprint`, `hook_archetype`, `pacing_bucket`, `cta_style`, `scene_count_target`, `motion_profile`, `caption_style`, `tts_speed`, `script_angle`, `cta_prompt`).\n"
            "- PARALLEL PER-VIDEO PROGRESS: Videos run independently in parallel. Update `public.info_video_jobs.variant_stages_json` per `bina_id` (`{\"<bina_id>\": {\"stage\": \"TTS|RENDER|QA|UPLOAD|COMPLETED|FAILED\", \"updated_at\": \"<ISO>\", \"note\": \"<short az note>\"}}`) and keep top-level `stage`/`stage_updated_at` updated so each card on `/info-videos` shows its own true live state.\n"
            "- AUTONOMOUS SCRIPTING: Write the complete Azerbaijani voiceover script yourself to match the topic + `script_angle` + `hook_archetype` + `cta_prompt`.\n"
            "- Reuse WAV/SFX cache under C:\\Users\\HP\\BakuEstate-AI\\data\\output\\info_cache\\<bina_id>\\<platform_variant>\\\n"
            f"- Check ElevenLabs remaining quota >= {min_quota} chars before batch TTS (variant_count={variant_count}).\n"
            "- Run deterministic QA via critic_gate.py (--mode pre and --mode post); max 2 repair retries before BASELINE_FALLBACK.\n"
            "- Include the written-only source_note disclaimer on the final frame (DO NOT voice it).\n"
            "- Keep top bar below y=204px (or right margin >= 196px) to clear the watermark.\n"
            "- Upload via publish_info_bundle.py --agency-id "
            f"{agency_id} --variant-key <SHARED|INSTAGRAM_REELS|TIKTOK> --genome-json <path> --qa-report <path> "
            f"--variant-count {variant_count} (include `renderer_version` and `genome_id` from Expected Variants JSON).\n"
            "Expected Variants JSON:\n"
            f"{json.dumps(expected_variants, ensure_ascii=False, indent=2)}\n"
            "Topics JSON:\n"
            f"{json.dumps(safe_topics, ensure_ascii=False, indent=2)}"
        )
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

    def completed_variants(
        self, agency_id: str, expected_variants: list[dict[str, Any]]
    ) -> set[tuple[str, str, str]]:
        bina_ids = sorted(
            {str(v["bina_id"]) for v in expected_variants if isinstance(v, dict) and v.get("bina_id")}
        )
        if not bina_ids:
            return set()
        quoted = ",".join(bina_ids)
        url = (
            f"{self.base_url}/rest/v1/render_versions"
            f"?select=genome_id,platform_variant,status,listings!inner(bina_id,agency_id)"
            f"&listings.agency_id=eq.{agency_id}"
            f"&listings.bina_id=in.({quoted})"
            f"&status=eq.COMPLETED"
        )
        res = _http_json(url, method="GET", headers=self.headers)
        if not isinstance(res, list):
            return set()
        done: set[tuple[str, str, str]] = set()
        for row in res:
            listing = row.get("listings") or {}
            bina_id = listing.get("bina_id")
            variant = row.get("platform_variant") or "SHARED"
            genome_id = row.get("genome_id") or ""
            if bina_id:
                done.add((str(bina_id), str(variant), str(genome_id)))
        return done

    def get_job_stage(self, job_id: str) -> tuple[str | None, str | None]:
        url = (
            f"{self.base_url}/rest/v1/info_video_jobs"
            f"?id=eq.{job_id}&select=stage,stage_updated_at&limit=1"
        )
        res = _http_json(url, method="GET", headers=self.headers)
        if isinstance(res, list) and res:
            return res[0].get("stage"), res[0].get("stage_updated_at")
        return None, None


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


def _detect_single_variant_stage(
    bina_id: str,
    platform_variant: str,
    *,
    is_db_completed: bool,
    scratch_root: Path | None = None,
) -> tuple[str, str]:
    """Deterministically infer real pipeline stage from DB + disk artifacts (zero LLM reliance)."""
    if is_db_completed:
        return "COMPLETED", "Yükləndi və hazırdır"
    var_dir = INFO_CACHE_ROOT / bina_id / platform_variant
    if var_dir.is_dir():
        if any(var_dir.glob("*.watermarked.mp4")) or any(var_dir.glob("*.done.json")):
            return "UPLOAD", "Su nişanlı video hazırdır · yüklənir"
        if (var_dir / "qa_report.json").is_file():
            return "QA", "QA hesabatı yoxlanılır"
        if (var_dir / f"{bina_id}.raw.mp4").is_file():
            try:
                mb = (var_dir / f"{bina_id}.raw.mp4").stat().st_size / (1024 * 1024)
                return "RENDER", f"Render hazırdır ({mb:.1f} MB)"
            except OSError:
                return "RENDER", "Render edilir"
        if (var_dir / "el" / "full_single.wav").is_file() or (var_dir / "align.json").is_file():
            return "TTS", "Səs və sinxronizasiya hazırdır"
    if scratch_root and scratch_root.is_dir():
        idx_part = bina_id.rsplit("-", 1)[-1]
        cand_dir = scratch_root / f"info_{idx_part}_build"
        if cand_dir.is_dir():
            if any(cand_dir.glob("qa_*sheet*.jpg")):
                return "QA", "Vizual QA kadrları yoxlanılır"
            if any(cand_dir.glob("*.raw.mp4")) or any(cand_dir.glob("chunk_*.mp4")):
                return "RENDER", "Video kadrları render olunur"
            if (cand_dir / "audio.wav").is_file() or (cand_dir / "audio_raw.wav").is_file():
                return "TTS", "Ssenari və səs hazırdır"
    return "QUEUED", "Hazırlıq başlayır"


def _compute_variant_stages(
    expected_variants: list[dict[str, Any]],
    expected_bina_ids: list[str],
    done_db_bina_ids: set[str],
    conv_id: str | None = None,
) -> dict[str, dict[str, str]]:
    scratch_root: Path | None = None
    if conv_id:
        cand = Path.home() / ".gemini" / "antigravity" / "brain" / conv_id / "scratch"
        if cand.is_dir():
            scratch_root = cand
    items = (
        [
            (str(v["bina_id"]), str(v.get("platform_variant") or "SHARED"))
            for v in expected_variants
            if isinstance(v, dict) and v.get("bina_id")
        ]
        if expected_variants
        else [(bid, "SHARED") for bid in expected_bina_ids]
    )
    now_iso = utc_now_iso()
    stages: dict[str, dict[str, str]] = {}
    for bid, p_var in items:
        st, note = _detect_single_variant_stage(
            bid,
            p_var,
            is_db_completed=(bid in done_db_bina_ids),
            scratch_root=scratch_root,
        )
        stages[bid] = {"stage": st, "updated_at": now_iso, "note": note}
    return stages


def _dominant_stage(stage_map: dict[str, dict[str, str]]) -> str:
    order = ["QUEUED", "TTS", "RENDER", "QA", "UPLOAD", "COMPLETED"]
    if not stage_map:
        return "QUEUED"
    vals = [str(v.get("stage") or "QUEUED").upper() for v in stage_map.values()]
    if all(v == "COMPLETED" for v in vals):
        return "COMPLETED"
    best = max(
        (v for v in vals if v in order),
        key=lambda v: order.index(v),
        default="QUEUED",
    )
    return best


def _done_marker_exists(bina_id: str) -> bool:
    return (INFO_CACHE_ROOT / bina_id / f"{bina_id}.done.json").is_file()


def _scoped_marker_exists(bina_id: str, platform_variant: str, genome_spec_hash: str) -> bool:
    if not genome_spec_hash:
        return False
    return (INFO_CACHE_ROOT / bina_id / platform_variant / f"{genome_spec_hash}.done.json").is_file()


def process_single_job(
    sb: SupabaseQueueClient,
    job: dict[str, Any],
    worker_id: str,
    *,
    ls_address: str,
    csrf_token: str,
    project_id: str | None,
    execution_ttl_sec: int | None = None,
) -> str:
    job_id = str(job["id"])
    agency_id = str(job["agency_id"])
    contract_version = str(job.get("contract_version") or "1.0")
    is_v2 = _is_v2_contract(contract_version)
    topics = job.get("topics_json") or []
    expected_bina_ids = [
        str(t["bina_id"]) for t in topics if isinstance(t, dict) and t.get("bina_id")
    ]
    expected_variants = [
        v
        for v in (job.get("expected_variants_json") or [])
        if isinstance(v, dict) and v.get("bina_id")
    ]
    if not expected_bina_ids and not expected_variants:
        sb.update_job_fenced(
            job_id,
            worker_id,
            {"status": "FAILED", "error_text": "empty_topics_json"},
        )
        return "FAILED"

    variant_count = max(1, len(expected_variants) if (is_v2 and expected_variants) else len(expected_bina_ids))
    ttl_sec = execution_ttl_sec if execution_ttl_sec is not None else compute_execution_ttl(variant_count)
    ttl_min = max(1, ttl_sec // 60)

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
    last_stage_sig = ""
    warned_mismatches: set[tuple[str, str, str]] = set()

    expected_keys = [
        (
            str(v["bina_id"]),
            str(v.get("platform_variant") or "SHARED"),
            str(v.get("genome_id") or ""),
        )
        for v in expected_variants
    ]
    spec_hash_by_key = {
        (
            str(v["bina_id"]),
            str(v.get("platform_variant") or "SHARED"),
            str(v.get("genome_id") or ""),
        ): str(v.get("genome_spec_hash") or "")
        for v in expected_variants
    }

    while True:
        if is_v2 and expected_keys:
            done_db_variants = sb.completed_variants(agency_id, expected_variants)
            if all(k in done_db_variants for k in expected_keys):
                sb.update_job_fenced(
                    job_id,
                    worker_id,
                    {
                        "status": "COMPLETED",
                        "stage": "COMPLETED",
                        "stage_updated_at": utc_now_iso(),
                        "heartbeat_at": utc_now_iso(),
                        "result_json": {
                            "completed_variants": [
                                {"bina_id": b, "platform_variant": p, "genome_id": g}
                                for (b, p, g) in sorted(done_db_variants)
                                if (b, p, g) in set(expected_keys)
                            ],
                            "conversation_id": conv_id,
                        },
                    },
                )
                return "COMPLETED"
            for key in expected_keys:
                if key in done_db_variants or key in warned_mismatches:
                    continue
                b_id, p_var, _g_id = key
                if _scoped_marker_exists(b_id, p_var, spec_hash_by_key.get(key, "")) or _done_marker_exists(b_id):
                    logger.warning(
                        "Marker/DB mismatch for v2.0 job=%s variant=%s/%s: "
                        "local .done.json exists but DB has no COMPLETED render_versions row",
                        job_id,
                        b_id,
                        p_var,
                    )
                    warned_mismatches.add(key)
            done_db_bina_ids = {b for (b, _p, _g) in done_db_variants}
            auto_stages = _compute_variant_stages(
                expected_variants, expected_bina_ids, done_db_bina_ids, conv_id=conv_id
            )
            stage_sig = json.dumps(
                {k: (v["stage"], v["note"]) for k, v in sorted(auto_stages.items())},
                ensure_ascii=False,
            )
            if stage_sig != last_stage_sig:
                dom_stage = _dominant_stage(auto_stages)
                sb.update_job_fenced(
                    job_id,
                    worker_id,
                    {
                        "stage": dom_stage,
                        "stage_updated_at": utc_now_iso(),
                        "variant_stages_json": auto_stages,
                        "heartbeat_at": utc_now_iso(),
                    },
                )
                last_stage_sig = stage_sig
                last_hb_mono = time.monotonic()
        elif is_v2:
            done_db = sb.completed_bina_ids(agency_id, expected_bina_ids)
            if all(bid in done_db for bid in expected_bina_ids):
                sb.update_job_fenced(
                    job_id,
                    worker_id,
                    {
                        "status": "COMPLETED",
                        "stage": "COMPLETED",
                        "stage_updated_at": utc_now_iso(),
                        "heartbeat_at": utc_now_iso(),
                        "result_json": {
                            "completed_bina_ids": sorted(done_db),
                            "conversation_id": conv_id,
                        },
                    },
                )
                return "COMPLETED"
            for bid in expected_bina_ids:
                key = (bid, "SHARED", "")
                if bid not in done_db and key not in warned_mismatches and _done_marker_exists(bid):
                    logger.warning(
                        "Marker/DB mismatch for v2.0 job=%s bina_id=%s: "
                        "legacy .done.json exists but DB has no COMPLETED row",
                        job_id,
                        bid,
                    )
                    warned_mismatches.add(key)
        else:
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

        if is_v2:
            stage = job.get("stage")
            stage_updated_at = job.get("stage_updated_at")
            if hasattr(sb, "get_job_stage"):
                try:
                    fetched_stage, fetched_updated = sb.get_job_stage(job_id)
                    if fetched_stage:
                        stage, stage_updated_at = fetched_stage, fetched_updated
                except Exception:
                    pass
            if check_stage_stall(stage, stage_updated_at):
                sb.update_job_fenced(
                    job_id,
                    worker_id,
                    {
                        "status": "FAILED",
                        "stage": "FAILED",
                        "stage_updated_at": utc_now_iso(),
                        "error_code": "RENDER_TIMEOUT",
                        "error_text": f"stage_stall_{str(stage).lower()}",
                        "heartbeat_at": utc_now_iso(),
                    },
                )
                return "FAILED"

        now_mono = time.monotonic()
        if now_mono - started_mono >= ttl_sec:
            patch_body: dict[str, Any] = {
                "status": "FAILED",
                "error_code": "RENDER_TIMEOUT",
                "error_text": f"render_timeout_{ttl_min}m",
                "heartbeat_at": utc_now_iso(),
            }
            if is_v2:
                patch_body["stage"] = "FAILED"
                patch_body["stage_updated_at"] = utc_now_iso()
            sb.update_job_fenced(job_id, worker_id, patch_body)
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
