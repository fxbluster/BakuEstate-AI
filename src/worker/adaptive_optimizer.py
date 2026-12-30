"""
Sample-Gated Champion vs. Challenger Video & Script Evolution Engine for BakuEstate-AI.

Design principles (validated by 4x Goldfish audits):
1. No wall-clock 1-day/3-day timers: decisions are gated by real matured video counts.
2. 48-hour maturation gate: videos younger than 48h after `published_at` are never scored.
3. One-Factor-At-A-Time (OFAT): only 2 high-leverage levers (`hook_type`, `duration_bucket`)
   are tested, 1 dimension at a time; `info_focus`, `narrative_format`, and `micro_style`
   are derived deterministically from niche/listing context so they never pollute attribution.
4. Interleaved 70/30 Champion vs. Challenger split (`render_count % 3 == 0` -> Challenger)
   within the same time window, scored via median to resist viral-listing outliers.
5. Cooldown (14-21 days) instead of permanent blacklisting.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
import statistics
from typing import Any, Dict, List, Optional

logger = logging.getLogger("baku_estate.adaptive_optimizer")

OUTREACH_PRIORITY = {
    "COMMISSION_AGREED": 0,
    "AVAILABILITY_CONFIRMED": 1,
    "CONTACTED": 2,
    "NOT_CONTACTED": 3,
    "UNRESPONSIVE": 4,
    "REFUSED_AGENT": 9,
    "OWNER_SOLD": 10,
}

HOOK_TYPES = [
    "PRICE_FIRST",
    "LOCATION_FIRST",
    "STORY_HOOK",
    "LUXURY_LIFESTYLE",
]

DURATION_BUCKETS = [
    "SHORT_25_30",
    "LONG_40_50",
]

MATURATION_HOURS = 48
INFO_MATURATION_HOURS = 48
MIN_CHAMPION_SAMPLES = 5
MIN_CHALLENGER_SAMPLES = 3
PROMOTE_LIFT_PCT = 15.0
REJECT_DROP_PCT = -10.0
COOLDOWN_REJECT_DAYS = 21
COOLDOWN_NEUTRAL_DAYS = 14
QUARANTINE_TTL_DAYS = 14
MIN_VIEWS_FOR_RATE = 50
LIFT_FLOOR = 0.2
LIFT_CAP = 3.0
MAX_PLAYBOOK_VERSIONS = 20
FIXED_V8_BASELINE = "FIXED_V8_BASELINE"
ALL_NICHES = ("AFFORDABLE", "GENERAL", "LUXURY")

INFO_FORMAT_BLUEPRINTS = (
    "myth_bust",
    "price_breakdown",
    "mistake_list",
    "comparison",
    "story_case",
)
INFO_HOOK_ARCHETYPES = (
    "WARNING_LOSS",
    "NUMBER_SHOCK",
    "QUESTION_SPLIT",
    "MYTH_FLIP",
)
INFO_PACING_BUCKETS = (
    "FAST_18_25",
    "STANDARD_26_34",
    "DEEP_35_45",
)
INFO_CTA_STYLES = (
    "SAVE_SEND",
    "COMMENT_CHOICE",
    "CHECKLIST_DM",
    "SOFT_DISPATCH",
)
INFO_ACTIVE_AXES = ("hook_archetype", "pacing_bucket")


def sort_candidates_commission_first(
    candidates: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Prioritizes COMMISSION_AGREED > AVAILABILITY_CONFIRMED > NOT_CONTACTED within each niche."""
    return sorted(
        candidates,
        key=lambda row: OUTREACH_PRIORITY.get(
            str((row or {}).get("owner_outreach_status") or "NOT_CONTACTED").upper(),
            5,
        ),
    )


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        return float(val) if val is not None else default
    except (TypeError, ValueError):
        return default


def _parse_iso(val: Any) -> Optional[datetime]:
    if not val or not isinstance(val, str):
        return None
    try:
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def _resolve_content_type(row: Dict[str, Any]) -> str:
    """Returns canonical content_type ('INFO' | 'LISTING') for a publication row."""
    explicit = str(row.get("content_type") or "").strip().upper()
    if explicit in ("INFO", "LISTING"):
        return explicit
    if row.get("is_info_video") is True:
        return "INFO"
    rv = row.get("render_versions") if isinstance(row.get("render_versions"), dict) else {}
    ab = rv.get("ab_metadata") if isinstance(rv.get("ab_metadata"), dict) else {}
    if ab.get("is_info_video") is True:
        return "INFO"
    if rv.get("genome_id") or isinstance(rv.get("video_genomes"), dict):
        return "INFO"
    return "LISTING"


def _row_score(row: Dict[str, Any]) -> float:
    """
    Computes engagement score from real fields populated by TikTok/IG syncs.
    Missing/NULL optional metrics (saves_count, avg_watch_sec, reach_count)
    are dropped cleanly from numerator and re-normalized by active weight so
    TikTok Display API v2 rows are never zero-penalized.
    """
    if row.get("ner_score") is not None:
        return _safe_float(row.get("ner_score"))

    weighted_sum = (
        _safe_float(row.get("views_count")) * 0.05
        + _safe_float(row.get("likes_count")) * 1.5
        + _safe_float(row.get("comments_count")) * 2.5
        + _safe_float(row.get("shares_count")) * 3.0
    )
    base_weight = 0.05 + 1.5 + 2.5 + 3.0
    active_weight = base_weight
    full_weight = base_weight + 3.0 + 2.0

    if row.get("saves_count") is not None:
        weighted_sum += _safe_float(row.get("saves_count")) * 3.0
        active_weight += 3.0
    if row.get("avg_watch_sec") is not None:
        weighted_sum += _safe_float(row.get("avg_watch_sec")) * 2.0
        active_weight += 2.0
    if row.get("reach_count") is not None:
        weighted_sum += _safe_float(row.get("reach_count")) * 0.02
        active_weight += 0.02
        full_weight += 0.02

    if active_weight <= 0:
        return 0.0
    if active_weight < full_weight:
        weighted_sum *= full_weight / active_weight
    return round(weighted_sum, 4)


def _channel_normalized_median(rows: List[Dict[str, Any]], channel_medians: Dict[str, float]) -> float:
    """Normalizes each row against its channel's 30d median (if >=3 rows) and takes median."""
    if not rows:
        return 0.0
    vals: List[float] = []
    for r in rows:
        raw = _row_score(r)
        ch = str(r.get("channel") or "").upper()
        ch_med = channel_medians.get(ch)
        if ch_med and ch_med > 0:
            vals.append((raw / ch_med) * 100.0)
        else:
            vals.append(raw)
    return float(statistics.median(vals))


