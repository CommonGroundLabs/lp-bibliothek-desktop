#!/usr/bin/env python3
"""Erzeugt build/icon.ico (+ assets/icon.png) aus assets/icon-source.png."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "icon-source.png"
ICO = ROOT / "build" / "icon.ico"
PNG = ROOT / "assets" / "icon.png"


def main() -> int:
    try:
        from PIL import Image
    except ImportError:
        print("Pillow wird fuer das Icon gebraucht (python -m pip install Pillow) - nutze vorhandenes Icon.")
        return 0 if ICO.exists() else 2
    if not SRC.exists():
        print(f"Fehlt: {SRC}")
        return 2
    im = Image.open(SRC).convert("RGBA")
    im = im.resize((512, 512), Image.LANCZOS)
    PNG.parent.mkdir(parents=True, exist_ok=True)
    im.save(PNG)
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ICO.parent.mkdir(parents=True, exist_ok=True)
    im.save(ICO, format="ICO", sizes=sizes)
    print(f"Icon: {ICO} ({ICO.stat().st_size / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
