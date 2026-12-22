"""AI-assisted direct-owner vs. broker/agency/developer seller filter for bina.az listings."""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any, Dict, Optional, Tuple

import requests

logger = logging.getLogger(__name__)

GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_SELLER_FILTER_MODEL = os.getenv("GEMINI_SELLER_FILTER_MODEL", "gemini-3.8-flash")

_AGENT_CONTACT_TYPES = (
    "vasitəçi",
    "vasiteci",
    "agent",
    "agentlik",
    "makler",
    "şirkət",
    "sirket",
    "rieltor",
    "broker",
    "mtk",
    "tikinti",
)

_AGENCY_NAME_KEYWORDS = (
    "əmlak",
    "emlak",
    "agent",
    "agentlik",
    "real estate",
    "estate",
    "broker",
    "makler",
    "rieltor",
    "tikinti",
    "şirkət",
    "sirket",
    "mtk",
    "residence",
    "holding",
    "mmc",
    "group",
    "satış ofisi",
    "satis ofisi",
    "alqı-satqı",
    "alqi-satqi",
)

_AGENCY_DESC_PHRASES = (
    "xidmət haqqı",
    "xidmet haqqi",
    "ofis haqqı",
    "ofis haqqi",
    "vasitəçi haqqı",
    "vasiteci haqqi",
    "şirkət haqqı",
    "sirket haqqi",
    "agentliyimiz",
    "şirkətimiz",
    "digər elanlarımıza",
    "diger elanlarimiza",
    "bütün elanlarımız",
    "butun elanlarimiz",
    "satış ofisi",
    "satis ofisi",
    "tikinti şirkəti tərəfindən",
    "tikinti sirketi terefinden",
)

_COMMISSION_PCT_RE = re.compile(r"\b[12]\s*%\s*(?:xidmət|xidmet|ofis|komissiya|haqqı|haqqi)\b", re.IGNORECASE)


def has_agency_or_broker_signals(listing: Dict[str, Any]) -> Tuple[bool, str]:
    """
    Deterministic fast check for clear agency/broker/developer signals.
    Returns (is_rejected, reason_code).
    """
    if listing.get("has_agency_logo"):
        return True, "AGENCY_LOGO"

    agency_name = str(listing.get("agency_name") or "").strip()
    if agency_name:
        return True, f"AGENCY_NAME:{agency_name}"

    contact_type = str(listing.get("contact_type_name") or listing.get("contact_type") or "").strip().lower()
    if any(kw in contact_type for kw in _AGENT_CONTACT_TYPES):
        return True, f"CONTACT_TYPE:{contact_type}"

    contact_name = str(listing.get("contact_name") or "").strip().lower()
    if contact_name and any(kw in contact_name for kw in _AGENCY_NAME_KEYWORDS):
        return True, f"CONTACT_NAME:{contact_name}"

    desc = str(listing.get("description") or "").strip().lower()
    if desc:
        if any(phrase in desc for phrase in _AGENCY_DESC_PHRASES) or _COMMISSION_PCT_RE.search(desc):
            return True, "DESCRIPTION_AGENCY_PHRASE"

    return False, "PASS_FAST_CHECK"


