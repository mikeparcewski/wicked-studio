"""Studio's chat, through its real buttons, on the fixture's capable crew (`chat_workspace`):

  1. `/` opens the chat; the sidebar's Home opens the Desk, and Back returns to the chat.
  2. The first Send opens ONE chat and sends ONE message; the address names it; a reload keeps it and sends nothing.
  3. History lists it and brings it back; the project and what the helper can read are chosen before the first message.
  4. A dropped file goes with the next message.
  5. A `/` command proposes a job; nothing runs until Start; the job then opens from its own address in this chat.
  6. Another helper takes the chat over; a refused change keeps the words.
  7. End chat keeps the history. The Workflows page says what a workflow is and starts one as an unsent draft in the chat.
     A chat's details offer each repository's two graphs with their state and value, as Understand does, and open them.
  8. A page's Ask is the same chat: it grows to the full screen and back, on the page's own address.
  9. A phone: no sideways scroll, the box and Send are reachable.
 10. A crew without what the chat needs: one plain sentence; the Desk and the jobs still open. A failed read is retried.
 11. A waiting plan is edited in the chat: exactly the edited steps are sent, once; a reload finds the plan again. The next
     change of the plan is edited the same way, its finished step fixed (studio#1653).
 12. Needs you: the start screen lists it, and a delivery is never in "Approve all"; a running chat has one line above the
     box that moves nothing; another job is answered in its row while the chat stays; Undo brings the row back; keyboard and phone.
No part of the earlier chat window is drawn at any point; 0 page errors.

Captures: e2e/shots/desk-chat-workspace-*.png. Env: FEEDBACK_PORT (default 4636).
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

from uxfix_fixture import CHATWS_CATALOG, HIDE_GATE_TOASTS, REPO, TEAM_CATALOG, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4636"))
SHOTS = REPO / "e2e" / "shots"

report: dict = {"ok": False, "steps": {}}


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


def posts(origin: str) -> list:
    """Every write the chat made, in order."""
    with urllib.request.urlopen(f"{origin}/__fixture/chat-posts", timeout=10) as res:
        return json.loads(res.read())["posts"]


def sends(origin: str) -> list:
    return [p for p in posts(origin) if p["path"].endswith("/messages")]


def until(step: str, ok, timeout: float = 15, **detail):
    end = time.time() + timeout
    while time.time() < end:
        got = ok()
        if got:
            return got
        time.sleep(0.1)
    check(step, False, **{k: v() if callable(v) else v for k, v in detail.items()})


dist = ensure_build(lambda step, why: check(step, False, error=why))
origin = start_server(PORT, dist)
set_fixture(origin, chat_workspace=True, run_chat_id=True, project_dto=True, reset_chat_posts=True, extra_frames=[])

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
# Any part of the earlier chat, however briefly it was drawn.
WATCH = """
window.__earlier = [];
const earlier = '[data-testid="ask-panel"], [data-testid="chat-tray"], [data-testid="chat-resize"], [data-testid^="assist-"]';
new MutationObserver(() => document.querySelectorAll(earlier).forEach((el) => window.__earlier.push(el.dataset.testid)))
  .observe(document, { childList: true, subtree: true });
