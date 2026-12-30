from __future__ import annotations

import subprocess
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import requests

from src.ai import vision_analyzer
from src.media import elevenlabs_video


def _make_dummy_jpeg(path: Path) -> Path:
    from PIL import Image

    img = Image.new("RGB", (64, 64), color=(120, 140, 160))
    img.save(path, format="JPEG")
    return path


def test_stage_a_rejects_short_black_and_frozen_clips(tmp_path, monkeypatch):
    clip = tmp_path / "cand.mp4"
    clip.write_bytes(b"fake-mp4")

    monkeypatch.setattr(elevenlabs_video, "get_ffmpeg_executable", lambda: "ffmpeg")

    def make_fake_run(duration_str: str, yavg: float, frame1: bytes, frame2: bytes):
        def fake_run(cmd, capture_output=True, text=False, timeout=None, **kwargs):
            cmd_str = " ".join(str(c) for c in cmd)
            if "signalstats" in cmd_str:
                return SimpleNamespace(
                    returncode=0,
                    stdout="",
                    stderr=f"lavfi.signalstats.YAVG={yavg}\nlavfi.signalstats.YAVG={yavg}\n",
                )
            if "rawvideo" in cmd_str:
                if "-ss" in cmd:
                    ss_val = cmd[cmd.index("-ss") + 1]
                    data = frame1 if ss_val.startswith("0.5") else frame2
                else:
                    data = frame1
                return SimpleNamespace(returncode=0, stdout=data, stderr=b"")
            # ffmpeg -i duration probe
            return SimpleNamespace(
                returncode=1,
                stdout="",
                stderr=f"  Duration: 00:00:{duration_str}, start: 0.000000, bitrate: 1000 kb/s\n",
            )
        return fake_run

    f_a = bytes([100] * 64)
    f_b_moving = bytes([115] * 64)   # diff = 15.0 >= 1.0
    f_b_frozen = bytes([100] * 64)   # diff = 0.0 < 1.0 (or 0.2)

    # 1. Short duration (2.1s) -> FAIL
    monkeypatch.setattr(subprocess, "run", make_fake_run("02.10", 95.0, f_a, f_b_moving))
    res_short = elevenlabs_video.run_stage_a_ffmpeg_check(clip)
    assert res_short["duration_sec"] == pytest.approx(2.1, abs=0.05)
    assert res_short["passed"] is False

    # 2. Black clip (YAVG = 8.0) -> FAIL
    monkeypatch.setattr(subprocess, "run", make_fake_run("04.00", 8.0, f_a, f_b_moving))
    res_black = elevenlabs_video.run_stage_a_ffmpeg_check(clip)
    assert res_black["yavg"] == pytest.approx(8.0, abs=0.1)
    assert res_black["passed"] is False

    # 3. Frozen clip (frame diff = 0.2) -> FAIL
    f_b_barely = bytes([100] * 51 + [101] * 13)  # ~0.203 diff
    monkeypatch.setattr(subprocess, "run", make_fake_run("04.00", 95.0, f_a, f_b_barely))
    res_frozen = elevenlabs_video.run_stage_a_ffmpeg_check(clip)
    assert res_frozen["frame_diff"] < 1.0
    assert res_frozen["passed"] is False

    # 4. Healthy clip (4.0s, YAVG=95, diff=14.5) -> PASS
    f_b_good = bytes([114] * 32 + [115] * 32)  # diff = 14.5
    monkeypatch.setattr(subprocess, "run", make_fake_run("04.00", 95.0, f_a, f_b_good))
    res_ok = elevenlabs_video.run_stage_a_ffmpeg_check(clip)
    assert res_ok["duration_sec"] == pytest.approx(4.0, abs=0.05)
    assert res_ok["yavg"] == pytest.approx(95.0, abs=0.1)
    assert res_ok["frame_diff"] == pytest.approx(14.5, abs=0.1)
    assert res_ok["passed"] is True


