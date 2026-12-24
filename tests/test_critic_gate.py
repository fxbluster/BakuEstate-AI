from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

SKILL_SCRIPTS_DIR = Path(r"C:\Users\HP\.agents\skills\reel-studio-v8\scripts")
if str(SKILL_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS_DIR))


def _import_critic():
    import critic_gate

    return critic_gate


CLEAN_SVG = '<svg width="1080" height="1920"><rect width="100" height="100" fill="#F4EEE0"/></svg>'
CLEAN_TEXT = "Azərbaycan əmlak bazarı: ₼ ilə ölçülən göstəricilər — qısa, öyrədici, ümumi, şərhsiz, çərçivəli."
CLEAN_SOURCE_NOTE = (
    "Məlumat ümumi maarifləndirmə xarakterlidir; rəsmi qaydaları e-emlak.gov.az / ASAN Xidmətdən dəqiqləşdirin."
)


def test_pre_render_clean_payload_passes():
    cg = _import_critic()
    result, code = cg.run_pre_checks(
        svg_content=CLEAN_SVG,
        text_content=CLEAN_TEXT,
        source_note=CLEAN_SOURCE_NOTE,
        top_bar_y=214,
        right_margin=40,
    )
    assert code == 0
    assert result["qa_status"] == "PASS"
    assert result["error_code"] is None
    assert all(c["pass"] for c in result["qa_checks"])


def test_pre_render_svg_script_fails_mutation_invalid():
    cg = _import_critic()
    bad_svg = '<svg><script>alert(1)</script><rect width="10" height="10"/></svg>'
    result, code = cg.run_pre_checks(
        svg_content=bad_svg,
        text_content=CLEAN_TEXT,
        source_note=CLEAN_SOURCE_NOTE,
        top_bar_y=214,
        right_margin=40,
    )
    assert code == 1
    assert result["qa_status"] == "FAIL"
    assert result["error_code"] == "MUTATION_INVALID"


def test_pre_render_svg_event_handler_and_external_url_fail():
    cg = _import_critic()
    for bad_svg in (
        '<svg><rect onload="evil()" width="10" height="10"/></svg>',
        '<svg><image href="https://evil.example.com/x.png"/></svg>',
    ):
        result, code = cg.run_pre_checks(
            svg_content=bad_svg,
            text_content=CLEAN_TEXT,
            source_note=CLEAN_SOURCE_NOTE,
            top_bar_y=214,
            right_margin=40,
        )
        assert code == 1
        assert result["qa_status"] == "FAIL"
        assert result["error_code"] == "MUTATION_INVALID"


def test_pre_render_missing_azerbaijani_glyph_fails():
    cg = _import_critic()
    missing_glyph_text = "Azerbaycan emlak bazari"  # missing ə, ı, ö, ü, ğ, ş, ç, ₼
    result, code = cg.run_pre_checks(
        svg_content=CLEAN_SVG,
        text_content=missing_glyph_text,
        source_note=CLEAN_SOURCE_NOTE,
        top_bar_y=214,
        right_margin=40,
        available_glyphs="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ıöüğşç₼",
    )
    assert code == 1
    assert result["qa_status"] == "FAIL"
    assert result["error_code"] == "MUTATION_INVALID"


def test_pre_render_safe_zone_and_source_note_checks():
    cg = _import_critic()
    # Both top_bar_y < 204 and right_margin < 196 should fail safe-zone
    res_sz, code_sz = cg.run_pre_checks(
        svg_content=CLEAN_SVG,
        text_content=CLEAN_TEXT,
        source_note=CLEAN_SOURCE_NOTE,
        top_bar_y=148,
        right_margin=40,
    )
    assert code_sz == 1
    assert res_sz["qa_status"] == "FAIL"
    assert res_sz["error_code"] == "QA_SHEET_FAILED"

    # Right margin >= 196 passes even when top_bar_y < 204
    res_rm, code_rm = cg.run_pre_checks(
        svg_content=CLEAN_SVG,
        text_content=CLEAN_TEXT,
        source_note=CLEAN_SOURCE_NOTE,
        top_bar_y=148,
        right_margin=200,
    )
    assert code_rm == 0
    assert res_rm["qa_status"] == "PASS"

    # Missing source_note fails
    res_sn, code_sn = cg.run_pre_checks(
        svg_content=CLEAN_SVG,
        text_content=CLEAN_TEXT,
        source_note="",
        top_bar_y=214,
        right_margin=40,
    )
    assert code_sn == 1
    assert res_sn["qa_status"] == "FAIL"
    assert res_sn["error_code"] == "QA_SHEET_FAILED"


