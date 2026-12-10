"""Capture the REAL live app into work/aset/*.png + kotak.json (CSS px boxes the stage uses for typing, cursor and highlight targets).

GET requests only, with one listed exception: POST /v1/ask for the two Ask Pegang questions in ASK (the same call the Ask page makes;
it writes nothing and is not counted in /api/stats). Every other method is aborted, so recording cannot write to production.
The wallet is the public holder address already used by e2e/web_shots.py; the app shows it shortened.
Desktop = Chromium 1440x810 at 2x pixels (punch-in stays sharp). Live numbers read at capture time go to aset/data.json.
Every request carries x-pegang-measure: 1, so recording is never counted as use (/stats usage).
It also reads the Base Sepolia section of /stats, the input of the first on-chain notice transaction on Base Sepolia (v4; its
builder-code suffix is shown on screen) and the MCP tool names from content/api/mcp.json. The Holder Pass scene is the live /pass page
on Base Sepolia as a visitor sees it before connecting a wallet: no wallet is connected and no pass is made for the video.
Usage (host): ujian-pelayar.sh python3 scripts/video/tangkap.py [base-url]
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ASET = Path(__file__).parent / "work" / "aset"
ASET.mkdir(parents=True, exist_ok=True)
ARGS = sys.argv[1:]
BASE = (ARGS[0] if ARGS else "https://pegang.sasateguh.com").rstrip("/")
ROOT = Path(__file__).parents[2]
SEPOLIA = json.loads((ROOT / "config" / "sepolia.json").read_text())
# The first notice the agent wrote on Base Sepolia (JNJc, notice id = sepolia.json noticesOnchainFromId); evidence/video-v4.md
SUFFIX_TX = "0x157c51463a0f17c2acb39d87928878661e3e5a65114443165e68317e98b1ffde"
WALLET = "0x8e740d5fa742b763cd82159894b9919ed57e4f70"
NOTICE = 21  # the SNDKc 8x multiplier notice (web.proof_notice_id)
WEEKLY = "2026-11-30"
PAGES = {
    "notice": f"/n/{NOTICE}",
    "home": "/",
    "wallet": f"/w/{WALLET}",
    "feed": "/feed",
    "weekly": f"/weekly/{WEEKLY}",
    "docs": "/docs",
    "stats": "/stats",
    "pass": "/pass",
}
BOXES = {
    "notice": {"h1": "main h1", "facts": "main .stat-list"},
    "home": {"input": "form.lookup input", "button": "form.lookup button"},
    "wallet": {"card": "main .cert", "foot": "main .cert-foot"},
    "feed": {"list": "main .feed"},
    "weekly": {"table": "main .ledger"},
    "stats": {"sepolia": "main .sepolia-stats"},
    "pass": {"net": "main .relay-net", "step": "main .pass-step"},
}
ASK = {
    "ask_a": "What changed for SNDKc holders on 20 November 2026?",
    "ask_b": "Should I buy NVDAc?",
}
kotak: dict = {"addr": WALLET, "notice_id": NOTICE, "weekly_date": WEEKLY, "ask_q": ASK}


def box(pg, sel):
    b = pg.locator(sel).first.bounding_box()
    return None if b is None else {"x": b["x"], "y": b["y"], "w": b["width"], "h": b["height"]}


def allow(route):
    req = route.request
    ok = req.method in ("GET", "HEAD") or (req.method == "POST" and req.url == BASE + "/v1/ask")
    route.continue_() if ok else route.abort()


def shoot(pg, name):
    pg.evaluate("document.fonts.ready")
    pg.screenshot(path=ASET / f"{name}.png", full_page=True)
    kotak[name] = {"h": pg.evaluate("document.documentElement.scrollHeight")}
    for key, sel in BOXES.get(name, {}).items():
        kotak[name][key] = box(pg, sel)
    print(name, kotak[name]["h"], pg.title())


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=2, locale="en-US",
                        extra_http_headers={"x-pegang-measure": "1"})
    ctx.route("**/*", allow)
    pg = ctx.new_page()
    errors: list[str] = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    for name, path in PAGES.items():
        pg.goto(BASE + path, wait_until="networkidle")
        shoot(pg, name)
    for name, q in ASK.items():
        pg.goto(BASE + "/ask", wait_until="networkidle")
        pg.fill("form.ask-form textarea", q)
        pg.click("form.ask-form button[type=submit]")
        pg.wait_for_selector("main .ask-answer", timeout=90_000)
        time.sleep(0.5)
        BOXES[name] = {"form": "form.ask-form", "answer": "main .ask-answer"}
        shoot(pg, name)
        kotak[name]["text"] = pg.inner_text("main .ask-answer")
    sk = ctx.new_page()
    sk.goto(BASE + "/skill.md", wait_until="networkidle")
    skill = sk.inner_text("body")
    symbols = [t["symbol"] for t in json.loads(sk.request.get(BASE + "/v1/tokens").text())]
    stats = json.loads(sk.request.get(BASE + "/api/stats").text())
    club = json.loads(sk.request.get(BASE + "/api/c/NVDAc").text())
    note = json.loads(sk.request.get(BASE + f"/api/notices/{NOTICE}").text())
    (ASET / "symbols.js").write_text(f"const SYMBOLS={json.dumps(symbols)};const SKILL={json.dumps(skill)};")
    data = {"read_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "tokens": len(symbols),
            "tokens_monitored": stats["tokensMonitored"], "notices": stats["notices"], "notices_onchain": stats["noticesOnchain"], "notices_since": stats["noticesSince"],
            "nvdac_holders": club["holders"], "notice": {k: note[k] for k in ("id", "symbol", "createdAt", "status")} | {
                "block": note["doc"]["block"], "effectiveAt": int(note["doc"]["effectiveAt"]), "before": note["doc"]["before"],
                "after": note["doc"]["after"]}}
    v1 = json.loads(sk.request.get(BASE + "/v1/stats").text())["sepolia"]
    rq = urllib.request.Request(SEPOLIA["rpc"], json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionByHash",
                                "params": [SUFFIX_TX]}).encode(), {"content-type": "application/json", "user-agent": "pegang-video"})
    tx = json.loads(urllib.request.urlopen(rq, timeout=30).read())["result"]
    assert tx["input"].endswith(SEPOLIA["builderSuffix"][2:]), "suffix missing from the transaction input"
    mcp = json.loads((ROOT / "content" / "api" / "mcp.json").read_text())
    assert tx["to"].lower() == SEPOLIA["agent"].lower(), "the transaction is not to the notice contract"
    first = json.loads(sk.request.get(BASE + f"/api/notices/{SEPOLIA['noticesOnchainFromId']}").text())
    data["sepolia"] = {k: v1[k] for k in ("chainId", "agentNotices", "distinctUsers", "passes")} | {
        "noticeId": first["id"], "noticeSymbol": first["symbol"], "explorer": SEPOLIA["explorer"],
        "agent": SEPOLIA["agent"], "pass": SEPOLIA["pass"], "fromId": SEPOLIA["noticesOnchainFromId"], "listed": SEPOLIA["listed"],
        "tx": SUFFIX_TX, "txBlock": int(tx["blockNumber"], 16), "input": tx["input"], "suffix": SEPOLIA["builderSuffix"],
        "builderCode": json.loads((ROOT / "config" / "mainnet.json").read_text())["builderCode"]["code"]}
    data["mcp_tools"] = list(mcp["tools"])
    (ASET / "data.json").write_text(json.dumps(data, indent=1))
    # The end card shows the fixed disclaimer from the language file (PRD 4.1), not a copy in the stage.
    en = json.loads((Path(__file__).parents[2] / "config" / "i18n" / "en.json").read_text())
    (ASET / "live.js").write_text(f"const LIVE={json.dumps(data)};const DISCLAIMER={json.dumps(en['disclaimer']['full'])};")
    print(json.dumps(data))
    b.close()

(ASET / "kotak.json").write_text(json.dumps(kotak, indent=1))
for e in errors:
    print("console error:", e)
sys.exit(1 if errors else 0)
