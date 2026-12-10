"""Browser test of the Base Sepolia relay flow (SP4a) against mirror contracts on a local anvil chain
(PEGANG_MIRROR=1 scripts/anvil-local.sh), through the offline preview server, which turns the relay on when anvil.json
says mirror. Called by e2e/pass_flow.py in that case.

Chromium desktop 1440 and WebKit iPhone 13: the wallet stays on another network (no switch is asked for), signs one
sign-in message, and the pass is recorded by the relayer (the attester account), never by the wallet; the transaction
carries the builder-code suffix. Then the second visit (pass shown, the remaining club offered), and following a token
from /t/<symbol> with a wallet that holds nothing, then stopping. WebKit 320 px: /pass and /t/<symbol> without overflow.
Page checks: overflow, touch targets, contrast, console errors.
"""
import json
import subprocess
import time
import urllib.request
from pathlib import Path



def cast_calldata(sig: str, *args: str) -> str:
    return subprocess.run(["cast", "calldata", sig, *args], check=True, capture_output=True, text=True).stdout.strip()


def selector(sig: str) -> str:
    return subprocess.run(["cast", "sig", sig], check=True, capture_output=True, text=True).stdout.strip()


def run(p, base: str, out: Path, rpc, wallet_js: str, local: dict, page_checks, failures: list, passed: list) -> None:
    holder = local["holder"].lower()
    attester = local["attester"].lower()
    accounts = rpc("eth_accounts", [])["result"]
    suffix = None
    with urllib.request.urlopen(f"{base}/api/pass/config", timeout=10) as r:
        suffix = json.loads(r.read())["dataSuffix"]
    mint_sel = selector("mintFor(address,address[],uint256,bytes32,uint64,bytes)")
    follow_sel = selector("followFor(address,address,bool,bytes32,uint64,bytes)")
    # The token page reads the recorded fixture token; list its address on the local agent so it can be followed.
    with urllib.request.urlopen(f"{base}/api/t/NVDAc", timeout=10) as r:
        nvda = json.loads(r.read())["address"]
    rpc("eth_sendTransaction", [{"from": attester, "to": local["agent"], "data": cast_calldata("list(address,string)", nvda, "NVDAc")}])

    def check(cond: bool, what: str) -> None:
        (passed if cond else failures).append(what)

    def last_tx() -> dict:
        return rpc("eth_getBlockByNumber", ["latest", True])["result"]["transactions"][-1]

    runs = [
        ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}, accounts[3]),
        ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"]), accounts[4]),
    ]
    for name, engine, opts, follower in runs:
        phone = name != "chromium-1440"
        rpc("eth_sendTransaction", [{"from": holder, "to": local["pass"], "data": "0x44df8e70"}])  # burn(): fresh start
        browser = engine.launch()
        ctx = browser.new_context(**opts)
        ctx.expose_function("__pegangRpc", rpc)
        ctx.add_init_script(f"({wallet_js})({json.dumps([holder, '0x1'])})")
        page = ctx.new_page()
        errors: list[str] = []
        page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda x, e=errors: e.append(str(x)))

        page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
        page.get_by_test_id("relay-network").wait_for(timeout=20000)
        check("Base Sepolia (testnet)" in page.get_by_test_id("relay-network").inner_text(), f"{name}: network line names Base Sepolia (testnet)")
        main = page.get_by_test_id("base-account")
        main.wait_for(timeout=20000)
        check(main.inner_text() == "Continue with Base Account", f"{name}: Base Account is the main button (J2h)")
        check(main.bounding_box()["y"] < page.get_by_role("button", name="Test Wallet").bounding_box()["y"], f"{name}: Base Account above the browser wallets")
        page_checks(page, f"{name}/pass-connect", phone, failures)
        page.screenshot(path=str(out / f"pegang-relay-connect-en-{name}.png"), full_page=True)
        page.get_by_role("button", name="Test Wallet").click()
        page.get_by_role("button", name="Sign in", exact=True).wait_for(timeout=20000)
        check(page.get_by_role("button", name="Switch network").count() == 0, f"{name}: no network switch asked")
        page_checks(page, f"{name}/pass-sign", phone, failures)
        page.screenshot(path=str(out / f"pegang-relay-sign-en-{name}.png"), full_page=True)
        page.get_by_role("button", name="Sign in", exact=True).click()
        page.get_by_role("heading", name="Tokens you hold").wait_for(timeout=20000)
        boxes = page.locator(".token-pick input[type=checkbox]")
        check(boxes.count() == 3, f"{name}: three held tokens offered")
        page_checks(page, f"{name}/pass-choose", phone, failures)
        page.screenshot(path=str(out / f"pegang-relay-choose-en-{name}.png"), full_page=True)
        boxes.nth(2).uncheck()
        page.get_by_role("button", name="Get your free Holder Pass").click()
        done = page.get_by_role("heading", name="recorded on Base Sepolia")
        done.wait_for(timeout=30000)
        tx = last_tx()
        check(tx["from"].lower() == attester and tx["to"].lower() == local["pass"].lower(), f"{name}: the relayer sent the pass, not the wallet")
        check(tx["input"].startswith(mint_sel) and tx["input"].endswith(suffix[2:]), f"{name}: mintFor calldata ends with the builder-code suffix")
        check(page.get_by_role("link", name="Consent record").count() == 1, f"{name}: consent record linked")
        check(rpc("eth_chainId", [])["result"] != "0x1" and page.evaluate("localStorage.getItem('testwallet.chain')") is None, f"{name}: wallet never switched network")
        page_checks(page, f"{name}/pass-done", phone, failures)
        page.screenshot(path=str(out / f"pegang-relay-done-en-{name}.png"), full_page=True)

        page.goto(f"{base}/pass?lang=en", wait_until="networkidle")
        page.get_by_text("has Holder Pass #").wait_for(timeout=20000)
        check(page.locator(".token-pick input[type=checkbox]").count() == 1 and page.get_by_role("button", name="Add the clubs you picked").count() == 1, f"{name}: second visit offers only the club not held")
        page.goto(f"{base}/pass?lang=ms", wait_until="networkidle")
        page.get_by_text("baki disemak di Base mainnet").wait_for(timeout=20000)
        check(page.evaluate("document.documentElement.lang") == "ms", f"{name}: /pass in BM")
        page.screenshot(path=str(out / f"pegang-relay-again-ms-{name}.png"), full_page=True)
        if errors:
            failures.append(f"{name}: console errors {errors[:3]}")
        ctx.close()

        # Following needs no balance: a wallet that holds nothing follows NVDAc from the token page, then stops.
        ctx = browser.new_context(**opts)
        ctx.expose_function("__pegangRpc", rpc)
        ctx.add_init_script(f"({wallet_js})({json.dumps([follower.lower(), '0x1'])})")
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
        page.goto(f"{base}/t/NVDAc?lang=en", wait_until="networkidle")
        page.get_by_role("heading", name="Follow onchain (Base Sepolia, free)").wait_for(timeout=20000)
        page.get_by_role("button", name="Test Wallet").click()
        page.get_by_role("button", name="Follow onchain (Base Sepolia, free)").click()
        page.get_by_text("You follow NVDAc on Base Sepolia (testnet).").wait_for(timeout=30000)
        tx = last_tx()
        check(tx["from"].lower() == attester and tx["input"].startswith(follow_sel) and tx["input"].endswith(suffix[2:]), f"{name}: follow sent by the relayer with the suffix")
        page_checks(page, f"{name}/t-follow", phone, failures)
        page.locator(".follow").scroll_into_view_if_needed()
        page.screenshot(path=str(out / f"pegang-relay-follow-en-{name}.png"), full_page=True)
        page.get_by_role("button", name="Stop following").click()
        page.get_by_role("button", name="Follow onchain (Base Sepolia, free)").wait_for(timeout=30000)
        check(True, f"{name}: stop following")
        if errors:
            failures.append(f"{name}: console errors on /t {errors[:3]}")
        ctx.close()
        browser.close()

    browser = p.webkit.launch()
    ctx = browser.new_context(**{**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}})
    ctx.expose_function("__pegangRpc", rpc)
    ctx.add_init_script(f"({wallet_js})({json.dumps([holder, '0x1'])})")
    page = ctx.new_page()
    for path in ("/pass?lang=ms", "/t/NVDAc?lang=ms"):
        page.goto(f"{base}{path}", wait_until="networkidle")
        page.wait_for_selector("main h1")
        time.sleep(0.5)
        page.evaluate("window.scrollTo(0, 300)")
        page_checks(page, f"webkit-320{path}", True, failures)
    page.screenshot(path=str(out / "pegang-relay-t-ms-webkit-320.png"), full_page=True)
    browser.close()
