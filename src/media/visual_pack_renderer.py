"""Sandboxed Playwright HTML/CSS/SVG -> RGBA PNG sequence renderer for visual packs."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

from PIL import Image

from src.media.ffmpeg_compositor import get_ffmpeg_executable

logger = logging.getLogger("visual_pack_renderer")

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
PACKS_ROOT = REPO_ROOT / "templates" / "packs"
DEFAULT_CACHE_ROOT = REPO_ROOT / "data" / "output" / "pack_cache"

PACK_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,31}$")
REQUIRED_SAFE_ZONES = ("intro_card", "top_header", "cta_footer", "editorial_beat")
AZ_REQUIRED_GLYPHS = "əƏğĞşŞçÇıİöÖüÜ"

DEFAULT_PROP_LIMITS: Dict[str, int] = {
    "title": 64,
    "district": 32,
    "price": 24,
    "specs": 48,
    "hook_text": 60,
    "cta_line": 48,
    "cta_top": 48,
    "phone": 32,
    "price_m2": 32,
    "metro": 32,
    "label": 24,
    "sub": 64,
}


def validate_pack_id(pack_id: str) -> Path:
    """Validate pack_id regex and ensure its resolved path stays strictly inside PACKS_ROOT."""
    if not isinstance(pack_id, str) or not PACK_ID_RE.match(pack_id):
        raise ValueError(f"Invalid pack_id {pack_id!r}; must match {PACK_ID_RE.pattern}")

    root_resolved = PACKS_ROOT.resolve()
    candidate = (root_resolved / pack_id).resolve()
    try:
        candidate.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"pack_id path traversal rejected: {pack_id!r}") from exc

    if candidate == root_resolved or candidate.parent != root_resolved:
        raise ValueError(f"pack_id must resolve directly under {root_resolved}")
    return candidate


def load_pack_manifest(pack_id: str) -> Dict[str, Any]:
    """Load and validate manifest.json for a visual pack."""
    pack_dir = validate_pack_id(pack_id)
    manifest_path = pack_dir / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Pack manifest not found: {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("pack_id") != pack_id:
        raise ValueError(f"Manifest pack_id mismatch: expected {pack_id!r}, got {manifest.get('pack_id')!r}")
    if manifest.get("schema_version") != 1:
        raise ValueError(f"Unsupported schema_version: {manifest.get('schema_version')!r}")

    canvas = manifest.get("canvas") or {}
    if not (canvas.get("width") == 1080 and canvas.get("height") == 1920 and canvas.get("fps") == 30):
        raise ValueError(f"Invalid canvas in manifest: {canvas!r}")

    safe_zones = manifest.get("safe_zones") or {}
    for zone_name in REQUIRED_SAFE_ZONES:
        zone = safe_zones.get(zone_name)
        if not isinstance(zone, dict) or not all(k in zone for k in ("x", "y", "w", "h")):
            raise ValueError(f"Manifest missing required safe_zone {zone_name!r}")

    fonts = manifest.get("fonts") or []
    if not fonts:
        raise ValueError("Manifest must declare at least one bundled local font")
    for font_name in fonts:
        font_path = (pack_dir / "fonts" / font_name).resolve()
        try:
            font_path.relative_to(pack_dir.resolve())
        except ValueError as exc:
            raise ValueError(f"Font path escapes pack dir: {font_name!r}") from exc
        if not font_path.is_file():
            raise FileNotFoundError(f"Bundled font missing: {font_path}")

    return manifest


def validate_and_clamp_props(manifest: Dict[str, Any], props: Dict[str, Any]) -> Dict[str, Any]:
    """Validate types and clamp string prop lengths strictly according to manifest schema."""
    schema_props = manifest.get("props") or {}
    out: Dict[str, Any] = {}

    for key, spec in schema_props.items():
        if key not in props or props[key] is None:
            if "default" in spec:
                out[key] = spec["default"]
            continue

        val = props[key]
        ptype = spec.get("type", "string")
        if ptype == "boolean":
            out[key] = bool(val)
        else:
            text = str(val).strip()
            max_len = int(spec.get("max_length", DEFAULT_PROP_LIMITS.get(key, 64)))
            out[key] = text[:max_len]

    # Preserve extra simple string/bool props (e.g. beat-specific label/sub) with safe clamping
    for key, val in (props or {}).items():
        if key in out or val is None:
            continue
        if isinstance(val, bool):
            out[key] = val
        elif isinstance(val, (str, int, float)):
            max_len = DEFAULT_PROP_LIMITS.get(key, 64)
            out[key] = str(val).strip()[:max_len]

    return out


def _dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for fname in files:
            fpath = Path(root) / fname
            try:
                total += fpath.stat().st_size
            except OSError:
                pass
    return total


def _entry_mtime(path: Path) -> float:
    try:
        latest = path.stat().st_mtime
    except OSError:
        return 0.0
    for root, _, files in os.walk(path):
        for fname in files:
            try:
                mt = (Path(root) / fname).stat().st_mtime
                if mt > latest:
                    latest = mt
            except OSError:
                pass
    return latest


def evict_pack_cache(
    cache_root: Path,
    *,
    max_bytes: int = 5 * 1024**3,
    ttl_days: int = 7,
) -> int:
    """Evict expired (> ttl_days) and LRU entries exceeding max_bytes. Returns bytes freed."""
    if not cache_root.exists():
        return 0

    now = time.time()
    ttl_cutoff = now - (ttl_days * 86400)
    freed = 0
    survivors: List[Tuple[float, int, Path]] = []

    for child in list(cache_root.iterdir()):
        if not child.is_dir():
            continue
        mtime = _entry_mtime(child)
        size = _dir_size_bytes(child)
        if mtime < ttl_cutoff:
            shutil.rmtree(child, ignore_errors=True)
            freed += size
        else:
            survivors.append((mtime, size, child))

    total_bytes = sum(item[1] for item in survivors)
    if total_bytes > max_bytes:
        survivors.sort(key=lambda x: x[0])  # oldest first (LRU)
        for _, size, child in survivors:
            if total_bytes <= max_bytes:
                break
            shutil.rmtree(child, ignore_errors=True)
            freed += size
            total_bytes -= size

    return freed


def check_dom_overflow(page: Any, safe_zone: Dict[str, Any]) -> Tuple[bool, str]:
    """Check Playwright page for DOM overflow or safe-zone breach. Returns (is_ok, reason)."""
    w = int(safe_zone.get("w", 0))
    h = int(safe_zone.get("h", 0))
    metrics = page.evaluate(
        """() => {
            const doc = document.documentElement;
            const root = document.getElementById('root') || document.body.firstElementChild;
            const r = root ? root.getBoundingClientRect() : { width: 0, height: 0, right: 0, bottom: 0 };
            const overflow = [];
            if (doc.scrollWidth > doc.clientWidth + 1) overflow.push(`doc.scrollWidth=${doc.scrollWidth}>${doc.clientWidth}`);
            if (doc.scrollHeight > doc.clientHeight + 1) overflow.push(`doc.scrollHeight=${doc.scrollHeight}>${doc.clientHeight}`);
            if (root && root.scrollWidth > root.clientWidth + 1) overflow.push(`root.scrollWidth=${root.scrollWidth}>${root.clientWidth}`);
            if (root && root.scrollHeight > root.clientHeight + 1) overflow.push(`root.scrollHeight=${root.scrollHeight}>${root.clientHeight}`);
            return {
                overflow,
                rectW: r.width,
                rectH: r.height,
                rectRight: r.right,
                rectBottom: r.bottom,
            };
        }"""
    )
    if metrics["overflow"]:
        return False, "; ".join(metrics["overflow"])
    if w > 0 and metrics["rectRight"] > w + 2:
        return False, f"safe_zone width exceeded: right={metrics['rectRight']:.1f} > {w}"
    if h > 0 and metrics["rectBottom"] > h + 2:
        return False, f"safe_zone height exceeded: bottom={metrics['rectBottom']:.1f} > {h}"
    return True, "ok"


def _make_route_guard(pack_dir: Path):
    pack_resolved = pack_dir.resolve()

    def _guard(route: Any) -> None:
        url = route.request.url
        parsed = urlparse(url)
        if parsed.scheme == "data":
            route.continue_()
            return
        if parsed.scheme != "file":
            route.abort("blockedbyclient")
            return
        raw_path = unquote(parsed.path or "")
        if os.name == "nt" and raw_path.startswith("/") and len(raw_path) >= 3 and raw_path[2] == ":":
            raw_path = raw_path[1:]
        try:
            target = Path(raw_path).resolve()
            target.relative_to(pack_resolved)
            route.continue_()
        except Exception:
            route.abort("blockedbyclient")

    return _guard


def _cache_key(pack_id: str, props: Dict[str, Any], beats: Optional[List[Dict[str, Any]]]) -> str:
    payload = json.dumps(
        {"pack_id": pack_id, "props": props, "beats": beats or []},
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


def _render_template(
    browser: Any,
    pack_dir: Path,
    html_rel: str,
    safe_zone: Dict[str, Any],
    props: Dict[str, Any],
    out_target: Path,
    *,
    num_frames: int = 1,
    strict: bool = False,
    timeout_ms: int = 30000,
) -> Path:
    html_path = (pack_dir / html_rel).resolve()
    html_path.relative_to(pack_dir.resolve())
    if not html_path.is_file():
        raise FileNotFoundError(f"Pack template not found: {html_path}")

    context = browser.new_context(
        viewport={"width": int(safe_zone["w"]), "height": int(safe_zone["h"])},
        device_scale_factor=1,
        java_script_enabled=True,
        offline=True,
    )
    try:
        page = context.new_page()
        page.set_default_timeout(timeout_ms)
        page.route("**/*", _make_route_guard(pack_dir))
        page.goto(html_path.as_uri(), wait_until="load", timeout=timeout_ms)
        # Strict CSP ("default-src 'none'") intentionally blocks inline <script> tags
        # from untrusted DOM content. Execute the trusted local template's own script
        # body via Playwright CDP evaluate so window.__applyProps / __setFrame register
        # without relaxing the HTML CSP meta tag.
        if not page.evaluate("() => typeof window.__applyProps === 'function'"):
            html_source = html_path.read_text(encoding="utf-8")
            for m in re.finditer(r"<script[^>]*>([\s\S]*?)</script>", html_source, flags=re.IGNORECASE):
                script_body = m.group(1).strip()
                if script_body:
                    page.evaluate(f"() => {{\n{script_body}\n}}")
        if strict and not page.evaluate("() => typeof window.__applyProps === 'function'"):
            raise RuntimeError(f"Template {html_rel} failed to register window.__applyProps")
        page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
        page.evaluate("(p) => { if (window.__applyProps) window.__applyProps(p); }", props)
        page.evaluate("([f, t]) => { if (window.__setFrame) window.__setFrame(f, t); }", [0, num_frames])

        is_ok, reason = check_dom_overflow(page, safe_zone)
        if not is_ok:
            msg = f"DOM overflow in {html_rel}: {reason}"
            if strict:
                raise RuntimeError(msg)
            logger.warning(msg)

        if num_frames <= 1:
            out_target.parent.mkdir(parents=True, exist_ok=True)
            page.evaluate("(t) => { if (window.__setFrame) window.__setFrame(0, t); }", 1)
            page.screenshot(path=str(out_target), omit_background=True, timeout=timeout_ms)
            return out_target

        out_target.mkdir(parents=True, exist_ok=True)
        for frame_idx in range(num_frames):
            page.evaluate(
                "([f, t]) => { if (window.__setFrame) window.__setFrame(f, t); }",
                [frame_idx, num_frames],
            )
            frame_path = out_target / f"{frame_idx + 1:04d}.png"
            page.screenshot(path=str(frame_path), omit_background=True, timeout=timeout_ms)
        return out_target
    finally:
        context.close()


def render_pack_overlays(
    pack_id: str,
    props: Dict[str, Any],
    output_dir: Path,
    *,
    beats: Optional[List[Dict[str, Any]]] = None,
    strict: bool = False,
    cache_root: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Render a visual pack's 30 FPS RGBA PNG sequences (cached by sha256(pack_id + props)).
    Returns dict with paths and safe-zone metadata for intro_card, top_header, cta_footer, and beats.
    """
    pack_dir = validate_pack_id(pack_id)
    manifest = load_pack_manifest(pack_id)
    clamped_props = validate_and_clamp_props(manifest, props)
    safe_zones = manifest["safe_zones"]
    templates = manifest.get("templates") or {}
    beat_templates = templates.get("beats") or {}

    eff_cache_root = cache_root or DEFAULT_CACHE_ROOT
    eff_cache_root.mkdir(parents=True, exist_ok=True)
    c_key = _cache_key(pack_id, clamped_props, beats)
    cache_dir = eff_cache_root / c_key
    meta_file = cache_dir / "render_meta.json"

    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    if meta_file.is_file() and not strict:
        try:
            os.utime(cache_dir, None)
            cached_meta = json.loads(meta_file.read_text(encoding="utf-8"))
            logger.info("Pack cache hit for %s (%s)", pack_id, c_key)
            return cached_meta
        except Exception as exc:
            logger.warning("Pack cache read failed for %s: %s", c_key, exc)

    from playwright.sync_api import sync_playwright

    intro_frames = int((templates.get("intro_card") or {}).get("frames", 66))
    result: Dict[str, Any] = {
        "pack_id": pack_id,
        "cache_key": c_key,
        "fps": int(manifest["canvas"]["fps"]),
        "safe_zones": safe_zones,
        "intro_card": {
            "seq_pattern": str(cache_dir / "intro_card" / "%04d.png"),
            "dir": str(cache_dir / "intro_card"),
            "frames": intro_frames,
            "safe_zone": safe_zones["intro_card"],
        },
        "top_header": {
            "path": str(cache_dir / "top_header.png"),
            "safe_zone": safe_zones["top_header"],
        },
        "cta_footer": {
            "path": str(cache_dir / "cta_footer.png"),
            "safe_zone": safe_zones["cta_footer"],
        },
        "beats": [],
    }

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            _render_template(
                browser,
                pack_dir,
                (templates.get("intro_card") or {}).get("file", "intro_card.html"),
                safe_zones["intro_card"],
                clamped_props,
                cache_dir / "intro_card",
                num_frames=intro_frames,
                strict=strict,
            )
            _render_template(
                browser,
                pack_dir,
                (templates.get("top_header") or {}).get("file", "top_header.html"),
                safe_zones["top_header"],
                clamped_props,
                cache_dir / "top_header.png",
                num_frames=1,
                strict=strict,
            )
            _render_template(
                browser,
                pack_dir,
                (templates.get("cta_footer") or {}).get("file", "cta_footer.html"),
                safe_zones["cta_footer"],
                clamped_props,
                cache_dir / "cta_footer.png",
                num_frames=1,
                strict=strict,
            )

            for idx, beat in enumerate(beats or []):
                beat_id = str(beat.get("beat_id") or beat.get("type") or "").strip()
                bt_meta = beat_templates.get(beat_id)
                if not bt_meta:
                    logger.warning("Unknown beat_id %r in pack %s; skipping", beat_id, pack_id)
                    continue
                beat_frames = int(bt_meta.get("frames", 60))
                beat_props = dict(clamped_props)
                if isinstance(beat.get("props"), dict):
                    validated_beat = validate_and_clamp_props(manifest, beat["props"])
                    beat_props.update({k: v for k, v in validated_beat.items() if k in beat["props"]})
                beat_dir = cache_dir / f"beat_{idx}_{beat_id}"
                _render_template(
                    browser,
                    pack_dir,
                    bt_meta["file"],
                    safe_zones["editorial_beat"],
                    beat_props,
                    beat_dir,
                    num_frames=beat_frames,
                    strict=strict,
                )
                result["beats"].append({
                    "beat_id": beat_id,
                    "start": beat.get("start"),
                    "end": beat.get("end"),
                    "dir": str(beat_dir),
                    "seq_pattern": str(beat_dir / "%04d.png"),
                    "frames": beat_frames,
                    "safe_zone": safe_zones["editorial_beat"],
                })
        finally:
            browser.close()

    cache_dir.mkdir(parents=True, exist_ok=True)
    meta_file.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    evict_pack_cache(eff_cache_root)
    return result


