"""
Pydantic-validated CreativeSpec JSON contract and safe-zone pre-flight clamping
for BakuEstate-AI's Creative Director.
"""

from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field

MotionLiteral = Literal[
    "push_in",
    "push_out",
    "pan_left_to_right",
    "pan_right_to_left",
    "tilt_up",
    "tilt_down",
]
TransitionLiteral = Literal["smoothleft", "smoothright", "fade", "zoomin"]
PacingLiteral = Literal["fast", "balanced", "calm"]
VisualInsertType = Literal["location_card", "price_compare_card"]

_HEX_COLOR_RE = re.compile(r"^#([0-9A-Fa-f]{6})$")
_VALID_MOTIONS = {
    "push_in",
    "push_out",
    "pan_left_to_right",
    "pan_right_to_left",
    "tilt_up",
    "tilt_down",
}
_VALID_TRANSITIONS = {"smoothleft", "smoothright", "fade", "zoomin"}
_VALID_PACING = {"fast", "balanced", "calm"}
_VALID_INSERT_TYPES = {"location_card", "price_compare_card"}


def _clean_text(val: Any, max_len: int) -> str:
    txt = re.sub(r"[\r\n\t\x00-\x1f]+", " ", str(val or "")).strip()
    txt = re.sub(r"\s{2,}", " ", txt)
    if len(txt) > max_len:
        return txt[: max_len - 1].rstrip() + "…"
    return txt


def _clamp_float(val: Any, lo: float, hi: float, default: float) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num):
        return default
    return max(lo, min(hi, num))


def _clamp_int(val: Any, lo: int, hi: int, default: int) -> int:
    try:
        num = int(round(float(val)))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, num))


def hex_to_ass_color(hex_color: Any, default: str = "&H00FFFFFF&") -> str:
    """Converts `#RRGGBB` hex string to ASS `&H00BBGGRR&` format."""
    if not isinstance(hex_color, str):
        return default
    m = _HEX_COLOR_RE.match(hex_color.strip())
    if not m:
        return default
    rrggbb = m.group(1).upper()
    rr, gg, bb = rrggbb[0:2], rrggbb[2:4], rrggbb[4:6]
    return f"&H00{bb}{gg}{rr}&"


class SlideSpec(BaseModel):
    photo_index: int = 0
    photo_path: Optional[str] = None
    motion_profile: MotionLiteral = "push_in"
    transition_to_next: TransitionLiteral = "smoothleft"
    spoken_text: str = ""


class HeroBadgeOverride(BaseModel):
    enabled: bool = True
    hook_text: str = ""
    end_time: float = 3.2


class TopPillOverride(BaseModel):
    enabled: bool = True
    text: str = ""


class CtaBadgeOverride(BaseModel):
    enabled: bool = True
    line1: str = ""
    line2: str = ""
    start_sec_before_end: float = 6.0


class BadgeOverrides(BaseModel):
    hero: HeroBadgeOverride = Field(default_factory=HeroBadgeOverride)
    top_pill: TopPillOverride = Field(default_factory=TopPillOverride)
    cta: CtaBadgeOverride = Field(default_factory=CtaBadgeOverride)


class SubtitleStyle(BaseModel):
    margin_v: int = 540
    font_size: int = 52
    primary_color: str = "#FFFFFF"
    accent_color: str = "#FFD43B"
    extra_highlight_words: List[str] = Field(default_factory=list)


class VisualInsertSpec(BaseModel):
    type: VisualInsertType = "location_card"
    title: str = ""
    body: str = ""
    at_slide_index: int = 1
    y_pos: int = 360


class AIVideoRequest(BaseModel):
    mode: Literal["i2v", "t2v"] = "i2v"
    slide_index: int = 0
    prompt: str = ""


class CreativeTags(BaseModel):
    opener_type: str = "custom"
    pacing_profile: PacingLiteral = "balanced"
    has_interactive_cta: bool = False
    has_visual_insert: bool = False
    concept_summary_az: str = ""


class CreativeSpec(BaseModel):
    slides: List[SlideSpec] = Field(default_factory=list)
    transition_duration: float = 0.5
    badge_overrides: BadgeOverrides = Field(default_factory=BadgeOverrides)
    subtitle_style: SubtitleStyle = Field(default_factory=SubtitleStyle)
    visual_inserts: List[VisualInsertSpec] = Field(default_factory=list)
    ai_video_requests: List[AIVideoRequest] = Field(default_factory=list)
    creative_tags: CreativeTags = Field(default_factory=CreativeTags)


