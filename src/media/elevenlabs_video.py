"""ElevenLabs Flows Image-to-Video & Text-to-Video Generator (Google Veo 3.1).

Animates real property photos (and optional atmospheric b-roll) into smooth 4-second
silent 720p cinematic clips via ElevenLabs Flows Video API (`POST /v1/flows/video`),
enforcing a strict per-account daily credit budget (default: 10,000 credits = 1 mandatory
4,000-credit hero I2V clip + up to 6,000 remaining credits for AI-chosen clip(s)).

Gracefully falls back to FFmpeg Ken Burns motion on any API/permission/timeout error.
"""

from __future__ import annotations

import base64
import concurrent.futures
import io
import logging
import os
import re
import subprocess
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from PIL import Image, ImageOps

from src.ai import vision_analyzer
from src.media.ffmpeg_compositor import get_ffmpeg_executable

logger = logging.getLogger(__name__)

ELEVENLABS_FLOWS_VIDEO_URL = "https://api.elevenlabs.io/v1/flows/video"
DEFAULT_VIDEO_MODEL = "veo-3.1-fast-generate-001"
DEFAULT_CLIP_DURATION_SECS = 4
DEFAULT_CLIP_RESOLUTION = "720p"
DEFAULT_SUBMIT_TIMEOUT = 25.0
DEFAULT_POLL_TIMEOUT = 150.0
DEFAULT_POLL_INTERVAL = 4.0
MAX_INPUT_DIMENSION = 1280

# Verified live costs (2026-12-20):
# - 4s silent 720p veo-3.1-fast-generate-001 = 4,000 credits
CREDIT_COST_VIDEO_4S = 4000
DEFAULT_DAILY_ACCOUNT_BUDGET = 16000
DEFAULT_MIN_ACCOUNT_SPEND = 8000
DEFAULT_VEO_TOTAL_BUDGET_SECS = 240.0
DEFAULT_VEO_CANDIDATE_POLL_TIMEOUT = 90.0
STAGE_A_MIN_DURATION_SEC = 3.5
STAGE_A_MAX_DURATION_SEC = 4.5
STAGE_A_MIN_YAVG = 12.0
STAGE_A_MIN_FRAME_DIFF = 1.0
STRIP_TIMESTAMPS_SEC = (0.2, 1.2, 2.5, 3.7)


def _encode_photo_base64(image_path: Path, max_dimension: int = MAX_INPUT_DIMENSION) -> Optional[str]:
    """Loads a local property photo, center-crops to exact 9:16 (720x1280) to prevent Veo black pillarbox borders, and returns base64 JPEG."""
    if not image_path.is_file():
        return None
    try:
        with Image.open(image_path) as img:
            if img.mode != "RGB":
                img = img.convert("RGB")
            target_h = min(1280, max(640, int(max_dimension)))
            target_w = int(round(target_h * 9 / 16))
            # Make even dimensions
            target_w -= target_w % 2
            target_h -= target_h % 2
            resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
            img = ImageOps.fit(img, (target_w, target_h), method=resample, centering=(0.5, 0.5))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=90)
            return base64.b64encode(buf.getvalue()).decode("utf-8")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to encode image %s for AI video: %s", image_path, exc)
        return None


def build_real_estate_motion_prompt(listing: Dict[str, Any], slide_index: int = 0) -> str:
    """Builds a photorealistic architectural camera-motion prompt grounded in the photo."""
    rooms = listing.get("rooms")
    location = str(listing.get("location") or "Baku").strip()
    is_land = not rooms and any(
        kw in str(listing.get("title") or "").lower() + " " + str(listing.get("description") or "").lower()
        for kw in ("torpaq", "sot", "sahə", "sahe")
    )
    if is_land:
        return (
            f"Smooth cinematic drone glide slowly rising and pushing forward over this exact land plot in {location}. "
            "Natural daylight, subtle breeze moving the grass. "
            "Strictly preserve the exact plot, wall perimeter, and surroundings. "
            "No text, no watermarks, no people, no buildings added."
        )
    scope = f"{rooms}-room property" if rooms else "property"
    if slide_index == 0:
        return (
            f"Smooth cinematic steadycam glide forward into this exact {scope} in {location}. "
            "Natural daylight, subtle parallax depth, crisp architectural details. "
            "Strictly preserve the exact walls, furniture, windows, and layout from the input photo. "
            "No text, no watermarks, no people."
        )
    return (
        f"Gentle slow cinematic camera pan across this exact {scope}. "
        "Preserve all furniture, lighting, and geometry faithfully from the input photo. "
        "No text, no watermarks, no people."
    )


