"""Wallet page states that a healthy chain never shows (ADR 0031), checked against a running deploy with the wallet API answer
replaced in the browser: (1) every try answers 503 -> "reading again" line, then the reason and the "Read the chain again" button;
(2) a stale last good read -> the "as of block N" line above the holdings, and both Subscribe feed links (J2l) at least
44 x 44 px. Chromium desktop 1440, WebKit iPhone 13, WebKit 320 px; fails on horizontal overflow, a small touch target or a page error. Screenshots go to the directory given as the first argument.

Usage (host): PEGANG_BASE_URL=https://... ujian-pelayar.sh python3 e2e/wallet_states.py <out-dir>
Optional PEGANG_API_URL: answer the page's /api/* calls from that origin (a local web build in front of a running API).
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70"
REPO = Path(__file__).resolve().parent.parent
EN = json.loads((REPO / "config/i18n/en.json").read_text())["wallet"]
RETRIES = {k: v for k, v in json.loads((REPO / "config/limits.json").read_text())["web"]["wallet_retries"].items() if not k.startswith("$")}
# The body the API sends when no host answers and no last good read exists (apps/api/src/web/server.ts).
UNAVAILABLE = json.dumps({"error": "unavailable", "retryAfterS": 1, "retries": RETRIES})


def overflow(page) -> bool:
    return page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")


def small_targets(page, selector: str) -> list[str]:
    """Links under selector whose box is under the 44 px touch floor (WCAG 2.5.5 size used across the site)."""
    boxes = page.eval_on_selector_all(selector, "els => els.map(e => { const r = e.getBoundingClientRect(); return [e.getAttribute('href'), r.width, r.height]; })")
    if not boxes:
        return [f"{selector}: no links"]
    return [f"{href} {w:.0f}x{h:.0f}" for href, w, h in boxes if w < 44 or h < 44]


def api_from(api: str | None):
    """Route /api/* to another origin when PEGANG_API_URL is set; otherwise let the request through."""
    def handle(route):
        if not api:
            return route.fallback()
        path = route.request.url.split("/api/", 1)[1]
        res = route.fetch(url=f"{api}/api/{path}", headers={**route.request.headers, "x-pegang-measure": "1"})
        route.fulfill(response=res)
    return handle


def main(out: Path) -> int:
    base = os.environ["PEGANG_BASE_URL"].rstrip("/")
    api = os.environ.get("PEGANG_API_URL", "").rstrip("/") or None
    out.mkdir(parents=True, exist_ok=True)
    fails: list[str] = []
    with sync_playwright() as p:
        runs = [
            ("desktop", p.chromium, {"viewport": {"width": 1440, "height": 900}}),
            ("iphone13", p.webkit, dict(p.devices["iPhone 13"])),
            ("w320", p.webkit, {**dict(p.devices["iPhone 13"]), "viewport": {"width": 320, "height": 640}}),
        ]
        for name, kind, ctx_opts in runs:
            browser = kind.launch()
            # 1: every try fails
            ctx = browser.new_context(**ctx_opts)
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("**/api/**", api_from(api))
            page.route("**/api/w/*", lambda r: r.fulfill(status=503, headers={"retry-after": "1", "content-type": "application/json"}, body=UNAVAILABLE))
            page.goto(f"{base}/w/{WALLET}")
            page.get_by_text(EN["retrying"].split(".")[0]).first.wait_for(timeout=15000)
            page.screenshot(path=str(out / f"wallet-retrying-{name}.png"), full_page=True)
            page.get_by_role("button", name=EN["retry"]).wait_for(timeout=40000)
            if overflow(page):
                fails.append(f"{name} unavailable: horizontal overflow")
            page.screenshot(path=str(out / f"wallet-unavailable-{name}.png"), full_page=True)
            if errors:
                fails.append(f"{name} unavailable: page errors {errors}")
            ctx.close()
            # 2: stale last good read (the live answer, marked stale)
            ctx = browser.new_context(**ctx_opts)
            page = ctx.new_page()
            page.route("**/api/**", api_from(api))

            def stale(route):
                res = route.fetch(url=f"{api}/api/{route.request.url.split('/api/', 1)[1]}", headers={**route.request.headers, "x-pegang-measure": "1"}) if api else route.fetch()
                body = res.json()
                body.update({"stale": True, "asOfBlock": body["block"], "asOf": "2026-12-07T12:00:00.000Z"})
                route.fulfill(response=res, body=json.dumps(body))

            page.route("**/api/w/*", stale)
            page.goto(f"{base}/w/{WALLET}")
            page.get_by_text("as of block").first.wait_for(timeout=30000)
            if overflow(page):
                fails.append(f"{name} stale: horizontal overflow")
            page.locator(".wallet-feed-links a").first.wait_for(timeout=15000)
            fails += [f"{name} feed link under 44 px: {m}" for m in small_targets(page, ".wallet-feed-links a")]
            page.locator(".wallet-feed").screenshot(path=str(out / f"wallet-feed-{name}.png"))
            page.screenshot(path=str(out / f"wallet-stale-{name}.png"), full_page=False)
            ctx.close()
            browser.close()
    print("\n".join(fails) if fails else "wallet states ok")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
