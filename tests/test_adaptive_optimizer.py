from datetime import datetime, timedelta, timezone

from src.worker.adaptive_optimizer import (
    compute_adaptive_selection,
    sort_candidates_commission_first,
)


def test_sort_candidates_commission_first():
    rows = [
        {"bina_id": "1", "owner_outreach_status": "NOT_CONTACTED"},
        {"bina_id": "2", "owner_outreach_status": "COMMISSION_AGREED"},
        {"bina_id": "3", "owner_outreach_status": "AVAILABILITY_CONFIRMED"},
    ]
    sorted_rows = sort_candidates_commission_first(rows)
    assert [r["bina_id"] for r in sorted_rows] == ["2", "3", "1"]


def test_adaptive_evolution_weekly_keep_and_revert():
    now = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)
    # 1. Weekly keeps winner when recent 7d improved >= 10%
    pubs_win = [
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(days=2)).isoformat(),
            "ner_score": 15.0,
        },
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(days=10)).isoformat(),
            "ner_score": 10.0,
        },
    ]
    res_keep = compute_adaptive_selection(
        pubs_win,
        channel_niche="GENERAL",
        version_num=1,
        prev_state={"GENERAL": {"hook_type": "PRICE_FIRST"}},
        now=now,
    )
    assert res_keep["evolution_tier"] == "WEEKLY_MAJOR"
    assert res_keep["verdict"] == "KEPT"
    assert res_keep["hook_type"] == "PRICE_FIRST"

    # 2. Weekly reverts when recent 7d dropped >= 10%
    pubs_loss = [
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(days=2)).isoformat(),
            "ner_score": 6.0,
        },
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(days=10)).isoformat(),
            "ner_score": 10.0,
        },
    ]
    res_revert = compute_adaptive_selection(
        pubs_loss,
        channel_niche="GENERAL",
        version_num=1,
        prev_state={"GENERAL": {"hook_type": "PRICE_FIRST"}},
        now=now,
    )
    assert res_revert["evolution_tier"] == "WEEKLY_MAJOR"
    assert res_revert["verdict"] == "REVERTED"
    assert res_revert["hook_type"] == "LOCATION_FIRST"


def test_adaptive_evolution_3day_and_daily_cadence():
    now = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)
    # Within 7d of last_weekly_at, >= 3d since last_3d_at -> THREE_DAY_MEDIUM
    res_3d = compute_adaptive_selection(
        [
            {
                "channel_niche": "AFFORDABLE",
                "status": "PUBLISHED",
                "published_at": (now - timedelta(days=1)).isoformat(),
                "ner_score": 12.0,
                "render_versions": {"hook_type": "LOCATION_FIRST"},
            },
            {
                "channel_niche": "AFFORDABLE",
                "status": "PUBLISHED",
                "published_at": (now - timedelta(days=2)).isoformat(),
                "ner_score": 7.0,
                "render_versions": {"hook_type": "PRICE_FIRST"},
            },
        ],
        channel_niche="AFFORDABLE",
        version_num=2,
        prev_state={
            "AFFORDABLE": {
                "last_weekly_at": (now - timedelta(days=4)).isoformat(),
                "last_3d_at": (now - timedelta(days=4)).isoformat(),
            }
        },
        now=now,
    )
    assert res_3d["evolution_tier"] == "THREE_DAY_MEDIUM"
    assert res_3d["hook_type"] == "LOCATION_FIRST"

    # Within 3d of last_3d_at, >= 1d since last_daily_at -> DAILY_MICRO
    res_daily = compute_adaptive_selection(
        [
            {
                "channel_niche": "AFFORDABLE",
                "status": "PUBLISHED",
                "published_at": (now - timedelta(hours=10)).isoformat(),
                "avg_watch_sec": 4.2,
            }
        ],
        channel_niche="AFFORDABLE",
        version_num=2,
        prev_state={
            "AFFORDABLE": {
                "last_weekly_at": (now - timedelta(days=2)).isoformat(),
                "last_3d_at": (now - timedelta(days=1)).isoformat(),
                "last_daily_at": (now - timedelta(days=2)).isoformat(),
                "micro_style": "URGENT_CTA",
            }
        },
        now=now,
    )
    assert res_daily["evolution_tier"] == "DAILY_MICRO"
    assert res_daily["verdict"] == "MICRO_TUNED"
    assert res_daily["micro_style"] != "URGENT_CTA"
    assert len(res_daily["history"]) == 1


