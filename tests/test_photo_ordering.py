from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock

import requests
from PIL import Image, ImageDraw

from src.ai import vision_analyzer


def _make_exterior_sky_image(path: Path) -> Path:
    """Creates a synthetic exterior shot with strong blue sky in the top half."""
    img = Image.new("RGB", (400, 300), color=(90, 95, 100))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, 400, 140], fill=(110, 175, 245))  # bright blue sky
    draw.rectangle([40, 140, 360, 290], fill=(160, 150, 135))
    img.save(path, format="JPEG", quality=90)
    return path


def _make_bright_interior_image(path: Path) -> Path:
    """Creates a synthetic bright, high-contrast interior living room frame."""
    img = Image.new("RGB", (400, 300), color=(215, 200, 180))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, 400, 70], fill=(242, 238, 228))     # warm bright ceiling
    draw.rectangle([20, 160, 220, 270], fill=(110, 82, 58))  # sofa
    draw.rectangle([240, 80, 380, 220], fill=(180, 155, 120))  # wood accent wall
    draw.rectangle([260, 100, 360, 180], fill=(245, 245, 240))  # bright window
    draw.rectangle([0, 265, 400, 300], fill=(135, 95, 62))   # parquet floor
    img.save(path, format="JPEG", quality=90)
    return path


def _make_dark_hallway_image(path: Path) -> Path:
    img = Image.new("RGB", (400, 300), color=(35, 32, 30))
    draw = ImageDraw.Draw(img)
    draw.rectangle([100, 60, 300, 260], fill=(52, 48, 44))
    img.save(path, format="JPEG", quality=90)
    return path


def _mock_resp(status_code: int, text_body: str):
    resp = MagicMock()
    resp.status_code = status_code
    resp.text = text_body
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": text_body}]}}]
    }
    return resp


def test_build_ordered_photo_plan_puts_interior_hero_first(tmp_path):
    p_ext = _make_exterior_sky_image(tmp_path / "ext.jpg")
    p_bath = _make_dark_hallway_image(tmp_path / "bath.jpg")
    p_living = _make_bright_interior_image(tmp_path / "living.jpg")
    p_kitchen = _make_bright_interior_image(tmp_path / "kitchen.jpg")

    raw_meta = [
        {"index": 0, "room_type": "exterior", "is_duplicate": False, "quality_score": 9, "caption_az": "Bina"},
        {"index": 1, "room_type": "bathroom", "is_duplicate": False, "quality_score": 8, "caption_az": "Hamam"},
        {"index": 2, "room_type": "living_room", "is_duplicate": False, "quality_score": 9, "caption_az": "Qonaq otağı"},
        {"index": 3, "room_type": "kitchen", "is_duplicate": False, "quality_score": 8, "caption_az": "Mətbəx"},
    ]

    plan = vision_analyzer._build_ordered_photo_plan([p_ext, p_bath, p_living, p_kitchen], raw_meta)
    ordered_rooms = [entry["room_type"] for entry in plan]
    assert ordered_rooms[0] == "living_room"
    assert ordered_rooms[1] == "kitchen"
    assert ordered_rooms.index("bathroom") > ordered_rooms.index("living_room")
    assert ordered_rooms.index("exterior") > ordered_rooms.index("kitchen")


def test_analyze_listing_photos_retries_on_transient_failure(tmp_path, monkeypatch):
    p_ext = _make_exterior_sky_image(tmp_path / "ext.jpg")
    p_living = _make_bright_interior_image(tmp_path / "living.jpg")

    valid_payload = json.dumps({
        "renovation_quality": "euro",
        "hook_sentence_az": "İşıqlı qonaq otağı ilə mənzil.",
        "photos": [
            {"index": 0, "room_type": "exterior", "is_duplicate": False, "quality_score": 7, "caption_az": "Bina"},
            {"index": 1, "room_type": "living_room", "is_duplicate": False, "quality_score": 9, "caption_az": "Qonaq otağı"},
        ],
    })

    calls = {"n": 0, "timeouts": [], "max_tokens": []}

    def flaky_post(url, headers=None, json=None, timeout=None):
        calls["n"] += 1
        calls["timeouts"].append(timeout)
        calls["max_tokens"].append(json["generationConfig"]["maxOutputTokens"])
        if calls["n"] == 1:
            raise requests.exceptions.Timeout("first attempt timed out")
        return _mock_resp(200, valid_payload)

    monkeypatch.setattr(requests, "post", flaky_post)
    profile = vision_analyzer.analyze_listing_photos([p_ext, p_living], api_key="test-key", timeout=15.0)
    assert calls["n"] == 2
    assert all(t >= 45.0 for t in calls["timeouts"])
    assert all(mt >= 3072 for mt in calls["max_tokens"])
    assert profile.is_fallback is False
    assert profile.photo_plan[0]["room_type"] == "living_room"

    # Also verify HTTP 500 + malformed JSON retry once
    calls_json = {"n": 0}

    def bad_json_then_ok(url, headers=None, json=None, timeout=None):
        calls_json["n"] += 1
        if calls_json["n"] == 1:
            return _mock_resp(200, "{broken json")
        return _mock_resp(200, valid_payload)

    monkeypatch.setattr(requests, "post", bad_json_then_ok)
    profile2 = vision_analyzer.analyze_listing_photos([p_ext, p_living], api_key="test-key")
    assert calls_json["n"] == 2
    assert profile2.is_fallback is False


def test_fallback_order_photos_demotes_sky_exterior_when_gemini_offline(tmp_path, monkeypatch):
    p_ext = _make_exterior_sky_image(tmp_path / "00_exterior_sky.jpg")
    p_dark = _make_dark_hallway_image(tmp_path / "01_dark.jpg")
    p_living = _make_bright_interior_image(tmp_path / "02_living.jpg")

    def offline_post(*a, **kw):
        raise requests.exceptions.ConnectionError("offline")

    monkeypatch.setattr(requests, "post", offline_post)
    profile = vision_analyzer.analyze_listing_photos([p_ext, p_dark, p_living], api_key="test-key")
    assert profile.is_fallback is True
    assert len(profile.photo_plan) == 3
    assert Path(profile.photo_plan[0]["path"]).name == "02_living.jpg"
    assert Path(profile.photo_plan[-1]["path"]).name == "00_exterior_sky.jpg"
