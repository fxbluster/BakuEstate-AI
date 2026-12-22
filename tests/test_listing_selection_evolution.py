from datetime import datetime, timedelta, timezone

from src.ai import seller_filter
from src.scraper.bina_scraper import (
    BinaScraper,
    _build_dynamic_title,
    _classify_deal_type,
    _classify_property_type,
    _classify_renovation_tier,
)
from src.worker.account_router import (
    derive_zone,
    get_account_filter_profile,
    passes_account_filter,
)
from src.worker.adaptive_optimizer import (
    MIN_MATURED_PER_ACCOUNT,
    MIN_MATURED_PER_BUCKET,
    build_selection_bucket,
    compute_static_quality_score,
    select_best_candidate_for_niche,
)


def test_scraper_classification_and_dynamic_titles():
    from src.scraper.bina_filters import export_bina_filter_catalog, pick_rotation_preset

    # Real verified bina.az category IDs (from __NEXT_DATA__)
    assert _classify_property_type({"categoryId": 10}, "Obyekt satılır", "37 m²") == "commercial"
    assert _classify_property_type({"categoryId": 7}, "Ofis satılır", "") == "commercial"
    assert _classify_property_type({"categoryId": 8}, "Qaraj", "") == "garage"
    assert _classify_property_type({"categoryId": 9}, "Torpaq", "") == "land"
    assert _classify_property_type({"categoryId": 5}, "Həyət evi", "") == "house_villa"
    assert _classify_property_type({"categoryId": 3}, "Köhnə tikili", "") == "apartment"
    assert _classify_property_type({"categoryId": 2}, "Yeni tikili", "") == "apartment"
    assert _classify_property_type({"categoryId": 1}, "2 otaqlı mənzil", "") == "apartment"
    assert _classify_property_type(None, "Masazırda kupçalı obyekt", "ofis üçün") == "commercial"
    assert _classify_property_type(None, "19 sot torpaq sahəsi", "Fatmayı") == "land"
    assert _classify_property_type(None, "3 otaqlı həyət evi", "Mərdəkan") == "house_villa"

    cat = export_bina_filter_catalog()
    assert "10" in cat["residential_blocked_category_ids"]
    assert "7" in cat["residential_blocked_category_ids"]
    assert pick_rotation_preset(0)["id"] != pick_rotation_preset(1)["id"]

    assert _classify_deal_type({"leased": True}, "", "") == "rent"
    assert _classify_deal_type({"leased": False}, "", "") == "sale"
    assert _classify_deal_type(None, "Kirayə verilir", "aylıq 600 azn") == "rent"
    assert _classify_deal_type(None, "Satılır", "kupça var") == "sale"
    assert _classify_deal_type(None, "Elan", "") == "unknown"

    assert _classify_renovation_tier("land", {"repair": True}, "əla təmirli") == "unknown"
    assert _classify_renovation_tier("apartment", None, "podmayak təmirsiz") == "unrenovated"
    assert _classify_renovation_tier("apartment", None, "əla təmirli mənzil") == "renovated"

    assert "mənzil" not in _build_dynamic_title("commercial", None, 37.0, "6723453").lower()
    assert "torpaq" in _build_dynamic_title("land", None, None, "6628696").lower()

    scraper = BinaScraper(min_price=0, max_price=0)
    assert "leased=false" in scraper.build_listings_url(1, leased=False)
    assert "leased=true" in scraper.build_listings_url(1, leased=True)
    assert "leased=" not in scraper.build_listings_url(1, leased=None)
    adv_url = scraper.build_listings_url(
        1,
        leased=False,
        category_id=2,
        has_bill_of_sale=True,
        has_mortgage=True,
        has_repair=True,
        location_id=56,
        room_num="3",
        sorting="PRICE_ASC",
    )
    assert "category_id=2" in adv_url
    assert "has_bill_of_sale=true" in adv_url
    assert "has_mortgage=true" in adv_url
    assert "has_repair=true" in adv_url
    assert "location_id=56" in adv_url
    assert "room_num=3" in adv_url
    assert "sorting=PRICE_ASC" in adv_url


def test_seller_filter_fails_closed_when_key_missing(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    verdict = seller_filter.classify_seller_is_owner(
        {"is_owner": True, "contact_type_name": "mülkiyyətçi", "description": "Öz evimdir."}
    )
    assert verdict["is_direct_owner"] is False
    assert verdict["seller_verification_status"] == "unverified_hold"


def test_passes_account_filter_blocks_commercial_rent_hold_low_photos_and_bad_interior():
    profile = get_account_filter_profile("AFFORDABLE")
    base = {
        "is_owner": True,
        "seller_verification_status": "verified_owner",
        "deal_type": "sale",
        "property_type": "apartment",
        "photo_count": 7,
        "is_real_interior_ok": True,
    }
    assert passes_account_filter(base, profile)[0] is True
    assert passes_account_filter({**base, "property_type": "commercial"}, profile)[0] is False
    assert passes_account_filter({**base, "deal_type": "rent"}, profile)[0] is False
    assert passes_account_filter({**base, "seller_verification_status": "unverified_hold"}, profile)[0] is False
    assert passes_account_filter({**base, "photo_count": 3}, profile)[0] is False
    assert passes_account_filter({**base, "is_real_interior_ok": False}, profile)[0] is False

    # Land skips interior check and uses min_photo_count_land=3
    land = {**base, "property_type": "land", "photo_count": 3, "is_real_interior_ok": False}
    assert passes_account_filter(land, profile)[0] is True
    assert passes_account_filter({**land, "photo_count": 2}, profile)[0] is False

    # Legacy row with NULL seller_verification_status falls back to is_owner=true
    legacy = {**base, "seller_verification_status": None, "is_owner": True}
    assert passes_account_filter(legacy, profile)[0] is True
    assert passes_account_filter({**legacy, "is_owner": False}, profile)[0] is False


def test_bucket_collapse_zone_and_static_quality_score():
    assert derive_zone({"district_normalized": "Nəsimi"}) == "central"
    assert derive_zone({"district_normalized": "Masazır"}) == "suburban"
    assert derive_zone({"district_normalized": "Yasamal"}) == "mid"

    assert build_selection_bucket("land", "renovated", "suburban") == "land|suburban"
    assert build_selection_bucket("apartment", "renovated", "central") == "apartment|renovated|central"

    now = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)
    strong = {
        "visual_quality_score": 9.0,
        "has_bill_of_sale": True,
        "area": 90,
        "rooms": 3,
        "district_normalized": "Yasamal",
        "description": "A" * 60,
        "photo_count": 10,
        "created_at": (now - timedelta(hours=2)).isoformat(),
    }
    weak = {
        "visual_quality_score": None,
        "has_bill_of_sale": False,
        "area": 0,
        "rooms": 0,
        "district_normalized": "",
        "description": "short",
        "photo_count": 5,
        "created_at": (now - timedelta(hours=96)).isoformat(),
    }
    assert compute_static_quality_score(strong, now=now) == 95.0
    assert compute_static_quality_score(weak, now=now) < 40.0