def _derive_deterministic_context(
    *,
    niche: str,
    hook_type: str,
) -> Dict[str, str]:
    """Derives info_focus, narrative_format, and micro_style deterministically without bandit noise."""
    if hook_type == "LOCATION_FIRST":
        info_focus = "DISTRICT_METRO"
    elif hook_type == "LUXURY_LIFESTYLE" or niche == "LUXURY":
        info_focus = "LAYOUT_RENOVATION"
    else:
        info_focus = "PRICE_MORTGAGE"

    if niche == "AFFORDABLE":
        narrative_format = "PROBLEM_SOLUTION"
    else:
        narrative_format = "DIRECT_TOUR"

    micro_style = "TRUST_KUPCA_FIRST" if niche != "LUXURY" else "WHATSAPP_DIRECT_CTA"
    return {
        "info_focus": info_focus,
        "narrative_format": narrative_format,
        "micro_style": micro_style,
    }


def _pick_next_challenger(
    *,
    champion: Dict[str, str],
    last_dimension: Optional[str],
    cooldowns: Dict[str, str],
    utc_now: datetime,
) -> Dict[str, str]:
    """Picks 1 challenger dimension + value, alternating hook_type and duration_bucket."""
    preferred_order = (
        ["duration_bucket", "hook_type"]
        if last_dimension == "hook_type"
        else ["hook_type", "duration_bucket"]
    )

    for dim in preferred_order:
        pool = HOOK_TYPES if dim == "hook_type" else DURATION_BUCKETS
        cur_val = champion[dim]
        start_idx = (pool.index(cur_val) + 1) % len(pool) if cur_val in pool else 0
        ordered = pool[start_idx:] + pool[:start_idx]
        for cand in ordered:
            if cand == cur_val:
                continue
            cd_key = f"{dim}:{cand}"
            cd_until = _parse_iso(cooldowns.get(cd_key))
            if cd_until is not None and cd_until > utc_now:
                continue
            return {"dimension": dim, "challenger_value": cand}

    # If everything is on cooldown, test the alternate duration_bucket or next hook_type
    fallback_dim = preferred_order[0]
    pool = HOOK_TYPES if fallback_dim == "hook_type" else DURATION_BUCKETS
    cur_val = champion[fallback_dim]
    next_val = next((c for c in pool if c != cur_val), cur_val)
    return {"dimension": fallback_dim, "challenger_value": next_val}


def compute_creative_lift(
    row: Dict[str, Any],
    medians: Dict[str, float],
) -> Optional[float]:
    """
    Computes normalized Creative Lift for a single publication row against
    its (content_type, niche, channel) 30-day medians.
    - Excludes rate ratios when views_count < MIN_VIEWS_FOR_RATE (50).
    - Omits missing/NULL optional fields (saves_count, avg_watch_sec, reach_count)
      so TikTok Display API v2 rows are never penalized as zero.
    - Omits any ratio whose denominator median <= 0 (never divides by 0 or pads 1.0).
    - Winsorizes lift to [0.2, 3.0] for rate-eligible rows (upper cap 3.0 always).
    """
    views = _safe_float(row.get("views_count"))
    ratios: List[float] = []

    views_med = _safe_float(medians.get("views_count"))
    if views_med > 0:
        ratios.append(views / views_med)

    if row.get("reach_count") is not None:
        reach_med = _safe_float(medians.get("reach_count"))
        if reach_med > 0:
            ratios.append(_safe_float(row.get("reach_count")) / reach_med)

    if views >= MIN_VIEWS_FOR_RATE:
        shares = _safe_float(row.get("shares_count"))
        shares_per_1k = (shares * 1000.0) / views
        shares_med = _safe_float(medians.get("shares_per_1k"))
        if shares_med > 0:
            ratios.append(shares_per_1k / shares_med)

        comments = _safe_float(row.get("comments_count"))
        comments_per_1k = (comments * 1000.0) / views
        comments_med = _safe_float(medians.get("comments_per_1k"))
        if comments_med > 0:
            ratios.append(comments_per_1k / comments_med)

        if row.get("saves_count") is not None:
            saves = _safe_float(row.get("saves_count"))
            saves_per_1k = (saves * 1000.0) / views
            saves_med = _safe_float(medians.get("saves_per_1k"))
            if saves_med > 0:
                ratios.append(saves_per_1k / saves_med)

        if row.get("avg_watch_sec") is not None:
            watch_med = _safe_float(medians.get("avg_watch_sec"))
            if watch_med > 0:
                ratios.append(_safe_float(row.get("avg_watch_sec")) / watch_med)

    if not ratios:
        return None
    raw_lift = float(statistics.median(ratios))
    if views >= MIN_VIEWS_FOR_RATE:
        clamped = max(LIFT_FLOOR, min(LIFT_CAP, raw_lift))
    else:
        clamped = min(LIFT_CAP, raw_lift)
    return round(clamped, 3)


def _compute_30d_medians(
    publications: List[Dict[str, Any]],
    utc_now: datetime,
) -> tuple[List[Dict[str, Any]], Dict[tuple[str, str, str], Dict[str, float]]]:
    """Collects >=48h matured PUBLISHED rows and computes 30d medians per (content_type, niche, channel)."""
    cutoff_30d = utc_now - timedelta(days=30)
    matured_all: List[Dict[str, Any]] = []
    buckets: Dict[tuple[str, str, str], List[Dict[str, Any]]] = {}

    for p in (publications or []):
        if str(p.get("status") or "").upper() != "PUBLISHED":
            continue
        content_type = _resolve_content_type(p)
        maturation_hours = INFO_MATURATION_HOURS if content_type == "INFO" else MATURATION_HOURS
        maturation_cutoff = utc_now - timedelta(hours=maturation_hours)
        pub_dt = _parse_iso(p.get("published_at"))
        if pub_dt is None or pub_dt > maturation_cutoff:
            continue
        matured_all.append(p)
        if pub_dt >= cutoff_30d:
            niche = str(p.get("channel_niche") or "GENERAL").upper()
            ch = str(p.get("channel") or "TIKTOK").upper()
            buckets.setdefault((content_type, niche, ch), []).append(p)

    medians_map: Dict[tuple[str, str, str], Dict[str, float]] = {}
    for key, rows in buckets.items():
        if len(rows) < 2:
            continue
        v_list = [_safe_float(r.get("views_count")) for r in rows]
        reach_list = [_safe_float(r.get("reach_count")) for r in rows if r.get("reach_count") is not None]
        rate_rows = [r for r in rows if _safe_float(r.get("views_count")) >= MIN_VIEWS_FOR_RATE]
        s_list = [(_safe_float(r.get("shares_count")) * 1000.0) / _safe_float(r.get("views_count")) for r in rate_rows]
        c_list = [(_safe_float(r.get("comments_count")) * 1000.0) / _safe_float(r.get("views_count")) for r in rate_rows]
        sv_list = [
            (_safe_float(r.get("saves_count")) * 1000.0) / _safe_float(r.get("views_count"))
            for r in rate_rows
            if r.get("saves_count") is not None
        ]
        watch_list = [
            _safe_float(r.get("avg_watch_sec"))
            for r in rate_rows
            if r.get("avg_watch_sec") is not None
        ]
        medians_map[key] = {
            "views_count": float(statistics.median(v_list)) if v_list else 0.0,
            "reach_count": float(statistics.median(reach_list)) if reach_list else 0.0,
            "shares_per_1k": float(statistics.median(s_list)) if s_list else 0.0,
            "comments_per_1k": float(statistics.median(c_list)) if c_list else 0.0,
            "saves_per_1k": float(statistics.median(sv_list)) if sv_list else 0.0,
            "avg_watch_sec": float(statistics.median(watch_list)) if watch_list else 0.0,
        }
    return matured_all, medians_map


