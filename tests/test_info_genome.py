from __future__ import annotations

import pytest
from pydantic import ValidationError

from src.ai.info_genome import (
    AZERBAIJANI_REQUIRED_GLYPHS,
    MacroGenes,
    PlatformVariant,
    QaCheck,
    QaReport,
    ReferenceDnaManifest,
    VideoGenomeSpec,
    compute_genome_spec_hash,
    validate_and_clamp_info_genome,
)


def _base_spec_dict(**overrides):
    data = {
        "schema_version": 1,
        "platform_variant": "SHARED",
        "renderer_version": "reel-studio-v8@abc123",
        "reference_ids": [{"sha256": "deadbeef", "label": "ref1", "dna_version": "1.0"}],
        "format_blueprint": "myth_bust",
        "hook_archetype": "WARNING_LOSS",
        "pacing_bucket": "STANDARD_26_34",
        "cta_style": "SAVE_SEND",
        "palette_json": {"bg": "#F4EEE0", "accent": "#FBBF24"},
        "typography_id": "v8_editorial",
        "motion_profile": "v8_cut_2s",
        "caption_style": "word_stroke_pop",
        "voice_id": "JBFqnCBsd6RMkjVDRZzb",
        "tts_speed": 1.0,
        "sfx_pack_id": "v8_sfx",
        "mutation_diff": [{"op": "replace", "path": "/hook_archetype", "value": "WARNING_LOSS"}],
        "mutated_dimension": "hook_archetype",
    }
    data.update(overrides)
    return data


def test_required_azerbaijani_glyphs_constant():
    assert AZERBAIJANI_REQUIRED_GLYPHS == "əıöüğşç₼"


def test_compute_genome_spec_hash_deterministic_across_key_order():
    d1 = _base_spec_dict(palette_json={"bg": "#F4EEE0", "accent": "#FBBF24"})
    d2 = _base_spec_dict(palette_json={"accent": "#FBBF24", "bg": "#F4EEE0"})
    s1 = VideoGenomeSpec(**d1)
    s2 = VideoGenomeSpec(**d2)

    h1 = compute_genome_spec_hash(s1)
    h2 = compute_genome_spec_hash(s2)

    assert h1 == h2
    assert len(h1) == 64


def test_compute_genome_spec_hash_ignores_mutable_runtime_fields():
    s1 = VideoGenomeSpec(**_base_spec_dict())
    d2 = _base_spec_dict(
        qa_status="PASS",
        qa_report_json={"checks": []},
        arm_role="CHALLENGER",
        experiment_id="exp-99",
        created_at="2026-12-24T12:00:00Z",
    )
    s2 = VideoGenomeSpec(**d2)

    assert compute_genome_spec_hash(s1) == compute_genome_spec_hash(s2)


def test_compute_genome_spec_hash_rounds_tts_speed_to_two_decimals():
    s1 = VideoGenomeSpec(**_base_spec_dict(tts_speed=1.004))
    s2 = VideoGenomeSpec(**_base_spec_dict(tts_speed=1.001))
    s3 = VideoGenomeSpec(**_base_spec_dict(tts_speed=1.05))

    assert compute_genome_spec_hash(s1) == compute_genome_spec_hash(s2)
    assert compute_genome_spec_hash(s1) != compute_genome_spec_hash(s3)


def test_compute_genome_spec_hash_preserves_azerbaijani_utf8():
    s1 = VideoGenomeSpec(
        **_base_spec_dict(
            mutation_diff=[{"op": "replace", "path": "/note", "value": "əmlak"}]
        )
    )
    s2 = VideoGenomeSpec(
        **_base_spec_dict(
            mutation_diff=[{"op": "replace", "path": "/note", "value": "emlak"}]
        )
    )
    assert compute_genome_spec_hash(s1) != compute_genome_spec_hash(s2)


def test_invalid_platform_variant_raises_validation_error():
    with pytest.raises(ValidationError):
        VideoGenomeSpec(**_base_spec_dict(platform_variant="IG_REELS"))


def test_validate_and_clamp_info_genome_clamps_tts_speed():
    low = validate_and_clamp_info_genome(_base_spec_dict(tts_speed=0.3))
    high = validate_and_clamp_info_genome(_base_spec_dict(tts_speed=2.4))
    mid = validate_and_clamp_info_genome(_base_spec_dict(tts_speed=1.126))

    assert low.tts_speed == 0.7
    assert high.tts_speed == 1.3
    assert mid.tts_speed == 1.13


def test_validate_and_clamp_info_genome_rejects_invalid_platform_variant():
    with pytest.raises(ValidationError):
        validate_and_clamp_info_genome(_base_spec_dict(platform_variant="IG_REELS"))


def test_macro_genes_and_manifest_and_qa_report_models():
    mg = MacroGenes(
        format_blueprint="comparison",
        hook_archetype="NUMBER_SHOCK",
        pacing_bucket="FAST_18_25",
        cta_style="COMMENT_CHOICE",
    )
    manifest = ReferenceDnaManifest(
        dna_version="1.0",
        sha256="a" * 64,
        source_filename="sample.mp4",
        extracted_at="2026-12-24T00:00:00Z",
        video={"duration_sec": 28.0, "width": 1080, "height": 1920, "fps": 30.0},
        audio={"lufs": -14.2, "true_peak_dbtp": -1.3, "silence_ratio": 0.04},
        visual={"palette_hex": ["#111319", "#FBBF24"], "layout_density": "medium"},
        macro_genes=mg,
        text_signals_sanitized={"word_count_est": 60},
    )
    qa = QaReport(
        qa_status="PASS",
        error_code=None,
        qa_checks=[QaCheck(name="lufs", actual=-14.2, threshold="-16..-13", passed=True)],
    )

    assert manifest.macro_genes.format_blueprint == "comparison"
    assert qa.qa_status == "PASS"
    assert qa.qa_checks[0].passed is True
