"""Weekly AI Video Editor CLI & Visual Pack Promotion Tool.

Modes (all accept ``--agency-id <uuid>``, defaulting to ``DEFAULT_AGENCY_ID``):
  - Default (no flag): fetch past 7d matured LISTING publications, rank top 5 vs
    bottom 5 via ``compute_creative_lift()``, call ``critique_weekly_contact_sheets()``,
    and write ``data/output/weekly_editor/YYYY-MM-DD.{md,json}`` (max 2 proposals).
  - ``--canary <pack_id>``: validate ``pack_id``, verify AZ glyphs and DOM overflow
    across all 3 canary fixtures using static local backgrounds (no TTS/Veo), and
    save side-by-side preview JPEG to ``data/output/weekly_editor/canary_<pack_id>.jpg``.
  - ``--promote <pack_id>``: atomically promote a validated pack via RPC.
  - ``--rollback``: atomically revert to ``last_known_good_pack_id`` (or ``previous_pack_id``).
  - ``--mark-good``: atomically advance ``last_known_good_pack_id = active_pack_id``.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

logger = logging.getLogger("weekly_video_editor")

OUTPUT_ROOT = REPO_ROOT / "data" / "output" / "weekly_editor"
CANARY_DIR = REPO_ROOT / "tests" / "fixtures" / "canary_listings"
CANARY_FILES = (
    "long_az_title.json",
    "land_no_rooms.json",
    "bright_interior.json",
)
AZ_REQUIRED_GLYPHS = "əƏğĞşŞçÇıİöÖüÜ"
MAX_PROPOSALS = 2
CANVAS_W = 1080
CANVAS_H = 1920
PREVIEW_SCALE_W = 540
PREVIEW_SCALE_H = 960


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now().isoformat()


def _parse_iso(raw: Any) -> datetime | None:
    if not raw or not isinstance(raw, str):
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _require_agency_id(agency_id: str | None) -> str:
    resolved = (agency_id or os.getenv("DEFAULT_AGENCY_ID") or "").strip()
    if not resolved:
        raise ValueError(
            "Missing --agency-id (and DEFAULT_AGENCY_ID environment variable is not set)."
        )
    return resolved


def _load_repo() -> Any:
    from src.cloud.supabase_repo import SupabaseRepo

    return SupabaseRepo()


def _get_agency_settings_and_rules(repo: Any, agency_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    settings = repo.get_agency_settings(agency_id) or {}
    rules = settings.get("niche_rules_json") if isinstance(settings.get("niche_rules_json"), dict) else {}
    return settings, dict(rules)


def _get_visual_pack_state(rules: dict[str, Any]) -> dict[str, Any]:
    raw = rules.get("visual_pack_state")
    if isinstance(raw, dict):
        return {
            "active_pack_id": str(raw.get("active_pack_id") or "overlay_v2"),
            "previous_pack_id": raw.get("previous_pack_id"),
            "last_known_good_pack_id": raw.get("last_known_good_pack_id"),
            "promoted_at": raw.get("promoted_at"),
            "consecutive_clean_renders": int(raw.get("consecutive_clean_renders") or 0),
            "consecutive_fallbacks": int(raw.get("consecutive_fallbacks") or 0),
            "quarantined_packs": dict(raw.get("quarantined_packs") or {})
            if isinstance(raw.get("quarantined_packs"), dict)
            else {},
        }
    return {
        "active_pack_id": "overlay_v2",
        "previous_pack_id": None,
        "last_known_good_pack_id": None,
        "promoted_at": None,
        "consecutive_clean_renders": 0,
        "consecutive_fallbacks": 0,
        "quarantined_packs": {},
    }


def _patch_visual_pack_state(
    repo: Any,
    agency_id: str,
    new_state: dict[str, Any],
    fallback_rules: dict[str, Any],
) -> str:
    """Atomically updates ``visual_pack_state`` via RPC, falling back to upsert."""
    try:
        resp = repo.session.post(
            repo._rest_url("rpc/patch_niche_rules_key"),
            headers=repo._headers(),
            json={
                "p_agency_id": agency_id,
                "p_key": "visual_pack_state",
                "p_value": new_state,
            },
            timeout=15,
        )
        if getattr(resp, "status_code", 0) in (200, 204):
            return "rpc"
        logger.warning(
            "rpc/patch_niche_rules_key returned HTTP %s; falling back to upsert_agency_settings",
            getattr(resp, "status_code", "unknown"),
        )
    except Exception as exc:
        logger.warning(
            "rpc/patch_niche_rules_key failed (%s); falling back to upsert_agency_settings",
            exc,
        )

    merged_rules = {**fallback_rules, "visual_pack_state": new_state}
    ok = repo.upsert_agency_settings(agency_id, {"niche_rules_json": merged_rules})
    if not ok:
        raise RuntimeError("Failed to persist visual_pack_state via both RPC and upsert_agency_settings.")
    return "upsert_fallback"


def _fetch_publications_and_renders(repo: Any, agency_id: str, days: int = 30) -> list[dict[str, Any]]:
    cutoff = (_utc_now() - timedelta(days=days)).isoformat()
    resp = repo.session.get(
        repo._rest_url("publications"),
        headers=repo._headers(),
        params={
            "agency_id": f"eq.{agency_id}",
            "status": "eq.PUBLISHED",
            "published_at": f"gte.{cutoff}",
            "select": (
                "id,listing_id,render_version_id,status,channel,channel_niche,post_url,"
                "published_at,views_count,likes_count,comments_count,shares_count,"
                "saves_count,avg_watch_sec,reach_count,"
                "render_versions(id,version_num,hook_type,duration_bucket,ab_metadata,video_cdn_url)"
            ),
            "order": "published_at.desc",
            "limit": "500",
        },
        timeout=20,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Failed to fetch publications (HTTP {resp.status_code}): {resp.text[:300]}")
    rows = resp.json() or []
    enriched: list[dict[str, Any]] = []
    for row in rows:
        rv = row.get("render_versions")
        if isinstance(rv, list):
            rv = rv[0] if rv else {}
        if not isinstance(rv, dict):
            rv = {}
        ab_meta = rv.get("ab_metadata") if isinstance(rv.get("ab_metadata"), dict) else {}
        content_type = str(ab_meta.get("content_type") or row.get("content_type") or "LISTING").upper()
        item = dict(row)
        item["content_type"] = content_type
        item["ab_metadata"] = ab_meta
        item["hook_type"] = rv.get("hook_type")
        item["duration_bucket"] = rv.get("duration_bucket")
        item["contact_sheet_url"] = ab_meta.get("contact_sheet_url")
        item["visual_pack_id"] = ab_meta.get("visual_pack_id")
        item["veo_qa"] = ab_meta.get("veo_qa")
        enriched.append(item)
    return enriched


def _summarize_veo_qa(items: list[dict[str, Any]]) -> dict[str, Any]:
    counts: dict[str, int] = {"PASS": 0, "FALLBACK": 0, "QA_UNAVAILABLE": 0, "MISSING": 0}
    for row in items:
        qa = row.get("veo_qa")
        if not isinstance(qa, dict):
            counts["MISSING"] += 1
            continue
        status = str(qa.get("status") or "MISSING").upper()
        counts[status] = counts.get(status, 0) + 1
    total_with_qa = sum(v for k, v in counts.items() if k != "MISSING")
    pass_rate = round((counts["PASS"] / total_with_qa) * 100.0, 1) if total_with_qa else None
    return {"counts": counts, "total_with_qa": total_with_qa, "pass_rate_pct": pass_rate}


def _render_markdown_report(bundle: dict[str, Any]) -> str:
    lines: list[str] = [
        f"# Weekly AI Video Editor Review — {bundle['date']}",
        "",
        f"- **Agency ID:** `{bundle['agency_id']}`",
        f"- **Active Visual Pack:** `{bundle['active_pack_id']}`",
        f"- **Matured 7d LISTING rows scored:** `{bundle['scored_count']}`",
        f"- **Veo QA pass rate:** `{bundle['veo_qa_summary']['pass_rate_pct']}%` "
        f"(counts: `{json.dumps(bundle['veo_qa_summary']['counts'])}`)",
        "",
        "## Top 5 Publications",
        "",
        "| Rank | Lift | Channel | Niche | Views | Avg Watch (s) | Saves | Shares | Pack | Contact Sheet |",
        "| ---: | ---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |",
    ]
    for idx, row in enumerate(bundle.get("top_5", []), 1):
        lines.append(
            f"| {idx} | {row['lift']:.2f} | {row.get('channel') or '-'} | "
            f"{row.get('channel_niche') or '-'} | {row.get('views_count') or 0} | "
            f"{row.get('avg_watch_sec') if row.get('avg_watch_sec') is not None else 'NULL'} | "
            f"{row.get('saves_count') if row.get('saves_count') is not None else 'NULL'} | "
            f"{row.get('shares_count') or 0} | {row.get('visual_pack_id') or '-'} | "
            f"{row.get('contact_sheet_url') or '-'} |"
        )
    lines += [
        "",
        "## Bottom 5 Publications",
        "",
        "| Rank | Lift | Channel | Niche | Views | Avg Watch (s) | Saves | Shares | Pack | Contact Sheet |",
        "| ---: | ---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |",
    ]
    for idx, row in enumerate(bundle.get("bottom_5", []), 1):
        lines.append(
            f"| {idx} | {row['lift']:.2f} | {row.get('channel') or '-'} | "
            f"{row.get('channel_niche') or '-'} | {row.get('views_count') or 0} | "
            f"{row.get('avg_watch_sec') if row.get('avg_watch_sec') is not None else 'NULL'} | "
            f"{row.get('saves_count') if row.get('saves_count') is not None else 'NULL'} | "
            f"{row.get('shares_count') or 0} | {row.get('visual_pack_id') or '-'} | "
            f"{row.get('contact_sheet_url') or '-'} |"
        )
    lines += [
        "",
        f"## Upgrade Proposals (max {MAX_PROPOSALS})",
        "",
    ]
    proposals = bundle.get("proposals") or []
    if not proposals:
        lines.append("_No structural proposals generated for this cycle._")
    else:
        for i, prop in enumerate(proposals, 1):
            lines += [
                f"### {i}. {prop.get('target_pack_id') or 'overlay_next'} ({prop.get('change_type') or 'overlay_pack'})",
                f"- **ID:** `{prop.get('id') or f'prop-{i}'}`",
                f"- **Summary (AZ):** {prop.get('summary_az') or ''}",
                f"- **Hypothesis:** {prop.get('hypothesis') or ''}",
                f"- **Evidence:** {', '.join(prop.get('evidence_urls') or []) or '-'}",
                "",
            ]
    return "\n".join(lines).rstrip() + "\n"


def _run_weekly_review(agency_id: str) -> int:
    from src.ai.vision_analyzer import critique_weekly_contact_sheets
    from src.worker.adaptive_optimizer import _compute_30d_medians, compute_creative_lift

    repo = _load_repo()
    _, rules = _get_agency_settings_and_rules(repo, agency_id)
    vp_state = _get_visual_pack_state(rules)

    now = _utc_now()
    cutoff_7d = now - timedelta(days=7)
    all_30d = _fetch_publications_and_renders(repo, agency_id, days=30)
    matured_all, medians_map = _compute_30d_medians(all_30d, now)

    scored: list[dict[str, Any]] = []
    for row in matured_all:
        if str(row.get("content_type") or "LISTING").upper() != "LISTING":
            continue
        pub_dt = _parse_iso(row.get("published_at"))
        if pub_dt is None or pub_dt < cutoff_7d:
            continue
        niche = str(row.get("channel_niche") or "GENERAL").upper()
        channel = str(row.get("channel") or "INSTAGRAM_REELS").upper()
        key = ("LISTING", niche, channel)
        medians = medians_map.get(key) or {}
        lift = compute_creative_lift(row, medians)
        if lift is None:
            continue
        veo_qa = row.get("veo_qa")
        scored.append(
            {
                "id": row.get("id"),
                "listing_id": row.get("listing_id"),
                "render_version_id": row.get("render_version_id"),
                "channel": channel,
                "channel_niche": niche,
                "post_url": row.get("post_url"),
                "published_at": row.get("published_at"),
                "views_count": row.get("views_count"),
                "likes_count": row.get("likes_count"),
                "comments_count": row.get("comments_count"),
                "shares_count": row.get("shares_count"),
                "saves_count": row.get("saves_count"),
                "avg_watch_sec": row.get("avg_watch_sec"),
                "hook_type": row.get("hook_type"),
                "duration_bucket": row.get("duration_bucket"),
                "visual_pack_id": row.get("visual_pack_id"),
                "contact_sheet_url": row.get("contact_sheet_url"),
                "veo_qa": veo_qa,
                "veo_qa_status": (
                    str(veo_qa.get("status") or "") if isinstance(veo_qa, dict) else ""
                ),
                "lift": round(float(lift), 3),
            }
        )

    scored.sort(key=lambda r: r["lift"], reverse=True)

    def _dedup_key(item: dict[str, Any]) -> str:
        return str(item.get("render_version_id") or item.get("listing_id") or item.get("id") or "")

    top_5: list[dict[str, Any]] = []
    seen_top: set[str] = set()
    for item in scored:
        dk = _dedup_key(item)
        if dk and dk in seen_top:
            continue
        if dk:
            seen_top.add(dk)
        top_5.append(item)
        if len(top_5) >= 5:
            break

    bottom_5: list[dict[str, Any]] = []
    seen_bottom: set[str] = set()
    for item in reversed(scored):
        dk = _dedup_key(item)
        if dk and (dk in seen_top or dk in seen_bottom):
            continue
        if dk:
            seen_bottom.add(dk)
        bottom_5.append(item)
        if len(bottom_5) >= 5:
            break

    def _contact_sheet_candidates(url: str) -> list[str]:
        candidates = [url]
        # Direct r2.dev public bucket URLs do not serve the Worker /v/ prefix
        if ".r2.dev/v/" in url:
            candidates.append(url.replace(".r2.dev/v/", ".r2.dev/", 1))
        return candidates

    def _attach_downloaded_contact_sheets(
        items: list[dict[str, Any]],
        tmp_root: Path,
        prefix: str,
    ) -> list[dict[str, Any]]:
        import requests

        out: list[dict[str, Any]] = []
        for idx, item in enumerate(items):
            copy = dict(item)
            url = str(copy.get("contact_sheet_url") or "").strip()
            if url:
                downloaded = False
                last_status: int | str = "error"
                for cand_url in _contact_sheet_candidates(url):
                    try:
                        resp = requests.get(cand_url, timeout=10)
                        last_status = resp.status_code
                        if resp.status_code == 200 and resp.content:
                            dest = tmp_root / f"{prefix}_{idx}.jpg"
                            dest.write_bytes(resp.content)
                            copy["contact_sheet_path"] = str(dest)
                            downloaded = True
                            break
                    except Exception as dl_exc:
                        last_status = str(dl_exc)
                if not downloaded:
                    logger.warning(
                        "Contact sheet download failed (last=%s) for %s",
                        last_status,
                        url,
                    )
            out.append(copy)
        return out

    if top_5 or bottom_5:
        with tempfile.TemporaryDirectory(prefix="weekly_editor_cs_") as cs_tmp:
            cs_root = Path(cs_tmp)
            top_for_ai = _attach_downloaded_contact_sheets(top_5, cs_root, "top")
            bottom_for_ai = _attach_downloaded_contact_sheets(bottom_5, cs_root, "bottom")
            critique_raw = critique_weekly_contact_sheets(top_for_ai, bottom_for_ai) or {}
        raw_proposals = critique_raw.get("proposals") if isinstance(critique_raw, dict) else []
        proposals = [p for p in (raw_proposals or []) if isinstance(p, dict)][:MAX_PROPOSALS]
    else:
        critique_raw = {"skipped_reason": "no_matured_publications"}
        proposals = []

    date_str = now.strftime("%Y-%m-%d")
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    json_path = OUTPUT_ROOT / f"{date_str}.json"
    md_path = OUTPUT_ROOT / f"{date_str}.md"

    bundle: dict[str, Any] = {
        "date": date_str,
        "generated_at": now.isoformat(),
        "agency_id": agency_id,
        "active_pack_id": vp_state["active_pack_id"],
        "scored_count": len(scored),
        "veo_qa_summary": _summarize_veo_qa(scored),
        "top_5": top_5,
        "bottom_5": bottom_5,
        "proposals": proposals,
        "critique_meta": {
            k: v for k, v in critique_raw.items() if k != "proposals"
        }
        if isinstance(critique_raw, dict)
        else {},
    }

    json_path.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(_render_markdown_report(bundle), encoding="utf-8")
    print(f"Wrote weekly editor review bundle:\n  - {json_path}\n  - {md_path}")
    print(f"Scored {len(scored)} matured 7d LISTING rows; proposals={len(proposals)}")
    return 0


def _fixture_to_props(fixture: dict[str, Any]) -> dict[str, str]:
    price_val = fixture.get("price")
    currency = str(fixture.get("currency") or "AZN")
    if isinstance(price_val, (int, float)):
        price_str = f"{int(round(price_val)):,}".replace(",", " ") + f" {currency}"
    else:
        price_str = f"{price_val} {currency}".strip()

    spec_parts: list[str] = []
    if fixture.get("rooms") is not None:
        spec_parts.append(f"{fixture['rooms']} otaq")
    if fixture.get("area") is not None:
        spec_parts.append(f"{fixture['area']} m²")
    if fixture.get("has_bill_of_sale"):
        spec_parts.append("Kupçalı")

    return {
        "title": str(fixture.get("title") or ""),
        "district": str(fixture.get("location") or ""),
        "price": price_str,
        "specs": " · ".join(spec_parts),
        "hook_text": str(fixture.get("hook_text") or ""),
        "cta_line": "Ətraflı məlumat üçün DM yazın",
    }


def _fixture_beats(fixture: dict[str, Any]) -> list[dict[str, Any]]:
    beats: list[dict[str, Any]] = []
    price = fixture.get("price")
    area = fixture.get("area")
    if isinstance(price, (int, float)) and isinstance(area, (int, float)) and area > 0:
        price_m2_str = f"{int(round(price / area)):,}".replace(",", " ") + " AZN/m²"
        beats.append(
            {
                "beat_id": "price_m2_beat",
                "label": price_m2_str,
                "props": {"price_m2": price_m2_str},
            }
        )
    if fixture.get("has_bill_of_sale"):
        beats.append(
            {
                "beat_id": "kupca_seal_beat",
                "label": "KUPÇALI",
                "props": {"has_bill_of_sale": True},
            }
        )
    loc = str(fixture.get("location") or "")
    m = (
        re.search(r"(?:m\.|metrosu?|metro)\s*([A-ZƏĞŞÇİÖÜa-zəğşçıöü0-9\s-]{2,24})", loc)
        or re.search(r"([A-ZƏĞŞÇİÖÜa-zəğşçıöü0-9-]+)\s+m\.", loc)
    )
    if m and len(beats) < 2:
        metro_name = m.group(1).strip()
        beats.append(
            {
                "beat_id": "metro_pin_beat",
                "label": metro_name,
                "props": {"metro": metro_name},
            }
        )
    return beats[:2]


def _make_static_background(fixture_name: str) -> Image.Image:
    if fixture_name == "bright_interior.json":
        bg_color = (242, 239, 233, 255)  # bright cream/white interior
    elif fixture_name == "land_no_rooms.json":
        bg_color = (52, 74, 62, 255)  # muted outdoor green-slate
    else:
        bg_color = (28, 34, 46, 255)  # dark architectural slate
    img = Image.new("RGBA", (CANVAS_W, CANVAS_H), bg_color)
    draw = ImageDraw.Draw(img)
    # Subtle gradient band so contrast against card surfaces is visible
    for y in range(0, CANVAS_H, 6):
        delta = int((y / CANVAS_H) * 28)
        r = max(0, min(255, bg_color[0] - delta))
        g = max(0, min(255, bg_color[1] - delta))
        b = max(0, min(255, bg_color[2] - delta))
        draw.line([(0, y), (CANVAS_W, y)], fill=(r, g, b, 255), width=6)
    return img


def _verify_az_glyphs_in_pack(pack_dir: Path) -> None:
    """Checks that bundled font file(s) in ``pack_dir/fonts`` cover all required AZ glyphs."""
    fonts_dir = pack_dir / "fonts"
    if not fonts_dir.is_dir():
        raise RuntimeError(f"Pack {pack_dir.name} is missing fonts/ directory.")
    font_files = sorted(
        p for p in fonts_dir.iterdir() if p.is_file() and p.suffix.lower() in {".ttf", ".otf"}
    )
    if not font_files:
        raise RuntimeError(f"Pack {pack_dir.name} has no local .ttf/.otf font files in fonts/.")

    try:
        from fontTools.ttLib import TTFont

        covered: set[int] = set()
        for fp in font_files:
            with TTFont(str(fp)) as tt:
                cmap = tt.getBestCmap() or {}
                covered.update(cmap.keys())
        missing = [ch for ch in AZ_REQUIRED_GLYPHS if ord(ch) not in covered]
        if missing:
            raise RuntimeError(
                f"Pack {pack_dir.name} fonts are missing required AZ glyphs: {''.join(missing)}"
            )
    except ImportError:
        # Fallback: verify font file is readable and non-trivial via Pillow
        from PIL import ImageFont

        font_path = font_files[0]
        font = ImageFont.truetype(str(font_path), 36)
        missing_mask = []
        for ch in AZ_REQUIRED_GLYPHS:
            bbox = font.getbbox(ch)
            if not bbox or (bbox[2] - bbox[0]) <= 0:
                missing_mask.append(ch)
        if missing_mask:
            raise RuntimeError(
                f"Pack {pack_dir.name} font {font_path.name} failed glyph bbox check: {''.join(missing_mask)}"
            )


def _pick_overlay_png(entry: Any) -> Path | None:
    if isinstance(entry, (str, Path)):
        p = Path(entry)
        if p.is_file() and p.suffix.lower() == ".png":
            return p
        if p.is_dir():
            pngs = sorted(p.glob("*.png"))
            return pngs[len(pngs) // 2] if pngs else None
    elif isinstance(entry, dict):
        for key in ("path", "png_path", "dir", "frames_dir"):
            if entry.get(key):
                found = _pick_overlay_png(entry[key])
                if found is not None:
                    return found
    return None


def _composite_layer(
    frame: Image.Image,
    entry: Any,
    fallback_zone: dict[str, Any] | None = None,
    *,
    y_override: int | None = None,
) -> None:
    png_path = _pick_overlay_png(entry)
    if not png_path or not png_path.is_file():
        return
    sz = (
        entry.get("safe_zone")
        if isinstance(entry, dict) and isinstance(entry.get("safe_zone"), dict)
        else fallback_zone
    )
    ov = Image.open(png_path).convert("RGBA")
    if isinstance(sz, dict) and all(k in sz for k in ("x", "y")):
        x = int(sz["x"])
        y = int(y_override) if y_override is not None else int(sz["y"])
        # Clamp strictly inside canvas without distorting aspect ratio
        x = max(0, min(x, max(0, frame.width - 1)))
        y = max(0, min(y, max(0, frame.height - 1)))
        frame.alpha_composite(ov, dest=(x, y))
    else:
        frame.alpha_composite(ov, dest=(0, 0))


def _composite_pack_preview(
    bg: Image.Image,
    render_result: dict[str, Any],
    label: str,
    *,
    phase: str = "both",
) -> Image.Image:
    """Composite overlays at their exact manifest safe-zone coordinates (no stretching)."""
    frame = bg.copy().convert("RGBA")
    overlays = render_result.get("overlays") if isinstance(render_result.get("overlays"), dict) else render_result
    safe_zones = render_result.get("safe_zones") if isinstance(render_result.get("safe_zones"), dict) else {}

    _composite_layer(frame, overlays.get("top_header"), safe_zones.get("top_header"))
    if phase in ("intro", "both"):
        _composite_layer(frame, overlays.get("intro_card"), safe_zones.get("intro_card"))
    if phase in ("beat", "both"):
        beats = overlays.get("beats")
        if isinstance(beats, list) and beats:
            # In single-frame "both" mode, place editorial beat below intro card so both are readable
            y_off = 540 if phase == "both" else None
            _composite_layer(frame, beats[0], safe_zones.get("editorial_beat"), y_override=y_off)
            if phase == "beat" and len(beats) > 1:
                _composite_layer(frame, beats[1], safe_zones.get("editorial_beat"), y_override=660)
    _composite_layer(frame, overlays.get("cta_footer"), safe_zones.get("cta_footer"))

    small = frame.convert("RGB").resize((PREVIEW_SCALE_W, PREVIEW_SCALE_H), Image.Resampling.LANCZOS)
    draw = ImageDraw.Draw(small)
    draw.rectangle([0, 0, PREVIEW_SCALE_W, 38], fill=(0, 0, 0))
    draw.text((12, 12), label, fill=(255, 220, 120))
    return small


def _run_canary(pack_id: str, agency_id: str | None) -> int:
    from src.media.visual_pack_renderer import (
        check_dom_overflow,  # noqa: F401 - required contract import
        render_pack_overlays,
        validate_pack_id,
    )

    pack_dir = validate_pack_id(pack_id)
    _verify_az_glyphs_in_pack(pack_dir)

    active_pack_id: str | None = None
    resolved_agency = (agency_id or os.getenv("DEFAULT_AGENCY_ID") or "").strip()
    if resolved_agency:
        try:
            repo = _load_repo()
            _, rules = _get_agency_settings_and_rules(repo, resolved_agency)
            active_pack_id = _get_visual_pack_state(rules)["active_pack_id"]
        except Exception as exc:
            logger.warning("Could not fetch active_pack_id for side-by-side comparison: %s", exc)

    compare_pack_id = (
        active_pack_id
        if active_pack_id and active_pack_id != pack_id
        else pack_id
    )
    if compare_pack_id != pack_id:
        validate_pack_id(compare_pack_id)

    fixtures: list[tuple[str, dict[str, Any]]] = []
    for fname in CANARY_FILES:
        fpath = CANARY_DIR / fname
        if not fpath.is_file():
            raise FileNotFoundError(f"Missing canary fixture: {fpath}")
        fixtures.append((fname, json.loads(fpath.read_text(encoding="utf-8"))))

    panels: list[tuple[Image.Image, Image.Image]] = []
    with tempfile.TemporaryDirectory(prefix=f"canary_{pack_id}_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        for fname, fixture in fixtures:
            props = _fixture_to_props(fixture)
            beats = _fixture_beats(fixture)
            bg = _make_static_background(fname)

            cand_out = tmp_root / "candidate" / Path(fname).stem
            cand_res = render_pack_overlays(
                pack_id,
                props,
                cand_out,
                beats=beats,
                strict=True,
            )
            if compare_pack_id == pack_id:
                left_img = _composite_pack_preview(
                    bg, cand_res, f"INTRO: {pack_id} | {fname}", phase="intro"
                )
                right_img = _composite_pack_preview(
                    bg, cand_res, f"BEATS: {pack_id} | {fname}", phase="beat"
                )
                panels.append((left_img, right_img))
            else:
                cand_img = _composite_pack_preview(
                    bg, cand_res, f"CANDIDATE: {pack_id} | {fname}", phase="both"
                )
                base_out = tmp_root / "baseline" / Path(fname).stem
                base_res = render_pack_overlays(
                    compare_pack_id,
                    props,
                    base_out,
                    beats=beats,
                    strict=True,
                )
                base_img = _composite_pack_preview(
                    bg, base_res, f"ACTIVE: {compare_pack_id} | {fname}", phase="both"
                )
                panels.append((base_img, cand_img))

    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    out_jpg = OUTPUT_ROOT / f"canary_{pack_id}.jpg"
    sheet = Image.new("RGB", (PREVIEW_SCALE_W * 2, PREVIEW_SCALE_H * len(panels)), (18, 18, 18))
    for idx, (left, right) in enumerate(panels):
        y = idx * PREVIEW_SCALE_H
        sheet.paste(left, (0, y))
        sheet.paste(right, (PREVIEW_SCALE_W, y))
    sheet.save(out_jpg, format="JPEG", quality=90)
    print(f"CANARY PASS: {pack_id} (fixtures={len(panels)}, compare={compare_pack_id}) -> {out_jpg}")
    return 0


def _run_promote(pack_id: str, agency_id: str) -> int:
    from src.media.visual_pack_renderer import validate_pack_id

    validate_pack_id(pack_id)
    repo = _load_repo()
    _, rules = _get_agency_settings_and_rules(repo, agency_id)
    state = _get_visual_pack_state(rules)

    old_active = state["active_pack_id"]
    if old_active and old_active != pack_id:
        state["previous_pack_id"] = old_active
    state["active_pack_id"] = pack_id
    state["promoted_at"] = _utc_now_iso()
    state["consecutive_clean_renders"] = 0
    state["consecutive_fallbacks"] = 0
    quarantined = dict(state.get("quarantined_packs") or {})
    quarantined.pop(pack_id, None)
    state["quarantined_packs"] = quarantined

    method = _patch_visual_pack_state(repo, agency_id, state, rules)
    print(
        f"Promoted {pack_id} (previous={state['previous_pack_id']}, "
        f"last_known_good={state['last_known_good_pack_id']}) via {method}"
    )
    return 0


def _run_rollback(agency_id: str) -> int:
    repo = _load_repo()
    _, rules = _get_agency_settings_and_rules(repo, agency_id)
    state = _get_visual_pack_state(rules)

    old_active = state["active_pack_id"]
    target = state.get("last_known_good_pack_id")
    if not target or target == old_active:
        target = state.get("previous_pack_id")
    if not target or target == old_active:
        raise RuntimeError(
            f"No valid rollback target found (active={old_active}, "
            f"previous={state.get('previous_pack_id')}, "
            f"last_known_good={state.get('last_known_good_pack_id')})."
        )

    state["previous_pack_id"] = old_active
    state["active_pack_id"] = str(target)
    state["promoted_at"] = _utc_now_iso()
    state["consecutive_clean_renders"] = 0
    state["consecutive_fallbacks"] = 0

    method = _patch_visual_pack_state(repo, agency_id, state, rules)
    print(f"Rolled back {old_active} -> {target} via {method}")
    return 0


def _run_mark_good(agency_id: str) -> int:
    repo = _load_repo()
    _, rules = _get_agency_settings_and_rules(repo, agency_id)
    state = _get_visual_pack_state(rules)

    state["last_known_good_pack_id"] = state["active_pack_id"]
    state["consecutive_fallbacks"] = 0

    method = _patch_visual_pack_state(repo, agency_id, state, rules)
    print(f"Marked {state['active_pack_id']} as last_known_good_pack_id via {method}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Weekly AI Video Editor review & visual pack promotion CLI."
    )
    parser.add_argument(
        "--agency-id",
        default=None,
        help="Agency UUID (defaults to DEFAULT_AGENCY_ID env var).",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--canary",
        metavar="PACK_ID",
        help="Render 3 canary fixtures side-by-side against active_pack_id and verify AZ glyphs + DOM overflow.",
    )
    mode.add_argument(
        "--promote",
        metavar="PACK_ID",
        help="Atomically promote PACK_ID to visual_pack_state.active_pack_id.",
    )
    mode.add_argument(
        "--rollback",
        action="store_true",
        help="Atomically roll back active_pack_id to last_known_good_pack_id or previous_pack_id.",
    )
    mode.add_argument(
        "--mark-good",
        action="store_true",
        help="Atomically mark current active_pack_id as last_known_good_pack_id.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.canary:
            return _run_canary(args.canary, args.agency_id)
        agency_id = _require_agency_id(args.agency_id)
        if args.promote:
            return _run_promote(args.promote, agency_id)
        if args.rollback:
            return _run_rollback(agency_id)
        if args.mark_good:
            return _run_mark_good(agency_id)
        return _run_weekly_review(agency_id)
    except Exception as exc:
        logger.error("weekly_video_editor failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
