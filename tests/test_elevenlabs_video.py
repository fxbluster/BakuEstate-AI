from pathlib import Path

from src.ai import vision_analyzer
from src.ai.creative_spec import validate_and_clamp_creative_spec
from src.media import elevenlabs_video


def _mock_passing_qa(monkeypatch):
    monkeypatch.setattr(
        elevenlabs_video,
        "run_stage_a_ffmpeg_check",
        lambda clip_path: {"duration_sec": 4.0, "yavg": 90.0, "frame_diff": 12.0, "passed": True},
    )
    monkeypatch.setattr(
        elevenlabs_video,
        "extract_four_frame_strip",
        lambda clip_path, out_jpg: (Path(out_jpg).write_bytes(b"strip"), Path(out_jpg))[1],
    )
    monkeypatch.setattr(
        vision_analyzer,
        "evaluate_veo_clip_strip",
        lambda strip_path, prompt, **kw: {
            "status": "PASS",
            "sub_scores": {
                "warping": 9,
                "hallucination": 9,
                "garbled_text": 9,
                "lighting": 8,
                "stability": 9,
            },
            "overall_score": 8.5,
            "severe_artifacts": [],
            "reason": "clean",
        },
    )


def test_default_daily_budget_is_16000():
    assert elevenlabs_video.DEFAULT_DAILY_ACCOUNT_BUDGET == 16000
    assert elevenlabs_video.DEFAULT_MIN_ACCOUNT_SPEND == 8000


def test_best_of_n_slide0_and_slide1_within_16k_budget(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")
    _mock_passing_qa(monkeypatch)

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
    # Slide 0 N=2 (8,000) + extra slide 2 N=1 (4,000) = 12,000 <= 16,000
    assert set(clips.keys()) == {0, 2}
    assert sum(1 for c in calls if c[0] == "i2v" and c[1] == "p0.jpg") == 2
    assert sum(1 for c in calls if c[0] == "t2v") == 1
    assert usage["credits_spent"] == 12000
    assert usage["budget_credits"] == 16000
    assert usage["clips_count"] == 2
    assert usage["veo_qa"]["status"] == "PASS"
    assert len(usage["veo_qa"]["candidates"]) == 3


def test_mandatory_hero_runs_even_without_ai_video_requests(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")
    _mock_passing_qa(monkeypatch)

    calls = []

    def fake_i2v(image_path, output_path, prompt, **kw):
        calls.append(prompt)
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)
    p0 = tmp_path / "land.jpg"
    p0.write_bytes(b"jpg")

    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        [p0],
        tmp_path,
        {"title": "19 sot torpaq", "location": "Fatmayı"},
        creative_plan=None,
        usage_out=usage,
    )
    assert 0 in clips
    assert len(calls) == 2  # Best-of-N N=2 on slide 0
    assert all("drone glide" in c.lower() for c in calls)
    assert usage["credits_spent"] == 8000
    assert usage["veo_qa"]["status"] == "PASS"


def test_slide1_runs_when_ai_only_requests_hero(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")
    monkeypatch.setenv("ELEVENLABS_AI_MIN_SPEND", "8000")
    _mock_passing_qa(monkeypatch)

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
    assert sum(1 for c in calls if c[1] == "p0.jpg") == 2
    assert sum(1 for c in calls if c[1] == "p1.jpg") == 1
    assert usage["credits_spent"] == 12000
    assert usage["budget_credits"] == 16000
    assert usage["clips_count"] == 2
    assert usage["veo_qa"]["status"] == "PASS"
