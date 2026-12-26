#!/usr/bin/env python3
"""
desk_e2e7721_r3_test.py — the studio defect the third :7721 E2E found (crew 0.14.1 / studio 0.10.1), walked on
the operator's own path at 1440x700.

studio#840: helpers turned off in the New job wizard stayed off for every later Desk Ask (both used one saved
choice), and the Ask drawer then refused with "turn one on in the helpers row" — a row it did not have.
  1. A job's page → `/` → a job → its helpers row: turn every helper but one off, take the job off again.
  2. New chat: its helper picker names ONE helper; Send opens the chat with that helper leading and answering
     (POST /chats `primary`), never narrowed by the job's choice: the picker still offers every helper that can chat.
  3. In the picker, choose another helper: a new chat's Send opens with that one.
  4. The job kept its own choice: its helpers row shows the one helper still on.
  5. 0 page errors; no horizontal scroll.

Captures: e2e/shots/desk-e2e7721r3-*.png. Env: FEEDBACK_PORT (default 4486).
"""

import json
import os
import sys

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4486"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"

report: dict = {"ok": False, "steps": {}}


def fail(step: str, why) -> None:
    report["steps"][step] = {"ok": False, "error": why}
    print(json.dumps(report, indent=2))
    sys.exit(1)


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
opens: list[dict] = []

PILLS = """(sel) => [...document.querySelectorAll(sel)].map((b) => [b.dataset.key, b.getAttribute('aria-pressed')])"""
HSCROLL = "() => document.documentElement.scrollWidth > document.documentElement.clientWidth"


def note_open(req) -> None:
    if req.method == "POST" and req.url.endswith("/api/v1/chats"):
        try:
            opens.append(json.loads(req.post_data or "{}"))
        except ValueError:
            opens.append({})


def job_helpers(page, tag: str):
    """A job's page → `/bug` on its composer → the job's helpers row; returns the helper pills. (An older crew's `/` list:
    a crew that takes proposals from a chat picks the helpers on the proposal instead.)"""
    set_fixture(origin, chat_workspace=False)
    page.goto(f"{origin}/s/run%3Ar-solo", wait_until="networkidle")
    box = page.get_by_test_id("session-composer-input")
    box.wait_for(state="visible", timeout=10000)
    box.fill("/bug")
    page.get_by_test_id("composer-menu-item").first.wait_for(state="visible", timeout=8000)
    page.keyboard.press("Enter")
    page.get_by_test_id("composer-start").wait_for(state="visible", timeout=8000)
    box.fill("fix the greeting so it trims its input")
    try:
        page.wait_for_function("() => document.querySelectorAll('[data-testid=\"composer-seat\"]').length > 0", timeout=8000)
    except Exception:  # noqa: BLE001 — reported below
        pass
    if page.locator('[data-testid="composer-seat"]').count() == 0:
        page.screenshot(path=str(SHOTS / f"desk-e2e7721r3-{tag}-missing.png"))
        fail(f"{tag}-helpers-step", page.evaluate("() => document.body.innerText.slice(0, 1200)"))
    return page.evaluate(PILLS, '[data-testid="composer-seat"]')


def open_ask(page):
    set_fixture(origin, chat_workspace=True)
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.get_by_test_id("desk-rail-chat").wait_for(state="visible", timeout=15000)
    page.get_by_test_id("desk-rail-chat").click()
    page.get_by_test_id("session-composer-input").wait_for(state="visible", timeout=10000)
    try:
        page.wait_for_function("() => (document.querySelector('[data-testid=\"chat-cli\"]')?.dataset.key ?? '') !== ''", timeout=8000)
    except Exception:
        page.screenshot(path=str(SHOTS / "desk-e2e7721r3-ask-no-cli.png"))
        fail("ask-has-a-cli", page.evaluate("() => document.body.innerText.slice(0, 1200)"))
    return page.get_by_test_id("chat-cli").get_attribute("data-key")


OPTIONS = """() => [...document.querySelectorAll('[data-testid="chat-cli-option"]')].map((b) => [b.dataset.key, !b.disabled])"""


