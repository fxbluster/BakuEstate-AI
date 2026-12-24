from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS_DIR = Path(r"C:\Users\HP\Documents\Repos-Hub\Reels-Studio\scripts")
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))


def _import_extractor():
    import ref_dna_extractor

    return ref_dna_extractor


def _fake_probe_ok(video_path: Path):
    return {
        "duration_sec": 29.5,
        "width": 1080,
        "height": 1920,
        "fps": 30.0,
        "cut_count": 13,
        "avg_shot_sec": 2.27,
        "lufs": -14.3,
        "true_peak_dbtp": -1.2,
        "silence_ratio": 0.03,
    }


def _make_analyzer(counter: dict):
    def _analyze(contact_sheet_path: Path, meta: dict):
        counter["calls"] += 1
        return {
            "visual": {
                "palette_hex": ["#F4EEE0", "#111319", "#FBBF24"],
                "layout_density": "high",
                "caption_style": "word_stroke_pop",
            },
            "macro_genes": {
                "format_blueprint": "myth_bust",
                "hook_archetype": "WARNING_LOSS",
                "pacing_bucket": "STANDARD_26_34",
                "cta_style": "SAVE_SEND",
            },
            "text_signals_sanitized": {"word_count_est": 58},
        }

    return _analyze


def test_sha256_cache_skips_analyzer_on_second_run(tmp_path: Path, monkeypatch):
    ext = _import_extractor()
    refs_dir = tmp_path / "references"
    refs_dir.mkdir()
    video = refs_dir / "ref_ok.mp4"
    video.write_bytes(b"fake-video-content-001")

    monkeypatch.setattr(ext, "_probe_and_analyze_media", _fake_probe_ok)
    monkeypatch.setattr(ext, "_build_contact_sheet", lambda vp, out: out)

    counter = {"calls": 0}
    analyzer = _make_analyzer(counter)

    first = ext.extract_reference_dna(video, refs_dir / ".extracted", analyzer_fn=analyzer)
    second = ext.extract_reference_dna(video, refs_dir / ".extracted", analyzer_fn=analyzer)

    assert counter["calls"] == 1
    assert first["sha256"] == second["sha256"]
    assert (refs_dir / ".extracted" / f"{first['sha256']}.json").is_file()


def test_manifest_contains_required_schema_keys(tmp_path: Path, monkeypatch):
    ext = _import_extractor()
    refs_dir = tmp_path / "references"
    refs_dir.mkdir()
    video = refs_dir / "sample.mp4"
    video.write_bytes(b"fake-video-content-002")

    monkeypatch.setattr(ext, "_probe_and_analyze_media", _fake_probe_ok)
    monkeypatch.setattr(ext, "_build_contact_sheet", lambda vp, out: out)

    counter = {"calls": 0}
    manifest = ext.extract_reference_dna(
        video, refs_dir / ".extracted", analyzer_fn=_make_analyzer(counter)
    )

    for key in (
        "dna_version",
        "sha256",
        "source_filename",
        "extracted_at",
        "video",
        "audio",
        "visual",
        "macro_genes",
        "text_signals_sanitized",
    ):
        assert key in manifest

    assert manifest["dna_version"] == "1.0"
    assert manifest["macro_genes"]["hook_archetype"] == "WARNING_LOSS"
    assert manifest["video"]["width"] == 1080
    assert manifest["audio"]["lufs"] == -14.3


def test_corrupt_video_fails_open_and_sibling_succeeds(tmp_path: Path, monkeypatch):
    ext = _import_extractor()
    refs_dir = tmp_path / "references"
    refs_dir.mkdir()
    bad_video = refs_dir / "a_corrupt.mp4"
    good_video = refs_dir / "b_valid.mp4"
    bad_video.write_bytes(b"corrupt-bytes")
    good_video.write_bytes(b"valid-bytes")

    def _selective_probe(vp: Path):
        if vp.name == "a_corrupt.mp4":
            raise RuntimeError("ffprobe failed: Invalid data found when processing input")
        return _fake_probe_ok(vp)

    monkeypatch.setattr(ext, "_probe_and_analyze_media", _selective_probe)
    monkeypatch.setattr(ext, "_build_contact_sheet", lambda vp, out: out)

    counter = {"calls": 0}
    results = ext.scan_references_dir(refs_dir, analyzer_fn=_make_analyzer(counter))

    assert len(results) == 2
    bad_sha = ext.compute_file_sha256(bad_video)
    good_sha = ext.compute_file_sha256(good_video)

    failed_file = refs_dir / ".extracted" / f"{bad_sha}.failed.json"
    ok_file = refs_dir / ".extracted" / f"{good_sha}.json"

    assert failed_file.is_file()
    assert ok_file.is_file()

    failed_payload = json.loads(failed_file.read_text(encoding="utf-8"))
    assert failed_payload["error_code"] == "REF_EXTRACT_FAILED"
    assert failed_payload["sha256"] == bad_sha
    assert counter["calls"] == 1


def test_default_references_dir_respects_env_var(tmp_path: Path, monkeypatch):
    ext = _import_extractor()
    custom = tmp_path / "my_refs"
    monkeypatch.setenv("REELS_STUDIO_REFERENCES_DIR", str(custom))
    assert ext.get_references_dir() == custom
