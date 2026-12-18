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
MIN_CHAMPION_SAMPLES = 5
MIN_CHALLENGER_SAMPLES = 3
PROMOTE_LIFT_PCT = 15.0
REJECT_DROP_PCT = -10.0
COOLDOWN_REJECT_DAYS = 21
COOLDOWN_NEUTRAL_DAYS = 14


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


def _row_score(row: Dict[str, Any]) -> float:
    """Computes engagement score from real fields populated by TikTok/IG syncs."""
    if row.get("ner_score") is not None:
        return _safe_float(row.get("ner_score"))
    return (
        _safe_float(row.get("views_count")) * 0.05
        + _safe_float(row.get("likes_count")) * 1.5
        + _safe_float(row.get("comments_count")) * 2.5
        + _safe_float(row.get("shares_count")) * 3.0
        + _safe_float(row.get("saves_count")) * 3.0
        + _safe_float(row.get("avg_watch_sec")) * 2.0
    )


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


def compute_adaptive_selection(
    publications: List[Dict[str, Any]],
    *,
    channel_niche: str,
    version_num: int = 1,
    prev_state: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Pure decision function for sample-gated Champion vs. Challenger optimization.
    """
    utc_now = now or datetime.now(timezone.utc)
    niche = str(channel_niche or "GENERAL").upper()
    state = dict(prev_state or {})
    niche_state = dict(state.get(niche) or {})

    default_hook = "LUXURY_LIFESTYLE" if niche == "LUXURY" else "PRICE_FIRST"
    raw_champ = niche_state.get("champion") if isinstance(niche_state.get("champion"), dict) else {}
    champion = {
        "hook_type": str(raw_champ.get("hook_type") or niche_state.get("hook_type") or default_hook),
        "duration_bucket": str(raw_champ.get("duration_bucket") or niche_state.get("duration_bucket") or "SHORT_25_30"),
    }
    cooldowns: Dict[str, str] = {
        str(k): str(v)
        for k, v in (niche_state.get("cooldowns") or {}).items()
        if isinstance(k, str) and isinstance(v, str)
    }
    history: List[Dict[str, Any]] = [
        dict(h) for h in (niche_state.get("history") or []) if isinstance(h, dict)
    ]
    render_count = int(niche_state.get("render_count") or 0) + 1

    # Filter to matured (>= 48h old) PUBLISHED rows for this niche
    maturation_cutoff = utc_now - timedelta(hours=MATURATION_HOURS)
    cutoff_30d = utc_now - timedelta(days=30)
    matured_pubs: List[Dict[str, Any]] = []
    channel_scores_30d: Dict[str, List[float]] = {}

    for p in (publications or []):
        if str(p.get("channel_niche") or "GENERAL").upper() != niche:
            continue
        if str(p.get("status") or "").upper() != "PUBLISHED":
            continue
        pub_dt = _parse_iso(p.get("published_at"))
        if pub_dt is None or pub_dt > maturation_cutoff:
            continue
        matured_pubs.append(p)
        if pub_dt >= cutoff_30d:
            ch = str(p.get("channel") or "").upper()
            channel_scores_30d.setdefault(ch, []).append(_row_score(p))

    channel_medians: Dict[str, float] = {
        ch: float(statistics.median(scores))
        for ch, scores in channel_scores_30d.items()
        if len(scores) >= 3
    }

    active_test = (
        dict(niche_state["active_test"])
        if isinstance(niche_state.get("active_test"), dict)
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

        champ_pubs: List[Dict[str, Any]] = []
        chall_pubs: List[Dict[str, Any]] = []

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
                arm_val = str(rv.get(test_dim) or "")
                if arm_val == chall_val:
                    chall_pubs.append(p)
                elif arm_val == champ_val:
                    champ_pubs.append(p)

        champ_n = len(champ_pubs)
        chall_n = len(chall_pubs)

        if champ_n >= MIN_CHAMPION_SAMPLES and chall_n >= MIN_CHALLENGER_SAMPLES:
            champ_score = round(_channel_normalized_median(champ_pubs, channel_medians), 2)
            chall_score = round(_channel_normalized_median(chall_pubs, channel_medians), 2)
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
            niche_state["last_dimension"] = test_dim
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
            last_dimension=niche_state.get("last_dimension"),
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

    # Interleaved 70/30 assignment: every 3rd render in the niche gets the Challenger
    is_challenger = (render_count % 3 == 0) and active_test is not None
    selected_hook = champion["hook_type"]
    selected_dur = champion["duration_bucket"]
    if is_challenger and active_test is not None:
        if active_test["dimension"] == "hook_type":
            selected_hook = active_test["challenger_value"]
        elif active_test["dimension"] == "duration_bucket":
            selected_dur = active_test["challenger_value"]

    arm_role = "CHALLENGER" if is_challenger else "CHAMPION"
    ctx = _derive_deterministic_context(niche=niche, hook_type=selected_hook)

    niche_state.update(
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
    state[niche] = niche_state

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
    }
