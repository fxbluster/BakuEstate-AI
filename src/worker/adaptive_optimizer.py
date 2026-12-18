"""
3-Tier Adaptive Video & Script Evolution Engine for BakuEstate-AI.

Features:
1. DAILY_MICRO (every >= 1 day): small micro-tuning (CTA style, curiosity/urgency cue) from 24-48h watch/comment/save signals.
2. THREE_DAY_MEDIUM (every >= 3 days): medium optimization of hook_type & info_focus (80/20 exploit/explore).
3. WEEKLY_MAJOR (every >= 7 days): major evaluation of duration_bucket & narrative_format vs prior week baseline.
4. Persistent Experiment History & Anti-Repeat Memory: scores the previous experiment on real publications
   after its `started_at`, records `after_score` + `delta_pct`, and avoids repeating recently tested or failed combos.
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

HOOK_TYPES = [
    "PRICE_FIRST",
    "LOCATION_FIRST",
    "STORY_HOOK",
    "LUXURY_LIFESTYLE",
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


def _pick_non_repeating(
    current: str,
    pool: List[str],
    avoid: set[str],
) -> str:
    """Picks the first candidate in `pool` after `current` that is not in `avoid`."""
    if not pool:
        return current
    start_idx = (pool.index(current) + 1) % len(pool) if current in pool else 0
    ordered = pool[start_idx:] + pool[:start_idx]
    for candidate in ordered:
        if candidate not in avoid and candidate != current:
            return candidate
    for candidate in ordered:
        if candidate != current:
            return candidate
    return pool[0]


def compute_adaptive_selection(
    publications: List[Dict[str, Any]],
    *,
    channel_niche: str,
    version_num: int,
    prev_state: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Pure decision function for 3-tier adaptive video & script evolution with
    experiment history scoring and non-repetition memory.
    """
    utc_now = now or datetime.now(timezone.utc)
    niche = str(channel_niche or "GENERAL").upper()
    state = dict(prev_state or {})
    niche_state = dict(state.get(niche) or {})
    history: List[Dict[str, Any]] = [
        dict(h) for h in (niche_state.get("history") or []) if isinstance(h, dict)
    ]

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

    render_count = int(niche_state.get("render_count") or 0) + 1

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

    # Score pending TESTING experiments in history on their own time/combo window
    for idx, exp in enumerate(history):
        if exp.get("outcome") not in (None, "TESTING"):
            continue
        exp_start = _parse_iso(exp.get("started_at"))
        if exp_start is None:
            continue
        next_start: Optional[datetime] = None
        if idx + 1 < len(history):
            cand_next = _parse_iso(history[idx + 1].get("started_at"))
            if cand_next is not None and cand_next > exp_start:
                next_start = cand_next

        after_pubs = []
        for p in niche_pubs:
            pub_dt = _parse_iso(p.get("published_at"))
            if pub_dt is None or pub_dt < exp_start:
                continue
            if next_start is not None and pub_dt >= next_start:
                continue
            rv = p.get("render_versions")
            if isinstance(rv, dict):
                rv_created = _parse_iso(rv.get("created_at"))
                if rv_created is not None and rv_created < (exp_start - timedelta(minutes=5)):
                    continue
                rv_hook = rv.get("hook_type")
                if rv_hook and exp.get("hook_type") and str(rv_hook).upper() != str(exp.get("hook_type")).upper():
                    continue
            after_pubs.append(p)

        if after_pubs:
            after_score = round(_avg_ner(after_pubs), 2)
            base_score = _safe_float(exp.get("baseline_score"))
            exp["after_score"] = after_score
            exp["sample_count"] = len(after_pubs)
            if base_score > 0:
                delta_pct = round(((after_score - base_score) / base_score) * 100, 1)
                exp["delta_pct"] = delta_pct
                if delta_pct >= 10.0:
                    exp["outcome"] = "IMPROVED"
                elif delta_pct <= -10.0:
                    exp["outcome"] = "DROPPED" if len(after_pubs) >= 2 else "LOW_SAMPLE"
                else:
                    exp["outcome"] = "NEUTRAL"

    # Build anti-repeat sets from recent/failed history
    recent_window = history[-6:]
    failed_micro = {
        str(h.get("micro_style"))
        for h in history
        if h.get("outcome") == "DROPPED" and h.get("micro_style")
    }
    recent_micro = {str(h.get("micro_style")) for h in recent_window[-3:] if h.get("micro_style")}
    failed_focus = {
        str(h.get("info_focus"))
        for h in history
        if h.get("outcome") == "DROPPED" and h.get("info_focus")
    }
    recent_focus = {str(h.get("info_focus")) for h in recent_window[-2:] if h.get("info_focus")}
    failed_formats = {
        str(h.get("narrative_format"))
        for h in history
        if h.get("outcome") == "DROPPED" and h.get("narrative_format")
    }

    recent_7d = [
        p for p in niche_pubs
        if (dt := _parse_iso(p.get("published_at"))) is not None and dt >= cutoff_7d
    ]
    prev_7d = [
        p for p in niche_pubs
        if (dt := _parse_iso(p.get("published_at"))) is not None and cutoff_14d <= dt < cutoff_7d
    ]
    recent_3d = [
        p for p in niche_pubs
        if (dt := _parse_iso(p.get("published_at"))) is not None and dt >= cutoff_3d
    ]
    recent_1d = [
        p for p in niche_pubs
        if (dt := _parse_iso(p.get("published_at"))) is not None and dt >= cutoff_1d
    ]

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
    baseline_score = round(_avg_ner(recent_7d) or _avg_ner(niche_pubs), 2)

    if tier == "WEEKLY_MAJOR":
        cur_score = _avg_ner(recent_7d)
        prev_score = _avg_ner(prev_7d)
        if prev_score > 0 and cur_score > 0:
            delta_ratio = (cur_score - prev_score) / prev_score
            if delta_ratio >= 0.10:
                verdict = "KEPT"
                niche_state["prev_champion"] = {
                    "hook_type": champion_hook,
                    "duration_bucket": champion_dur,
                    "narrative_format": narrative_format,
                }
                rationale = (
                    f"Həftəlik analiz: nəticə +{round(delta_ratio * 100)}% artdı, "
                    f"{champion_dur} + {narrative_format} saxlanıldı."
                )
            elif delta_ratio <= -0.10:
                verdict = "REVERTED"
                prev_champ = niche_state.get("prev_champion")
                if (
                    isinstance(prev_champ, dict)
                    and prev_champ.get("hook_type")
                    and (
                        prev_champ.get("hook_type") != champion_hook
                        or prev_champ.get("duration_bucket") != champion_dur
                        or prev_champ.get("narrative_format") != narrative_format
                    )
                ):
                    champion_hook = str(prev_champ["hook_type"])
                    champion_dur = str(prev_champ.get("duration_bucket") or champion_dur)
                    narrative_format = str(prev_champ.get("narrative_format") or narrative_format)
                else:
                    champion_hook = _pick_non_repeating(champion_hook, HOOK_TYPES, set())
                    narrative_format = _pick_non_repeating(
                        narrative_format,
                        NARRATIVE_FORMATS,
                        failed_formats,
                    )
                rationale = (
                    f"Həftəlik analiz: nəticə {round(delta_ratio * 100)}% düşdü, "
                    f"əvvəlki qalib ({champion_hook} + {narrative_format}) bərpa edildi."
                )
            else:
                verdict = "EXPLORED"
                niche_state["prev_champion"] = {
                    "hook_type": champion_hook,
                    "duration_bucket": champion_dur,
                    "narrative_format": narrative_format,
                }
                if niche == "LUXURY" and champion_hook != "LUXURY_LIFESTYLE":
                    champion_hook = "LUXURY_LIFESTYLE"
                else:
                    champion_dur = "LONG_40_50" if champion_dur == "SHORT_25_30" else "SHORT_25_30"
                    narrative_format = _pick_non_repeating(
                        narrative_format,
                        NARRATIVE_FORMATS,
                        failed_formats,
                    )
                rationale = (
                    f"Həftəlik analiz: 1 əsas dəyişən ({champion_dur} / {narrative_format}) sınanır."
                )
        else:
            verdict = "BASELINE_SET"
            niche_state["prev_champion"] = {
                "hook_type": champion_hook,
                "duration_bucket": champion_dur,
                "narrative_format": narrative_format,
            }
            rationale = "Həftəlik baza göstəricisi qeydə alındı."
        niche_state["last_weekly_at"] = utc_now.isoformat()
        # Prevent cold-start multi-tier cascade on the very first day
        if last_3d is None:
            niche_state["last_3d_at"] = utc_now.isoformat()
        if last_daily is None:
            niche_state["last_daily_at"] = utc_now.isoformat()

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
            champion_hook = runner_up if (render_count % 5 == 0) else best_hook
            verdict = "OPTIMIZED_3D"
        else:
            champion_hook = _pick_non_repeating(champion_hook, HOOK_TYPES, set())
            verdict = "EXPLORED_3D"

        info_focus = _pick_non_repeating(info_focus, INFO_FOCUSES, recent_focus | failed_focus)
        rationale = f"3 günlük orta optimizasiya: {champion_hook} + {info_focus} seçildi."
        niche_state["last_3d_at"] = utc_now.isoformat()
        if last_daily is None:
            niche_state["last_daily_at"] = utc_now.isoformat()

    elif tier == "DAILY_MICRO":
        watches = [_safe_float(r.get("avg_watch_sec")) for r in recent_1d if _safe_float(r.get("avg_watch_sec")) > 0]
        avg_watch = (sum(watches) / len(watches)) if watches else 0.0
        micro_style = _pick_non_repeating(micro_style, MICRO_STYLES, recent_micro | failed_micro)
        if avg_watch > 0 and avg_watch < 6.0:
            verdict = "MICRO_TUNED"
            rationale = f"Gündəlik kiçik düzəliş (orta izləmə {avg_watch:.1f}s): {micro_style} sınanır."
        else:
            verdict = "MICRO_STEADY"
            rationale = f"Gündəlik kiçik test (təkrarsız): {micro_style} aktivdir."
        niche_state["last_daily_at"] = utc_now.isoformat()

    combo_key = f"{champion_hook}|{micro_style}|{info_focus}|{narrative_format}|{champion_dur}"
    if tier in ("WEEKLY_MAJOR", "THREE_DAY_MEDIUM", "DAILY_MICRO"):
        history.append(
            {
                "started_at": utc_now.isoformat(),
                "tier": tier,
                "hook_type": champion_hook,
                "micro_style": micro_style,
                "info_focus": info_focus,
                "narrative_format": narrative_format,
                "duration_bucket": champion_dur,
                "combo_key": combo_key,
                "baseline_score": baseline_score,
                "after_score": None,
                "delta_pct": None,
                "outcome": "TESTING",
                "verdict": verdict,
                "rationale_az": rationale,
            }
        )
        history = history[-30:]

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
            "render_count": render_count,
            "history": history,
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
        "history": history,
        "updated_state": state,
    }
