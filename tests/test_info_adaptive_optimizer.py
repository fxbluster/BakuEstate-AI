from datetime import datetime, timedelta, timezone

from src.worker.adaptive_optimizer import (
    FIXED_V8_BASELINE,
    INFO_MATURATION_HOURS,
    _compute_30d_medians,
    _row_score,
    compute_creative_lift,
    is_quarantined,
    select_info_mutation_candidate,
    update_info_playbook_versions,
    update_info_quarantine,
)


def test_info_and_listing_medians_are_strictly_isolated():
    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    pub_time = (now - timedelta(hours=INFO_MATURATION_HOURS + 6)).isoformat()
    pubs = [
        # INFO videos with ~200 views
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": pub_time,
            "views_count": 200,
            "shares_count": 4,
            "comments_count": 2,
            "render_versions": {"ab_metadata": {"is_info_video": True}},
        },
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": pub_time,
            "views_count": 220,
            "shares_count": 4,
            "comments_count": 2,
            "render_versions": {"ab_metadata": {"is_info_video": True}},
        },
        # LISTING videos with ~2000 views (10x higher)
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": pub_time,
            "views_count": 2000,
            "shares_count": 10,
            "comments_count": 5,
            "render_versions": {"ab_metadata": {"is_info_video": False}},
        },
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": pub_time,
            "views_count": 2200,
            "shares_count": 10,
            "comments_count": 5,
            "render_versions": {"ab_metadata": {"is_info_video": False}},
        },
    ]

    _, medians = _compute_30d_medians(pubs, now)
    assert ("INFO", "GENERAL", "TIKTOK") in medians
    assert ("LISTING", "GENERAL", "TIKTOK") in medians
    assert medians[("INFO", "GENERAL", "TIKTOK")]["views_count"] == 210.0
    assert medians[("LISTING", "GENERAL", "TIKTOK")]["views_count"] == 2100.0


def test_tiktok_missing_null_metrics_dropped_without_zero_penalty():
    tt_missing = {
        "channel": "TIKTOK",
        "views_count": 300,
        "likes_count": 20,
        "comments_count": 3,
        "shares_count": 4,
        "saves_count": None,
        "avg_watch_sec": None,
        "reach_count": None,
    }
    tt_explicit_zero = {
        **tt_missing,
        "saves_count": 0,
        "avg_watch_sec": 0.0,
        "reach_count": 0,
    }

    score_missing = _row_score(tt_missing)
    score_zero = _row_score(tt_explicit_zero)
    assert score_missing > score_zero

    medians = {
        "views_count": 300.0,
        "shares_per_1k": 10.0,
        "comments_per_1k": 10.0,
        "saves_per_1k": 25.0,
        "avg_watch_sec": 18.0,
        "reach_count": 500.0,
    }
    lift = compute_creative_lift(tt_missing, medians)
    # Only views (1.0), shares_per_1k (13.33/10=1.333), comments_per_1k (10/10=1.0) are used -> median 1.0
    assert lift == 1.0


def test_outlier_lift_winsorized_to_0_2_and_3_0():
    medians = {
        "views_count": 200.0,
        "shares_per_1k": 5.0,
        "comments_per_1k": 5.0,
    }
    outlier_high = {
        "channel": "TIKTOK",
        "views_count": 1700,  # 8.5x median
        "shares_count": 85,   # 10x median
        "comments_count": 85, # 10x median
    }
    assert compute_creative_lift(outlier_high, medians) == 3.0

    # Low performer with views >= 50 is clamped to floor 0.2
    outlier_low = {
        "channel": "TIKTOK",
        "views_count": 50,   # 0.25x median
        "shares_count": 0,   # 0.0x median
        "comments_count": 0, # 0.0x median
    }
    assert compute_creative_lift(outlier_low, medians) == 0.2


def test_quarantined_mutation_op_excluded_from_selection():
    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    renders = [
        {"mutation_op": "hook_archetype:NUMBER_SHOCK", "qa_status": "FAIL" if i < 4 else "PASS"}
        for i in range(10)
    ]
    quarantine = update_info_quarantine(renders, now=now)
    assert is_quarantined(quarantine, "mutation_op", "hook_archetype:NUMBER_SHOCK", now=now)

    pick = select_info_mutation_candidate(
        champion={"hook_archetype": "WARNING_LOSS", "pacing_bucket": "STANDARD_26_34"},
        cooldowns={},
        info_quarantine=quarantine,
        last_dimension="pacing_bucket",
        now=now,
    )
    assert pick["status"] == "SELECTED"
    assert pick["mutation_op"] != "hook_archetype:NUMBER_SHOCK"
    assert pick["challenger_value"] == "QUESTION_SPLIT"


def test_cooldown_exhausted_returns_fixed_v8_baseline():
    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    future = (now + timedelta(days=10)).isoformat()
    cooldowns = {
        "hook_archetype:NUMBER_SHOCK": future,
        "hook_archetype:QUESTION_SPLIT": future,
        "hook_archetype:MYTH_FLIP": future,
        "pacing_bucket:FAST_18_25": future,
        "pacing_bucket:DEEP_35_45": future,
    }
    pick = select_info_mutation_candidate(
        champion={"hook_archetype": "WARNING_LOSS", "pacing_bucket": "STANDARD_26_34"},
        cooldowns=cooldowns,
        info_quarantine={},
        now=now,
    )
    assert pick["status"] == "COOLDOWN_EXHAUSTED"
    assert pick["error_code"] == "COOLDOWN_EXHAUSTED"
    assert pick["fallback"] == FIXED_V8_BASELINE


def test_creative_playbook_versions_caps_at_20_and_mirrors_active():
    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    versions = []
    res = {}
    for i in range(1, 26):
        res = update_info_playbook_versions(
            versions,
            new_playbook={"version": i, "proven_rules": [{"id": f"r{i}"}]},
            source="AUTO_OPTIMIZER",
            note=f"iteration {i}",
            version_id=f"v{i}",
            now=now + timedelta(minutes=i),
        )
        versions = res["creative_playbook_versions"]

    assert len(res["creative_playbook_versions"]) == 20
    assert res["creative_playbook_versions"][0]["version_id"] == "v6"
    assert res["creative_playbook_versions"][-1]["version_id"] == "v25"
    assert res["active_version_id"] == "v25"
    assert res["creative_playbook"]["version"] == 25
    assert res["creative_playbook"]["active_version_id"] == "v25"
