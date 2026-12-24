from __future__ import annotations

import importlib.util
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

BRIDGE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "info_video_bridge.py"
spec = importlib.util.spec_from_file_location("info_video_bridge", BRIDGE_PATH)
assert spec and spec.loader
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class FakeSupabase:
    def __init__(
        self,
        completed_sets: list[set[str]] | None = None,
        completed_variant_sets: list[set[tuple[str, str, str]]] | None = None,
        stage_info: tuple[str | None, str | None] = (None, None),
    ) -> None:
        self.completed_sets = list(completed_sets or [])
        self.completed_variant_sets = list(completed_variant_sets or [])
        self.stage_info = stage_info
        self.updates: list[tuple[str, str, dict]] = []

    def update_job_fenced(self, job_id: str, worker_id: str, patch_body: dict):
        self.updates.append((job_id, worker_id, patch_body))
        return [{"id": job_id, **patch_body}]

    def completed_bina_ids(self, agency_id: str, bina_ids: list[str]) -> set[str]:
        assert agency_id == "ag-1"
        if self.completed_sets:
            return self.completed_sets.pop(0)
        return set(bina_ids)

    def completed_variants(
        self, agency_id: str, expected_variants: list[dict]
    ) -> set[tuple[str, str, str]]:
        assert agency_id == "ag-1"
        if self.completed_variant_sets:
            return self.completed_variant_sets.pop(0)
        return set()

    def get_job_stage(self, job_id: str) -> tuple[str | None, str | None]:
        return self.stage_info


def test_backoff_progression():
    assert bridge.next_idle_poll_seconds(0) == 15
    assert bridge.next_idle_poll_seconds(4) == 15
    assert bridge.next_idle_poll_seconds(5) == 60
    assert bridge.next_idle_poll_seconds(20) == 60


def test_compute_execution_ttl():
    assert bridge.compute_execution_ttl(1) == 20 * 60
    assert bridge.compute_execution_ttl(2) == 24 * 60
    assert bridge.compute_execution_ttl(4) == 48 * 60


def test_check_stage_stall_thresholds():
    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=timezone.utc)
    # 5m limit for REF_EXTRACT and UPLOAD
    assert bridge.check_stage_stall("REF_EXTRACT", now - timedelta(seconds=299), now) is False
    assert bridge.check_stage_stall("REF_EXTRACT", now - timedelta(seconds=300), now) is True
    assert bridge.check_stage_stall("UPLOAD", (now - timedelta(seconds=301)).isoformat(), now) is True
    # 10m limit for TTS, RENDER, QA
    assert bridge.check_stage_stall("TTS", now - timedelta(seconds=599), now) is False
    assert bridge.check_stage_stall("RENDER", now - timedelta(seconds=600), now) is True
    assert bridge.check_stage_stall("QA", now - timedelta(seconds=601), now) is True
    # Non-stalling states
    assert bridge.check_stage_stall("QUEUED", now - timedelta(hours=1), now) is False
    assert bridge.check_stage_stall("COMPLETED", now - timedelta(hours=1), now) is False


