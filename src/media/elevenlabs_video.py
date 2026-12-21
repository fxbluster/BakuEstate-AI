"""ElevenLabs Flows Image-to-Video & Text-to-Video Generator (Google Veo 3.1).

Animates real property photos (and optional atmospheric b-roll) into smooth 4-second
silent 720p cinematic clips via ElevenLabs Flows Video API (`POST /v1/flows/video`),
enforcing a strict per-account daily credit budget (default: 10,000 credits = 1 mandatory
4,000-credit hero I2V clip + up to 6,000 remaining credits for AI-chosen clip(s)).

Gracefully falls back to FFmpeg Ken Burns motion on any API/permission/timeout error.
"""

from __future__ import annotations

import base64
import io
import logging
import os
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from PIL import Image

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
DEFAULT_DAILY_ACCOUNT_BUDGET = 10000
DEFAULT_MIN_ACCOUNT_SPEND = 8000


def _encode_photo_base64(image_path: Path, max_dimension: int = MAX_INPUT_DIMENSION) -> Optional[str]:
    """Loads a local property photo, resizes if needed, and returns base64 JPEG."""
    if not image_path.is_file():
        return None
    try:
        with Image.open(image_path) as img:
            w, h = img.size
            if max(w, h) > max_dimension:
                ratio = max_dimension / float(max(w, h))
                img = img.resize(
                    (max(1, int(w * ratio)), max(1, int(h * ratio))),
                    getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC),
                )
            if img.mode != "RGB":
                img = img.convert("RGB")
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=88)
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
        resp = None
        for frame_key in ("start_frame", "first_frame", "image"):
            payload: Dict[str, Any] = {
                "model_id": target_model,
                "prompt": prompt,
                "duration_secs": int(duration_secs),
                "resolution": str(resolution),
                "generate_audio": bool(generate_audio),
                frame_key: image_ref,
            }
            resp = requests.post(
                ELEVENLABS_FLOWS_VIDEO_URL,
                headers=headers,
                json=payload,
                timeout=submit_timeout,
            )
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
        return max(0, int(os.getenv("ELEVENLABS_AI_DAILY_BUDGET", str(DEFAULT_DAILY_ACCOUNT_BUDGET))))
    except ValueError:
        return DEFAULT_DAILY_ACCOUNT_BUDGET


def get_min_account_spend(budget: Optional[int] = None) -> int:
    cap = get_daily_account_budget() if budget is None else max(0, int(budget))
    try:
        raw = int(os.getenv("ELEVENLABS_AI_MIN_SPEND", str(DEFAULT_MIN_ACCOUNT_SPEND)))
    except ValueError:
        raw = DEFAULT_MIN_ACCOUNT_SPEND
    return max(0, min(raw, cap))


