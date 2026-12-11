"""Browser check of the web app against the offline preview server (apps/api/src/web/preview.ts), or against a running
deploy when PEGANG_BASE_URL is set (for example the pegang-api container address on the host network).

Chromium desktop 1440 and WebKit iPhone 13 (390 px), plus WebKit at 320 px; EN and BM; pages /, /w/<recorded holder>, /t/NVDAc, /c/NVDAc,
/weekly/2026-11-16, /tokens, /feed, /n/1, /stats, /about, /docs, /ask, /inbox, /pass, /p/<recorded holder>. Fails on console errors, horizontal overflow (also with a source note open after scrolling), text
below WCAG AA contrast, or (on the phone runs) any visible link, button or summary smaller than 44 x 44 CSS px, source notes open too, or (on desktop) any feed text column under 12rem,
a form field, link or button without an accessible name, an image without alt, or a keyboard focus ring that is not a solid outline of at least 2 px, more than three rendered type families, or (phones) a main nav link
outside the viewport or covered.
On a deploy (PEGANG_BASE_URL) with flags.sepolia_relay on, /pass and /stats must show the testnet label (i18n home.netSepolia) as visible text in both languages.
With /api/meta mintUi on, /pass shows the Base Account button (J2h); the home page carries the fc:miniapp tag exactly when /api/meta miniapp is on (J2g).
Screenshots go to the directory given as the first argument.

Usage (host): ujian-pelayar.sh python3 e2e/web_shots.py [out-dir]  (default: $AUTOPILOT_BUKTI_DIR, else ./shots)
PEGANG_PAGES=home,wallet,ask limits the run to those page keys (a quick deploy check).
PEGANG_SCHEME=dark runs the same checks with the device colour scheme set to dark.
"""
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70"
PAGES = [("home", "/"), ("weekly", "/weekly/2026-11-16"), ("wallet", f"/w/{WALLET}"), ("token", "/t/NVDAc"), ("club", "/c/NVDAc"), ("tokens", "/tokens"), ("feed", "/feed"), ("notice", "/n/1"), ("stats", "/stats"), ("about", "/about"), ("docs", "/docs"), ("bankr", "/bankr"), ("ask", "/ask"), ("inbox", "/inbox"), ("pass", "/pass"), ("passpage", f"/p/{WALLET}")]
# On a deploy also /t/SNDKc: its 1 -> 8 change took effect blocks after the log that announced it (P17, ADR 0054).
LIVE_EXTRA = [("tokensched", "/t/SNDKc")]
# PEGANG_SCHEME=dark runs every page with the device set to dark (J4f): the page must follow it, and shots end in -dark.
SCHEME = "dark" if os.environ.get("PEGANG_SCHEME") == "dark" else "light"
DARK = "-dark" if SCHEME == "dark" else ""
SHOT = {"home", "wallet", "token", "tokensched", "club", "feed", "notice", "docs", "bankr", "weekly", "ask", "pass", "stats"}

CONTRAST_JS = """
() => {
  const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return [0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]), m.length > 3 ? m[3] : 1]; };
  const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = c.match(/[\\d.]+/g).map(Number);
    if (a.length < 4 || a[3] > 0.5) return c; } return 'rgb(255,255,255)'; };
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (s.visibility === 'hidden' || r.width === 0 || r.height <= 1 || s.clipPath !== 'none') continue;
    const [lf, alpha] = lum(s.color); const [lb] = lum(bg(el)); const op = Number(s.opacity);
    if (alpha < 1 || op < 1) continue;
    const ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) bad.push(`${el.tagName}.${el.className}: ${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}"`);
  }
  return bad;
}
"""
NO_PASS = f"/api/p/{WALLET}"  # the recorded holder has no pass while the contract is not live
TAP_MIN = 44
FLAGS = json.loads((REPO / "config/flags.json").read_text())
SEPOLIA_PAGES = {"pass", "stats"} if FLAGS.get("sepolia_relay") else set()
LABEL_JS = """
(label) => [...document.querySelectorAll('main *')].some((e) => {
  if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes(label))) return false;
  const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
  return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.clipPath === 'none' && Number(s.opacity) > 0;
})
"""


