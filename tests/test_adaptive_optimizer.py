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
    assert res["updated_state"]["GLOBAL"]["champion"]["hook_type"] == "LOCATION_FIRST"
    # Next test alternates to duration_bucket
    assert res["updated_state"]["GLOBAL"]["active_test"]["dimension"] == "duration_bucket"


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
    assert res["updated_state"]["GLOBAL"]["champion"]["hook_type"] == "PRICE_FIRST"
    assert "hook_type:STORY_HOOK" in res["updated_state"]["GLOBAL"]["cooldowns"]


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
    # 2 winning EXPLORE videos on AFFORDABLE sharing opener_type (300/280 views vs 100 median)
    for j, views in enumerate((300, 280), start=1):
        pubs.append(
            {
                "channel": "TIKTOK",
                "channel_niche": "AFFORDABLE",
                "status": "PUBLISHED",
                "published_at": (now - timedelta(hours=50 + j)).isoformat(),
                "views_count": views,
                "shares_count": 6,
                "comments_count": 4,
                "render_version_id": f"rv-win-{j}",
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
    # New replication tasks queued for GENERAL & LUXURY with 14d TTL
    pending_targets = {t["target_niche"] for t in pb["replication_queue"] if t["status"] == "PENDING"}
    assert pending_targets == {"GENERAL", "LUXURY"}
    assert "opener:best_interior_question" in pb["replicated_source_ids"]
    # 16 matured videos triggered Playbook refresh
    assert pb["matured_videos_at_refresh"] == 16
    assert pb["version"] == 2


def test_global_pool_seeds_from_general_and_skips_none_lifts():
    t0 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    # Legacy per-niche state (no GLOBAL key yet) with expired and unexpired cooldowns
    prev_state = {
        "GENERAL": {
            "champion": {"hook_type": "LOCATION_FIRST", "duration_bucket": "SHORT_25_30"},
            "render_count": 42,
            "active_test": {
                "started_at": t0.isoformat(),
                "dimension": "hook_type",
                "challenger_value": "STORY_HOOK",
            },
            "cooldowns": {
                "hook_type:LUXURY_LIFESTYLE": (now + timedelta(days=5)).isoformat(),
                "duration_bucket:LONG_40_50": (now - timedelta(days=1)).isoformat(),  # expired
            },
        },
        "AFFORDABLE": {
            "cooldowns": {
                "hook_type:PRICE_FIRST": (now + timedelta(days=7)).isoformat(),
            },
        },
    }

    # Build cross-niche matured publications:
    # - GENERAL TIKTOK (NULL saves_count / avg_watch_sec) -> 3 champ + 2 chall
    # - AFFORDABLE INSTAGRAM_REELS -> 2 champ + 1 chall
    # - LUXURY TIKTOK -> 1 lone row (no >=2 rows for 30d median -> lift is None, must be skipped)
    pubs = []
    # GENERAL TIKTOK (5 rows -> median views ~200)
    for i in range(3):
        pubs.append({
            "id": f"gen-c-{i}",
            "render_version_id": f"rv-gen-c-{i}",
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(days=i + 1)).isoformat(),
            "views_count": 150,
            "shares_count": 1,
            "comments_count": 1,
            "saves_count": None,
            "avg_watch_sec": None,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "LOCATION_FIRST",
                "duration_bucket": "SHORT_25_30",
            },
        })
    for i in range(2):
        pubs.append({
            "id": f"gen-ch-{i}",
            "render_version_id": f"rv-gen-ch-{i}",
            "channel": "TIKTOK",
            "channel_niche": "GENERAL",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(days=i + 4)).isoformat(),
            "views_count": 320,
            "shares_count": 6,
            "comments_count": 4,
            "saves_count": None,
            "avg_watch_sec": None,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "STORY_HOOK",
                "duration_bucket": "SHORT_25_30",
            },
        })
    # AFFORDABLE INSTAGRAM_REELS (3 rows -> median views 200)
    for i in range(2):
        pubs.append({
            "id": f"aff-c-{i}",
            "render_version_id": f"rv-aff-c-{i}",
            "channel": "INSTAGRAM_REELS",
            "channel_niche": "AFFORDABLE",
            "status": "PUBLISHED",
            "published_at": (t0 + timedelta(days=i + 6)).isoformat(),
            "views_count": 160,
            "shares_count": 1,
            "comments_count": 1,
            "saves_count": 2,
            "render_versions": {
                "created_at": (t0 + timedelta(hours=1)).isoformat(),
                "hook_type": "LOCATION_FIRST",
                "duration_bucket": "SHORT_25_30",
            },
        })
    pubs.append({
        "id": "aff-ch-0",
        "render_version_id": "rv-aff-ch-0",
        "channel": "INSTAGRAM_REELS",
        "channel_niche": "AFFORDABLE",
        "status": "PUBLISHED",
        "published_at": (t0 + timedelta(days=9)).isoformat(),
        "views_count": 400,
        "shares_count": 8,
        "comments_count": 6,
        "saves_count": 16,
        "render_versions": {
            "created_at": (t0 + timedelta(hours=1)).isoformat(),
            "hook_type": "STORY_HOOK",
            "duration_bucket": "SHORT_25_30",
        },
    })
    # Lone LUXURY TIKTOK row (no 30d median -> compute_creative_lift skipped)
    pubs.append({
        "id": "lux-lone",
        "render_version_id": "rv-lux-lone",
        "channel": "TIKTOK",
        "channel_niche": "LUXURY",
        "status": "PUBLISHED",
        "published_at": (t0 + timedelta(days=10)).isoformat(),
        "views_count": 9999,
        "shares_count": 50,
        "comments_count": 20,
        "render_versions": {
            "created_at": (t0 + timedelta(hours=1)).isoformat(),
            "hook_type": "LOCATION_FIRST",
            "duration_bucket": "SHORT_25_30",
        },
    })

    res = compute_adaptive_selection(
        pubs,
        channel_niche="AFFORDABLE",
        prev_state=prev_state,
        now=now,
    )
    assert "GLOBAL" in res["updated_state"]
    g = res["updated_state"]["GLOBAL"]
    # Seeded render_count starts at 0 and increments to 1 on this call
    assert g["render_count"] == 1
    # Unexpired cooldowns from legacy niches were unioned; expired dropped
    assert "hook_type:LUXURY_LIFESTYLE" in g["cooldowns"]
    assert "hook_type:PRICE_FIRST" in g["cooldowns"]
    assert "duration_bucket:LONG_40_50" not in g["cooldowns"]
    # Cross-niche pool reached 5 champ / 3 chall (lone LUXURY row skipped) and promoted STORY_HOOK
    assert res["verdict"] == "PROMOTED"
    assert g["champion"]["hook_type"] == "STORY_HOOK"
    assert res["history"][-1]["champion_samples"] == 5
    assert res["history"][-1]["challenger_samples"] == 3


