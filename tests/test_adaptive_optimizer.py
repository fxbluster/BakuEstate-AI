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


def test_interleaved_70_30_split_and_single_dimension_challenger():
    t0 = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    r1 = compute_adaptive_selection([], channel_niche="GENERAL", prev_state={}, now=t0)
    assert r1["evolution_tier"] == "CHAMPION"
    assert r1["hook_type"] == "PRICE_FIRST"
    assert r1["duration_bucket"] == "SHORT_25_30"

    r2 = compute_adaptive_selection(
        [],
        channel_niche="GENERAL",
        prev_state=r1["updated_state"],
        now=t0 + timedelta(hours=2),
    )
    assert r2["evolution_tier"] == "CHAMPION"
    assert r2["hook_type"] == "PRICE_FIRST"

    r3 = compute_adaptive_selection(
        [],
        channel_niche="GENERAL",
        prev_state=r2["updated_state"],
        now=t0 + timedelta(hours=4),
    )
    assert r3["evolution_tier"] == "CHALLENGER"
    # Only 1 dimension mutated (hook_type -> LOCATION_FIRST), duration_bucket stays SHORT_25_30
    assert r3["hook_type"] == "LOCATION_FIRST"
    assert r3["duration_bucket"] == "SHORT_25_30"


def test_48h_maturation_gate_ignores_immature_videos():
    t0 = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)
    now = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    prev_state = {
        "GENERAL": {
            "champion": {"hook_type": "PRICE_FIRST", "duration_bucket": "SHORT_25_30"},
            "active_test": {
                "started_at": t0.isoformat(),
                "dimension": "hook_type",
                "challenger_value": "LOCATION_FIRST",
            },
            "render_count": 3,
        }
    }
    # 5 Champion + 3 Challenger videos, ALL published only 12 hours ago (< 48h maturation)
    immature_pubs = [
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(hours=12)).isoformat(),
            "views_count": 200 if i < 5 else 10,
            "likes_count": 10 if i < 5 else 0,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "PRICE_FIRST" if i < 5 else "LOCATION_FIRST",
                "duration_bucket": "SHORT_25_30",
            },
        }
        for i in range(8)
    ]
    res = compute_adaptive_selection(
        immature_pubs,
        channel_niche="GENERAL",
        prev_state=prev_state,
        now=now,
    )
    assert res["verdict"] == "TESTING"
    assert res["history"] == []


def test_sample_gate_5_champ_3_chall_promotes_winner_with_median_outlier_resistance():
    t0 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    now = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    prev_state = {
        "GENERAL": {
            "champion": {"hook_type": "PRICE_FIRST", "duration_bucket": "SHORT_25_30"},
            "active_test": {
                "started_at": t0.isoformat(),
                "dimension": "hook_type",
                "challenger_value": "LOCATION_FIRST",
            },
            "render_count": 3,
        }
    }
    # 5 matured Champion posts (4 modest + 1 huge viral outlier = median stays modest)
    champ_views = [100, 110, 120, 130, 50000]
    pubs = [
        {
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(days=i + 1)).isoformat(),
            "views_count": v,
            "likes_count": 5,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "PRICE_FIRST",
                "duration_bucket": "SHORT_25_30",
            },
        }
        for i, v in enumerate(champ_views)
    ]
    # 3 matured Challenger posts consistently higher (~300 views, 20 likes)
    for j in range(3):
        pubs.append(
            {
                "channel": "TIKTOK",
                "channel_niche": "GENERAL",
                "status": "PUBLISHED",
                "published_at": (t0 + timedelta(days=j + 6)).isoformat(),
                "views_count": 300,
                "likes_count": 20,
                "render_versions": {
                    "created_at": (t0 + timedelta(hours=2)).isoformat(),
                    "hook_type": "LOCATION_FIRST",
                    "duration_bucket": "SHORT_25_30",
                },
            }
        )

    res = compute_adaptive_selection(
        pubs,
        channel_niche="GENERAL",
        prev_state=prev_state,
        now=now,
    )
    assert res["verdict"] == "PROMOTED"
    assert res["history"][-1]["outcome"] == "PROMOTED"
    assert res["updated_state"]["GENERAL"]["champion"]["hook_type"] == "LOCATION_FIRST"
    # Next test alternates to duration_bucket
    assert res["updated_state"]["GENERAL"]["active_test"]["dimension"] == "duration_bucket"


