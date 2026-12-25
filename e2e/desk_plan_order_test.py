#!/usr/bin/env python3
"""
desk_plan_order_test.py — S10 (DES-STUDIO-REBUILD-001 §5.7, §11 S10; §6 Q-R5 order only): the ordered
plan editor in the run's artifact slot, at 1440x700 on the Desk.

Against the in-process fixture (team_plan + plan_gate: r-plan-gate paused at its plan_approval gate
before unit 2, with three risk-required phases inserted; r-team executing a preset):

  1. THE PLAN IS AN ARTIFACT: r-plan-gate's block has `artifact[data-kind=plan]`; inline it lists the
     nine steps in order. Scope, Deliver and the three risk checks are fixed. The four authored
     steps have arrows. A click opens it beside the thread — the same element (data-size pane).
  2. MOVE: Review ↑ before Build. Both the gate card and editor name the full reordered plan, the
     primary reads "Approve with these changes", and nothing has been sent.
  3. REFUSED, SHOWN: Research ↑ (it is first among the steps you can order) → a note with the reason,
     the list unchanged.
  4. ADD HERE: + Test changes the card and order. Test cannot cross the fixed Security check.
     Add another Review and move Test past it, retaining the three checks.
  5. DROP: "Drop the changes" on the card → the list is the held order again, no draft line.
  6. SEND: Review ↑ again, lower Build's pool 3 → 2 (studio#617: the only row with a pool, offering
     1..3 and never more), then "Approve with these changes" → after the 10 s window exactly ONE
     POST /runs/r-plan-gate/gate with approve: true, the full reordered plan including all three
     required checks, and build carrying pool 2 (no other step a pool).
  7. MID-RUN: r-team's plan artifact says the order is set — every row fixed, no arrows; + Test
     queues "Adding Test to … in 10 s" with the inline Undo (S7's window); Undo → 0 plan POSTs.
  8. 0 page errors, no horizontal scroll.

Captures: e2e/shots/desk-plan-order*.png. Env: FEEDBACK_PORT (default 4356).
"""

import json
import os
import sys
import urllib.request

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, proposal_menu_item, take_proposal, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4356"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"
WINDOW_MS = 11_500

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


def tap(path: str) -> list:
    with urllib.request.urlopen(f"{origin}{path}", timeout=10) as r:
        return json.loads(r.read())["posts"]


def gate_posts() -> list:
    return [g for g in tap("/__fixture/gate-posts") if g["runId"] == "r-plan-gate"]


def plan_edits() -> list:
    return [p for p in tap("/__fixture/plan-posts") if p.get("route") == "edit"]


