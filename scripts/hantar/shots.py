"""Submission images for evidence/submission/: the logo rendered to 512 px PNG, five 1920x1080 screenshots of the live site
(Chromium), and the wallet page on an iPhone 13 (WebKit, 390 px viewport at 3x).

Usage (host): ujian-pelayar.sh python3 scripts/hantar/shots.py [base-url]   (default https://pegang.sasateguh.com)
The wallet is a public holder address already used by e2e/web_shots.py; the app shows it shortened.
Requests to the site carry x-pegang-measure: 1, so taking these images is never counted as use (/stats usage).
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
PHONE = [("06-wallet-iphone13.png", f"/w/{WALLET}")]


def measured(ctx):
    """Mark same-origin requests as measurement traffic; other hosts get no extra header (no CORS preflight)."""
    ctx.route(BASE + "/**", lambda r: r.continue_(headers={**r.request.headers, "x-pegang-measure": "1"}))
    return ctx


def capture(page, errors: list[str], shots: list[tuple[str, str]]) -> None:
    page.on("console", lambda m: errors.append(f"{page.url}: {m.text}") if m.type == "error" else None)
    for name, path in shots:
        page.goto(BASE + path, wait_until="networkidle")
        page.evaluate("document.fonts.ready")
        page.screenshot(path=str(IMG / name))
        print(name, page.title())


def main() -> int:
    errors: list[str] = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        logo = b.new_page(viewport={"width": 512, "height": 512})
        logo.set_content(f"<html><body style='margin:0'>{(IMG / 'logo.svg').read_text()}</body></html>")
        logo.locator("svg").screenshot(path=str(IMG / "logo-512.png"), omit_background=True)
        ctx = b.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=4 / 3, locale="en-US")
        capture(measured(ctx).new_page(), errors, PAGES)
        b.close()
        w = p.webkit.launch()
        capture(measured(w.new_context(**p.devices["iPhone 13"], locale="en-US")).new_page(), errors, PHONE)
        w.close()
    for e in errors:
        print("console error:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