with sync_playwright() as p:
    browser = p.chromium.launch()
    set_fixture(origin, reset_chat_posts=True, sessions=True, ask_path=True, ask_one_seat=False, extra_frames=[], repo=True)
    ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", note_open)
    # One ordinary job in the catalog (the E2E's Bug), as e2e/desk_newjob_cards_test.py serves it.
    page.route("**/api/v1/workflows", lambda r: r.fulfill(status=200, json={"workflows": [
        {"id": "bug", "is_system": False, "phases": [{"id": "build", "executes_code": True}]}]}))
    page.route("**/api/v1/presets*", lambda r: r.fulfill(status=200, json={"presets": []}))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")

    # ── 1. the job: every helper but one off, then taken off without launching ─────────
    pills = job_helpers(page, "1-wizard")
    keys = [k for k, _ in pills]
    check("wizard-has-helpers", len(keys) >= 2, pills=pills)
    keep = keys[0]
    for k in keys[1:]:
        btn = page.locator(f'[data-testid="composer-seat"][data-key="{k}"]')
        if btn.get_attribute("aria-pressed") == "true":
            btn.click()
    after = page.evaluate(PILLS, '[data-testid="composer-seat"]')
    page.screenshot(path=str(SHOTS / "desk-e2e7721r3-1-wizard-one-helper.png"))
    check("wizard-one-on", [k for k, on in after if on == "true"] == [keep], pills=after)
    # Nothing is launched: the card leaves the composer.
    page.get_by_test_id("composer-chip-remove").first.click()

    # ── 2. a new chat: ONE helper picked; the job's choice never narrows who can answer ────
    pick = open_ask(page)
    page.screenshot(path=str(SHOTS / "desk-e2e7721r3-2-ask-cli.png"))
    page.get_by_test_id("session-composer-input").fill("what does greet() do with spaces?")
    page.wait_for_function("() => !document.querySelector('[data-testid=\"session-composer-send\"]').disabled", timeout=15000)
    page.get_by_test_id("session-composer-send").click()
    for _ in range(40):
        if opens:
            break
        page.wait_for_timeout(250)
    check("ask-opens-with-the-picked-cli", len(opens) == 1 and opens[0].get("primary") == pick
          and pick in (opens[0].get("clis") or []) and len(opens[0].get("clis") or []) > 1, opens=opens, pick=pick)

    # ── 3. pick another CLI: a fresh chat opens with it ────────────────────────────────────────────────
    page.evaluate("() => { try { sessionStorage.clear(); } catch (e) {} }")
    open_ask(page)
    page.get_by_test_id("chat-cli").click()
    options = page.evaluate(OPTIONS)
    page.screenshot(path=str(SHOTS / "desk-e2e7721r3-3-cli-menu.png"))
    other = next((k for k, ok in options if ok and k != pick), None)
    check("picker-offers-another", other is not None, options=options, pick=pick)
    page.locator(f'[data-testid="chat-cli-option"][data-key="{other}"]').click()
    page.get_by_test_id("session-composer-input").fill("and with tabs?")
    page.wait_for_function("() => !document.querySelector('[data-testid=\"session-composer-send\"]').disabled", timeout=15000)
    page.get_by_test_id("session-composer-send").click()
    for _ in range(40):
        if len(opens) >= 2:
            break
        page.wait_for_timeout(250)
    check("another-cli-answers", len(opens) == 2 and opens[1].get("primary") == other, opens=opens)
    page.evaluate("() => { try { localStorage.removeItem('wicked.chat.cli'); } catch (e) {} }")

    # ── 4. the job kept its own choice ─────────────────────────────────────────────
    page.keyboard.press("Escape")
    again = job_helpers(page, "4-wizard-again")
    page.screenshot(path=str(SHOTS / "desk-e2e7721r3-4-wizard-kept.png"))
    check("wizard-kept-its-choice", [k for k, on in again if on == "true"] == [keep], pills=again)
    check("no-hscroll", not page.evaluate(HSCROLL))
    page.get_by_test_id("composer-chip-remove").first.click()
    ctx.close()
    browser.close()

check("no-page-errors", errors == [], errors=errors)
report["ok"] = True
print(json.dumps(report, indent=2))
