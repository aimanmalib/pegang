"""Capture the REAL live app into work/aset/*.png + kotak.json (CSS px boxes used by the stage for typing and cursor targets).

GET requests only: every other method is aborted, so recording cannot write to production. The wallet is the public holder address
already used by e2e/web_shots.py; the app shows it shortened. Desktop = Chromium 1440x810 at 2x pixels (punch-in stays sharp).
Usage (host): ujian-pelayar.sh python3 scripts/video/tangkap.py [base-url]
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ASET = Path(__file__).parent / "work" / "aset"
ASET.mkdir(parents=True, exist_ok=True)
BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://pegang.sasateguh.com").rstrip("/")
WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70"
PAGES = {
    "home": "/",
    "wallet": f"/w/{WALLET}",
    "token": "/t/NVDAc",
    "docs": "/docs",
}
BOXES = {
    "home": {"input": "form.lookup input", "button": "form.lookup button"},
}
kotak: dict = {"addr": WALLET}


def box(pg, sel):
    b = pg.locator(sel).first.bounding_box()
    return None if b is None else {"x": b["x"], "y": b["y"], "w": b["width"], "h": b["height"]}


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=2, locale="en-US")
    ctx.route("**/*", lambda r: r.continue_() if r.request.method in ("GET", "HEAD") else r.abort())
    pg = ctx.new_page()
    errors: list[str] = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    for name, path in PAGES.items():
        pg.goto(BASE + path, wait_until="networkidle")
        pg.evaluate("document.fonts.ready")
        pg.screenshot(path=ASET / f"{name}.png", full_page=True)
        kotak[name] = {"h": pg.evaluate("document.documentElement.scrollHeight")}
        for key, sel in BOXES.get(name, {}).items():
            kotak[name][key] = box(pg, sel)
        print(name, kotak[name]["h"], pg.title())
    sk = ctx.new_page()
    sk.goto(BASE + "/skill.md", wait_until="networkidle")
    skill = sk.inner_text("body")
    symbols = [t["symbol"] for t in json.loads(sk.request.get(BASE + "/v1/tokens").text())]
    (ASET / "symbols.js").write_text(f"const SYMBOLS={json.dumps(symbols)};const SKILL={json.dumps(skill)};")
    b.close()

(ASET / "kotak.json").write_text(json.dumps(kotak, indent=1))
for e in errors:
    print("console error:", e)
sys.exit(1 if errors else 0)
