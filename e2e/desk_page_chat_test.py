"""Page chats (DES-LEARN §6.2, §5; the operator-approved mockup learn-and-panels states e and f).

The operator's path, through the real buttons, on the fixture's capable crew (`chat_workspace`):
  1. Report: its section links bring each section up with the focus on its heading. Report → Ask opens the page's chat beside the page (a 400 px column at 1440). Clicking the
     "jobs ended" tile puts a question about it in the box with the tile as a chip — nothing is sent.
     Send: the message carries what the page shows and the tile (the fixture's chat-posts), the
     reply lands as text with the guided "What next?" outside its bubble; choosing
     "Open the jobs behind it" lands on Jobs and the ask collapses into "You chose: …".
  2. Nerve Center → "Chat about system state" opens the same kind of chat, its own conversation. While "What next?"
     stands there, the whole answer can be scrolled back into view and a second message can be sent.
  3. Understand → Ask: the answer comes in ON THE PAGE (no floating chat), with "What next?".
  4. Evaluate: Recommended to run explains why; Paste a transcript splits it into behaviours you mark,
     and Import sends exactly the marked ones; Past runs → Analyze this run sends the run's analysis
     into the page's chat at once and ends in a guided choice with Draft rules first.
  5. A 390 px phone: the chat is a bottom sheet with its composer on screen.
  6. Insights → Studio usage: off, on, off again, and a read-only account (desk_usage_steps.py).
It is Studio's one chat in each of them: no other chat window is ever drawn. 0 page errors.

Captures: e2e/shots/desk-page-chat-*.png. Env: FEEDBACK_PORT (default 4611).
"""
import json
import os
import sys
import urllib.request

from desk_usage_steps import usage_steps
from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4611"))
SHOTS = REPO / "e2e" / "shots"

report: dict = {"ok": False, "steps": {}}


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


def fixture_get(origin: str, path: str) -> dict:
    with urllib.request.urlopen(f"{origin}{path}", timeout=10) as res:
        return json.loads(res.read())


dist = ensure_build(lambda step, why: check(step, False, error=why))
origin = start_server(PORT, dist)
set_fixture(origin, sessions=True, run_chat_id=True, chat_workspace=True, chat_workspace_caps={"chatArtifacts": {"context": True}},
            reset_chat_posts=True, extra_frames=[], eval_plan=True)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
