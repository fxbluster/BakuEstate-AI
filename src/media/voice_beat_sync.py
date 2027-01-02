"""Voice-synchronized editorial beat matcher for listing videos.

Parses SRT subtitle cues and aligns editorial 2-second visual beat cards
to the exact moment each property feature is spoken in the Azerbaijani voiceover.
Falls back deterministically to ``select_editorial_beats()`` when no SRT cues
exist or when no keywords match.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

_SRT_TIME_RE = re.compile(
    r"(?P<sh>\d{1,2}):(?P<sm>\d{2}):(?P<ss>\d{2})[,.](?P<sms>\d{1,3})"
    r"\s*-->\s*"
    r"(?P<eh>\d{1,2}):(?P<em>\d{2}):(?P<es>\d{2})[,.](?P<ems>\d{1,3})"
)

_METRO_RE = re.compile(
    r"(?:(?:m\.|metrosu?|metro)\s*([A-ZƏĞŞÇİÖÜa-zəğşçıöü0-9\s-]{2,24})"
    r"|([A-ZƏĞŞÇİÖÜa-zəğşçıöü][A-ZƏĞŞÇİÖÜa-zəğşçıöü0-9\s-]{1,23})\s+m\.)",
    re.IGNORECASE,
)


def _hms_to_seconds(h: str, m: str, s: str, ms: str) -> float:
    millis = int(ms.ljust(3, "0")[:3])
    return int(h) * 3600 + int(m) * 60 + int(s) + millis / 1000.0


def parse_srt_cues(srt_path: Path | str | None) -> List[Dict[str, Any]]:
    """Parse an SRT file into ``[{"start": float, "end": float, "text": str}]``."""
    if not srt_path:
        return []
    path = Path(srt_path)
    if not path.is_file():
        return []
    try:
        raw = path.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        return []

    cues: List[Dict[str, Any]] = []
    blocks = re.split(r"\r?\n\s*\r?\n", raw.strip())
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        time_idx: Optional[int] = None
        match: Optional[re.Match[str]] = None
        for idx, ln in enumerate(lines):
            m = _SRT_TIME_RE.search(ln)
            if m:
                time_idx = idx
                match = m
                break
        if match is None or time_idx is None:
            continue
        start = _hms_to_seconds(
            match.group("sh"),
            match.group("sm"),
            match.group("ss"),
            match.group("sms"),
        )
        end = _hms_to_seconds(
            match.group("eh"),
            match.group("em"),
            match.group("es"),
            match.group("ems"),
        )
        text = " ".join(lines[time_idx + 1 :]).strip()
        if not text:
            continue
        cues.append({
            "start": round(start, 3),
            "end": round(max(start, end), 3),
            "text": text,
        })
    return cues


def _safe_float(value: Any) -> float:
    try:
        if value is None or value == "":
            return 0.0
        return float(value)
    except (ValueError, TypeError):
        return 0.0


def _format_num(value: float) -> str:
    return f"{int(round(value)):,}".replace(",", " ")


def _extract_metro(listing: Dict[str, Any]) -> Optional[str]:
    for key in ("metro", "nearest_metro", "location", "district_normalized", "address"):
        raw = str(listing.get(key) or "").strip()
        if not raw:
            continue
        m = _METRO_RE.search(raw)
        if m:
            station = (m.group(1) or m.group(2) or "").strip(" ,.;:-")
            if len(station) >= 2:
                return station
    return None


def _build_beat_props(beat_id: str, listing: Dict[str, Any]) -> Dict[str, str]:
    """Builds clean, bounded props dict for a given ``beat_id`` from ``listing``."""
    raw_price = listing.get("price_azn_normalized")
    if raw_price is None:
        raw_price = listing.get("price")
    price_val = _safe_float(raw_price)
    currency = str(listing.get("currency") or "AZN").strip() or "AZN"
    area_val = _safe_float(listing.get("area"))
    rooms_raw = listing.get("rooms")
    floor_raw = listing.get("floor")
    floors_raw = listing.get("floors")
    district = str(listing.get("district_normalized") or listing.get("location") or "").strip()
    metro = _extract_metro(listing) or district

    price_str = f"{_format_num(price_val)} {currency}" if price_val > 0 else "Qiymət razılaşma"
    unit_price = (
        f"{_format_num(price_val / area_val)} AZN/m²"
        if price_val > 0 and area_val > 0
        else price_str
    )
    area_str = f"{int(round(area_val))} m²" if area_val > 0 else "Geniş sahə"
    rooms_str = f"{int(rooms_raw)} otaqlı" if isinstance(rooms_raw, (int, float)) and rooms_raw > 0 else "Açıq plan"
    if isinstance(floor_raw, (int, float)) and isinstance(floors_raw, (int, float)) and floors_raw > 0:
        floor_str = f"{int(floor_raw)} / {int(floors_raw)}"
    elif isinstance(floor_raw, (int, float)):
        floor_str = f"{int(floor_raw)}-ci mərtəbə"
    else:
        floor_str = "Əlverişli mərtəbə"

    mapping: Dict[str, Dict[str, str]] = {
        "price_m2_beat": {
            "price_m2": unit_price,
            "label": "1 m² QİYMƏTİ",
            "value": unit_price,
            "subtitle": f"{price_str} · {area_str}" if price_val > 0 and area_val > 0 else district,
        },
        "kupca_seal_beat": {
            "label": "KUPÇALI",
            "value": "ÇIXARIŞLI",
            "subtitle": "Rəsmi sənəd tam hazırdır",
        },
        "metro_pin_beat": {
            "metro": metro or "Metro yaxınlığı",
            "label": "METRO YAXINLIĞI",
            "value": metro or "Mərkəzi ərazi",
            "subtitle": district or "Əlverişli nəqliyyat",
        },
        "rooms_layout_beat": {
            "label": "OTAQ PLANI",
            "value": rooms_str,
            "subtitle": f"{area_str} · {district}" if district else area_str,
        },
        "area_space_beat": {
            "label": "ÜMUMİ SAHƏ",
            "value": area_str,
            "subtitle": f"{rooms_str} · {unit_price}" if price_val > 0 and area_val > 0 else rooms_str,
        },
        "floor_height_beat": {
            "label": "MƏRTƏBƏ",
            "value": floor_str,
            "subtitle": district or "Rahat yerləşmə",
        },
        "mortgage_ready_beat": {
            "label": "İPOTEKA",
            "value": "YARARLIDIR",
            "subtitle": "Kupçalı · Bank krediti mümkündür",
        },
        "owner_direct_beat": {
            "label": "SAHİBİNDƏN",
            "value": "VASİTƏÇİSİZ",
            "subtitle": "Birbaşa mülkiyyətçi təklifi",
        },
        "urgent_sale_beat": {
            "label": "TƏCİLİ SATIŞ",
            "value": price_str,
            "subtitle": "Bazar qiymətindən aşağı fürsət",
        },
        "renovation_lux_beat": {
            "label": "TƏMİR",
            "value": "KEYFİYYƏTLİ TƏMİR",
            "subtitle": "Dərhal köçmək mümkündür",
        },
        "new_building_beat": {
            "label": "YENİ TİKİLİ",
            "value": "MÜASİR KOMPLEKS",
            "subtitle": district or "Bakı",
        },
        "old_building_beat": {
            "label": "KÖHNƏ TİKİLİ",
            "value": "DAŞ BİNA",
            "subtitle": district or "Mərkəzi rayon",
        },
        "balcony_view_beat": {
            "label": "MƏNZƏRƏ",
            "value": "EYVAN & PANORAMA",
            "subtitle": "İşıqlı və açıq baxış",
        },
        "security_24_7_beat": {
            "label": "TƏHLÜKƏSİZLİK",
            "value": "24/7 MÜHAFİZƏ",
            "subtitle": "Qapalı həyət və kamera sistemi",
        },
        "parking_garage_beat": {
            "label": "PARKİNQ",
            "value": "QARAJ & DAYANACAQ",
            "subtitle": "Rahat avtomobil yeri",
        },
        "kitchen_modern_beat": {
            "label": "MƏTBƏX",
            "value": "ƏŞYALI & MÜASİR",
            "subtitle": "Hazır məişət şəraiti",
        },
        "heating_combi_beat": {
            "label": "İSİTMƏ",
            "value": "KOMBİ & İSTİ DÖŞƏMƏ",
            "subtitle": "Qışda maksimum rahatlıq",
        },
        "land_sot_beat": {
            "label": "TORPAQ SAHƏSİ",
            "value": f"{int(round(area_val / 100))} sot" if area_val >= 100 else area_str,
            "subtitle": "Sənədli və hasarlı sahə",
        },
        "villa_pool_beat": {
            "label": "HƏYƏT EVİ",
            "value": "VİLLA & HOVUZ",
            "subtitle": district or "İstirahət üçün ideal",
        },
        "price_highlight_beat": {
            "label": "QİYMƏT",
            "value": price_str,
            "subtitle": unit_price if price_val > 0 and area_val > 0 else district,
        },
        "district_zone_beat": {
            "label": "YERLƏŞMƏ",
            "value": district or "Bakı",
            "subtitle": "Tələbatlı və rahat ərazi",
        },
        "investment_roi_beat": {
            "label": "İNVESTİSİYA",
            "value": "YÜKSƏK GƏLİR",
            "subtitle": "Kirayə və dəyər artımı potensialı",
        },
        "school_infra_beat": {
            "label": "İNFRASTRUKTUR",
            "value": "MƏKTƏB & BAĞÇA",
            "subtitle": "Ailə üçün əlverişli məhəllə",
        },
        "credit_installment_beat": {
            "label": "ÖDƏNİŞ",
            "value": "KREDİT / HİSSƏLİ",
            "subtitle": "Rahat maliyyə şərtləri",
        },
    }
    return mapping.get(beat_id, {"label": "DETAL", "value": price_str, "subtitle": district})


# Ordered (beat_id, compiled_regex) pairs covering all 24 editorial beats
VOICE_BEAT_RULES: List[Tuple[str, re.Pattern[str]]] = [
    ("kupca_seal_beat", re.compile(r"\b(?:kupça\w*|çıxarış\w*)\b", re.IGNORECASE)),
    ("mortgage_ready_beat", re.compile(r"\bipoteka\w*\b", re.IGNORECASE)),
    ("metro_pin_beat", re.compile(r"\b(?:metro\w*|stansiya\w*)\b", re.IGNORECASE)),
    ("owner_direct_beat", re.compile(r"\b(?:sahibindən|vasitəçisiz|mülkiyyətçi\w*)\b", re.IGNORECASE)),
    ("urgent_sale_beat", re.compile(r"\btəcili\b", re.IGNORECASE)),
    ("credit_installment_beat", re.compile(r"\b(?:kredit\w*|ilkin\s+ödəniş|hissəli)\b", re.IGNORECASE)),
    ("investment_roi_beat", re.compile(r"\b(?:kirayə\w*|investisiya\w*|gəlir\w*)\b", re.IGNORECASE)),
    ("villa_pool_beat", re.compile(r"\b(?:həyət\s+evi|hovuz\w*|villa\w*)\b", re.IGNORECASE)),
    ("land_sot_beat", re.compile(r"\b(?:sot\w*|torpaq\w*)\b", re.IGNORECASE)),
    ("renovation_lux_beat", re.compile(r"\b(?:təmir\w*|dizayn\w*|lüks|premium)\b", re.IGNORECASE)),
    ("new_building_beat", re.compile(r"\b(?:yeni\s+tikili|kompleks\w*)\b", re.IGNORECASE)),
    ("old_building_beat", re.compile(r"\b(?:köhnə\s+tikili|daş\s+bina|stalinka|xruşşovka)\b", re.IGNORECASE)),
    ("balcony_view_beat", re.compile(r"\b(?:eyvan\w*|balkon\w*|panoram\w*|mənzərə\w*)\b", re.IGNORECASE)),
    ("security_24_7_beat", re.compile(r"\b(?:mühafizə\w*|qapalı\s+həyət|təhlükəsiz\w*)\b", re.IGNORECASE)),
    ("parking_garage_beat", re.compile(r"\b(?:qaraj\w*|parkinq\w*|dayanacaq\w*)\b", re.IGNORECASE)),
    ("kitchen_modern_beat", re.compile(r"\b(?:mətbəx\w*|əşyalı|mebel\w*)\b", re.IGNORECASE)),
    ("heating_combi_beat", re.compile(r"\b(?:kombi\w*|isti\s+döşəmə|isitmə\w*)\b", re.IGNORECASE)),
    ("school_infra_beat", re.compile(r"\b(?:məktəb\w*|bağça\w*|infrastruktur\w*)\b", re.IGNORECASE)),
    ("floor_height_beat", re.compile(r"\b(?:mərtəbə\w*)\b", re.IGNORECASE)),
    ("area_space_beat", re.compile(r"(?:\bkvadrat\w*|m²|\bkv\.?\s*m\b)", re.IGNORECASE)),
    ("rooms_layout_beat", re.compile(r"\b(?:otaq|otaqlı)\b", re.IGNORECASE)),
    ("price_m2_beat", re.compile(r"(?:kvadrat\s+qiymət|bir\s+kvadrat|azn\s*/\s*m)", re.IGNORECASE)),
    ("price_highlight_beat", re.compile(r"\b(?:manat\w*|qiymət\w*|azn)\b", re.IGNORECASE)),
    ("district_zone_beat", re.compile(r"\b(?:rayon\w*|qəsəbə\w*|ərazi\w*|mərkəz\w*)\b", re.IGNORECASE)),
]


def match_voice_synced_beats(
    listing: Dict[str, Any],
    srt_path: Optional[Path | str],
    w_start: float,
    w_end: float,
    *,
    available_beat_ids: Optional[Set[str]] = None,
    max_beats: int = 4,
    beat_duration: float = 3.2,
    min_gap: float = 3.6,
    fallback_fn: Optional[Callable[[Dict[str, Any], float, float], List[Dict[str, Any]]]] = None,
) -> List[Dict[str, Any]]:
    """
    Matches spoken Azerbaijani SRT cues to editorial beat cards inside ``[w_start, w_end]``.

    - Places each matched beat at ``start = max(w_start, cue_start - 0.1)``,
      ``end = start + beat_duration``.
    - Enforces non-overlap spacing (``start - prev_start >= min_gap``) and window containment.
    - Filters strictly to ``available_beat_ids`` when provided.
    - Falls back to ``fallback_fn`` (or ``select_editorial_beats``) when SRT is absent
      or yields zero matches.
    """
    w_s = float(w_start)
    w_e = float(w_end)
    if (w_e - w_s) < beat_duration or max_beats <= 0:
        return []

    def _run_fallback() -> List[Dict[str, Any]]:
        if fallback_fn is not None:
            fb_beats = fallback_fn(listing, w_s, w_e)
        else:
            from src.media.ffmpeg_compositor import select_editorial_beats

            fb_beats = select_editorial_beats(listing, w_s, w_e)
        if available_beat_ids is not None:
            fb_beats = [b for b in fb_beats if b.get("beat_id") in available_beat_ids]
        return fb_beats[:max_beats]

    cues = parse_srt_cues(srt_path)
    if not cues:
        return _run_fallback()

    matched: List[Dict[str, Any]] = []
    used_beats: Set[str] = set()
    last_start: Optional[float] = None

    for cue in cues:
        cue_text = cue["text"]
        target_start = max(w_s, float(cue["start"]) - 0.1)
        if target_start + beat_duration > w_e + 1e-6:
            continue
        if last_start is not None and (target_start - last_start) < min_gap:
            continue

        chosen_beat_id: Optional[str] = None
        for beat_id, pattern in VOICE_BEAT_RULES:
            if beat_id in used_beats:
                continue
            if available_beat_ids is not None and beat_id not in available_beat_ids:
                continue
            if pattern.search(cue_text):
                chosen_beat_id = beat_id
                break

        if chosen_beat_id is None:
            continue

        matched.append({
            "beat_id": chosen_beat_id,
            "props": _build_beat_props(chosen_beat_id, listing),
            "start": round(target_start, 2),
            "end": round(target_start + beat_duration, 2),
            "cue_text": cue_text[:80],
        })
        used_beats.add(chosen_beat_id)
        last_start = target_start

        if len(matched) >= max_beats:
            break

    if not matched:
        return _run_fallback()
    return matched
