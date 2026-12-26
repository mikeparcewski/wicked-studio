"""crew-0183 (studio 0.16.3): a send in a chat never mounts another chat window.

The operator: "why is chat opening up ask when I kick off a job? Supposed to stay inline - but opens ask, then
redirects to inline chat". Every Send stays in Studio's one chat.

The operator's path on the fixture's capable crew (`chat_workspace`):
  1. Desk → type in "What do you want done?" → Continue in chat: a new chat at its one address, the words waiting
     unsent in its box.
  2. Enter: one chat opens, the draft address becomes its own; the helper answers there.
  3. A second message typed while an answer is still being written is not sent: the words stay in the box, and once the
     answer is in they go exactly once.
Through all of it, a MutationObserver installed before load records any node that IS (or holds) an earlier chat window
(`ask-panel`, `system-chat`, `chat-tray`), and a per-frame probe looks for them too: none ever mounts. Each message
shows exactly once and the fixture saw exactly one POST per send.
At 1440x700 and 390x844, light and dark (the theme set before load); 0 page errors.

Captures: e2e/shots/desk-page-send-<w>x<h>-<theme>-{fresh,answered}.png. Env: FEEDBACK_PORT (default 4611).
"""
import json
import os
import sys
import urllib.request

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4611"))
SHOTS = REPO / "e2e" / "shots"

report: dict = {"ok": False, "steps": {}}


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


def sends(origin: str) -> list:
    """The messages the fixture's chat received, in order."""
    with urllib.request.urlopen(f"{origin}/__fixture/chat-posts", timeout=10) as res:
        return [dict(p["body"], chatId=p["path"].split("/")[-2]) for p in json.loads(res.read())["posts"] if p["path"].endswith("/messages")]


dist = ensure_build(lambda step, why: check(step, False, error=why))
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
DOCK_IDS = ["ask-panel", "system-chat", "chat-tray"]

WATCH = """(() => {
  if (window !== window.top) return;
  const ids = %s;
  window.__dock = [];
  const sel = ids.map((i) => `[data-testid="${i}"]`).join(',');
  const note = (how) => { const el = document.querySelector(sel); if (el) window.__dock.push({ how, id: el.dataset.testid, url: location.pathname, t: performance.now() }); };
  // Each matching node is recorded FROM the mutation record itself (codex r1: one inserted and removed within a task
  // was gone before a document query could see it).
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType !== 1) continue;
      const hit = n.matches?.(sel) ? n : n.querySelector?.(sel);
      if (hit) window.__dock.push({ how: 'mutation', id: hit.dataset.testid, url: location.pathname, t: performance.now() });
    }
  }).observe(document, { childList: true, subtree: true });
  const tick = () => { note('frame'); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
})();""" % json.dumps(DOCK_IDS)

YOU = """(text) => [...document.querySelectorAll('[data-testid="user-bubble"]')]
  .filter((t) => (t.innerText || '').includes(text)).length"""
SENDABLE = "() => !document.querySelector('[data-testid=\"session-composer-send\"]').disabled"


def journey(browser, w: int, h: int, theme: str) -> None:
    phone = w < 768
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, is_mobile=phone, has_touch=phone)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    page.add_init_script(WATCH)
    # Every POST of a message, counted in the browser before the daemon sees it.
    posted: list[str] = []
    page.on("request", lambda r: posted.append(r.post_data or "") if r.method == "POST" and r.url.endswith("/messages") else None)
    tag = f"{w}x{h}-{theme}"
    set_fixture(origin, sessions=True, run_chat_id=True, chat_workspace=True, reset_chat_posts=True, extra_frames=[],
                appearance={"theme": f"wicked-{theme}"})
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")

    def answered(text: str) -> None:
        try:
            page.get_by_text(text).wait_for(state="visible", timeout=20000)
        except Exception:  # noqa: BLE001
            page.screenshot(path=str(SHOTS / f"desk-page-send-{tag}-no-reply.png"))
            check(f"reply-{tag}", False, url=page.url, waited=text)

    # 1. Desk → words → Continue in chat: a new chat, the words unsent.
    words = f"Add a health check endpoint ({tag})"
    page.get_by_test_id("desk-ask-input").fill(words)
    page.get_by_test_id("desk-ask-start").click()
    page.wait_for_url("**/?workspace=chat&draft=*", timeout=8000)
    box = page.get_by_test_id("session-composer-input")
    box.wait_for(state="visible", timeout=8000)
    page.wait_for_timeout(600)
    check(f"lands-unsent-{tag}", box.input_value() == words and sends(origin) == [], value=box.input_value(), posts=len(sends(origin)))
    page.screenshot(path=str(SHOTS / f"desk-page-send-{tag}-fresh.png"))

    # 2. Enter: one chat opens and answers here.
    page.wait_for_function(SENDABLE)
    box.click()
    box.press("Enter")
    answered(f"Answer 1: {words}")
    chat_id = page.evaluate("() => new URLSearchParams(location.search).get('conversation')")
    check(f"first-one-request-{tag}", len(sends(origin)) == 1 and sends(origin)[0]["text"] == words and sends(origin)[0]["chatId"] == chat_id
          and sum(1 for d in posted if words in d) == 1, chat=chat_id, posts=sends(origin), requests=len(posted))

    # 3. A message typed while the answer before it is still being written waits in the box, then goes once.
    early, reply = f"Also log the result ({tag})", f"And add a test for it ({tag})"
    set_fixture(origin, chat_workspace_hold=True)
    box.fill(early)
    page.wait_for_function(SENDABLE)
    box.press("Enter")
    page.wait_for_function("(t) => [...document.querySelectorAll('[data-testid=\"user-bubble\"]')].some((b) => b.innerText.includes(t))", arg=early, timeout=10000)
    box.fill(reply)
    box.press("Enter")
    page.wait_for_timeout(700)
    check(f"waits-and-keeps-the-words-{tag}", len(sends(origin)) == 2 and box.input_value() == reply, posts=len(sends(origin)), box=box.input_value())
    set_fixture(origin, chat_workspace_hold=False)
    answered(f"Answer 2: {early}")
    page.wait_for_function(SENDABLE)
    box.click()
    box.press("Enter")
    answered(f"Answer 3: {reply}")
    check(f"each-request-once-{tag}", [p["text"] for p in sends(origin)] == [words, early, reply]
          and [sum(1 for d in posted if t in d) for t in (words, early, reply)] == [1, 1, 1], posts=[p["text"] for p in sends(origin)], requests=len(posted))
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / f"desk-page-send-{tag}-answered.png"))

    dock = page.evaluate("window.__dock")
    check(f"window-never-mounted-{tag}", dock == [], seen=dock[:5])
    check(f"stays-in-its-chat-{tag}", page.evaluate("() => new URLSearchParams(location.search).get('conversation')") == chat_id, url=page.url)
    check(f"each-message-once-{tag}", [page.evaluate(YOU, t) for t in (words, early, reply)] == [1, 1, 1])
    ctx.close()


with sync_playwright() as p:
    browser = p.chromium.launch()
    for (w, h) in ((1440, 700), (390, 844)):
        for theme in ("light", "dark"):
            journey(browser, w, h, theme)
    set_fixture(origin, appearance=None)
    browser.close()

check("no-page-errors", not errors, errors=errors[:5])
report["ok"] = True
print(json.dumps(report, indent=2))