def generate_ai_intro_clips(
    image_paths: Sequence[str | Path],
    output_dir: Path,
    listing: Dict[str, Any],
    max_clips: int = 1,
    creative_plan: Optional[Any] = None,
    budget_credits: Optional[int] = None,
    usage_out: Optional[Dict[str, Any]] = None,
) -> Dict[int, Path]:
    """Generates AI video clips under a strict per-account daily credit budget.

    Rule:
    1. Slide 0 (opening hero) is MANDATORY (4,000 credits, Image-to-Video, 4s silent 720p).
       Uses Gemini's custom prompt for slide 0 if present in `creative_plan.ai_video_requests`.
    2. Remaining budget (default 10,000 - 4,000 = 6,000 credits) may fund optional extra
       AI-requested clip(s) (I2V on another real slide or T2V b-roll, 4,000 credits each).
       Never exceeds `budget_credits`.
    """
    budget = get_daily_account_budget() if budget_credits is None else max(0, int(budget_credits))
    if usage_out is not None:
        usage_out.clear()
        usage_out.update({
            "credits_spent": 0,
            "budget_credits": budget,
            "clips_count": 0,
            "clips": [],
        })
    if not is_ai_video_enabled() or not image_paths:
        return {}

    if budget < CREDIT_COST_VIDEO_4S:
        logger.info("AI video budget %d < %d credits; skipping AI video.", budget, CREDIT_COST_VIDEO_4S)
        return {}

    requests_list: List[Any] = list(getattr(creative_plan, "ai_video_requests", None) or [])
    hero_prompt = build_real_estate_motion_prompt(listing, slide_index=0)
    extra_requests: List[Any] = []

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
    spent = 0

    # 1. MANDATORY Clip #0 (opening hero photo, Image-to-Video)
    out0 = output_dir / "ai_intro_00.mp4"
    res0 = animate_photo_to_video(
        image_path=image_paths[0],
        output_path=out0,
        prompt=hero_prompt,
    )
    if res0 and res0.is_file():
        clips[0] = res0
        spent += CREDIT_COST_VIDEO_4S
        clip_meta.append({"slide_index": 0, "mode": "i2v", "credits": CREDIT_COST_VIDEO_4S})
        logger.info("AI video hero clip ready (spent=%d/%d credits).", spent, budget)

    # 2. OPTIONAL extra AI-chosen clips within remaining budget (strict hard cap)
    for r_mode, r_idx, r_prompt in extra_requests:
        if spent + CREDIT_COST_VIDEO_4S > budget:
            logger.info("AI video budget cap reached (%d/%d); skipping extra request.", spent, budget)
            break
        if r_idx in clips or r_idx < 0 or r_idx >= len(image_paths):
            continue
        out_p = output_dir / f"ai_clip_{r_idx:02d}.mp4"
        if r_mode == "t2v" and r_prompt:
            res_x = generate_text_to_video(output_path=out_p, prompt=r_prompt)
        else:
            use_prompt = r_prompt or build_real_estate_motion_prompt(listing, slide_index=r_idx)
            res_x = animate_photo_to_video(image_path=image_paths[r_idx], output_path=out_p, prompt=use_prompt)
        if res_x and res_x.is_file():
            clips[r_idx] = res_x
            spent += CREDIT_COST_VIDEO_4S
            clip_meta.append({"slide_index": r_idx, "mode": r_mode, "credits": CREDIT_COST_VIDEO_4S})
            logger.info("AI extra clip #%d ready (mode=%s, spent=%d/%d credits).", r_idx, r_mode, spent, budget)

    # 3. MINIMUM SPEND FLOOR (default: 8,000 credits = at least 2 clips per video)
    min_spend = get_min_account_spend(budget)
    if spent < min_spend and spent + CREDIT_COST_VIDEO_4S <= budget:
        for fallback_idx in range(1, len(image_paths)):
            if spent >= min_spend or spent + CREDIT_COST_VIDEO_4S > budget:
                break
            if fallback_idx in clips:
                continue
            out_fb = output_dir / f"ai_clip_{fallback_idx:02d}.mp4"
            fb_prompt = build_real_estate_motion_prompt(listing, slide_index=fallback_idx)
            res_fb = animate_photo_to_video(
                image_path=image_paths[fallback_idx],
                output_path=out_fb,
                prompt=fb_prompt,
            )
            if res_fb and res_fb.is_file():
                clips[fallback_idx] = res_fb
                spent += CREDIT_COST_VIDEO_4S
                clip_meta.append({
                    "slide_index": fallback_idx,
                    "mode": "i2v",
                    "credits": CREDIT_COST_VIDEO_4S,
                    "fallback_min_spend": True,
                })
                logger.info(
                    "AI min-spend fallback clip #%d ready (spent=%d/%d credits, min=%d).",
                    fallback_idx,
                    spent,
                    budget,
                    min_spend,
                )

    if usage_out is not None:
        usage_out.update({
            "credits_spent": spent,
            "budget_credits": budget,
            "clips_count": len(clips),
            "clips": clip_meta,
        })

    return clips