def test_evaluate_veo_clip_strip_scoring_and_outage(tmp_path, monkeypatch):
    strip = _make_dummy_jpeg(tmp_path / "strip.jpg")

    def make_resp(status_code: int, text_body: str):
        resp = MagicMock()
        resp.status_code = status_code
        resp.text = text_body
        resp.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": text_body}]}}]
        }
        return resp

    # 1. Valid PASS scoring: min(sub)*0.4 + mean(sub)*0.6
    # sub = [8, 9, 10, 8, 9] -> min=8, mean=8.8 -> 3.2 + 5.28 = 8.48 -> round(8.5, 1)
    pass_json = (
        '{"sub_scores":{"warping":8,"hallucination":9,"garbled_text":10,'
        '"lighting":8,"stability":9},"overall_score":9.9,'
        '"severe_artifacts":[],"reason":"clean motion"}'
    )
    monkeypatch.setattr(requests, "post", lambda *a, **kw: make_resp(200, pass_json))
    res = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert res["status"] == "PASS"
    assert res["overall_score"] == 8.5
    assert res["severe_artifacts"] == []

    # 2. Rejects score < 7.0 even if no severe_artifacts
    low_json = (
        '{"sub_scores":{"warping":5,"hallucination":7,"garbled_text":7,'
        '"lighting":7,"stability":7},"severe_artifacts":[],"reason":"wobbly"}'
    )
    # min=5, mean=6.6 -> 2.0 + 3.96 = 5.96 -> 6.0 < 7.0
    monkeypatch.setattr(requests, "post", lambda *a, **kw: make_resp(200, low_json))
    res_low = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert res_low["status"] == "FAIL"
    assert res_low["overall_score"] == 6.0

    # 3. Rejects non-empty severe_artifacts even with high score
    art_json = (
        '{"sub_scores":{"warping":9,"hallucination":9,"garbled_text":9,'
        '"lighting":9,"stability":9},"severe_artifacts":["melting_wall"],"reason":"warp"}'
    )
    monkeypatch.setattr(requests, "post", lambda *a, **kw: make_resp(200, art_json))
    res_art = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert res_art["status"] == "FAIL"
    assert res_art["severe_artifacts"] == ["melting_wall"]

    # 4. Retries malformed JSON once and succeeds on second try
    attempts = {"n": 0}

    def retry_post(*a, **kw):
        attempts["n"] += 1
        if attempts["n"] == 1:
            return make_resp(200, "{not valid json")
        return make_resp(200, pass_json)

    monkeypatch.setattr(requests, "post", retry_post)
    res_retry = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert attempts["n"] == 2
    assert res_retry["status"] == "PASS"

    # 5. HTTP outage -> QA_UNAVAILABLE
    monkeypatch.setattr(requests, "post", lambda *a, **kw: make_resp(503, "unavailable"))
    res_outage = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert res_outage["status"] == "QA_UNAVAILABLE"

    # 6. Timeout outage -> QA_UNAVAILABLE
    def timeout_post(*a, **kw):
        raise requests.exceptions.Timeout("timed out")

    monkeypatch.setattr(requests, "post", timeout_post)
    res_to = vision_analyzer.evaluate_veo_clip_strip(strip, "smooth glide", api_key="test-key")
    assert res_to["status"] == "QA_UNAVAILABLE"