def test_playbook_blocks_sub_threshold_proven_and_anti_patterns():
    from src.worker.adaptive_optimizer import update_creative_playbook

    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    pub_ts = (now - timedelta(days=4)).isoformat()

    def _row(idx, niche, views, opener, mode="EXPLOIT", shares=1, comments=1):
        return {
            "channel": "TIKTOK",
            "channel_niche": niche,
            "status": "PUBLISHED",
            "published_at": pub_ts,
            "views_count": views,
            "shares_count": shares,
            "comments_count": comments,
            "render_version_id": f"rv-{opener}-{idx}",
            "render_versions": {
                "ab_metadata": {
                    "explore_mode": mode,
                    "creative_tags": {"opener_type": opener, "pacing_profile": "fast", "concept_summary_az": opener},
                }
            },
        }

    pubs = []
    # Baseline rows across GENERAL and AFFORDABLE (median = 100 views, 10 shares/1k, 10 comments/1k)
    for i in range(6):
        niche = "GENERAL" if i % 2 == 0 else "AFFORDABLE"
        pubs.append(_row(i, niche, 100, "baseline", shares=1, comments=1))
    # Sub-threshold opener: n=4 across 2 niches (must NOT promote)
    for i in range(4):
        niche = "GENERAL" if i % 2 == 0 else "AFFORDABLE"
        pubs.append(_row(i, niche, 250, "sub_n4", shares=5, comments=5))
    # Sub-threshold opener: n=6 in ONLY 1 niche (must NOT promote)
    for i in range(6):
        pubs.append(_row(i, "LUXURY", 250, "single_niche_high", shares=5, comments=5))
    # Baseline rows for LUXURY so single_niche_high has a median (100 views)
    for i in range(4):
        pubs.append(_row(i + 20, "LUXURY", 100, "baseline_lux", shares=1, comments=1))
    # Qualifying proven opener: n=5 across 2 niches, median lift >= 1.2
    for i in range(5):
        niche = "GENERAL" if i < 3 else "AFFORDABLE"
        pubs.append(_row(i, niche, 250, "valid_proven", shares=5, comments=5))
    # Qualifying anti-pattern opener: n=5 across 2 niches, median lift <= 0.75
    for i in range(5):
        niche = "GENERAL" if i < 3 else "AFFORDABLE"
        pubs.append(_row(i, niche, 50, "valid_anti", shares=0, comments=0))
    # Sub-threshold anti-pattern: n=3 across 2 niches (must NOT appear)
    for i in range(3):
        niche = "GENERAL" if i % 2 == 0 else "AFFORDABLE"
        pubs.append(_row(i, niche, 50, "sub_anti", shares=0, comments=0))

    pb = update_creative_playbook(pubs, prev_playbook={"version": 1, "matured_videos_at_refresh": 0}, now=now)
    proven_openers = {r["opener_type"] for r in pb["proven_rules"]}
    anti_texts = {r["rule_text"] for r in pb["anti_patterns"]}

    assert "valid_proven" in proven_openers
    assert "sub_n4" not in proven_openers
    assert "single_niche_high" not in proven_openers
    assert "valid_anti" in anti_texts
    assert "sub_anti" not in anti_texts


