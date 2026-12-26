#!/usr/bin/env python3
"""
desk_memory_test.py — Memory is its own Desk tab, separate from Steer (operator 2026-10-17: "memories
and steering are separate"), at 1440x700 in light and dark.

Drives the built UI against the in-process fixture's `memories` store and `proposals` queue (one
memory proposal, one policy proposal) and proves the user's path end to end:

  1. Desk → the Memory tab: the page renders the store's totals (GET /memory/coverage) and lists the
     memories, newest first; a kind card narrows the list; a search re-reads the wire.
  2. Proposals: only the MEMORY proposal is here; Edit → Approve with this edit approves it with the
     edited words, and the new memory is listed with them. Not accepted (the third pill, operator
     2026-11-01) lists the original crew rejected for the edit, named as the original of an accepted edit.
  3. Add a memory (the header ⋯ menu's first item; no header button): files a proposal and approves
     it in one step (the dialog says so); the memory is listed; then Retire removes exactly it.
  4. Steer shows rules and POLICY proposals only: no memory link, no header button (Add a rule is the
     ⋯ menu's first item), the Proposed pill counts the policy proposal, its Proposals view has the
     rule proposals and no memory section; rejecting it lists it under Not accepted.
  5. The old addresses land where they live now: /steering/memories → the Memory tab;
     /proposals?type=memory → Memory's proposals; /steering/dashboard → Steer's Proposals view.
  6. ⌘K reaches the Memory page.
  7. 0 page errors, no horizontal scroll.

Captures: e2e/shots/desk-memory-{light,dark}.png, desk-memory-proposals.png, desk-memory-add.png, desk-memory-not-accepted.png, desk-memory-steer-not-accepted.png,
desk-memory-steer-{light,dark}.png. Env: FEEDBACK_PORT (default 4531).
"""

import json
import os
import sys
import time

from uxfix_fixture import DEFAULT_APPEARANCE, HIDE_GATE_TOASTS, REPO, ensure_build, open_rail_group, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4531"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"
LIGHT = dict(DEFAULT_APPEARANCE, theme="wicked-light", accent_h=200, accent_s=47, accent_l=25)
DARK = dict(DEFAULT_APPEARANCE)

report: dict = {"ok": False, "steps": {}}


def fail(step: str, why) -> None:
    report["steps"][step] = {"ok": False, "error": str(why)}
    print(json.dumps(report, indent=2))
    sys.exit(1)


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


NOW = int(time.time())
MEMORIES = [
    {"id": "mem-ops", "content": "Pushes pin the GitHub account per command; a drifted account answers 403.",
     "tier": "semantic", "scope": "org:wicked/doc:ops", "facets": {"domain": "ops"}, "created_at": NOW - 3600},
    {"id": "mem-mac", "content": "An overwritten .node module dies with a silent SIGKILL until it is codesigned again.",
     "tier": "episodic", "scope": "org:wicked/doc:macos", "facets": {"domain": "macos"}, "created_at": NOW - 86400},
]
PROPOSALS = [
    {"id": "pm-1", "kind_type": "memory", "payload": {"content": "CI runs the tests one file at a time", "tier": "semantic"},
     "facets": {}, "provenance": {"agent": "claude"}, "state": "pending", "created_at": NOW - 600},
    {"id": "pp-1", "kind_type": "policy:testing", "payload": {"rule": "Every PR runs the journeys", "severity": "warn"},
     "facets": {}, "provenance": {"agent": "codex"}, "state": "pending", "created_at": NOW - 900},
]
EDITED = "CI runs the vitest files one at a time on a shared host"
ADDED = "The release train bumps six npm packages; check all six before releasing crew."

dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

# Where the page is: the page Governance marks as current in the sidebar (the group is marked, its list says which one),
# and the address.
def where(page) -> dict:
    marked = page.get_by_test_id("rail-sec-toggle-govern").get_attribute("aria-current") == "true"
    open_rail_group(page, "govern")
    tab = page.evaluate("""() => document.querySelector('#rail-sec-list-govern a[aria-current="page"]')?.dataset.navDest?.replace('page:', '') ?? null""")
    page.keyboard.press("Escape")
    page.locator("#rail-sec-list-govern").wait_for(state="hidden", timeout=3000)
    return {"tab": tab if marked else None, "at": page.evaluate("() => location.pathname + location.search")}
SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []


