"""Windowless startup launcher for BakuEstate-AI Residential Preflight Worker."""

import os
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
os.chdir(REPO_ROOT)
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

log_dir = REPO_ROOT / "data" / "logs"
log_dir.mkdir(parents=True, exist_ok=True)
log_file = open(log_dir / "preflight_worker.log", "a", encoding="utf-8", buffering=1)
sys.stdout = log_file
sys.stderr = log_file

env_file = REPO_ROOT / ".env.preflight"
if env_file.exists():
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, val = line.split("=", 1)
            os.environ[key.strip()] = val.strip()

from src.worker.local_worker import main  # noqa: E402

if __name__ == "__main__":
    sys.argv = ["src.worker.local_worker", "--preflight-only"]
    main()