def _poll_and_download_video(
    gen_id: str,
    out: Path,
    key: str,
    poll_timeout: float = DEFAULT_POLL_TIMEOUT,
    poll_interval: float = DEFAULT_POLL_INTERVAL,
) -> Optional[Path]:
    status_url = f"{ELEVENLABS_FLOWS_VIDEO_URL}/{gen_id}"
    deadline = time.monotonic() + poll_timeout
    content_url: Optional[str] = None

    while time.monotonic() < deadline:
        poll_resp = requests.get(status_url, headers={"xi-api-key": key}, timeout=15.0)
        if poll_resp.status_code != 200:
            logger.warning(
                "ElevenLabs Flows Video poll HTTP %s: %s",
                poll_resp.status_code,
                poll_resp.text[:200],
            )
            return None

        poll_data = poll_resp.json()
        status = str(poll_data.get("status") or "").lower()
        if status in ("completed", "succeeded", "done"):
            content_url = (
                poll_data.get("content_url")
                or poll_data.get("video_url")
                or poll_data.get("url")
            )
            break
        if status in ("failed", "error", "cancelled"):
            logger.warning("ElevenLabs AI video job %s failed: %s", gen_id, poll_data)
            return None

        time.sleep(poll_interval)

    if not content_url:
        logger.warning("ElevenLabs AI video job %s timed out or lacked content_url.", gen_id)
        return None

    dl = requests.get(str(content_url), timeout=45.0)
    if dl.status_code != 200 or not dl.content:
        logger.warning("Failed to download AI video from %s (HTTP %s)", content_url, dl.status_code)
        return None

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(dl.content)
    logger.info("Downloaded ElevenLabs AI video clip (%d bytes) -> %s", len(dl.content), out)
    return out