def test_rejected_challenger_gets_21d_cooldown():
    t0 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    now = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    prev_state = {
        "GENERAL": {
            "champion": {"hook_type": "PRICE_FIRST", "duration_bucket": "SHORT_25_30"},
            "active_test": {
                "started_at": t0.isoformat(),
                "dimension": "hook_type",
                "challenger_value": "STORY_HOOK",
            },
            "render_count": 3,
        }
    }
    pubs = [
        {
            "channel": "INSTAGRAM_REELS",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(days=i + 1)).isoformat(),
            "views_count": 400 if i < 5 else 100,
            "likes_count": 20 if i < 5 else 2,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "PRICE_FIRST" if i < 5 else "STORY_HOOK",
                "duration_bucket": "SHORT_25_30",
            },
        }
        for i in range(8)
    ]
    res = compute_adaptive_selection(pubs, channel_niche="GENERAL", prev_state=prev_state, now=now)
    assert res["verdict"] == "KEPT_CHAMPION"
    assert res["updated_state"]["GENERAL"]["champion"]["hook_type"] == "PRICE_FIRST"
    assert "hook_type:STORY_HOOK" in res["updated_state"]["GENERAL"]["cooldowns"]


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


def test_compute_creative_lift_guards_low_views_and_zero_medians():
    from src.worker.adaptive_optimizer import compute_creative_lift

    # 1. views < 50 must exclude rate ratios (no 60x spike on 3 views + 1 share)
    medians = {"views_count": 200.0, "shares_per_1k": 5.0, "comments_per_1k": 0.0, "saves_per_1k": 10.0}
    low_view_row = {"channel": "TIKTOK", "views_count": 3, "shares_count": 1, "comments_count": 1}
    lift_low = compute_creative_lift(low_view_row, medians)
    assert lift_low is not None and lift_low < 0.1

    # 2. IG Reels with >= 50 views includes saves_per_1k and omits 0.0 comment median without ZeroDivisionError
    ig_row = {"channel": "INSTAGRAM_REELS", "views_count": 400, "shares_count": 4, "comments_count": 2, "saves_count": 8}
    lift_ig = compute_creative_lift(ig_row, medians)
    # views_ratio=2.0, shares_ratio=10/5=2.0, saves_ratio=20/10=2.0 -> median=2.0
    assert lift_ig == 2.0


def test_replication_queue_explore_only_ttl_and_playbook_refresh():
    from src.worker.adaptive_optimizer import update_creative_playbook

    now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
    # 15 matured publications (3 niches, including an EXPLORE winner >= 1.5x lift)
    pubs = []
    for i in range(14):
        pubs.append(
            {
                "channel": "TIKTOK",
                "channel_niche": "AFFORDABLE" if i % 2 == 0 else "GENERAL",
                "status": "PUBLISHED",
                "published_at": (now - timedelta(days=3 + (i % 5))).isoformat(),
                "views_count": 100,
                "shares_count": 1,
                "comments_count": 1,
                "render_version_id": f"rv-base-{i}",
                "render_versions": {"ab_metadata": {"explore_mode": "EXPLOIT", "creative_tags": {"opener_type": "standard", "pacing_profile": "balanced", "concept_summary_az": "Base"}}},
            }
        )
    # Winning EXPLORE video on AFFORDABLE (300 views vs 100 median = 3.0x)
    pubs.append(
        {
            "channel": "TIKTOK",
            "channel_niche": "AFFORDABLE",
            "status": "PUBLISHED",
            "published_at": (now - timedelta(hours=50)).isoformat(),
            "views_count": 300,
            "shares_count": 6,
            "comments_count": 4,
            "render_version_id": "rv-win-1",
            "render_versions": {
                "ab_metadata": {
                    "explore_mode": "EXPLORE",
                    "creative_tags": {
                        "opener_type": "best_interior_question",
                        "pacing_profile": "fast",
                        "has_interactive_cta": True,
                        "concept_summary_az": "Qonaq otağı + interaktiv sual",
                    },
                }
            },
        }
    )

    prev_pb = {
        "version": 1,
        "matured_videos_at_refresh": 0,
        "replication_queue": [
            {
                "id": "expired-1",
                "source_render_id": "rv-old",
                "source_niche": "GENERAL",
                "target_niche": "LUXURY",
                "status": "IN_PROGRESS",
                "created_at": (now - timedelta(days=5)).isoformat(),
                "expires_at": (now - timedelta(hours=1)).isoformat(),
            }
        ],
        "replicated_source_ids": [],
    }
    pb = update_creative_playbook(pubs, prev_playbook=prev_pb, now=now)
    # Expired IN_PROGRESS task marked EXPIRED
    expired_tasks = [t for t in pb["replication_queue"] if t["id"] == "expired-1"]
    assert expired_tasks and expired_tasks[0]["status"] == "EXPIRED"
    # New replication tasks queued for GENERAL & LUXURY
    pending_targets = {t["target_niche"] for t in pb["replication_queue"] if t["status"] == "PENDING"}
    assert pending_targets == {"GENERAL", "LUXURY"}
    assert "rv-win-1" in pb["replicated_source_ids"]
    # 15 matured videos triggered Playbook refresh
    assert pb["matured_videos_at_refresh"] == 15
    assert len(pb["proven_rules"]) >= 1