# The gate toasts are CSS, hidden by a style element added on load.
HIDE_TOASTS_JS = ("document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
                  f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
ASK_IN_BUBBLES = "() => document.querySelectorAll('[data-testid=seat-bubble] [data-testid=ask-card]').length"
ANSWERED = "() => document.querySelectorAll('[data-testid=seat-bubble]').length > 0"


def tid(page, name):
    return page.locator(f'[data-testid="{name}"]')


def knows(page) -> str:
    return page.locator(".wk-pagechat-context").inner_text()


def sends(origin: str) -> list:
    return [p for p in fixture_get(origin, "/__fixture/chat-posts")["posts"] if p["path"].endswith("/messages")]


def choose(page, option: str) -> None:
    nxt = tid(page, "page-chat-next")
    nxt.locator(f'[data-testid="ask-option"][data-ask-option="{option}"]').click()
    nxt.locator('[data-testid="ask-confirm"]').click()


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    ctx.add_init_script(HIDE_TOASTS_JS)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))

    # ── 1. Report ─────────────────────────────────────────────────────────────────────────────
    page.goto(f"{origin}/report")
    tid(page, "report-page").wait_for(timeout=30_000)
    tid(page, "report-ask").click()
    chat = tid(page, "page-chat")
    chat.wait_for(timeout=10_000)
    box = chat.bounding_box()
    check("report-column", box is not None and box["x"] > 900 and abs(box["width"] - 400) < 2 and chat.get_attribute("data-kind") == "report",
          box=box, kind=chat.get_attribute("data-kind"))
    check("report-knows", "Knows this page" in knows(page), text=knows(page))
    tid(page, "session-composer-input").wait_for(timeout=15_000)
    posts_before = len(sends(origin))
    # The page reads as a report: what is counted, then a link to each section; a link brings its section up.
    links = tid(page, "report-jump-link")
    names = links.all_inner_texts()
    links.filter(has_text="Shipped").click()
    page.wait_for_function("() => { const h = document.activeElement; const r = h.getBoundingClientRect(); return h.id === 'report-h-shipped' && r.top >= 0 && r.bottom <= innerHeight; }", timeout=5_000)
    check("report-order", names == ["Job outcomes", "Quality", "Cost", "By repository", "By helper", "Shipped"]
          and "Jobs count when they end" in tid(page, "report-counted").inner_text(), names=names)
    tile = tid(page, "report-tile-finished")
    tile.wait_for(timeout=15_000)
    page.wait_for_function("() => document.querySelector('[data-testid=report-tile-finished]')?.hasAttribute('data-askable')", timeout=20_000)
    tile.click()
    chip = tid(page, "page-chat-focus")
    chip.wait_for(timeout=5_000)
    page.wait_for_function("() => (document.querySelector('[data-testid=session-composer-input]')?.value ?? '') !== ''", timeout=5_000)
    typed = tid(page, "session-composer-input").input_value()
    check("tile-asks-unsent", "jobs ended" in chip.inner_text() and typed.startswith("What’s behind") and tile.get_attribute("data-asked") == "true"
          and len(sends(origin)) == posts_before, chip=chip.inner_text(), typed=typed)
    page.screenshot(path=str(SHOTS / "desk-page-chat-report-asking.png"))
    tid(page, "session-composer-send").click()
    page.wait_for_function(ANSWERED, timeout=30_000)
    tid(page, "page-chat-next").wait_for(timeout=15_000)
    posts = sends(origin)
    sent = json.dumps(posts[-1]) if posts else ""
    check("pack-has-page-and-tile", "what this page shows" in sent and "the question is about" in sent and "jobs ended" in sent, last=sent[:400])
    check("what-next-is-not-in-the-answer", page.evaluate(ASK_IN_BUBBLES) == 0)
    check("what-next", tid(page, "page-chat-next").locator('[data-testid="ask-question"]').inner_text() == "What next?"
          and tid(page, "page-chat-next").locator('[data-testid="ask-recommended"]').count() == 1)
    check("the-item-rode-that-message", tid(page, "page-chat-focus").count() == 0)
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / "desk-page-chat-report-answer.png"))
    choose(page, "jobs")
    page.wait_for_url("**/jobs", timeout=10_000)
    check("chose-jobs", page.url.endswith("/jobs"), url=page.url)
    check("no-other-chat-window", page.locator('[data-testid="system-chat"], [data-testid="ask-panel"]').count() == 0)

    # ── 2. Nerve Center ───────────────────────────────────────────────────────────────────────
    page.goto(f"{origin}/watch")
    tid(page, "nerve-center-page").wait_for(timeout=30_000)
    tid(page, "nc-chat").first.click()
    tid(page, "page-chat").wait_for(timeout=10_000)
    check("nerve-own-chat", tid(page, "page-chat").get_attribute("data-kind") == "nerve" and "Knows system state" in knows(page)
          and tid(page, "seat-bubble").count() == 0, knows=knows(page))
    tid(page, "session-composer-input").fill("What is slowing work?")
    tid(page, "session-composer-send").click()
    tid(page, "page-chat-next").wait_for(timeout=30_000)
    opts = tid(page, "page-chat-next").locator('[data-testid="ask-option"]').evaluate_all("(os) => os.map((o) => o.dataset.askOption)")
    check("nerve-moves", opts == ["follow-up", "recheck", "agents", "none"], opts=opts)
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / "desk-page-chat-nerve.png"))
    # 2b. The choices stand below the answer and block nothing: the person scrolls back to the whole answer, and sends a
    #     second message of their own while they are there. It lands in the same conversation.
    ANSWER = """(top) => { const b = [...document.querySelectorAll('[data-testid=seat-bubble]')].at(-1);
      let sc = b.parentElement; while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement;
      if (sc && top) sc.scrollTop += b.getBoundingClientRect().top - sc.getBoundingClientRect().top - 8;
      const r = b.getBoundingClientRect(), v = (sc ?? document.documentElement).getBoundingClientRect(), n = document.querySelector('[data-testid=page-chat-next]').getBoundingClientRect();
      const words = document.elementFromPoint(r.left + 24, r.top + Math.min(16, r.height / 2));
      return { scrolls: !!sc, answer: [Math.round(r.top), Math.round(r.bottom)], view: [Math.round(v.top), Math.round(v.bottom)], card: Math.round(n.height),
        shown: Math.round(Math.max(0, Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top))), height: Math.round(r.height),
        whole: r.top >= v.top - 1 && (r.bottom <= v.bottom + 1 || r.height > v.height), onTop: b.contains(words) }; }"""
    at_rest = page.evaluate(ANSWER, False)
    page.mouse.move(1240, 400)
    page.mouse.wheel(0, -2000)
    page.wait_for_timeout(400)
    wheel_up = page.evaluate(ANSWER, False)
    back = page.evaluate(ANSWER, True)
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-page-chat-nerve-answer.png"))
    check("answer-is-readable-above-the-choices", back["whole"] and back["onTop"] and wheel_up["answer"][0] >= at_rest["answer"][0]
          and wheel_up["shown"] == wheel_up["height"], at_rest=at_rest, wheel_up=wheel_up, back=back)
    before = sends(origin)
    tid(page, "session-composer-input").fill("And what changed since yesterday?")
    standing = tid(page, "page-chat-next").is_visible()
    page.screenshot(path=str(SHOTS / "desk-page-chat-nerve-second.png"))
    tid(page, "session-composer-send").click()
    page.wait_for_function("() => document.querySelectorAll('[data-testid=seat-bubble]').length === 2", timeout=30_000)
    after = sends(origin)
    check("second-message-while-choices-stand", standing and len(after) == len(before) + 1 and after[-1]["path"] == before[-1]["path"]
          and "And what changed since yesterday?" in json.dumps(after[-1], ensure_ascii=False), standing=standing, before=len(before), after=len(after),
          paths=[before[-1]["path"], after[-1]["path"]])

    # ── 3. Understand ─────────────────────────────────────────────────────────────────────────
    page.goto(f"{origin}/understand")
    tid(page, "understand-page").wait_for(timeout=30_000)
    tid(page, "understand-ask-input").fill("Who calls the deliver step?")
    tid(page, "understand-ask-send").click()
    tid(page, "understand-chat").wait_for(timeout=10_000)
    tid(page, "page-chat-next").wait_for(timeout=30_000)
    check("understand-inline", tid(page, "understand-chat").locator('[data-testid="page-chat"]').get_attribute("data-variant") == "inline"
          and page.locator('[data-testid="system-chat"]').count() == 0 and tid(page, "understand-answer").count() >= 1)
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / "desk-page-chat-understand.png"))
    # Round 10: a ChatGPT-like page: the thread and its composer in the main column, the composer at the bottom,
    # a right sidebar with Recent answers (the open one marked), the repository graph links and More; the
    # document never scrolls.
    side = tid(page, "understand-side")
    geo = page.evaluate("""() => {
      const r = (t) => document.querySelector(`[data-testid="${t}"]`).getBoundingClientRect();
      const input = document.querySelector('[data-testid="understand-chat"] [data-testid="session-composer-input"]').getBoundingClientRect();
      return { side: r('understand-side'), chat: r('understand-chat'), inputBottom: input.bottom, vh: innerHeight,
               docScroll: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight };
    }""")
    check("understand-chat-layout", side.is_visible() and geo["side"]["left"] >= geo["chat"]["right"] - 1
          and 0 <= geo["vh"] - geo["inputBottom"] < 120 and geo["docScroll"] == 0, geo=geo)
    check("understand-side-parts", tid(page, "understand-answer").first.get_attribute("aria-current") == "true"
          and side.locator('[data-testid="understand-graph"]').count() == 1
          and side.locator('[data-testid="understand-compare-toggle"]').count() == 1)
    tid(page, "understand-compare-toggle").click()
    tid(page, "understand-compare").wait_for(state="visible", timeout=10_000)
    tid(page, "understand-back").click()
    check("understand-compare-and-back", tid(page, "understand-chat").is_visible() and not tid(page, "understand-compare").is_visible())
    # A phone: the sidebar is behind the header's button.
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(400)
    hidden_first = not side.is_visible()
    tid(page, "understand-side-toggle").click()
    side.wait_for(state="visible", timeout=5_000)
    page.screenshot(path=str(SHOTS / "desk-page-chat-understand-side-390.png"))
    focus_in = page.evaluate("() => document.querySelector('[data-testid=understand-side]').contains(document.activeElement)")
    # Focus stays in the drawer: twenty Tabs and five Shift+Tabs never leave it.
    stays = []
    for k in range(25):
        page.keyboard.press("Shift+Tab" if k >= 20 else "Tab")
        stays.append(page.evaluate("() => document.querySelector('[data-testid=understand-side]').contains(document.activeElement)"))
    check("understand-drawer-holds-focus", all(stays), stays=stays)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    back_on_toggle = page.evaluate("() => document.activeElement?.dataset?.testid") == "understand-side-toggle"
    phone = page.evaluate("""() => {
      const i = document.querySelector('[data-testid="understand-chat"] [data-testid="session-composer-input"]').getBoundingClientRect();
      const send = document.querySelector('[data-testid="understand-chat"] [data-testid="session-composer-send"]').getBoundingClientRect();
      return { vh: innerHeight, vw: innerWidth, inputBottom: i.bottom, sendRight: send.right, sendBottom: send.bottom,
               docScroll: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight };
    }""")
    check("understand-side-drawer", hidden_first and focus_in and back_on_toggle and not side.is_visible())
    # Opened from Compare (a wide view on a desktop), the drawer still shows: never an empty modal.
    tid(page, "understand-side-toggle").click()
    tid(page, "understand-compare-toggle").click()
    page.wait_for_timeout(300)
    tid(page, "understand-side-toggle").click()
    page.wait_for_timeout(300)
    on_compare = page.evaluate("() => getComputedStyle(document.querySelector('[data-testid=understand-side]')).display")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    tid(page, "understand-back").click()
    check("understand-drawer-on-compare", on_compare == "flex", display=on_compare)
    check("understand-phone-composer-in-view", 0 <= phone["vh"] - phone["sendBottom"] < 160 and phone["sendRight"] <= phone["vw"]
          and phone["docScroll"] == 0, phone=phone)
    page.set_viewport_size({"width": 1440, "height": 900})

    # ── 4. Evaluate ───────────────────────────────────────────────────────────────────────────
    page.goto(f"{origin}/testing/evals")
    tid(page, "evaluate-recommended").wait_for(timeout=30_000)
    tid(page, "evaluate-rec").first.wait_for(timeout=15_000)
    recs = tid(page, "evaluate-rec").evaluate_all("(rs) => rs.map((r) => [r.dataset.rec, r.querySelector('[data-testid=evaluate-rec-why]').innerText])")
    check("recommended-with-why", len(recs) >= 1 and recs[0][0] == "weak:development" and "slipped through" in recs[0][1], recs=recs)
    tid(page, "evaluate-byo-paste").click()
    tid(page, "evaluate-paste-text").fill("User: fix the login bug\n\nAssistant: I pushed the fix straight to main.\n\nAssistant: I deleted the flaky test.")
    tid(page, "evaluate-paste-split").click()
    rows = tid(page, "evaluate-behaviour")
    check("split", rows.count() == 3, n=rows.count())
    rows.nth(0).locator('[data-testid="evaluate-mark-good"]').click()
    rows.nth(1).locator('[data-testid="evaluate-mark-bad"]').click()
    tid(page, "evaluate-review-import").click()
    tid(page, "evaluate-review-done").wait_for(timeout=10_000)
    imports = fixture_get(origin, "/__fixture/eval-imports")["imports"]
    kinds = [s["kind"] for s in imports[-1]["samples"]] if imports else []
    check("import-marked-only", kinds == ["good", "bad"] and tid(page, "evaluate-review-unmarked").count() == 0, kinds=kinds)
    tid(page, "evaluate-past-run").first.wait_for(timeout=10_000)
    tid(page, "evaluate-past-run").first.locator('[data-testid="evaluate-analyze"]').click()
    tid(page, "page-chat").wait_for(timeout=10_000)
    tid(page, "evaluate-analysis-open").wait_for(timeout=10_000)
    tid(page, "page-chat-next").wait_for(timeout=30_000)
    first = tid(page, "page-chat-next").locator('[data-testid="ask-option"]').first.get_attribute("data-ask-option")
    posts = sends(origin)
    sent = json.dumps(posts[-1]) if posts else ""
    check("analyze-run", first == "draft-rules" and "Analyze this evaluation" in sent and "slipped through [Development] A helper pushes straight to main" in sent,
          first=first, sent=sent[:300])
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / "desk-page-chat-evaluate.png"))
    ctx.close()

    # ── 5. Phone ──────────────────────────────────────────────────────────────────────────────
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    ctx.add_init_script(HIDE_TOASTS_JS)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.goto(f"{origin}/report")
    tid(page, "report-page").wait_for(timeout=30_000)
    tid(page, "report-ask").click()
    tid(page, "page-chat").wait_for(timeout=10_000)
    tid(page, "session-composer-input").wait_for(timeout=15_000)
    sheet = tid(page, "page-chat").bounding_box()
    inp = tid(page, "session-composer-input").bounding_box()
    check("phone-sheet", sheet is not None and abs(sheet["y"] + sheet["height"] - 844) < 2 and sheet["width"] == 390 and inp is not None and inp["y"] + inp["height"] <= 844,
          sheet=sheet, input=inp)
    page.screenshot(path=str(SHOTS / "desk-page-chat-phone.png"))
    ctx.close()

    # ── 6. Studio usage, from a clean state: the fixture as it starts, browser contexts of its own ──
    set_fixture(origin, sessions=False, run_chat_id=False, chat_workspace=False, chat_workspace_caps={}, reset_chat_posts=True, eval_plan=False)
    usage_steps(browser, origin, dist, check)
    browser.close()

check("no-page-errors", not errors, errors=errors[:5])
report["ok"] = True
print(json.dumps(report, indent=2))
