"""Unit tests for src/media/visual_pack_renderer.py and templates/packs/overlay_v2/."""

from __future__ import annotations

import os
import re
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from PIL import Image

from src.media.visual_pack_renderer import (
    PACKS_ROOT,
    evict_pack_cache,
    generate_contact_sheet,
    load_pack_manifest,
    validate_and_clamp_props,
    validate_pack_id,
)

AZ_REQUIRED_GLYPHS = "əƏğĞşŞçÇıİöÖüÜ"


def test_validate_pack_id_rejects_traversal():
    """Traversal, spaces, uppercase, and empty IDs raise ValueError; overlay_v2 resolves inside templates/packs/."""
    for bad_id in ["../etc", "..\\etc", "overlay v2", "UPPER", "", "a", "x" * 33, "-bad", "foo/bar"]:
        with pytest.raises(ValueError):
            validate_pack_id(bad_id)

    resolved = validate_pack_id("overlay_v2")
    assert isinstance(resolved, Path)
    assert resolved.resolve().parent == PACKS_ROOT.resolve()
    assert resolved.name == "overlay_v2"


def test_validate_and_clamp_props_enforces_limits_and_escapes():
    """Props are clamped to manifest max lengths and unsafe markup is preserved as literal escaped text."""
    manifest = load_pack_manifest("overlay_v2")
    raw_props = {
        "title": "T" * 100,
        "district": "D" * 60,
        "price": "9" * 40,
        "specs": "S" * 80,
        "hook_text": "<script>alert(1)</script> " + "H" * 80,
        "cta_line": "C" * 80,
        "phone": "+994 50 123 45 67",
        "price_m2": "2 450 AZN/m²",
        "metro": "Nərimanov",
        "has_bill_of_sale": True,
        "is_urgent": True,
        "is_owner": False,
    }
    clamped = validate_and_clamp_props(manifest, raw_props)
    assert len(clamped["title"]) <= 64
    assert len(clamped["district"]) <= 32
    assert len(clamped["price"]) <= 24
    assert len(clamped["specs"]) <= 48
    assert len(clamped["hook_text"]) <= 60
    assert len(clamped["cta_line"]) <= 48
    # Untrusted HTML must not be silently dropped or executed; kept as literal text
    assert clamped["hook_text"].startswith("<script>alert(1)</script>")


def test_manifest_schema_has_required_safe_zones_and_az_glyphs():
    """Manifest defines 1080x1920 30fps canvas, 4 safe zones, local AZ-safe fonts, and safe CSP templates."""
    manifest = load_pack_manifest("overlay_v2")
    assert manifest["pack_id"] == "overlay_v2"
    assert manifest["schema_version"] == 1
    assert manifest["canvas"] == {"width": 1080, "height": 1920, "fps": 30}

    expected_zones = {
        "intro_card": {"x": 80, "y": 240, "w": 920, "h": 260},
        "top_header": {"x": 36, "y": 54, "w": 840, "h": 84},
        "cta_footer": {"x": 80, "y": 1520, "w": 920, "h": 140},
        "editorial_beat": {"x": 80, "y": 360, "w": 920, "h": 260},
    }
    assert manifest["safe_zones"] == expected_zones

    pack_dir = validate_pack_id("overlay_v2")
    fonts = manifest.get("fonts", [])
    assert len(fonts) >= 1
    for font_name in fonts:
        font_path = pack_dir / "fonts" / font_name
        assert font_path.is_file(), f"Missing bundled font: {font_path}"

    assert manifest.get("required_glyphs") == AZ_REQUIRED_GLYPHS

    # Security check across all HTML templates in overlay_v2
    html_files = list(pack_dir.rglob("*.html"))
    assert len(html_files) == 6
    csp_expected = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'"
    for html_file in html_files:
        text = html_file.read_text(encoding="utf-8")
        assert csp_expected in text, f"Missing strict CSP in {html_file}"
        assert "innerHTML" not in text, f"Forbidden innerHTML in {html_file}"
        assert "outerHTML" not in text, f"Forbidden outerHTML in {html_file}"
        assert "document.write" not in text, f"Forbidden document.write in {html_file}"
        assert not re.search(r"https?://", text), f"External URL found in {html_file}"


