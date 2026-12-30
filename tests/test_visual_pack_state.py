"""Unit tests for visual_pack_state resolution and render-outcome transitions."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from src.worker.local_worker import (
    apply_visual_pack_render_outcome,
    resolve_visual_pack_ids,
)


def test_clean_renders_advance_last_known_good_at_5() -> None:
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    state = {
        "active_pack_id": "overlay_v3",
        "previous_pack_id": "overlay_v2",
        "last_known_good_pack_id": "overlay_v2",
        "promoted_at": now.isoformat(),
        "consecutive_clean_renders": 0,
        "consecutive_fallbacks": 1,
        "quarantined_packs": {},
    }

    for i in range(4):
        state = apply_visual_pack_render_outcome(
            state,
            active_pack_id="overlay_v3",
            used_fallback=False,
            now=now + timedelta(minutes=i + 1),
        )
        assert state["consecutive_fallbacks"] == 0
        assert state["consecutive_clean_renders"] == i + 1
        assert state["last_known_good_pack_id"] == "overlay_v2"

    state = apply_visual_pack_render_outcome(
        state,
        active_pack_id="overlay_v3",
        used_fallback=False,
        now=now + timedelta(minutes=5),
    )
    assert state["consecutive_clean_renders"] == 5
    assert state["consecutive_fallbacks"] == 0
    assert state["last_known_good_pack_id"] == "overlay_v3"


def test_two_consecutive_fallbacks_quarantine_and_revert() -> None:
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    state = {
        "active_pack_id": "overlay_v3",
        "previous_pack_id": "overlay_v2",
        "last_known_good_pack_id": "overlay_v2",
        "promoted_at": now.isoformat(),
        "consecutive_clean_renders": 3,
        "consecutive_fallbacks": 0,
        "quarantined_packs": {},
    }

    state = apply_visual_pack_render_outcome(
        state,
        active_pack_id="overlay_v3",
        used_fallback=True,
        now=now,
    )
    assert state["consecutive_clean_renders"] == 0
    assert state["consecutive_fallbacks"] == 1
    assert state["active_pack_id"] == "overlay_v3"
    assert state["quarantined_packs"] == {}

    second_at = now + timedelta(hours=1)
    state = apply_visual_pack_render_outcome(
        state,
        active_pack_id="overlay_v3",
        used_fallback=True,
        now=second_at,
    )
    assert state["active_pack_id"] == "overlay_v2"
    assert state["last_known_good_pack_id"] == "overlay_v2"
    assert state["consecutive_fallbacks"] == 0
    assert state["consecutive_clean_renders"] == 0
    assert "overlay_v3" in state["quarantined_packs"]
    expected_expiry = (second_at + timedelta(days=14)).isoformat()
    assert state["quarantined_packs"]["overlay_v3"] == expected_expiry


def test_resolve_visual_pack_ids_skips_quarantined() -> None:
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    future_iso = (now + timedelta(days=10)).isoformat()
    past_iso = (now - timedelta(days=1)).isoformat()

    # Active pack quarantined -> resolves to non-quarantined fallback as active
    state = {
        "active_pack_id": "overlay_v4",
        "previous_pack_id": "overlay_v3",
        "last_known_good_pack_id": "overlay_v2",
        "quarantined_packs": {
            "overlay_v4": future_iso,
            "overlay_v3": future_iso,
        },
    }
    active, fallback = resolve_visual_pack_ids(state, now)
    assert active == "overlay_v2"
    assert fallback is None

    # Expired quarantine is ignored
    state_expired = {
        "active_pack_id": "overlay_v3",
        "previous_pack_id": "overlay_v2",
        "last_known_good_pack_id": "overlay_v1",
        "quarantined_packs": {
            "overlay_v3": past_iso,
        },
    }
    active2, fallback2 = resolve_visual_pack_ids(state_expired, now)
    assert active2 == "overlay_v3"
    assert fallback2 == "overlay_v2"

    # Empty state returns (None, None)
    assert resolve_visual_pack_ids(None, now) == (None, None)
