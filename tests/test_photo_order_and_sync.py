"""Tests for photo tour ordering, perceptual deduplication, and audio-visual sync."""

from pathlib import Path
from PIL import Image, ImageDraw

from src.ai.vision_analyzer import (
    PropertyVisualProfile,
    _build_ordered_photo_plan,
    deduplicate_similar_photos,
    order_photos_from_visual_profile,
)
from src.media.tts_service import (
    build_synced_timeline,
    compute_slide_durations_from_srt,
    generate_photo_synced_script,
)


def _make_distinct_image(path: Path, pattern: str) -> Path:
    img = Image.new("RGB", (64, 64), color=(240, 240, 240))
    draw = ImageDraw.Draw(img)
    if pattern == "vertical":
        draw.rectangle([0, 0, 32, 64], fill=(20, 40, 180))
    elif pattern == "horizontal":
        draw.rectangle([32, 0, 64, 64], fill=(180, 40, 20))
    elif pattern == "diagonal":
        draw.polygon([(0, 64), (64, 0), (64, 64)], fill=(20, 150, 40))
    img.save(path, format="JPEG")
    return path


def test_deduplicate_similar_photos_drops_near_duplicates(tmp_path: Path):
    p1 = _make_distinct_image(tmp_path / "photo_01.jpg", "vertical")
    p2 = _make_distinct_image(tmp_path / "photo_02.jpg", "vertical")  # duplicate of p1
    p3 = _make_distinct_image(tmp_path / "photo_03.jpg", "horizontal")
    p4 = _make_distinct_image(tmp_path / "photo_04.jpg", "diagonal")

    deduped = deduplicate_similar_photos([p1, p2, p3, p4], max_photos=8)
    names = [p.name for p in deduped]
    assert names == ["photo_01.jpg", "photo_03.jpg", "photo_04.jpg"]


def test_build_ordered_photo_plan_orders_tour_and_caps_rooms(tmp_path: Path):
    paths = [tmp_path / f"photo_{i:02d}.jpg" for i in range(1, 7)]
    raw_meta = [
        {"index": 0, "room_type": "bathroom", "is_duplicate": False, "quality_score": 8, "caption_az": "Hamam otağı."},
        {"index": 1, "room_type": "bathroom", "is_duplicate": False, "quality_score": 6, "caption_az": "İkinci hamam bucağı."},
        {"index": 2, "room_type": "kitchen", "is_duplicate": False, "quality_score": 9, "caption_az": "Geniş mətbəx."},
        {"index": 3, "room_type": "living_room", "is_duplicate": False, "quality_score": 9, "caption_az": "İşıqlı qonaq otağı."},
        {"index": 4, "room_type": "exterior", "is_duplicate": False, "quality_score": 8, "caption_az": "Müasir bina fasadı."},
        {"index": 5, "room_type": "kitchen", "is_duplicate": True, "quality_score": 7, "caption_az": "Mətbəx təkrar."},
    ]

    plan = _build_ordered_photo_plan(paths, raw_meta)
    room_seq = [item["room_type"] for item in plan]
    # exterior -> living_room -> kitchen -> bathroom (2nd bathroom capped, duplicate kitchen dropped)
    assert room_seq == ["exterior", "living_room", "kitchen", "bathroom"]

    vp = PropertyVisualProfile(photo_plan=plan, is_fallback=False)
    ordered_paths, ordered_plan = order_photos_from_visual_profile(paths, vp)
    assert [Path(p).name for p in ordered_paths] == [
        "photo_05.jpg",
        "photo_04.jpg",
        "photo_03.jpg",
        "photo_01.jpg",
    ]
    assert len(ordered_plan) == 4


def test_photo_synced_script_and_srt_slide_durations(tmp_path: Path):
    listing = {
        "bina_id": "6665702",
        "location": "Binəqədi q.",
        "rooms": 5,
        "area": 150,
        "price": 170000,
        "has_bill_of_sale": True,
    }
    photo_plan = [
        {"path": "p1.jpg", "room_type": "exterior", "caption_az": "Aqlay fasadlı və avtomatik jalüz qapılı həyət evi."},
        {"path": "p2.jpg", "room_type": "living_room", "caption_az": "Geniş və işıqlı qonaq otağı."},
        {"path": "p3.jpg", "room_type": "kitchen", "caption_az": "Səliqəli mətbəx mebeli."},
    ]
    script, segments = generate_photo_synced_script(listing, photo_plan)
    assert len(segments) == 4  # 1 montage intro + 3 room-synced slides
    assert segments[0]["type"] == "montage"
    assert "avtomatik jalüz qapılı" in segments[1]["text"]
    assert "qonaq otağı" in segments[2]["text"]
    assert "mətbəx" in segments[3]["text"]
    assert "170 min manat" in script

    srt_file = tmp_path / "subs.srt"
    srt_file.write_text(
        "1\n00:00:00,000 --> 00:00:08,000\n" + segments[0]["text"] + "\n\n"
        "2\n00:00:08,000 --> 00:00:14,000\n" + segments[1]["text"] + "\n\n"
        "3\n00:00:14,000 --> 00:00:18,000\n" + segments[2]["text"] + "\n\n"
        "4\n00:00:18,000 --> 00:00:24,000\n" + segments[3]["text"] + "\n",
        encoding="utf-8",
    )

    total_dur = 24.0
    trans_dur = 0.4
    ordered_photos = ["p1.jpg", "p2.jpg", "p3.jpg"]
    t_paths, t_durations = build_synced_timeline(
        srt_file, segments, ordered_photos, total_dur, trans_duration=trans_dur
    )
    assert t_durations is not None
    # Expanded: montage clips (>=2) + 3 room-synced slides
    assert len(t_paths) > 3
    assert len(t_paths) == len(t_durations)
    reconstructed_total = sum(t_durations) - (len(t_durations) - 1) * trans_dur
    assert abs(reconstructed_total - total_dur) < 0.05
    # Each montage clip is fast-paced (~1.6s), not stuck on 1 photo for 8s
    assert t_durations[0] < 3.0
