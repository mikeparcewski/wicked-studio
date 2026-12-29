#!/usr/bin/env python3
"""
desk_gate_moves_test.py — moves made from a gate say what happened, on the Desk at 1440x700
against the in-process fixture:

  1. #480 REASSIGN IS ONE MOVE: on a run paused at a seat-failure escalation (unit 1 failed on codex),
     picking claude and pressing Reassign sends ONE `POST /runs/:id/reassign {cli}` after the undo
     window — no `POST /gate` approve first.
  2. #480 A REFUSED MOVE STAYS IN VIEW: with the daemon refusing the move, the gate stays open, the
     card shows the daemon's sentence and "reassign again", and a "Not moved" notice is raised; the
     second try sends a second reassign and still no approve.
  3. #476 ONE SAVE PER EDIT: on /steering/policies, adding `vendor` to PAT-100's excludes with Enter
     and moving to the next cell sends exactly one `POST /governance/rules` (excludes [vendor]); the row
     then reads the daemon's value, and no later save carries the earlier excludes.
  4. #430 THE WHOLE VERDICT: on an escalation whose denial reason and summary are the engine's head-cut
     tail, the send-back note carries the FIRST finding too (read from the unit's own output).
  5. 0 page errors.

Captures: e2e/shots/desk-gate-moves-*.png. Env: FEEDBACK_PORT (default 4358).
"""

import json
import os
import sys
import urllib.request

from uxfix_fixture import REPO, click_gate_choice, ensure_build, gate_choice, open_other_options, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4358"))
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


