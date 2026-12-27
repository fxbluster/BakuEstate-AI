"""
Immutable VideoGenome schema, canonical SHA-256 hasher, and validation/clamping
helpers for BakuEstate-AI's self-improving Info Day video engine.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field

PlatformVariant = Literal["SHARED", "INSTAGRAM_REELS", "TIKTOK"]
REGISTERED_INFO_STYLES = (
    "reel-studio-v8",
    "diorama-doc-25d",
)
FormatBlueprint = Literal[
    "myth_bust",
    "price_breakdown",
    "mistake_list",
    "comparison",
    "story_case",
]
HookArchetype = Literal[
    "WARNING_LOSS",
    "NUMBER_SHOCK",
    "QUESTION_SPLIT",
    "MYTH_FLIP",
]
PacingBucket = Literal[
    "FAST_18_25",
    "STANDARD_26_34",
    "DEEP_35_45",
]
CtaStyle = Literal[
    "SAVE_SEND",
    "COMMENT_CHOICE",
    "CHECKLIST_DM",
    "SOFT_DISPATCH",
]
ArmRole = Literal["CHAMPION", "CHALLENGER", "EXPLORE", "BASELINE_FALLBACK"]
QaStatus = Literal["PASS", "WARN", "FAIL", "FALLBACK"]

AZERBAIJANI_REQUIRED_GLYPHS = "əıöüğşç₼"

_HASH_IMMUTABLE_FIELDS = (
    "schema_version",
    "platform_variant",
    "renderer_version",
    "reference_ids",
    "format_blueprint",
    "hook_archetype",
    "pacing_bucket",
    "cta_style",
    "palette_json",
    "typography_id",
    "motion_profile",
    "caption_style",
    "voice_id",
    "tts_speed",
    "sfx_pack_id",
    "mutation_diff",
    "mutated_dimension",
)


class MacroGenes(BaseModel):
    """The 4 measured macro-level creative genes tested across experiments."""

    format_blueprint: str = "mistake_list"
    hook_archetype: str = "WARNING_LOSS"
    pacing_bucket: str = "STANDARD_26_34"
    cta_style: str = "SAVE_SEND"


class ReferenceRef(BaseModel):
    sha256: str
    label: str = ""
    dna_version: str = "1.0"


class VideoGenomeSpec(BaseModel):
    """
    Canonical VideoGenome contract.
    Runtime fields (`qa_status`, `qa_report_json`, `arm_role`, `experiment_id`,
    `created_at`) may be attached for transport convenience, but are strictly
    excluded from `compute_genome_spec_hash()`.
    """

    schema_version: int = 1
    parent_genome_id: Optional[str] = None
    platform_variant: PlatformVariant = "SHARED"
    renderer_version: str = "reel-studio-v8"
    reference_ids: List[Dict[str, Any]] = Field(default_factory=list)

    # 4 measured macro-genes
    format_blueprint: str = "mistake_list"
    hook_archetype: str = "WARNING_LOSS"
    pacing_bucket: str = "STANDARD_26_34"
    cta_style: str = "SAVE_SEND"

    # Surface DNA
    palette_json: Dict[str, Any] = Field(default_factory=dict)
    typography_id: str = "v8_editorial"
    motion_profile: str = "v8_cut_2s"
    caption_style: str = "word_stroke_pop"
    voice_id: str = "JBFqnCBsd6RMkjVDRZzb"
    tts_speed: float = 1.00
    sfx_pack_id: str = "v8_sfx"

    # Lineage / OFAT mutation metadata
    mutation_diff: List[Dict[str, Any]] = Field(default_factory=list)
    mutated_dimension: Optional[str] = None

    # Mutable runtime fields (EXCLUDED from genome_spec_hash)
    qa_status: Optional[QaStatus] = None
    qa_report_json: Optional[Dict[str, Any]] = None
    arm_role: Optional[ArmRole] = None
    experiment_id: Optional[str] = None
    created_at: Optional[str] = None


class ReferenceDnaManifest(BaseModel):
    dna_version: str = "1.0"
    sha256: str
    source_filename: str
    extracted_at: str
    video: Dict[str, Any] = Field(default_factory=dict)
    audio: Dict[str, Any] = Field(default_factory=dict)
    visual: Dict[str, Any] = Field(default_factory=dict)
    macro_genes: MacroGenes = Field(default_factory=MacroGenes)
    text_signals_sanitized: Dict[str, Any] = Field(default_factory=dict)


class QaCheck(BaseModel):
    name: str
    actual: Any = None
    threshold: Any = None
    passed: bool = True


class QaReport(BaseModel):
    qa_status: QaStatus
    error_code: Optional[str] = None
    qa_checks: List[QaCheck] = Field(default_factory=list)


def _clamp_tts_speed(val: Any, default: float = 1.00) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num):
        return default
    return round(max(0.70, min(1.30, num)), 2)


def compute_genome_spec_hash(spec: VideoGenomeSpec) -> str:
    """
    Compute canonical SHA-256 hash over immutable creative DNA fields only.
    Excludes `qa_status`, `qa_report_json`, `arm_role`, `experiment_id`, and `created_at`.
    Rounds `tts_speed` to 2 decimal places.
    """
    dumped = spec.model_dump()
    payload: Dict[str, Any] = {}
    for key in _HASH_IMMUTABLE_FIELDS:
        value = dumped.get(key)
        if key == "tts_speed":
            value = round(float(value if value is not None else 1.0), 2)
        payload[key] = value

    canonical = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def validate_and_clamp_info_genome(
    raw: Union[Dict[str, Any], VideoGenomeSpec],
) -> VideoGenomeSpec:
    """
    Validate raw dict/model into a `VideoGenomeSpec`, clamping `tts_speed` into [0.7, 1.3].
    Invalid `platform_variant` values raise Pydantic `ValidationError`.
    """
    if isinstance(raw, VideoGenomeSpec):
        data = raw.model_dump()
    elif isinstance(raw, dict):
        data = dict(raw)
    else:
        raise TypeError("raw must be a dict or VideoGenomeSpec")

    if "tts_speed" in data:
        data["tts_speed"] = _clamp_tts_speed(data.get("tts_speed"))
    return VideoGenomeSpec(**data)
