#!/usr/bin/env python3
"""
desk_chat_moves_test.py — a chat has one place, `/?workspace=chat`, and every saved address of one leads there.
At 1440x700, against the in-process fixture's capable crew (`chat_workspace`).

  1. SAVED LINKS: /chat/new and /p/upload-endpoint/chat open an empty chat, keeping an explicit project; /chat/<id> and
     /s/<id> open that chat; /p/upload-endpoint/chat/r-pay-2 opens the job's chat with that job in view. Nothing is POSTed.
  2. X1 (operator ruling 2026-10-09) stands for the rest: a retired address that is not a chat's, and a malformed chat
     path, show the not-found page with the typed address kept.
  3. FIRST SEND: the sidebar's New chat sends exactly ONE chat open (POST /chats) and one message.
  4. EXACT TARGET: /s/<id>?size=pane#t keeps its own address; "Continue in chat" there leads to THAT chat, and a reply posts
     one message to it, with no second POST /chats.
  6. 0 page errors.

The needs-you stalled-chat row's link (`/s/<chat>`) is pinned in tests/needsYou.test.ts: the
fixture's GET /chats never reports a chat idle past the stall threshold.

Captures: e2e/shots/desk-chat-moves-*.png. Env: FEEDBACK_PORT (default 4481). JSON report; exit 0/1.
"""

import json
import os
import sys
import urllib.parse

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4481"))
W, H = 1440, 700
SHOTS = REPO / "e2e" / "shots"
PID = "upload-endpoint"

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


def chat_posts(posts: list) -> dict:
    opens = [u for u in posts if urllib.parse.urlparse(u).path == "/api/v1/chats"]
    sends = [u for u in posts if urllib.parse.urlparse(u).path.endswith("/messages")]
    return {"opens": opens, "sends": sends}


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
    page.on("pageerror", lambda e: errors.append(str(e)))
    posts: list = []
    page.on("request", lambda r: posts.append(r.url) if r.method == "POST" and "/api/v1/chats" in r.url else None)
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    set_fixture(origin, repo=True, sessions=True, run_chat_id=True, chat_workspace=True, reset_chat_posts=True)

    # ── 1. a saved chat address opens the chat; it never creates one or sends for its owner ─────
    for step, path, want in (
        ("chat-new", "/chat/new", {"workspace": "chat", "draft": "new"}),
        ("project-chat", f"/p/{PID}/chat", {"workspace": "chat", "draft": "new", "project": PID}),
        ("chat-id", "/chat/chat-pay", {"workspace": "chat", "conversation": "chat-pay"}),
        ("session-id", "/s/chat-pay", {"workspace": "chat", "conversation": "chat-pay"}),
        ("chat-run", f"/p/{PID}/chat/r-pay-2", {"workspace": "chat", "conversation": "chat-pay", "job": "r-pay-2"}),
    ):
        page.goto(f"{origin}{path}", wait_until="networkidle")
        try:
            page.wait_for_function("() => location.pathname === '/' && !!document.querySelector('[data-testid=\"session-composer-input\"]')", timeout=15000)
            if want.get("conversation"):
                page.get_by_text("fix the double charge on checkout, then show me").first.wait_for(timeout=15000)
        except Exception as e:  # noqa: BLE001
            page.screenshot(path=str(SHOTS / f"desk-chat-moves-{step}-miss.png"))
            fail(step, f"{e} at {page.url}")
        got = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(page.url).query).items()}
        # The chat adds the project it knows to its own address.
        check(step, {k: got.get(k) for k in want} == want and page.locator(".wk-chatws").count() == 1
              and chat_posts(posts) == {"opens": [], "sends": []}, url=page.url, want=want, posts=posts)
    page.screenshot(path=str(SHOTS / "desk-chat-moves-saved.png"))

    # ── 2. every other retired address, and a malformed one, stays where it was typed ───────────
    for step, path in (("retired-work", "/work"), ("retired-run", "/runs/r-pay-2"), ("retired-project", f"/p/{PID}"), ("malformed-chat", "/chat/new/unknown")):
        page.goto(f"{origin}{path}", wait_until="networkidle")
        page.get_by_test_id("not-found").wait_for(timeout=15000)
        check(step, urllib.parse.urlparse(page.url).path == path
              and page.get_by_test_id("not-found-path").inner_text().strip() == path
              and chat_posts(posts) == {"opens": [], "sends": []}, url=page.url, posts=posts)

    # ── 3. the first send opens one chat ───────────────────────────────────────────────
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.get_by_test_id("desk-rail-chat").click()
    composer = page.get_by_test_id("session-composer-input")
    composer.wait_for(timeout=15000)
    composer.fill("summarize the last 10 commits as release notes")
    page.get_by_test_id("session-composer-send").click()
    try:
        page.get_by_text("Answer 1: summarize the last 10 commits").wait_for(timeout=15000)
    except Exception as e:  # noqa: BLE001
        page.screenshot(path=str(SHOTS / "desk-chat-moves-send-miss.png"))
        fail("first-send", str(e))
    chat_id = page.evaluate("() => new URLSearchParams(location.search).get('conversation') || ''")
    first = chat_posts(posts)
    check("first-send", chat_id not in ("", "new") and len(first["opens"]) == 1 and len(first["sends"]) == 1,
          chat=chat_id, **first)

    # ── 4. an address with a target of its own keeps it; the way on is that chat ────────────────────
    posts.clear()
    page.goto(f"{origin}/s/{urllib.parse.quote(chat_id)}?size=pane#t", wait_until="networkidle")
    landed = urllib.parse.urlparse(page.url)
    check("exact-target-kept", landed.path == "/s/" + urllib.parse.quote(chat_id) and landed.query == "size=pane"
          and landed.fragment == "t" and page.get_by_test_id("not-found").count() == 0, landed=landed.geturl())
    page.get_by_test_id("session-continue-chat").click()
    reply = page.get_by_test_id("session-composer-input")
    try:
        reply.wait_for(timeout=15000)
        page.get_by_text("Answer 1: summarize the last 10 commits").wait_for(timeout=15000)
    except Exception as e:  # noqa: BLE001
        page.screenshot(path=str(SHOTS / "desk-chat-moves-reply-miss.png"))
        fail("reply-goes-to-the-chat", str(e))
    reply.fill("and group them by area")
    page.wait_for_function("() => !document.querySelector('[data-testid=\"session-composer-send\"]').disabled")
    reply.press("Enter")
    page.get_by_text("Answer 2: and group them by area").wait_for(timeout=15000)
    page.screenshot(path=str(SHOTS / "desk-chat-moves-reply.png"))
    got = chat_posts(posts)
    want_send = f"/api/v1/chats/{urllib.parse.quote(chat_id)}/messages"
    check("reply-goes-to-the-chat", got["opens"] == [] and len(got["sends"]) == 1
          and urllib.parse.urlparse(got["sends"][0]).path == want_send, want=want_send, **got)

    check("no-errors", not errors, errors=errors[:5])
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
