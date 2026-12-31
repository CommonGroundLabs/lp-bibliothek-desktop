#!/usr/bin/env python3
"""Bereitet alles fuer `npm run dist` vor: Icon, Startbestand, Python-Laufzeit.

Die Laufzeit der gewaehlten Architektur (build/python-<arch>) wird zusaetzlich nach
build/python kopiert; electron-builder packt immer diesen Staging-Ordner ein.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ARCHES = ("amd64", "arm64")


def run(script: str, *args: str) -> None:
    res = subprocess.run([sys.executable, str(HERE / script), *args])
    if res.returncode != 0:
        raise SystemExit(f"{script} fehlgeschlagen (Code {res.returncode})")


def main() -> int:
    ap = argparse.ArgumentParser(description="Build-Vorbereitung")
    ap.add_argument("--arch", choices=ARCHES, default="amd64", help="Zielarchitektur (Standard: amd64)")
    ap.add_argument("--force", action="store_true", help="Python-Laufzeit neu laden")
    args = ap.parse_args()

    run("make_icon.py")
    run("make_seed.py")
    run("prepare_runtime.py", "--arch", args.arch, *(["--force"] if args.force else []))

    src = ROOT / "build" / f"python-{args.arch}"
    stage = ROOT / "build" / "python"
    if stage.exists():
        shutil.rmtree(stage)
    shutil.copytree(src, stage)
    size = sum(p.stat().st_size for p in stage.rglob("*") if p.is_file())
    print(f"Laufzeit fuer electron-builder bereitgestellt: {args.arch} ({size / 1e6:.1f} MB) -> {stage}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
