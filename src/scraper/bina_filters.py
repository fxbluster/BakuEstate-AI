"""Verified live bina.az filter catalog (extracted from __NEXT_DATA__ on 2026-12-22).

Provides:
- Exact category_id -> property_type mapping
- Major Baku district location_id mapping
- Sort / room / boolean feature parameter registry
- Safe per-niche URL filter rotation presets (1 search/account + fallback to unfiltered)
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

BINA_CATEGORIES: Dict[str, Dict[str, Any]] = {
    "1": {"name": "Mənzil", "slug": "menziller", "property_type": "apartment"},
    "2": {"name": "Yeni tikili", "slug": "menziller/yeni-tikili", "property_type": "apartment"},
    "3": {"name": "Köhnə tikili", "slug": "menziller/kohne-tikili", "property_type": "apartment"},
    "5": {"name": "Həyət evi/Bağ evi", "slug": "heyet-evleri", "property_type": "house_villa"},
    "7": {"name": "Ofis", "slug": "ofisler", "property_type": "commercial"},
    "8": {"name": "Qaraj", "slug": "qarajlar", "property_type": "garage"},
    "9": {"name": "Torpaq", "slug": "torpaq", "property_type": "land"},
    "10": {"name": "Obyekt", "slug": "obyektler", "property_type": "commercial"},
}

CATEGORY_ID_TO_PROPERTY_TYPE: Dict[str, str] = {
    cid: meta["property_type"] for cid, meta in BINA_CATEGORIES.items()
}

BINA_BAKU_DISTRICTS: Dict[str, str] = {
    "197": "Abşeron",
    "58": "Binəqədi",
    "16": "Xətai",
    "15": "Xəzər",
    "57": "Qaradağ",
    "10": "Nərimanov",
    "190": "Nəsimi",
    "11": "Nizami",
    "249": "Pirallahı",
    "13": "Sabunçu",
    "12": "Səbail",
    "14": "Suraxanı",
    "56": "Yasamal",
}

BINA_SORT_OPTIONS: Dict[str, str] = {
    "1": "BUMPED_AT_DESC",
    "2": "AREA_ASC",
    "3": "AREA_DESC",
    "4": "PRICE_ASC",
    "5": "PRICE_DESC",
    "6": "PRICE_PER_ARE_ASC",
    "7": "PRICE_PER_ARE_DESC",
}

BINA_ROOM_OPTIONS: List[str] = ["1", "2", "3", "4", "5+"]

BINA_BOOLEAN_FILTERS: List[str] = [
    "leased",
    "has_bill_of_sale",
    "has_mortgage",
    "has_repair",
]

# Blocked category IDs for current 3 residential sale-only accounts (future accounts can override)
RESIDENTIAL_BLOCKED_CATEGORY_IDS: List[str] = ["7", "8", "10"]
RESIDENTIAL_ALLOWED_CATEGORY_IDS: List[str] = ["1", "2", "3", "5", "9"]

# Lightweight search presets rotated across runs (fallback to plain price search if 0 results)
DEFAULT_ROTATION_PRESETS: List[Dict[str, Any]] = [
    {"id": "apt_new_kupca", "category_id": 2, "has_bill_of_sale": True, "has_repair": True, "label": "Yeni tikili + Kupça + Təmir"},
    {"id": "apt_old_kupca", "category_id": 3, "has_bill_of_sale": True, "label": "Köhnə tikili + Kupça"},
    {"id": "apt_any_mortgage", "category_id": 1, "has_mortgage": True, "label": "Mənzil + İpoteka"},
    {"id": "house_villa_kupca", "category_id": 5, "has_bill_of_sale": True, "label": "Həyət evi/Villa + Kupça"},
    {"id": "apt_any_repair", "category_id": 1, "has_repair": True, "label": "Mənzil + Təmirli"},
]


def export_bina_filter_catalog() -> Dict[str, Any]:
    """Serializable catalog persisted into Supabase `agency_settings.niche_rules_json`."""
    return {
        "source": "bina.az/__NEXT_DATA__",
        "verified_date": "2026-12-22",
        "city_id_baku": 1,
        "categories": BINA_CATEGORIES,
        "districts": BINA_BAKU_DISTRICTS,
        "sort_options": BINA_SORT_OPTIONS,
        "rooms": BINA_ROOM_OPTIONS,
        "boolean_filters": BINA_BOOLEAN_FILTERS,
        "residential_allowed_category_ids": RESIDENTIAL_ALLOWED_CATEGORY_IDS,
        "residential_blocked_category_ids": RESIDENTIAL_BLOCKED_CATEGORY_IDS,
        "rotation_presets": DEFAULT_ROTATION_PRESETS,
    }


def pick_rotation_preset(
    cycle_index: int = 0,
    presets: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Selects a deterministic preset for the current run (safe modulo wrap)."""
    pool = presets if (presets and isinstance(presets, list)) else DEFAULT_ROTATION_PRESETS
    return dict(pool[abs(int(cycle_index)) % len(pool)])
