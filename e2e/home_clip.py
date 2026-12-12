"""Home page demo clip on the live site (H6): the video element plays in WebKit iPhone 13 and Chromium desktop, without console
errors, and the page does not scroll sideways at 320 px. Writes one screenshot per browser to the folder given as argv[1].
Usage (host): PEGANG_BASE_URL=https://pegang.sasateguh.com ujian-pelayar.sh python3 e2e/home_clip.py <out-dir>
GET only: every other request method is aborted. Requests to the site carry x-pegang-measure: 1 (never counted as use).
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("PEGANG_BASE_URL", "https://pegang.sasateguh.com").rstrip("/")
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "e2e-out")
OUT.mkdir(parents=True, exist_ok=True)
PLAY = """async () => { const v = document.querySelector('.home-clip video'); if (!v) return {found: false};
  v.scrollIntoView({block: 'center'}); v.muted = true;
  try { await v.play(); } catch (e) { return {found: true, error: String(e)}; }
  await new Promise(r => setTimeout(r, 2500));
  return {found: true, time: v.currentTime, duration: v.duration, ready: v.readyState, w: v.videoWidth, h: v.videoHeight, paused: v.paused}; }"""
WIDE = "() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})"

results, failed = {}, False
with sync_playwright() as p:
    runs = [("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])), ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 900}}),
            ("webkit-320", p.webkit, {"viewport": {"width": 320, "height": 640}, "is_mobile": True, "has_touch": True})]
    for name, engine, opts in runs:
        b = engine.launch()
        ctx = b.new_context(**opts, locale="en-US")
        ctx.route("**/*", lambda r: r.abort() if r.request.method not in ("GET", "HEAD") else r.continue_(
            headers={**r.request.headers, "x-pegang-measure": "1"}) if r.request.url.startswith(BASE + "/") else r.continue_())
        pg = ctx.new_page()
        errors: list[str] = []
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(BASE + "/", wait_until="networkidle")
        r = pg.evaluate(PLAY) if not name.endswith("320") else {"found": True, "skipped": "layout only"}
        r["overflow"] = pg.evaluate(WIDE)
        r["errors"] = errors
        pg.screenshot(path=str(OUT / f"home-clip-{name}.png"))
        ok = r.get("found") and not errors and r["overflow"]["sw"] <= r["overflow"]["cw"] and (
            "skipped" in r or (r.get("time", 0) > 0.5 and r.get("w") == 1280 and not r.get("paused")))
        failed |= not ok
        results[name] = {"ok": bool(ok), **r}
        b.close()
print(json.dumps(results, indent=1))
sys.exit(1 if failed else 0)