def rows(page) -> list[dict]:
    return page.locator('[data-testid="memory-row"]').evaluate_all(
        "els => els.map(e => ({ id: e.dataset.memoryId, tier: e.dataset.tier, content: e.querySelector('[data-testid=\"memory-content\"]').textContent }))")


def settled(page) -> None:
    page.get_by_test_id("memory-page").wait_for(state="visible", timeout=15000)
    page.get_by_test_id("memories-loading").wait_for(state="detached", timeout=15000)


def no_hscroll(page) -> bool:
    return page.evaluate("() => document.documentElement.scrollWidth <= innerWidth + 1")


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    set_fixture(origin, memories=MEMORIES, proposals=PROPOSALS, steering_rules=True, appearance=LIGHT, reset_repairs=True)

    # ── 1. Desk → Memory tab: totals, the list, a kind card, a search ─────────────────
    page.goto(f"{origin}/", wait_until="networkidle")
    # The new sidebar: Memory is a page of Governance, which opens beside the sidebar.
    open_rail_group(page, "govern")
    tab = page.get_by_test_id("nav-memory")
    try:
        tab.wait_for(state="visible", timeout=15000)
    except Exception as e:  # noqa: BLE001
        page.screenshot(path=str(SHOTS / "desk-memory-missing.png"))
        fail("tab", f"no Memory page in the sidebar: {e}")
    tabs = page.get_by_test_id("rail-nav-govern").locator("a.wk-rail-nav-item").all_inner_texts()
    tab.click()
    page.wait_for_function("() => location.pathname === '/memory'", timeout=8000)
    settled(page)
    # The calm page: one sentence with the store's total; the pills (Active / Proposed / Not accepted) over the
    # list; the head holds only the ⋯ menu (operator 2026-11-01: no Review or Add button).
    page.wait_for_function("() => /remember 2 things/.test(document.querySelector('[data-testid=\"memory-sentence\"]')?.textContent ?? '')", timeout=10000)
    page.wait_for_function("() => /Proposed \\(1\\)/.test(document.querySelector('[data-testid=\"memory-view-proposals\"]')?.textContent ?? '')", timeout=10000)
    head_buttons = page.locator('[data-testid="memory-page"] .wk-calm-head .wk-calm-btn').count()
    pills = page.get_by_test_id("memory-view").get_by_role("radio").all_inner_texts()
    first = rows(page)
    total = page.get_by_test_id("memory-sentence").inner_text()
    review = page.get_by_test_id("memory-view-proposals").inner_text()
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-light.png"))
    check("browse", tabs.index("Memory") == tabs.index("Steering") + 1
          and [r["id"] for r in first] == ["mem-ops", "mem-mac"]
          and "remember 2 things" in total and "1 proposal is waiting" in total and review == "Proposed (1)"
          and pills == ["Active", "Proposed (1)", "Not accepted"] and head_buttons == 0
          and where(page)["tab"] == "memory" and no_hscroll(page),
          tabs=tabs, rows=first, total=total, review=review, pills=pills, head_buttons=head_buttons)
    # The kind and tag filters sit with the quiet search.
    page.get_by_test_id("memories-search-open").click()
    page.get_by_test_id("memory-kind").select_option("episodic")
    by_kind = [r["id"] for r in rows(page)]
    page.get_by_test_id("memory-kind").select_option("all")
    page.get_by_test_id("memories-search").fill("codesigned")
    page.get_by_test_id("memories-search-go").click()
    page.wait_for_function("() => document.querySelectorAll('[data-testid=\"memory-row\"]').length === 1", timeout=10000)
    by_search = [r["id"] for r in rows(page)]
    page.get_by_test_id("memories-clear").click()
    page.wait_for_function("() => document.querySelectorAll('[data-testid=\"memory-row\"]').length === 2", timeout=10000)
    check("filters", by_kind == ["mem-mac"] and by_search == ["mem-mac"], by_kind=by_kind, by_search=by_search)

    # ── 2. Proposals: memory only; approve with an edit ───────────────────────────────
    page.get_by_test_id("memory-view-proposals").click()
    cards = page.locator('[data-testid="proposal-card"]')
    cards.first.wait_for(state="visible", timeout=10000)
    ids = [cards.nth(i).get_attribute("data-proposal-id") for i in range(cards.count())]
    at = where(page)
    card = page.locator('[data-testid="proposal-card"][data-proposal-id="pm-1"]')
    card.get_by_test_id("proposal-edit").click()
    card.get_by_test_id("proposal-edit-text").fill(EDITED)
    page.screenshot(path=str(SHOTS / "desk-memory-proposals.png"))
    card.get_by_test_id("proposal-approve-edited").click()
    note = page.get_by_test_id("proposals-section-note")
    note.wait_for(state="visible", timeout=10000)
    approved_note = note.inner_text()
    card.wait_for(state="detached", timeout=10000)
    # Not accepted: the store keeps the original crew rejected for the edit; the row says what the record names it.
    page.get_by_test_id("memory-view-not-accepted").click()
    page.locator('[data-testid="not-accepted-row"]').first.wait_for(state="visible", timeout=10000)
    na_rows = page.locator('[data-testid="not-accepted-row"]').evaluate_all(
        "els => els.map(e => [e.dataset.proposalId, e.querySelector('[data-testid=not-accepted-line]').textContent])")
    not_accepted_at = where(page)["at"]
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-not-accepted.png"))
    check("not-accepted-memory", [r[0] for r in na_rows] == ["pm-1"] and "named as the original of an accepted edit" in na_rows[0][1]
          and not_accepted_at == "/memory?view=not-accepted", rows=na_rows, at=not_accepted_at)
    page.get_by_test_id("memory-view-memories").click()
    settled(page)
    page.wait_for_function(f"() => [...document.querySelectorAll('[data-testid=\"memory-content\"]')].some(e => e.textContent === {json.dumps(EDITED)})", timeout=10000)
    check("approve-edited", ids == ["pm-1"] and at["at"] == "/memory?view=proposals"
          and approved_note.startswith("Approved with your edit: ")
          and EDITED in [r["content"] for r in rows(page)],
          ids=ids, at=at, note=approved_note)

    # ── 3. Add a memory (the ⋯ menu's first item), then retire it ─────────────────────
    page.get_by_test_id("memory-more-button").click()
    first_item = page.get_by_role("menuitem").first.inner_text()
    page.get_by_test_id("memory-add").click()
    dialog = page.get_by_test_id("memory-add-dialog")
    dialog.wait_for(state="visible", timeout=8000)
    honest = "files it as a memory proposal and you approve it in the same step" in dialog.inner_text()
    dialog.get_by_test_id("memory-add-text").fill(ADDED)
    page.wait_for_function("() => !document.querySelector('[data-testid=\"memory-add-save\"]').disabled", timeout=5000)
    page.screenshot(path=str(SHOTS / "desk-memory-add.png"))
    dialog.get_by_test_id("memory-add-save").click()
    page.get_by_test_id("memories-note").wait_for(state="visible", timeout=10000)
    added_note = page.get_by_test_id("memories-note").inner_text()
    page.wait_for_function(f"() => [...document.querySelectorAll('[data-testid=\"memory-content\"]')].some(e => e.textContent === {json.dumps(ADDED)})", timeout=10000)
    added = next(r for r in rows(page) if r["content"] == ADDED)
    check("add", honest and first_item == "Add a memory…" and added_note.startswith("Added: ") and added["tier"] == "semantic",
          first_item=first_item, note=added_note, added=added)
    row = page.locator(f'[data-testid="memory-row"][data-memory-id="{added["id"]}"]')
    row.get_by_test_id("memory-actions-button").click()
    page.get_by_role("menuitem", name="Retire", exact=True).click()
    page.get_by_test_id("memory-retire-dialog").wait_for(state="visible", timeout=8000)
    page.get_by_test_id("memory-retire-confirm").click()
    row.wait_for(state="detached", timeout=10000)
    retired_note = page.get_by_test_id("memories-note").inner_text()
    left = [r["id"] for r in rows(page)]
    check("retire", retired_note.startswith("Retired: ") and added["id"] not in left and len(left) == 3, note=retired_note, left=left)

    # ── 4. Steer: rules and policy proposals only ─────────────────────────────────────
    open_rail_group(page, "govern")
    page.get_by_test_id("nav-steering").click()
    page.get_by_test_id("steer-surface").wait_for(state="visible", timeout=15000)
    page.wait_for_function("() => /\\d/.test(document.querySelector('[data-testid=\"steer-view-proposals\"]')?.textContent ?? '')", timeout=10000)
    steer_review = page.get_by_test_id("steer-view-proposals").inner_text()
    memory_link = page.get_by_test_id("steer-memories").count()
    steer_head_buttons = page.locator('[data-testid="steer-surface"] .wk-calm-head .wk-calm-btn').count()
    page.get_by_test_id("steer-more-button").click()
    steer_first = page.get_by_role("menuitem").first
    steer_first_item = (steer_first.inner_text(), steer_first.get_attribute("data-testid"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-steer-light.png"))
    page.get_by_test_id("steer-view-proposals").click()
    page.locator('[data-testid="proposals-section"][data-kind="policy"] [data-testid="proposal-card"]').first.wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-steer-proposals.png"))
    kinds = page.locator('[data-testid="proposals-section"]').evaluate_all("els => els.map(e => e.dataset.kind)")
    policy_cards = page.locator('[data-testid="proposal-card"]').evaluate_all("els => els.map(e => e.dataset.proposalId)")
    check("steer", memory_link == 0 and "1" in steer_review and "Memory" not in page.get_by_test_id("steer-rules").inner_text()
          and kinds == ["policy"] and policy_cards == ["pp-1"]
          and steer_head_buttons == 0 and steer_first_item == ("Add a rule…", "steer-add-rule"),
          review=steer_review, kinds=kinds, cards=policy_cards, head_buttons=steer_head_buttons, first_item=steer_first_item)
    # Reject the rule proposal: the store keeps it, and Not accepted lists it for review.
    page.locator('[data-testid="proposal-card"][data-proposal-id="pp-1"]').get_by_test_id("proposal-reject").click()
    page.locator('[data-testid="proposal-card"][data-proposal-id="pp-1"]').wait_for(state="detached", timeout=10000)
    page.get_by_test_id("steer-view-not-accepted").click()
    page.locator('[data-testid="not-accepted-row"]').first.wait_for(state="visible", timeout=10000)
    turned_down = page.locator('[data-testid="not-accepted-row"]').evaluate_all("els => els.map(e => e.dataset.proposalId)")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-steer-not-accepted.png"))
    check("not-accepted-steer", turned_down == ["pp-1"], turned_down=turned_down)

    # ── 5. The old addresses land where they live now ─────────────────────────────────
    landed = {}
    for old, want_tab, want_test in (("/steering/memories", "memory", "memory-page"),
                                     ("/proposals?type=memory", "memory", "memory-proposals"),
                                     ("/steering/dashboard", "steering", "steer-surface")):
        page.goto(f"{origin}{old}", wait_until="networkidle")
        page.get_by_test_id(want_test).wait_for(state="visible", timeout=15000)
        landed[old] = where(page)
        landed[old]["ok"] = landed[old]["tab"] == want_tab
    page.locator('[data-testid="proposals-section"][data-kind="policy"]').wait_for(state="visible", timeout=10000)
    dash_view = page.locator('[data-testid="steer-view-proposals"]').get_attribute("aria-checked") or page.locator('[data-testid="steer-view-proposals"]').get_attribute("aria-pressed")
    check("legacy", all(v["ok"] for v in landed.values()) and landed["/proposals?type=memory"]["at"] == "/memory?view=proposals"
          and landed["/steering/dashboard"]["at"] == "/steering/proposals", landed=landed, dashboard_view=dash_view)

    # ── 6. ⌘K reaches the Memory page ─────────────────────────────────────────────────
    page.goto(f"{origin}/", wait_until="networkidle")
    page.get_by_test_id("desk-rail-search").click()
    page.get_by_test_id("palette-input").wait_for(state="visible", timeout=5000)
    page.keyboard.type("go: memory")
    row = page.locator('[data-testid="palette-row"][href="/memory"]')
    try:
        row.first.wait_for(state="visible", timeout=8000)
    except Exception as e:  # noqa: BLE001
        page.screenshot(path=str(SHOTS / "desk-memory-cmdk.png"))
        fail("cmdk", f"no ⌘K row for /memory: {e}")
    row.first.click()
    page.get_by_test_id("memory-page").wait_for(state="visible", timeout=15000)
    check("cmdk", where(page)["tab"] == "memory")

    # ── 7. Dark: the same page and Steer ──────────────────────────────────────────────
    set_fixture(origin, appearance=DARK)
    page.goto(f"{origin}/?tab=memory", wait_until="networkidle")
    settled(page)
    page.wait_for_function("() => document.documentElement.getAttribute('data-theme') !== 'wicked-light'", timeout=10000)
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-dark.png"))
    page.goto(f"{origin}/?tab=steer", wait_until="networkidle")
    page.get_by_test_id("steer-surface").wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-memory-steer-dark.png"))
    check("dark", no_hscroll(page))

    check("no-errors", not errors, errors=errors[:5])
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