def test_replication_queue_14d_ttl_and_two_confirming_explore_videos():
    from src.worker.adaptive_optimizer import update_creative_playbook

    now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
    pub_ts = (now - timedelta(days=3)).isoformat()
    pubs = []
    # Baseline rows in AFFORDABLE (median = 100 views)
    for i in range(6):
        pubs.append({
            "channel": "TIKTOK",
            "channel_niche": "AFFORDABLE",
            "status": "PUBLISHED",
            "published_at": pub_ts,
            "views_count": 100,
            "shares_count": 1,
            "comments_count": 1,
            "render_version_id": f"rv-base-{i}",
            "render_versions": {"ab_metadata": {"explore_mode": "EXPLOIT", "creative_tags": {"opener_type": "base"}}},
        })
    # Only 1 EXPLORE winner for opener "solo_winner" (must NOT enqueue)
    pubs.append({
        "channel": "TIKTOK",
        "channel_niche": "AFFORDABLE",
        "status": "PUBLISHED",
        "published_at": pub_ts,
        "views_count": 300,
        "shares_count": 6,
        "comments_count": 4,
        "render_version_id": "rv-solo-1",
        "render_versions": {"ab_metadata": {"explore_mode": "EXPLORE", "creative_tags": {"opener_type": "solo_winner"}}},
    })
    # 2 distinct EXPLORE winners for opener "dual_winner" (MUST enqueue with 14d TTL and dedup key opener:dual_winner)
    for idx, (views, shares, comments) in enumerate(((250, 5, 4), (320, 10, 8)), start=1):
        pubs.append({
            "channel": "TIKTOK",
            "channel_niche": "AFFORDABLE",
            "status": "PUBLISHED",
            "published_at": pub_ts,
            "views_count": views,
            "shares_count": shares,
            "comments_count": comments,
            "render_version_id": f"rv-dual-{idx}",
            "render_versions": {
                "ab_metadata": {
                    "explore_mode": "EXPLORE",
                    "creative_tags": {"opener_type": "dual_winner", "pacing_profile": "fast", "concept_summary_az": "Dual"},
                }
            },
        })

    pb = update_creative_playbook(pubs, prev_playbook={"version": 1, "matured_videos_at_refresh": 0}, now=now)
    assert "opener:dual_winner" in pb["replicated_source_ids"]
    assert "opener:solo_winner" not in pb["replicated_source_ids"]

    pending = [t for t in pb["replication_queue"] if t["status"] == "PENDING"]
    assert {t["target_niche"] for t in pending} == {"GENERAL", "LUXURY"}
    for task in pending:
        assert task["blueprint_tags"]["opener_type"] == "dual_winner"
        assert task["source_render_id"] == "rv-dual-2"  # highest lift
        created_dt = datetime.fromisoformat(task["created_at"])
        expires_dt = datetime.fromisoformat(task["expires_at"])
        assert (expires_dt - created_dt) == timedelta(days=14)