def is_quarantined(
    quarantine: Optional[Dict[str, Any]],
    kind: str,
    key: str,
    now: Optional[datetime] = None,
) -> bool:
    """Returns True if the given mutation_op or reference sha256 is under active 14-day quarantine."""
    if not isinstance(quarantine, dict):
        return False
    utc_now = now or datetime.now(timezone.utc)
    bucket_key = "mutation_ops" if kind == "mutation_op" else "references"
    bucket = quarantine.get(bucket_key)
    if not isinstance(bucket, dict):
        return False
    entry = bucket.get(key)
    if not isinstance(entry, dict):
        return False
    until_dt = _parse_iso(entry.get("quarantined_until"))
    return until_dt is not None and until_dt > utc_now


def update_info_quarantine(
    recent_renders: List[Dict[str, Any]],
    *,
    prev_quarantine: Optional[Dict[str, Any]] = None,
    fail_rate_threshold: float = 0.30,
    window: int = 10,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Updates info_quarantine with a 14-day TTL for any mutation_op or reference_sha256
    whose QA fail rate exceeds 30% in its last 10 renders.
    """
    utc_now = now or datetime.now(timezone.utc)
    prev = prev_quarantine if isinstance(prev_quarantine, dict) else {}
    mutation_ops: Dict[str, Dict[str, Any]] = {}
    references: Dict[str, Dict[str, Any]] = {}

    for k, v in (prev.get("mutation_ops") or {}).items():
        if isinstance(v, dict) and (_parse_iso(v.get("quarantined_until")) or utc_now) > utc_now:
            mutation_ops[str(k)] = dict(v)
    for k, v in (prev.get("references") or {}).items():
        if isinstance(v, dict) and (_parse_iso(v.get("quarantined_until")) or utc_now) > utc_now:
            references[str(k)] = dict(v)

    by_op: Dict[str, List[bool]] = {}
    by_ref: Dict[str, List[bool]] = {}
    for rv in recent_renders or []:
        if not isinstance(rv, dict):
            continue
        is_fail = str(rv.get("qa_status") or "").upper() in ("FAIL", "FALLBACK")
        ab = rv.get("ab_metadata") if isinstance(rv.get("ab_metadata"), dict) else {}
        op = str(rv.get("mutation_op") or ab.get("mutation_op") or "").strip()
        if op:
            by_op.setdefault(op, []).append(is_fail)
        refs = rv.get("reference_ids") or ab.get("reference_ids") or []
        if isinstance(refs, list):
            for ref in refs:
                sha = str(ref.get("sha256") if isinstance(ref, dict) else ref).strip()
                if sha:
                    by_ref.setdefault(sha, []).append(is_fail)

    until_iso = (utc_now + timedelta(days=QUARANTINE_TTL_DAYS)).isoformat()
    for op, results in by_op.items():
        tail = results[-window:]
        if not tail:
            continue
        rate = sum(1 for x in tail if x) / len(tail)
        if rate > fail_rate_threshold:
            mutation_ops[op] = {
                "reason": f"qa_fail_rate_{round(rate * 100)}pct",
                "fail_rate": round(rate, 3),
                "quarantined_until": until_iso,
            }

    for sha, results in by_ref.items():
        tail = results[-window:]
        if not tail:
            continue
        rate = sum(1 for x in tail if x) / len(tail)
        if rate > fail_rate_threshold:
            references[sha] = {
                "reason": f"qa_fail_rate_{round(rate * 100)}pct",
                "fail_rate": round(rate, 3),
                "quarantined_until": until_iso,
            }

    return {"mutation_ops": mutation_ops, "references": references}


def select_info_mutation_candidate(
    *,
    champion: Dict[str, str],
    cooldowns: Optional[Dict[str, str]] = None,
    info_quarantine: Optional[Dict[str, Any]] = None,
    last_dimension: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Selects the next single-variable INFO macro-gene challenger within the
    cold-start active pool (max 2 axes: hook_archetype, pacing_bucket).
    - Skips any candidate in info_quarantine (14-day TTL).
    - Skips any candidate currently on cooldown.
    - Returns COOLDOWN_EXHAUSTED fallback to FIXED_V8_BASELINE when all candidates
      are on cooldown or quarantined.
    """
    utc_now = now or datetime.now(timezone.utc)
    cd_map = cooldowns or {}
    preferred_order = (
        ["pacing_bucket", "hook_archetype"]
        if last_dimension == "hook_archetype"
        else ["hook_archetype", "pacing_bucket"]
    )
    pools = {
        "hook_archetype": INFO_HOOK_ARCHETYPES,
        "pacing_bucket": INFO_PACING_BUCKETS,
    }

    for dim in preferred_order:
        pool = pools[dim]
        cur_val = str(champion.get(dim) or pool[0])
        start_idx = (pool.index(cur_val) + 1) % len(pool) if cur_val in pool else 0
        ordered = pool[start_idx:] + pool[:start_idx]
        for cand in ordered:
            if cand == cur_val:
                continue
            op_key = f"{dim}:{cand}"
            if is_quarantined(info_quarantine, "mutation_op", op_key, utc_now):
                continue
            cd_until = _parse_iso(cd_map.get(op_key))
            if cd_until is not None and cd_until > utc_now:
                continue
            return {
                "status": "SELECTED",
                "error_code": None,
                "dimension": dim,
                "challenger_value": cand,
                "mutation_op": op_key,
                "fallback": None,
            }

    return {
        "status": "COOLDOWN_EXHAUSTED",
        "error_code": "COOLDOWN_EXHAUSTED",
        "dimension": None,
        "challenger_value": None,
        "mutation_op": None,
        "fallback": FIXED_V8_BASELINE,
    }


def update_info_playbook_versions(
    prev_versions: Optional[List[Dict[str, Any]]] = None,
    *,
    new_playbook: Dict[str, Any],
    source: str = "AUTO_OPTIMIZER",
    platform_overrides: Optional[Dict[str, Any]] = None,
    note: str = "",
    version_id: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Appends a versioned CreativePlaybook snapshot to creative_playbook_versions,
    capping history at the last 20 entries, and mirrors the active version into
    creative_playbook for backward compatibility.
    """
    utc_now = now or datetime.now(timezone.utc)
    versions: List[Dict[str, Any]] = [
        dict(v) for v in (prev_versions or []) if isinstance(v, dict)
    ]
    vid = version_id or f"pb_{utc_now.strftime('%Y%m%d%H%M%S')}_{len(versions) + 1}"
    rules_copy = dict(new_playbook or {})
    entry = {
        "version_id": vid,
        "created_at": utc_now.isoformat(),
        "source": str(source or "AUTO_OPTIMIZER"),
        "rules": rules_copy,
        "platform_overrides": dict(platform_overrides or {}),
        "note": str(note or ""),
    }
    versions.append(entry)
    versions = versions[-MAX_PLAYBOOK_VERSIONS:]
    active = versions[-1]
    mirrored = dict(active["rules"])
    mirrored["active_version_id"] = active["version_id"]
    return {
        "creative_playbook_versions": versions,
        "active_version_id": active["version_id"],
        "creative_playbook": mirrored,
    }


def update_creative_playbook(
    publications: List[Dict[str, Any]],
    *,
    prev_playbook: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Updates cross-account CreativePlaybook:
    1. Expires stale PENDING/IN_PROGRESS replication_queue tasks past expires_at.
    2. Computes per-channel Creative Lift on >= 48h matured publications.
    3. Enqueues 72h ReplicationTasks for the other 2 niches when EXPLORE lift >= 1.5x.
    4. Refreshes proven_rules (max 8) & anti_patterns (max 5) every >= 15 matured videos.
    """
    utc_now = now or datetime.now(timezone.utc)
    pb = dict(prev_playbook or {})
    version = int(pb.get("version") or 1)
    matured_at_refresh = int(pb.get("matured_videos_at_refresh") or 0)
    proven_rules = [dict(r) for r in (pb.get("proven_rules") or []) if isinstance(r, dict)]
    anti_patterns = [dict(r) for r in (pb.get("anti_patterns") or []) if isinstance(r, dict)]
    rep_queue = [dict(t) for t in (pb.get("replication_queue") or []) if isinstance(t, dict)]
    replicated_ids = [str(x) for x in (pb.get("replicated_source_ids") or []) if x]

    # 1. Expire stale PENDING or IN_PROGRESS replication tasks past expires_at
    for task in rep_queue:
        if task.get("status") in ("PENDING", "IN_PROGRESS"):
            exp_dt = _parse_iso(task.get("expires_at"))
            if exp_dt is not None and exp_dt <= utc_now:
                task["status"] = "EXPIRED"

    # 2. Collect matured publications & compute 30d medians per (niche, channel)
    matured_all, medians_map = _compute_30d_medians(publications, utc_now)

    # 3. Score each matured publication & detect EXPLORE winners >= 1.5x grouped by opener_type
    scored_rows: List[Dict[str, Any]] = []
    explore_by_opener: Dict[str, Dict[str, Any]] = {}

    for p in matured_all:
        ctype = _resolve_content_type(p)
        niche = str(p.get("channel_niche") or "GENERAL").upper()
        ch = str(p.get("channel") or "TIKTOK").upper()
        meds = medians_map.get((ctype, niche, ch))
        if not meds:
            continue
        lift = compute_creative_lift(p, meds)
        if lift is None:
            continue
        rv = p.get("render_versions") if isinstance(p.get("render_versions"), dict) else {}
        ab = rv.get("ab_metadata") if isinstance(rv.get("ab_metadata"), dict) else {}
        mode = str(ab.get("explore_mode") or "EXPLOIT").upper()
        tags = ab.get("creative_tags") if isinstance(ab.get("creative_tags"), dict) else {}
        rv_id = str(p.get("render_version_id") or "")
        opener_type = str(tags.get("opener_type") or "").strip()

        scored_rows.append({"row": p, "niche": niche, "lift": lift, "mode": mode, "tags": tags, "rv_id": rv_id})
        if mode == "EXPLORE" and lift >= 1.5 and rv_id and opener_type:
            grp = explore_by_opener.setdefault(
                opener_type,
                {"rv_ids": set(), "max_lift": lift, "best_rv_id": rv_id, "best_niche": niche, "best_tags": tags},
            )
            grp["rv_ids"].add(rv_id)
            if lift > grp["max_lift"]:
                grp["max_lift"] = lift
                grp["best_rv_id"] = rv_id
                grp["best_niche"] = niche
                grp["best_tags"] = tags

    # Enqueue cross-account ReplicationTasks only for EXPLORE openers with >= 2 confirming renders
    for opener_type, info in explore_by_opener.items():
        dedup_key = f"opener:{opener_type}"
        if len(info["rv_ids"]) < 2 or dedup_key in replicated_ids:
            continue
        src_niche = info["best_niche"]
        best_rv_id = info["best_rv_id"]
        best_tags = info["best_tags"]
        for tgt in ALL_NICHES:
            if tgt == src_niche:
                continue
            pending_for_tgt = [
                t
                for t in rep_queue
                if t.get("target_niche") == tgt
                and t.get("status") in ("PENDING", "IN_PROGRESS")
            ]
            if len(pending_for_tgt) >= 3:
                continue
            rep_queue.append(
                {
                    "id": f"rep_{best_rv_id[:8]}_{tgt.lower()}",
                    "source_render_id": best_rv_id,
                    "source_niche": src_niche,
                    "target_niche": tgt,
                    "status": "PENDING",
                    "blueprint_tags": best_tags,
                    "blueprint_spec_summary": {
                        "opener_type": opener_type,
                        "pacing_profile": best_tags.get("pacing_profile"),
                        "concept_summary_az": best_tags.get("concept_summary_az"),
                        "source_lift": info["max_lift"],
                        "confirming_renders": len(info["rv_ids"]),
                    },
                    "created_at": utc_now.isoformat(),
                    "expires_at": (utc_now + timedelta(days=14)).isoformat(),
                }
            )
        replicated_ids.append(dedup_key)

    replicated_ids = replicated_ids[-50:]
    rep_queue = rep_queue[-30:]

    # 4. Playbook refresh every >= 15 matured videos (strict n >= 5 & >= 2 niches median floor)
    if len(scored_rows) >= 15 and (len(scored_rows) - matured_at_refresh >= 15 or matured_at_refresh == 0):
        by_opener: Dict[str, Dict[str, Any]] = {}
        for item in scored_rows:
            opener = str(item["tags"].get("opener_type") or "").strip()
            if not opener:
                continue
            ent = by_opener.setdefault(
                opener,
                {
                    "lifts": [],
                    "niches": set(),
                    "pacing": item["tags"].get("pacing_profile") or "balanced",
                    "summary": item["tags"].get("concept_summary_az") or opener,
                },
            )
            ent["lifts"].append(item["lift"])
            ent["niches"].add(item["niche"])

        new_proven: List[Dict[str, Any]] = []
        new_anti: List[Dict[str, Any]] = []
        for opener, ent in by_opener.items():
            if len(ent["lifts"]) < 5 or len(ent["niches"]) < 2:
                continue
            median_l = round(float(statistics.median(ent["lifts"])), 2)
            if median_l >= 1.2:
                new_proven.append(
                    {
                        "id": f"rule_{opener}",
                        "rule_text": str(ent["summary"]),
                        "opener_type": opener,
                        "pacing_profile": ent["pacing"],
                        "median_lift": median_l,
                        "avg_lift": median_l,
                        "accounts_validated": len(ent["niches"]),
                        "sample_count": len(ent["lifts"]),
                        "promoted_at": utc_now.isoformat(),
                    }
                )
            elif median_l <= 0.75:
                new_anti.append(
                    {
                        "rule_text": str(ent["summary"]),
                        "opener_type": opener,
                        "median_lift": median_l,
                        "avg_lift": median_l,
                        "accounts_validated": len(ent["niches"]),
                        "sample_count": len(ent["lifts"]),
                    }
                )

        new_proven.sort(key=lambda r: r.get("median_lift", r.get("avg_lift", 0)), reverse=True)
        new_anti.sort(key=lambda r: r.get("median_lift", r.get("avg_lift", 1)))
        if new_proven:
            proven_rules = new_proven[:8]
        if new_anti:
            anti_patterns = new_anti[:5]
        matured_at_refresh = len(scored_rows)
        version += 1
        pb["last_refreshed_at"] = utc_now.isoformat()

    pb.update(
        {
            "version": version,
            "matured_videos_at_refresh": matured_at_refresh,
            "proven_rules": proven_rules[:8],
            "anti_patterns": anti_patterns[:5],
            "replication_queue": rep_queue,
            "replicated_source_ids": replicated_ids,
        }
    )
    return pb


def compute_adaptive_selection(
    publications: List[Dict[str, Any]],
    *,
    channel_niche: str,
    version_num: int = 1,
    prev_state: Optional[Dict[str, Any]] = None,
    prev_playbook: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Pure decision function for sample-gated Champion vs. Challenger optimization.
    """
    utc_now = now or datetime.now(timezone.utc)
    niche = str(channel_niche or "GENERAL").upper()
    state = dict(prev_state or {})

    # Pool active listing A/B test globally under state["GLOBAL"], seeding from legacy GENERAL if missing
    if isinstance(state.get("GLOBAL"), dict):
        pool_state = dict(state["GLOBAL"])
    else:
        legacy_general = state.get("GENERAL") if isinstance(state.get("GENERAL"), dict) else {}
        legacy_champ = legacy_general.get("champion") if isinstance(legacy_general.get("champion"), dict) else {}
        merged_cooldowns: Dict[str, str] = {}
        for legacy_key in ALL_NICHES:
            legacy_entry = state.get(legacy_key)
            if not isinstance(legacy_entry, dict):
                continue
            for ck, cv in (legacy_entry.get("cooldowns") or {}).items():
                if not isinstance(ck, str) or not isinstance(cv, str):
                    continue
                cd_dt = _parse_iso(cv)
                if cd_dt is None or cd_dt <= utc_now:
                    continue
                existing_dt = _parse_iso(merged_cooldowns.get(ck))
                if existing_dt is None or cd_dt > existing_dt:
                    merged_cooldowns[ck] = cv
        pool_state = {
            "champion": {
                "hook_type": str(legacy_champ.get("hook_type") or legacy_general.get("hook_type") or "PRICE_FIRST"),
                "duration_bucket": str(legacy_champ.get("duration_bucket") or legacy_general.get("duration_bucket") or "SHORT_25_30"),
            },
            "active_test": dict(legacy_general["active_test"]) if isinstance(legacy_general.get("active_test"), dict) else None,
            "cooldowns": merged_cooldowns,
            "render_count": 0,
            "history": [dict(h) for h in (legacy_general.get("history") or []) if isinstance(h, dict)],
            "last_dimension": legacy_general.get("last_dimension"),
        }

    raw_champ = pool_state.get("champion") if isinstance(pool_state.get("champion"), dict) else {}
    champion = {
        "hook_type": str(raw_champ.get("hook_type") or pool_state.get("hook_type") or "PRICE_FIRST"),
        "duration_bucket": str(raw_champ.get("duration_bucket") or pool_state.get("duration_bucket") or "SHORT_25_30"),
    }
    cooldowns: Dict[str, str] = {
        str(k): str(v)
        for k, v in (pool_state.get("cooldowns") or {}).items()
        if isinstance(k, str) and isinstance(v, str)
    }
    history: List[Dict[str, Any]] = [
        dict(h) for h in (pool_state.get("history") or []) if isinstance(h, dict)
    ]
    render_count = int(pool_state.get("render_count") or 0) + 1

    # Compute 30d medians per (content_type, channel_niche, channel) and score via compute_creative_lift()
    matured_all, medians_map = _compute_30d_medians(publications, utc_now)
    matured_pubs = [p for p in matured_all if _resolve_content_type(p) == "LISTING"]

    active_test = (
        dict(pool_state["active_test"])
        if isinstance(pool_state.get("active_test"), dict)
        else None
    )

    verdict = "MONITORING"
    rationale = ""

    # Evaluate active_test if one exists
    if active_test is not None:
        exp_start = _parse_iso(active_test.get("started_at"))
        test_dim = str(active_test.get("dimension") or "hook_type")
        chall_val = str(active_test.get("challenger_value") or "")
        champ_val = str(champion.get(test_dim) or "")

        champ_lifts: List[float] = []
        chall_lifts: List[float] = []
        seen_champ_keys: set[str] = set()
        seen_chall_keys: set[str] = set()

        if exp_start is not None and chall_val:
            for p in matured_pubs:
                pub_dt = _parse_iso(p.get("published_at"))
                if pub_dt is None or pub_dt < exp_start:
                    continue
                rv = p.get("render_versions")
                if not isinstance(rv, dict):
                    continue
                rv_created = _parse_iso(rv.get("created_at"))
                if rv_created is not None and rv_created < (exp_start - timedelta(minutes=5)):
                    continue
                p_ctype = _resolve_content_type(p)
                p_niche = str(p.get("channel_niche") or "GENERAL").upper()
                p_ch = str(p.get("channel") or "TIKTOK").upper()
                meds = medians_map.get((p_ctype, p_niche, p_ch))
                if not meds:
                    continue
                lift = compute_creative_lift(p, meds)
                if lift is None:
                    continue
                dedup_key = str(
                    p.get("render_version_id")
                    or p.get("listing_id")
                    or p.get("id")
                    or ""
                ).strip()
                arm_val = str(rv.get(test_dim) or "")
                if arm_val == chall_val:
                    if not dedup_key or dedup_key not in seen_chall_keys:
                        if dedup_key:
                            seen_chall_keys.add(dedup_key)
                        chall_lifts.append(lift)
                elif arm_val == champ_val:
                    if not dedup_key or dedup_key not in seen_champ_keys:
                        if dedup_key:
                            seen_champ_keys.add(dedup_key)
                        champ_lifts.append(lift)

        champ_n = len(champ_lifts)
        chall_n = len(chall_lifts)
        needs_challenger_rebalance = (
            champ_n >= MIN_CHAMPION_SAMPLES and chall_n < MIN_CHALLENGER_SAMPLES
        )

        if champ_n >= MIN_CHAMPION_SAMPLES and chall_n >= MIN_CHALLENGER_SAMPLES:
            champ_score = round(float(statistics.median(champ_lifts)), 3)
            chall_score = round(float(statistics.median(chall_lifts)), 3)
            delta_pct = (
                round(((chall_score - champ_score) / champ_score) * 100.0, 1)
                if champ_score > 0
                else 0.0
            )

            if delta_pct >= PROMOTE_LIFT_PCT:
                outcome = "PROMOTED"
                verdict = "PROMOTED"
                champion[test_dim] = chall_val
                rationale = (
                    f"Qalib dəyişdi ({test_dim}): {chall_val} rəqibi {champ_val}-ı "
                    f"+{delta_pct}% üstələdi ({chall_n} vs {champ_n} yetişmiş video)."
                )
            elif delta_pct <= REJECT_DROP_PCT:
                outcome = "KEPT_CHAMPION"
                verdict = "KEPT_CHAMPION"
                cooldowns[f"{test_dim}:{chall_val}"] = (
                    utc_now + timedelta(days=COOLDOWN_REJECT_DAYS)
                ).isoformat()
                rationale = (
                    f"Qalib qorundu ({test_dim}): {chall_val} {delta_pct}% geridə qaldı, "
                    f"{champ_val} saxlanıldı ({COOLDOWN_REJECT_DAYS} gün fasilə)."
                )
            else:
                outcome = "NEUTRAL"
                verdict = "NEUTRAL"
                cooldowns[f"{test_dim}:{chall_val}"] = (
                    utc_now + timedelta(days=COOLDOWN_NEUTRAL_DAYS)
                ).isoformat()
                rationale = (
                    f"Fərq azdır ({delta_pct}%): Qalib {champ_val} saxlanıldı "
                    f"({COOLDOWN_NEUTRAL_DAYS} gün fasilə)."
                )

            history.append(
                {
                    "started_at": active_test.get("started_at"),
                    "ended_at": utc_now.isoformat(),
                    "dimension": test_dim,
                    "champion_value": champ_val,
                    "challenger_value": chall_val,
                    "champion_samples": champ_n,
                    "challenger_samples": chall_n,
                    "champion_score": champ_score,
                    "challenger_score": chall_score,
                    "delta_pct": delta_pct,
                    "outcome": outcome,
                    "rationale_az": rationale,
                }
            )
            history = history[-20:]
            active_test = None
            pool_state["last_dimension"] = test_dim
        else:
            verdict = "TESTING"
            rationale = (
                f"Sınaq davam edir ({test_dim}: {champ_val} vs {chall_val}) — "
                f"yetişmiş video: Qalib {champ_n}/{MIN_CHAMPION_SAMPLES}, "
                f"Rəqib {chall_n}/{MIN_CHALLENGER_SAMPLES}."
            )

    # Open a new single-variable Challenger test if none is active
    if active_test is None:
        nxt = _pick_next_challenger(
            champion=champion,
            last_dimension=pool_state.get("last_dimension"),
            cooldowns=cooldowns,
            utc_now=utc_now,
        )
        active_test = {
            "started_at": utc_now.isoformat(),
            "dimension": nxt["dimension"],
            "challenger_value": nxt["challenger_value"],
        }
        if verdict == "MONITORING":
            verdict = "TEST_STARTED"
            rationale = (
                f"Yeni sınaq başladı ({nxt['dimension']}): "
                f"Qalib {champion[nxt['dimension']]} vs Rəqib {nxt['challenger_value']}."
            )

    # Interleaved 70/30 assignment: every 3rd render in the global pool gets the Challenger,
    # or auto-rebalance when Champion has already filled its quota and Challenger lags.
    is_challenger = (
        (render_count % 3 == 0) or bool(locals().get("needs_challenger_rebalance", False))
    ) and active_test is not None
    selected_hook = champion["hook_type"]
    selected_dur = champion["duration_bucket"]
    if is_challenger and active_test is not None:
        if active_test["dimension"] == "hook_type":
            selected_hook = active_test["challenger_value"]
        elif active_test["dimension"] == "duration_bucket":
            selected_dur = active_test["challenger_value"]

    arm_role = "CHALLENGER" if is_challenger else "CHAMPION"
    ctx = _derive_deterministic_context(niche=niche, hook_type=selected_hook)

    pool_state.update(
        {
            "champion": champion,
            "hook_type": champion["hook_type"],
            "duration_bucket": champion["duration_bucket"],
            "micro_style": ctx["micro_style"],
            "info_focus": ctx["info_focus"],
            "narrative_format": ctx["narrative_format"],
            "active_test": active_test,
            "cooldowns": cooldowns,
            "render_count": render_count,
            "last_tier": arm_role,
            "last_verdict": verdict,
            "last_rationale": rationale,
            "history": history,
            "updated_at": utc_now.isoformat(),
        }
    )
    state["GLOBAL"] = pool_state

    updated_playbook = update_creative_playbook(
        publications,
        prev_playbook=prev_playbook,
        now=utc_now,
    )
    claimed_rep_task: Optional[Dict[str, Any]] = None
    for task in updated_playbook.get("replication_queue") or []:
        if task.get("target_niche") == niche and task.get("status") == "PENDING":
            task["status"] = "IN_PROGRESS"
            claimed_rep_task = dict(task)
            break

    if claimed_rep_task is not None:
        explore_mode = "REPLICATE"
    elif render_count % 5 == 0:
        explore_mode = "EXPLORE"
    else:
        explore_mode = "EXPLOIT"

    return {
        "hook_type": selected_hook,
        "duration_bucket": selected_dur,
        "micro_style": ctx["micro_style"],
        "info_focus": ctx["info_focus"],
        "narrative_format": ctx["narrative_format"],
        "evolution_tier": arm_role,
        "verdict": verdict,
        "rationale_az": rationale,
        "history": history,
        "updated_state": state,
        "explore_mode": explore_mode,
        "replication_task": claimed_rep_task,
        "creative_playbook": updated_playbook,
    }


# ------------------------------------------------------------------
# Sample-Gated Listing Selection Evolution (reuses 30d medians & lift)
# ------------------------------------------------------------------

MIN_MATURED_PER_ACCOUNT = 30
MIN_MATURED_PER_BUCKET = 6
SELECTION_PRIOR_WEIGHT = 4.0
SELECTION_PRIOR_MEAN = 1.0
SELECTION_HALF_LIFE_DAYS = 35.0
SELECTION_CHAMPION_POSITIONS = frozenset({0, 1, 2, 4, 5, 6, 8})  # 7/10 = 70%
SELECTION_EXPLORER_POSITIONS = frozenset({3, 7, 9})  # 3/10 = 30%


def build_selection_bucket(
    property_type: str,
    renovation_tier: str,
    zone: str,
) -> str:
    """Builds collapsed coarse bucket key (<= 8 practical buckets per account)."""
    pt = str(property_type or "apartment").strip().lower()
    zn = str(zone or "mid").strip().lower()
    if zn not in ("central", "mid", "suburban"):
        zn = "mid"
    if pt == "land":
        return f"land|{zn}"
    reno = str(renovation_tier or "unknown").strip().lower()
    if reno not in ("renovated", "average", "unrenovated", "unknown"):
        reno = "unknown"
    return f"{pt}|{reno}|{zn}"


def compute_static_quality_score(
    listing: Dict[str, Any],
    *,
    now: Optional[datetime] = None,
) -> float:
    """
    Deterministic 0-100 static quality score:
      - visual_quality_score (0-50, NULL defaults to 5.0 -> 25.0)
      - metadata completeness (0-25: kupca, area, rooms/land, district, desc>=40)
      - photo count capped at 10 (0-15)
      - freshness <=24h=10, <=72h=6, else 2 (0-10)
    """
    utc_now = now or datetime.now(timezone.utc)

    raw_vis = listing.get("visual_quality_score")
    try:
        vis = float(raw_vis) if raw_vis is not None else 5.0
    except (TypeError, ValueError):
        vis = 5.0
    vis = max(1.0, min(10.0, vis))
    visual_component = (vis / 10.0) * 50.0

    meta = 0.0
    if listing.get("has_bill_of_sale"):
        meta += 5.0
    try:
        if float(listing.get("area") or 0) > 0:
            meta += 5.0
    except (TypeError, ValueError):
        pass
    is_land = str(listing.get("property_type") or "").lower() == "land"
    try:
        if is_land or int(listing.get("rooms") or 0) > 0:
            meta += 5.0
    except (TypeError, ValueError):
        pass
    if str(listing.get("district_normalized") or listing.get("location") or "").strip():
        meta += 5.0
    if len(str(listing.get("description") or "").strip()) >= 40:
        meta += 5.0

    raw_pc = listing.get("photo_count")
    if raw_pc is None:
        urls = listing.get("photo_urls")
        raw_pc = len(urls) if isinstance(urls, list) else 0
    try:
        pc = max(0, int(raw_pc))
    except (TypeError, ValueError):
        pc = 0
    photo_component = (min(pc, 10) / 10.0) * 15.0

    created_dt = _parse_iso(listing.get("created_at")) or _parse_iso(listing.get("last_seen_at"))
    if created_dt is not None:
        age_hours = max(0.0, (utc_now - created_dt).total_seconds() / 3600.0)
        freshness = 10.0 if age_hours <= 24.0 else (6.0 if age_hours <= 72.0 else 2.0)
    else:
        freshness = 6.0

    return round(visual_component + meta + photo_component + freshness, 3)


def _listing_sort_key(listing: Dict[str, Any], utc_now: datetime) -> tuple:
    prio = OUTREACH_PRIORITY.get(str(listing.get("owner_outreach_status") or "NOT_CONTACTED").strip().upper(), 5)
    score = compute_static_quality_score(listing, now=utc_now)
    created_dt = _parse_iso(listing.get("created_at"))
    created_ts = created_dt.timestamp() if created_dt is not None else 0.0
    try:
        bid_num = int(str(listing.get("bina_id") or 0))
    except ValueError:
        bid_num = 0
    return (prio, -score, -created_ts, -bid_num)


def select_best_candidate_for_niche(
    candidates: List[Dict[str, Any]],
    matured_pubs: List[Dict[str, Any]],
    niche: str,
    prev_state: Optional[Dict[str, Any]] = None,
    profile: Optional[Dict[str, Any]] = None,
    *,
    now: Optional[datetime] = None,
) -> tuple[Optional[Dict[str, Any]], Dict[str, Any]]:
    """
    Selects the best listing candidate for a niche using:
      1. Hard Stage-1 invariants (owner, allowed_deal_types, allowed_property_types,
         is_real_interior_ok != False for non-land). NEVER relaxed.
      2. OUTREACH_PRIORITY override (COMMISSION_AGREED > AVAILABILITY_CONFIRMED > STANDARD).
      3. Sample-gated 70/30 Champion/Explorer cycle using Bayesian-smoothed,
         35-day half-life decayed Creative Lift (multiplicative baseline 1.0).
      4. Invariant-safe 4-step fallback cascade:
         (1) Preferred bucket -> (2) Drop zone -> (3) Relax min_photo_count -> (4) Full eligible backlog.
    """
    from src.worker.account_router import (
        _infer_listing_property_type,
        derive_zone,
        get_account_filter_profile,
        passes_account_filter,
    )

    utc_now = now or datetime.now(timezone.utc)
    niche_key = str(niche or "GENERAL").strip().upper()
    active_profile = profile or get_account_filter_profile(niche_key)
    state: Dict[str, Any] = dict(prev_state or {})
    if "enabled" not in state:
        state["enabled"] = True
    niche_state: Dict[str, Any] = dict(state.get(niche_key) or {})

    # Compute matured bucket statistics for this niche
    matured_all, medians_map = _compute_30d_medians(matured_pubs, utc_now)
    bucket_acc: Dict[str, Dict[str, Any]] = {}
    matured_count = 0
    for p in matured_all:
        if _resolve_content_type(p) != "LISTING":
            continue
        if str(p.get("channel_niche") or "").upper() != niche_key:
            continue
        ch = str(p.get("channel") or "TIKTOK").upper()
        meds = medians_map.get(("LISTING", niche_key, ch))
        if not meds:
            continue
        lift = compute_creative_lift(p, meds)
        if lift is None:
            continue
        listing_obj = p.get("listings") if isinstance(p.get("listings"), dict) else {}
        bkey = str(p.get("selection_bucket") or listing_obj.get("selection_bucket") or "").strip()
        if not bkey and listing_obj:
            pt = _infer_listing_property_type(listing_obj)
            zn = derive_zone(listing_obj)
            reno = str(listing_obj.get("renovation_tier") or "unknown").strip().lower()
            bkey = build_selection_bucket(pt, reno, zn)
        if not bkey:
            continue
        pub_dt = _parse_iso(p.get("published_at")) or utc_now
        age_days = max(0.0, (utc_now - pub_dt).total_seconds() / 86400.0)
        w = 0.5 ** (age_days / SELECTION_HALF_LIFE_DAYS)
        slot = bucket_acc.setdefault(bkey, {"w_sum": 0.0, "wl_sum": 0.0, "count": 0})
        slot["w_sum"] += w
        slot["wl_sum"] += w * lift
        slot["count"] += 1
        matured_count += 1

    bucket_stats: Dict[str, Dict[str, Any]] = {}
    eligible_winners: List[tuple[float, str]] = []
    for bkey, acc in bucket_acc.items():
        smoothed = (
            acc["wl_sum"] + SELECTION_PRIOR_WEIGHT * SELECTION_PRIOR_MEAN
        ) / (acc["w_sum"] + SELECTION_PRIOR_WEIGHT)
        bucket_stats[bkey] = {
            "count": acc["count"],
            "smoothed_lift": round(smoothed, 3),
        }
        if acc["count"] >= MIN_MATURED_PER_BUCKET:
            eligible_winners.append((smoothed, bkey))

    eligible_winners.sort(reverse=True)
    winning_bucket = eligible_winners[0][1] if (matured_count >= MIN_MATURED_PER_ACCOUNT and eligible_winners) else None

    cycle_index = int(niche_state.get("cycle_index") or 0) % 10
    evolution_active = bool(state.get("enabled", True)) and winning_bucket is not None
    is_explorer_slot = evolution_active and (cycle_index in SELECTION_EXPLORER_POSITIONS)

    # Filter candidates: strict (min_photos respected) vs relaxed (min_photos relaxed, hard invariants KEPT)
    strict_pool: List[Dict[str, Any]] = []
    relaxed_pool: List[Dict[str, Any]] = []
    for raw in candidates or []:
        if not isinstance(raw, dict):
            continue
        ok_relaxed, _ = passes_account_filter(raw, active_profile, relax_min_photos=True)
        if not ok_relaxed:
            continue
        enriched = dict(raw)
        pt = _infer_listing_property_type(enriched)
        zn = derive_zone(enriched)
        reno = str(enriched.get("renovation_tier") or "unknown").strip().lower()
        enriched.setdefault("property_type", pt)
        enriched["selection_bucket"] = build_selection_bucket(pt, reno, zn)
        relaxed_pool.append(enriched)
        ok_strict, _ = passes_account_filter(enriched, active_profile, relax_min_photos=False)
        if ok_strict:
            strict_pool.append(enriched)

    def _is_fresh_72h(row: Dict[str, Any]) -> bool:
        dt = _parse_iso(row.get("created_at")) or _parse_iso(row.get("last_seen_at"))
        if dt is None:
            return True
        return (utc_now - dt).total_seconds() <= 72 * 3600

    commission_top = [
        r for r in strict_pool
        if str(r.get("owner_outreach_status") or "").strip().upper() in ("COMMISSION_AGREED", "AVAILABILITY_CONFIRMED")
    ]
    chosen: Optional[Dict[str, Any]] = None
    mode = "COLD_START_STATIC"

    if commission_top:
        commission_top.sort(key=lambda r: _listing_sort_key(r, utc_now))
        chosen = commission_top[0]
        mode = "OUTREACH_PRIORITY"
    elif evolution_active and strict_pool:
        if not is_explorer_slot:
            mode = "CHAMPION"
            tier1 = [r for r in strict_pool if r["selection_bucket"] == winning_bucket]
            win_pt = winning_bucket.split("|", 1)[0]
            tier2 = [r for r in strict_pool if str(r.get("property_type") or "") == win_pt]
            pick_pool = tier1 or tier2 or strict_pool
        else:
            mode = "EXPLORER"
            non_win = [r for r in strict_pool if r["selection_bucket"] != winning_bucket]
            if non_win:
                non_win.sort(
                    key=lambda r: (
                        bucket_stats.get(r["selection_bucket"], {}).get("count", 0),
                        *_listing_sort_key(r, utc_now),
                    )
                )
                chosen = non_win[0]
            pick_pool = strict_pool
        if chosen is None and pick_pool:
            pick_pool.sort(key=lambda r: _listing_sort_key(r, utc_now))
            chosen = pick_pool[0]

    if chosen is None:
        fresh_strict = [r for r in strict_pool if _is_fresh_72h(r)]
        fresh_relaxed = [r for r in relaxed_pool if _is_fresh_72h(r)]
        for pool in (fresh_strict, strict_pool, fresh_relaxed, relaxed_pool):
            if pool:
                pool.sort(key=lambda r: _listing_sort_key(r, utc_now))
                chosen = pool[0]
                if pool is fresh_relaxed or pool is relaxed_pool:
                    mode = "FALLBACK_RELAX_PHOTOS"
                break

    next_cycle = (cycle_index + 1) % 10 if chosen is not None else cycle_index
    state[niche_key] = {
        "cycle_index": next_cycle,
        "matured_count": matured_count,
        "winning_bucket": winning_bucket,
        "last_mode": mode,
        "last_bucket": chosen.get("selection_bucket") if chosen else None,
        "bucket_stats": bucket_stats,
        "updated_at": utc_now.isoformat(),
    }
    return chosen, state
