#!/usr/bin/env python3
"""
desk_deck_editor_test.py — P-D1, the `wicked-deck` editor plugin and the host's deck review
(DES-PRESENTATION-EDITOR-001 §3-§4; operator decisions D1, D3, D4, D5, D8) at 1440x700 on the Desk.

Against the in-process fixture: a deck created on project `notes` (`style: ppt`, four slides with stable
`data-slide-id`s, speaker notes on slide 1), bound to the run `r-doc-bound`; crew's editor registry stand-in
lists the `wicked-deck` bundle the served dist carries; the bridge stand-in mirrors interactive's deck ops
(`POST /d/<doc>/api/deck`, one version per op) and review store (`/d/<doc>/api/deck/review`, decisions,
audience, proposals); an audience rewrite is answered by a stand-in for crew's governed edit run.

  1. INLINE: the run's deck is a live preview in the `wicked-deck` plugin: slide 1 and a four-slide inventory.
  2. FILMSTRIP: in full screen, the slides in document order, numbered by place; slide 1's notes under it.
  3. MOVING BETWEEN SLIDES: → / End / Home in the editor, "3 Enter" in the filmstrip; a click on a thumbnail makes the
     slide the subject of the next message (a chip the host words).
  4. MOVE + UNDO: Move up on slide 3 lands ONE version ("Moved slide 3 to after slide 1 — version 2."),
     the strip follows the DOCUMENT (the moved slide is numbered by its new place); the engine got one
     deck op with `expect_head`; Undo puts the order back (version 3).
  5. DUPLICATE, ADD, DELETE: ⌘D, Add slide ▾ "like slide 4", Delete — one version each, the host's words.
  6. NOTES: typed under slide 1 and left — one version; the version's HTML holds them in the notes aside.
  7. TEXT: a click on slide 1's title in the slide, Enter, new words, Enter — "Changed slide 1’s text".
  8. REVIEW (Options → Review): the host's tab lists the slides; Approve slide 1, ask for changes on slide 2 with a
     note. A move keeps slide 1's approval current; an edit to its words shows "approved on version N —
     changed since" (D5). The rail says approvals don't hold up delivery (D4).
  9. AUDIENCE → PROPOSAL → COMPARE → KEEP: "Rewrite it for them" (Executives) sends ONE structural batch on
     the version with `expect_head`; the proposal waits, then (the run lands) compares slide by slide; Keep
     records the audience. A second change (Customers) is Dropped: the version it adapted is back (a fork
     with `expect_head`).
 10. The chat beside the editor is the shared chat, wide and on a phone. PRESENT: Present hides the editor's chrome and the chat drawer (studio#1661); → moves; Esc leaves present first, and the
     drawer is back with the words typed in it.
 11. WHERE A MESSAGE GOES from that chat: to the job where its step reads one ("Message the job"), else a separate question.
 12. A HELPER'S REPLY there reads as in the chat, wide and on a phone. 0 page errors, no horizontal scroll.

Captures: e2e/shots/desk-deck-editor-*.png. Env: FEEDBACK_PORT (default 4389).
"""

import json
import os
import sys
import time
import urllib.request

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4389"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"
PID = "notes"
DECK = "library-deck"
RUN = "r-doc-bound"
SETTLE_MS = 600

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


def post_json(url: str, body: dict) -> dict:
    req = urllib.request.Request(url, method="POST", data=json.dumps(body).encode())
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.loads(res.read() or b"{}")


def get_json(url: str) -> dict:
    with urllib.request.urlopen(url, timeout=10) as res:
        return json.loads(res.read() or b"{}")


dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []

CARD = '[data-testid="plugin-card"][data-editor="wicked-deck"]'
ARTIFACT = """() => { const a = document.querySelector('[data-testid="plugin-card"][data-editor="wicked-deck"]');
  return a ? { surface: a.dataset.surface, key: a.dataset.artifact, protocol: a.dataset.protocol,
               plugin: a.dataset.editor,
               rail: document.querySelectorAll('[data-testid="deck-review"]').length,
               hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth } : null; }"""

