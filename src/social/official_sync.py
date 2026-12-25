"""
Periodic Official Instagram Graph API & TikTok Display API v2 Metrics Sync.
Reads agency credentials from `agency_settings.niche_rules_json` (`ig_sync`,
`tiktok_app`, `tiktok_sync`) and updates `publications` metrics cleanly.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import requests

logger = logging.getLogger("BakuEstate-AI.OfficialSync")

GRAPH_API_BASE = "https://graph.facebook.com/v21.0"
TIKTOK_API_BASE = "https://open.tiktokapis.com/v2"
TIKTOK_BUSINESS_API_BASE = "https://business-api.tiktok.com/open_api/v1.3"


def extract_ig_shortcode(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    m = re.search(r"instagram\.com/(?:reel|p|tv)/([A-Za-z0-9_-]+)", url, re.I)
    return m.group(1) if m else None


def extract_tiktok_video_id(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    m = re.search(r"/video/(\d+)", url, re.I)
    if m:
        return m.group(1)
    if re.search(r"vt\.tiktok\.com|vm\.tiktok\.com", url, re.I):
        try:
            r = requests.head(url, allow_redirects=True, timeout=8)
            m2 = re.search(r"/video/(\d+)", r.url or "", re.I)
            return m2.group(1) if m2 else None
        except Exception:
            return None
    return None


def _parse_ig_breakdown(payload: Dict[str, Any], limit: int = 5) -> List[Dict[str, Any]]:
    try:
        results = payload["data"][0]["total_value"]["breakdowns"][0]["results"]
        out: List[Dict[str, Any]] = []
        for r in results:
            dims = r.get("dimension_values") or []
            val = int(r.get("value") or 0)
            if val > 0:
                out.append({"label": " ".join(str(d) for d in dims) or "Digər", "value": val})
        out.sort(key=lambda x: x["value"], reverse=True)
        return out[:limit]
    except Exception:
        return []


def _patch_niche_rules_key(
    repo: Any,
    agency_id: str,
    key: str,
    value: Any,
    fallback_rules: Dict[str, Any],
) -> None:
    """Atomically updates one top-level key in agency_settings.niche_rules_json via RPC."""
    try:
        resp = repo.session.post(
            repo._rest_url("rpc/patch_niche_rules_key"),
            headers=repo._headers(),
            json={"p_agency_id": agency_id, "p_key": key, "p_value": value},
            timeout=12,
        )
        if getattr(resp, "status_code", 0) in (200, 204):
            return
    except Exception as exc:
        logger.warning("patch_niche_rules_key RPC failed for %s: %s", key, exc)

    repo.session.patch(
        repo._rest_url("agency_settings"),
        params={"agency_id": f"eq.{agency_id}"},
        json={"niche_rules_json": {**fallback_rules, key: value}},
        timeout=12,
    )


def _fetch_ig_account_insights(ig_uid: str, tok: str) -> Optional[Dict[str, Any]]:
    try:
        pr = requests.get(
            f"{GRAPH_API_BASE}/{ig_uid}",
            params={"fields": "followers_count,username", "access_token": tok},
            timeout=10,
        )
        if not pr.ok:
            return None
        pj = pr.json() or {}
        followers_count = int(pj.get("followers_count") or 0)
        now_sec = int(datetime.now(timezone.utc).timestamp())
        week_ago_sec = now_sec - 7 * 86400

        follows_7d = 0
        profile_links_taps_7d = 0
        try:
            ar = requests.get(
                f"{GRAPH_API_BASE}/{ig_uid}/insights",
                params={
                    "metric": "follows_and_unfollows,profile_links_taps",
                    "period": "day",
                    "metric_type": "total_value",
                    "since": week_ago_sec,
                    "until": now_sec,
                    "access_token": tok,
                },
                timeout=10,
            )
            if ar.ok:
                for item in (ar.json() or {}).get("data") or []:
                    name = item.get("name")
                    val = int(((item.get("total_value") or {}).get("value")) or 0)
                    if name == "follows_and_unfollows":
                        follows_7d = val
                    elif name == "profile_links_taps":
                        profile_links_taps_7d = val
        except Exception:
            pass

        demographics_unlocked = followers_count >= 100
        top_cities: List[Dict[str, Any]] = []
        top_ages: List[Dict[str, Any]] = []
        gender_split: List[Dict[str, Any]] = []
        if demographics_unlocked:
            for bd, target in (("city", top_cities), ("age", top_ages), ("gender", gender_split)):
                try:
                    dr = requests.get(
                        f"{GRAPH_API_BASE}/{ig_uid}/insights",
                        params={
                            "metric": "follower_demographics",
                            "period": "lifetime",
                            "metric_type": "total_value",
                            "timeframe": "last_30_days",
                            "breakdown": bd,
                            "access_token": tok,
                        },
                        timeout=10,
                    )
                    if dr.ok:
                        target.extend(_parse_ig_breakdown(dr.json() or {}))
                except Exception:
                    pass

        return {
            "username": pj.get("username"),
            "followers_count": followers_count,
            "follows_7d": follows_7d,
            "profile_links_taps_7d": profile_links_taps_7d,
            "demographics_unlocked": demographics_unlocked,
            "top_cities": top_cities,
            "top_ages": top_ages,
            "gender_split": gender_split,
            "synced_at": datetime.now(timezone.utc).isoformat(),
        }
    except Exception:
        return None


def sync_agency_official_metrics(
    repo: Any,
    agency_id: str,
    on_ig_comments: Optional[Any] = None,
) -> Dict[str, Any]:
    """Syncs IG Reels & TikTok stats for a single agency using stored API creds."""
    if not repo or not repo.is_configured():
        return {"ig_updated": 0, "tiktok_updated": 0}

    settings_resp = repo.session.get(
        repo._rest_url("agency_settings"),
        params={"select": "agency_id,niche_rules_json", "agency_id": f"eq.{agency_id}"},
        timeout=15,
    )
    if settings_resp.status_code >= 300 or not settings_resp.json():
        return {"ig_updated": 0, "tiktok_updated": 0}

    rules: Dict[str, Any] = settings_resp.json()[0].get("niche_rules_json") or {}
    ig_sync: Dict[str, Dict[str, str]] = rules.get("ig_sync") or {}
    tiktok_app: Dict[str, str] = rules.get("tiktok_app") or {}
    tiktok_sync: Dict[str, Dict[str, Any]] = dict(rules.get("tiktok_sync") or {})

    pubs_resp = repo.session.get(
        repo._rest_url("publications"),
        params={
            "select": "id,listing_id,post_url,channel,channel_niche,external_post_id",
            "agency_id": f"eq.{agency_id}",
            "status": "eq.PUBLISHED",
        },
        timeout=15,
    )
    if pubs_resp.status_code >= 300:
        return {"ig_updated": 0, "tiktok_updated": 0}
    pubs: List[Dict[str, Any]] = pubs_resp.json() or []

    now_iso = datetime.now(timezone.utc).isoformat()
    ig_updated = 0
    tt_updated = 0

    # 1. Instagram Reels sync
    if ig_sync:
        media_by_niche: Dict[str, List[Dict[str, Any]]] = {}
        for niche, cred in ig_sync.items():
            ig_uid = (cred or {}).get("ig_user_id")
            tok = (cred or {}).get("access_token")
            if not ig_uid or not tok:
                continue
            try:
                mr = requests.get(
                    f"{GRAPH_API_BASE}/{ig_uid}/media",
                    params={
                        "fields": "id,permalink,like_count,comments_count",
                        "limit": 25,
                        "access_token": tok,
                    },
                    timeout=12,
                )
                if mr.ok:
                    media_by_niche[niche] = mr.json().get("data") or []
            except Exception as exc:
                logger.warning("IG media fetch failed for %s: %s", niche, exc)

        all_ig_media = [m for items in media_by_niche.values() for m in items]
        for pub in pubs:
            if pub.get("channel") != "INSTAGRAM_REELS":
                continue
            niche_key = str(pub.get("channel_niche") or "GENERAL").upper()
            cred = ig_sync.get(niche_key) or ig_sync.get("GENERAL") or {}
            tok = cred.get("access_token")
            pool = media_by_niche.get(niche_key) or all_ig_media
            if not tok or not pool:
                continue
            sc = extract_ig_shortcode(pub.get("post_url"))
            matched = next(
                (
                    m
                    for m in pool
                    if (pub.get("external_post_id") and m.get("id") == pub.get("external_post_id"))
                    or (sc and f"/{sc}" in (m.get("permalink") or ""))
                ),
                None,
            )
            if not matched:
                continue

            views: Optional[int] = None
            likes = int(matched.get("like_count") or 0)
            comments = int(matched.get("comments_count") or 0)
            shares: Optional[int] = None
            saves: Optional[int] = None
            reach: Optional[int] = None
            avg_watch_sec: Optional[float] = None
            try:
                ir = requests.get(
                    f"{GRAPH_API_BASE}/{matched['id']}/insights",
                    params={
                        "metric": "ig_reels_avg_watch_time,saved,shares,reach,views,likes,comments",
                        "access_token": tok,
                    },
                    timeout=12,
                )
                if not ir.ok:
                    ir = requests.get(
                        f"{GRAPH_API_BASE}/{matched['id']}/insights",
                        params={"metric": "views,likes,comments,shares", "access_token": tok},
                        timeout=12,
                    )
                if ir.ok:
                    for item in ir.json().get("data") or []:
                        raw_val = ((item.get("values") or [{}])[0]).get("value") or 0
                        val = int(raw_val)
                        name = item.get("name")
                        if name == "views":
                            views = val
                        elif name == "likes":
                            likes = val
                        elif name == "comments":
                            comments = val
                        elif name == "shares":
                            shares = val
                        elif name == "saved":
                            saves = val
                        elif name == "reach":
                            reach = val
                        elif name == "ig_reels_avg_watch_time" and float(raw_val) > 0:
                            avg_watch_sec = round(float(raw_val) / 1000.0, 2)
            except Exception:
                pass

            patch_payload: Dict[str, Any] = {
                "external_post_id": matched["id"],
                "likes_count": likes,
                "comments_count": comments,
                "telemetry_status": "ACTIVE",
                "last_scraped_at": now_iso,
            }
            if views is not None:
                patch_payload["views_count"] = views
            if shares is not None:
                patch_payload["shares_count"] = shares
            if saves is not None:
                patch_payload["saves_count"] = saves
            if reach is not None:
                patch_payload["reach_count"] = reach
            if avg_watch_sec is not None:
                patch_payload["avg_watch_sec"] = avg_watch_sec

            patch = repo.session.patch(
                repo._rest_url("publications"),
                params={"id": f"eq.{pub['id']}", "agency_id": f"eq.{agency_id}"},
                json=patch_payload,
                timeout=12,
            )
            if patch.status_code < 300:
                ig_updated += 1

            if on_ig_comments and comments > 0:
                try:
                    cr = requests.get(
                        f"{GRAPH_API_BASE}/{matched['id']}/comments",
                        params={
                            "fields": "id,text,username,like_count,timestamp",
                            "limit": 50,
                            "access_token": tok,
                        },
                        timeout=12,
                    )
                    if cr.ok:
                        comm_items = cr.json().get("data") or []
                        if comm_items:
                            on_ig_comments(pub, comm_items)
                except Exception as exc:
                    logger.warning("IG comments fetch failed for %s: %s", matched["id"], exc)

        ig_account_insights: Dict[str, Any] = dict(rules.get("ig_account_insights") or {})
        ig_insights_dirty = False
        for niche, cred in ig_sync.items():
            ig_uid = (cred or {}).get("ig_user_id")
            tok = (cred or {}).get("access_token")
            if not ig_uid or not tok:
                continue
            summary = _fetch_ig_account_insights(ig_uid, tok)
            if summary:
                ig_account_insights[niche] = summary
                ig_insights_dirty = True
        if ig_insights_dirty:
            rules = {**rules, "ig_account_insights": ig_account_insights}
            _patch_niche_rules_key(repo, agency_id, "ig_account_insights", ig_account_insights, rules)

    # 2. TikTok Display API v2 sync (with auto-refresh)
    if tiktok_sync:
        rules_dirty = False
        videos_by_niche: Dict[str, List[Dict[str, Any]]] = {}
        now_dt = datetime.now(timezone.utc)

        for niche, cred in list(tiktok_sync.items()):
            tok = (cred or {}).get("access_token")
            if not tok:
                continue
            ref_tok = cred.get("refresh_token")
            exp_raw = cred.get("expires_at")
            needs_refresh = False
            if exp_raw:
                try:
                    exp_dt = datetime.fromisoformat(exp_raw.replace("Z", "+00:00"))
                    needs_refresh = (exp_dt - now_dt) < timedelta(minutes=5)
                except Exception:
                    needs_refresh = True

            if needs_refresh and ref_tok and tiktok_app.get("client_key") and tiktok_app.get("client_secret"):
                try:
                    rr = requests.post(
                        f"{TIKTOK_API_BASE}/oauth/token/",
                        data={
                            "client_key": tiktok_app["client_key"],
                            "client_secret": tiktok_app["client_secret"],
                            "grant_type": "refresh_token",
                            "refresh_token": ref_tok,
                        },
                        timeout=12,
                    )
                    rj = rr.json() if rr.ok else {}
                    if rj.get("access_token"):
                        tok = rj["access_token"]
                        tiktok_sync[niche] = {
                            **cred,
                            "access_token": tok,
                            "refresh_token": rj.get("refresh_token") or ref_tok,
                            "expires_at": (
                                now_dt + timedelta(seconds=max(60, int(rj.get("expires_in") or 86400)))
                            ).isoformat(),
                        }
                        rules_dirty = True
                except Exception as exc:
                    logger.warning("TikTok token refresh failed for %s: %s", niche, exc)

            try:
                if cred.get("business_access_token") and (cred.get("business_id") or cred.get("open_id")):
                    b_id = cred.get("business_id") or cred.get("open_id")
                    b_tok = cred["business_access_token"]
                    for fields_json in (
                        '["item_id","create_time","share_url","video_views","likes","comments","shares","favorites","reach","average_time_watched","full_video_watched_rate"]',
                        '["item_id","create_time","share_url","video_views","likes","comments","shares","favorites","reach"]',
                    ):
                        br = requests.get(
                            f"{TIKTOK_BUSINESS_API_BASE}/business/video/list/",
                            headers={"Access-Token": b_tok},
                            params={"business_id": b_id, "fields": fields_json, "max_count": 20},
                            timeout=12,
                        )
                        bj = br.json() if br.ok else {}
                        if br.ok and bj.get("code") == 0 and isinstance((bj.get("data") or {}).get("videos"), list):
                            videos_by_niche[niche] = [
                                {
                                    "id": v.get("item_id"),
                                    "view_count": v.get("video_views", 0),
                                    "like_count": v.get("likes", 0),
                                    "comment_count": v.get("comments", 0),
                                    "share_count": v.get("shares", 0),
                                    "saves_count": v.get("favorites"),
                                    "reach_count": v.get("reach"),
                                    "avg_watch_sec": round(float(v["average_time_watched"]), 2)
                                    if isinstance(v.get("average_time_watched"), (int, float))
                                    else None,
                                }
                                for v in bj["data"]["videos"]
                                if v.get("item_id")
                            ]
                            break
                if niche not in videos_by_niche:
                    vr = requests.post(
                        f"{TIKTOK_API_BASE}/video/list/?fields=id,create_time,title,share_url,like_count,comment_count,share_count,view_count",
                        headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"},
                        json={"max_count": 20},
                        timeout=12,
                    )
                    if vr.ok:
                        videos_by_niche[niche] = (vr.json().get("data") or {}).get("videos") or []
            except Exception as exc:
                logger.warning("TikTok video/list failed for %s: %s", niche, exc)

        if rules_dirty:
            rules = {**rules, "tiktok_sync": tiktok_sync}
            _patch_niche_rules_key(repo, agency_id, "tiktok_sync", tiktok_sync, rules)

        all_tt_videos = [v for items in videos_by_niche.values() for v in items]
        for pub in pubs:
            if pub.get("channel") != "TIKTOK":
                continue
            niche_key = str(pub.get("channel_niche") or "GENERAL").upper()
            pool = videos_by_niche.get(niche_key) or all_tt_videos
            if not pool:
                continue
            vid_id = pub.get("external_post_id") or extract_tiktok_video_id(pub.get("post_url"))
            matched = next((v for v in pool if vid_id and v.get("id") == vid_id), None)
            if not matched:
                continue

            patch_json: Dict[str, Any] = {
                "external_post_id": matched["id"],
                "views_count": int(matched.get("view_count") or 0),
                "likes_count": int(matched.get("like_count") or 0),
                "comments_count": int(matched.get("comment_count") or 0),
                "shares_count": int(matched.get("share_count") or 0),
                "telemetry_status": "ACTIVE",
                "last_scraped_at": now_iso,
            }
            if matched.get("saves_count") is not None:
                patch_json["saves_count"] = int(matched["saves_count"])
            if matched.get("reach_count") is not None:
                patch_json["reach_count"] = int(matched["reach_count"])
            if matched.get("avg_watch_sec") is not None:
                patch_json["avg_watch_sec"] = float(matched["avg_watch_sec"])

            patch = repo.session.patch(
                repo._rest_url("publications"),
                params={"id": f"eq.{pub['id']}", "agency_id": f"eq.{agency_id}"},
                json=patch_json,
                timeout=12,
            )
            if patch.status_code < 300:
                tt_updated += 1

    return {"ig_updated": ig_updated, "tiktok_updated": tt_updated}
