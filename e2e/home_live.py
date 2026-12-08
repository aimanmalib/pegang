"""Browser test of the home page first screen (JR4): the agent proof card and the latest notices strip read from /feed.json.
Runs against the offline preview server (apps/api/src/web/preview.ts) or a running deploy when PEGANG_BASE_URL is set.

Chromium desktop 1440, WebKit iPhone 13 (390 x 844) and WebKit at 320 px, EN and BM:
- the strip lists min(liveStrip.count, notices in /feed.json) rows, each linking to /n/<id>; on the iPhone 13 run the proof card
  (when /api/stats has one) and the second real notice row both end inside the first 844 px;
- while /feed.json is held back, the placeholder rows keep the space: the phone figure below does not move when the list arrives
  (/api/meta is answered with count = notices available, so a full list fills the reserved height);
- with every notice on chain (the feed served with a tx on each), rows keep the placeholder height, the explorer link is at
  least 44 px and on the iPhone 13 the second row still ends inside the first 844 px;
- with /feed.json blocked (route abort) the error message and a "Try again" button of at least 44 px show;
- no horizontal overflow and no console errors (the blocked run ignores the failed request line it causes).
Screenshots go to the directory given as the first argument.

Usage (host): ujian-pelayar.sh python3 e2e/home_live.py [out-dir]  (default: $AUTOPILOT_BUKTI_DIR, else ./shots)
"""
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_shots import start_preview  # noqa: E402

OVERFLOW_JS = "document.documentElement.scrollWidth - document.documentElement.clientWidth"
HEADERS = {"x-pegang-measure": "1"}
FIRST_SCREEN = 844  # iPhone 13 screen height in CSS px (Playwright's viewport is the 664 px below the browser chrome)


# Height of one placeholder row: the CSS row height (--live-row-h) in px.
ROW_H_JS = "parseFloat(getComputedStyle(document.querySelector('.live')).getPropertyValue('--live-row-h')) * parseFloat(getComputedStyle(document.documentElement).fontSize)"


def with_tx(items: list) -> dict:
    """The feed with every notice (grouped ones too) marked as recorded on Base Sepolia, for the on-chain row check."""

    def mark(n: dict) -> dict:
        return {**n, "tx": "https://base-sepolia.blockscout.com/tx/0x" + "ab" * 32, "network": "base-sepolia"}

    out = []
    for i in items:
        pg = i["_pegang"]
        if "group" in pg:
            pg = {**pg, "group": {**pg["group"], "notices": [mark(n) for n in pg["group"]["notices"]]}}
        else:
            pg = mark(pg)
        out.append({**i, "_pegang": pg})
    return {"items": out}