from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    set_fixture(origin, team_plan=True, plan_gate=True, reset_plan=True, reset_gate_posts=True)

    plan = page.locator('[data-testid="artifact"][data-kind="plan"]')
    rows = plan.get_by_test_id("plan-step")

    def labels() -> list:
        return rows.evaluate_all("els => els.map(e => e.querySelector('.wk-plan-label').textContent)")

    def fixed() -> list:
        return rows.evaluate_all("els => els.map(e => e.dataset.fixed)")

    def row(label: str):
        return rows.filter(has=page.get_by_text(label, exact=True)).first

    def open_session(rid: str) -> None:
        page.goto(f"{origin}/s/run:{rid}", wait_until="networkidle")
        page.get_by_test_id("session").wait_for(state="visible", timeout=15000)
        # DES-CHAT-NATIVE-RUN: while the plan waits on you, its editor opens from the plan message's Edit.
        page.wait_for_timeout(800)
        if page.get_by_test_id("session-proposal-edit").count() > 0 and page.get_by_test_id("session-proposal-edit").get_attribute("aria-expanded") != "true":
            take_proposal(page, "session-proposal-edit")  # guided asks: Change something is a card; the primary takes it
        plan.wait_for(state="visible", timeout=15000)
        rows.first.wait_for(state="visible", timeout=8000)

    # ── 1. the plan is an artifact; inline it lists the steps; a click opens it as the same element ──
    open_session("r-plan-gate")
    page.get_by_test_id("session-proposal").wait_for(state="visible", timeout=15000)
    inline_labels = labels()
    inline_fixed = fixed()
    arrows_inline = plan.get_by_test_id("plan-step-up").count()
    node_before = plan.evaluate("el => { el.__planNode = true; return true }")
    page.screenshot(path=str(SHOTS / "desk-plan-order-inline.png"))
    plan.get_by_test_id("artifact-open").click()
    page.locator('[data-testid="artifact"][data-kind="plan"][data-size="pane"]').wait_for(state="visible", timeout=8000)
    same_node = plan.evaluate("el => el.__planNode === true")
    page.screenshot(path=str(SHOTS / "desk-plan-order-pane.png"))
    check("artifact", inline_labels == ["Scope", "Research", "Test plan", "Design", "Architecture",
                                         "Build", "Review", "Security check", "Deliver"]
          and inline_fixed == ["scope", "no", "floor", "no", "floor", "no", "no", "floor", "deliver"]
          and arrows_inline == 4
          and node_before and same_node,
          labels=inline_labels, fixed=inline_fixed, arrows=arrows_inline, same_node=same_node)

    # ── 2. a move is a draft on the card; nothing is sent ─────────────────────────────
    before = len(gate_posts())
    row("Review").get_by_test_id("plan-step-up").click()
    page.get_by_test_id("session-proposal-draft").wait_for(state="visible", timeout=8000)
    moved = labels()
    draft = page.get_by_test_id("session-proposal-draft").inner_text()
    go = page.get_by_test_id("session-proposal-go").inner_text()
    line = plan.get_by_test_id("plan-order-line").inner_text()
    page.wait_for_timeout(1200)
    quiet = len(gate_posts()) - before
    page.screenshot(path=str(SHOTS / "desk-plan-order-moved.png"))
    reordered = ["Research", "Test plan", "Design", "Architecture", "Review", "Build", "Security check"]
    order_text = "The order changes: " + " → ".join(reordered)
    check("move", moved == ["Scope", *reordered, "Deliver"] and fixed() == inline_fixed
          and draft.startswith(order_text + ".") and line.startswith(order_text + ".")
          and go == "Approve with these changes" and quiet == 0,
          labels=moved, draft=draft, go=go, posts_after_move=quiet, line=line)

    # ── 3. a refused move is shown, with the reason; the list stands ─────────────────
    row("Research").get_by_test_id("plan-step-up").click()
    plan.get_by_test_id("plan-order-note").wait_for(state="visible", timeout=8000)
    note = plan.get_by_test_id("plan-order-note").inner_text()
    check("refused", "already first" in note and labels() == moved, note=note, labels=labels())

    # ── 4. a step added here joins the draft and can be moved ────────────────────────
    plan.locator('[data-testid="plan-add-item"][data-catalog="test"]').click()
    row("Test").wait_for(state="visible", timeout=8000)
    added_tag = row("Test").get_by_test_id("plan-step-added").count()
    draft2 = page.get_by_test_id("session-proposal-draft").inner_text()
    row("Test").get_by_test_id("plan-step-up").click()
    refusal = plan.get_by_test_id("plan-order-note").inner_text()
    check("cannot-cross-floor", "Test cannot pass Security check" in refusal
          and labels() == ["Scope", *reordered, "Test", "Deliver"] and len(gate_posts()) == before,
          note=refusal, labels=labels())
    plan.locator('[data-testid="plan-add-item"][data-catalog="review"]').click()
    row("Test").get_by_test_id("plan-step-down").click()
    with_test = labels()
    page.screenshot(path=str(SHOTS / "desk-plan-order-added.png"))
    check("add", added_tag == 1 and draft2.startswith("The steps change: + Test. " + order_text + " → Test.")
          and with_test == ["Scope", *reordered, "Review", "Test", "Deliver"] and len(gate_posts()) == before,
          tag=added_tag, draft=draft2, labels=with_test)

    # ── 5. drop the changes: the held order, no draft ────────────────────────────────
    take_proposal(page, "session-proposal-drop-draft")  # guided asks: a card; the primary takes it
    page.get_by_test_id("session-proposal-draft").wait_for(state="hidden", timeout=8000)
    check("drop", labels() == inline_labels and page.get_by_test_id("session-proposal-draft").count() == 0, labels=labels())

    # ── 6. approve with the order: ONE gate POST carrying the plan in that order ─────
    row("Review").get_by_test_id("plan-step-up").click()
    page.get_by_test_id("session-proposal-draft").wait_for(state="visible", timeout=8000)
    pool_rows = plan.get_by_test_id("plan-step-pool").count()
    pool_select = row("Build").get_by_test_id("plan-step-pool-select")
    pool_options = pool_select.locator("option").all_inner_texts()
    pool_select.select_option("2")
    page.wait_for_timeout(200)
    pool_draft = page.get_by_test_id("session-proposal-draft").inner_text()
    pool_note = plan.get_by_test_id("plan-order-note").inner_text()
    check("pool", pool_rows == 1 and pool_options == ["1", "2", "3"]
          and "The pool changes: Build to 2." in pool_draft and "2 of its 3" in pool_note,
          rows=pool_rows, options=pool_options, draft=pool_draft, note=pool_note)
    before = len(gate_posts())
    page.get_by_test_id("session-proposal-go").click()
    page.wait_for_timeout(WINDOW_MS)
    posts = gate_posts()[before:]
    sent = posts[-1]["body"].get("plan", {}).get("steps", []) if posts else []
    steps = [s.get("catalog") for s in sent]
    pools = {s.get("catalog"): s["pool"] for s in sent if "pool" in s}
    page.screenshot(path=str(SHOTS / "desk-plan-order-sent.png"))
    check("send", len(posts) == 1 and posts[0]["body"].get("approve") is True
          and posts[0]["body"].get("ord") == 2 and "amend" not in posts[0]["body"]
          and steps == ["understand", "test_plan", "design", "architecture", "review", "build", "security_review"]
          and pools == {"build": 2},
          posts=len(posts), steps=steps, pools=pools)

    # ── 7. mid-run: the order is set; a step added here is S7's undo window ──────────
    open_session("r-team")
    mid_fixed = fixed()
    mid_arrows = plan.get_by_test_id("plan-step-up").count()
    mid_line = plan.get_by_test_id("plan-order-line").inner_text()
    plan.get_by_test_id("artifact-open").click()
    page.locator('[data-testid="artifact"][data-kind="plan"][data-size="pane"]').wait_for(state="visible", timeout=8000)
    plan.locator('[data-testid="plan-add-item"][data-catalog="test"]').click()
    page.get_by_test_id("inline-undo").wait_for(state="visible", timeout=8000)
    queued = page.get_by_test_id("inline-undo").inner_text()
    page.screenshot(path=str(SHOTS / "desk-plan-order-midrun.png"))
    page.get_by_test_id("inline-undo-button").click()
    page.wait_for_timeout(WINDOW_MS)
    check("mid-run", all(f != "no" for f in mid_fixed) and mid_arrows == 0 and "order is set" in mid_line
          and queued.startswith("Adding Test") and plan_edits() == [],
          fixed=mid_fixed, arrows=mid_arrows, line=mid_line, queued=queued, posts=len(plan_edits()))

    overflow = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth")
    check("no-errors", not errors and not overflow, errors=errors, overflow=overflow)
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