def test_post_render_silence_warn_and_fail_thresholds():
    cg = _import_critic()
    base_metrics = {
        "video_codec": "h264",
        "audio_codec": "aac",
        "width": 1080,
        "height": 1920,
        "file_size_bytes": 12 * 1024 * 1024,
        "duration_drift_sec": 0.2,
        "max_black_sec": 0.0,
        "max_frozen_sec": 0.0,
        "lufs": -14.5,
        "true_peak_dbtp": -1.2,
        "cover_width": 1080,
        "cover_height": 1920,
    }

    warn_res, warn_code = cg.evaluate_post_metrics({**base_metrics, "max_silence_sec": 1.5})
    assert warn_code == 2
    assert warn_res["qa_status"] == "WARN"

    fail_res, fail_code = cg.evaluate_post_metrics({**base_metrics, "max_silence_sec": 2.5})
    assert fail_code == 1
    assert fail_res["qa_status"] == "FAIL"
    assert fail_res["error_code"] == "QA_AUDIO_FAILED"

    ok_res, ok_code = cg.evaluate_post_metrics({**base_metrics, "max_silence_sec": 0.8})
    assert ok_code == 0
    assert ok_res["qa_status"] == "PASS"
    assert ok_res["error_code"] is None


def test_post_render_lufs_dbtp_and_visual_thresholds():
    cg = _import_critic()
    base = {
        "video_codec": "h264",
        "audio_codec": "aac",
        "width": 1080,
        "height": 1920,
        "file_size_bytes": 10 * 1024 * 1024,
        "duration_drift_sec": 0.1,
        "max_black_sec": 0.0,
        "max_frozen_sec": 0.0,
        "lufs": -14.0,
        "true_peak_dbtp": -1.5,
        "max_silence_sec": 0.5,
        "cover_width": 1080,
        "cover_height": 1920,
    }

    res_lufs, code_lufs = cg.evaluate_post_metrics({**base, "lufs": -18.5})
    assert code_lufs == 1 and res_lufs["error_code"] == "QA_AUDIO_FAILED"

    res_peak, code_peak = cg.evaluate_post_metrics({**base, "true_peak_dbtp": -0.3})
    assert code_peak == 1 and res_peak["error_code"] == "QA_AUDIO_FAILED"

    res_black, code_black = cg.evaluate_post_metrics({**base, "max_black_sec": 0.8})
    assert code_black == 1 and res_black["error_code"] == "QA_SHEET_FAILED"

    res_drift, code_drift = cg.evaluate_post_metrics({**base, "duration_drift_sec": 1.4})
    assert code_drift == 1 and res_drift["error_code"] == "QA_SHEET_FAILED"

    res_cov, code_cov = cg.evaluate_post_metrics({**base, "cover_width": 720, "cover_height": 1280})
    assert code_cov == 1 and res_cov["error_code"] == "QA_SHEET_FAILED"


def test_critic_gate_cli_pre_mode(tmp_path: Path):
    svg_file = tmp_path / "clean.svg"
    svg_file.write_text(CLEAN_SVG, encoding="utf-8")
    text_file = tmp_path / "script.txt"
    text_file.write_text(CLEAN_TEXT, encoding="utf-8")

    proc = subprocess.run(
        [
            sys.executable,
            str(SKILL_SCRIPTS_DIR / "critic_gate.py"),
            "--mode",
            "pre",
            "--svg",
            str(svg_file),
            "--text-file",
            str(text_file),
            "--source-note",
            CLEAN_SOURCE_NOTE,
            "--top-bar-y",
            "214",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    assert proc.returncode == 0
    payload = json.loads(proc.stdout)
    assert payload["qa_status"] == "PASS"
    assert isinstance(payload["qa_checks"], list)
