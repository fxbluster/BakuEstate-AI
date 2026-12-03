"""Tests for deterministic + AI direct-owner seller filter."""

from unittest.mock import MagicMock, patch

from src.ai.seller_filter import classify_seller_is_owner, has_agency_or_broker_signals


def test_rejects_agency_logo_deterministically():
    rejected, reason = has_agency_or_broker_signals(
        {
            "is_owner": False,
            "has_agency_logo": True,
            "contact_type_name": "Mülkiyyətçi",
            "contact_name": "Elşən",
        }
    )
    assert rejected is True
    assert reason == "AGENCY_LOGO"


def test_rejects_disguised_agency_contact_name_and_commission_phrase():
    rej1, _ = has_agency_or_broker_signals(
        {"contact_type_name": "Mülkiyyətçi", "contact_name": "Nərimanov Əmlak Agentliyi"}
    )
    assert rej1 is True

    rej2, _ = has_agency_or_broker_signals(
        {
            "contact_type_name": "Mülkiyyətçi",
            "contact_name": "Kamran",
            "description": "Əla təmirli mənzil. Ofis haqqı 1% təşkil edir.",
        }
    )
    assert rej2 is True


def test_real_owner_saying_no_brokers_passes_fast_check():
    rejected, reason = has_agency_or_broker_signals(
        {
            "is_owner": True,
            "has_agency_logo": False,
            "contact_type_name": "Mülkiyyətçi",
            "contact_name": "Rəşad",
            "description": "Öz evimdir, kupçası var. Vasitəçilər narahat etməsin.",
        }
    )
    assert rejected is False
    assert reason == "PASS_FAST_CHECK"


def test_ai_rejects_disguised_developer_or_broker():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": '{"is_direct_owner": false, "seller_category": "DEVELOPER", "confidence": 0.94, "reason": "Tikinti şirkətinin satış ofisi"}'
                        }
                    ]
                }
            }
        ]
    }
    with patch("src.ai.seller_filter.requests.post", return_value=mock_resp):
        res = classify_seller_is_owner(
            {
                "is_owner": True,
                "contact_type_name": "Mülkiyyətçi",
                "contact_name": "Orxan",
                "title": "3 otaqlı mənzil",
                "description": "Yeni tikili kompleksdə müxtəlif mərtəbələrdə mənzillərimiz mövcuddur.",
            },
            api_key="test-key",
        )
    assert res["is_direct_owner"] is False
    assert res["seller_category"] == "DEVELOPER"
    assert res["source"] == "gemini_ai"


def test_ai_approves_genuine_owner():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": '{"is_direct_owner": true, "seller_category": "OWNER", "confidence": 0.95, "reason": "Şəxsi mülkiyyətçi"}'
                        }
                    ]
                }
            }
        ]
    }
    with patch("src.ai.seller_filter.requests.post", return_value=mock_resp):
        res = classify_seller_is_owner(
            {
                "is_owner": True,
                "contact_type_name": "Mülkiyyətçi",
                "contact_name": "Aynur",
                "title": "2 otaqlı mənzil",
                "description": "Özüm satıram, sənədlər qaydasındadır.",
            },
            api_key="test-key",
        )
    assert res["is_direct_owner"] is True
    assert res["seller_category"] == "OWNER"
    assert res["source"] == "gemini_ai"


def test_ai_error_falls_back_gracefully():
    with patch("src.ai.seller_filter.requests.post", side_effect=RuntimeError("network down")):
        res = classify_seller_is_owner(
            {"is_owner": True, "contact_type_name": "Mülkiyyətçi", "contact_name": "Tural"},
            api_key="test-key",
        )
    assert res["is_direct_owner"] is True
    assert res["source"] == "fallback"