def test_experiment_history_scoring_and_anti_repeat():
    t0 = datetime(2026, 12, 16, 10, 0, tzinfo=timezone.utc)
    t1 = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)

    # Prior experiment started at t0 with URGENT_CTA and baseline 20.0
    prev_state = {
        "GENERAL": {
            "last_weekly_at": t0.isoformat(),
            "last_3d_at": t0.isoformat(),
            "last_daily_at": t0.isoformat(),
            "micro_style": "URGENT_CTA",
            "history": [
                {
                    "started_at": (t0 - timedelta(days=1)).isoformat(),
                    "tier": "DAILY_MICRO",
                    "micro_style": "COMMENT_KEYWORD_CTA",
                    "baseline_score": 20.0,
                    "outcome": "DROPPED",
                },
                {
                    "started_at": t0.isoformat(),
                    "tier": "DAILY_MICRO",
                    "micro_style": "URGENT_CTA",
                    "baseline_score": 20.0,
                    "outcome": "TESTING",
                },
            ],
        }
    }
    pubs = [
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(hours=6)).isoformat(),
            "ner_score": 26.0,
        },
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(hours=12)).isoformat(),
            "ner_score": 26.0,
        },
    ]
    res = compute_adaptive_selection(
        pubs,
        channel_niche="GENERAL",
        version_num=3,
        prev_state=prev_state,
        now=t1,
    )
    # Previous experiment scored as IMPROVED (+30%)
    assert res["history"][-2]["after_score"] == 26.0
    assert res["history"][-2]["outcome"] == "IMPROVED"
    # Anti-repeat: must skip both URGENT_CTA (recent) and COMMENT_KEYWORD_CTA (recent/dropped)
    assert res["micro_style"] not in ("URGENT_CTA", "COMMENT_KEYWORD_CTA")


def test_cold_start_no_multi_tier_cascade():
    t0 = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    res1 = compute_adaptive_selection(
        [],
        channel_niche="AFFORDABLE",
        version_num=1,
        prev_state={},
        now=t0,
    )
    assert res1["evolution_tier"] == "WEEKLY_MAJOR"
    # 10 minutes later on the same day -> must stay STEADY, NOT fire 3-day or daily
    res2 = compute_adaptive_selection(
        [],
        channel_niche="AFFORDABLE",
        version_num=1,
        prev_state=res1["updated_state"],
        now=t0 + timedelta(minutes=10),
    )
    assert res2["evolution_tier"] == "STEADY"


def test_single_post_drop_does_not_blacklist_and_revert_restores_champion():
    t0 = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)
    t1 = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    prev_state = {
        "GENERAL": {
            "last_weekly_at": t0.isoformat(),
            "last_3d_at": (t1 - timedelta(hours=12)).isoformat(),
            "last_daily_at": (t1 - timedelta(hours=12)).isoformat(),
            "hook_type": "STORY_HOOK",
            "duration_bucket": "LONG_40_50",
            "narrative_format": "INVESTOR_MATH",
            "prev_champion": {
                "hook_type": "PRICE_FIRST",
                "duration_bucket": "SHORT_25_30",
                "narrative_format": "DIRECT_TOUR",
            },
            "history": [
                {
                    "started_at": (t1 - timedelta(days=2)).isoformat(),
                    "tier": "DAILY_MICRO",
                    "hook_type": "STORY_HOOK",
                    "micro_style": "URGENT_CTA",
                    "baseline_score": 20.0,
                    "outcome": "TESTING",
                }
            ],
        }
    }
    pubs = [
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t1 - timedelta(days=1)).isoformat(),
            "ner_score": 5.0,
        },
        {
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 - timedelta(days=2)).isoformat(),
            "ner_score": 15.0,
        },
    ]
    res = compute_adaptive_selection(
        pubs,
        channel_niche="GENERAL",
        version_num=1,
        prev_state=prev_state,
        now=t1,
    )
    assert res["verdict"] == "REVERTED"
    assert res["hook_type"] == "PRICE_FIRST"
    assert res["duration_bucket"] == "SHORT_25_30"
    assert res["narrative_format"] == "DIRECT_TOUR"
    assert res["history"][-2]["outcome"] == "LOW_SAMPLE"


def test_tts_duration_bucket_and_hook_priority():
    from src.media.tts_service import generate_photo_synced_script

    listing = {
        "title": "3 otaqlı mənzil",
        "location": "Yasamal r., İnşaatçılar m.",
        "price": 145000,
        "rooms": 3,
        "area": 95,
        "floor": 7,
        "floors": 16,
        "has_bill_of_sale": True,
    }
    photo_plan = [
        {"path": "a.jpg", "room_type": "exterior", "caption_az": "Binanın xarici görünüşü."},
        {"path": "b.jpg", "room_type": "living_room", "caption_az": "Geniş qonaq otağı."},
        {"path": "c.jpg", "room_type": "kitchen", "caption_az": "Səliqəli mətbəx."},
        {"path": "d.jpg", "room_type": "bedroom", "caption_az": "İşıqlı yataq otağı."},
    ]
    short_txt, _ = generate_photo_synced_script(
        listing,
        photo_plan,
        script_angle="LOCATION_FIRST | TRUST_KUPCA_FIRST | LAYOUT_RENOVATION | DIRECT_TOUR | SHORT_25_30",
    )
    long_txt, _ = generate_photo_synced_script(
        listing,
        photo_plan,
        script_angle="LOCATION_FIRST | TRUST_KUPCA_FIRST | LAYOUT_RENOVATION | DIRECT_TOUR | LONG_40_50",
    )
    assert len(long_txt) > len(short_txt)
    assert "axtarılan ərazidə" in short_txt