def test_evict_pack_cache_removes_expired_and_oversized(tmp_path: Path):
    """Expired entries (> ttl_days) and oldest entries exceeding max_bytes are evicted."""
    cache_root = tmp_path / "pack_cache"
    cache_root.mkdir()

    now = time.time()

    # 1. Expired directory (10 days old)
    expired_dir = cache_root / "expired_key"
    expired_dir.mkdir()
    (expired_dir / "frame_0001.png").write_bytes(b"x" * 1024)
    old_ts = now - (10 * 86400)
    os.utime(expired_dir, (old_ts, old_ts))
    os.utime(expired_dir / "frame_0001.png", (old_ts, old_ts))

    # 2. Old valid directory (2 days old, 600 bytes)
    older_dir = cache_root / "older_key"
    older_dir.mkdir()
    (older_dir / "frame_0001.png").write_bytes(b"a" * 600)
    older_ts = now - (2 * 86400)
    os.utime(older_dir, (older_ts, older_ts))
    os.utime(older_dir / "frame_0001.png", (older_ts, older_ts))

    # 3. Newer valid directory (1 hour old, 600 bytes)
    newer_dir = cache_root / "newer_key"
    newer_dir.mkdir()
    (newer_dir / "frame_0001.png").write_bytes(b"b" * 600)
    newer_ts = now - 3600
    os.utime(newer_dir, (newer_ts, newer_ts))
    os.utime(newer_dir / "frame_0001.png", (newer_ts, newer_ts))

    freed = evict_pack_cache(cache_root, max_bytes=800, ttl_days=7)
    assert freed >= 1624
    assert not expired_dir.exists()
    assert not older_dir.exists()
    assert newer_dir.exists()


def test_generate_contact_sheet_timestamps_without_insert(tmp_path: Path):
    """Without insert_start_sec, extracts 5 frames at 0.5, 2.0, 0.5*dur, 0.75*dur, max(0.5, dur-1.2)."""
    mp4_path = tmp_path / "sample.mp4"
    mp4_path.write_bytes(b"fake")
    out_jpg = tmp_path / "sample.contact.jpg"

    extracted_ss: list[float] = []

    def fake_run(cmd, *args, **kwargs):
        # Capture -ss <timestamp> and write a tiny valid JPEG to the last arg
        ss_idx = cmd.index("-ss")
        extracted_ss.append(float(cmd[ss_idx + 1]))
        frame_out = Path(cmd[-1])
        Image.new("RGB", (32, 48), (20, 40, 60)).save(frame_out, "JPEG")
        res = MagicMock()
        res.returncode = 0
        res.stderr = ""
        return res

    with patch("src.media.visual_pack_renderer.get_ffmpeg_executable", return_value="ffmpeg"), \
         patch("src.media.visual_pack_renderer.subprocess.run", side_effect=fake_run):
        result = generate_contact_sheet(mp4_path, out_jpg, duration_sec=20.0, insert_start_sec=None)

    assert result == out_jpg
    assert out_jpg.is_file()
    assert len(extracted_ss) == 5
    expected = [0.5, 2.0, 10.0, 15.0, 18.8]
    for got, exp in zip(extracted_ss, expected):
        assert got == pytest.approx(exp, abs=1e-2)

    with Image.open(out_jpg) as sheet:
        assert sheet.width == 5 * 32
        assert sheet.height == 48