def test_process_single_job_transitions_running_then_completed_partial_niche():
    job = {
        "id": "job-1",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-23",
        "topics_json": [
            {"niche": "AFFORDABLE", "bina_id": "INFO-20261223-1", "topic_slug": "a", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
    }
    sb = FakeSupabase(completed_sets=[{"INFO-20261223-1"}])
    with patch.object(bridge, "create_antigravity_conversation", return_value="conv-123"), patch.object(
        bridge, "_done_marker_exists", return_value=False
    ):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-1",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id="proj-1",
        )
    assert outcome == "COMPLETED"
    assert sb.updates[0][2]["status"] == "RUNNING"
    assert sb.updates[0][2]["conversation_id"] == "conv-123"
    assert sb.updates[-1][2]["status"] == "COMPLETED"
    assert sb.updates[-1][1] == "worker-1"


def test_process_single_job_timeout_marks_failed():
    job = {
        "id": "job-2",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-23",
        "topics_json": [
            {"niche": "GENERAL", "bina_id": "INFO-20261223-2", "topic_slug": "b", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
    }
    sb = FakeSupabase(completed_sets=[set(), set()])
    with patch.object(bridge, "create_antigravity_conversation", return_value="conv-456"), patch.object(
        bridge, "_done_marker_exists", return_value=False
    ), patch.object(bridge.time, "sleep", return_value=None):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-2",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id=None,
            execution_ttl_sec=0,
        )
    assert outcome == "FAILED"
    assert sb.updates[-1][2]["error_code"] == "RENDER_TIMEOUT"
    assert sb.updates[-1][1] == "worker-2"


def test_v2_one_of_two_variants_keeps_job_running_until_both_done():
    job = {
        "id": "job-v2-1",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-24",
        "contract_version": "2.0",
        "topics_json": [
            {"niche": "GENERAL", "bina_id": "INFO-20261224-1", "topic_slug": "a", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
        "expected_variants_json": [
            {"bina_id": "INFO-20261224-1", "platform_variant": "INSTAGRAM_REELS", "genome_id": "g-ig", "genome_spec_hash": "h-ig"},
            {"bina_id": "INFO-20261224-1", "platform_variant": "TIKTOK", "genome_id": "g-tt", "genome_spec_hash": "h-tt"},
        ],
    }
    sb = FakeSupabase(
        completed_variant_sets=[
            {("INFO-20261224-1", "INSTAGRAM_REELS", "g-ig")},
            {
                ("INFO-20261224-1", "INSTAGRAM_REELS", "g-ig"),
                ("INFO-20261224-1", "TIKTOK", "g-tt"),
            },
        ]
    )
    with patch.object(bridge, "create_antigravity_conversation", return_value="conv-v2"), patch.object(
        bridge, "_done_marker_exists", return_value=False
    ), patch.object(bridge, "_scoped_marker_exists", return_value=False), patch.object(
        bridge.time, "sleep", return_value=None
    ):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-v2",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id=None,
        )
    assert outcome == "COMPLETED"
    # First update RUNNING, final update COMPLETED (never completed after only 1 of 2 variants)
    statuses = [u[2]["status"] for u in sb.updates if "status" in u[2]]
    assert statuses == ["RUNNING", "COMPLETED"]
    assert len(sb.updates[-1][2]["result_json"]["completed_variants"]) == 2


def test_v2_stale_local_marker_does_not_complete_and_logs_warning(caplog):
    job = {
        "id": "job-v2-stale",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-24",
        "contract_version": "2.0",
        "topics_json": [
            {"niche": "GENERAL", "bina_id": "INFO-20261224-2", "topic_slug": "b", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
        "expected_variants_json": [
            {"bina_id": "INFO-20261224-2", "platform_variant": "INSTAGRAM_REELS", "genome_id": "g-ig", "genome_spec_hash": "h-ig"},
        ],
    }
    sb = FakeSupabase(completed_variant_sets=[set(), set()])
    with caplog.at_level(logging.WARNING), patch.object(
        bridge, "create_antigravity_conversation", return_value="conv-stale"
    ), patch.object(bridge, "_done_marker_exists", return_value=True), patch.object(
        bridge, "_scoped_marker_exists", return_value=True
    ), patch.object(bridge.time, "sleep", return_value=None):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-v2",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id=None,
            execution_ttl_sec=0,
        )
    assert outcome == "FAILED"
    assert sb.updates[-1][2]["error_code"] == "RENDER_TIMEOUT"
    assert any("Marker/DB mismatch" in rec.message for rec in caplog.records)


def test_v1_legacy_job_empty_expected_variants_completes_via_marker():
    job = {
        "id": "job-v1-legacy",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-24",
        "contract_version": "1.0",
        "expected_variants_json": [],
        "topics_json": [
            {"niche": "LUXURY", "bina_id": "INFO-20261224-3", "topic_slug": "c", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
    }
    sb = FakeSupabase(completed_sets=[set()])
    with patch.object(bridge, "create_antigravity_conversation", return_value="conv-v1"), patch.object(
        bridge, "_done_marker_exists", return_value=True
    ):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-v1",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id=None,
        )
    assert outcome == "COMPLETED"
    assert sb.updates[-1][2]["status"] == "COMPLETED"


def test_v2_stage_stall_triggers_render_timeout():
    stale_ts = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    job = {
        "id": "job-v2-stall",
        "agency_id": "ag-1",
        "target_date_baku": "2026-12-24",
        "contract_version": "2.0",
        "stage": "RENDER",
        "stage_updated_at": stale_ts,
        "topics_json": [
            {"niche": "GENERAL", "bina_id": "INFO-20261224-4", "topic_slug": "d", "title": "T", "hook_idea": "H", "source_note": "S"}
        ],
        "expected_variants_json": [
            {"bina_id": "INFO-20261224-4", "platform_variant": "SHARED", "genome_id": "g-sh", "genome_spec_hash": "h-sh"},
        ],
    }
    sb = FakeSupabase(completed_variant_sets=[set()], stage_info=("RENDER", stale_ts))
    with patch.object(bridge, "create_antigravity_conversation", return_value="conv-stall"), patch.object(
        bridge, "_done_marker_exists", return_value=False
    ), patch.object(bridge, "_scoped_marker_exists", return_value=False):
        outcome = bridge.process_single_job(
            sb,
            job,
            "worker-stall",
            ls_address="127.0.0.1:9999",
            csrf_token="tok",
            project_id=None,
        )
    assert outcome == "FAILED"
    assert sb.updates[-1][2]["error_code"] == "RENDER_TIMEOUT"
    assert sb.updates[-1][2]["stage"] == "FAILED"
    assert "stage_stall_render" in sb.updates[-1][2]["error_text"]