def test_outreach_priority_and_cold_start_and_70_30_cycle():
    now = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)
    profile = get_account_filter_profile("GENERAL")

    common = {
        "is_owner": True,
        "seller_verification_status": "verified_owner",
        "deal_type": "sale",
        "photo_count": 8,
        "has_bill_of_sale": True,
        "area": 85,
        "rooms": 2,
        "description": "A" * 60,
        "created_at": now.isoformat(),
    }
    c_win = {**common, "bina_id": "101", "property_type": "apartment", "renovation_tier": "renovated", "district_normalized": "Yasamal", "visual_quality_score": 8.0}
    c_other = {**common, "bina_id": "102", "property_type": "land", "renovation_tier": "unknown", "district_normalized": "Masazır", "visual_quality_score": 9.5}
    c_comm = {**common, "bina_id": "103", "property_type": "apartment", "renovation_tier": "average", "district_normalized": "Yasamal", "visual_quality_score": 4.0, "owner_outreach_status": "COMMISSION_AGREED"}

    # OUTREACH_PRIORITY always beats score/bucket
    picked, _ = select_best_candidate_for_niche([c_win, c_other, c_comm], [], "GENERAL", {}, profile, now=now)
    assert picked["bina_id"] == "103"

    # Cold start (< 30 matured): picks highest static score (c_other 9.5)
    picked, st = select_best_candidate_for_niche([c_win, c_other], [], "GENERAL", {}, profile, now=now)
    assert picked["bina_id"] == "102"
    assert st["GENERAL"]["winning_bucket"] is None

    # Build >= 30 matured pubs where apartment|renovated|mid clearly wins (>= 6 samples)
    matured = []
    for i in range(MIN_MATURED_PER_ACCOUNT):
        is_win = i < MIN_MATURED_PER_BUCKET + 4
        matured.append({
            "status": "PUBLISHED",
            "published_at": (now - timedelta(days=5)).isoformat(),
            "channel_niche": "GENERAL",
            "channel": "TIKTOK",
            "views_count": 5000 if is_win else 800,
            "shares_count": 20 if is_win else 1,
            "comments_count": 10 if is_win else 1,
            "selection_bucket": "apartment|renovated|mid" if is_win else "house_villa|average|mid",
        })

    # Cycle index 0 -> Champion (picks c_win despite lower visual score)
    p0, st0 = select_best_candidate_for_niche([c_win, c_other], matured, "GENERAL", {"enabled": True, "GENERAL": {"cycle_index": 0}}, profile, now=now)
    assert p0["bina_id"] == "101"
    assert st0["GENERAL"]["last_mode"] == "CHAMPION"

    # Cycle index 3 -> Explorer (picks c_other with 0 samples)
    p3, st3 = select_best_candidate_for_niche([c_win, c_other], matured, "GENERAL", {"enabled": True, "GENERAL": {"cycle_index": 3}}, profile, now=now)
    assert p3["bina_id"] == "102"
    assert st3["GENERAL"]["last_mode"] == "EXPLORER"

    # Commercial & rent MUST never leak even through fallback
    bad_only = [
        {**common, "bina_id": "201", "property_type": "commercial", "photo_count": 10},
        {**common, "bina_id": "202", "deal_type": "rent", "property_type": "apartment", "photo_count": 10},
    ]
    none_picked, _ = select_best_candidate_for_niche(bad_only, matured, "GENERAL", {}, profile, now=now)
    assert none_picked is None


def test_repo_get_published_publications_with_metrics_omits_nonexistent_ner_score():
    from unittest.mock import MagicMock
    from src.cloud.supabase_repo import SupabaseRepo

    repo = SupabaseRepo(supabase_url="https://example.supabase.co", supabase_key="svc-test-key", enabled=True)
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = [{"channel": "TIKTOK", "views_count": 200}]
    repo.session.get = MagicMock(return_value=mock_resp)

    rows = repo.get_published_publications_with_metrics("dd6ea89f-919d-51e5-bdd9-2af772a0a5b3", limit=50)
    assert len(rows) == 1
    called_params = repo.session.get.call_args.kwargs["params"]
    assert "ner_score" not in called_params["select"]
    assert "listings(selection_bucket)" in called_params["select"]
    assert "render_versions(" in called_params["select"]
