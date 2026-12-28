#!/usr/bin/env python3
"""Legt die mitgelieferte Python-Laufzeit unter build/python an.

Laedt die offizielle "embeddable" Distribution von python.org und entpackt das
Pillow-Rad. Damit braucht der Rechner des Nutzers kein installiertes Python -
die Desktop-App bringt ihre eigene Laufzeit mit (nur Standardbibliothek + Pillow).

    python dev/prepare_runtime.py            # anlegen, wenn noetig
    python dev/prepare_runtime.py --force    # neu laden
"""
from __future__ import annotations

import argparse
import io
import json
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
TARGET = BUILD / "python"
MARKER = TARGET / ".runtime.json"

PY_VERSION = "3.14.11"
PY_TAG = "314"
PY_URL = f"https://www.python.org/ftp/python/{PY_VERSION}/python-{PY_VERSION}-embed-amd64.zip"
PILLOW_MIN = "13.0.0"
UA = "LP-Bibliothek-Desktop-Builder/1.0"


def fetch(url: str, timeout: int = 180) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def pillow_wheel_url() -> tuple[str, str]:
    """Neueste Pillow-Version und passendes cp314-win_amd64-Rad von PyPI holen."""
    data = json.loads(fetch("https://pypi.org/pypi/Pillow/json", timeout=60))
    version = data["info"]["version"]
    for f in data["urls"]:
        name = f["filename"]
        if name.endswith(".whl") and f"cp{PY_TAG}-cp{PY_TAG}-" in name and "win_amd64" in name:
            return version, f["url"]
    raise SystemExit(f"Kein Pillow-Rad fuer cp{PY_TAG} win_amd64 gefunden.")


def current_marker() -> dict:
    try:
        return json.loads(MARKER.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def patch_pth() -> None:
    """Lib/site-packages in die _pth-Datei der Embeddable-Distribution eintragen und
    fruehere App-Laufzeit-Eintraege (absolute Pfade aus Entwicklungs-/Testlaeufen) entfernen."""
    pth = next(TARGET.glob("python*._pth"), None)
    if pth is None:
        raise SystemExit("Keine python*._pth in der Laufzeit gefunden.")
    lines = pth.read_text(encoding="utf-8").splitlines()
    kept = []
    for line in lines:
        text = line.strip()
        if text and not text.startswith("#") and (":" in text or text.startswith(("\\\\", "/"))):
            continue   # absolute Pfade (ensurePth haengt sie zur Laufzeit an)
        kept.append(line)
    lines = kept
    entry = "Lib\\site-packages"
    if not any(l.strip().lower() in (entry.lower(), "lib/site-packages") for l in lines):
        lines.append(entry)
    pth.write_text("\n".join(lines) + "\n", encoding="utf-8")


def self_check() -> str:
    exe = TARGET / "python.exe"
    code = (
        "import sys, ssl, urllib.request, json, zipfile;"
        "import PIL;"
        "print(sys.version.split()[0], PIL.__version__)"
    )
    res = subprocess.run([str(exe), "-c", code], capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        raise SystemExit("Laufzeit-Selbsttest fehlgeschlagen:\n" + res.stdout + res.stderr)
    return res.stdout.strip()


def main() -> int:
    ap = argparse.ArgumentParser(description="Python-Laufzeit fuer die Desktop-App vorbereiten")
    ap.add_argument("--force", action="store_true", help="neu herunterladen")
    args = ap.parse_args()

    marker = current_marker()
    if not args.force and marker.get("python") == PY_VERSION and (TARGET / "python.exe").exists():
        patch_pth()
        print(f"Laufzeit vorhanden: Python {marker.get('python')} · Pillow {marker.get('pillow')}")
        return 0

    pillow_version, pillow_url = pillow_wheel_url()
    print(f"Python {PY_VERSION} + Pillow {pillow_version} nach {TARGET} laden …")

    if TARGET.exists():
        shutil.rmtree(TARGET)
    TARGET.mkdir(parents=True)

    print(f"  Lade {PY_URL}")
    with zipfile.ZipFile(io.BytesIO(fetch(PY_URL))) as zf:
        zf.extractall(TARGET)

    print(f"  Lade {pillow_url.rsplit('/', 1)[-1]}")
    site = TARGET / "Lib" / "site-packages"
    site.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(fetch(pillow_url))) as zf:
        zf.extractall(site)

    patch_pth()
    found = self_check()
    MARKER.write_text(json.dumps({
        "python": PY_VERSION,
        "pillow": pillow_version,
        "check": found,
    }, indent=2), encoding="utf-8")
    size = sum(p.stat().st_size for p in TARGET.rglob("*") if p.is_file())
    print(f"Fertig: {found} · {size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
