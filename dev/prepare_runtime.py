#!/usr/bin/env python3
"""Legt die mitgelieferte Python-Laufzeit unter build/python-<arch> an.

Laedt die offizielle "embeddable" Distribution von python.org und entpackt das
passende Pillow-Rad (amd64 oder arm64). Damit braucht der Rechner des Nutzers kein
installiertes Python - die Desktop-App bringt ihre eigene Laufzeit mit
(nur Standardbibliothek + Pillow).

    python dev/prepare_runtime.py                  # amd64 (Standard)
    python dev/prepare_runtime.py --arch arm64     # Windows on ARM
    python dev/prepare_runtime.py --force          # neu laden
"""
from __future__ import annotations

import argparse
import io
import json
import platform
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"

PY_VERSION = "3.14.11"
PY_TAG = "314"
PILLOW_MIN = "13.0.0"
UA = "LP-Bibliothek-Desktop-Builder/1.0"

# arch -> (Distribution auf python.org, Plattform-Kennung der Pillow-Raeder)
ARCHES = {
    "amd64": {"py": "amd64", "wheel": "win_amd64"},
    "arm64": {"py": "arm64", "wheel": "win_arm64"},
}


def host_arch() -> str:
    return "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "amd64"


def target_dir(arch: str) -> Path:
    return BUILD / f"python-{arch}"


def marker_file(arch: str) -> Path:
    return target_dir(arch) / ".runtime.json"


def fetch(url: str, timeout: int = 180) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def pillow_wheel_url(arch: str) -> tuple[str, str]:
    """Neueste Pillow-Version und passendes cp314-Rad fuer die Architektur holen."""
    data = json.loads(fetch("https://pypi.org/pypi/Pillow/json", timeout=60))
    version = data["info"]["version"]
    platform_tag = ARCHES[arch]["wheel"]
    for f in data["urls"]:
        name = f["filename"]
        if name.endswith(".whl") and f"cp{PY_TAG}-cp{PY_TAG}-" in name and platform_tag in name:
            return version, f["url"]
    raise SystemExit(f"Kein Pillow-Rad fuer cp{PY_TAG} {platform_tag} gefunden.")


def current_marker(arch: str) -> dict:
    try:
        return json.loads(marker_file(arch).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def patch_pth(arch: str) -> None:
    """Lib/site-packages in die _pth-Datei der Embeddable-Distribution eintragen und
    fruehere App-Laufzeit-Eintraege (absolute Pfade aus Entwicklungs-/Testlaeufen) entfernen."""
    target = target_dir(arch)
    pth = next(target.glob("python*._pth"), None)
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


def self_check(arch: str) -> str:
    """Kurzer Laufzeittest - nur auf der eigenen Architektur ausfuehrbar."""
    exe = target_dir(arch) / "python.exe"
    if arch != host_arch():
        print(f"  Selbsttest uebersprungen: {arch}-Laufzeit laeuft nicht auf {host_arch()}-Rechner.")
        return f"nicht getestet (host {host_arch()})"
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
    ap.add_argument("--arch", choices=sorted(ARCHES), default="amd64", help="Zielarchitektur (Standard: amd64)")
    ap.add_argument("--force", action="store_true", help="neu herunterladen")
    args = ap.parse_args()
    arch = args.arch

    target = target_dir(arch)
    marker = current_marker(arch)
    if not args.force and marker.get("python") == PY_VERSION and marker.get("arch") == arch and (target / "python.exe").exists():
        patch_pth(arch)
        print(f"Laufzeit {arch} vorhanden: Python {marker.get('python')} · Pillow {marker.get('pillow')}")
        return 0

    pillow_version, pillow_url = pillow_wheel_url(arch)
    py_url = f"https://www.python.org/ftp/python/{PY_VERSION}/python-{PY_VERSION}-embed-{ARCHES[arch]['py']}.zip"
    print(f"Python {PY_VERSION} ({arch}) + Pillow {pillow_version} nach {target} laden …")

    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)

    print(f"  Lade {py_url}")
    with zipfile.ZipFile(io.BytesIO(fetch(py_url))) as zf:
        zf.extractall(target)

    print(f"  Lade {pillow_url.rsplit('/', 1)[-1]}")
    site = target / "Lib" / "site-packages"
    site.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(fetch(pillow_url))) as zf:
        zf.extractall(site)

    patch_pth(arch)
    found = self_check(arch)
    marker_file(arch).write_text(json.dumps({
        "arch": arch,
        "python": PY_VERSION,
        "pillow": pillow_version,
        "check": found,
    }, indent=2), encoding="utf-8")
    size = sum(p.stat().st_size for p in target.rglob("*") if p.is_file())
    print(f"Fertig ({arch}): {found} · {size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
