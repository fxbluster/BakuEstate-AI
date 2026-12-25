from unittest.mock import MagicMock

from src.cloud.supabase_repo import SupabaseRepo


def _make_resp(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    return resp


def test_info_video_does_not_block_affordable_slot():
    repo = SupabaseRepo.__new__(SupabaseRepo)
    repo.enabled = True
    repo.timeout = 10
    repo._rest_url = lambda table: f"https://example.supabase.co/rest/v1/{table}"
    repo._headers = lambda: {}

    calls = []

    def fake_get(url, headers=None, params=None, timeout=None):
        calls.append((url, params or {}))
        if url.endswith("/publications"):
            return _make_resp([])
        if "render_versions!inner" in (params or {}).get("select", ""):
            return _make_resp(
                [
                    {
                        "id": "info-1",
                        "bina_id": "INFO-20261224-1",
                        "canonical_niche": "AFFORDABLE",
                        "editorial_status": "DRAFT_READY",
                        "pipeline_status": "COMPLETED",
                        "render_versions": [{"status": "COMPLETED"}],
                    },
                    {
                        "id": "l-gen",
                        "bina_id": "6659181",
                        "canonical_niche": "GENERAL",
                        "editorial_status": "DRAFT_READY",
                        "pipeline_status": "COMPLETED",
                        "render_versions": [{"status": "COMPLETED"}],
                    },
                    {
                        "id": "l-lux",
                        "bina_id": "6650702",
                        "canonical_niche": "LUXURY",
                        "editorial_status": "DRAFT_READY",
                        "pipeline_status": "COMPLETED",
                        "render_versions": [{"status": "COMPLETED"}],
                    },
                ]
            )
        return _make_resp(
            [
                {
                    "id": "info-2",
                    "bina_id": "INFO-20261225-1",
                    "canonical_niche": "AFFORDABLE",
                    "editorial_status": "NEW",
                    "pipeline_status": "QUEUED",
                }
            ]
        )

    repo.session = MagicMock()
    repo.session.get.side_effect = fake_get

    missing = repo.get_niches_needing_ready_video("agency-1")
    assert missing == ["AFFORDABLE"]

    listing_calls = [p for u, p in calls if u.endswith("/listings")]
    assert len(listing_calls) == 2
    assert all(p.get("bina_id") == "not.like.INFO-%" for p in listing_calls)