"""
BOX, SEND = "session-composer-input", "session-composer-send"


def new_page(browser, **ctx_args):
    ctx = browser.new_context(device_scale_factor=1, **ctx_args)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(WATCH)
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    return page


def shot(page, name: str) -> None:
    page.screenshot(path=str(SHOTS / f"desk-chat-workspace-{name}.png"))


def query(page) -> dict:
    return {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(page.url).query).items()}


def say(page, words: str) -> None:
    page.get_by_test_id(BOX).fill(words)
    page.wait_for_function("(id) => !document.querySelector(`[data-testid=\"${id}\"]`).disabled", arg=SEND)
    page.get_by_test_id(SEND).click()


def no_earlier(page, step: str) -> None:
    check(step, page.evaluate("() => window.__earlier") == [], drawn=page.evaluate("() => window.__earlier"))


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = new_page(browser, viewport={"width": 1440, "height": 860})

    # 1. The chat is Studio's front page; the Desk is one press away.
    page.goto(f"{origin}/", wait_until="networkidle")
    page.get_by_test_id(BOX).wait_for(state="visible", timeout=15000)
    check("root-is-the-chat", page.locator(".wk-chatws").count() == 1 and page.get_by_test_id("desk-ask").count() == 0, url=page.url)
    shot(page, "new")
    page.get_by_test_id("desk-rail-wordmark").click()
    page.get_by_test_id("desk-ask").wait_for(state="visible", timeout=10000)
    check("home-is-the-desk", query(page) == {"workspace": "desk"}, url=page.url)
    page.go_back()
    page.get_by_test_id(BOX).wait_for(state="visible", timeout=10000)
    check("opening-sends-nothing", posts(origin) == [], posts=posts(origin))

    # 2. One first send, and a reload that keeps the chat.
    say(page, "Where is the upload limit set?")
    page.get_by_text("Answer 1: Where is the upload limit set?").wait_for(state="visible", timeout=15000)
    sent = posts(origin)
    check("first-send", [x["path"].rsplit("/", 1)[-1] for x in sent] == ["chats", "messages"], posts=sent)
    chat = sent[0]["body"]["chatId"]
    check("address-names-the-chat", query(page).get("conversation") == chat and "upload" not in page.url, url=page.url)
    page.reload(wait_until="networkidle")
    page.get_by_text("Answer 1: Where is the upload limit set?").wait_for(state="visible", timeout=15000)
    check("reload-keeps-the-chat", query(page).get("conversation") == chat and len(sends(origin)) == 1, url=page.url)
    shot(page, "answer")

    # 3. A new chat in a project, then History brings the first one back.
    page.get_by_test_id("desk-rail-chat").click()
    page.wait_for_function("() => new URLSearchParams(location.search).has('draft')")
    page.get_by_test_id("chatws-project-button").click()
    page.get_by_role("menuitemradio", name="upload-endpoint").first.click()
    page.get_by_test_id("chatws-context-button").click()
    page.get_by_text("upload-endpoint repositories").first.wait_for(state="visible", timeout=8000)
    page.get_by_role("menuitemradio", name="Platform context").click()
    say(page, "What is this project for?")
    page.get_by_text("Answer 1: What is this project for?").wait_for(state="visible", timeout=15000)
    opened = [x["body"] for x in posts(origin) if x["path"].endswith("/chats")][-1]
    check("project-and-context", opened.get("projectId") == "upload-endpoint" and opened.get("scopeKind") == "system", opened=opened)
    page.get_by_role("button", name="History").click()
    rows = page.get_by_test_id("chat-history-entry")
    rows.first.wait_for(state="visible", timeout=8000)
    check("history-lists-both", rows.count() == 2, rows=rows.all_inner_texts())
    shot(page, "history")
    rows.filter(has_text="Where is the upload limit set?").click()
    page.wait_for_function("(id) => new URLSearchParams(location.search).get('conversation') === id", arg=chat)
    page.get_by_text("Answer 1: Where is the upload limit set?").wait_for(state="visible", timeout=10000)

    # 4. A dropped file rides the next message.
    page.evaluate("""() => { const d = new DataTransfer(); d.items.add(new File(['limit: 20'], 'limits.txt', { type: 'text/plain' }));
      const at = document.querySelector('.wk-chatws');
      for (const type of ['dragover', 'drop']) at.querySelector('[role="region"]').dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: d })); }""")
    page.get_by_role("list", name="Files to attach").get_by_text("limits.txt").wait_for(state="visible", timeout=8000)
    say(page, "Is this file right?")
    page.get_by_text("Answer 2: Is this file right?").wait_for(state="visible", timeout=15000)
    check("file-goes-with-the-message", sends(origin)[-1]["body"].get("attachments") == ["att-1"], last=sends(origin)[-1])

    # 5. A command proposes; only Start runs it.
    before = len(sends(origin))
    say(page, "/bug The limit is ignored for large files")
    passage = page.get_by_test_id("job-passage")
    passage.wait_for(state="visible", timeout=15000)
    asked = [x for x in posts(origin) if x["path"].endswith("/proposals")]
    check("command-proposes-a-job", len(asked) == 1 and asked[0]["body"].get("card") == "bug" and len(sends(origin)) == before
          and passage.get_attribute("data-phase") == "proposed", asked=asked)
    shot(page, "proposal")
    passage.locator('[data-reply="start"], [data-testid="job-passage-reply"][data-id="start"]').first.click()
    until("start-runs-it", lambda: passage.get_attribute("data-run-id") == "r-chat-job-1", phase=lambda: passage.get_attribute("data-phase"))
    page.goto(f"{origin}/s/run%3Ar-chat-job-1", wait_until="networkidle")
    page.wait_for_function("() => new URLSearchParams(location.search).get('job') === 'r-chat-job-1'", timeout=10000)
    check("job-link-opens-its-chat", query(page).get("conversation") == chat, url=page.url)

    # 6. The helper changes for the next answers; a refusal keeps the words.
    def pick(key: str) -> None:
        page.wait_for_function("() => !document.querySelector('[data-testid=\"chat-cli\"]').disabled", timeout=10000)
        page.get_by_test_id("chat-cli").click()
        page.locator(f'[data-testid="chat-cli-option"][data-key="{key}"]').click()
    set_fixture(origin, chat_workspace_handoff="Wait for the current answer.")
    pick("pi")
    count = len(sends(origin))
    say(page, "And who wrote it?")
    page.get_by_text("Wait for the current answer.").wait_for(state="visible", timeout=10000)
    check("refused-change-keeps-the-words", page.get_by_test_id(BOX).input_value() == "And who wrote it?" and len(sends(origin)) == count)
    set_fixture(origin, chat_workspace_handoff="done")
    say(page, "And who wrote it?")
    page.get_by_text("Answer 3: And who wrote it?").wait_for(state="visible", timeout=15000)
    check("helper-changed", sends(origin)[-1]["body"].get("targets") == ["pi"], last=sends(origin)[-1])

    # 7. Ending keeps the history.
    page.get_by_test_id("chatws-end").click()
    page.get_by_test_id("chatws-end-confirm").click()
    page.get_by_role("button", name="Start a new conversation").wait_for(state="visible", timeout=10000)
    page.reload(wait_until="networkidle")
    page.get_by_text("Answer 1: Where is the upload limit set?").wait_for(state="visible", timeout=10000)
    check("ended-keeps-history", page.get_by_test_id(BOX).count() == 0)
    # An old address of this chat still finds it.
    page.goto(f"{origin}/chat/{chat}", wait_until="networkidle")
    page.wait_for_function("(id) => new URLSearchParams(location.search).get('conversation') === id", arg=chat, timeout=10000)
    no_earlier(page, "no-earlier-chat")

    # 7b. The Workflows page says what a workflow is, and its first way to make one is an unsent draft in the chat.
    set_fixture(origin, workflow_catalog=True, chat_workspace_caps={"chatWorkflows": ["workflow-author"]})
    # From a project, by the sidebar, Build & settings and the palette: the page keeps the project.
    def by_sidebar() -> None:
        page.get_by_test_id("rail-sec-toggle-behaviors").click()
        page.get_by_test_id("nav-workflows").click()

    def by_build() -> None:
        page.goto(f"{origin}/build?project=upload-endpoint", wait_until="networkidle")
        page.get_by_test_id("build-link-workflows").click()

    def by_palette() -> None:
        page.keyboard.press("ControlOrMeta+k")
        page.get_by_role("combobox").last.fill("Workflows")
        page.get_by_role("option", name=re.compile("^Workflows")).first.click()

    came = {}
    for how, go in {"build": by_build, "palette": by_palette, "sidebar": by_sidebar}.items():
        page.goto(f"{origin}/p/upload-endpoint", wait_until="networkidle")
        go()
        page.wait_for_function("() => location.pathname === '/workflows'", timeout=8000)
        came[how] = query(page)
    check("workflows-keep-the-project", all(q == {"project": "upload-endpoint"} for q in came.values()), came=came)
    page.get_by_text("A workflow is a list of steps for work you repeat").wait_for(state="visible", timeout=10000)
    page.get_by_role("button", name="Build by hand").wait_for(state="visible", timeout=8000)
    # The library: the chat's tasks with what each makes, a search, the saved ones and every workflow's steps.
    tabs = page.get_by_test_id("workflow-tabs").get_by_role("tab")
    rows = page.get_by_test_id("workflow-choice")
    rows.first.wait_for(state="visible", timeout=8000)
    check("workflow-tabs", tabs.all_inner_texts() == ["In chat", "Saved", "All steps"] and tabs.first.get_attribute("aria-selected") == "true", tabs=tabs.all_inner_texts())
    everything = rows.count()
    shot(page, "workflows")
    page.get_by_role("searchbox", name="Search workflows").fill("/bug")
    check("workflow-search", 0 < rows.count() < everything and page.get_by_test_id("workflow-details").get_by_text("/bug").count() > 0, found=rows.all_inner_texts())
    wrote = len(posts(origin))
    page.get_by_test_id("workflow-use").click()
    page.get_by_test_id(BOX).wait_for(state="visible", timeout=10000)
    page.get_by_test_id("composer-chip").or_(page.locator("textarea", has_text="/bug")).first.wait_for(state="visible", timeout=10000)
    kept = page.get_by_test_id("chatws-project-button").inner_text()
    check("task-opens-unsent", len(posts(origin)) == wrote and query(page).get("workspace") == "chat" and "upload-endpoint" in kept, url=page.url, project=kept)
    shot(page, "workflow-task")
    page.go_back(wait_until="networkidle")
    # Keys alone: to All steps, and its steps with Edit and Duplicate.
    tabs.first.focus()
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    page.get_by_role("heading", name=re.compile("^Steps in ")).wait_for(state="visible", timeout=8000)
    page.get_by_test_id("workflow-edit").get_by_role("button").click()
    check("steps-keep-edit-and-duplicate", page.get_by_role("menuitem").all_inner_texts() == ["Edit", "Duplicate"], items=page.get_by_role("menuitem").all_inner_texts())
    page.keyboard.press("Escape")
    shot(page, "workflow-steps")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(300)
    check("workflows-fit-a-phone", page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
    shot(page, "workflows-phone")
    page.set_viewport_size({"width": 1440, "height": 860})
    wrote = len(posts(origin))
    page.get_by_test_id("workflow-create-chat").click()
    page.get_by_test_id(BOX).wait_for(state="visible", timeout=10000)
    page.get_by_test_id("composer-chip").filter(has_text="Create a workflow").wait_for(state="visible", timeout=10000)
    kept = page.get_by_test_id("chatws-project-button").inner_text()
    check("workflow-draft-is-unsent", len(posts(origin)) == wrote and "upload-endpoint" in kept, posts=posts(origin)[wrote:], project=kept)

    # A project-only workflow and one that replaces a workspace workflow of the same name.
    # Keep the scoped replies on this page, separate from the other chat fixtures.
    project_id = "upload-endpoint"
    workspace_row = {"name": "weekly-brief", "scope": "global", "created_by": "api", "updated_at": 1,
                     "steps": [{"id": "workspace-step", "catalog": "understand"}]}
    project_row = dict(workspace_row, scope=f"project:{project_id}", steps=[{"id": "project-step", "catalog": "understand"}])
    only_row = dict(project_row, name="release-notes")
    scoped_reads, scoped_writes = [], []
    scoped_routes = re.compile(r"/api/v1/(?:catalog|presets(?:/weekly-brief)?(?:\?.*)?|workflows/catalog\?v=2(?:&.*)?)$")

    def scoped_workflows(route) -> None:
        url = urllib.parse.urlparse(route.request.url)
        here = urllib.parse.parse_qs(url.query).get("projectId") == [project_id]
        served = [project_row, only_row] if here else [workspace_row]
        if url.path == "/api/v1/catalog":
            route.fulfill(json={"entries": TEAM_CATALOG})
        elif url.path.endswith("/workflows/catalog"):
            example = next(c for c in CHATWS_CATALOG["cards"] if c["category"] == "yours")
            cards = [dict(example, source="saved", status="available", hidden=False, id=r["name"], title=r["name"],
                          command=None, aliases=[], variant=None, launch={"kind": "run", "workflow": r["name"]}) for r in served]
            route.fulfill(json=dict(CHATWS_CATALOG, cards=CHATWS_CATALOG["cards"] + cards))
        elif route.request.method == "PUT":
            scoped_writes.append(route.request.post_data_json)
            route.fulfill(json={"preset": project_row})
        else:
            scoped_reads.append(here)
            route.fulfill(json={"presets": served})

    page.route(scoped_routes, scoped_workflows)
    page.goto(f"{origin}/workflows?project={project_id}", wait_until="networkidle")
    page.get_by_role("tab", name="Saved", exact=True).click()
    page.get_by_role("button", name="Weekly brief", exact=True).click()
    detail = page.get_by_test_id("workflow-details")
    check("project-workflow-steps", page.get_by_role("button", name="Release notes", exact=True).count() == 1
          and "Step 1: project step" in detail.inner_text() and "workspace step" not in detail.inner_text(), reads=scoped_reads)
    page.get_by_test_id("workflow-edit").get_by_role("button").click()
    page.get_by_role("menuitem", name="Edit", exact=True).click()
    check("project-workflow-editor", page.get_by_label("Step name", exact=True).input_value() == "project-step")
    page.get_by_role("button", name="Save preset", exact=True).click()
    page.get_by_test_id("workflow-use").wait_for(state="visible", timeout=10000)
    check("project-workflow-save", scoped_writes == [{"steps": project_row["steps"], "projectId": project_id}]
          and scoped_reads.count(True) >= 2, reads=scoped_reads, writes=scoped_writes)
    wrote = len(posts(origin))
    page.get_by_test_id("workflow-use").click()
    page.get_by_test_id("composer-chip").filter(has_text="Weekly brief").wait_for(state="visible", timeout=10000)
    check("project-workflow-opens-unsent", len(posts(origin)) == wrote and query(page).get("project") == project_id
          and project_id in page.get_by_test_id("chatws-project-button").inner_text(), url=page.url)
    page.unroute(scoped_routes, scoped_workflows)

    # From the workspace there is no project to keep.
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    by_sidebar()
    page.get_by_test_id("workflow-create-chat").click()
    page.get_by_test_id("composer-chip").filter(has_text="Create a workflow").wait_for(state="visible", timeout=10000)
    free = page.get_by_test_id("chatws-project-button").inner_text()
    check("workspace-workflow-has-no-project", "upload-endpoint" not in free, project=free)
    set_fixture(origin, workflow_catalog=False, chat_workspace_caps={})

    # 7c. The repositories a chat reads: each graph says its state and value before it is opened.
    set_fixture(origin, chat_scope=True, repo=True, repo_member=True, requirements={"studio-api": []}, requirements_header={"studio-api": {"graphBuild": {"generation": 2, "coverage": None, "behind": True}}},
                graph_kinds={"studio-api": [{"kind": "File", "count": 2}, {"kind": "Function", "count": 5}]})
    page.get_by_test_id("desk-rail-chat").click()
    page.wait_for_function("() => new URLSearchParams(location.search).has('draft')")
    page.get_by_test_id("chatws-project-button").click()
    page.get_by_role("menuitemradio", name="upload-endpoint").first.click()
    say(page, "Who calls the upload handler?")
    page.get_by_text("Answer 1: Who calls the upload handler?").wait_for(state="visible", timeout=15000)
    with page.expect_response(lambda r: "/governance/graph?" in r.url) as graph_read:
        page.get_by_test_id("chat-scope-repos").locator("summary").click()
    check("graphs-read-on-opening", graph_read.value.ok)
    code, reqs = page.get_by_test_id("understand-graph-open"), page.get_by_test_id("understand-graph-req")
    until("graph-values", lambda: "7 symbols" in code.inner_text() and "build 2" in reqs.inner_text() and "behind" in reqs.inner_text(),
          code=code.inner_text, reqs=reqs.inner_text)
    shot(page, "graphs")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(800)
    if not code.is_visible():
        page.get_by_role("button", name="Show chat intelligence").click()
        if not code.is_visible():
            page.get_by_test_id("chat-scope-repos").locator("summary").click()
    code.wait_for(state="visible", timeout=8000)
    check("graphs-fit-a-phone", page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
    shot(page, "graphs-phone")
    page.set_viewport_size({"width": 1440, "height": 860})
    reqs.click()
    opened_view = page.get_by_role("button", name="Domain", exact=True, pressed=True)
    opened_view.wait_for(state="visible", timeout=8000)
    page.keyboard.press("Escape")
    opened_view.wait_for(state="detached", timeout=8000)
    set_fixture(origin, chat_scope=False, repo=False, repo_member=False, requirements=None, requirements_header=None, graph_kinds=None)

    # 8. The same chat beside a page.
    page.goto(f"{origin}/repos", wait_until="networkidle")
    page.get_by_test_id("repos-page-ask").click()
    page.get_by_test_id("page-chat").get_by_test_id(BOX).fill("Half a thought")
    page.get_by_role("button", name="Expand conversation").click()
    page.wait_for_function("() => document.querySelector('[data-testid=\"page-chat\"]').dataset.expanded === 'true'")
    check("page-chat-expands", page.url.endswith("/repos") and page.get_by_test_id(BOX).input_value() == "Half a thought", url=page.url)
    shot(page, "page-expanded")
    page.get_by_role("button", name=re.compile("^Back to")).click()
    page.wait_for_function("() => document.querySelector('[data-testid=\"page-chat\"]').dataset.expanded === undefined")
    check("page-chat-returns", page.url.endswith("/repos") and page.get_by_test_id(BOX).input_value() == "Half a thought" and page.locator(".wk-chatws").count() == 1)
    no_earlier(page, "no-earlier-chat-on-pages")
    page.context.close()

    # 9. A phone.
    phone = new_page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    phone.goto(f"{origin}/", wait_until="networkidle")
    phone.get_by_test_id(BOX).wait_for(state="visible", timeout=15000)
    over = phone.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    foot = phone.evaluate("(id) => { const r = document.querySelector(`[data-testid=\"${id}\"]`).getBoundingClientRect(); return [r.left, r.right, r.bottom, innerWidth, innerHeight]; }", SEND)
    check("phone-fits", over <= 0 and foot[0] >= 0 and foot[1] <= foot[3] and foot[2] <= foot[4], over=over, send=foot)
    check("phone-has-one-box", phone.get_by_test_id("ask-launcher").count() == 0)
    shot(phone, "phone")
    say(phone, "Hello from a phone")
    phone.get_by_text("Answer 1: Hello from a phone").wait_for(state="visible", timeout=15000)
    no_earlier(phone, "no-earlier-chat-on-a-phone")
    phone.context.close()

    # 10. A crew that lacks one thing the chat needs, then one that does not answer.
    old = new_page(browser, viewport={"width": 1440, "height": 860})
    for missing in ("chatList", "chatJobProposals", "workflowCatalogV2"):
        set_fixture(origin, chat_workspace_caps={missing: False})
        old.goto(f"{origin}/?workspace=chat", wait_until="networkidle")
        note = old.get_by_test_id("chatws-unavailable")
        note.wait_for(state="visible", timeout=10000)
        check(f"old-crew-without-{missing}", "Update wicked-crew to use chat." in note.inner_text() and old.get_by_test_id(BOX).count() == 0, note=note.inner_text())
    shot(old, "old-crew")
    old.get_by_test_id("chatws-open-desk").click()
    old.get_by_test_id("desk-ask").wait_for(state="visible", timeout=10000)
    old.goto(f"{origin}/s/run%3Ar-chat-job-1", wait_until="networkidle")
    old.get_by_test_id("session").wait_for(state="visible", timeout=10000)
    check("old-crew-keeps-desk-and-jobs", "/s/run%3Ar-chat-job-1" in old.url, url=old.url)
    set_fixture(origin, chat_workspace_caps={}, health_fail=True)
    old.goto(f"{origin}/?workspace=chat", wait_until="domcontentloaded")
    old.get_by_test_id("chatws-retry").wait_for(state="visible", timeout=15000)
    set_fixture(origin, health_fail=False)
    old.get_by_test_id("chatws-retry").click()
    old.get_by_test_id(BOX).wait_for(state="visible", timeout=15000)
    check("failed-read-is-retried", True)
    no_earlier(old, "no-earlier-chat-on-an-old-crew")
    old.context.close()

    # 11. A plan that waits is edited where the person is: in the chat.
    plan_page = new_page(browser, viewport={"width": 1440, "height": 860})
    plan_page.goto(f"{origin}/?workspace=chat", wait_until="networkidle")
    plan_page.get_by_test_id(BOX).wait_for(state="visible", timeout=15000)
    say(plan_page, "The upload limit looks wrong")
    plan_page.get_by_text("Answer 1: The upload limit looks wrong").wait_for(state="visible", timeout=15000)
    say(plan_page, "/bug Fix the upload limit")
    job = plan_page.get_by_test_id("job-passage")
    job.wait_for(state="visible", timeout=15000)
    set_fixture(origin, chat_workspace_plan=1, chat_workspace_caps={"gateActions": True}, reset_gate_posts=True)
    job.locator('[data-reply="start"], [data-testid="job-passage-reply"][data-id="start"]').first.click()
    until("the-job-started", lambda: job.get_attribute("data-run-id") == "r-chat-job-2", run=lambda: job.get_attribute("data-run-id"))
    rows = plan_page.get_by_test_id("plan-step")

    def order() -> list:
        return rows.evaluate_all("els => els.map((el) => el.dataset.catalog)")

    def answers() -> list:
        with urllib.request.urlopen(f"{origin}/__fixture/gate-posts", timeout=10) as res:
            return [x["body"] for x in json.loads(res.read())["posts"] if x["runId"] == "r-chat-job-2"]

    def edit_plan(rev: int) -> None:
        # From the chat's own address, after a reload: the same plan is there to edit.
        plan_page.reload(wait_until="networkidle")
        plan_page.get_by_role("list", name=f"Plan version {rev}").wait_for(state="visible", timeout=15000)
        plan_page.get_by_test_id("job-passage-plan-edit").click()
        rows.first.wait_for(state="visible", timeout=10000)
        # Inline it lists the steps; a click opens the same editor beside the chat, where they move.
        plan_page.locator('[data-testid="artifact"][data-kind="plan"]').get_by_test_id("artifact-open").click()
        plan_page.locator('[data-testid="artifact"][data-kind="plan"]:not([data-size="inline"])').wait_for(state="visible", timeout=10000)

    # Every answer of the plan's card, each brought into view: what a press at its middle and at its edges would hit.
    COVERED = """() => {
      const card = document.querySelector('[data-testid="job-passage-plan-card"]');
      const buttons = [...card.querySelectorAll('[role="radio"], [data-testid="session-proposal-go"]')].filter((b) => b.getClientRects().length > 0);
      const covered = buttons.filter((b) => {
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return [0.05, 0.5, 0.95].some((x) => { const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2); return hit === null || !b.contains(hit); });
      });
      return { buttons: buttons.length, covered: covered.map((b) => b.innerText) };
    }"""

    edit_plan(1)
    plan_page.wait_for_timeout(900)  # the editor's opening animation: until it ends a hit test finds the page, not a button
    seen = plan_page.evaluate(COVERED)
    check("no-answer-is-covered", seen["buttons"] >= 4 and seen["covered"] == [], seen=seen)
    small = new_page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    small.goto(plan_page.url, wait_until="networkidle")
    small.get_by_test_id("job-passage-plan-edit").tap()
    small.get_by_test_id("artifact-open").tap()
    small.locator('[data-testid="artifact"][data-kind="plan"]:not([data-size="inline"])').wait_for(state="visible", timeout=10000)
    small.wait_for_timeout(900)
    seen = small.evaluate(COVERED)
    check("no-answer-is-covered-on-a-phone", seen["buttons"] >= 4 and seen["covered"] == []
          and small.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), seen=seen)
    shot(small, "plan-phone")
    small.context.close()
    check("plan-opens-in-the-chat", urllib.parse.urlparse(plan_page.url).path == "/" and order() == ["build", "test", "deliver"], url=plan_page.url, order=order())
    rows.filter(has_text="Test").get_by_test_id("plan-step-up").click()
    check("editing-sends-nothing", order() == ["test", "build", "deliver"] and answers() == [], order=order(), sent=answers())
    shot(plan_page, "plan-edited")
    plan_page.get_by_test_id("session-proposal-go").click()
    until("edited-plan-goes-out", lambda: len(answers()) == 1, timeout=20, sent=answers)
    plan_page.wait_for_timeout(1500)
    check("exactly-the-edited-steps", answers() == [{"approve": True, "plan": {"steps": [{"catalog": "test"}, {"catalog": "build"}]},
                                                     "ord": 1, "planRev": 1, "gateSeq": 1}], sent=answers())
    # The same plan approved as it is: the version alone, no steps.
    set_fixture(origin, reset_gate_posts=True)
    plan_page.reload(wait_until="networkidle")
    plan_page.locator('[data-testid="job-passage-reply"][data-reply="approve"]').click()
    until("plain-approval-goes-out", lambda: len(answers()) == 1, timeout=20, sent=answers)
    plan_page.wait_for_timeout(1500)
    check("plain-approval-carries-no-steps", answers() == [{"approve": True, "ord": 1, "planRev": 1, "gateSeq": 1}], sent=answers())
    check("no-page-errors", not errors, errors=errors)

    # Crew proposes another change after the edited plan. The events alone no longer list its steps, so Studio reads them
    # from the run (studio#1653).
    set_fixture(origin, chat_workspace_plan=3, reset_gate_posts=True)
    plan_page.reload(wait_until="networkidle")
    until("next-change-can-be-edited", lambda: plan_page.get_by_test_id("job-passage-plan-edit").count() == 1,
          passage=lambda: plan_page.get_by_test_id("job-passage").inner_text()[:400])
    edit_plan(3)
    check("next-change-keeps-the-finished-step", order() == ["test", "build", "review", "deliver"]
          and rows.first.get_attribute("data-fixed") == "done", order=order(), first=rows.first.get_attribute("data-fixed"))
    rows.filter(has_text="Review").get_by_test_id("plan-step-up").click()
    plan_page.get_by_test_id("session-proposal-go").click()
    until("next-edit-goes-out", lambda: len(answers()) == 1, timeout=20, sent=answers)
    plan_page.wait_for_timeout(1500)
    check("exactly-the-next-edited-steps", answers() == [{"approve": True, "plan": {"steps": [{"catalog": "test"}, {"catalog": "review"}, {"catalog": "build"}]},
                                                          "ord": 2, "planRev": 3, "gateSeq": 3}], sent=answers())
    plan_page.context.close()

    check("no-page-errors-after-the-next-change", not errors, errors=errors)

    # 12. Needs you, in the chat.
    def waits(**over) -> None:
        set_fixture(origin, chat_workspace_plan=0, chat_workspace_caps={}, wave1=True, wave2b=True, gate_now=[], status_over={},
                    trust_rules=True, reset_gate_posts=True, **over)

    def gate_posts() -> list:
        with urllib.request.urlopen(f"{origin}/__fixture/gate-posts", timeout=10) as res:
            return [(x["runId"], x["body"]) for x in json.loads(res.read())["posts"]]

    def need(pg, key: str):
        return pg.locator(f'[data-testid="chat-needs"] [data-testid="need-row"][data-key="{key}"]')

    waits(simple_gates=["g1", "g2"])
    needs = new_page(browser, viewport={"width": 1440, "height": 860})
    needs.goto(f"{origin}/?workspace=chat", wait_until="networkidle")
    group = need(needs, "group:approval")
    group.wait_for(state="visible", timeout=15000)
    check("start-screen-lists-needs", needs.get_by_test_id("chat-needs").get_attribute("data-form") == "full"
          and needs.locator(".wk-chatws-timeline").evaluate("el => el.scrollTop") == 0, form=needs.get_by_test_id("chat-needs").get_attribute("data-form"))
    shot(needs, "needs-start")
    group.get_by_test_id("need-group-toggle").click()
    text = group.inner_text()
    group.get_by_test_id("need-group-approve-all").click()
    until("approve-all-goes-out", lambda: len(gate_posts()) >= 2, timeout=25, sent=gate_posts)
    needs.wait_for_timeout(2500)
    check("approve-all-has-no-delivery", sorted(r for r, _ in gate_posts()) == ["g1", "g2"] and "r-trust-deliver" not in text
          and all(b.get("approve") is True for _, b in gate_posts()), sent=gate_posts(), group=text)
    needs.get_by_test_id("chat-needs-desk").click()
    needs.wait_for_url("**/needs", timeout=10000)

    waits(simple_gates=["g1"])
    needs.goto(f"{origin}/?workspace=chat", wait_until="networkidle")
    say(needs, "What is waiting?")
    needs.get_by_text("Answer 1: What is waiting?").wait_for(state="visible", timeout=15000)
    address = needs.url
    toggle = needs.get_by_test_id("chat-needs-toggle")
    toggle.wait_for(state="visible", timeout=10000)
    place = lambda pg: pg.get_by_test_id(BOX).evaluate("el => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width)]; }")
    needs.get_by_test_id(BOX).fill("half a thought")
    before = place(needs)
    shot(needs, "needs-line")
    # By keyboard: Enter opens it, Escape closes it and stays on its button.
    toggle.focus()
    needs.keyboard.press("Enter")
    needs.get_by_test_id("chat-needs-panel").wait_for(state="visible", timeout=5000)
    opened_place = place(needs)
    needs.keyboard.press("Escape")
    needs.get_by_test_id("chat-needs-panel").wait_for(state="hidden", timeout=5000)
    check("line-moves-nothing-and-takes-keys", before == opened_place == place(needs)
          and needs.evaluate("() => document.activeElement.dataset.testid") == "chat-needs-toggle", before=before, opened=opened_place)
    toggle.click()
    row = need(needs, "gate:g1")

    def approve() -> None:
        row.get_by_test_id("need-answer").click()
        needs.locator('[data-testid="need-choice"][data-choice="approve"]').click()
        needs.get_by_test_id("inline-undo").first.wait_for(state="visible", timeout=5000)

    row.wait_for(state="visible", timeout=8000)
    shot(needs, "needs-open")
    approve()
    needs.get_by_test_id("inline-undo").first.get_by_role("button", name="Undo").click()
    row.get_by_test_id("need-answer").wait_for(state="visible", timeout=8000)
    needs.wait_for_timeout(11500)
    check("undo-brings-the-row-back", gate_posts() == [] and row.count() == 1, sent=gate_posts())
    approve()
    until("answer-goes-out", lambda: len(gate_posts()) == 1, timeout=20, sent=gate_posts)
    check("answered-in-the-row", [(r, b.get("approve")) for r, b in gate_posts()] == [("g1", True)] and needs.url == address
          and needs.get_by_test_id(BOX).input_value() == "half a thought" and place(needs) == before, sent=gate_posts(), url=needs.url, box=place(needs))
    needs.context.close()

    waits(simple_gates=["g1"])
    small = new_page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    small.goto(address, wait_until="networkidle")
    small.get_by_test_id("chat-needs-toggle").tap()
    need(small, "gate:g1").wait_for(state="visible", timeout=10000)
    panel = small.get_by_test_id("chat-needs-panel").evaluate("el => { const r = el.getBoundingClientRect(); return [r.left, r.right, r.top, innerWidth]; }")
    size = small.get_by_test_id("chat-needs-toggle").evaluate("el => el.getBoundingClientRect().height")
    check("needs-fit-a-phone", panel[0] >= 0 and panel[1] <= panel[3] and panel[2] >= 0 and size >= 44
          and small.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), panel=panel, height=size)
    shot(small, "needs-phone")
    small.context.close()

    check("no-page-errors-with-needs", not errors, errors=errors)
    browser.close()

report["ok"] = True
print(json.dumps(report, indent=2))
