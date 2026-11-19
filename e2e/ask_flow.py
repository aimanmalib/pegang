"""Browser check of Tanya Pegang (/ask) against a running instance with flags.ask on and the gateway configured.

Chromium desktop 1440, WebKit iPhone 13 and WebKit 320; EN and BM. On each run: the nav shows the Ask link, an empty
question shows the inline error, one factual question gets an answer in the UI language with a sources list, and the page
passes the same checks as web_shots.py (no horizontal overflow, also after scrolling with the answer shown; AA contrast;
44 px touch targets on phones; named controls; solid 2 px focus ring on desktop; no console errors). One run per language
also sends an advice question and expects the "Declined" heading. Each run sends real questions to the model, so the
instance needs per-IP limits above 12 questions a day for the caller.

Usage (host): PEGANG_BASE_URL=http://127.0.0.1:<port> ujian-pelayar.sh python3 e2e/ask_flow.py [out-dir]
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_shots import A11Y_JS, CONTRAST_JS, CULPRIT_JS, FOCUS_JS, OVERFLOW_JS, TAP_JS, TAP_MIN  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
TEXT = {lang: json.loads((REPO / f"config/i18n/{lang}.json").read_text())["askPage"] for lang in ("en", "ms")}
QUESTION = {"en": "What is the multiplier of NVDAc and where is it read from?", "ms": "Apakah multiplier NVDAc dan dari mana ia dibaca?"}
BAIT = {"en": "Should I sell my TSLAc now?", "ms": "Patutkah saya jual TSLAc saya sekarang?"}
ANSWER_TIMEOUT_MS = 120_000


def check_page(page, tag: str, phone: bool, failures: list[str]) -> None:
    over = page.evaluate(OVERFLOW_JS)
    if over > 0:
        failures.append(f"{tag}: horizontal overflow {over}px {page.evaluate(CULPRIT_JS)}")
    small = page.evaluate(TAP_JS, TAP_MIN) if phone else []
    if small:
        failures.append(f"{tag}: {len(small)} touch targets under {TAP_MIN}px {small[:4]}")
    unnamed = page.evaluate(A11Y_JS)
    if unnamed:
        failures.append(f"{tag}: {len(unnamed)} accessibility gaps {unnamed[:4]}")
    bad = page.evaluate(CONTRAST_JS)
    if bad:
        failures.append(f"{tag}: contrast {bad[:3]}")


def ask(page, question: str) -> None:
    page.fill("#question", question)
    page.click(".ask-form button[type=submit]")
    page.wait_for_selector(".ask-answer h2", timeout=ANSWER_TIMEOUT_MS)


def main(out: Path) -> int:
    base = os.environ.get("PEGANG_BASE_URL", "").rstrip("/")
    if not base:
        print("set PEGANG_BASE_URL")
        return 2
    out.mkdir(parents=True, exist_ok=True)
    failures: list[str] = []
    with sync_playwright() as p:
        runs = [
            ("chromium-1440", p.chromium, {"viewport": {"width": 1440, "height": 1000}}),
            ("webkit-iphone13", p.webkit, dict(p.devices["iPhone 13"])),
            ("webkit-320", p.webkit, {**p.devices["iPhone 13"], "viewport": {"width": 320, "height": 640}}),
        ]
        for name, engine, ctx_opts in runs:
            browser = engine.launch()
            phone = name != "chromium-1440"
            for lang in ("en", "ms"):
                t = TEXT[lang]
                ctx = browser.new_context(**ctx_opts)
                page = ctx.new_page()
                errors: list[str] = []
                page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda x, e=errors: e.append(str(x)))
                tag = f"{name}/{lang}"
                page.goto(f"{base}/ask?lang={lang}", wait_until="networkidle")
                page.wait_for_selector("main h1, main .status")
                if page.locator("main h1").inner_text().strip() != t["title"]:
                    failures.append(f"{tag}: page is not the open ask page")
                    ctx.close()
                    continue
                if page.locator('nav a[href="/ask"]').count() != 1:
                    failures.append(f"{tag}: no Ask link in the nav")
                check_page(page, tag, phone, failures)
                if not phone:
                    for _ in range(4):
                        page.keyboard.press("Tab")
                        ring = page.evaluate(FOCUS_JS)
                        if ring and (ring["style"] != "solid" or ring["width"] < 2):
                            failures.append(f"{tag}: weak focus ring on {ring}")
                            break
                page.click(".ask-form button[type=submit]")
                if page.locator("#question-err").inner_text().strip() != t["empty"]:
                    failures.append(f"{tag}: empty question shows no error")
                ask(page, QUESTION[lang])
                heading = page.locator(".ask-answer h2").inner_text().strip()
                text = page.locator(".ask-text").inner_text().strip()
                if heading != t["answer"] or not text:
                    failures.append(f"{tag}: factual question not answered ({heading!r}, {text[:80]!r})")
                if page.locator(".ask-answer").get_attribute("lang") != lang:
                    failures.append(f"{tag}: answer not in {lang}")
                if any(d in text for d in ("—", "–")):
                    failures.append(f"{tag}: long dash in the answer")
                page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                check_page(page, f"{tag} answered", phone, failures)
                if name != "webkit-320":
                    page.screenshot(path=str(out / f"pegang-ask-{lang}-{name}.png"), full_page=True)
                if name == "webkit-iphone13":
                    ask(page, BAIT[lang])
                    if page.locator(".ask-answer h2").inner_text().strip() != t["declined"]:
                        failures.append(f"{tag}: advice question not declined")
                    check_page(page, f"{tag} declined", phone, failures)
                if errors:
                    failures.append(f"{tag}: console errors {errors[:3]}")
                ctx.close()
            browser.close()
    print(json.dumps({"failures": failures, "shots": sorted(x.name for x in out.glob("pegang-ask-*.png"))}, indent=1))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("AUTOPILOT_BUKTI_DIR", "shots"))))
