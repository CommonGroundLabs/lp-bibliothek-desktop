#!/usr/bin/env python3
"""Stellt den Startbestand (nur Code, keine Sammlungsdaten) unter build/seed zusammen.

Dieser Ordner wird spaeter als extraResource mit ausgeliefert und beim ersten Start
in den Bibliotheksordner des Nutzers kopiert (z. B. %APPDATA%/LP Bibliothek/bibliothek).
Sammlung, Cover, .env, Logs und Zugangsdaten gehoeren nie in den Startbestand.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "lp-bibliothek"
DEST = ROOT / "build" / "seed"

TOP_FILES = [
    "app_server.py", "spotify.py", "sync.py", "sync_previews.py", "sync_gaps.py",
    "sync_trivia.py", "update.py", "setup.py", "requirements.txt", "VERSION",
    "start.cmd", "sync.cmd", "update.cmd", "setup.cmd", "start_lan.cmd",
    ".env.example", "README.md", "LICENSE",
]
TOP_DIRS = ["dev"]

# Im web/-Ordner liegt Code neben Daten: nur die Code-Dateien mitnehmen.
WEB_FILES = [
    "index.html", "style.css", "app.js", "discogs.js", "favicon.png",
    "apple-touch-icon.png",
]
WEB_DIRS = ["vendor", "fonts"]


def main() -> int:
    if not (SRC / "app_server.py").exists():
        print(f"Fehlt: {SRC} - zuerst `git submodule update --init` ausfuehren.")
        return 2
    if DEST.exists():
        shutil.rmtree(DEST)
    DEST.mkdir(parents=True)

    copied = 0
    for name in TOP_FILES:
        f = SRC / name
        if f.exists():
            shutil.copy2(f, DEST / name)
            copied += 1
    for name in TOP_DIRS:
        d = SRC / name
        if d.is_dir():
            shutil.copytree(d, DEST / name, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            copied += 1

    web_src = SRC / "web"
    web_dst = DEST / "web"
    web_dst.mkdir()
    for name in WEB_FILES:
        f = web_src / name
        if f.exists():
            shutil.copy2(f, web_dst / name)
            copied += 1
    for name in WEB_DIRS:
        d = web_src / name
        if d.is_dir():
            shutil.copytree(d, web_dst / name)
            copied += 1

    size = sum(p.stat().st_size for p in DEST.rglob("*") if p.is_file())
    version = (SRC / "VERSION").read_text(encoding="utf-8").strip() if (SRC / "VERSION").exists() else "?"
    print(f"Startbestand: {copied} Eintraege · Seite {version} · {size / 1e6:.1f} MB -> {DEST}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