def sepolia_label(lang: str) -> str:
    return json.loads((REPO / f"config/i18n/{lang}.json").read_text())["home"]["netSepolia"]
TAP_JS = """
(min) => [...document.querySelectorAll('a, button, summary, input')].filter((e) => {
  const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
  if (r.width === 0 || r.height === 0 || s.visibility === 'hidden' || r.bottom + window.scrollY < 0) return false;
  return r.width < min - 0.5 || r.height < min - 0.5;
}).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)} "${e.textContent.trim().slice(0, 20)}"`)
"""
FEED_MIN = 192  # 12rem: a feed text column narrower than this breaks items word by word on desktop
FEED_JS = """
(min) => [...document.querySelectorAll('main .feed .feed-text')].filter((e) => e.getBoundingClientRect().width < min)
  .map((e) => `${Math.round(e.getBoundingClientRect().width)}px "${e.textContent.trim().slice(0, 30)}"`)
"""
A11Y_JS = """
() => {
  const named = (e) => (e.getAttribute('aria-label') || '').trim() || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.trim())
    || (e.id && document.querySelector(`label[for="${e.id}"]`)?.textContent.trim()) || e.closest('label')?.textContent.trim()
    || e.getAttribute('title') || [...e.querySelectorAll('img[alt]')].map((i) => i.alt).join('').trim();
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const bad = [];
  for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea')) if (visible(e) && !named(e)) bad.push(`unlabelled ${e.tagName}#${e.id}`);
  for (const e of document.querySelectorAll('a, button, summary')) if (visible(e) && !e.textContent.trim() && !named(e)) bad.push(`no name ${e.tagName}.${e.className}`);
  for (const e of document.querySelectorAll('img')) if (!e.hasAttribute('alt')) bad.push(`img without alt ${e.src.slice(-30)}`);
  return bad;
}
"""
FOCUS_JS = """
() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e);
  return { tag: `${e.tagName}.${e.className}`, style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; }
"""
OVERFLOW_JS = "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
# J5a (juri round 5 R6): every main nav link sits wholly inside the viewport and is not covered; reports the ones that do not.
NAV_JS = """() => [...document.querySelectorAll('header .nav a')].filter((a) => {
  const r = a.getBoundingClientRect();
  if (r.left < 0 || r.right > document.documentElement.clientWidth || r.width === 0) return true;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !hit || !a.contains(hit);
}).map((a) => a.textContent.trim())"""
# J5a (juri round 5 R4/R9): the rendered type families (first family of every visible element with text); the house cap is three.
FONT_MAX = 3
FONTS_JS = """() => [...new Set([...document.querySelectorAll('body *')].filter((e) => {
  if (!e.getClientRects().length) return false;
  return [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
}).map((e) => getComputedStyle(e).fontFamily.split(',')[0].trim().replace(/["']/g, '')))]"""
CULPRIT_JS = """
() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')]
  .filter((e) => e.getBoundingClientRect().right > w + 1).slice(-3).map((e) => `${e.tagName}.${e.className}`); }
"""


# Screens down the page to the bottom of the second wallet next-step button (1 = first screen); None when not exactly two.
NEXT_JS = """() => {
  const a = [...document.querySelectorAll('.wallet-next a')];
  if (a.length !== 2) return null;
  return Math.max(...a.map((x) => x.getBoundingClientRect().bottom + window.scrollY)) / window.innerHeight;
}"""


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_preview() -> tuple[subprocess.Popen, str]:
    """Start the offline preview server (apps/api/src/web/preview.ts) on a free port; returns the process and its base URL."""
    port = free_port()
    tsx = REPO / "apps/api/node_modules/.bin/tsx"
    server = subprocess.Popen([str(tsx), "src/web/preview.ts", str(port)], cwd=REPO / "apps/api", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(60):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.5).close()
            break
        except OSError:
            time.sleep(0.5)
    return server, f"http://127.0.0.1:{port}"


