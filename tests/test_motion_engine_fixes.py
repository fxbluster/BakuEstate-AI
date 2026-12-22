import subprocess
from pathlib import Path

from src.media.motion_engine import MotionEngine


def test_normalize_ai_video_clip_never_loops_and_uses_setpts_or_tpad(tmp_path, monkeypatch):
    engine = MotionEngine(ffmpeg_exe="ffmpeg")
    captured_cmds = []

    monkeypatch.setattr(engine, "_probe_video_duration", lambda _p, default=4.0: 4.0)

    def fake_run(cmd, **_kw):
        captured_cmds.append(cmd)
        out_path = Path(cmd[-1])
        out_path.write_bytes(b"mp4")
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(subprocess, "run", fake_run)

    src = tmp_path / "ai.mp4"
    src.write_bytes(b"src")
    out = tmp_path / "norm.mp4"

    # Case 1: 9.0s slide with 4.0s AI clip -> no -stream_loop, max 1.8x stretch + tpad clone
    ok = engine.normalize_ai_video_clip(src, out, duration=9.0, fps=30, width=1080, height=1920)
    assert ok is True
    cmd = captured_cmds[-1]
    assert "-stream_loop" not in cmd
    vf = cmd[cmd.index("-vf") + 1]
    assert "setpts=1.8000*PTS" in vf
    assert "tpad=stop_mode=clone" in vf


def test_render_motion_clip_uses_2x_supersampling_before_zoompan(tmp_path, monkeypatch):
    engine = MotionEngine(ffmpeg_exe="ffmpeg")
    captured_cmds = []

    def fake_run(cmd, **_kw):
        captured_cmds.append(cmd)
        out_path = Path(cmd[-1])
        out_path.write_bytes(b"mp4")
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(subprocess, "run", fake_run)
    img = tmp_path / "photo.jpg"
    img.write_bytes(b"jpg")
    out = tmp_path / "clip.mp4"

    engine.create_motion_clip(img, out, duration=4.0, fps=30, width=1080, height=1920, framing_mode="full_bleed")
    cmd = captured_cmds[-1]
    fc = cmd[cmd.index("-filter_complex") + 1]
    assert "scale=2160:3840" in fc
    assert "zoompan=" in fc