def hold(waiting: list):
    """Route handler that keeps each request unanswered until the test continues it (no sleep in the event loop)."""

    def handler(route):
        waiting.append(route)

    return handler


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    live = os.environ.get("PEGANG_BASE_URL")
    server = None
    fails: list[str] = []
    try:
        base = live.rstrip("/") if live else None
        if not base:
            server, base = start_preview()
        with sync_playwright() as p:
            req = p.request.new_context(extra_http_headers=HEADERS)
            for _ in range(60):
                try:
                    meta = req.get(f"{base}/api/meta").json()
                    break
                except Exception:
                    time.sleep(1)
            strip = meta.get("liveStrip")
            items = req.get(f"{base}/feed.json").json().get("items", [])
            has_proof = bool(req.get(f"{base}/api/stats").json().get("proof"))
            req.dispose()
            if not strip:
                print("no liveStrip in /api/meta")
                return 1
            on_chain = with_tx(items)
            total = sum(len(i["_pegang"]["group"]["notices"]) if "group" in i["_pegang"] else 1 for i in items)
            want = min(strip["count"], total)
            runs = [
                ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
                ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
                ("webkit-320", p.webkit, {**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}}),
            ]
            for name, engine, opts in runs:
                browser = engine.launch()
                for lang in ("en", "ms"):
                    tag = f"{name}/{lang}"
                    ctx = browser.new_context(**opts, extra_http_headers=HEADERS)
                    page = ctx.new_page()
                    errors: list[str] = []
                    page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                    page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                    waiting: list = []
                    page.route("**/feed.json", hold(waiting))
                    # With fewer notices than liveStrip.count the reserved height hides a row taller than its placeholder:
                    # ask for exactly the notices available so the list fills the reserved space.
                    page.route("**/api/meta", lambda r: r.fulfill(json={**meta, "liveStrip": {**strip, "count": want}}))
                    page.goto(f"{base}/?lang={lang}", wait_until="domcontentloaded")
                    page.locator(".live-skel").first.wait_for(timeout=20000)
                    if page.locator(".live-skel").count() != want:
                        fails.append(f"{tag}: {page.locator('.live-skel').count()} placeholder rows, want {want}")
                    page.locator(".hero-shot").wait_for()
                    before = page.locator(".hero-shot").bounding_box()
                    for _ in range(100):
                        if waiting:
                            break
                        page.wait_for_timeout(100)
                    page.unroute("**/feed.json")
                    for route in waiting:
                        route.continue_()
                    page.locator(".live-list .live-main").first.wait_for(timeout=20000)
                    page.wait_for_load_state("networkidle")
                    after = page.locator(".hero-shot").bounding_box()
                    if before and after and abs(before["y"] - after["y"]) > 1:
                        fails.append(f"{tag}: layout moved when the list arrived ({before['y']} -> {after['y']})")
                    rows = page.locator(".live-list .live-main")
                    if rows.count() != want:
                        fails.append(f"{tag}: {rows.count()} rows, want {want}")
                    for i in range(rows.count()):
                        href = rows.nth(i).get_attribute("href") or ""
                        if not href.startswith("/n/"):
                            fails.append(f"{tag}: row {i} links to {href!r}")
                    if has_proof:
                        box = page.locator("section.proof").bounding_box()
                        if box is None:
                            fails.append(f"{tag}: proof card missing")
                        elif name == "webkit-iphone13" and box["y"] + box["height"] > FIRST_SCREEN:
                            fails.append(f"{tag}: proof card ends at {box['y'] + box['height']:.0f} px, below the first {FIRST_SCREEN} px")
                    if name == "webkit-iphone13" and want >= 2:
                        # The phone's first screen (844 px) holds the proof card and at least two real notice rows.
                        second = page.locator(".live-list .live-row:not(.live-skel)").nth(1).bounding_box()
                        if second is None or second["y"] + second["height"] > FIRST_SCREEN:
                            end = "missing" if second is None else f"ends at {second['y'] + second['height']:.0f} px"
                            fails.append(f"{tag}: second notice row {end}, below the first {FIRST_SCREEN} px")
                    if page.evaluate(OVERFLOW_JS) > 0:
                        fails.append(f"{tag}: horizontal overflow")
                    page.screenshot(path=str(out / f"home-live-{name}-{lang}.png"), full_page=False)
                    if errors:
                        fails.append(f"{tag}: console errors {errors[:3]}")
                    ctx.close()

                    if name != "chromium-1440":
                        # Every notice on chain (feed served with a tx on each): rows keep the placeholder height, and on the
                        # iPhone 13 the second row still ends inside the first screen.
                        ctx = browser.new_context(**opts, extra_http_headers=HEADERS)
                        page = ctx.new_page()
                        page.route("**/api/meta", lambda r: r.fulfill(json={**meta, "liveStrip": {**strip, "count": want}}))
                        page.route("**/feed.json", lambda r: r.fulfill(json=on_chain))
                        page.goto(f"{base}/?lang={lang}", wait_until="domcontentloaded")
                        page.locator(".live-list .live-tx").first.wait_for(timeout=20000)
                        row_h = page.evaluate(ROW_H_JS)
                        heights = page.evaluate("[...document.querySelectorAll('.live-list .live-row')].map(r => r.getBoundingClientRect().height)")
                        if any(abs(h - row_h) > 1 for h in heights):
                            fails.append(f"{tag}: on-chain rows {heights} px, placeholder rows {row_h} px")
                        tx = page.locator(".live-tx").first.bounding_box()
                        if tx is None or tx["height"] < 44 or tx["width"] < 44:
                            fails.append(f"{tag}: explorer link under 44 px ({tx})")
                        if name == "webkit-iphone13" and want >= 2:
                            second = page.locator(".live-list .live-row").nth(1).bounding_box()
                            if second is None or second["y"] + second["height"] > FIRST_SCREEN:
                                fails.append(f"{tag}: on-chain second row ends below the first {FIRST_SCREEN} px ({second})")
                        if page.evaluate(OVERFLOW_JS) > 0:
                            fails.append(f"{tag}: horizontal overflow with on-chain rows")
                        page.screenshot(path=str(out / f"home-live-onchain-{name}-{lang}.png"), full_page=False)
                        ctx.close()

                    # Error state: the feed request fails outright.
                    ctx = browser.new_context(**opts, extra_http_headers=HEADERS)
                    page = ctx.new_page()
                    errors = []
                    page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                    page.route("**/feed.json", lambda r: r.abort())
                    page.goto(f"{base}/?lang={lang}", wait_until="domcontentloaded")
                    retry = page.locator(".live-retry")
                    try:
                        retry.wait_for(timeout=20000)
                        rb = retry.bounding_box()
                        if rb is None or rb["height"] < 44:
                            fails.append(f"{tag}: retry button under 44 px ({rb})")
                        if not page.locator(".live-status .live-msg").inner_text().strip():
                            fails.append(f"{tag}: no error message")
                    except Exception as exc:  # noqa: BLE001
                        fails.append(f"{tag}: no retry state ({exc})")
                    if page.evaluate(OVERFLOW_JS) > 0:
                        fails.append(f"{tag}: horizontal overflow in the error state")
                    page.locator(".live").scroll_into_view_if_needed()
                    page.screenshot(path=str(out / f"home-live-error-{name}-{lang}.png"), full_page=False)
                    if errors:
                        fails.append(f"{tag}: page errors in the error state {errors[:3]}")
                    ctx.close()
                browser.close()
    finally:
        if server:
            server.terminate()
            server.wait(timeout=10)
    print("\n".join(fails) if fails else f"home live ok ({want} rows, proof {'yes' if has_proof else 'none'})")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