def live_pages(p, base: str) -> list[tuple[str, str]]:
    """On a deploy, /n/<id> uses the newest real notice posted on chain (its page links the transaction), else the newest
    real notice; with no notices yet that page is skipped (its 404 is correct).
    /weekly/<date> uses the newest real report, or the /weekly list before the first report."""
    req = p.request.new_context()
    notices = req.get(f"{base}/api/notices").json()
    weekly = req.get(f"{base}/api/weekly").json()
    req.dispose()
    onchain = [n for n in notices if n.get("tx")]
    pick = (onchain or notices)[:1]
    live = {"notice": f"/n/{pick[0]['id']}" if pick else None, "weekly": f"/weekly/{weekly[0]['date']}" if weekly else "/weekly"}
    return [(k, live.get(k, path)) for k, path in PAGES if live.get(k, path)] + LIVE_EXTRA


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    live = os.environ.get("PEGANG_BASE_URL")
    server = None
    failures: list[str] = []
    try:
        pages = PAGES
        if live:
            base = live.rstrip("/")
        else:
            server, base = start_preview()
        with sync_playwright() as p:
            if live:
                pages = live_pages(p, base)
            meta = p.request.new_context().get(f"{base}/api/meta").json()
            mint_ui = bool(meta.get("mintUi"))
            miniapp = bool(meta.get("miniapp"))
            only = {k for k in os.environ.get("PEGANG_PAGES", "").split(",") if k}
            if only:
                pages = [(k, path) for k, path in pages if k in only]
            runs = [
                ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
                ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
                ("webkit-320", p.webkit, {**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}}),
            ]
            for name, engine, ctx_opts in runs:
                browser = engine.launch()
                for lang in ("en", "ms"):
                    ctx = browser.new_context(**ctx_opts, color_scheme=SCHEME)
                    page = ctx.new_page()
                    errors: list[str] = []
                    page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                    page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                    expected: list[str] = []
                    page.on("response", lambda r, x=expected: x.append(r.url) if r.status == 404 and NO_PASS in r.url else None)
                    for key, path in pages:
                        page.goto(f"{base}{path}?lang={lang}", wait_until="networkidle")
                        page.wait_for_selector("main h1, main .status")
                        tag = f"{name}/{lang}{path}"
                        if page.evaluate("document.documentElement.lang") != lang:
                            failures.append(f"{tag}: html lang not {lang}")
                        if page.evaluate("document.documentElement.dataset.theme") != SCHEME:
                            failures.append(f"{tag}: html data-theme not {SCHEME} (J4f)")
                        over = page.evaluate(OVERFLOW_JS)
                        if over > 0:
                            failures.append(f"{tag}: horizontal overflow {over}px {page.evaluate(CULPRIT_JS)}")
                        phone = name != "chromium-1440"
                        cut = page.evaluate(NAV_JS) if phone else []
                        if cut:
                            failures.append(f"{tag}: nav links cut off or covered {cut}")
                        fams = page.evaluate(FONTS_JS)
                        if len(fams) > FONT_MAX:
                            failures.append(f"{tag}: {len(fams)} type families {fams}")
                        if key == "home" and phone:
                            page.locator("header.hdr").screenshot(path=str(out / f"pegang-nav-{lang}-{name}{DARK}.png"))
                        small = page.evaluate(TAP_JS, TAP_MIN) if phone else []
                        if small:
                            failures.append(f"{tag}: {len(small)} touch targets under {TAP_MIN}px {small[:4]}")
                        narrow = page.evaluate(FEED_JS, FEED_MIN) if not phone else []
                        if narrow:
                            failures.append(f"{tag}: {len(narrow)} feed text columns under {FEED_MIN}px {narrow[:3]}")
                        unnamed = page.evaluate(A11Y_JS)
                        if unnamed:
                            failures.append(f"{tag}: {len(unnamed)} accessibility gaps {unnamed[:4]}")
                        if not phone:
                            for _ in range(3):
                                page.keyboard.press("Tab")
                                ring = page.evaluate(FOCUS_JS)
                                if ring and (ring["style"] != "solid" or ring["width"] < 2):
                                    failures.append(f"{tag}: weak focus ring on {ring}")
                                    break
                        if live and key in SEPOLIA_PAGES and not page.evaluate(LABEL_JS, sepolia_label(lang)):
                            failures.append(f"{tag}: testnet label not visible")
                        bad = page.evaluate(CONTRAST_JS)
                        if bad:
                            failures.append(f"{tag}: contrast {bad[:3]}")
                        if key in SHOT and name != "webkit-320":
                            page.screenshot(path=str(out / f"pegang-{key}-{lang}-{name}{DARK}.png"), full_page=True)
                        if key in ("token", "tokensched"):
                            # P17: every multiplier change row says, in visible text, whether a log matched it.
                            bare = page.evaluate("""() => [...document.querySelectorAll('table.ledger tbody tr.has-check')]
                              .filter((r) => { const n = r.nextElementSibling?.querySelector('.log-check'); return !n || !n.innerText.trim() || n.getBoundingClientRect().height === 0; }).length""")
                            if bare:
                                failures.append(f"{tag}: {bare} change rows without a visible log check")
                            # The log check row wraps: hiding it must not change the history table's width.
                            grown = page.evaluate("""() => { const w = document.querySelector('.table-wrap'); if (!w || !w.querySelector('tr.log-row')) return 0;
                              const a = w.scrollWidth; const st = document.createElement('style'); st.textContent = 'tr.log-row{display:none}';
                              document.head.append(st); const b = w.scrollWidth; st.remove(); return a - b; }""")
                            if grown > 1:
                                failures.append(f"{tag}: log check row widens the history table by {grown}px")
                        if key == "pass" and mint_ui and not page.locator("[data-testid=base-account]").is_visible():
                            failures.append(f"{tag}: Base Account button not visible (J2h)")
                        if key == "home" and miniapp != bool(page.locator('meta[name="fc:miniapp"]').count()):
                            failures.append(f"{tag}: fc:miniapp embed tag does not follow /api/meta miniapp={miniapp} (J2g)")
                        if key == "wallet" and mint_ui:
                            # P14: with mint_ui on, the pass and follow buttons show within the first screen or after one scroll.
                            far = page.evaluate(NEXT_JS)
                            # The one-scroll rule is for the iPhone 13 screen (844 px) and desktop; at 320 x 640 only presence counts.
                            if far is None or (far > 2 and name != "webkit-320"):
                                failures.append(f"{tag}: pass/follow buttons missing or beyond one scroll ({far})")
                            elif name == "webkit-iphone13":
                                page.locator(".wallet-next").scroll_into_view_if_needed()
                                page.screenshot(path=str(out / f"pegang-wallet-next-{lang}-{name}{DARK}.png"))
                        if key == "wallet":
                            page.evaluate("window.scrollTo(0, 400)")
                            figs = page.locator("main details.fig summary")
                            for i in range(figs.count()):
                                figs.nth(i).click()
                            small = page.evaluate(TAP_JS, TAP_MIN) if phone else []
                            if small:
                                failures.append(f"{tag}: {len(small)} touch targets under {TAP_MIN}px with source notes open {small[:4]}")
                            over = page.evaluate(OVERFLOW_JS)
                            if over > 0:
                                failures.append(f"{tag}: overflow {over}px with source notes open")
                            if name != "webkit-320":
                                page.screenshot(path=str(out / f"pegang-wallet-sources-{lang}-{name}{DARK}.png"), full_page=True)
                    # A wallet without a pass gets a 404 from /api/p/<address> and the page shows "no pass"; the browser logs that
                    # response as a console error. Drop one such line per expected response, nothing else.
                    for _ in expected:
                        hit = next((m for m in errors if "status of 404" in m), None)
                        if hit:
                            errors.remove(hit)
                    if errors:
                        failures.append(f"{name}/{lang}: console errors {errors[:3]}")
                    ctx.close()
                browser.close()
    finally:
        if server:
            server.terminate()
            server.wait(timeout=10)
    print(json.dumps({"failures": failures, "shots": sorted(x.name for x in out.glob("pegang-*.png"))}, indent=1))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