def validate_and_clamp_creative_spec(
    raw: Union[Dict[str, Any], CreativeSpec, None],
    *,
    num_candidate_images: int,
    total_audio_sec: Optional[float] = None,
) -> Optional[CreativeSpec]:
    """
    Validates, sanitizes, and clamps a Gemini-emitted CreativeSpec.
    Returns None when structural invariants fail (`< 2` slides, empty speech, or no images).
    """
    if raw is None or num_candidate_images < 1:
        return None
    if isinstance(raw, CreativeSpec):
        data = raw.model_dump()
    elif isinstance(raw, dict):
        data = dict(raw)
    else:
        return None

    raw_slides = data.get("slides")
    if not isinstance(raw_slides, list) or len(raw_slides) < 2:
        return None

    transition_dur = round(_clamp_float(data.get("transition_duration"), 0.3, 0.8, 0.5), 2)
    max_idx = num_candidate_images - 1

    slides: List[SlideSpec] = []
    for item in raw_slides[:10]:
        if not isinstance(item, dict):
            continue
        p_idx = _clamp_int(item.get("photo_index"), 0, max_idx, 0)
        motion = str(item.get("motion_profile") or "push_in").strip()
        if motion not in _VALID_MOTIONS:
            motion = "push_in"
        trans = str(item.get("transition_to_next") or "smoothleft").strip()
        if trans not in _VALID_TRANSITIONS:
            trans = "smoothleft"
        spoken = _clean_text(item.get("spoken_text"), 320)
        p_path = item.get("photo_path")
        slides.append(
            SlideSpec(
                photo_index=p_idx,
                photo_path=str(p_path) if isinstance(p_path, str) and p_path else None,
                motion_profile=motion,  # type: ignore[arg-type]
                transition_to_next=trans,  # type: ignore[arg-type]
                spoken_text=spoken,
            )
        )

    if len(slides) < 2:
        return None

    # Merge trailing slides if total_audio_sec is too short to satisfy min_slide_dur
    if total_audio_sec is not None and math.isfinite(total_audio_sec) and total_audio_sec > 0:
        min_slide_dur = max(1.2, transition_dur * 2.0)
        while len(slides) > 2:
            required_sec = len(slides) * min_slide_dur - (len(slides) - 1) * transition_dur
            if required_sec <= total_audio_sec + 0.05:
                break
            last = slides.pop()
            if last.spoken_text:
                slides[-1].spoken_text = f"{slides[-1].spoken_text} {last.spoken_text}".strip()

    total_speech = " ".join(s.spoken_text for s in slides).strip()
    if not total_speech:
        return None

    # Badge overrides
    raw_badges = data.get("badge_overrides") if isinstance(data.get("badge_overrides"), dict) else {}
    raw_hero = raw_badges.get("hero") if isinstance(raw_badges.get("hero"), dict) else {}
    raw_pill = raw_badges.get("top_pill") if isinstance(raw_badges.get("top_pill"), dict) else {}
    raw_cta = raw_badges.get("cta") if isinstance(raw_badges.get("cta"), dict) else {}

    badge_overrides = BadgeOverrides(
        hero=HeroBadgeOverride(
            enabled=bool(raw_hero.get("enabled", True)),
            hook_text=_clean_text(raw_hero.get("hook_text"), 80),
            end_time=round(_clamp_float(raw_hero.get("end_time"), 1.8, 4.5, 3.2), 2),
        ),
        top_pill=TopPillOverride(
            enabled=bool(raw_pill.get("enabled", True)),
            text=_clean_text(raw_pill.get("text"), 60),
        ),
        cta=CtaBadgeOverride(
            enabled=bool(raw_cta.get("enabled", True)),
            line1=_clean_text(raw_cta.get("line1"), 50),
            line2=_clean_text(raw_cta.get("line2"), 50),
            start_sec_before_end=round(
                _clamp_float(raw_cta.get("start_sec_before_end"), 4.0, 8.0, 6.0), 2
            ),
        ),
    )

    # Subtitle style
    raw_sub = data.get("subtitle_style") if isinstance(data.get("subtitle_style"), dict) else {}
    p_col = str(raw_sub.get("primary_color") or "#FFFFFF").strip()
    a_col = str(raw_sub.get("accent_color") or "#FFD43B").strip()
    if not _HEX_COLOR_RE.match(p_col):
        p_col = "#FFFFFF"
    if not _HEX_COLOR_RE.match(a_col):
        a_col = "#FFD43B"
    raw_words = raw_sub.get("extra_highlight_words")
    extra_words: List[str] = []
    if isinstance(raw_words, list):
        for w in raw_words[:8]:
            cleaned_w = re.sub(r"[^\wəğıöşüçƏĞİÖŞÜÇ-]", "", str(w or "")).strip()
            if cleaned_w:
                extra_words.append(cleaned_w[:24])

    subtitle_style = SubtitleStyle(
        margin_v=_clamp_int(raw_sub.get("margin_v"), 520, 640, 540),
        font_size=_clamp_int(raw_sub.get("font_size"), 44, 58, 52),
        primary_color=p_col.upper(),
        accent_color=a_col.upper(),
        extra_highlight_words=extra_words,
    )

    # Visual inserts (max 1)
    raw_inserts = data.get("visual_inserts")
    visual_inserts: List[VisualInsertSpec] = []
    if isinstance(raw_inserts, list):
        max_insert_slide = max(1, len(slides) - 2)
        for ins in raw_inserts[:1]:
            if not isinstance(ins, dict):
                continue
            ins_type = str(ins.get("type") or "location_card").strip()
            if ins_type not in _VALID_INSERT_TYPES:
                ins_type = "location_card"
            ins_title = _clean_text(ins.get("title"), 45)
            ins_body = _clean_text(ins.get("body"), 80)
            if not ins_title and not ins_body:
                continue
            visual_inserts.append(
                VisualInsertSpec(
                    type=ins_type,  # type: ignore[arg-type]
                    title=ins_title,
                    body=ins_body,
                    at_slide_index=_clamp_int(ins.get("at_slide_index"), 1, max_insert_slide, 1),
                    y_pos=_clamp_int(ins.get("y_pos"), 220, 1150, 360),
                )
            )

    # Creative tags
    raw_tags = data.get("creative_tags") if isinstance(data.get("creative_tags"), dict) else {}
    opener = re.sub(r"[^a-zA-Z0-9_]", "_", str(raw_tags.get("opener_type") or "custom")).lower()[:40]
    pacing = str(raw_tags.get("pacing_profile") or "balanced").strip().lower()
    if pacing not in _VALID_PACING:
        pacing = "balanced"
    creative_tags = CreativeTags(
        opener_type=opener or "custom",
        pacing_profile=pacing,  # type: ignore[arg-type]
        has_interactive_cta=bool(raw_tags.get("has_interactive_cta", False)),
        has_visual_insert=bool(visual_inserts),
        concept_summary_az=_clean_text(raw_tags.get("concept_summary_az"), 120),
    )

    # AI Video requests (max 2: slide 0 mandatory I2V + optional 1 extra I2V/T2V)
    raw_ai_vids = data.get("ai_video_requests")
    ai_video_requests: List[AIVideoRequest] = []
    if isinstance(raw_ai_vids, list):
        for req in raw_ai_vids[:2]:
            if not isinstance(req, dict):
                continue
            r_mode = str(req.get("mode") or "i2v").strip().lower()
            if r_mode not in ("i2v", "t2v"):
                r_mode = "i2v"
            r_idx = _clamp_int(req.get("slide_index"), 0, len(slides) - 1, 0)
            r_prompt = _clean_text(req.get("prompt"), 280)
            if r_prompt:
                ai_video_requests.append(
                    AIVideoRequest(
                        mode=r_mode,  # type: ignore[arg-type]
                        slide_index=r_idx,
                        prompt=r_prompt,
                    )
                )

    return CreativeSpec(
        slides=slides,
        transition_duration=transition_dur,
        badge_overrides=badge_overrides,
        subtitle_style=subtitle_style,
        visual_inserts=visual_inserts,
        ai_video_requests=ai_video_requests,
        creative_tags=creative_tags,
    )
