"""Browser test of the home page "See a sample wallet" button (TM3), against the offline preview server
(apps/api/src/web/preview.ts) or a running deploy when PEGANG_BASE_URL is set.

Chromium desktop 1440, WebKit iPhone 13 (390 x 844) and WebKit at 320 px, EN and BM. On the iPhone 13 run the button must sit
inside the first 844 px. Clicking it must open /w/<sample wallet from /api/meta> and show at least one position card. Fails on
console errors or horizontal overflow before or after the click. Screenshots (before and after the click) go to the directory
given as the first argument.

Usage (host): ujian-pelayar.sh python3 e2e/home_sample.py [out-dir]  (default: $AUTOPILOT_BUKTI_DIR, else ./shots)
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_shots import start_preview  # noqa: E402

OVERFLOW_JS = "document.documentElement.scrollWidth - document.documentElement.clientWidth"


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    live = os.environ.get("PEGANG_BASE_URL")
    server = None
    fails: list[str] = []
    try:
        if live:
            base = live.rstrip("/")
        else:
            server, base = start_preview()
        with sync_playwright() as p:
            req = p.request.new_context(extra_http_headers={"x-pegang-measure": "1"})
            sample = req.get(f"{base}/api/meta").json().get("sampleWallet")
            req.dispose()
            if not sample:
                print("no sampleWallet in /api/meta")
                return 1
            runs = [
                ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
                ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
                ("webkit-320", p.webkit, {**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}}),
            ]
            for name, engine, opts in runs:
                browser = engine.launch()
                for lang in ("en", "ms"):
                    ctx = browser.new_context(**opts, extra_http_headers={"x-pegang-measure": "1"})
                    page = ctx.new_page()
                    errors: list[str] = []
                    page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                    page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                    tag = f"{name}/{lang}"
                    page.goto(f"{base}/?lang={lang}", wait_until="networkidle")
                    button = page.locator("a.btn-line")
                    button.wait_for(timeout=20000)
                    box = button.bounding_box()
                    if name == "webkit-iphone13" and (box is None or box["y"] + box["height"] > 844):
                        fails.append(f"{tag}: sample button below the first 844 px ({box})")
                    if box is None or box["height"] < 44:
                        fails.append(f"{tag}: sample button under 44 px tall ({box})")
                    if page.evaluate(OVERFLOW_JS) > 0:
                        fails.append(f"{tag}: horizontal overflow on /")
                    page.screenshot(path=str(out / f"home-sample-before-{name}-{lang}.png"), full_page=False)
                    button.click()
                    page.wait_for_url(f"**/w/{sample}*", timeout=15000)
                    page.locator("main article.cert").first.wait_for(timeout=60000)
                    if page.evaluate(OVERFLOW_JS) > 0:
                        fails.append(f"{tag}: horizontal overflow on /w/")
                    page.screenshot(path=str(out / f"home-sample-after-{name}-{lang}.png"), full_page=False)
                    if errors:
                        fails.append(f"{tag}: console errors {errors[:3]}")
                    ctx.close()
                browser.close()
    finally:
        if server:
            server.terminate()
            server.wait(timeout=10)
    print("\n".join(fails) if fails else "home sample ok")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