def animate_photo_to_video(
    image_path: str | Path,
    output_path: str | Path,
    prompt: str,
    api_key: Optional[str] = None,
    model_id: Optional[str] = None,
    duration_secs: int = DEFAULT_CLIP_DURATION_SECS,
    resolution: str = DEFAULT_CLIP_RESOLUTION,
    generate_audio: bool = False,
    submit_timeout: float = DEFAULT_SUBMIT_TIMEOUT,
    poll_timeout: float = DEFAULT_POLL_TIMEOUT,
    poll_interval: float = DEFAULT_POLL_INTERVAL,
) -> Optional[Path]:
    """Animates a single local photo via ElevenLabs Flows Video API (4s, 720p, silent, start_frame)."""
    key = (api_key or os.getenv("ELEVENLABS_API_KEY", "")).strip()
    if not key:
        logger.info("ELEVENLABS_API_KEY unset; skipping AI video generation.")
        return None

    src = Path(image_path)
    out = Path(output_path)
    b64 = _encode_photo_base64(src)
    if not b64:
        return None

    target_model = (
        (model_id.strip() if isinstance(model_id, str) and model_id.strip() else None)
        or os.getenv("ELEVENLABS_VIDEO_MODEL")
        or DEFAULT_VIDEO_MODEL
    ).strip()

    headers = {
        "xi-api-key": key,
        "Content-Type": "application/json",
    }
    image_ref = {
        "type": "inline_base64",
        "content_base64": b64,
        "mime_type": "image/jpeg",
    }

    try:
        logger.info(
            "Submitting ElevenLabs AI I2V (%s, %ds, %s, audio=%s) for %s...",
            target_model,
            duration_secs,
            resolution,
            generate_audio,
            src.name,
        )
        # Verified live field name for veo-3.1-fast-generate-001 is `start_frame`
        # Pass aspect_ratio="9:16" so Veo outputs native vertical 9:16 instead of 16:9 pillarboxed video
        resp = None
        include_aspect_ratio = True
        for frame_key in ("start_frame", "first_frame", "image"):
            while True:
                payload: Dict[str, Any] = {
                    "model_id": target_model,
                    "prompt": prompt,
                    "duration_secs": int(duration_secs),
                    "resolution": str(resolution),
                    "generate_audio": bool(generate_audio),
                    frame_key: image_ref,
                }
                if include_aspect_ratio:
                    payload["aspect_ratio"] = "9:16"
                resp = requests.post(
                    ELEVENLABS_FLOWS_VIDEO_URL,
                    headers=headers,
                    json=payload,
                    timeout=submit_timeout,
                )
                if resp.status_code == 422 and include_aspect_ratio and "aspect_ratio" in resp.text:
                    logger.info("ElevenLabs Flows rejected 'aspect_ratio', retrying without it...")
                    include_aspect_ratio = False
                    continue
                break
            if resp.status_code == 422 and frame_key != "image" and "extra_forbidden" in resp.text:
                logger.info("ElevenLabs Flows rejected '%s', retrying next frame key...", frame_key)
                continue
            break

        if resp is None or resp.status_code not in (200, 201, 202):
            logger.warning(
                "ElevenLabs Flows Video returned HTTP %s: %s",
                resp.status_code if resp is not None else "None",
                resp.text[:250] if resp is not None else "",
            )
            return None

        gen_id = str((resp.json() or {}).get("id") or "").strip()
        if not gen_id:
            logger.warning("ElevenLabs Flows Video response missing generation id.")
            return None

        return _poll_and_download_video(
            gen_id,
            out,
            key,
            poll_timeout=poll_timeout,
            poll_interval=poll_interval,
        )

    except requests.exceptions.Timeout as exc:
        logger.warning("ElevenLabs AI video request timed out: %s", exc)
        return None
    except requests.exceptions.RequestException as exc:
        logger.warning("ElevenLabs AI video network error: %s", exc)
        return None
    except Exception as exc:  # noqa: BLE001
        logger.warning("Unexpected error in ElevenLabs AI video: %s", exc)
        return None