def generate_contact_sheet(
    mp4_path: Path,
    out_jpg: Path,
    duration_sec: float,
    *,
    insert_start_sec: Optional[float] = None,
) -> Path:
    """Extract 5 JPEG frames via FFmpeg (no ffprobe) and stitch horizontally into out_jpg."""
    mp4_path = Path(mp4_path)
    out_jpg = Path(out_jpg)
    out_jpg.parent.mkdir(parents=True, exist_ok=True)

    dur = max(1.0, float(duration_sec or 0.0))
    t4 = (float(insert_start_sec) + 1.0) if insert_start_sec is not None else (0.75 * dur)
    timestamps = [
        min(0.5, dur),
        min(2.0, dur),
        0.5 * dur,
        min(max(0.0, t4), dur),
        max(0.5, dur - 1.2),
    ]

    ffmpeg_exe = get_ffmpeg_executable()
    temp_dir = Path(tempfile.mkdtemp(prefix="contact_sheet_"))
    frames: List[Image.Image] = []
    try:
        for idx, ts in enumerate(timestamps):
            frame_jpg = temp_dir / f"frame_{idx}.jpg"
            cmd = [
                ffmpeg_exe, "-y",
                "-ss", f"{ts:.2f}",
                "-i", str(mp4_path),
                "-frames:v", "1",
                "-q:v", "3",
                str(frame_jpg),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
            if res.returncode != 0 or not frame_jpg.is_file():
                raise RuntimeError(f"FFmpeg frame extract failed at {ts:.2f}s: {res.stderr[-300:]}")
            with Image.open(frame_jpg) as im:
                frames.append(im.convert("RGB").copy())

        target_h = max(im.height for im in frames)
        resized = [
            im if im.height == target_h else im.resize((int(im.width * (target_h / im.height)), target_h), Image.Resampling.LANCZOS)
            for im in frames
        ]
        total_w = sum(im.width for im in resized)
        sheet = Image.new("RGB", (total_w, target_h), (10, 14, 24))
        x = 0
        for im in resized:
            sheet.paste(im, (x, 0))
            x += im.width
        sheet.save(out_jpg, "JPEG", quality=88)
        return out_jpg
    finally:
        for im in frames:
            im.close()
        shutil.rmtree(temp_dir, ignore_errors=True)