def test_select_editorial_beats_window_rules():
    """< 2.2s -> 0 beats; 3.0s -> 1 beat at w_start+0.2; 6.0s -> 2 beats at w_start+0.2 & min(w_end-2.0, w_start+2.6)."""
    from src.media.ffmpeg_compositor import select_editorial_beats

    listing = {
        "price_azn_normalized": 245000,
        "area": 100,
        "has_bill_of_sale": True,
        "location": "Nərimanov m.",
    }
    assert select_editorial_beats(listing, 4.0, 6.0) == []

    one_beat = select_editorial_beats(listing, 4.0, 7.0)
    assert len(one_beat) == 1
    assert one_beat[0]["beat_id"] == "price_m2_beat"
    assert one_beat[0]["start"] == pytest.approx(4.2, abs=1e-3)
    assert one_beat[0]["end"] == pytest.approx(6.2, abs=1e-3)

    two_beats = select_editorial_beats(listing, 4.0, 10.0)
    assert len(two_beats) == 2
    assert two_beats[0]["beat_id"] == "price_m2_beat"
    assert two_beats[0]["start"] == pytest.approx(4.2, abs=1e-3)
    assert two_beats[1]["beat_id"] == "kupca_seal_beat"
    assert two_beats[1]["start"] == pytest.approx(min(10.0 - 2.0, 4.0 + 2.6), abs=1e-3)
    assert two_beats[1]["end"] == pytest.approx(two_beats[1]["start"] + 2.0, abs=1e-3)


def test_select_editorial_beats_prop_formatting():
    """Checks AZN/m², KUPÇALI, and metro regex ('Nərimanov m.' -> 'Nərimanov')."""
    from src.media.ffmpeg_compositor import select_editorial_beats

    listing_full = {
        "price_azn_normalized": 245000,
        "area": 100,
        "has_bill_of_sale": True,
        "location": "Nərimanov m.",
    }
    beats = select_editorial_beats(listing_full, 2.0, 10.0)
    assert beats[0]["beat_id"] == "price_m2_beat"
    assert beats[0]["props"]["price_m2"] == "2 450 AZN/m²"
    assert beats[1]["beat_id"] == "kupca_seal_beat"
    assert beats[1]["props"]["label"] == "KUPÇALI"

    listing_metro = {
        "price_azn_normalized": 0,
        "area": 0,
        "has_bill_of_sale": False,
        "location": "Bakı, metro Nərimanov",
    }
    beats_m = select_editorial_beats(listing_metro, 2.0, 10.0)
    assert len(beats_m) == 1
    assert beats_m[0]["beat_id"] == "metro_pin_beat"
    assert beats_m[0]["props"]["metro"] == "Nərimanov"

    listing_m_prefix = {
        "price_azn_normalized": 0,
        "area": 0,
        "has_bill_of_sale": False,
        "location": "m. Nərimanov, Təbriz küç.",
    }
    beats_mp = select_editorial_beats(listing_m_prefix, 2.0, 10.0)
    assert len(beats_mp) == 1
    assert beats_mp[0]["props"]["metro"] == "Nərimanov"


