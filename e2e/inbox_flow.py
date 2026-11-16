"""Browser test of /inbox against a local anvil chain (scripts/anvil-local.sh) through the offline preview server in
local-chain mode: connect the mock EIP-6963 wallet, sign in with the EIP-4361 message (personal_sign on anvil, no keys),
read briefings computed from the holder's local balances, collect a dividend receipt (POST /v1/receipt voucher signed by
the anvil attester account, PegangPass.collect sent by the wallet), change settings, delete my data. Chromium 1440, WebKit iPhone 13
and WebKit 320 px; page checks (overflow, touch targets, contrast) after scrolling; console errors fail the run.

Usage (host): ujian-pelayar.sh bash scripts/anvil-local.sh -- python3 e2e/inbox_flow.py [out-dir]
"""

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pass_flow import HOLDER, LOCAL, REPO, WALLET_JS, page_checks, rpc  # noqa: E402
from web_shots import free_port  # noqa: E402

def mint_calldata(token: str) -> str:
    out = subprocess.run(["cast", "calldata", "mint(address[])", f"[{token}]"], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def receipt_count_calldata(holder: str) -> str:
    out = subprocess.run(["cast", "calldata", "receiptCount(address)", holder], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    failures: list[str] = []
    passed: list[str] = []
    port = free_port()
    tsx = REPO / "apps/api/node_modules/.bin/tsx"
    server = subprocess.Popen([str(tsx), "src/web/preview.ts", str(port)], cwd=REPO / "apps/api", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    # The holder needs a pass for briefings (ignored when one exists already).
    rpc("eth_sendTransaction", [{"from": HOLDER, "to": LOCAL["pass"], "data": mint_calldata(LOCAL["tokens"][0])}])

    def check(cond: bool, what: str) -> None:
        (passed if cond else failures).append(what)

    try:
        for _ in range(60):
            try:
                with urllib.request.urlopen(f"{base}/api/meta", timeout=2) as r:
                    if json.loads(r.read()).get("inbox"):
                        break
            except OSError:
                time.sleep(0.5)

        with sync_playwright() as p:
            runs = [
                ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
                ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
                ("webkit-320", p.webkit, {**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}}),
            ]
            for name, engine, opts in runs:
                phone = name != "chromium-1440"
                browser = engine.launch()
                ctx = browser.new_context(**opts)
                ctx.expose_function("__pegangRpc", rpc)
                ctx.add_init_script(f"({WALLET_JS})({json.dumps([HOLDER, hex(LOCAL['chainId'])])})")
                page = ctx.new_page()
                errors: list[str] = []
                page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                try:
                    page.goto(f"{base}/inbox?lang=en", wait_until="networkidle")
                    check(page.locator("nav a[href='/inbox']").count() == 1, f"{name}: nav shows Inbox while the flag is on")
                    page.get_by_role("button", name="Test Wallet").click()
                    page.get_by_role("button", name="Sign in with this wallet").click()
                    page.get_by_role("heading", name="Briefings").wait_for(timeout=20000)
                    items = page.get_by_test_id("briefing")
                    items.first.wait_for(timeout=10000)
                    text = items.first.inner_text()
                    check("share-equivalent units" in text and "0.0000" not in text.split("tokens")[0], f"{name}: briefing with own numbers ({items.count()})")
                    cookie = [c for c in ctx.cookies() if c["name"] == "pegang_session"]
                    check(bool(cookie) and cookie[0]["httpOnly"] and cookie[0]["sameSite"] == "Strict", f"{name}: session cookie HttpOnly + SameSite=Strict")
                    check(page.evaluate("document.cookie").find("pegang_session") < 0, f"{name}: cookie unreadable from script")
                    page.get_by_role("button", name="Collect receipts").click()
                    first = page.get_by_test_id("receipt").first
                    first.wait_for(timeout=20000)
                    check("share-equivalent units added" in first.inner_text(), f"{name}: receipt line with own numbers")
                    record = first.get_by_role("button", name="Record the")
                    if record.count():
                        record.click()
                        first.get_by_text("Recorded in transaction").wait_for(timeout=30000)
                    else:
                        first.get_by_text("Already recorded on Base.").wait_for(timeout=10000)
                    count = int(rpc("eth_call", [{"to": LOCAL["pass"], "data": receipt_count_calldata(HOLDER)}, "latest"])["result"], 16)
                    check(count == 1, f"{name}: one receipt on chain for the holder ({count})")
                    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                    page_checks(page, f"{name}/inbox", phone, failures)
                    page.screenshot(path=str(out / f"pegang-inbox-en-{name}.png"), full_page=True)

                    page.locator(".inbox-settings label", has_text="Bahasa Melayu").click()
                    page.get_by_role("button", name="Save settings").click()
                    page.get_by_text("Settings saved.").wait_for(timeout=10000)
                    page.get_by_text("unit setara saham").first.wait_for(timeout=10000)
                    check(True, f"{name}: briefings follow the saved language")

                    page.get_by_role("button", name="Delete my data").click()
                    page.get_by_role("button", name="Yes, delete it").click()
                    page.get_by_role("button", name="Sign in with this wallet").wait_for(timeout=10000)
                    who = page.evaluate("fetch('/api/session').then((r) => r.json())")
                    check(who == {"address": None}, f"{name}: delete my data signs out")
                    page.goto(f"{base}/inbox?lang=ms", wait_until="networkidle")
                    page.wait_for_selector("main h1")
                    page_checks(page, f"{name}/inbox-ms", phone, failures)
                except Exception as e:  # noqa: BLE001
                    page.screenshot(path=str(out / f"pegang-inbox-FAIL-{name}.png"), full_page=True)
                    failures.append(f"{name}: {str(e).splitlines()[0][:200]}")
                if errors:
                    failures.append(f"{name}: console errors {errors[:3]}")
                browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
    print(json.dumps({"failures": failures, "passed": passed, "shots": sorted(x.name for x in out.glob("pegang-inbox-*.png"))}, indent=1))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
