"""Capture the real home page media from a running Pegang (ADR 0026).

For each UI language: the wallet page of content/media/home.json `wallet` in WebKit iPhone 13 (one viewport, as a phone shows
it) and the site link preview card (the image a shared Pegang link shows). Both are converted to WebP with ffmpeg and written to
apps/web/src/media/, where Vite gives them hashed file names. The manifest records the capture time and the base URL. Fails when
a page does not load, a file is over max_kb, or ffmpeg is missing.

Usage (host): ujian-pelayar.sh python3 scripts/media/home-media.py [base_url]   (default: limits.json web.public_url)
"""
import json
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent.parent
MANIFEST = REPO / "content/media/home.json"
OUT = REPO / "apps/web/src/media"
LANGS = ("en", "ms")


def webp(src: Path, dst: Path, width: int, quality: int) -> None:
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-vf", f"scale={width}:-2:flags=lanczos", "-c:v", "libwebp", "-quality", str(quality), str(dst)], check=True)


def main() -> int:
    limits = json.loads((REPO / "config/limits.json").read_text())
    base = (sys.argv[1] if len(sys.argv) > 1 else limits["web"]["public_url"]).rstrip("/")
    manifest = json.loads(MANIFEST.read_text())
    wallet, max_kb = manifest["wallet"], manifest["max_kb"]
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        browser = p.webkit.launch()
        # The whole 390 x 844 screen (the device preset viewport leaves out the browser bars), matching the SVG phone screen.
        ctx = browser.new_context(**{**p.devices["iPhone 13"], "viewport": {"width": 390, "height": 844}})
        page = ctx.new_page()
        for lang in LANGS:
            page.goto(f"{base}/w/{wallet}?lang={lang}", wait_until="networkidle")
            page.wait_for_selector(".cards .cert", timeout=30000)
            raw = Path(tmp) / f"wallet-{lang}.png"
            page.screenshot(path=str(raw))
            webp(raw, OUT / f"wallet-{lang}.webp", 780, 82)
            card = Path(tmp) / f"card-{lang}.png"
            res = ctx.request.get(f"{base}{limits['web']['og']['image_path']}?lang={lang}")
            if not res.ok:
                raise SystemExit(f"FAIL site card {lang}: HTTP {res.status}")
            card.write_bytes(res.body())
            webp(card, OUT / f"card-{lang}.webp", 1200, 85)
        browser.close()
    for f in sorted(OUT.glob("*.webp")):
        kb = f.stat().st_size / 1024
        print(f"{f.name} {kb:.0f} KB")
        if kb > max_kb:
            print(f"FAIL {f.name} is over {max_kb} KB", file=sys.stderr)
            return 1
    manifest["captured"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest["base_url"] = base
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