def test_compositor_three_step_fallback(tmp_path: Path):
    """When active_pack_id fails, compositor falls back to fallback_pack_id and records event metadata."""
    from src.media.ffmpeg_compositor import VideoCompositor

    img_p = tmp_path / "slide0.jpg"
    Image.new("RGB", (64, 64), (100, 120, 140)).save(img_p, "JPEG")
    audio_p = tmp_path / "vo.mp3"
    audio_p.write_bytes(b"fake")
    srt_p = tmp_path / "subs.srt"
    srt_p.write_text("1\n00:00:00,000 --> 00:00:05,000\nSalam\n", encoding="utf-8")
    out_mp4 = tmp_path / "out.mp4"

    intro_dir = tmp_path / "intro_seq"
    intro_dir.mkdir()
    Image.new("RGBA", (920, 260), (0, 0, 0, 0)).save(intro_dir / "0001.png", "PNG")
    top_png = tmp_path / "top.png"
    Image.new("RGBA", (840, 84), (0, 0, 0, 0)).save(top_png, "PNG")
    cta_png = tmp_path / "cta.png"
    Image.new("RGBA", (920, 140), (0, 0, 0, 0)).save(cta_png, "PNG")

    calls: list[str] = []

    def fake_render_pack(pack_id, props, output_dir, *, beats=None, strict=False, cache_root=None):
        calls.append(pack_id)
        if pack_id == "bad_pack":
            raise RuntimeError("boom")
        return {
            "pack_id": pack_id,
            "fps": 30,
            "safe_zones": {
                "intro_card": {"x": 80, "y": 240, "w": 920, "h": 260},
                "top_header": {"x": 36, "y": 54, "w": 840, "h": 84},
                "cta_footer": {"x": 80, "y": 1520, "w": 920, "h": 140},
                "editorial_beat": {"x": 80, "y": 360, "w": 920, "h": 260},
            },
            "intro_card": {
                "seq_pattern": str(intro_dir / "%04d.png"),
                "dir": str(intro_dir),
                "frames": 1,
                "safe_zone": {"x": 80, "y": 240, "w": 920, "h": 260},
            },
            "top_header": {"path": str(top_png), "safe_zone": {"x": 36, "y": 54, "w": 840, "h": 84}},
            "cta_footer": {"path": str(cta_png), "safe_zone": {"x": 80, "y": 1520, "w": 920, "h": 140}},
            "beats": [],
        }

    def fake_subproc(cmd, *args, **kwargs):
        out_mp4.write_bytes(b"mp4")
        res = MagicMock()
        res.returncode = 0
        res.stderr = ""
        return res

    comp = VideoCompositor(ffmpeg_path="ffmpeg")
    fake_walkthrough = {"video_path": tmp_path / "walk.mp4", "transitions": []}
    fake_walkthrough["video_path"].write_bytes(b"walk")

    with patch("src.media.motion_engine.render_cinematic_walkthrough", return_value=fake_walkthrough), \
         patch("src.media.elevenlabs_video.generate_ai_intro_clips", return_value={}), \
         patch("src.media.visual_pack_renderer.render_pack_overlays", side_effect=fake_render_pack), \
         patch("src.media.visual_pack_renderer.generate_contact_sheet", return_value=out_mp4.with_suffix(".contact.jpg")), \
         patch("src.media.ffmpeg_compositor.subprocess.run", side_effect=fake_subproc):
        result = comp.build_cinematic_video(
            listing={"bina_id": "123", "price": 200000, "area": 80, "location": "Nərimanov m."},
            image_paths=[str(img_p)],
            audio_path=str(audio_p),
            srt_path=str(srt_p),
            output_video_path=out_mp4,
            duration=12.0,
            active_pack_id="bad_pack",
            fallback_pack_id="overlay_v2",
        )

    assert result == out_mp4
    assert calls == ["bad_pack", "overlay_v2"]
    assert comp.last_pack_used_fallback is True
    assert comp.last_visual_pack_id == "overlay_v2"
    assert comp.last_contact_sheet_path == out_mp4.with_suffix(".contact.jpg")
    assert comp.last_pack_fallback_events[0]["from_pack"] == "bad_pack"
    assert comp.last_pack_fallback_events[0]["to_pack"] == "overlay_v2"


