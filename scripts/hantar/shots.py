"""Submission images for evidence/submission/: the logo rendered to 512 px PNG, and five 1920x1080 screenshots of the live site.

Usage (host): ujian-pelayar.sh python3 scripts/hantar/shots.py [base-url]   (default https://pegang.sasateguh.com)
The wallet is a public holder address already used by e2e/web_shots.py; the app shows it shortened.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent.parent
IMG = REPO / "evidence" / "submission"
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://pegang.sasateguh.com").rstrip("/")
WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70"
PAGES = [
    ("01-home.png", "/"),
    ("02-wallet.png", f"/w/{WALLET}"),
    ("03-token.png", "/t/NVDAc"),
    ("04-feed.png", "/feed"),
    ("05-docs.png", "/docs"),
]


def main() -> int:
    errors: list[str] = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        logo = b.new_page(viewport={"width": 512, "height": 512})
        logo.set_content(f"<html><body style='margin:0'>{(IMG / 'logo.svg').read_text()}</body></html>")
        logo.locator("svg").screenshot(path=str(IMG / "logo-512.png"), omit_background=True)
        ctx = b.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=4 / 3, locale="en-US")
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"{page.url}: {m.text}") if m.type == "error" else None)
        for name, path in PAGES:
            page.goto(BASE + path, wait_until="networkidle")
            page.evaluate("document.fonts.ready")
            page.screenshot(path=str(IMG / name))
            print(name, page.title())
        b.close()
    for e in errors:
        print("console error:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
