"""
3-Tier Adaptive Video & Script Evolution Engine for BakuEstate-AI.

Cadences:
1. DAILY_MICRO (every >= 1 day): small micro-tuning (CTA style, curiosity/urgency cue) from 24-48h watch/comment/save signals.
2. THREE_DAY_MEDIUM (every >= 3 days): medium optimization of hook_type & info_focus (80/20 exploit/explore).
3. WEEKLY_MAJOR (every >= 7 days): major evaluation of duration_bucket & narrative_format vs prior week baseline;
   keeps >=10% winners, reverts <=-10% losers, and rotates challengers.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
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

MICRO_STYLES = [
    "URGENT_CTA",
    "COMMENT_KEYWORD_CTA",
    "WHATSAPP_DIRECT_CTA",
    "CURIOSITY_QUESTION",
    "TRUST_KUPCA_FIRST",
]

INFO_FOCUSES = [
    "PRICE_MORTGAGE",
    "DISTRICT_METRO",
    "LAYOUT_RENOVATION",
]

NARRATIVE_FORMATS = [
    "DIRECT_TOUR",
    "PROBLEM_SOLUTION",
    "INVESTOR_MATH",
]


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
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except ValueError:
        return None


def _next_in_cycle(current: str, pool: List[str]) -> str:
    if current not in pool:
        return pool[0]
    return pool[(pool.index(current) + 1) % len(pool)]


def compute_adaptive_selection(
    publications: List[Dict[str, Any]],
    *,
    channel_niche: str,
    version_num: int,
    prev_state: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Pure decision function for 3-tier adaptive video & script evolution.
    Returns chosen hook_type, duration_bucket, micro_style, info_focus, narrative_format,
    tier, verdict, rationale_az, and updated state.
    """
    utc_now = now or datetime.now(timezone.utc)
    niche = str(channel_niche or "GENERAL").upper()
    state = dict(prev_state or {})
    niche_state = dict(state.get(niche) or {})

    last_weekly = _parse_iso(niche_state.get("last_weekly_at"))
    last_3d = _parse_iso(niche_state.get("last_3d_at"))
    last_daily = _parse_iso(niche_state.get("last_daily_at"))

    tier = "STEADY"
    if last_weekly is None or (utc_now - last_weekly) >= timedelta(days=7):
        tier = "WEEKLY_MAJOR"
    elif last_3d is None or (utc_now - last_3d) >= timedelta(days=3):
        tier = "THREE_DAY_MEDIUM"
    elif last_daily is None or (utc_now - last_daily) >= timedelta(days=1):
        tier = "DAILY_MICRO"

    niche_pubs = [
        p
        for p in (publications or [])
        if str(p.get("channel_niche") or "GENERAL").upper() == niche
        and str(p.get("status") or "").upper() == "PUBLISHED"
    ]

    cutoff_7d = utc_now - timedelta(days=7)
    cutoff_14d = utc_now - timedelta(days=14)
    cutoff_3d = utc_now - timedelta(days=3)
    cutoff_1d = utc_now - timedelta(days=2)

    def _row_score(r: Dict[str, Any]) -> float:
        if r.get("ner_score") is not None:
            return _safe_float(r.get("ner_score"))
        return (
            _safe_float(r.get("views_count")) * 0.05
            + _safe_float(r.get("likes_count")) * 1.5
            + _safe_float(r.get("saves_count")) * 3.0
            + _safe_float(r.get("avg_watch_sec")) * 2.0
        )

    def _avg_ner(rows: List[Dict[str, Any]]) -> float:
        if not rows:
            return 0.0
        scores = [_row_score(r) for r in rows]
        return sum(scores) / len(scores)

    recent_7d = [p for p in niche_pubs if (_parse_iso(p.get("published_at")) or cutoff_14d) >= cutoff_7d]
    prev_7d = [
        p
        for p in niche_pubs
        if cutoff_14d <= (_parse_iso(p.get("published_at")) or cutoff_14d) < cutoff_7d
    ]
    recent_3d = [p for p in niche_pubs if (_parse_iso(p.get("published_at")) or cutoff_14d) >= cutoff_3d]
    recent_1d = [p for p in niche_pubs if (_parse_iso(p.get("published_at")) or cutoff_14d) >= cutoff_1d]

    champion_hook = str(
        niche_state.get("hook_type")
        or ("LUXURY_LIFESTYLE" if niche == "LUXURY" else "PRICE_FIRST")
    )
    champion_dur = str(niche_state.get("duration_bucket") or "SHORT_25_30")
    micro_style = str(niche_state.get("micro_style") or "URGENT_CTA")
    info_focus = str(
        niche_state.get("info_focus")
        or ("DISTRICT_METRO" if champion_hook == "LOCATION_FIRST" else "PRICE_MORTGAGE")
    )
    narrative_format = str(niche_state.get("narrative_format") or "DIRECT_TOUR")
    verdict = "MONITORING"
    rationale = "Mövcud strategiya izlənilir."

    if tier == "WEEKLY_MAJOR":
        cur_score = _avg_ner(recent_7d)
        prev_score = _avg_ner(prev_7d)
        if prev_score > 0 and cur_score > 0:
            delta_ratio = (cur_score - prev_score) / prev_score
            if delta_ratio >= 0.10:
                verdict = "KEPT"
                rationale = (
                    f"Həftəlik analiz: nəticə +{round(delta_ratio * 100)}% artdı, "
                    f"{champion_dur} + {narrative_format} saxlanıldı."
                )
            elif delta_ratio <= -0.10:
                verdict = "REVERTED"
                champion_hook = "LOCATION_FIRST" if champion_hook == "PRICE_FIRST" else "PRICE_FIRST"
                narrative_format = _next_in_cycle(narrative_format, NARRATIVE_FORMATS)
                rationale = (
                    f"Həftəlik analiz: nəticə {round(delta_ratio * 100)}% düşdü, "
                    f"format {champion_hook} + {narrative_format} olaraq yeniləndi."
                )
            else:
                verdict = "EXPLORED"
                if niche == "LUXURY" and champion_hook != "LUXURY_LIFESTYLE":
                    champion_hook = "LUXURY_LIFESTYLE"
                else:
                    champion_dur = "LONG_40_50" if champion_dur == "SHORT_25_30" else "SHORT_25_30"
                    narrative_format = _next_in_cycle(narrative_format, NARRATIVE_FORMATS)
                rationale = (
                    f"Həftəlik analiz: 1 əsas dəyişən ({champion_dur} / {narrative_format}) sınanır."
                )
        else:
            verdict = "BASELINE_SET"
            rationale = "Həftəlik baza göstəricisi qeydə alındı."
        niche_state["last_weekly_at"] = utc_now.isoformat()

    elif tier == "THREE_DAY_MEDIUM":
        hook_scores: Dict[str, List[float]] = {}
        for row in recent_3d:
            rv = row.get("render_versions") or {}
            ht = str(
                (rv.get("hook_type") if isinstance(rv, dict) else None)
                or row.get("hook_type")
                or "PRICE_FIRST"
            )
            hook_scores.setdefault(ht, []).append(_row_score(row))
        if len(hook_scores) >= 2:
            ranked = sorted(hook_scores.items(), key=lambda kv: sum(kv[1]) / len(kv[1]), reverse=True)
            best_hook = ranked[0][0]
            runner_up = ranked[1][0]
            champion_hook = runner_up if (version_num % 5 == 0) else best_hook
            verdict = "OPTIMIZED_3D"
        else:
            champion_hook = "LOCATION_FIRST" if champion_hook == "PRICE_FIRST" else "PRICE_FIRST"
            verdict = "EXPLORED_3D"

        info_focus = _next_in_cycle(info_focus, INFO_FOCUSES)
        rationale = f"3 günlük orta optimizasiya: {champion_hook} + {info_focus} seçildi."
        niche_state["last_3d_at"] = utc_now.isoformat()

    elif tier == "DAILY_MICRO":
        watches = [_safe_float(r.get("avg_watch_sec")) for r in recent_1d if _safe_float(r.get("avg_watch_sec")) > 0]
        avg_watch = (sum(watches) / len(watches)) if watches else 0.0
        if avg_watch > 0 and avg_watch < 6.0:
            micro_style = "STORY_HOOK" if micro_style != "STORY_HOOK" else "CURIOSITY_QUESTION"
            verdict = "MICRO_TUNED"
            rationale = f"Gündəlik kiçik düzəliş (orta izləmə {avg_watch:.1f}s): {micro_style} tətbiq edildi."
        else:
            micro_style = _next_in_cycle(micro_style, MICRO_STYLES)
            verdict = "MICRO_STEADY"
            rationale = f"Gündəlik kiçik test: {micro_style} aktivdir."
        niche_state["last_daily_at"] = utc_now.isoformat()

    niche_state.update(
        {
            "hook_type": champion_hook,
            "duration_bucket": champion_dur,
            "micro_style": micro_style,
            "info_focus": info_focus,
            "narrative_format": narrative_format,
            "last_tier": tier,
            "last_verdict": verdict,
            "last_rationale": rationale,
            "updated_at": utc_now.isoformat(),
        }
    )
    state[niche] = niche_state

    return {
        "hook_type": champion_hook,
        "duration_bucket": champion_dur,
        "micro_style": micro_style,
        "info_focus": info_focus,
        "narrative_format": narrative_format,
        "evolution_tier": tier,
        "verdict": verdict,
        "rationale_az": rationale,
        "updated_state": state,
    }
