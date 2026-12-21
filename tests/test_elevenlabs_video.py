from pathlib import Path

from src.ai.creative_spec import validate_and_clamp_creative_spec
from src.media import elevenlabs_video


def test_mandatory_hero_and_strict_10k_budget_cap(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "10000")

    calls = []

    def fake_i2v(image_path, output_path, prompt, **kw):
        calls.append(("i2v", Path(image_path).name, prompt))
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    def fake_t2v(output_path, prompt, **kw):
        calls.append(("t2v", None, prompt))
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)
    monkeypatch.setattr(elevenlabs_video, "generate_text_to_video", fake_t2v)

    imgs = [tmp_path / "p0.jpg", tmp_path / "p1.jpg", tmp_path / "p2.jpg"]
    for p in imgs:
        p.write_bytes(b"jpg")

    spec = validate_and_clamp_creative_spec(
        {
            "slides": [
                {"photo_index": 0, "spoken_text": "Bir."},
                {"photo_index": 1, "spoken_text": "İki."},
                {"photo_index": 2, "spoken_text": "Üç."},
            ],
            "ai_video_requests": [
                {"mode": "i2v", "slide_index": 0, "prompt": "Hero drone push-in."},
                {"mode": "t2v", "slide_index": 2, "prompt": "Baku sunset aerial."},
                # 3rd clip must be ignored (exceeds 10,000 budget and schema cap of 2)
                {"mode": "i2v", "slide_index": 1, "prompt": "Should not run."},
            ],
        },
        num_candidate_images=3,
    )
    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        imgs,
        tmp_path,
        {"location": "Yasamal", "rooms": 3},
        creative_plan=spec,
        usage_out=usage,
    )
    assert set(clips.keys()) == {0, 2}
    assert calls[0] == ("i2v", "p0.jpg", "Hero drone push-in.")
    assert calls[1] == ("t2v", None, "Baku sunset aerial.")
    assert usage["credits_spent"] == 8000
    assert usage["budget_credits"] == 10000
    assert usage["clips_count"] == 2


def test_mandatory_hero_runs_even_without_ai_video_requests(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "10000")

    calls = []

    def fake_i2v(image_path, output_path, prompt, **kw):
        calls.append(prompt)
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)
    p0 = tmp_path / "land.jpg"
    p0.write_bytes(b"jpg")

    clips = elevenlabs_video.generate_ai_intro_clips(
        [p0],
        tmp_path,
        {"title": "19 sot torpaq", "location": "Fatmayı"},
        creative_plan=None,
    )
    assert 0 in clips
    assert len(calls) == 1
    assert "drone glide" in calls[0].lower()


def test_min_8k_spend_fallback_adds_second_clip_when_ai_only_requests_hero(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "10000")
    monkeypatch.setenv("ELEVENLABS_AI_MIN_SPEND", "8000")

    calls = []

    def fake_i2v(image_path, output_path, prompt, **kw):
        calls.append(("i2v", Path(image_path).name, prompt))
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)

    imgs = [tmp_path / "p0.jpg", tmp_path / "p1.jpg", tmp_path / "p2.jpg"]
    for p in imgs:
        p.write_bytes(b"jpg")

    spec = validate_and_clamp_creative_spec(
        {
            "slides": [
                {"photo_index": 0, "spoken_text": "Bir."},
                {"photo_index": 1, "spoken_text": "İki."},
                {"photo_index": 2, "spoken_text": "Üç."},
            ],
            "ai_video_requests": [
                {"mode": "i2v", "slide_index": 0, "prompt": "Hero drone push-in."},
            ],
        },
        num_candidate_images=3,
    )
    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        imgs,
        tmp_path,
        {"location": "Nəsimi", "rooms": 3},
        creative_plan=spec,
        usage_out=usage,
    )
    assert set(clips.keys()) == {0, 1}
    assert calls[0] == ("i2v", "p0.jpg", "Hero drone push-in.")
    assert calls[1][0] == "i2v" and calls[1][1] == "p1.jpg"
    assert usage["credits_spent"] == 8000
    assert usage["budget_credits"] == 10000
    assert usage["clips_count"] == 2
    assert usage["clips"][1]["fallback_min_spend"] is True
