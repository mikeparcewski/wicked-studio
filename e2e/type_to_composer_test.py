#!/usr/bin/env python3
"""
type_to_composer_test.py — S2b: LETTERS ALWAYS TYPE (DES-STUDIO-REBUILD-001 §5.6 rule 4), 1440x700.

A printable key with no modifier, with focus outside any editable and outside a composite control
that claims keys, goes to a composer: the page's own, else a new chat opened with the text. Typing never answers a gate (§10). Against the `wave1` corpus with a
SIMPLE gate waiting on b1:

  body      Home, nothing focused: "approve this" opens a new chat and lands in its box.
  card      Home, the beta card selected and focused (⌥J): "approve this" lands in a new chat.
  button    Home, the b1 gate chip's Approve button focused: "approve this" lands in a new chat;
            the button is not pressed (no inline Undo).
  page      /runs/new, the launch composer mounted, a button focused: "approve this" lands in
            the page's composer (launch-problem), and no chat opens.
  gate      b1's session thread (/s/run%3Ab1, S16a-2a), the gate row's Approve focused: the row's
            note box stays EMPTY and nothing is chosen; the text lands in the page's own composer.
  composite /everything, its selected tab focused: a typed letter and digit stay with the tablist —
            no chat opens, no composer receives them.
  zero      after waiting past the 10 s undo window, NO gate POST reached the daemon (browser
            and fixture both) and no inline Undo ever appeared.

Captures: e2e/shots/type-to-composer-{home,gate,page}.png.
On the Desk (the one shell since S18d) Home is the Desk, which has no composer since concept A
(DES-frontdoor): body / card / button open a new chat with the letters in its box, unsent. "card" is b1's Desk row selected with ⌥J inside the
needs-you list; "button" is that row's Answer button. page / gate / composite / zero are unchanged.

Env: FEEDBACK_PORT (default 4362). Prints a JSON report; exit 0/1.
"""

import json
import os
import sys
import time
import urllib.request

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4362"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"
TEXT = "approve this"

report: dict = {"ok": False, "steps": {}}
DESK_ROW = '[data-testid="need-row"][data-key="gate:b1"], [data-testid="need-member"][data-key="gate:b1"]'


def fail(step: str, why: str) -> None:
    report["steps"][step] = {"ok": False, "error": why}
    print(json.dumps(report, indent=2))
    sys.exit(1)


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


def server_posts(origin: str) -> list:
    with urllib.request.urlopen(f"{origin}/__fixture/gate-posts", timeout=10) as res:
        return json.loads(res.read())["posts"]


VALUE = "(id) => document.querySelector(`[data-testid=\"${id}\"]`)?.value ?? null"
ACTIVE = "() => { const a = document.activeElement; return a ? (a.dataset.testid || a.tagName) : null; }"

dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch()
    set_fixture(origin, chat_workspace=True, reset_chat_posts=True, wave1=True, gate_now=["b1"], gate_simple=["b1"], status_over={},
                extra_gates=[], extra_frames=[], reset_gate_posts=True)
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    # Every inline Undo that EVER mounts (however briefly, on any page) is recorded, so "no toast"
    # is a whole-run fact, not a sample. sessionStorage survives the navigations below.
    page.add_init_script("""
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="inline-undo"]')) {
          sessionStorage.setItem('t2c-toasts', String(Number(sessionStorage.getItem('t2c-toasts') || '0') + 1)
            + ':' + location.pathname);
        }
      }).observe(document, { childList: true, subtree: true });
      // Whether the page prevented the default of each keydown (a redirect does), read after dispatch.
      window.__keys = [];
      window.addEventListener('keydown', (e) => { setTimeout(() => window.__keys.push([e.key, e.defaultPrevented]), 0); });
    """)
    posts: list = []
    toasts: list = []
    page.on("request", lambda r: posts.append(r.url)
            if r.method == "POST" and r.url.rstrip("/").endswith("/gate") else None)

    def note_toast() -> None:
        seen = page.evaluate("() => sessionStorage.getItem('t2c-toasts')")
        if seen and seen not in toasts:
            toasts.append(seen)

    def home() -> None:
        # Home v2: the queue is in Needs you in full (/needs).
        page.goto(f"{origin}/needs", wait_until="networkidle")
        page.get_by_test_id("needs-you-queue").wait_for(state="visible", timeout=15000)
        for t in page.locator('[data-testid="need-group-toggle"][aria-expanded="false"]').all():
            t.click()
        page.locator(DESK_ROW).wait_for(state="visible", timeout=10000)
        return
        page.get_by_test_id("gate-chip-b1").wait_for(state="visible", timeout=15000)

    def typed_into_a_chat(step: str) -> None:
        # Concept A: the Desk has no composer, so the letters open a new chat and land in its box.
        target = "session-composer-input"
        page.keyboard.type(TEXT)
        try:
            page.wait_for_function(f"() => ({VALUE})({json.dumps(target)}) === {json.dumps(TEXT)}", timeout=5000)
        except Exception:  # noqa: BLE001 — reported by the check below
            pass
        note_toast()
        # Focus must land in the composer too: a later Space then types there instead of
        # pressing the card/button that held focus before.
        active = page.evaluate(ACTIVE)
        ok = page.evaluate(VALUE, target) == TEXT and active == target and not toasts
        dock = page.get_by_test_id("session-composer-input").count()
        ok = ok and dock == 1 and "workspace=chat&draft=" in page.url
        check(step, ok, composer=page.evaluate(VALUE, target), active=active, toasts=toasts, dock_open=dock)

    # ── body: nothing focused on Home ──────────────────────────────────────────────
    home()
    page.evaluate("() => document.activeElement && document.activeElement.blur()")
    typed_into_a_chat("body-focus-types-into-a-new-chat")
    page.screenshot(path=str(SHOTS / "type-to-composer-home.png"))

    # ── card: the triage-selected card holds focus ─────────────────────────────────
    home()
    # The Desk's list walks with ⌥J from inside it; the selected row holds real focus.
    page.get_by_test_id("needs-you-queue").focus()
    for _ in range(6):
        if page.evaluate("(sel) => !!document.querySelector(sel)?.closest('[data-kbd-selected=\"true\"]') || "
                         "[...document.querySelectorAll(sel)].some(e => e.dataset.kbdSelected === 'true')", DESK_ROW):
            break
        page.keyboard.press("Alt+j")
    page.wait_for_function("(sel) => [...document.querySelectorAll(sel)].some(e => e.dataset.kbdSelected === 'true'"
                           " && e.contains(document.activeElement))", arg=DESK_ROW, timeout=5000)
    typed_into_a_chat("focused-card-types-into-a-new-chat")

    # ── button: the gate chip's Approve button holds focus ─────────────────────────
    home()
    answer = page.locator(DESK_ROW).locator('[data-testid="need-answer"]')
    answer.focus()
    check("approve-button-focused", page.evaluate("(el) => el === document.activeElement", answer.element_handle()),
          active=page.evaluate(ACTIVE))
    typed_into_a_chat("focused-approve-button-types-into-a-new-chat")

    # ── page: the launch composer is the page's composer ───────────────────────────
    page.goto(f"{origin}/runs/new", wait_until="networkidle")
    page.get_by_test_id("launch-problem").wait_for(state="visible", timeout=15000)
    page.get_by_test_id("launch-problem").fill("")
    # A real, enabled button holds focus (the Send button is disabled while the box is empty).
    page.evaluate("""() => [...document.querySelectorAll('main button:not([disabled]), button:not([disabled])')]
      .find((b) => !b.closest('[role]') && b.offsetParent !== null)?.focus()""")
    page_focus = page.evaluate("() => document.activeElement?.tagName ?? null")
    check("page-button-focused", page_focus == "BUTTON", active=page_focus)
    page.keyboard.type(TEXT)
    page.wait_for_timeout(300)
    launch = page.evaluate(VALUE, "launch-problem")
    dock_open = page.get_by_test_id("session-composer-input").count()
    page.screenshot(path=str(SHOTS / "type-to-composer-page.png"))
    check("page-composer-takes-the-letters", launch == TEXT and dock_open == 0,
          launch=launch, dock_open=dock_open, active=page.evaluate(ACTIVE))

    # ── gate: a focused gate choice never answers from typed letters (S16a-2a: the session row) ──
    set_fixture(origin, gate_simple=["b1"])
    page.goto(f"{origin}/s/run%3Ab1", wait_until="networkidle")
    APPROVE = '[data-testid="session-gate-choice"][data-choice-key="approve"]'
    page.locator(APPROVE).wait_for(state="visible", timeout=15000)
    page.locator(APPROVE).focus()
    check("gate-approve-focused", page.evaluate("() => document.activeElement?.dataset.choiceKey") == "approve",
          active=page.evaluate(ACTIVE))
    page.keyboard.type(TEXT)
    COMPOSER = "() => document.querySelector('[data-testid=\"composer\"] textarea')?.value ?? null"
    try:
        page.wait_for_function(f"() => ({COMPOSER})() === {json.dumps(TEXT)}", timeout=5000)
    except Exception:  # noqa: BLE001 — reported by the check below
        pass
    note_toast()
    note = page.evaluate(VALUE, "session-gate-note")
    page.screenshot(path=str(SHOTS / "type-to-composer-gate.png"))
    composer_text = page.evaluate(COMPOSER)
    # §5.6 rule 4: the page's own composer takes the letters before a new chat; the choice is not
    # pressed (no fold, no undo), and the row's note box stays empty.
    check("gate-steer-boxes-stay-empty",
          composer_text == TEXT and page.get_by_test_id("composer").count() == 1
          and not note and page.get_by_test_id("session-gate-chosen").count() == 0 and not toasts,
          composer=composer_text, active=page.evaluate(ACTIVE), note=note, toasts=toasts)

    # ── composite: a focused tablist keeps its keys (S18d: the skin picker is gone; Everything's
    #    tabs are the composite on the Desk) ───────────────────────────────────────────────────
    page.goto(f"{origin}/everything", wait_until="networkidle")
    TAB = '[data-testid="everything-tab"][aria-selected="true"]'
    page.locator(TAB).wait_for(state="visible", timeout=10000)
    page.locator(TAB).focus()
    page.evaluate("() => { window.__keys = []; }")
    page.keyboard.press("x")
    page.keyboard.press("2")
    page.wait_for_timeout(400)
    keys = page.evaluate("() => window.__keys")
    # The redirect prevents the default of every key it takes; inside the composite it took none.
    check("composite-keeps-its-keys",
          page.get_by_test_id("session-composer-input").count() == 0
          and page.evaluate(ACTIVE) == "everything-tab"
          and keys == [["x", False], ["2", False]],
          dock_open=page.get_by_test_id("session-composer-input").count(), active=page.evaluate(ACTIVE), keys=keys)

    # ── zero: past the undo window, nothing reached the gate endpoint ──────────────
    # A queued decision POSTs only when its 10 s window closes, so the wait IS the evidence.
    page.wait_for_timeout(11000)
    note_toast()
    srv = server_posts(origin)
    check("zero-gate-posts", posts == [] and srv == [] and not toasts,
          browser_posts=posts, server_posts=srv, toasts=toasts)

    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
