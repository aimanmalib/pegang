"""Browser test of the Holder Pass flow against a local anvil chain (not a fork) with mock B20 tokens and the Pegang
contracts (scripts/anvil-local.sh), through the offline preview server in local-chain mode.

A mock EIP-1193 wallet is announced over EIP-6963; its requests go to anvil (unlocked dev accounts, no keys). Runs Chromium
desktop 1440 and WebKit iPhone 13: connect (wallet starts on another chain, so the switch is exercised), pick held tokens,
fee estimate, mint, card image, share link, public pass page, language switch. Also: a wallet without balances, the
already-has-a-pass path, the US strip with the mint button off, and layout checks (overflow at 320 px, touch targets,
contrast, console errors). Every mint transaction must end with the builder-code data suffix.

Usage (host): ujian-pelayar.sh bash scripts/anvil-local.sh -- python3 e2e/pass_flow.py [out-dir]
With PEGANG_MIRROR=1 (mirror contracts) the Base Sepolia relay flow runs instead (e2e/pass_relay.py).
"""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_shots import CONTRAST_JS, OVERFLOW_JS, TAP_JS, TAP_MIN, free_port  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
RPC = os.environ["PEGANG_ANVIL_RPC"]
LOCAL = json.loads(Path(os.environ["PEGANG_ANVIL_JSON"]).read_text())
HOLDER = LOCAL["holder"].lower()
BURN = "0x44df8e70"  # burn()
CF_US = {"x-forwarded-for": "104.16.0.1", "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "US"}

WALLET_JS = """
([address, startChain]) => {
  let chainId = localStorage.getItem('testwallet.chain') || startChain;
  const listeners = {};
  const emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
  const provider = {
    isPegangTest: true,
    async request({ method, params }) {
      // Like a real wallet: eth_accounts is empty until this site was approved once (remembered per browser profile).
      if (method === 'eth_requestAccounts') { localStorage.setItem('testwallet.ok', '1'); return [address]; }
      if (method === 'eth_accounts') return localStorage.getItem('testwallet.ok') ? [address] : [];
      if (method === 'eth_chainId') return chainId;
      if (method === 'wallet_switchEthereumChain') { chainId = params[0].chainId; localStorage.setItem('testwallet.chain', chainId); emit('chainChanged', chainId); return null; }
      if (method === 'wallet_requestPermissions' || method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
      if (method === 'wallet_revokePermissions') return null;
      if (method.startsWith('wallet_')) { const e = new Error('unsupported'); e.code = 4200; throw e; }
      const r = await window.__pegangRpc(method, params || []);
      if (r.error) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
      return r.result;
    },
    on(ev, f) { (listeners[ev] = listeners[ev] || []).push(f); },
    removeListener(ev, f) { listeners[ev] = (listeners[ev] || []).filter((g) => g !== f); },
  };
  const info = { uuid: '6f1d3c1e-0000-4000-8000-000000000001', name: 'Test Wallet', rdns: 'local.pegang.test',
    icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2232%22 height=%2232%22/%3E' };
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
}
"""


def rpc(method: str, params: list) -> dict:
    req = urllib.request.Request(RPC, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), headers={"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def page_checks(page, tag: str, phone: bool, failures: list[str]) -> None:
    over = page.evaluate(OVERFLOW_JS)
    if over > 0:
        failures.append(f"{tag}: horizontal overflow {over}px")
    small = page.evaluate(TAP_JS, TAP_MIN) if phone else []
    if small:
        failures.append(f"{tag}: touch targets under {TAP_MIN}px {small[:4]}")
    bad = page.evaluate(CONTRAST_JS)
    if bad:
        failures.append(f"{tag}: contrast {bad[:3]}")


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    failures: list[str] = []
    passed: list[str] = []
    suffix = None
    port = free_port()
    tsx = REPO / "apps/api/node_modules/.bin/tsx"
    server = subprocess.Popen([str(tsx), "src/web/preview.ts", str(port)], cwd=REPO / "apps/api", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    current: dict = {"page": None, "tag": ""}
    try:
        for _ in range(60):
            try:
                with urllib.request.urlopen(f"{base}/api/pass/config", timeout=2) as r:
                    suffix = json.loads(r.read())["dataSuffix"]
                break
            except OSError:
                time.sleep(0.5)

        def wait(locator, timeout: int = 20000) -> None:
            try:
                locator.wait_for(timeout=timeout)
            except Exception:
                pg = current["page"]
                pg.screenshot(path=str(out / f"pegang-pass-FAIL-{current['tag']}.png"), full_page=True)
                print("FAILED AT", current["tag"], pg.url, pg.locator("main").inner_text()[:400])
                raise

        def check(cond: bool, what: str) -> None:
            (passed if cond else failures).append(what)

        with sync_playwright() as p:
            if LOCAL.get("mirror"):
                from pass_relay import run as relay_run  # noqa: E402

                relay_run(p, base, out, rpc, WALLET_JS, LOCAL, page_checks, failures, passed)
                return finish(out, failures, passed, server)
            runs = [
                ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
                ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
            ]
            for name, engine, opts in runs:
                phone = name != "chromium-1440"
                rpc("eth_sendTransaction", [{"from": HOLDER, "to": LOCAL["pass"], "data": BURN}])  # fresh start: no pass (ignored if none)
                browser = engine.launch()
                ctx = browser.new_context(**opts)
                ctx.expose_function("__pegangRpc", rpc)
                ctx.add_init_script(f"({WALLET_JS})({json.dumps([HOLDER, '0x1'])})")
                page = ctx.new_page()
                current.update(page=page, tag=name)
                errors: list[str] = []
                page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda x, e=errors: e.append(str(x)))

                resp = page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
                check(bool(resp and "script-src 'self'" in (resp.headers.get("content-security-policy") or "")), f"{name}: page sent with the CSP")
                page.get_by_role("button", name="Test Wallet").click()
                wait(page.get_by_role("heading", name="Tokens you hold"), 20000)
                boxes = page.locator(".token-pick input[type=checkbox]")
                check(boxes.count() == 3, f"{name}: three held tokens offered")
                page.wait_for_function("() => document.querySelector('[data-testid=fee]')?.textContent.includes('ETH')", timeout=20000)
                check(True, f"{name}: fee estimate shown")
                page_checks(page, f"{name}/pass-choose", phone, failures)
                page.screenshot(path=str(out / f"pegang-pass-choose-en-{name}.png"), full_page=True)
                boxes.nth(2).uncheck()
                page.get_by_role("button", name="Get your free Holder Pass").click()
                done = page.get_by_role("heading", name="issued")
                done.wait_for(timeout=30000)
                pass_no = done.inner_text().split("#")[1].split(" ")[0]
                tx = rpc("eth_getBlockByNumber", ["latest", True])["result"]["transactions"][-1]
                check(tx["to"].lower() == LOCAL["pass"].lower() and tx["input"].endswith(suffix[2:]), f"{name}: mint tx carries the builder-code suffix")
                page.wait_for_function("() => { const i = document.querySelector('.share-card img'); return i && i.complete && i.naturalWidth === 1200; }", timeout=30000)
                check(True, f"{name}: card PNG 1200 wide shown")
                share = page.get_by_role("link", name="Share on X").get_attribute("href") or ""
                check(share.startswith("https://x.com/intent/post?") and f"Holder+Pass+%23{pass_no}" in share and "%24NVDAc" in share, f"{name}: share link text")
                page.screenshot(path=str(out / f"pegang-pass-done-en-{name}.png"), full_page=True)

                page.goto(f"{base}/p/{HOLDER}?lang=en", wait_until="networkidle")
                page.wait_for_selector("main h1")
                check(page.locator("main h1").inner_text() == f"Holder Pass #{pass_no}", f"{name}: public pass page number")
                check(page.locator(".club-chips li").count() == 2, f"{name}: two clubs on the public page")
                page_checks(page, f"{name}/p", phone, failures)
                page.screenshot(path=str(out / f"pegang-pass-public-en-{name}.png"), full_page=True)
                page.goto(f"{base}/p/{HOLDER}?lang=ms", wait_until="networkidle")
                page.wait_for_selector("main h2")
                check(page.locator("main h2").first.inner_text() == "Kelab" and page.evaluate("document.documentElement.lang") == "ms", f"{name}: public page in BM")
                page.screenshot(path=str(out / f"pegang-pass-public-ms-{name}.png"), full_page=True)

                page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
                again = page.get_by_role("button", name="Test Wallet")
                if again.count():
                    again.click()
                try:
                    wait(page.get_by_text(f"already has Holder Pass #{pass_no}"), 20000)
                except Exception:
                    page.screenshot(path=str(out / f"pegang-pass-FAIL-{name}.png"), full_page=True)
                    raise
                check(True, f"{name}: second visit shows the existing pass")
                html = urllib.request.urlopen(f"{base}/p/{HOLDER}").read().decode()
                check(f'/card/p/{HOLDER}.png' in html and 'og:image' in html, f"{name}: og:image on /p")
                if errors:
                    failures.append(f"{name}: console errors {errors[:3]}")
                ctx.close()

                # A wallet without balances, and a visitor from the US (Cloudflare headers through the local proxy).
                ctx = browser.new_context(**opts)
                ctx.expose_function("__pegangRpc", rpc)
                ctx.add_init_script(f"({WALLET_JS})({json.dumps([rpc('eth_accounts', [])['result'][2], hex(LOCAL['chainId'])])})")
                page = ctx.new_page()
                current.update(page=page, tag=name)
                page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
                page.get_by_role("button", name="Test Wallet").click()
                wait(page.get_by_text("holds none of the listed tokens"), 20000)
                check(True, f"{name}: empty wallet gets no mint button")
                ctx.close()
                ctx = browser.new_context(**opts, extra_http_headers=CF_US)
                page = ctx.new_page()
                current.update(page=page, tag=name)
                page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
                wait(page.get_by_text("not offered in your region"), 20000)
                check(page.locator(".strip").count() == 1 and page.get_by_role("button", name="Get your free Holder Pass").count() == 0, f"{name}: US strip, no mint button")
                ctx.close()
                browser.close()

            browser = p.webkit.launch()
            ctx = browser.new_context(**{**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}})
            ctx.expose_function("__pegangRpc", rpc)
            ctx.add_init_script(f"({WALLET_JS})({json.dumps([HOLDER, hex(LOCAL['chainId'])])})")
            page = ctx.new_page()
            current.update(page=page, tag='webkit-320')
            for path in (f"/p/{HOLDER}?lang=ms", "/pass?lang=ms", "/stats?lang=en"):
                page.goto(f"{base}{path}", wait_until="networkidle")
                page.wait_for_selector("main h1")
                page.evaluate("window.scrollTo(0, 300)")
                page_checks(page, f"webkit-320{path}", True, failures)
            check(page.locator("main h2", has_text="Club members by token").count() == 1, "webkit-320: /stats shows club counts from the chain")
            browser.close()
    finally:
        if server.poll() is None:
            server.terminate()
            server.wait(timeout=10)
    return finish(out, failures, passed, server)


def finish(out: Path, failures: list, passed: list, server) -> int:
    if server.poll() is None:
        server.terminate()
        server.wait(timeout=10)
    shots = sorted(x.name for x in out.glob("pegang-pass-*.png")) + sorted(x.name for x in out.glob("pegang-relay-*.png"))
    print(json.dumps({"failures": failures, "passed": passed, "shots": shots}, indent=1))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
