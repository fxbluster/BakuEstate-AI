"""Windows custom URI handler (`bakuestate-open://`) to open TikTok/Meta URLs in a specific Brave profile."""

import subprocess
import sys
from urllib.parse import parse_qs, urlparse

BRAVE_EXE = r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
ALLOWED_PROFILES = {"Default", "Profile 3", "Profile 4"}
ALLOWED_HOSTS = {
    "www.tiktok.com",
    "tiktok.com",
    "business.facebook.com",
    "www.instagram.com",
    "instagram.com",
}


def resolve_launch_args(raw_uri: str) -> tuple[str, list[str]] | None:
    parsed = urlparse(raw_uri.strip())
    if parsed.scheme != "bakuestate-open":
        return None
    qs = parse_qs(parsed.query)
    profile = (qs.get("profile") or [""])[0].strip()
    if profile not in ALLOWED_PROFILES:
        return None
    urls: list[str] = []
    for key in ("url", "url2"):
        candidate = (qs.get(key) or [""])[0].strip()
        if not candidate:
            continue
        target_parsed = urlparse(candidate)
        if target_parsed.scheme != "https" or (target_parsed.hostname or "").lower() not in ALLOWED_HOSTS:
            return None
        urls.append(candidate)
    if not urls:
        return None
    return profile, urls


def main() -> int:
    if len(sys.argv) < 2:
        return 1
    resolved = resolve_launch_args(sys.argv[1])
    if not resolved:
        return 1
    profile, target_urls = resolved
    subprocess.Popen(
        [BRAVE_EXE, f"--profile-directory={profile}", *target_urls],
        close_fds=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