def classify_seller_is_owner(
    listing: Dict[str, Any],
    *,
    api_key: Optional[str] = None,
    timeout: float = 8.0,
) -> Dict[str, Any]:
    """
    Combines deterministic agency/logo checks with Gemini AI classification
    to filter out disguised brokers, agencies, and construction companies.

    Returns dict with keys:
      - is_direct_owner (bool)
      - seller_category (str): OWNER | BROKER_AGENT | AGENCY | DEVELOPER | UNKNOWN
      - confidence (float)
      - reason (str)
      - source (str): deterministic | gemini_ai | fallback
    """
    rejected, fast_reason = has_agency_or_broker_signals(listing)
    if rejected:
        return {
            "is_direct_owner": False,
            "seller_verification_status": "rejected_broker",
            "seller_category": "AGENCY",
            "confidence": 0.99,
            "reason": fast_reason,
            "source": "deterministic",
        }

    base_is_owner = bool(listing.get("is_owner"))
    resolved_key = (
        api_key
        or os.getenv("GEMINI_API_KEY")
        or os.getenv("GOOGLE_API_KEY")
        or ""
    ).strip()

    if not resolved_key:
        # Fail-closed: hold for review instead of auto-promoting without AI verification
        return {
            "is_direct_owner": False,
            "seller_verification_status": "unverified_hold" if base_is_owner else "rejected_broker",
            "seller_category": "UNKNOWN",
            "confidence": 0.0,
            "reason": "NO_GEMINI_KEY_HOLD",
            "source": "fallback",
        }

    contact_name = str(listing.get("contact_name") or "").strip()
    contact_type = str(listing.get("contact_type_name") or listing.get("contact_type") or "").strip()
    title = str(listing.get("title") or "").strip()
    description = str(listing.get("description") or "").strip()[:800]

    prompt = (
        "Sən Azərbaycan daşınmaz əmlak elanlarını yoxlayan ekspert filtrsən.\n"
        "Məqsəd: bu elanı həqiqətən evin/obyektin öz SAHİBİ (mülkiyyətçi) qoyub, yoxsa gizlənmiş "
        "makler, vasitəçi, əmlak agentliyi və ya tikinti şirkəti (MTK/developer) qoyub — onu ayırd etməkdir.\n\n"
        "VACİB QAYDALAR:\n"
        "1. Əgər elan sahibi 'vasitəçilər narahat etməsin', 'maklerlər zəng etməsin', 'öz evimdir', 'sahibindən' yazırsa, bu REAL SAHİBDİR (is_direct_owner: true).\n"
        "2. Əgər əlaqə adı şirkət/agentlik/MTK/rieltor adına bənzəyirsə, yaxud mətndə '1% xidmət haqqı', 'ofis haqqı', "
        "'digər elanlarımız', 'müxtəlif mərtəbələrdə mənzillərimiz var', 'satış ofisi', 'şirkət' kimi ifadələr varsa, "
        "bu makler/agentlik/şirkətdir (is_direct_owner: false).\n"
        "3. Yalnız JSON qaytar.\n\n"
        f"Əlaqə növü (contact_type): {contact_type or 'naməlum'}\n"
        f"Əlaqə adı (contact_name): {contact_name or 'naməlum'}\n"
        f"Başlıq: {title or 'yoxdur'}\n"
        f"Təsvir: {description or 'yoxdur'}\n\n"
        'JSON formatı: {"is_direct_owner": true/false, "seller_category": "OWNER"|"BROKER_AGENT"|"AGENCY"|"DEVELOPER", "confidence": 0.0-1.0, "reason": "qısa səbəb"}'
    )

    url = f"{GEMINI_API_BASE_URL}/{DEFAULT_SELLER_FILTER_MODEL}:generateContent?key={resolved_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }

    try:
        resp = requests.post(url, json=payload, timeout=timeout)
        resp.raise_for_status()
        data = resp.json()
        raw_text = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
        )
        parsed = json.loads(raw_text)
        ai_owner = bool(parsed.get("is_direct_owner"))
        conf = float(parsed.get("confidence", 0.8))
        category = str(parsed.get("seller_category") or ("OWNER" if ai_owner else "BROKER_AGENT"))
        reason = str(parsed.get("reason") or "AI_CLASSIFIED")

        # Fail-closed: require both deterministic owner check and high-confidence AI approval
        if conf < 0.65:
            ver_status = "unverified_hold" if base_is_owner else "rejected_broker"
            final_owner = False
        elif base_is_owner and ai_owner:
            ver_status = "verified_owner"
            final_owner = True
        else:
            ver_status = "rejected_broker"
            final_owner = False
        return {
            "is_direct_owner": final_owner,
            "seller_verification_status": ver_status,
            "seller_category": category,
            "confidence": conf,
            "reason": reason,
            "source": "gemini_ai",
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("Gemini seller filter failed, holding listing as unverified_hold: %s", exc)
        return {
            "is_direct_owner": False,
            "seller_verification_status": "unverified_hold" if base_is_owner else "rejected_broker",
            "seller_category": "UNKNOWN",
            "confidence": 0.0,
            "reason": f"AI_ERROR_HOLD:{type(exc).__name__}",
            "source": "fallback",
        }