def test_pack_top_header_starts_at_intro_card_end(tmp_path: Path):
    """When a visual pack is active (66 frames @ 30fps = 2.2s), top_header starts at intro_card end (<= 0.05s diff)."""
    from src.media.ffmpeg_compositor import VideoCompositor

    img_p = tmp_path / "slide0.jpg"
    Image.new("RGB", (64, 64), (100, 120, 140)).save(img_p, "JPEG")
    audio_p = tmp_path / "vo.mp3"
    audio_p.write_bytes(b"fake")
    srt_p = tmp_path / "subs.srt"
    srt_p.write_text("1\n00:00:00,000 --> 00:00:05,000\nSalam\n", encoding="utf-8")
    out_mp4 = tmp_path / "out.mp4"

    intro_dir = tmp_path / "intro_seq"
    intro_dir.mkdir()
    Image.new("RGBA", (920, 260), (0, 0, 0, 0)).save(intro_dir / "0001.png", "PNG")
    top_png = tmp_path / "top.png"
    Image.new("RGBA", (840, 84), (0, 0, 0, 0)).save(top_png, "PNG")
    cta_png = tmp_path / "cta.png"
    Image.new("RGBA", (920, 140), (0, 0, 0, 0)).save(cta_png, "PNG")

    captured_filters: list[str] = []

    def fake_render_pack(pack_id, props, output_dir, *, beats=None, strict=False, cache_root=None):
        return {
            "pack_id": pack_id,
            "fps": 30,
            "safe_zones": {
                "intro_card": {"x": 80, "y": 240, "w": 920, "h": 260},
                "top_header": {"x": 36, "y": 54, "w": 840, "h": 84},
                "cta_footer": {"x": 80, "y": 1520, "w": 920, "h": 140},
                "editorial_beat": {"x": 80, "y": 360, "w": 920, "h": 260},
            },
            "intro_card": {
                "seq_pattern": str(intro_dir / "%04d.png"),
                "dir": str(intro_dir),
                "frames": 66,
                "safe_zone": {"x": 80, "y": 240, "w": 920, "h": 260},
            },
            "top_header": {"path": str(top_png), "safe_zone": {"x": 36, "y": 54, "w": 840, "h": 84}},
            "cta_footer": {"path": str(cta_png), "safe_zone": {"x": 80, "y": 1520, "w": 920, "h": 140}},
            "beats": [],
        }

    def fake_subproc(cmd, *args, **kwargs):
        if "-filter_complex" in cmd:
            captured_filters.append(cmd[cmd.index("-filter_complex") + 1])
        out_mp4.write_bytes(b"mp4")
        res = MagicMock()
        res.returncode = 0
        res.stderr = ""
        return res

    comp = VideoCompositor(ffmpeg_path="ffmpeg")
    fake_walkthrough = {"video_path": tmp_path / "walk.mp4", "transitions": []}
    fake_walkthrough["video_path"].write_bytes(b"walk")

    with patch("src.media.motion_engine.render_cinematic_walkthrough", return_value=fake_walkthrough), \
         patch("src.media.elevenlabs_video.generate_ai_intro_clips", return_value={}), \
         patch("src.media.visual_pack_renderer.render_pack_overlays", side_effect=fake_render_pack), \
         patch("src.media.visual_pack_renderer.generate_contact_sheet", return_value=out_mp4.with_suffix(".contact.jpg")), \
         patch("src.media.ffmpeg_compositor.subprocess.run", side_effect=fake_subproc):
        comp.build_cinematic_video(
            listing={"bina_id": "123", "price": 200000, "area": 80, "location": "Nərimanov m."},
            image_paths=[str(img_p)],
            audio_path=str(audio_p),
            srt_path=str(srt_p),
            output_video_path=out_mp4,
            duration=12.0,
            active_pack_id="overlay_v2",
        )

    assert len(captured_filters) == 1
    fc = captured_filters[0]
    m_hero = re.search(r"enable='between\(t,0,([0-9.]+)\)':eof_action=pass:format=auto\[v_hero\]", fc)
    m_top = re.search(r"enable='gte\(t,([0-9.]+)\)':format=auto\[v_top\]", fc)
    assert m_hero and m_top, f"Missing hero/top timing expressions in filtergraph: {fc}"
    hero_end = float(m_hero.group(1))
    top_start = float(m_top.group(1))
    assert abs(hero_end - 2.2) <= 0.05
    assert abs(top_start - hero_end) <= 0.05


