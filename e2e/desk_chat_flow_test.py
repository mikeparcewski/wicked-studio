"""The chat flow (operator 2026-10-16): New job "should bring to chat flow", and "In the chat view we're not putting
bubbles for the agent messages".

The operator's path, through the real buttons, on the fixture's capable crew (`chat_workspace`):
  1. Desk → New job, from the sidebar and from ⌘K while another chat is open: a NEW chat, unsent, with the `/` command
     list open on its box. Nothing is posted; the chat that was open keeps its draft.
  2. Typing a question there and pressing Send opens ONE chat with ONE message; the draft address becomes the chat's
     own; the operator's words are a bubble on the right and the helper's reply one on the left, marked with who answered.
  3. Each New job is a new chat, also after a reload.
At 1440x700 and on a 390px phone (1 and 3), light and dark; 0 page errors. The older crew's picker and its
"Don't show this again — start in chat" choice are desk_newjob_chat's.

Captures: e2e/shots/desk-chat-flow-*.png. Env: FEEDBACK_PORT (default 4602).
"""
import json
import os
import sys
import urllib.parse
import urllib.request

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4602"))
SHOTS = REPO / "e2e" / "shots"
W, H = 1440, 700

report: dict = {"ok": False, "steps": {}}


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


def chat_posts(origin: str) -> list:
    with urllib.request.urlopen(f"{origin}/__fixture/chat-posts", timeout=10) as res:
        return json.loads(res.read())["posts"]


dist = ensure_build(lambda step, why: check(step, False, error=why))
origin = start_server(PORT, dist)
set_fixture(origin, sessions=True, run_chat_id=True, chat_workspace=True, reset_chat_posts=True, extra_frames=[])

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
BOX = "session-composer-input"

# A bubble: a box with its own background and rounded corners, on one side of the thread.
BUBBLES = """() => {
  const thread = document.querySelector('.wk-chatws-timeline').getBoundingClientRect();
  return [...document.querySelectorAll('[data-testid="user-bubble"], [data-testid="seat-bubble"]')].map((t) => {
    const r = t.getBoundingClientRect();
    return { who: t.dataset.testid === 'user-bubble' ? 'you' : 'helper', agent: t.dataset.agent ?? null,
      side: (r.left - thread.left) < (thread.right - r.right) ? 'left' : 'right', text: t.innerText.replace(/\\s+/g, ' ').slice(0, 120) };
  });
}"""


def theme(page, t: str) -> None:
    page.evaluate("(t) => t === 'dark' ? document.documentElement.removeAttribute('data-theme') : document.documentElement.setAttribute('data-theme', t)", t)
    page.wait_for_timeout(150)


def address(page) -> dict:
    return {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(page.url).query).items()}


def landed_on_new_chat(page, step: str, before: str | None = None) -> str:
    """An unsent chat at its one address, the command list open on its box, no other chat window and no picker."""
    page.wait_for_function("(b) => { const d = new URLSearchParams(location.search).get('draft'); return !!d && d !== b; }", arg=before, timeout=8000)
    page.get_by_test_id(BOX).wait_for(state="visible", timeout=8000)
    page.get_by_test_id("composer-menu-item").first.wait_for(state="visible", timeout=8000)
    got = page.evaluate("""() => ({ workspace: new URLSearchParams(location.search).get('workspace'), box: document.querySelector('[data-testid="session-composer-input"]').value,
      other: document.querySelectorAll('[data-testid^="assist-"], [data-testid="ask-panel"], [data-testid="chat-tray"]').length,
      wizard: document.querySelectorAll('[data-testid="launch-wizard"]').length })""")
    check(step, got == {"workspace": "chat", "box": "/", "other": 0, "wizard": 0}, url=page.url, got=got)
    return address(page)["draft"]


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")

    # 1. New job from the sidebar, then from ⌘K beside a chat that holds a draft.
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.get_by_test_id("desk-rail-new-job").click()
    first = landed_on_new_chat(page, "newjob-is-a-new-chat")
    for t in ("wicked-light", "wicked-dark"):
        theme(page, t)
        page.screenshot(path=str(SHOTS / f"desk-chat-flow-newjob-{t}.png"))
    page.get_by_test_id(BOX).fill("half a thought")
    page.keyboard.press("ControlOrMeta+k")
    page.get_by_test_id("palette-input").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("palette-input").fill("> New job")
    page.keyboard.press("Enter")
    second = landed_on_new_chat(page, "newjob-beside-a-draft", before=first)
    page.go_back()
    page.wait_for_function("(d) => new URLSearchParams(location.search).get('draft') === d", arg=first, timeout=8000)
    check("the-draft-is-kept", page.get_by_test_id(BOX).input_value() == "half a thought" and chat_posts(origin) == [], posts=chat_posts(origin))

    # 2. The first Send opens one chat, at its own address; bubbles on both sides.
    page.get_by_test_id(BOX).fill("why does greet() not trim its input?")
    page.wait_for_function("() => !document.querySelector('[data-testid=\"session-composer-send\"]').disabled")
    page.get_by_test_id("session-composer-send").click()
    try:
        page.get_by_text("Answer 1: why does greet() not trim its input?").wait_for(state="visible", timeout=20000)
    except Exception:
        page.screenshot(path=str(SHOTS / "desk-chat-flow-reply-missing.png"))
        check("reply", False, bubbles=page.evaluate(BUBBLES), url=page.url)
    posts = chat_posts(origin)
    chat_id = posts[0]["body"]["chatId"]
    check("first-send-opens-this-chat", [x["path"] for x in posts] == ["/api/v1/chats", f"/api/v1/chats/{chat_id}/messages"]
          and address(page).get("conversation") == chat_id and "draft" not in address(page), posts=posts, url=page.url)
    bubbles = page.evaluate(BUBBLES)
    for t in ("wicked-light", "wicked-dark", "light", "dark"):
        theme(page, t)
        page.screenshot(path=str(SHOTS / f"desk-chat-flow-bubbles-{t}.png"))
    check("helper-reply-is-a-bubble-on-the-left", [b["who"] for b in bubbles] == ["you", "helper"]
          and bubbles[0]["side"] == "right" and bubbles[1]["side"] == "left" and bubbles[1]["agent"] == "claude", bubbles=bubbles)

    # 3. After a reload, New job is again a new chat.
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.get_by_test_id("desk-rail-new-job").click()
    third = landed_on_new_chat(page, "each-new-job-is-a-new-chat")
    check("nothing-more-was-sent", third not in (first, second) and len(chat_posts(origin)) == 2, posts=chat_posts(origin))
    ctx.close()

    # Phone: New job is the top bar's.
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.get_by_test_id("topbar-new-job").click()
    landed_on_new_chat(page, "phone-newjob-is-a-new-chat")
    over = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    page.screenshot(path=str(SHOTS / "desk-chat-flow-fresh-phone.png"))
    check("phone-no-sideways", over <= 0, over=over)
    ctx.close()

    check("no-page-errors", not errors, errors=errors)
    browser.close()

report["ok"] = True
print(json.dumps(report, indent=2))