def posts(kind: str) -> list:
    got = json.loads(urllib.request.urlopen(f"{origin}/__fixture/{kind}-posts", timeout=10).read())["posts"]
    return [p_ for p_ in got if p_["runId"] == "r-seat"]


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))

    REASSIGN = '[data-testid="session-gate-choice"][data-choice-key="reassign:claude"]'

    def open_card() -> None:
        # S16a-2a: the seat failure is answered in r-seat's session thread, on its gate row.
        page.goto(f"{origin}/s/run%3Ar-seat", wait_until="networkidle")
        row = page.locator(REASSIGN)
        try:
            row.wait_for(state="attached", timeout=15000)
        except Exception:
            page.screenshot(path=str(SHOTS / "desk-gate-moves-no-reassign.png"))
            fail("reassign-offered", {"why": "no Reassign to Claude choice on the session gate row",
                                      "text": page.evaluate("() => document.body.innerText.slice(0, 600)")})
        # The reassign is one of the gate's cards (guided asks).
        gate_choice(page, "reassign:claude")

    # ── 1. one move ──────────────────────────────────────────────────────────────
    set_fixture(origin, seat_escalation=True, reassign_refuse=0, reset_gate_posts=True)
    open_card()
    click_gate_choice(page, "reassign:claude")  # pick the card, then the primary
    page.wait_for_timeout(11500)  # the 10 s undo window, then the send
    re1, gate1 = posts("reassign"), posts("gate")
    page.screenshot(path=str(SHOTS / "desk-gate-moves-one-call.png"))
    check("one-call-no-approve-first", len(re1) == 1 and re1[0]["body"].get("cli") == "claude" and gate1 == [],
          reassign=re1, gate=gate1)

    # ── 2. a refused move stays in view ──────────────────────────────────────────
    set_fixture(origin, reassign_refuse=1, reset_gate_posts=True)
    open_card()
    click_gate_choice(page, "reassign:claude")  # pick the card, then the primary
    try:
        page.get_by_test_id("session-gate-error").first.wait_for(state="visible", timeout=20000)
        err = page.get_by_test_id("session-gate-error").first.inner_text()
    except Exception:
        err = None
    page.screenshot(path=str(SHOTS / "desk-gate-moves-refused.png"))
    # The row keeps the refusal in view, in the daemon's words, with the move still offered.
    if page.locator(REASSIGN).count() and not page.locator(REASSIGN).is_visible():
        open_other_options(page)
    check("refused-move-in-view", err is not None and "not in this run" in err
          and page.locator(REASSIGN).count() == 1 and posts("gate") == [], error=err, gate=posts("gate"))
    click_gate_choice(page, "reassign:claude")  # pick the card, then the primary
    page.wait_for_timeout(11500)
    re2 = posts("reassign")
    check("move-again-is-a-second-reassign", len(re2) == 2 and posts("gate") == [], reassign=re2)
    set_fixture(origin, seat_escalation=False)

    # ── 3. #476: one save per chip edit; nothing stale follows it ─────────────────
    def rule_posts() -> list:
        got = json.loads(urllib.request.urlopen(f"{origin}/__fixture/rule-posts", timeout=10).read())["posts"]
        return [b for b in got if isinstance(b, dict) and b.get("id") == "PAT-100"]

    set_fixture(origin, steering_rules=True)
    before = len(rule_posts())
    page.goto(f"{origin}/steering/policies?view=table", wait_until="networkidle")  # the spreadsheet editor (DES-steer-eval §2.2)
    row = page.locator('[data-testid="steering-grid-row"][data-rule-id="PAT-100"]')
    row.wait_for(state="visible", timeout=15000)
    row.get_by_test_id("steering-cell-excludes").click()
    inp = row.get_by_test_id("steering-cell-excludes-input")
    inp.fill("vendor")
    inp.press("Enter")   # adds the chip
    inp.press("Enter")   # done editing: the one save
    page.wait_for_timeout(1500)
    row.get_by_test_id("steering-cell-statement").click()  # the next cell
    page.wait_for_timeout(1500)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    sent = rule_posts()[before:]
    shown = row.get_by_test_id("steering-cell-excludes").inner_text()
    page.screenshot(path=str(SHOTS / "desk-gate-moves-steering-grid.png"))
    check("one-save-no-stale-resend", len(sent) == 1 and sent[0].get("excludes") == ["vendor"] and "vendor" in shown,
          sent=[b.get("excludes") for b in sent], shown=shown)

    # ── 4. #430: the send-back carries the whole verdict ─────────────────────────
    set_fixture(origin, gate_move=True, gate_move_tail=True)
    # S16a-2a: the send-back is the session gate row's choice; its note opens pre-filled.
    page.goto(f"{origin}/s/run%3Ar-review", wait_until="networkidle")
    try:
        page.locator('[data-testid="session-gate-choice"][data-choice-key="send-back"]').click(timeout=15000)
        page.wait_for_function("""() => { const f = document.querySelector('[data-testid="session-gate-note"]');
          return f && f.value.includes('still reads'); }""", timeout=15000)
        page.wait_for_timeout(800)
        note = page.evaluate("""() => document.querySelector('[data-testid="session-gate-note"]').value""")
    except Exception:
        note = None
    page.screenshot(path=str(SHOTS / "desk-gate-moves-full-verdict.png"))
    # core#850: the row carries the receipt of the evaluation it is about — a FAIL is "checked", never "accepted".
    # Its technical lines are in the row's one Technical details (one toggle per card, operator 2026-10-14).
    receipt = page.evaluate("""() => { const r = document.querySelector('[data-testid="session-gate-assurance"]');
      const t = document.querySelector('[data-testid="session-gate-assurance-tech"]');
      const row = r ? r.closest('[data-testid="session-gate-row"]') : null;
      const toggles = row ? [...row.querySelectorAll('summary')].filter((x) => x.textContent.trim() === 'Technical details').length : null;
      const seen = (e) => !!e && e.getClientRects().length > 0;
      return r ? {kind: r.getAttribute('data-kind'), text: r.textContent + ' ' + (t ? t.textContent : ''), toggles,
                  review: r.querySelector('[data-review] .wk-review')?.textContent ?? null,
                  reviewSeen: seen(r.querySelector('[data-review="open"] .wk-review')), rating: r.querySelector('.wk-review-rating')?.textContent ?? null,
                  took: r.querySelector('.wk-assurance-lead .wk-assurance-kind')?.textContent ?? null,
                  tookSeen: seen(r.querySelector('.wk-assurance-lead .wk-assurance-kind')),
                  leadSeen: seen(r.querySelector('.wk-assurance-lead')), techHidden: !seen(t)} : null; }""")
    # Two claims, two places: who reviewed the work, in crew's own words, and who took part in the checks.
    check("gate-row-review-in-crews-words", receipt is not None and receipt["review"] == "Codex asked for changes"
          # in the open, and without a level: a reviewer who asked for changes has none
          and receipt["reviewSeen"] and receipt["rating"] is None, receipt=receipt)
    check("gate-row-other-helper-took-part", receipt is not None and receipt["took"] == "A different helper took part in the checks"
          and receipt["tookSeen"], receipt=receipt)
    check("gate-row-assurance-receipt", receipt is not None and receipt["kind"] == "independent"
          and "built by claude · evaluated by codex (separate seats)" in receipt["text"]
          and "skipped: repo checks (not applicable)" in receipt["text"] and receipt["toggles"] == 1
          # the lead is in the default layer (the row's Technical details may be open here: the journey read the verdict)
          and receipt["leadSeen"], receipt=receipt)
    check("send-back-carries-the-first-finding", note is not None and "the regression test is missing" in note
          and "still reads" in note, note=note)
    set_fixture(origin, gate_move=False, gate_move_tail=False)

    check("no-errors", not errors, errors=errors[:5])
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