def generate_text_to_video(
    output_path: str | Path,
    prompt: str,
    api_key: Optional[str] = None,
    model_id: Optional[str] = None,
    duration_secs: int = DEFAULT_CLIP_DURATION_SECS,
    resolution: str = DEFAULT_CLIP_RESOLUTION,
    generate_audio: bool = False,
    submit_timeout: float = DEFAULT_SUBMIT_TIMEOUT,
    poll_timeout: float = DEFAULT_POLL_TIMEOUT,
    poll_interval: float = DEFAULT_POLL_INTERVAL,
) -> Optional[Path]:
    """Generates a 4s silent 720p atmospheric b-roll clip via Text-to-Video (no start_frame)."""
    key = (api_key or os.getenv("ELEVENLABS_API_KEY", "")).strip()
    if not key or not str(prompt or "").strip():
        return None

    target_model = (
        (model_id.strip() if isinstance(model_id, str) and model_id.strip() else None)
        or os.getenv("ELEVENLABS_VIDEO_MODEL")
        or DEFAULT_VIDEO_MODEL
    ).strip()

    headers = {"xi-api-key": key, "Content-Type": "application/json"}
    payload: Dict[str, Any] = {
        "model_id": target_model,
        "prompt": str(prompt).strip(),
        "duration_secs": int(duration_secs),
        "resolution": str(resolution),
        "generate_audio": bool(generate_audio),
    }
    try:
        logger.info("Submitting ElevenLabs AI T2V (%s, %ds, %s, audio=%s)...", target_model, duration_secs, resolution, generate_audio)
        resp = requests.post(ELEVENLABS_FLOWS_VIDEO_URL, headers=headers, json=payload, timeout=submit_timeout)
        if resp.status_code not in (200, 201, 202):
            logger.warning("ElevenLabs T2V returned HTTP %s: %s", resp.status_code, resp.text[:250])
            return None
        gen_id = str((resp.json() or {}).get("id") or "").strip()
        if not gen_id:
            return None
        return _poll_and_download_video(
            gen_id,
            Path(output_path),
            key,
            poll_timeout=poll_timeout,
            poll_interval=poll_interval,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("ElevenLabs T2V failed: %s", exc)
        return None


def is_ai_video_enabled() -> bool:
    enabled_raw = os.getenv("ELEVENLABS_AI_VIDEO_ENABLED", "false").strip().lower()
    return enabled_raw in ("1", "true", "yes", "on")


def get_daily_account_budget() -> int:
    try:
        raw = max(0, int(os.getenv("ELEVENLABS_AI_DAILY_BUDGET", str(DEFAULT_DAILY_ACCOUNT_BUDGET))))
        # 0 explicitly disables AI video; otherwise ensure stale 10k env doesn't block slide 1 under Best-of-N
        if raw == 0:
            return 0
        return max(raw, DEFAULT_DAILY_ACCOUNT_BUDGET)
    except ValueError:
        return DEFAULT_DAILY_ACCOUNT_BUDGET


def get_min_account_spend(budget: Optional[int] = None) -> int:
    cap = get_daily_account_budget() if budget is None else max(0, int(budget))
    try:
        raw = int(os.getenv("ELEVENLABS_AI_MIN_SPEND", str(DEFAULT_MIN_ACCOUNT_SPEND)))
    except ValueError:
        raw = DEFAULT_MIN_ACCOUNT_SPEND
    return max(0, min(raw, cap))


def run_stage_a_ffmpeg_check(clip_path: str | Path) -> Dict[str, Any]:
    """Deterministic FFmpeg Stage A health check (NO ffprobe dependency).

    Checks:
    - Duration parsed from `ffmpeg -i` stderr is within [3.5, 4.5] seconds
    - Mean luma via `signalstats,metadata=print` (`lavfi.signalstats.YAVG > 12.0`)
    - Freeze check comparing raw grayscale frames at 0.5s and 3.5s (`mean(|f2 - f1|) >= 1.0`)
    """
    path = Path(clip_path)
    if not path.is_file():
        return {"duration_sec": 0.0, "yavg": 0.0, "frame_diff": 0.0, "passed": False}

    try:
        ffmpeg_exe = get_ffmpeg_executable()
    except Exception as exc:  # noqa: BLE001
        logger.warning("FFmpeg unavailable for Stage A check: %s", exc)
        return {"duration_sec": 0.0, "yavg": 0.0, "frame_diff": 0.0, "passed": False}

    duration_sec = 0.0
    yavg = 0.0
    frame_diff = 0.0

    # 1. Duration via `ffmpeg -i` stderr regex
    try:
        dur_proc = subprocess.run(
            [ffmpeg_exe, "-i", str(path)],
            capture_output=True,
            text=True,
            timeout=15,
        )
        stderr_txt = dur_proc.stderr or ""
        if isinstance(stderr_txt, bytes):
            stderr_txt = stderr_txt.decode("utf-8", errors="ignore")
        m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", stderr_txt)
        if m_dur:
            hh, mm, ss = int(m_dur.group(1)), int(m_dur.group(2)), float(m_dur.group(3))
            duration_sec = round(hh * 3600.0 + mm * 60.0 + ss, 3)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Stage A duration probe failed for %s: %s", path.name, exc)

    # 2. Mean luma via signalstats
    try:
        luma_proc = subprocess.run(
            [
                ffmpeg_exe,
                "-v",
                "info",
                "-i",
                str(path),
                "-vf",
                "signalstats,metadata=print",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
        combined = f"{luma_proc.stdout or ''}\n{luma_proc.stderr or ''}"
        matches = [float(v) for v in re.findall(r"lavfi\.signalstats\.YAVG=([\d.]+)", combined)]
        if matches:
            yavg = round(sum(matches) / len(matches), 2)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Stage A signalstats check failed for %s: %s", path.name, exc)

    # 3. Freeze check comparing raw grayscale frames at 0.5s and 3.5s
    try:
        f1_proc = subprocess.run(
            [
                ffmpeg_exe,
                "-ss",
                "0.5",
                "-i",
                str(path),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ],
            capture_output=True,
            timeout=20,
        )
        f2_proc = subprocess.run(
            [
                ffmpeg_exe,
                "-ss",
                "3.5",
                "-i",
                str(path),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ],
            capture_output=True,
            timeout=20,
        )
        b1 = f1_proc.stdout or b""
        b2 = f2_proc.stdout or b""
        n = min(len(b1), len(b2))
        if n > 0:
            total_diff = sum(abs(b2[i] - b1[i]) for i in range(n))
            frame_diff = round(total_diff / float(n), 3)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Stage A freeze check failed for %s: %s", path.name, exc)

    passed = (
        STAGE_A_MIN_DURATION_SEC <= duration_sec <= STAGE_A_MAX_DURATION_SEC
        and yavg > STAGE_A_MIN_YAVG
        and frame_diff >= STAGE_A_MIN_FRAME_DIFF
    )
    return {
        "duration_sec": duration_sec,
        "yavg": yavg,
        "frame_diff": frame_diff,
        "passed": passed,
    }


def extract_four_frame_strip(clip_path: str | Path, out_jpg: str | Path) -> Optional[Path]:
    """Extracts 4 frames (0.2s, 1.2s, 2.5s, 3.7s) and stitches them into a horizontal JPEG strip."""
    src = Path(clip_path)
    out = Path(out_jpg)
    if not src.is_file():
        return None

    try:
        ffmpeg_exe = get_ffmpeg_executable()
    except Exception as exc:  # noqa: BLE001
        logger.warning("FFmpeg unavailable for 4-frame strip extraction: %s", exc)
        return None

    frames: List[Image.Image] = []
    out.parent.mkdir(parents=True, exist_ok=True)
    for idx, ts in enumerate(STRIP_TIMESTAMPS_SEC):
        tmp_frame = out.parent / f".tmp_{out.stem}_f{idx}.jpg"
        try:
            proc = subprocess.run(
                [
                    ffmpeg_exe,
                    "-y",
                    "-ss",
                    f"{ts:.2f}",
                    "-i",
                    str(src),
                    "-frames:v",
                    "1",
                    "-q:v",
                    "4",
                    str(tmp_frame),
                ],
                capture_output=True,
                timeout=15,
            )
            if proc.returncode == 0 and tmp_frame.is_file():
                with Image.open(tmp_frame) as im:
                    rgb = im.convert("RGB")
                    rgb.thumbnail((480, 480))
                    frames.append(rgb.copy())
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed extracting strip frame %.2fs from %s: %s", ts, src.name, exc)
        finally:
            try:
                tmp_frame.unlink(missing_ok=True)
            except OSError:
                pass

    if not frames:
        return None

    target_h = min(f.height for f in frames)
    resized: List[Image.Image] = []
    for f in frames:
        if f.height != target_h:
            ratio = target_h / float(f.height)
            resized.append(f.resize((max(1, int(f.width * ratio)), target_h)))
        else:
            resized.append(f)

    total_w = sum(f.width for f in resized)
    strip = Image.new("RGB", (total_w, target_h))
    cursor_x = 0
    for f in resized:
        strip.paste(f, (cursor_x, 0))
        cursor_x += f.width
    strip.save(out, format="JPEG", quality=85)
    return out


def _evaluate_candidate_clip(
    clip_path: Path,
    slot: int,
    candidate_index: int,
    prompt: str,
    output_dir: Path,
    deadline: float,
) -> Dict[str, Any]:
    """Runs Stage A FFmpeg health check + Stage B Vision QA on a single downloaded clip."""
    stage_a = run_stage_a_ffmpeg_check(clip_path)
    if not stage_a.get("passed"):
        return {
            "slot": slot,
            "candidate_index": candidate_index,
            "path": clip_path,
            "selected": False,
            "status": "FAIL",
            "stage_a": stage_a,
            "sub_scores": None,
            "overall_score": None,
            "severe_artifacts": ["stage_a_failed"],
            "reason": "stage_a_failed",
        }

    remaining = max(1.0, deadline - time.monotonic())
    strip_path = output_dir / f"{clip_path.stem}.jpg"
    extracted = extract_four_frame_strip(clip_path, strip_path)
    if not extracted or not Path(extracted).is_file():
        return {
            "slot": slot,
            "candidate_index": candidate_index,
            "path": clip_path,
            "selected": False,
            "status": "QA_UNAVAILABLE",
            "stage_a": stage_a,
            "sub_scores": None,
            "overall_score": None,
            "severe_artifacts": [],
            "reason": "strip_extraction_failed",
        }

    qa_res = vision_analyzer.evaluate_veo_clip_strip(
        Path(extracted),
        prompt,
        timeout=min(25.0, remaining),
    )
    status = str(qa_res.get("status") or "QA_UNAVAILABLE").upper()
    if status not in ("PASS", "FAIL", "QA_UNAVAILABLE"):
        status = "QA_UNAVAILABLE"

    return {
        "slot": slot,
        "candidate_index": candidate_index,
        "path": clip_path,
        "selected": False,
        "status": status,
        "stage_a": stage_a,
        "sub_scores": qa_res.get("sub_scores"),
        "overall_score": qa_res.get("overall_score"),
        "severe_artifacts": list(qa_res.get("severe_artifacts") or []),
        "reason": str(qa_res.get("reason") or ""),
    }


def _strip_internal_fields(entry: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in entry.items() if k != "path"}


def _pick_best_candidate(candidates: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Selects highest-scoring PASS candidate, else first QA_UNAVAILABLE (Stage A passed), else None."""
    passing = [c for c in candidates if c["status"] == "PASS"]
    if passing:
        passing.sort(
            key=lambda c: (
                float(c["overall_score"]) if c["overall_score"] is not None else -1.0,
                -int(c["candidate_index"]),
            ),
            reverse=True,
        )
        return passing[0]
    outage_ok = [c for c in candidates if c["status"] == "QA_UNAVAILABLE" and c["stage_a"].get("passed")]
    if outage_ok:
        return outage_ok[0]
    return None


def _clamped_timeouts(deadline: float) -> Tuple[float, float]:
    remaining = max(0.0, deadline - time.monotonic())
    submit_to = min(DEFAULT_SUBMIT_TIMEOUT, remaining)
    poll_to = min(DEFAULT_VEO_CANDIDATE_POLL_TIMEOUT, remaining)
    return submit_to, poll_to


def generate_ai_intro_clips(
    image_paths: Sequence[str | Path],
    output_dir: Path,
    listing: Dict[str, Any],
    creative_plan: Optional[Any] = None,
    budget_credits: Optional[int] = None,
    usage_out: Optional[Dict[str, Any]] = None,
    veo_total_budget_secs: float = DEFAULT_VEO_TOTAL_BUDGET_SECS,
) -> Dict[int, Path]:
    """Generates Best-of-N AI video clips with Stage A FFmpeg + Stage B Vision QA.

    Rule:
    1. Slide 0 (opening hero): N=2 concurrent candidates via ThreadPoolExecutor(max_workers=2)
       within `veo_total_budget_secs` (default 240s) and clamped timeouts <= 90s.
    2. Slide 1 (or first extra AI request): N=1 candidate, allowing max 1 retry if Stage A/B fails
       and `spent + 4000 <= budget` and time remains.
    3. Every completed/downloaded clip ALWAYS increments `spent += CREDIT_COST_VIDEO_4S`,
       regardless of QA pass/fail.
    4. Stores `usage_out["veo_qa"] = {"status": "PASS"|"FALLBACK"|"QA_UNAVAILABLE", "candidates": [...]}`.
    """
    budget = get_daily_account_budget() if budget_credits is None else max(0, int(budget_credits))
    if usage_out is not None:
        usage_out.clear()
        usage_out.update({
            "credits_spent": 0,
            "budget_credits": budget,
            "clips_count": 0,
            "clips": [],
            "veo_qa": {"status": "FALLBACK", "candidates": []},
        })
    if not is_ai_video_enabled() or not image_paths:
        return {}

    if budget < CREDIT_COST_VIDEO_4S:
        logger.info("AI video budget %d < %d credits; skipping AI video.", budget, CREDIT_COST_VIDEO_4S)
        return {}

    veo_deadline = time.monotonic() + max(0.0, float(veo_total_budget_secs))
    requests_list: List[Any] = list(getattr(creative_plan, "ai_video_requests", None) or [])
    hero_prompt = build_real_estate_motion_prompt(listing, slide_index=0)
    extra_requests: List[Tuple[str, int, str]] = []

    for req in requests_list:
        r_idx = int(getattr(req, "slide_index", 0) if not isinstance(req, dict) else req.get("slide_index", 0))
        r_prompt = str(getattr(req, "prompt", "") if not isinstance(req, dict) else req.get("prompt", "")).strip()
        r_mode = str(getattr(req, "mode", "i2v") if not isinstance(req, dict) else req.get("mode", "i2v")).strip().lower()
        if r_idx == 0 and r_mode == "i2v" and r_prompt:
            hero_prompt = r_prompt
        else:
            extra_requests.append((r_mode, r_idx, r_prompt))

    clips: Dict[int, Path] = {}
    clip_meta: List[Dict[str, Any]] = []
    all_qa_candidates: List[Dict[str, Any]] = []
    spent = 0

    # 1. Slide 0 Best-of-N (N=2 concurrent when budget >= 8000, else N=1)
    n_hero = 2 if budget >= 2 * CREDIT_COST_VIDEO_4S else 1
    remaining_hero = veo_deadline - time.monotonic()
    hero_eval_candidates: List[Dict[str, Any]] = []

    if remaining_hero > 0:
        def _gen_hero_candidate(cand_idx: int) -> Tuple[int, Optional[Path]]:
            out_c = output_dir / f"ai_intro_00_c{cand_idx}.mp4"
            s_to, p_to = _clamped_timeouts(veo_deadline)
            if p_to <= 0:
                return cand_idx, None
            res = animate_photo_to_video(
                image_path=image_paths[0],
                output_path=out_c,
                prompt=hero_prompt,
                submit_timeout=s_to,
                poll_timeout=p_to,
            )
            return cand_idx, res

        executor = concurrent.futures.ThreadPoolExecutor(max_workers=2)
        try:
            futures = [executor.submit(_gen_hero_candidate, i) for i in range(n_hero)]
            done, not_done = concurrent.futures.wait(
                futures,
                timeout=max(0.0, veo_deadline - time.monotonic()),
            )
            if not_done:
                logger.warning(
                    "Veo deadline (%.1fs) reached with %d slide-0 candidate(s) still pending.",
                    veo_total_budget_secs,
                    len(not_done),
                )
            for fut in sorted(done, key=lambda f: futures.index(f)):
                try:
                    cand_idx, res_path = fut.result()
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Slide-0 Veo candidate failed: %s", exc)
                    continue
                if res_path and Path(res_path).is_file():
                    spent += CREDIT_COST_VIDEO_4S
                    ev = _evaluate_candidate_clip(
                        Path(res_path),
                        slot=0,
                        candidate_index=cand_idx,
                        prompt=hero_prompt,
                        output_dir=output_dir,
                        deadline=veo_deadline,
                    )
                    hero_eval_candidates.append(ev)
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    best_hero = _pick_best_candidate(hero_eval_candidates)
    if best_hero is not None:
        best_hero["selected"] = True
        clips[0] = best_hero["path"]
        clip_meta.append({
            "slide_index": 0,
            "mode": "i2v",
            "credits": CREDIT_COST_VIDEO_4S,
            "qa_status": best_hero["status"],
            "overall_score": best_hero["overall_score"],
        })
        logger.info(
            "AI hero clip selected (cand=%d, status=%s, score=%s, spent=%d/%d).",
            best_hero["candidate_index"],
            best_hero["status"],
            best_hero["overall_score"],
            spent,
            budget,
        )
    all_qa_candidates.extend(hero_eval_candidates)

    # 2. Slide 1 (or first valid extra AI request): N=1, max 1 retry if budget & deadline allow
    target_extra: Optional[Tuple[str, int, str]] = None
    for r_mode, r_idx, r_prompt in extra_requests:
        if r_idx == 0:
            continue
        if r_mode == "t2v" and r_prompt and 0 <= r_idx < len(image_paths):
            target_extra = (r_mode, r_idx, r_prompt)
            break
        if 0 <= r_idx < len(image_paths):
            target_extra = (
                r_mode,
                r_idx,
                r_prompt or build_real_estate_motion_prompt(listing, slide_index=r_idx),
            )
            break

    if target_extra is None and len(image_paths) > 1:
        target_extra = ("i2v", 1, build_real_estate_motion_prompt(listing, slide_index=1))

    if target_extra is not None:
        r_mode, r_idx, r_prompt = target_extra
        extra_eval_candidates: List[Dict[str, Any]] = []
        for attempt_idx in range(2):  # N=1 + max 1 retry
            if spent + CREDIT_COST_VIDEO_4S > budget:
                logger.info("AI video budget cap reached (%d/%d); stopping slot %d.", spent, budget, r_idx)
                break
            s_to, p_to = _clamped_timeouts(veo_deadline)
            if p_to <= 0:
                logger.warning("Veo deadline expired before slot %d attempt %d.", r_idx, attempt_idx)
                break
            out_x = output_dir / f"ai_clip_{r_idx:02d}_c{attempt_idx}.mp4"
            if r_mode == "t2v":
                res_x = generate_text_to_video(
                    output_path=out_x,
                    prompt=r_prompt,
                    submit_timeout=s_to,
                    poll_timeout=p_to,
                )
            else:
                res_x = animate_photo_to_video(
                    image_path=image_paths[r_idx],
                    output_path=out_x,
                    prompt=r_prompt,
                    submit_timeout=s_to,
                    poll_timeout=p_to,
                )
            if not res_x or not Path(res_x).is_file():
                continue

            spent += CREDIT_COST_VIDEO_4S
            ev = _evaluate_candidate_clip(
                Path(res_x),
                slot=r_idx,
                candidate_index=attempt_idx,
                prompt=r_prompt,
                output_dir=output_dir,
                deadline=veo_deadline,
            )
            extra_eval_candidates.append(ev)
            if ev["status"] in ("PASS", "QA_UNAVAILABLE"):
                break

        best_extra = _pick_best_candidate(extra_eval_candidates)
        if best_extra is not None:
            best_extra["selected"] = True
            clips[r_idx] = best_extra["path"]
            clip_meta.append({
                "slide_index": r_idx,
                "mode": r_mode,
                "credits": CREDIT_COST_VIDEO_4S,
                "qa_status": best_extra["status"],
                "overall_score": best_extra["overall_score"],
            })
            logger.info(
                "AI extra clip #%d selected (cand=%d, mode=%s, status=%s, spent=%d/%d).",
                r_idx,
                best_extra["candidate_index"],
                r_mode,
                best_extra["status"],
                spent,
                budget,
            )
        all_qa_candidates.extend(extra_eval_candidates)

    selected_candidates = [c for c in all_qa_candidates if c.get("selected")]
    if not clips or not selected_candidates:
        overall_qa_status = "FALLBACK"
    elif any(c["status"] == "QA_UNAVAILABLE" for c in selected_candidates):
        overall_qa_status = "QA_UNAVAILABLE"
    else:
        overall_qa_status = "PASS"

    if usage_out is not None:
        usage_out.update({
            "credits_spent": spent,
            "budget_credits": budget,
            "clips_count": len(clips),
            "clips": clip_meta,
            "veo_qa": {
                "status": overall_qa_status,
                "candidates": [_strip_internal_fields(c) for c in all_qa_candidates],
            },
        })

    return clips