CHIPS = """() => [...document.querySelectorAll('[data-testid="composer-chip"]')].map(c => c.dataset.key)"""
STATE = "e => ({ head: e.dataset.head, current: e.dataset.current, n: e.dataset.currentN, count: e.dataset.count, present: e.dataset.present, size: e.dataset.size })"
THUMBS = "bs => bs.map(b => [b.dataset.n, b.dataset.slideId, b.querySelector('.t').innerText])"


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")

    post_json(f"{origin}/api/v1/projects/{PID}/interactive/api/docs", {"name": DECK, "brief": "the pitch, four slides", "style": "ppt"})
    set_fixture(origin, run_chat_id=True, doc_bound_run={"pid": PID, "doc": DECK}, editors=True, extra_frames=[], deck_adapt_ms=600)

    plugin = page.frame_locator(f'{CARD} [data-testid="editor-frame"]')
    stage = plugin.frame_locator('[data-testid="deck-frame"]').first  # the newest (a previous one stays until it loads)
    deck = plugin.locator('[data-testid="deck-editor"]')

    def state() -> dict:
        return deck.evaluate(STATE)

    def thumbs() -> list:
        return plugin.locator('[data-testid="deck-thumb"]').evaluate_all(THUMBS)

    def wait_head(v: int, step: str, timeout_s: float = 20) -> dict:
        t0 = time.time()
        st: dict = {}
        while time.time() - t0 < timeout_s:
            try:
                st = state()
                if st.get("head") == str(v):
                    return st
            except Exception:
                pass
            page.wait_for_timeout(200)
        page.screenshot(path=str(SHOTS / f"desk-deck-editor-{step}-timeout.png"))
        fail(step, {"why": f"the editor never showed version {v}", "state": st,
                    "line": page.locator('[data-testid="page-line"]').all_inner_texts()})
        return st

    def line() -> str:
        return page.get_by_test_id("page-line").inner_text()

    def focus_deck() -> None:
        deck.focus()

    page.goto(f"{origin}/s/run%3A{RUN}", wait_until="networkidle")
    page.locator(f'{CARD}[data-protocol="2"]').wait_for(state="visible", timeout=15000)
    try:
        plugin.locator('[data-testid="deck-frame"]').wait_for(state="visible", timeout=15000)
    except Exception:
        page.screenshot(path=str(SHOTS / "desk-deck-editor-inline-missing.png"))
        fail("inline", "no wicked-deck preview in the run's block")
    a0 = page.evaluate(ARTIFACT)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-inline.png"))
    # ── 1. inline ──────────────────────────────────────────────────────────────────
    check("inline", a0 == {"surface": "card", "key": f"{RUN}:{PID}/{DECK}", "protocol": "2", "plugin": "wicked-deck", "rail": 0, "hscroll": False}
          and state()["count"] == "4"
          and plugin.locator('[data-testid="deck-frame"]').get_attribute("title") == "Slide 1",
          artifact=a0)

    # ── 2. filmstrip ───────────────────────────────────────────────────────────────
    page.locator(CARD).get_by_test_id("plugin-card-full").click()
    page.get_by_test_id("full-shell").wait_for(state="visible", timeout=5000)
    plugin.locator('[data-testid="deck-thumb"]').first.wait_for(state="visible", timeout=5000)
    t2 = thumbs()
    notes2 = plugin.locator('[data-testid="deck-notes"]').input_value()
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-pane.png"))
    check("filmstrip", t2 == [["1", "s1", "Library room booking"], ["2", "s2", "Residents first"], ["3", "s3", "Staff stay in control"], ["4", "s4", "The pilot"]]
          and state()["current"] == "s1" and notes2 == "Open with the waiting-list numbers.", thumbs=t2, notes=notes2)

    # ── 3. moving between slides ───────────────────────────────────────────────────
    focus_deck()
    seen3 = []
    for k in ["ArrowRight", "End", "Home"]:
        page.keyboard.press(k)
        seen3.append(state()["current"])
    # a number then Enter goes to that slide in the FILMSTRIP (a focused composite); elsewhere it is typing
    plugin.locator('[data-testid="deck-thumb"]').first.focus()
    page.keyboard.press("3")
    page.keyboard.press("Enter")
    seen3.append(state()["current"])
    plugin.locator('[data-testid="deck-thumb"][data-slide-id="s3"]').click()
    page.wait_for_function(f"() => [...document.querySelectorAll('[data-testid=\"composer-chip\"]')].some(c => c.dataset.key === 'el:{DECK}/section-2')", timeout=5000)
    check("navigate", seen3 == ["s2", "s4", "s1", "s3"] and f"el:{DECK}/section-2" in page.evaluate(CHIPS), seen=seen3, chips=page.evaluate(CHIPS))

    # ── 4. move + undo ─────────────────────────────────────────────────────────────
    plugin.locator('[data-testid="deck-move-up"]').click()
    wait_head(2, "move")
    l4 = line()
    t4 = thumbs()
    ops4 = get_json(f"{origin}/__fixture/deck-ops")["ops"]
    page.screenshot(path=str(SHOTS / "desk-deck-editor-moved.png"))
    check("move", l4.startswith("Moved slide 3 to after slide 1 — version 2.")
          and [t[1] for t in t4] == ["s1", "s3", "s2", "s4"] and t4[1][0] == "2" and state()["current"] == "s3"
          and ops4[-1] == {"pid": PID, "doc": DECK, "expect_head": 1, "op": {"type": "slide-move", "slide": "s3", "after": "s1"}},
          line=l4, thumbs=t4, op=ops4[-1] if ops4 else None)
    page.get_by_test_id("page-undo").click()
    wait_head(3, "move-undo")
    check("move-undo", "version 3" in line() and [t[1] for t in thumbs()] == ["s1", "s2", "s3", "s4"], line=line(), thumbs=thumbs())

    # ── 5. duplicate, add, delete ──────────────────────────────────────────────────
    focus_deck()
    page.keyboard.press("Home")
    page.keyboard.press("ControlOrMeta+d")
    wait_head(4, "duplicate")
    l5a, t5a, cur5a = line(), thumbs(), state()
    plugin.locator('[data-testid="deck-add"]').click()
    plugin.locator('[data-testid="deck-add-like"][data-slide-id="s4"]').click()
    wait_head(5, "add")
    l5b, t5b, cur5b = line(), thumbs(), state()
    plugin.locator('[data-testid="deck-delete"]').click()
    wait_head(6, "delete")
    l5c, t5c = line(), thumbs()
    check("duplicate-add-delete", l5a.startswith("Duplicated slide 1 — version 4.") and len(t5a) == 5 and cur5a["n"] == "2"
          and t5a[1][2] == "Library room booking" and t5a[1][1] not in ("s1", "s2", "s3", "s4")
          and l5b.startswith("Added a slide after slide 2 — version 5.") and len(t5b) == 6 and cur5b["n"] == "3" and t5b[2][2] == "Slide 3"
          and l5c.startswith("Removed slide 3 — version 6.") and len(t5c) == 5 and [t[2] for t in t5c] == [t[2] for t in t5a],
          duplicate=l5a, add=l5b, delete=l5c, after=t5c)

    # ── 6. notes ───────────────────────────────────────────────────────────────────
    focus_deck()
    page.keyboard.press("Home")
    # In protocol 2 the right panel owns Notes. The full-screen stage is a different iframe.
    tab = page.locator('[data-testid="host-panel-tab"][data-tab="notes"]')
    if tab.get_attribute("aria-expanded") != "true":
        tab.click()
    options = page.frame_locator('[data-testid="host-panel-frame"] [data-testid="editor-frame"]')
    notes = options.locator('[data-testid="deck-notes-tab"] [data-testid="deck-notes"]')
    notes.wait_for(state="visible", timeout=5000)
    notes.fill("Open with the waiting list: 140 residents.")
    focus_deck()
    wait_head(7, "notes")
    l6 = line()
    with urllib.request.urlopen(f"{origin}/api/v1/projects/{PID}/interactive/d/{DECK}/doc/7", timeout=10) as r:
        html7 = r.read().decode()
    import re  # noqa: PLC0415
    s1_notes = re.findall(r'data-notes-for="s1"[^>]*>([^<]*)</aside>', html7)
    check("notes", l6.startswith("Changed slide 1’s notes — version 7.") and s1_notes == ["Open with the waiting list: 140 residents."],
          line=l6, slide1_notes=s1_notes)

    # ── 7. text on the slide ───────────────────────────────────────────────────────
    stage.locator('[data-wid="slide-0-heading-1"]').click()
    plugin.locator('[data-testid="deck-selected-box"]').wait_for(state="visible", timeout=8000)
    page.keyboard.press("Enter")
    page.keyboard.type("Library rooms, booked in seconds")
    page.keyboard.press("Enter")
    wait_head(8, "text")
    l7 = line()
    check("text", l7.startswith("Changed slide 1’s text — version 8.") and thumbs()[0][2] == "Library rooms, booked in seconds", line=l7, thumbs=thumbs())

    def open_review() -> None:
        # Keep the deck on stage while the right panel displays the review controls.
        page.get_by_test_id("host-panel").wait_for(state="visible", timeout=5000)
        page.locator('[data-testid="host-panel-tab"][data-group="section"][data-tab="properties"]').click()
        review = page.locator('[data-testid="host-panel-tab"][data-group="host"][data-tab="review"]')
        if review.get_attribute("aria-expanded") != "true":
            review.click()

    def open_full() -> None:
        if not page.get_by_test_id("full-shell").count():
            page.locator(CARD).get_by_test_id("plugin-card-full").click()
        page.get_by_test_id("full-shell").wait_for(state="visible", timeout=5000)
        plugin.locator('[data-testid="deck-thumb"]').first.wait_for(state="visible", timeout=5000)

    # ── 8. review in the host Options tab ─────────────────────────────────────────────────────
    open_review()
    page.get_by_test_id("deck-review").wait_for(state="visible", timeout=8000)
    page.wait_for_function("() => document.querySelectorAll('[data-testid=\"deck-review-row\"]').length === 5", timeout=8000)
    row = lambda sid: page.locator(f'[data-testid="deck-review-row"][data-slide-id="{sid}"]')  # noqa: E731
    sum0 = page.get_by_test_id("deck-review-summary").inner_text()
    row("s1").get_by_test_id("deck-review-approve").click()
    page.wait_for_function("() => document.querySelector('[data-testid=\"deck-review-row\"][data-slide-id=\"s1\"]')?.dataset.state === 'approved'", timeout=8000)
    row("s2").get_by_test_id("deck-review-ask").click()
    row("s2").get_by_test_id("deck-review-note").fill("Name the branches")
    row("s2").get_by_test_id("deck-review-save-changes").click()
    page.wait_for_function("() => document.querySelector('[data-testid=\"deck-review-row\"][data-slide-id=\"s2\"]')?.dataset.state === 'changes'", timeout=8000)
    b8 = {sid: row(sid).get_by_test_id("deck-review-badge").inner_text() for sid in ("s1", "s2")}
    sum8 = page.get_by_test_id("deck-review-summary").inner_text()
    note8 = page.get_by_test_id("deck-review").inner_text()
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-review.png"))
    open_full()
    # a MOVE keeps slide 1's approval: slide 2 (Residents first, now third) goes down
    plugin.locator(f'[data-testid="deck-thumb"][data-slide-id="s2"]').click()
    plugin.locator('[data-testid="deck-move-down"]').click()
    wait_head(9, "carry-move")
    open_review()
    page.wait_for_function("() => document.querySelector('[data-testid=\"deck-review\"]')?.dataset.version === '9'", timeout=10000)
    page.wait_for_timeout(400)
    after_move = row("s1").get_by_test_id("deck-review-badge").inner_text()
    open_full()
    # an EDIT to slide 1's words shows its approval as changed since
    focus_deck()
    page.keyboard.press("Home")
    stage.locator('[data-wid="slide-0-paragraph-1"]').click()
    plugin.locator('[data-testid="deck-selected-box"]').wait_for(state="visible", timeout=8000)
    page.keyboard.press("Enter")
    page.keyboard.type("A study room in one tap.")
    page.keyboard.press("Enter")
    wait_head(10, "carry-edit")
    open_review()
    page.wait_for_function("() => document.querySelector('[data-testid=\"deck-review-row\"][data-slide-id=\"s1\"]')?.dataset.state === 'stale'", timeout=10000)
    after_edit = row("s1").get_by_test_id("deck-review-badge").inner_text()
    check("review", sum0 == "0 of 5 approved" and b8 == {"s1": "Approved on version 8", "s2": "Changes asked: Name the branches"}
          and sum8 == "1 of 5 approved · 1 asks for changes" and "don’t hold up delivery" in note8
          and after_move == "Approved on version 8" and after_edit == "Approved on version 8 — changed since",
          first=sum0, badges=b8, summary=sum8, after_move=after_move, after_edit=after_edit)

    # ── 9. audience → proposal → compare → keep; then a second, dropped ─────────────
    posts_before = len(get_json(f"{origin}/__fixture/feedback-posts")["posts"])
    page.get_by_test_id("deck-audience-change").click()
    page.locator('[data-testid="deck-audience-preset"][value="exec"]').check()
    page.get_by_test_id("deck-audience-adapt").click()
    page.wait_for_selector('[data-testid="deck-proposal"]', timeout=8000)
    waiting = page.get_by_test_id("deck-proposal").get_attribute("data-state")
    posts = get_json(f"{origin}/__fixture/feedback-posts")["posts"]
    batch = posts[-1] if len(posts) > posts_before else None
    page.wait_for_selector('[data-testid="deck-proposal"][data-state="ready"]', timeout=25000)
    proposed = page.get_by_test_id("deck-proposal").inner_text()
    page.get_by_test_id("deck-proposal-compare").click()
    page.get_by_test_id("deck-compare").wait_for(state="visible", timeout=8000)
    cmp_sum = page.get_by_test_id("deck-compare-summary").inner_text()
    ins = page.locator('[data-testid="deck-compare-words"] ins').all_inner_texts()
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-compare.png"))
    page.get_by_test_id("deck-proposal-keep").click()
    page.wait_for_function("() => !document.querySelector('[data-testid=\"deck-proposal\"]') && document.querySelector('[data-testid=\"deck-audience-label\"]').innerText === 'Executives'", timeout=8000)
    check("audience-keep", waiting == "waiting" and batch is not None and batch["version"] == 10
          and all(i["type"] == "structural-change" and i["instruction"].startswith("Rewrite this slide for executives") for i in batch["items"])
          and len(batch["items"]) == 5 and proposed.startswith("Proposed for Executives: version 11 (from version 10)")
          and cmp_sum.startswith("Version 10 → 11: 5 changed") and any("executives" in t for t in ins),
          batch_items=None if batch is None else [i["selector"] for i in batch["items"]], proposed=proposed, compare=cmp_sum)
    page.get_by_test_id("deck-audience-change").click()
    page.locator('[data-testid="deck-audience-preset"][value="customer"]').check()
    page.get_by_test_id("deck-audience-adapt").click()
    page.wait_for_selector('[data-testid="deck-proposal"][data-state="ready"]', timeout=25000)
    page.get_by_test_id("deck-proposal-drop").click()
    page.wait_for_function("() => !document.querySelector('[data-testid=\"deck-proposal\"]')", timeout=8000)
    dropped_line = page.get_by_test_id("deck-review-line").inner_text()
    m9 = get_json(f"{origin}/api/v1/projects/{PID}/interactive/d/{DECK}/api/versions")
    last9 = sorted(m9["versions"], key=lambda v: v["version"])[-1]
    wait_head(13, "drop")
    check("audience-drop", dropped_line == "Dropped: version 11 is back." and m9["head"] == 13 and last9["parent"] == 11
          and page.get_by_test_id("deck-audience-label").inner_text() == "Executives",
          line=dropped_line, head=m9["head"], last=last9)

    # ── 10. present ────────────────────────────────────────────────────────────────
    open_full()
    drawer = page.get_by_test_id("full-shell-drawer")
    if drawer.count() == 0:
        page.get_by_test_id("full-shell-chat").click()
    drawer.wait_for(state="visible", timeout=8000)
    # The chat beside the editor is the shared one: its frame, one scroll area, the box in view, nothing cut off.
    FRAME = """() => { const d = document.querySelector('[data-testid="full-shell-drawer"]'), r = d.getBoundingClientRect();
      const box = d.querySelector('textarea').getBoundingClientRect(), body = d.querySelector('.wk-full-drawer-body');
      const whose = d.querySelector('[data-testid="run-chat-whose"]'), at = whose.getBoundingClientRect();
      return { whose: whose.innerText, whole: whose.scrollWidth <= whose.clientWidth && at.right <= r.right, shared: d.querySelectorAll('[data-studio-part="ArtifactConversation"]').length, body: body.scrollHeight - body.clientHeight,
               thread: d.querySelector('.wk-editor-history').clientHeight, side: body.scrollWidth - body.clientWidth, inView: box.bottom <= innerHeight && box.left >= r.left && box.right <= r.right,
               page: document.documentElement.scrollWidth <= innerWidth }; }"""
    page.wait_for_timeout(SETTLE_MS)
    frames = {"wide": page.evaluate(FRAME)}
    page.screenshot(path=str(SHOTS / "desk-deck-editor-chat.png"))
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(SETTLE_MS)
    frames["phone"] = page.evaluate(FRAME)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-chat-phone.png"))
    page.set_viewport_size({"width": W, "height": H})
    page.wait_for_timeout(SETTLE_MS)
    check("chat-is-the-shared-one", all(f["whose"] == "This job’s own conversation" and f["whole"] and f["shared"] == 1 and f["body"] <= 1 and f["side"] <= 0 and f["inView"] and f["page"] and f["thread"] >= 90 for f in frames.values()), frames=frames)
    drawer.locator("textarea").first.fill("half a thought about slide 2")
    drawer.locator("textarea").first.press("Escape")
    check("escape-in-the-box-stays", drawer.is_visible() and drawer.locator("textarea").first.input_value() == "half a thought about slide 2")
    plugin.locator('[data-testid="deck-present"]').click()
    page.wait_for_function("() => true")
    t0 = time.time()
    while time.time() - t0 < 5 and state()["present"] != "true":
        page.wait_for_timeout(100)
    pres = state()
    tools_hidden = plugin.locator('[data-testid="deck-tools"]').is_hidden()
    page.keyboard.press("ArrowRight")
    moved = state()["current"] != pres["current"]
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-present.png"))
    # The drawer can be hidden while the empty dock still exposes the job behind it.
    coverage = page.locator(CARD).evaluate("""card => {
        const r = card.getBoundingClientRect()
        const corners = [3, innerWidth - 4].flatMap(x =>
            [3, innerHeight - 4].map(y => card.contains(document.elementFromPoint(x, y))))
        return { edges: [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom], corners }
    }""")
    check("present-covers-the-job", all(abs(x) < 1 for x in coverage["edges"]) and all(coverage["corners"]), coverage=coverage)
    drawer_gone = drawer.is_hidden() and page.get_by_test_id("full-shell-chat").count() == 0
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    after_esc = state()
    a10 = page.evaluate(ARTIFACT)
    check("present", pres["present"] == "true" and tools_hidden and moved and after_esc["present"] == "false" and a10["surface"] == "full",
          present=pres, after_esc=after_esc, artifact=a10)

    drawer.wait_for(state="visible", timeout=8000)
    kept = drawer.locator("textarea").first.input_value()
    check("present-hides-the-chat", drawer_gone and kept == "half a thought about slide 2", hidden=drawer_gone, draft=kept)

    # ── 11. where a message from the drawer goes ───────────────────────────────────
    def open_chat(address: str):
        page.goto(f"{origin}{address}", wait_until="networkidle")
        open_full()
        if page.get_by_test_id("full-shell-drawer").count() == 0:
            page.get_by_test_id("full-shell-chat").click()
        page.get_by_test_id("run-chat-drawer").wait_for(state="visible", timeout=8000)
        return page.get_by_test_id("run-chat-drawer")

    def injected() -> list:
        return get_json(f"{origin}/__fixture/inject-posts")["posts"]

    def asked() -> list:
        return get_json(f"{origin}/__fixture/chat-posts")["posts"]

    APART = "Send asks a separate question"
    # A step that reads a message at its next turn: the line under the box offers the job, and the words go to it alone.
    set_fixture(origin, chat_workspace=True, project_dto=True, doc_bound_run={"pid": PID, "doc": DECK, "power": True}, reset_chat_posts=True)
    chat = open_chat("/s/run%3Ar-doc-bound")
    chat.get_by_text(APART).wait_for(state="visible", timeout=8000)
    chat.get_by_role("button", name="Message the job").click()
    page.get_by_test_id("sheet-message-input").fill("Use fewer words on slide 2")
    page.get_by_test_id("sheet-message-send").click()
    page.get_by_test_id("sheet-message-sent").wait_for(state="visible", timeout=8000)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-chat-job.png"))
    check("a-message-reaches-the-job", injected() == [{"runId": "r-doc-bound", "body": {"message": "Use fewer words on slide 2", "target": "claude"}}]
          and asked() == [], injected=injected(), asked=asked())
    page.keyboard.press("Escape")

    # A step that reads none: the job is not offered, and Send asks a separate question in the chat, once.
    set_fixture(origin, doc_bound_run={"pid": PID, "doc": DECK})
    chat = open_chat("/s/run%3Ar-doc-bound")
    chat.get_by_text(APART).wait_for(state="visible", timeout=8000)
    offered = chat.get_by_role("button", name="Message the job").count()
    chat.get_by_test_id("session-composer-input").fill("Why this order?")
    chat.get_by_test_id("session-composer-send").click()
    page.get_by_text("Answer 1: Why this order?").wait_for(state="visible", timeout=15000)
    sent = [p["body"].get("text") for p in asked() if p["path"].endswith("/messages")]
    check("otherwise-a-separate-question", offered == 0 and sent == ["Why this order?"] and len(injected()) == 1, offered=offered, sent=sent, injected=injected())

    # ── 12. a helper's reply, beside the editor of the job that conversation holds ──────
    held = page.evaluate("() => new URLSearchParams(location.search).get('conversation')")
    set_fixture(origin, doc_bound_run={"pid": PID, "doc": DECK, "chat": held})
    chat = open_chat("/s/run%3Ar-doc-bound/a/r-doc-bound%3Anotes%2Flibrary-deck?size=full")
    reply = chat.get_by_test_id("seat-bubble")
    reply.get_by_text("Answer 1: Why this order?").wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-chat-reply.png"))
    named = reply.get_by_test_id("seat-name").inner_text()
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(SETTLE_MS)
    page.screenshot(path=str(SHOTS / "desk-deck-editor-chat-reply-phone.png"))
    box = reply.bounding_box()
    check("a-reply-reads-like-the-chat", "claude" in named.lower() and reply.is_visible() and box["x"] >= 0 and box["x"] + box["width"] <= 390
          and chat.get_by_test_id("session-continue-chat").is_visible(), named=named, box=box)

    check("no-errors", not errors and not a10["hscroll"], errors=errors[:5])
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
