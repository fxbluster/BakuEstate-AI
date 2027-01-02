"""BakuEstate Multimodal Vision Analyzer.

Analyzes locally downloaded listing photos using Google Gemini Vision API.
Extracts verified interior and exterior visual attributes to enrich video
generation scripts, avoiding hallucinations and bypassing Cloudflare bot blocks.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import requests
from PIL import Image

logger = logging.getLogger(__name__)

GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_VISION_MODEL = os.getenv("GEMINI_VISION_MODEL", "gemini-3.8-flash")
DEFAULT_VISION_TIMEOUT = 45.0
MAX_IMAGE_DIMENSION = 1080
MAX_VISION_OUTPUT_TOKENS = 3072

VALID_RENOVATION_QUALITIES = {
    "euro",
    "modern_luxury",
    "scandinavian",
    "classic",
    "needs_repair",
    "standard",
}

ROOM_TOUR_ORDER: dict[str, int] = {
    "living_room": 0,
    "kitchen": 1,
    "bedroom": 2,
    "balcony": 3,
    "commercial": 4,
    "yard": 5,
    "hallway": 6,
    "bathroom": 7,
    "exterior": 8,
    "other": 9,
    "floorplan": 10,
}

ROOM_MAX_SLIDES: dict[str, int] = {
    "exterior": 2,
    "yard": 2,
    "living_room": 2,
    "kitchen": 1,
    "bedroom": 2,
    "hallway": 1,
    "bathroom": 1,
    "balcony": 1,
    "commercial": 2,
    "other": 1,
    "floorplan": 1,
}


@dataclass
class PropertyVisualProfile:
    """Encapsulates verified visual characteristics of a property."""

    renovation_quality: str = "standard"  # euro, modern_luxury, scandinavian, classic, needs_repair
    floor_and_ceiling: str = ""           # e.g. natural parquet, stretch ceiling with spotlights
    kitchen_appliances: str = ""          # e.g. built-in Bosch, stone countertop
    view_and_lighting: str = ""           # e.g. panoramic sea/city view, floor-to-ceiling windows
    hook_sentence_az: str = ""            # 1-sentence punchy Azerbaijani marketing hook for video script
    standout_features: list[str] = field(default_factory=list)
    photo_plan: list[dict[str, Any]] = field(default_factory=list)
    creative_plan: Any = None
    is_fallback: bool = False

    def to_dict(self) -> dict[str, Any]:
        """Serializes visual profile to a dictionary."""
        cp_dict = (
            self.creative_plan.model_dump()
            if hasattr(self.creative_plan, "model_dump")
            else (self.creative_plan if isinstance(self.creative_plan, dict) else None)
        )
        return {
            "renovation_quality": self.renovation_quality,
            "floor_and_ceiling": self.floor_and_ceiling,
            "kitchen_appliances": self.kitchen_appliances,
            "view_and_lighting": self.view_and_lighting,
            "hook_sentence_az": self.hook_sentence_az,
            "standout_features": list(self.standout_features),
            "photo_plan": list(self.photo_plan),
            "creative_plan": cp_dict,
            "is_fallback": self.is_fallback,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any] | None) -> PropertyVisualProfile:
        """Deserializes a dictionary into a PropertyVisualProfile instance."""
        if not isinstance(d, dict) or not d:
            return cls(is_fallback=True)

        renovation_raw = str(d.get("renovation_quality") or "standard").strip().lower()
        if renovation_raw not in VALID_RENOVATION_QUALITIES:
            renovation_raw = "standard"

        standout_raw = d.get("standout_features")
        if isinstance(standout_raw, list):
            standout_features = [str(item).strip() for item in standout_raw if item]
        else:
            standout_features = []

        raw_plan = d.get("photo_plan")
        photo_plan: list[dict[str, Any]] = []
        if isinstance(raw_plan, list):
            for entry in raw_plan:
                if isinstance(entry, dict) and entry.get("path"):
                    photo_plan.append(dict(entry))

        return cls(
            renovation_quality=renovation_raw,
            floor_and_ceiling=str(d.get("floor_and_ceiling") or "").strip(),
            kitchen_appliances=str(d.get("kitchen_appliances") or "").strip(),
            view_and_lighting=str(d.get("view_and_lighting") or "").strip(),
            hook_sentence_az=str(d.get("hook_sentence_az") or "").strip(),
            standout_features=standout_features,
            photo_plan=photo_plan,
            is_fallback=bool(d.get("is_fallback", False)),
        )


def select_key_photos(image_paths: Sequence[Path | str]) -> list[Path]:
    """Selects up to 5 representative photos deterministically using index sampling.

    Formula: [0, 1, len//3, len//2, -1], deduplicating indices while preserving order.
    """
    if not image_paths:
        return []

    paths = [Path(p) for p in image_paths]
    n = len(paths)
    if n <= 5:
        return paths

    raw_indices = [0, 1, n // 3, n // 2, -1]
    # Normalize negative index and preserve deterministic order with deduplication
    normalized_indices = [idx if idx >= 0 else n + idx for idx in raw_indices]
    seen = set()
    selected_indices = []
    for idx in normalized_indices:
        if 0 <= idx < n and idx not in seen:
            seen.add(idx)
            selected_indices.append(idx)

    return [paths[i] for i in selected_indices]


def encode_image_to_base64_jpeg(image_path: str | Path, max_dimension: int = MAX_IMAGE_DIMENSION) -> str | None:
    """Reads a local image file, resizes to max_dimension if larger, and encodes to base64."""
    path = Path(image_path)
    if not path.is_file():
        logger.warning("Image path does not exist or is not a file: %s", path)
        return None

    try:
        with Image.open(path) as img:
            width, height = img.size
            if max(width, height) > max_dimension:
                ratio = max_dimension / float(max(width, height))
                new_size = (max(1, int(width * ratio)), max(1, int(height * ratio)))
                resample_filter = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
                resized = img.resize(new_size, resample=resample_filter)
                if resized.mode in ("RGBA", "LA", "P"):
                    resized = resized.convert("RGB")
                buf = io.BytesIO()
                resized.save(buf, format="JPEG", quality=85)
                return base64.b64encode(buf.getvalue()).decode("utf-8")
            else:
                if getattr(img, "format", "").upper() == "JPEG" and img.mode == "RGB":
                    return base64.b64encode(path.read_bytes()).decode("utf-8")
                else:
                    rgb_img = img.convert("RGB") if img.mode in ("RGBA", "LA", "P") else img
                    buf = io.BytesIO()
                    rgb_img.save(buf, format="JPEG", quality=85)
                    return base64.b64encode(buf.getvalue()).decode("utf-8")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to encode image %s to base64: %s", path, exc)
        return None


def _clean_and_parse_json(content: str) -> dict[str, Any]:
    """Safely extracts and parses JSON payload from LLM response text."""
    if not content:
        raise ValueError("Empty content string")

    stripped = content.strip()
    # Strip markdown code fence if present
    match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", stripped)
    if match:
        stripped = match.group(1).strip()

    return json.loads(stripped)


def _compute_dhash(image_path: Path, hash_size: int = 8) -> int | None:
    """Computes a 64-bit difference hash (dHash) for fast near-duplicate detection."""
    try:
        with Image.open(image_path) as img:
            gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.BILINEAR)
            pixels = gray.tobytes()
        bits = 0
        width = hash_size + 1
        for row in range(hash_size):
            offset = row * width
            for col in range(hash_size):
                bits = (bits << 1) | (1 if pixels[offset + col] > pixels[offset + col + 1] else 0)
        return bits
    except Exception:  # noqa: BLE001
        return None


def deduplicate_similar_photos(
    image_paths: Sequence[Path | str],
    max_photos: int = 8,
    hash_threshold: int = 6,
) -> list[Path]:
    """Filters out near-duplicate photos using perceptual dHash, preserving order.

    Falls back gracefully to original paths if PIL cannot decode an image.
    """
    if not image_paths:
        return []

    kept: list[Path] = []
    kept_hashes: list[int] = []
    seen_resolved: set[str] = set()

    for raw in image_paths:
        p = Path(raw)
        resolved = str(p)
        if resolved in seen_resolved:
            continue
        seen_resolved.add(resolved)

        h = _compute_dhash(p) if p.is_file() else None
        if h is not None and any((h ^ prev).bit_count() <= hash_threshold for prev in kept_hashes):
            continue

        kept.append(p)
        if h is not None:
            kept_hashes.append(h)

        if len(kept) >= max_photos:
            break

    return kept or [Path(image_paths[0])]


def _build_ordered_photo_plan(
    candidate_paths: Sequence[Path],
    raw_photos_meta: Any,
    max_slides: int = 8,
) -> list[dict[str, Any]]:
    """Filters duplicates, caps repetitive room types, and orders photos as an architectural tour."""
    if not candidate_paths:
        return []

    meta_by_idx: dict[int, dict[str, Any]] = {}
    if isinstance(raw_photos_meta, list):
        for item in raw_photos_meta:
            if not isinstance(item, dict):
                continue
            try:
                idx = int(item.get("index", -1))
            except (TypeError, ValueError):
                continue
            if 0 <= idx < len(candidate_paths) and idx not in meta_by_idx:
                meta_by_idx[idx] = item

    if not meta_by_idx:
        return []

    entries: list[dict[str, Any]] = []
    for idx, path in enumerate(candidate_paths):
        meta = meta_by_idx.get(idx, {})
        if bool(meta.get("is_duplicate", False)):
            continue
        room_raw = str(meta.get("room_type") or "other").strip().lower()
        room_type = room_raw if room_raw in ROOM_TOUR_ORDER else "other"
        try:
            quality = max(1, min(10, int(meta.get("quality_score", 6))))
        except (TypeError, ValueError):
            quality = 6
        caption_az = str(meta.get("caption_az") or "").strip()
        entries.append({
            "path": str(path),
            "orig_index": idx,
            "room_type": room_type,
            "quality_score": quality,
            "caption_az": caption_az,
        })

    if not entries:
        # Guard: never return empty if candidate_paths exist
        entries = [{
            "path": str(candidate_paths[0]),
            "orig_index": 0,
            "room_type": "other",
            "quality_score": 6,
            "caption_az": "",
        }]

    # Sort by architectural tour order, then highest quality, then original index
    entries.sort(key=lambda e: (ROOM_TOUR_ORDER.get(e["room_type"], 9), -e["quality_score"], e["orig_index"]))

    # Cap per-room repetitions so we never show 3 bathrooms/hallways back-to-back
    room_counts: dict[str, int] = {}
    selected: list[dict[str, Any]] = []
    for e in entries:
        rt = e["room_type"]
        cap = ROOM_MAX_SLIDES.get(rt, 1)
        if room_counts.get(rt, 0) >= cap:
            continue
        room_counts[rt] = room_counts.get(rt, 0) + 1
        selected.append(e)
        if len(selected) >= max_slides:
            break

    # If strict caps left fewer than 3 slides while more non-duplicates exist, top up
    if len(selected) < min(3, len(entries)):
        selected_paths = {s["path"] for s in selected}
        for e in entries:
            if e["path"] not in selected_paths:
                selected.append(e)
                selected_paths.add(e["path"])
                if len(selected) >= min(max_slides, len(entries)):
                    break

    return selected


def order_photos_from_visual_profile(
    image_paths: Sequence[Path | str],
    visual_profile: PropertyVisualProfile | dict[str, Any] | None,
    max_slides: int = 8,
) -> tuple[list[str], list[dict[str, Any]]]:
    """Resolves tour-ordered, deduplicated photo paths and their captions from visual_profile."""
    if not image_paths:
        return [], []

    raw_strs = [str(p) for p in image_paths]
    by_name = {Path(p).name: p for p in raw_strs}
    raw_set = set(raw_strs)

    plan: list[dict[str, Any]] = []
    if isinstance(visual_profile, PropertyVisualProfile):
        plan = list(visual_profile.photo_plan or [])
    elif isinstance(visual_profile, dict):
        plan = list(visual_profile.get("photo_plan") or [])

    ordered_paths: list[str] = []
    ordered_plan: list[dict[str, Any]] = []
    seen: set[str] = set()

    for entry in plan:
        if not isinstance(entry, dict):
            continue
        p_str = str(entry.get("path") or "")
        resolved = p_str if p_str in raw_set else by_name.get(Path(p_str).name)
        if not resolved or resolved in seen:
            continue
        seen.add(resolved)
        ordered_paths.append(resolved)
        ordered_plan.append({**entry, "path": resolved})
        if len(ordered_paths) >= max_slides:
            break

    if ordered_paths:
        return ordered_paths, ordered_plan

    deduped = deduplicate_similar_photos(image_paths, max_photos=max_slides)
    return [str(p) for p in deduped], []


def fallback_order_photos(
    photo_paths: Sequence[Path | str],
    max_slides: int = 8,
) -> list[dict[str, Any]]:
    """Deterministic local fallback photo orderer when Gemini Vision is unavailable.

    Uses Pillow brightness, contrast (stddev), and top-third sky-blue heuristic so
    outdoor/sky-heavy exterior shots are demoted and bright, rich interior shots
    lead as slide 0.
    """
    from PIL import ImageStat

    if not photo_paths:
        return []

    deduped = deduplicate_similar_photos(photo_paths, max_photos=max(max_slides, 8))
    scored: list[dict[str, Any]] = []

    for orig_idx, path in enumerate(deduped):
        p = Path(path)
        score = 5.0
        sky_ratio = 0.0
        brightness = 128.0
        contrast = 40.0
        room_type = "other"

        if p.is_file():
            try:
                with Image.open(p) as im:
                    rgb = im.convert("RGB")
                    rgb.thumbnail((256, 256))
                    w, h = rgb.size
                    gray = rgb.convert("L")
                    g_stat = ImageStat.Stat(gray)
                    brightness = float(g_stat.mean[0])
                    contrast = float(g_stat.stddev[0])

                    # Top-third sky-blue detection (high B, B > R + 18, B >= G - 6, bright)
                    top_h = max(1, h // 3)
                    top_crop = rgb.crop((0, 0, w, top_h))
                    pixels = top_crop.tobytes()
                    total_px = max(1, len(pixels) // 3)
                    sky_px = 0
                    for i in range(0, total_px * 3, 3):
                        r, g, b = pixels[i], pixels[i + 1], pixels[i + 2]
                        if b >= 145 and (b - r) >= 18 and (b - g) >= -8 and r < 235:
                            sky_px += 1
                    sky_ratio = sky_px / float(total_px)

                    # Bright interior heuristic: prefer balanced well-lit frames (115..205)
                    # and rich contrast (35..85); penalize very dark or sky-heavy outdoor shots.
                    bright_score = max(0.0, 1.0 - abs(brightness - 160.0) / 140.0)
                    contrast_score = min(1.0, contrast / 65.0)
                    sky_penalty = 0.0
                    if sky_ratio >= 0.25:
                        sky_penalty = 0.75 + min(0.5, sky_ratio)
                        room_type = "exterior"
                    elif sky_ratio >= 0.14:
                        sky_penalty = 0.35
                        room_type = "exterior"
                    else:
                        room_type = "living_room" if bright_score >= 0.55 and contrast_score >= 0.45 else "other"

                    # Aspect preference: horizontal / 4:3 interior frames slightly preferred
                    aspect_bonus = 0.12 if w >= h else -0.05
                    score = max(1.0, min(10.0, 4.0 + bright_score * 3.0 + contrast_score * 2.2 + aspect_bonus * 2.0 - sky_penalty * 3.5))
            except Exception as exc:  # noqa: BLE001
                logger.debug("fallback_order_photos Pillow inspection failed for %s: %s", p, exc)

        scored.append({
            "path": str(p),
            "orig_index": orig_idx,
            "room_type": room_type,
            "quality_score": int(round(score)),
            "caption_az": "",
            "_sort_score": score,
            "_sky_ratio": sky_ratio,
        })

    scored.sort(
        key=lambda e: (
            1 if e["_sky_ratio"] >= 0.25 else 0,
            -e["_sort_score"],
            e["orig_index"],
        )
    )

    result: list[dict[str, Any]] = []
    for entry in scored[:max_slides]:
        result.append({
            "path": entry["path"],
            "orig_index": entry["orig_index"],
            "room_type": entry["room_type"],
            "quality_score": entry["quality_score"],
            "caption_az": entry["caption_az"],
        })
    return result


def analyze_listing_photos(
    image_paths: Sequence[Path | str],
    api_key: str | None = None,
    timeout: float = DEFAULT_VISION_TIMEOUT,
    *,
    listing: dict[str, Any] | None = None,
    creative_playbook: dict[str, Any] | None = None,
    explore_mode: str = "EXPLOIT",
    replication_blueprint: dict[str, Any] | None = None,
) -> PropertyVisualProfile:
    """Analyzes listing photos via Google Gemini Vision API.

    Performs local perceptual deduplication first, then asks Gemini Vision to
    classify each photo by room type, flag remaining duplicates, write a factual
    1-sentence Azerbaijani caption per photo, and order them as a real-estate tour.
    Retries once on timeout / HTTP 429 / HTTP 5xx / JSON parse error.
    When Gemini Vision fails or key is missing, populates `photo_plan` via
    deterministic local `fallback_order_photos()` while keeping `is_fallback=True`.
    """
    fallback_plan = fallback_order_photos(image_paths, max_slides=8)
    key = (api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")).strip()
    if not key:
        logger.warning("GEMINI_API_KEY is not configured; returning fallback PropertyVisualProfile with local photo ordering.")
        return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

    selected_paths = deduplicate_similar_photos(image_paths, max_photos=8)
    if not selected_paths:
        logger.warning("No image paths provided for vision analysis; returning fallback PropertyVisualProfile.")
        return PropertyVisualProfile(photo_plan=[], is_fallback=True)

    # Encode selected local photos
    encoded_images: list[tuple[Path, str]] = []
    for p in selected_paths:
        b64 = encode_image_to_base64_jpeg(p)
        if b64:
            encoded_images.append((p, b64))

    if not encoded_images:
        logger.warning("None of the selected images could be encoded; returning fallback PropertyVisualProfile.")
        return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

    listing_ctx = ""
    if isinstance(listing, dict) and listing:
        listing_ctx = (
            f"\nELAN MƏLUMATLARI: Başlıq={listing.get('title', '')}, "
            f"Qiymət={listing.get('price', '')} AZN, Ünvan={listing.get('location') or listing.get('address') or 'Bakı'}, "
            f"Otaq={listing.get('rooms', '')}, Sahə={listing.get('area', '')} m², "
            f"Kupça={'Bəli' if listing.get('has_bill_of_sale', True) else 'Qeyd edilməyib'}.\n"
        )

    playbook_ctx = ""
    if isinstance(creative_playbook, dict):
        proven = [r.get("rule_text") for r in (creative_playbook.get("proven_rules") or []) if isinstance(r, dict) and r.get("rule_text")]
        anti = [r.get("rule_text") for r in (creative_playbook.get("anti_patterns") or []) if isinstance(r, dict) and r.get("rule_text")]
        if proven or anti:
            playbook_ctx = f"\nPLAYBOOK QAYDALARI: İşləyənlər={proven[:5]} | İşləməyənlər={anti[:3]}\n"

    mode_upper = str(explore_mode or "EXPLOIT").upper()
    if mode_upper == "REPLICATE" and isinstance(replication_blueprint, dict):
        mode_ctx = f"\nREJİM: REPLICATE — Bu uğurlu konsepti yeni elanın fotolarına uyğunlaşdır: {replication_blueprint}\n"
    elif mode_upper == "EXPLORE":
        mode_ctx = "\nREJİM: EXPLORE — Şablonlara ilişmə, tamamilə təzə kreativ açılış, sürət, sual və vizual kart ideyası yarat!\n"
    else:
        mode_ctx = "\nREJİM: EXPLOIT — Playbook-dakı sübut olunmuş güclü qaydaları tətbiq et.\n"

    prompt_text = (
        "Sən Bakı əmlak bazarında çalışan peşəkar daşınmaz əmlak eksperti, Reels rejissoru və kopirayterisən.\n"
        f"Sənə 0-dan {len(encoded_images) - 1}-ə qədər nömrələnmiş {len(encoded_images)} əmlak fotosu göndərilib.\n"
        f"{listing_ctx}{playbook_ctx}{mode_ctx}"
        "Fotoları diqqətlə analiz et və YALNIZ aşağıdakı sxemdə etibarlı JSON obyekti qaytar:\n"
        "{\n"
        '  "renovation_quality": "euro" | "modern_luxury" | "scandinavian" | "classic" | "needs_repair" | "standard",\n'
        '  "floor_and_ceiling": "döşəmə və tavan detalları (məs: təbii palıd parket, spot işıqlı dartma tavan)",\n'
        '  "kitchen_appliances": "mətbəx mebeli və texnikası (məs: quraşdırılmış Bosch texnika, mərmər tezgah)",\n'
        '  "view_and_lighting": "mənzərə və təbii işıqlandırma (məs: panoramik şəhər mənzərəsi, vitraj pəncərələr)",\n'
        '  "hook_sentence_az": "Azərbaycan dilində təbii, inandırıcı və cəlbedici 1 cümləlik video açılış cümləsi (klischesiz)",\n'
        '  "standout_features": ["fotolarda real görünən 3–5 əsas üstünlük"],\n'
        '  "photos": [\n'
        "    {\n"
        '      "index": 0,\n'
        '      "room_type": "exterior" | "yard" | "living_room" | "kitchen" | "bedroom" | "hallway" | "bathroom" | "balcony" | "commercial" | "floorplan" | "other",\n'
        '      "is_duplicate": false,\n'
        '      "quality_score": 8,\n'
        '      "caption_az": "Bu konkret şəkildə real görünən detal haqqında 1 qısa, təbii Azərbaycan cümləsi"\n'
        "    }\n"
        "  ],\n"
        '  "creative_plan": {\n'
        '    "transition_duration": "<0.3 ile 0.8 arasinda sec>",\n'
        '    "slides": [{"photo_index": "<0..N-1>", "motion_profile": "push_in"|"push_out"|"pan_left_to_right"|"pan_right_to_left"|"tilt_up"|"tilt_down", "transition_to_next": "smoothleft"|"smoothright"|"fade"|"zoomin", "spoken_text": "Bu kadra uyğun təbii Azərbaycan səsləndirmə cümlələri"}],\n'
        '    "badge_overrides": {"hero": {"enabled": true, "hook_text": "<kreativ qisa giris basligi>", "end_time": "<1.8 ile 4.5 arasinda>"}, "top_pill": {"enabled": true, "text": "<qisa melumat ve ya bos>"}, "cta": {"enabled": true, "line1": "<qisa cagirish 1>", "line2": "<qisa cagirish 2>", "start_sec_before_end": "<4.0 ile 8.0 arasinda>"}},\n'
        '    "subtitle_style": {"margin_v": "<520 ile 640 arasinda>", "font_size": "<44 ile 58 arasinda>", "primary_color": "<#RRGGBB>", "accent_color": "<elan ruhuna uygun #RRGGBB>", "extra_highlight_words": []},\n'
        '    "visual_inserts": [],\n'
        '    "ai_video_requests": [{"mode": "i2v", "slide_index": 0, "prompt": "<English cinematic camera motion prompt strictly preserving the real photo, no text/people>"}, {"mode": "i2v"|"t2v", "slide_index": 1, "prompt": "<English creative motion prompt for another real photo OR atmospheric Baku/lifestyle b-roll>"}],\n'
        '    "creative_tags": {"opener_type": "<unikal snake_case tag>", "pacing_profile": "fast"|"balanced"|"calm", "has_interactive_cta": "<true|false>", "has_visual_insert": "<true|false>", "concept_summary_az": "1 cümləlik kreativ izah"}\n'
        "  }\n"
        "}\n"
        "QAYDALAR:\n"
        "- Hər foto üçün `photos` siyahısında uyğun `index` daxil et.\n"
        "- `creative_plan.slides` minimum 3, maksimum 8 slayddan ibarət olsun; ən cəlbedici şəkli 1-ci qoy.\n"
        "- AI VİDEO BÜDCƏSİ (günlük 10,000 kredit / hesab, MİNİMUM 8,000 kredit = 2 klip): `ai_video_requests` içində 2 klip MÜTLƏQDİR! 1-ci klip (`slide_index: 0`, `mode: \"i2v\"`, 4,000 kredit) mütləq ilk real foto olmalıdır — ingiliscə kamera hərəkəti promptu yaz. 2-ci klip (4,000 kredit, toplam 8,000 kredit) üçün TAM KREATİVLİK göstər: istəsən digər güclü real şəkli canlandır (`slide_index >= 1`, `mode: \"i2v\"`), istəsən də mövzuya uyğun atmosferik Bakı/mühit/dəniz/məhəllə/həyat tərzi b-roll əlavə et (`mode: \"t2v\"`). Real mənzilin içini `t2v` ilə uydurma. QEYD: Hər AI klip 4 saniyədir; AI klip qoyduğun slaydların `spoken_text`-i yığcam (təxminən 4–6 saniyəlik) yaz ki, kadr axıcı və təbii qalsın.\n"
        "- Ümumi səsləndirmə təbii templə təxminən **22–38 saniyə** tutacaq qədər zəngin və dolğun olsun (15s kimi çox qısa olmasın).\n"
        "- `visual_inserts` default olaraq BOŞ `[]` qalsın! Yalnız yuxarıdakı və aşağıdakı kartlarda olmayan əlavə faydalı fakt (məsələn, qiymət müqayisəsi və ya metro məsafəsi) göstərmək lazım olanda maksimum 1 kart əlavə et — hər videoya eyni 'Ünvan' qutusu qoyma.\n"
        "- `transition_duration`, `font_size`, `accent_color`, `margin_v`, `motion_profile` və `transition_to_next` dəyərlərini şablon kimi təkrarlama, hər elanın xarakterinə uyğun özün seç.\n"
        "- Fotolarda görünməyən heç bir detalı uydurma, kupça yoxdursa kupçalı yazma.\n"
        "- Yalnız düzgün JSON qaytar."
    )

    parts: list[dict[str, Any]] = [{"text": prompt_text}]
    for _, b64 in encoded_images:
        parts.append({
            "inline_data": {
                "mime_type": "image/jpeg",
                "data": b64,
            }
        })

    model_name = (os.getenv("GEMINI_VISION_MODEL") or DEFAULT_VISION_MODEL).strip()
    endpoint = f"{GEMINI_API_BASE_URL}/{model_name}:generateContent"
    effective_timeout = max(45.0, float(timeout or DEFAULT_VISION_TIMEOUT))

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": parts,
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.85 if mode_upper == "EXPLORE" else 0.65,
            "maxOutputTokens": MAX_VISION_OUTPUT_TOKENS,
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }

    headers = {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
    }

    candidate_list = [p for p, _ in encoded_images]
    for attempt in range(2):
        try:
            response = requests.post(
                endpoint,
                headers=headers,
                json=payload,
                timeout=effective_timeout,
            )

            if response.status_code != 200:
                logger.warning(
                    "Gemini Vision API returned HTTP %s (attempt %d/2): %s",
                    response.status_code,
                    attempt + 1,
                    response.text[:250],
                )
                if attempt == 0 and (response.status_code == 429 or response.status_code >= 500):
                    continue
                return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

            data = response.json()
            candidates = data.get("candidates", [])
            if not candidates:
                logger.warning("Gemini Vision API response contained no candidates: %s", data)
                return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

            resp_parts = candidates[0].get("content", {}).get("parts", [])
            message_content = "".join(
                str(part.get("text", "")) for part in resp_parts if isinstance(part, dict)
            )
            try:
                parsed_dict = _clean_and_parse_json(message_content)
            except Exception as parse_exc:  # noqa: BLE001
                logger.warning(
                    "Gemini Vision JSON parse failed (attempt %d/2): %s",
                    attempt + 1,
                    parse_exc,
                )
                if attempt == 0:
                    continue
                return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

            profile = PropertyVisualProfile.from_dict(parsed_dict)
            profile.photo_plan = _build_ordered_photo_plan(
                candidate_list,
                parsed_dict.get("photos") if isinstance(parsed_dict, dict) else None,
            )
            if not profile.photo_plan:
                profile.photo_plan = list(fallback_plan)
            raw_creative = parsed_dict.get("creative_plan") if isinstance(parsed_dict, dict) else None
            if isinstance(raw_creative, dict):
                from src.ai.creative_spec import validate_and_clamp_creative_spec

                validated_cp = validate_and_clamp_creative_spec(
                    raw_creative,
                    num_candidate_images=len(candidate_list),
                )
                if validated_cp is not None:
                    for slide in validated_cp.slides:
                        slide.photo_path = str(candidate_list[slide.photo_index])
                    profile.creative_plan = validated_cp
            profile.is_fallback = False
            return profile

        except requests.exceptions.Timeout as exc:
            logger.warning(
                "Gemini Vision API request timed out after %.1fs (attempt %d/2): %s",
                effective_timeout,
                attempt + 1,
                exc,
            )
            if attempt == 0:
                continue
            return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)
        except requests.exceptions.RequestException as exc:
            logger.warning("Gemini Vision API network error (attempt %d/2): %s", attempt + 1, exc)
            if attempt == 0:
                continue
            return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Unexpected error during vision analysis: %s", exc)
            return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)

    return PropertyVisualProfile(photo_plan=fallback_plan, is_fallback=True)


def analyze_property_photos(
    image_paths: Sequence[Path | str],
    api_key: str | None = None,
    timeout: float = DEFAULT_VISION_TIMEOUT,
    **kwargs: Any,
) -> PropertyVisualProfile:
    """Alias for analyze_listing_photos()."""
    return analyze_listing_photos(image_paths, api_key=api_key, timeout=timeout, **kwargs)


def _pick_evenly_spaced_sources(sources: List[Any], max_images: int = 3) -> List[Any]:
    """Selects cover (index 0) plus evenly spaced remaining photos without downloading all."""
    if not sources or max_images <= 0:
        return []
    if len(sources) <= max_images:
        return list(sources)
    if max_images == 1:
        return [sources[0]]
    chosen = [sources[0]]
    rem = sources[1:]
    slots = max_images - 1
    for i in range(slots):
        idx = int(round(i * (len(rem) - 1) / max(1, slots - 1))) if slots > 1 else 0
        chosen.append(rem[idx])
    return chosen


def score_candidate_photos(
    image_sources: List[Any],
    listing: Dict[str, Any],
    *,
    max_images: int = 3,
    api_key: Optional[str] = None,
    fetch_fn: Optional[Any] = None,
    timeout: float = 12.0,
) -> Optional[Dict[str, Any]]:
    """
    Stage-2 cost-capped Vision photo-quality scorer (<= 3 low-detail images per listing).
    Accepts local paths or remote URLs (when `fetch_fn(url)` returning bytes is supplied).
    Returns strict dict `{visual_quality_score, renovation_tier, is_real_interior_ok, reason_az}`
    or `None` on missing key, error, timeout, or malformed JSON (zero retry loop).
    """
    resolved_key = (
        api_key
        or os.getenv("GEMINI_API_KEY")
        or os.getenv("GOOGLE_API_KEY")
        or ""
    ).strip()
    if not resolved_key or not image_sources:
        return None

    picked = _pick_evenly_spaced_sources(list(image_sources), max_images=min(3, max(1, int(max_images))))
    encoded_b64: List[str] = []
    for src in picked:
        if isinstance(src, (str, Path)) and Path(str(src)).is_file():
            b64 = encode_image_to_base64_jpeg(str(src), max_dimension=512)
            if b64:
                encoded_b64.append(b64)
        elif isinstance(src, str) and src.startswith(("http://", "https://")) and callable(fetch_fn):
            try:
                raw_bytes = fetch_fn(src)
                if raw_bytes:
                    import base64 as _b64
                    import io as _io
                    from PIL import Image as _Image

                    with _Image.open(_io.BytesIO(raw_bytes)) as img:
                        img = img.convert("RGB")
                        img.thumbnail((512, 512))
                        buf = _io.BytesIO()
                        img.save(buf, format="JPEG", quality=80)
                        encoded_b64.append(_b64.b64encode(buf.getvalue()).decode("ascii"))
            except Exception as img_exc:  # noqa: BLE001
                logger.debug("Skipping candidate image fetch for scoring: %s", img_exc)

    if not encoded_b64:
        return None

    prop_type = str(listing.get("property_type") or "apartment").strip().lower()
    is_land = prop_type == "land"
    prompt = (
        "Sən Bakı daşınmaz əmlak elanlarının vizual keyfiyyətini qiymətləndirən ekspertisən.\n"
        f"Əmlak növü: {prop_type}. Başlıq: {listing.get('title') or ''}.\n"
        "Yalnız bu fotolara baxaraq JSON qaytar:\n"
        '{"visual_quality_score": 1-10, "renovation_tier": "renovated"|"average"|"unrenovated"|"unknown", '
        '"is_real_interior_ok": true|false, "reason_az": "1 qısa cümlə"}\n'
        + (
            "Torpaq sahəsi olduğu üçün interyer tələb olunmur (is_real_interior_ok: true qoy, renovation_tier: \"unknown\")."
            if is_land
            else "Əgər fotolar çox bulanıq, qaranlıq, yarımçıq söküntü/zibil və ya saxta/loqolu reklam şəklidirsə is_real_interior_ok: false qoy."
        )
    )

    parts: List[Dict[str, Any]] = [{"text": prompt}]
    for b64 in encoded_b64:
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": b64}})

    model_name = (os.getenv("GEMINI_VISION_MODEL") or DEFAULT_VISION_MODEL).strip()
    endpoint = f"{GEMINI_API_BASE_URL}/{model_name}:generateContent"
    try:
        resp = requests.post(
            f"{endpoint}?key={resolved_key}",
            json={
                "contents": [{"parts": parts}],
                "generationConfig": {
                    "temperature": 0.1,
                    "responseMimeType": "application/json",
                    "thinkingConfig": {"thinkingBudget": 0},
                },
            },
            timeout=timeout,
        )
        if resp.status_code != 200:
            logger.warning("score_candidate_photos HTTP %s", resp.status_code)
            return None
        data = resp.json()
        raw_text = "".join(
            str(p.get("text", ""))
            for p in data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            if isinstance(p, dict)
        )
        parsed = _clean_and_parse_json(raw_text)
        if not isinstance(parsed, dict):
            return None
        score = float(parsed.get("visual_quality_score", 5.0))
        score = round(max(1.0, min(10.0, score)), 1)
        reno = "unknown" if is_land else str(parsed.get("renovation_tier") or "unknown").strip().lower()
        if reno not in ("renovated", "average", "unrenovated", "unknown"):
            reno = "unknown"
        interior_ok = None if is_land else bool(parsed.get("is_real_interior_ok", True))
        return {
            "visual_quality_score": score,
            "renovation_tier": reno,
            "is_real_interior_ok": interior_ok,
            "reason_az": str(parsed.get("reason_az") or "").strip()[:160],
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("score_candidate_photos failed (no retry): %s", exc)
        return None


VEO_QA_SUB_SCORE_KEYS = ("warping", "hallucination", "garbled_text", "lighting", "stability")
VEO_QA_PASS_THRESHOLD = 5.8
VEO_QA_MIN_HALLUCINATION = 6.0


def evaluate_veo_clip_strip(
    strip_path: Path | str,
    prompt: str,
    *,
    api_key: str | None = None,
    timeout: float = 25.0,
) -> dict[str, Any]:
    """Evaluates a 4-frame horizontal JPEG strip of a generated Veo clip.

    Reuses the Gemini Vision REST endpoint and DEFAULT_VISION_MODEL.
    - Retries malformed JSON once (2 total attempts). Persistent malformed JSON -> FAIL.
    - HTTP / timeout / network outage or missing API key -> QA_UNAVAILABLE.
    - overall_score = round(min(sub) * 0.4 + mean(sub) * 0.6, 1)
    - PASS iff overall_score >= 7.0 and severe_artifacts == [].
    """
    key = (api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")).strip()
    if not key:
        logger.warning("GEMINI_API_KEY unset; Veo Vision QA returning QA_UNAVAILABLE.")
        return {
            "status": "QA_UNAVAILABLE",
            "sub_scores": None,
            "overall_score": None,
            "severe_artifacts": [],
            "reason": "missing_api_key",
        }

    b64 = encode_image_to_base64_jpeg(strip_path, max_dimension=1280)
    if not b64:
        return {
            "status": "QA_UNAVAILABLE",
            "sub_scores": None,
            "overall_score": None,
            "severe_artifacts": [],
            "reason": "strip_encode_failed",
        }

    eval_prompt = (
        "You are a strict real-estate video QA inspector.\n"
        "You are given a 4-frame horizontal contact strip (0.2s, 1.2s, 2.5s, 3.7s) from a 4-second AI-generated clip.\n"
        f"Original motion prompt: {str(prompt or '').strip()[:400]}\n"
        "Score each criterion from 0 (terrible) to 10 (perfect) and list ONLY deal-breaking severe visual artifacts "
        "(e.g. completely wrong scene/outdoor instead of indoor, melting walls, hallucinated people/furniture, garbled text, black borders). "
        "Do NOT list mild wide-angle lens/perspective softness in severe_artifacts.\n"
        "Return ONLY valid JSON matching this schema:\n"
        '{"sub_scores": {"warping": 0-10, "hallucination": 0-10, "garbled_text": 0-10, '
        '"lighting": 0-10, "stability": 0-10}, "overall_score": 0-10, '
        '"severe_artifacts": [], "reason": "short concise summary"}'
    )

    model_name = (os.getenv("GEMINI_VISION_MODEL") or DEFAULT_VISION_MODEL).strip()
    endpoint = f"{GEMINI_API_BASE_URL}/{model_name}:generateContent"
    headers = {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
    }
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": eval_prompt},
                    {"inline_data": {"mime_type": "image/jpeg", "data": b64}},
                ],
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.1,
            "maxOutputTokens": 512,
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }

    last_parse_error = ""
    for attempt in range(2):
        try:
            resp = requests.post(endpoint, headers=headers, json=payload, timeout=timeout)
        except requests.exceptions.Timeout as exc:
            logger.warning("Veo Vision QA timed out after %.1fs: %s", timeout, exc)
            return {
                "status": "QA_UNAVAILABLE",
                "sub_scores": None,
                "overall_score": None,
                "severe_artifacts": [],
                "reason": "timeout",
            }
        except requests.exceptions.RequestException as exc:
            logger.warning("Veo Vision QA network error: %s", exc)
            return {
                "status": "QA_UNAVAILABLE",
                "sub_scores": None,
                "overall_score": None,
                "severe_artifacts": [],
                "reason": "network_error",
            }

        if resp.status_code != 200:
            logger.warning("Veo Vision QA HTTP %s: %s", resp.status_code, str(resp.text)[:200])
            return {
                "status": "QA_UNAVAILABLE",
                "sub_scores": None,
                "overall_score": None,
                "severe_artifacts": [],
                "reason": f"http_{resp.status_code}",
            }

        try:
            data = resp.json()
            resp_parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            raw_text = "".join(
                str(part.get("text", "")) for part in resp_parts if isinstance(part, dict)
            )
            parsed = _clean_and_parse_json(raw_text)
            if not isinstance(parsed, dict):
                raise ValueError("QA response is not a JSON object")

            raw_sub = parsed.get("sub_scores")
            if not isinstance(raw_sub, dict):
                raise ValueError("QA response missing sub_scores dict")

            sub_scores: dict[str, float] = {}
            for k in VEO_QA_SUB_SCORE_KEYS:
                if k not in raw_sub:
                    raise ValueError(f"QA response missing sub_score '{k}'")
                val = float(raw_sub[k])
                sub_scores[k] = round(max(0.0, min(10.0, val)), 1)

            vals = list(sub_scores.values())
            overall_score = round(min(vals) * 0.4 + (sum(vals) / len(vals)) * 0.6, 1)

            raw_artifacts = parsed.get("severe_artifacts")
            if isinstance(raw_artifacts, list):
                severe_artifacts = [str(a).strip() for a in raw_artifacts if str(a).strip()]
            else:
                severe_artifacts = []

            reason = str(parsed.get("reason") or "").strip()[:240]
            passed = (
                overall_score >= VEO_QA_PASS_THRESHOLD
                and sub_scores.get("hallucination", 10.0) >= VEO_QA_MIN_HALLUCINATION
                and len(severe_artifacts) == 0
            )
            return {
                "status": "PASS" if passed else "FAIL",
                "sub_scores": sub_scores,
                "overall_score": overall_score,
                "severe_artifacts": severe_artifacts,
                "reason": reason,
            }
        except Exception as exc:  # noqa: BLE001
            last_parse_error = str(exc)
            logger.warning("Veo Vision QA malformed JSON (attempt %d/2): %s", attempt + 1, exc)
            continue

    return {
        "status": "FAIL",
        "sub_scores": None,
        "overall_score": None,
        "severe_artifacts": ["malformed_qa_json"],
        "reason": f"malformed_json_after_retry: {last_parse_error}"[:240],
    }


def critique_weekly_contact_sheets(
    top_items: list[dict[str, Any]],
    bottom_items: list[dict[str, Any]],
    *,
    api_key: str | None = None,
    timeout: float = 45.0,
) -> dict[str, Any]:
    """Compares top vs. bottom weekly listing videos and returns max 2 structural proposals.

    Output schema:
    {"proposals": [{"id", "target_pack_id", "change_type", "summary_az", "hypothesis", "evidence_urls"}]}
    """
    key = (api_key or os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")).strip()
    if not key:
        logger.warning("GEMINI_API_KEY unset; critique_weekly_contact_sheets returning empty proposals.")
        return {"proposals": []}

    def _summarize_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        summary: list[dict[str, Any]] = []
        for it in items[:5]:
            if not isinstance(it, dict):
                continue
            summary.append({
                "listing_id": it.get("listing_id") or it.get("bina_id") or "",
                "visual_pack_id": it.get("visual_pack_id") or "",
                "creative_lift": it.get("creative_lift"),
                "avg_watch_sec": it.get("avg_watch_sec"),
                "views_count": it.get("views_count"),
                "saves_count": it.get("saves_count"),
                "shares_count": it.get("shares_count"),
                "comments_count": it.get("comments_count"),
                "veo_qa_status": it.get("veo_qa_status") or "",
                "contact_sheet_url": it.get("contact_sheet_url") or "",
            })
        return summary

    top_summary = _summarize_items(top_items)
    bottom_summary = _summarize_items(bottom_items)

    prompt_text = (
        "Sən BakuEstate-AI-ın həftəlik AI Video Redaktorusan.\n"
        "Aşağıda son 7 günün ən yaxşı (top) və ən zəif (bottom) əmlak videolarının metrikaları və əlaqə vərəqləri (contact sheets) verilib.\n"
        f"TOP: {json.dumps(top_summary, ensure_ascii=False)}\n"
        f"BOTTOM: {json.dumps(bottom_summary, ensure_ascii=False)}\n"
        "Vizual struktura əsasən MAKSİMUM 2 konkret, sınanabilir təkmilləşdirmə təklifi qaytar.\n"
        "YALNIZ bu JSON sxemində cavab ver:\n"
        '{"proposals": [{"id": "prop_1", "target_pack_id": "overlay_v3", '
        '"change_type": "overlay_pack" | "editorial_beat", '
        '"summary_az": "qısa Azərbaycan izahı", '
        '"hypothesis": "ölçülə bilən retention/save hipotezi", '
        '"evidence_urls": ["..."]}]}'
    )

    parts: list[dict[str, Any]] = [{"text": prompt_text}]
    for group_items in (top_items[:5], bottom_items[:5]):
        for it in group_items:
            if not isinstance(it, dict):
                continue
            local_path = it.get("contact_sheet_path")
            if local_path and Path(str(local_path)).is_file():
                b64 = encode_image_to_base64_jpeg(Path(str(local_path)), max_dimension=1080)
                if b64:
                    parts.append({"inline_data": {"mime_type": "image/jpeg", "data": b64}})

    model_name = (os.getenv("GEMINI_VISION_MODEL") or DEFAULT_VISION_MODEL).strip()
    endpoint = f"{GEMINI_API_BASE_URL}/{model_name}:generateContent"
    headers = {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
    }
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.3,
            "maxOutputTokens": 1536,
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }

    try:
        resp = requests.post(endpoint, headers=headers, json=payload, timeout=timeout)
        if resp.status_code != 200:
            logger.warning("critique_weekly_contact_sheets HTTP %s: %s", resp.status_code, str(resp.text)[:200])
            return {"proposals": []}
        data = resp.json()
        resp_parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        raw_text = "".join(
            str(part.get("text", "")) for part in resp_parts if isinstance(part, dict)
        )
        parsed = _clean_and_parse_json(raw_text)
        raw_proposals = parsed.get("proposals") if isinstance(parsed, dict) else None
        if not isinstance(raw_proposals, list):
            return {"proposals": []}

        proposals: list[dict[str, Any]] = []
        for idx, item in enumerate(raw_proposals[:2]):
            if not isinstance(item, dict):
                continue
            change_type = str(item.get("change_type") or "overlay_pack").strip().lower()
            if change_type not in ("overlay_pack", "editorial_beat"):
                change_type = "overlay_pack"
            ev_urls = item.get("evidence_urls")
            evidence_urls = [str(u).strip() for u in ev_urls if str(u).strip()] if isinstance(ev_urls, list) else []
            proposals.append({
                "id": str(item.get("id") or f"prop_{idx + 1}").strip()[:64],
                "target_pack_id": str(item.get("target_pack_id") or "overlay_v3").strip()[:64],
                "change_type": change_type,
                "summary_az": str(item.get("summary_az") or "").strip()[:400],
                "hypothesis": str(item.get("hypothesis") or "").strip()[:400],
                "evidence_urls": evidence_urls[:10],
            })
        return {"proposals": proposals}
    except Exception as exc:  # noqa: BLE001
        logger.warning("critique_weekly_contact_sheets failed: %s", exc)
        return {"proposals": []}
