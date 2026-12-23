from __future__ import annotations

import importlib.util
from pathlib import Path
from unittest.mock import patch

BRIDGE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "info_video_bridge.py"
spec = importlib.util.spec_from_file_location("info_video_bridge", BRIDGE_PATH)
assert spec and spec.loader
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class FakeSupabase:
    def __init__(self, completed_sets: list[set[str]]) -> None:
        self.completed_sets = list(completed_sets)
        self.updates: list[tuple[str, str, dict]] = []

    def update_job_fenced(self, job_id: str, worker_id: str, patch_body: dict):
        self.updates.append((job_id, worker_id, patch_body))
        return [{"id": job_id, **patch_body}]

    def completed_bina_ids(self, agency_id: str, bina_ids: list[str]) -> set[str]:
        assert agency_id == "ag-1"
        if self.completed_sets:
            return self.completed_sets.pop(0)
        return set(bina_ids)


def test_backoff_progression():
    assert bridge.next_idle_poll_seconds(0) == 15
    assert bridge.next_idle_poll_seconds(4) == 15
    assert bridge.next_idle_poll_seconds(5) == 60
    assert bridge.next_idle_poll_seconds(20) == 60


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
    assert sb.updates[-1][2]["error_text"] == "execution_timeout_20m"
    assert sb.updates[-1][1] == "worker-2"