def test_best_of_n_picks_highest_passing_and_counts_rejected_credits(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")

    imgs = [tmp_path / "p0.jpg", tmp_path / "p1.jpg"]
    for p in imgs:
        p.write_bytes(b"jpg")

    def fake_i2v(image_path, output_path, prompt, **kw):
        out = Path(output_path)
        out.write_bytes(b"mp4-" + out.name.encode())
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)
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

    # Candidate 0 fails QA (6.2), candidate 1 passes QA (8.7), slide 1 fails first (5.0) then retry passes (7.8)
    scores_by_name = {
        "ai_intro_00_c0.jpg": {
            "status": "FAIL",
            "sub_scores": {"warping": 6, "hallucination": 6, "garbled_text": 7, "lighting": 6, "stability": 6},
            "overall_score": 6.2,
            "severe_artifacts": [],
            "reason": "soft warp",
        },
        "ai_intro_00_c1.jpg": {
            "status": "PASS",
            "sub_scores": {"warping": 9, "hallucination": 9, "garbled_text": 9, "lighting": 8, "stability": 9},
            "overall_score": 8.7,
            "severe_artifacts": [],
            "reason": "crisp",
        },
        "ai_clip_01_c0.jpg": {
            "status": "FAIL",
            "sub_scores": {"warping": 5, "hallucination": 5, "garbled_text": 5, "lighting": 5, "stability": 5},
            "overall_score": 5.0,
            "severe_artifacts": ["flicker"],
            "reason": "bad",
        },
        "ai_clip_01_c1.jpg": {
            "status": "PASS",
            "sub_scores": {"warping": 8, "hallucination": 8, "garbled_text": 8, "lighting": 7, "stability": 8},
            "overall_score": 7.8,
            "severe_artifacts": [],
            "reason": "good retry",
        },
    }

    def fake_qa(strip_path, prompt, **kw):
        return scores_by_name[Path(strip_path).name]

    monkeypatch.setattr(vision_analyzer, "evaluate_veo_clip_strip", fake_qa)

    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        imgs,
        tmp_path,
        {"location": "Yasamal", "rooms": 3},
        usage_out=usage,
    )

    assert set(clips.keys()) == {0, 1}
    assert clips[0].name == "ai_intro_00_c1.mp4"
    assert clips[1].name == "ai_clip_01_c1.mp4"
    # All 4 completed clips (2 rejected + 2 selected) count toward budget
    assert usage["credits_spent"] == 16000
    assert usage["credits_spent"] <= 16000
    assert usage["budget_credits"] == 16000
    assert usage["veo_qa"]["status"] == "PASS"
    selected_cands = [c for c in usage["veo_qa"]["candidates"] if c["selected"]]
    assert len(selected_cands) == 2


def test_best_of_n_ken_burns_fallback_when_all_fail(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")

    p0 = tmp_path / "p0.jpg"
    p0.write_bytes(b"jpg")

    def fake_i2v(image_path, output_path, prompt, **kw):
        out = Path(output_path)
        out.write_bytes(b"mp4")
        return out

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", fake_i2v)
    monkeypatch.setattr(
        elevenlabs_video,
        "run_stage_a_ffmpeg_check",
        lambda clip_path: {"duration_sec": 4.0, "yavg": 5.0, "frame_diff": 0.1, "passed": False},
    )

    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        [p0],
        tmp_path,
        {"location": "Nəsimi", "rooms": 2},
        usage_out=usage,
    )

    assert 0 not in clips
    assert clips == {}
    assert usage["veo_qa"]["status"] == "FALLBACK"
    assert usage["credits_spent"] == 8000  # Both completed slide-0 clips billed even though Stage A failed
    assert len(usage["veo_qa"]["candidates"]) == 2
    assert all(not c["selected"] and c["status"] == "FAIL" for c in usage["veo_qa"]["candidates"])


def test_deadline_shutdown_does_not_block(tmp_path, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_AI_VIDEO_ENABLED", "true")
    monkeypatch.setenv("ELEVENLABS_AI_DAILY_BUDGET", "16000")

    p0 = tmp_path / "p0.jpg"
    p0.write_bytes(b"jpg")

    def slow_i2v(image_path, output_path, prompt, **kw):
        time.sleep(5.0)
        return None

    monkeypatch.setattr(elevenlabs_video, "animate_photo_to_video", slow_i2v)

    t0 = time.monotonic()
    usage = {}
    clips = elevenlabs_video.generate_ai_intro_clips(
        [p0],
        tmp_path,
        {"location": "Xətai", "rooms": 2},
        usage_out=usage,
        veo_total_budget_secs=0.25,
    )
    elapsed = time.monotonic() - t0
    assert elapsed < 2.0
    assert clips == {}
    assert usage["veo_qa"]["status"] == "FALLBACK"
