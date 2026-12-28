#!/usr/bin/env python3
"""Bereitet alles fuer `npm run dist` vor: Icon, Startbestand, Python-Laufzeit."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run(script: str, *args: str) -> None:
    res = subprocess.run([sys.executable, str(HERE / script), *args])
    if res.returncode != 0:
        raise SystemExit(f"{script} fehlgeschlagen (Code {res.returncode})")


def main() -> int:
    run("make_icon.py")
    run("make_seed.py")
    run("prepare_runtime.py", *sys.argv[1:])
    return 0


if __name__ == "__main__":
    sys.exit(main())
