#!/usr/bin/env python3
"""
desk_sidebar_test.py — THE SIDEBAR (operator 2026-12-21 and 2026-12-23) in a real browser, on the in-process fixture:

  1. ORDER: New, Search, Insights, Projects +, Repositories +, Apps +, then Recents (a heading that links to Jobs, with a
     filter and no plus), then Learn, Governance, Behaviors, Settings, and Nerve Center last. No old heading or button.
  2. NEW opens an unsent chat in the project on screen (its name says so); outside a project, in none. Nothing is sent.
  3. PLUS: New project opens its window; Add a repository and Create an app open their forms in the project on screen.
  4. GOVERNANCE, BEHAVIORS and the RECENTS FILTER open to the RIGHT, beside the sidebar, level with their button and
     inside the window, by mouse and by keyboard. Escape closes and gives focus back; a click elsewhere closes; opening
     one closes the other. A short window pushes the list up instead of cutting it.
  5. EVERY PAGE of the old sidebar is still reached by pressing: Jobs, Understand and Build & settings among them; the
     button of the open page's group is marked, and the page in its list. SCHEDULES: Settings leads to their one place,
     with the review and the evaluations; a change is saved and is there after a reload, also on a phone.
  6. NERVE CENTER is one line. Its overview is hidden at rest and shows on hover and on keyboard focus. A number shows
     when something needs a look; a live connection that is down is not counted: alone it shows a
     warning sign.
  7. NEW, SEARCH, INSIGHTS and PROJECTS stay while the rest scrolls; the foot stays on screen.
  8. THE ICON RAIL: 56 px, remembered; every control a named icon with a tooltip, in the same order; a group opens
     beside it; a press on an empty part unfolds it; Nerve Center keeps its colour. An old saved value is read.
  9. A PHONE keeps the full drawer; a group opens in place under its button; Escape closes only the group first.
 10. 0 page errors.

Captures: e2e/shots/desk-sidebar-{full,govern,behaviors,filter,nerve,nerve-lost-connection,nerve-only-lost-connection,icons,
icons-menu}-1440x900.png, desk-sidebar-drawer-390x844.png. Env: FEEDBACK_PORT (default 4717).
"""

import json
import os
import sys
import urllib.parse

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, open_rail_group, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4717"))
W, H = 1440, 900
SHOTS = REPO / "e2e" / "shots"
KEY = "studio.sidebar.v1"
PROJECT = "alpha"

report: dict = {"ok": False, "steps": {}}


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok:
        print(json.dumps(report, indent=2))
        sys.exit(1)


GONE = ["desk-rail-new-job", "nav-jobs", "nav-understand", "desk-rail-build", "rail-nav-work", "rail-nav-insight", "rail-recent-toggle",
        "rail-recent-expand", "rail-sec-toggle-work", "rail-sec-toggle-insight", "rail-sec-home-work", "rail-sec-home-insight", "rail-sec-home-govern"]
WANT = ["desk-rail-chat", "desk-rail-search", "nav-report", "nav-projects", "desk-rail-new-project", "nav-repos", "rail-add-repos",
        "nav-apps", "rail-add-apps", "rail-all-jobs", "rail-recent-filter", "nav-learn", "rail-sec-toggle-govern",
        "rail-sec-toggle-behaviors", "rail-workspace-settings", "desk-rail-nerve"]
# The controls as the eye meets them: top to bottom, then left to right on one line.
SEEN = """(ids) => { const rail = document.querySelector('[data-testid="session-rail"]');
  const at = ids.map((id) => [id, rail.querySelector(`[data-testid="${id}"]`)]).filter(([, e]) => e && e.getClientRects().length > 0)
    .map(([id, e]) => { const b = e.getBoundingClientRect(); return { id, y: b.top + b.height / 2, x: b.left, text: e.innerText.trim() }; });
  at.sort((a, b) => Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x); return at; }"""
PLACE = """([button, list]) => { const b = document.querySelector(`[data-testid="${button}"]`), l = document.querySelector(list);
  const r = document.querySelector('[data-testid="session-rail"]').getBoundingClientRect(), bb = b.getBoundingClientRect(), lb = l.getBoundingClientRect();
  const first = l.querySelector('.wk-rail-filter-head, a')?.getBoundingClientRect() ?? null;  // its first line
  const top = document.elementFromPoint(lb.left + lb.width / 2, lb.top + Math.min(20, lb.height / 2));
  return { expanded: b.getAttribute('aria-expanded'), controls: !!document.getElementById(b.getAttribute('aria-controls') ?? '')?.isSameNode(l),
    gap: Math.round(lb.left - r.right), left: lb.left, top: lb.top, bottom: lb.bottom, right: lb.right, button: bb.top + bb.height / 2,
    first: first ? first.top + first.height / 2 : null, onTop: l.contains(top), h: innerHeight, w: innerWidth }; }"""
FOCUS = "() => document.activeElement?.dataset?.testid ?? null"
STORED = f"() => JSON.parse(localStorage.getItem({json.dumps(KEY)}) ?? 'null')"
CURRENT = """() => ({ pages: [...document.querySelectorAll('[data-testid="session-rail"] [aria-current="page"]')].map((e) => e.dataset.testid),
  groups: [...document.querySelectorAll('[data-testid="session-rail"] [aria-current="true"]')].map((e) => e.dataset.testid) })"""

dist = ensure_build(lambda step, why: check(step, False, error=why))
origin = start_server(PORT, dist)

from playwright.sync_api import expect, sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
sent: list[str] = []


def new_page(browser, w: int, h: int, **extra):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, **extra)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: sent.append(f"{r.method} {r.url}") if r.method == "POST" and "/chats" in r.url else None)
    page.add_init_script(
        "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    page.route(f"**/api/v1/projects/{PROJECT}", lambda r: r.fulfill(status=200, json={
        "project": {"id": PROJECT, "name": PROJECT, "description": None, "status": "active", "scope": f"project:{PROJECT}",
                    "created_at": 1, "updated_at": 1}, "members": []}) if r.request.method == "GET" else r.fallback())
    return page


def query(page) -> dict:
    return dict(urllib.parse.parse_qsl(urllib.parse.urlparse(page.url).query))


def path(page) -> str:
    return urllib.parse.urlparse(page.url).path


def shot(page, name: str, size: str = "1440x900") -> None:
    page.screenshot(path=str(SHOTS / f"desk-sidebar-{name}-{size}.png"))


def opens_right(page, button: str, box: str) -> dict:
    page.locator(box).wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(200)
    m = page.evaluate(PLACE, [button, box])
    m["ok"] = (m["expanded"] == "true" and m["controls"] and 0 <= m["gap"] <= 12 and m["onTop"]
               and m["top"] >= 0 and m["bottom"] <= m["h"] and m["right"] <= m["w"])
    return m


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = new_page(browser, W, H)
    set_fixture(origin, wave1=True, wave2b=True, chat_workspace=True, run_chat_id=True, project_dto=True, reset_chat_posts=True,
                chat_workspace_caps={"apps": {"uploads": True}})
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    page.evaluate("() => localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.get_by_test_id("session-rail").wait_for(state="visible", timeout=15000)
    page.get_by_test_id("rail-session").first.wait_for(state="visible", timeout=15000)

    # ── 1. the order, as seen ────────────────────────────────────────────────────────────
    seen = page.evaluate(SEEN, WANT)
    text = page.get_by_test_id("session-rail").inner_text()
    lines = [x.strip() for x in text.split("\n")]
    words = {s["id"]: s["text"].split("\n")[0] for s in seen}
    shot(page, "full")
    check("1-order", [s["id"] for s in seen] == WANT
          and words["desk-rail-chat"] == "New" and words["desk-rail-search"].startswith("Search") and words["nav-report"] == "Insights"
          and words["nav-projects"] == "Projects" and words["nav-repos"] == "Repositories" and words["nav-apps"] == "Apps"
          and words["rail-all-jobs"] == "Recents" and words["nav-learn"] == "Learn" and words["rail-sec-toggle-govern"] == "Governance"
          and words["rail-sec-toggle-behaviors"] == "Behaviors" and words["rail-workspace-settings"] == "Settings"
          and not [g for g in GONE if page.locator(f'[data-testid="session-rail"] [data-testid="{g}"]').count()]
          and not [x for x in lines if x in ("Work", "Insight", "Govern", "Build & settings", "Recent", "All jobs")], seen=seen, lines=lines[:40])
    # Recents: a link to Jobs, no plus of its own.
    recents = page.get_by_test_id("rail-all-jobs")
    plus = page.locator('[data-testid="rail-recent"] button').evaluate_all("(b) => b.map((e) => e.getAttribute('aria-label') ?? e.innerText)")
    check("1b-recents-is-a-link", recents.evaluate("(e) => e.tagName") == "A" and recents.get_attribute("href") == "/jobs"
          and not [x for x in plus if x and x.lower().startswith(("new", "add", "create", "+"))], buttons=plus)

    # ── 2. New: a chat in the project on screen, unsent ─────────────────────────────────────
    page.goto(f"{origin}/projects/{PROJECT}", wait_until="networkidle")
    new = page.get_by_test_id("desk-rail-chat")
    expect(new).to_have_accessible_name(f"New chat in {PROJECT}", timeout=10000)
    new.click()
    page.get_by_test_id("session-composer-input").wait_for(state="visible", timeout=10000)
    inside = query(page)
    chosen = page.get_by_test_id("chatws-project-button").inner_text()
    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    expect(new).to_have_accessible_name("New chat", timeout=10000)
    new.click()
    page.wait_for_function("(d) => { const q = new URLSearchParams(location.search).get('draft'); return q && q !== d; }", arg=inside.get("draft"), timeout=10000)
    outside = query(page)
    check("2-new-chat-in-project", "draft" in inside and PROJECT in chosen and "project" not in outside
          and page.get_by_test_id("session-composer-input").input_value() == "" and sent == [], inside=inside, chosen=chosen, outside=outside, sent=sent)

    # ── 3. the three plus buttons ───────────────────────────────────────────────────────
    page.goto(f"{origin}/projects/{PROJECT}", wait_until="networkidle")
    expect(new).to_have_accessible_name(f"New chat in {PROJECT}", timeout=10000)
    page.get_by_test_id("desk-rail-new-project").click()
    page.get_by_test_id("new-project-modal").wait_for(state="visible", timeout=5000)
    page.keyboard.press("Escape")
    page.get_by_test_id("new-project-modal").wait_for(state="detached", timeout=5000)
    pluses = {}
    for tid, name, to, asks in (("rail-add-repos", "Add a repository", "/repos/new", {"project": PROJECT}),
                                ("rail-add-apps", "Create an app", "/apps", {"new": "1", "project": PROJECT})):
        page.goto(f"{origin}/projects/{PROJECT}", wait_until="networkidle")
        expect(new).to_have_accessible_name(f"New chat in {PROJECT}", timeout=10000)
        btn = page.get_by_test_id(tid)
        expect(btn).to_have_accessible_name(name)
        with page.expect_navigation(url=lambda u, to=to: urllib.parse.urlparse(u).path == to, wait_until="commit", timeout=8000) as nav:
            btn.click()
        del nav
        pluses[tid] = {"path": path(page), "query": query(page), "want": asks}
    check("3-plus-buttons", all(v["want"].items() <= v["query"].items() for v in pluses.values()), **pluses)

    # ── 4. the three lists open to the right ───────────────────────────────────────────────
    page.goto(f"{origin}/projects", wait_until="networkidle")
    FILTER = "#rail-recent-options"
    lists = {"rail-sec-toggle-govern": '#rail-sec-list-govern', "rail-sec-toggle-behaviors": '#rail-sec-list-behaviors',
             "rail-recent-filter": FILTER}
    placed = {}
    for button, box in lists.items():
        b = page.get_by_test_id(button)
        rest = page.locator(box).is_visible()
        b.click()
        m = opens_right(page, button, box)
        shot(page, {"rail-sec-toggle-govern": "govern", "rail-sec-toggle-behaviors": "behaviors", "rail-recent-filter": "filter"}[button])
        # Level with its button, unless the window's bottom edge pushed it up (then it sits on that edge).
        level = m["first"] is not None and abs(m["first"] - m["button"]) <= 24 or m["bottom"] >= m["h"] - 16
        page.keyboard.press("Escape")
        page.locator(box).wait_for(state="hidden", timeout=3000)
        back = page.evaluate(FOCUS)
        # The keyboard: Enter opens, Tab goes into the list, Escape inside closes it and gives the button focus back.
        b.focus()
        page.keyboard.press("Enter")
        page.locator(box).wait_for(state="visible", timeout=3000)
        if not page.evaluate("(s) => document.querySelector(s).contains(document.activeElement)", box):
            page.keyboard.press("Tab")
        into = page.evaluate("(s) => document.querySelector(s).contains(document.activeElement)", box)
        page.keyboard.press("Escape")
        page.locator(box).wait_for(state="hidden", timeout=3000)
        # A press elsewhere closes it.
        b.click()
        page.locator(box).wait_for(state="visible", timeout=3000)
        page.mouse.click(W - 40, H - 40)
        page.locator(box).wait_for(state="hidden", timeout=3000)
        placed[button] = {**m, "level": bool(level), "restHidden": not rest, "focusBack": back, "tabEnters": into, "focusBack2": page.evaluate(FOCUS)}
    check("4a-open-right", all(v["ok"] and v["level"] and v["restHidden"] and v["focusBack"] == k and v["tabEnters"] for k, v in placed.items()), **placed)
    shown = {}
    names = list(lists)
    for button in [*names, names[0]]:
        page.get_by_test_id(button).click()
        page.locator(lists[button]).wait_for(state="visible", timeout=3000)
        shown[button] = [k for k, box in lists.items() if page.locator(box).is_visible()]
    page.keyboard.press("Escape")
    check("4b-one-at-a-time", all(v == [k] for k, v in shown.items()), shown=shown)
    page.set_viewport_size({"width": W, "height": 560})
    page.wait_for_timeout(200)
    page.get_by_test_id("rail-sec-toggle-behaviors").click()
    short = opens_right(page, "rail-sec-toggle-behaviors", lists["rail-sec-toggle-behaviors"])
    last = page.evaluate("(s) => { const a = [...document.querySelectorAll(s + ' a')].at(-1).getBoundingClientRect(); return a.bottom <= innerHeight && a.top >= 0; }", lists["rail-sec-toggle-behaviors"])
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": W, "height": H})
    check("4c-short-window", short["ok"] and last, lastOnScreen=last, **{k: v for k, v in short.items() if k != "ok"})

    # ── 5. every page of the old sidebar, by pressing ─────────────────────────────────────
    went = {}

    def press(tid: str, to: str, group: str | None = None, at: str | None = None) -> None:
        if group is not None:
            open_rail_group(page, group)
        page.get_by_test_id(tid).click()
        page.wait_for_function("(p) => window.location.pathname === p", arg=to, timeout=8000)
        page.wait_for_timeout(150)
        cur = page.evaluate(CURRENT)
        if group is None:
            ok = cur["pages"] == ([at or tid]) and cur["groups"] == []
        else:
            closed = not page.locator(f"#rail-sec-list-{group}").is_visible()
            marked = cur["groups"] == [f"rail-sec-toggle-{group}"]
            open_rail_group(page, group)
            ok = closed and marked and page.get_by_test_id(tid).get_attribute("aria-current") == "page"
            page.keyboard.press("Escape")
        went[tid] = {"path": path(page), "current": cur, "ok": ok}

    page.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    for tid, to in (("nav-report", "/report"), ("nav-projects", "/projects"), ("nav-repos", "/repos"), ("nav-apps", "/apps"),
                    ("rail-all-jobs", "/jobs"), ("nav-learn", "/learn"), ("rail-workspace-settings", "/system")):
        press(tid, to)
    for tid, to in (("nav-steering", "/rules"), ("nav-memory", "/memory"), ("nav-evaluate", "/testing/evals"), ("nav-agents", "/agents")):
        press(tid, to, "govern")
    for tid, to in (("nav-skills", "/skills"), ("nav-sources", "/sources"), ("nav-mcp", "/mcp"), ("nav-plugins", "/plugins"), ("nav-workflows", "/workflows")):
        press(tid, to, "behaviors")
    check("5a-every-page", all(v["ok"] for v in went.values()), **went)
    # Understand: from the pair on top of Insights, and back. Insights stays the current page of the sidebar.
    page.get_by_test_id("nav-report").click()
    page.get_by_test_id("nav-understand").click()
    page.wait_for_function("() => window.location.pathname === '/understand'", timeout=8000)
    here = page.evaluate(CURRENT)
    understand = page.get_by_test_id("nav-understand").get_attribute("aria-current")
    in_rail = page.locator('[data-testid="session-rail"] [data-testid="nav-understand"]').count()
    check("5b-understand", here["pages"] == ["nav-report"] and understand == "page" and in_rail == 0, here=here, understand=understand)
    # Build & settings from Settings.
    page.get_by_test_id("rail-workspace-settings").click()
    page.wait_for_function("() => window.location.pathname === '/system'", timeout=8000)
    page.get_by_test_id("build-page-link").click()
    page.get_by_test_id("build-page").wait_for(state="visible", timeout=8000)
    check("5c-build-from-settings", path(page) == "/build" and page.evaluate(CURRENT)["pages"] == ["rail-workspace-settings"], here=page.evaluate(CURRENT))
    # The schedules: one place, from Settings and from Build & settings.
    saved: list = []
    plans = {i: {"id": i, "workflow": i, "everyHours": 48, "enabled": True, "projectIds": [PROJECT], "repoRef": None, "problem": None,
                 "nextDueAt": "2026-12-29T05:00:00.000Z", "lastRunId": None, "lastRunAt": None, "lastOutcome": None, "lastNote": None, "failures": 0,
                 "createdAt": "2026-12-20T05:00:00.000Z", "updatedAt": "2026-12-20T05:00:00.000Z"} for i in ("review-recent-work", "run-evals")}

    def schedules(r) -> None:
        sid = urllib.parse.urlparse(r.request.url).path.rsplit("/", 1)[-1]
        if r.request.method == "PUT":
            saved.append({"id": sid, "body": r.request.post_data_json})
            plans[sid].update(r.request.post_data_json)
            return r.fulfill(status=200, json=plans[sid])
        r.fulfill(status=200, json={"schedules": list(plans.values())})

    own = new_page(browser, W, H)
    own.route("**/api/v1/schedules**", schedules)
    own.goto(f"{origin}/build", wait_until="networkidle")
    own.get_by_test_id("build-page").wait_for(state="visible", timeout=8000)
    second_copy = own.get_by_test_id("schedules-section").count()
    own.get_by_test_id("build-link-schedules").click()
    own.get_by_test_id("schedule-row").nth(1).wait_for(state="visible", timeout=8000)
    from_build = own.evaluate("() => location.pathname + location.search")
    own.get_by_test_id("rail-workspace-settings").click()
    own.get_by_test_id("schedules-page-link").click()
    rows = own.get_by_test_id("schedule-row")
    rows.nth(1).wait_for(state="visible", timeout=8000)
    from_general = own.evaluate("() => location.pathname + location.search")
    evals = own.locator('[data-testid="schedule-row"][data-schedule="run-evals"]')
    evals.get_by_role("switch").click()
    expect(evals).to_have_attribute("data-enabled", "false", timeout=5000)
    own.reload(wait_until="networkidle")
    expect(evals).to_have_attribute("data-enabled", "false", timeout=8000)
    kept = rows.evaluate_all("(els) => els.map((e) => [e.dataset.schedule, e.dataset.enabled])")
    over = {}
    for look in ("wicked-light", "wicked-dark"):
        own.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", look)
        for w, h in ((W, H), (390, 844)):
            own.set_viewport_size({"width": w, "height": h})
            own.wait_for_timeout(500)
            over[f"{w}-{look}"] = own.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            shot(own, f"schedules-{look}", f"{w}x{h}")
    own.context.close()
    check("5d-schedules-home", second_copy == 0 and from_build == from_general == "/system?tab=schedules"
          and kept == [["review-recent-work", "true"], ["run-evals", "false"]]
          and len(saved) == 1 and saved[0]["id"] == "run-evals" and saved[0]["body"]["enabled"] is False and saved[0]["body"]["projectIds"] == [PROJECT]
          and all(v <= 0 for v in over.values()), fromBuild=from_build, fromGeneral=from_general, kept=kept, saved=saved, over=over)
    page.get_by_test_id("desk-rail-wordmark").click()
    page.wait_for_function("() => location.pathname === '/' && new URLSearchParams(location.search).get('workspace') === 'desk'", timeout=8000)

    # ── 6. Nerve Center: one line, its overview on hover and focus, a number only when it is needed ────────
    page.wait_for_function("() => document.querySelector('[data-testid=\"desk-rail-nerve\"]')?.dataset.read === 'fresh'", timeout=15000)
    tile, over, badge = page.get_by_test_id("desk-rail-nerve"), page.get_by_test_id("nerve-center-overview"), page.get_by_test_id("nerve-center-badge")
    page.mouse.move(W // 2, H // 2)
    expect(over).to_be_hidden(timeout=3000)
    one = tile.evaluate("""(e) => { const n = e.querySelector('.wk-nc-name'); const l = parseFloat(getComputedStyle(n).lineHeight) || parseFloat(getComputedStyle(n).fontSize) * 1.5;
      return { lines: Math.round(n.getBoundingClientRect().height / l), h: Math.round(e.getBoundingClientRect().height), tone: e.dataset.tone, name: e.getAttribute('aria-label') }; }""")
    busy = {"tone": one["tone"], "badge": badge.inner_text().strip() if badge.count() and badge.is_visible() else None}
    tile.hover()
    expect(over).to_be_visible(timeout=3000)
    overview = over.evaluate("""(e) => { const b = e.getBoundingClientRect(); return { text: e.innerText.trim(), inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight }; }""")
    shot(page, "nerve")
    page.mouse.move(W // 2, H // 2)
    expect(over).to_be_hidden(timeout=3000)
    page.get_by_test_id("rail-workspace-settings").focus()
    page.keyboard.press("Tab")
    focused = page.evaluate(FOCUS)
    expect(over).to_be_visible(timeout=3000)
    page.evaluate("() => document.activeElement.blur()")
    expect(over).to_be_hidden(timeout=3000)
    check("6a-nerve-one-line", one["lines"] == 1 and one["h"] <= 48 and focused == "desk-rail-nerve" and overview["inside"]
          and page.get_by_test_id("nerve-center-words").count() == 1 and overview["text"] != "" and one["name"].startswith("Nerve Center: "),
          tile=one, overview=overview, focused=focused)
    check("6b-badge-when-needed", busy["tone"] in ("yellow", "red") and (busy["badge"] or "").isdigit() and int(busy["badge"]) >= 1, **busy)

    # The live connection is down as well: Nerve Center lists both, and the number still counts only the job (1, not 2).
    off = new_page(browser, W, H)
    off.route_web_socket(lambda url: True, lambda ws: ws.close())
    off.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    off.wait_for_function("() => document.querySelector('[data-testid=\"desk-rail-nerve\"]')?.dataset.read === 'fresh'", timeout=15000)
    # Wait until both are known: the lost connection, and the job that needs you (the wordmark's count).
    off.get_by_test_id("desk-rail-badge").wait_for(state="visible", timeout=15000)
    off.wait_for_function("() => document.querySelector('[data-testid=\"desk-rail-nerve\"]')?.dataset.needs === 'complete'", timeout=15000)
    off.wait_for_timeout(500)
    off.get_by_test_id("desk-rail-nerve").hover()
    lost = {"overview": off.get_by_test_id("nerve-center-overview").inner_text(), "badge": off.get_by_test_id("nerve-center-badge").inner_text().strip() if off.get_by_test_id("nerve-center-badge").count() else None}
    off.get_by_test_id("desk-rail-nerve").click()
    off.get_by_test_id("nerve-center-page").wait_for(state="visible", timeout=8000)
    off.get_by_test_id("nc-details").click()
    off.locator('[data-testid="nc-attention-item"][data-id="waiting-on-you"]').wait_for(state="visible", timeout=8000)
    items = off.locator('[data-testid="nc-attention-item"]').evaluate_all("(e) => e.map((x) => x.dataset.id)")
    check("6c-lost-connection-is-not-counted", items.count("waiting-on-you") == 1 and "studio-socket" in items and len(items) == 2
          and busy["badge"] == "1" and lost["badge"] == "1" and lost["overview"] != "", connected=busy, items=items, **lost)
    off.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    off.get_by_test_id("nerve-center-badge").wait_for(state="visible", timeout=15000)
    shot(off, "nerve-lost-connection")
    # Nothing needs a look: green, no number. Only the live connection is down: yellow, a warning sign, no number.
    set_fixture(origin, wave1=False, wave2b=False, sessions=True)
    CALM = """() => { const t = document.querySelector('[data-testid="desk-rail-nerve"]'); return { tone: t.dataset.tone, read: t.dataset.read,
      badge: !!t.querySelector('[data-testid="nerve-center-badge"]'), sign: !!t.querySelector('[data-testid="nerve-center-light"] .lucide-triangle-alert'),
      overview: document.querySelector('[data-testid="nerve-center-overview"]')?.textContent.trim() }; }"""
    WORDS = "(w) => { const t = document.querySelector('[data-testid=\"desk-rail-nerve\"]'); return t?.dataset.read === 'fresh' && t.dataset.needs === 'complete' && (document.querySelector('[data-testid=\"nerve-center-overview\"]')?.textContent ?? '').includes(w); }"
    calm = {}
    on = new_page(browser, W, H)
    for name, view, words in (("connected", on, "all clear"), ("lost", off, "live updates paused")):
        view.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
        try:
            view.wait_for_function(WORDS, arg=words, timeout=20000)
        except Exception:  # noqa: BLE001 - the check below shows what it said
            pass
        view.wait_for_timeout(1000)  # settled: no late count changes it
        calm[name] = {**view.evaluate(CALM), "needs": view.get_by_test_id("desk-rail-badge").count()}
    off.get_by_test_id("desk-rail-nerve").hover()
    off.wait_for_timeout(300)
    shot(off, "nerve-only-lost-connection")
    check("6d-a-sign-without-a-number", calm["connected"] == {"tone": "green", "read": "fresh", "badge": False, "sign": False, "overview": "all clear", "needs": 0}
          and calm["lost"] == {"tone": "yellow", "read": "fresh", "badge": False, "sign": True, "overview": "live updates paused", "needs": 0}, **calm)
    set_fixture(origin, wave1=True, wave2b=True, sessions=False)
    on.context.close()
    off.context.close()

    # ── 7. the start of the sidebar and its foot stay; the rest scrolls ──────────────────────────────
    page.set_viewport_size({"width": W, "height": 620})
    page.wait_for_timeout(200)
    fixed = ["desk-rail-chat", "desk-rail-search", "nav-report", "nav-projects", "nav-learn", "rail-sec-toggle-govern", "rail-sec-toggle-behaviors",
             "rail-workspace-settings", "desk-rail-nerve"]
    TOPS = "(ids) => Object.fromEntries(ids.map((i) => { const b = document.querySelector(`[data-testid=\"${i}\"]`).getBoundingClientRect(); return [i, [Math.round(b.top), b.top >= 0 && b.bottom <= innerHeight]]; }))"
    a = page.evaluate(TOPS, fixed + ["nav-repos"])
    page.locator(".wk-rail-groups").evaluate("(e) => { e.scrollTop = e.scrollHeight; }")
    page.wait_for_timeout(200)
    b = page.evaluate(TOPS, fixed + ["nav-repos"])
    check("7-start-and-foot-stay", all(a[i] == b[i] and a[i][1] for i in fixed) and b["nav-repos"][0] < a["nav-repos"][0], before=a, after=b)
    page.set_viewport_size({"width": W, "height": H})

    # ── 8. the icon rail ─────────────────────────────────────────────────────────────────
    page.get_by_test_id("rail-fold").click()
    RAIL_IS = "(m) => document.querySelector('[data-testid=\"session-rail\"]')?.dataset.rail === m"
    page.wait_for_function(RAIL_IS, arg="icons", timeout=5000)
    folded = page.evaluate("""() => ({ width: document.querySelector('[data-testid="session-rail"]').getBoundingClientRect().width,
      focus: document.activeElement?.dataset.testid ?? null, focusName: document.activeElement?.getAttribute('aria-label') ?? null })""")
    stored = page.evaluate(STORED)
    page.reload(wait_until="networkidle")
    page.wait_for_function(RAIL_IS, arg="icons", timeout=15000)
    page.locator('[data-rail-heading="recent"]').wait_for(state="visible", timeout=15000)
    page.mouse.move(W // 2, H // 2)
    ICON = """(e) => { const b = e.getBoundingClientRect(); return { id: e.dataset.railHeading ?? e.dataset.testid, name: e.getAttribute('aria-label'), title: e.getAttribute('title'),
      words: e.innerText.trim(), svg: !!e.querySelector('svg, img, [data-testid="desk-rail-mark"]'), y: b.top, shown: b.width > 0 && b.height > 0 && b.right <= 57 && b.bottom <= innerHeight }; }"""
    icons = page.evaluate(f"""() => [...document.querySelectorAll('[data-testid="session-rail"] :is([data-testid="desk-rail-wordmark"], [data-testid="rail-fold"], [data-testid="desk-rail-chat"], [data-testid="desk-rail-search"], [data-rail-heading])')].map({ICON}).sort((a, b) => a.y - b.y)""")
    shot(page, "icons")
    order = ["desk-rail-wordmark", "rail-fold", "desk-rail-chat", "desk-rail-search", "report", "projects", "repos", "apps", "recent", "learn", "govern", "behaviors", "settings", "watch"]
    check("8a-icon-rail", abs(folded["width"] - 56) < 1 and folded["focus"] == "rail-fold" and folded["focusName"] == "Expand the sidebar" and stored == {"icons": True}
          and [i["id"] for i in icons] == order and all(i["svg"] and i["shown"] and i["name"] and (i["title"] or i["id"] == "watch") for i in icons)
          # The needs-you count and Nerve Center's number are the only words.
          and all(i["words"] == "" or i["words"].isdigit() for i in icons), folded=folded, stored=stored, icons=icons)
    # Nerve Center's icon says its state in the overview, in place of a tooltip.
    page.locator('[data-rail-heading="watch"]').hover()
    expect(page.get_by_test_id("nerve-center-overview")).to_be_visible(timeout=3000)
    page.mouse.move(W // 2, H // 2)
    expect(page.get_by_test_id("nerve-center-overview")).to_be_hidden(timeout=3000)
    gone = {}
    for heading, to in (("report", "/report"), ("projects", "/projects"), ("repos", "/repos"), ("apps", "/apps"), ("recent", "/jobs"), ("learn", "/learn"),
                        ("settings", "/system"), ("watch", "/watch")):
        page.locator(f'[data-rail-heading="{heading}"]').click()
        page.wait_for_function("(p) => location.pathname === p", arg=to, timeout=8000)
        gone[heading] = page.evaluate("() => document.querySelector('[data-testid=\"session-rail\"]').dataset.rail")
    page.locator('[data-rail-heading="govern"]').click()
    beside = opens_right(page, "rail-sec-toggle-govern", lists["rail-sec-toggle-govern"])
    listed = page.locator(lists["rail-sec-toggle-govern"] + " a").all_inner_texts()
    shot(page, "icons-menu")
    page.get_by_test_id("nav-memory").click()
    page.wait_for_function("() => location.pathname === '/memory'", timeout=8000)
    check("8b-icons-go", all(v == "icons" for v in gone.values()) and beside["ok"] and [x.strip() for x in listed] and len(listed) == 4
          and all(x.strip() for x in listed), went=gone, beside=beside, listed=listed)
    # Nerve Center keeps its state's colour at icon size: what a full tile in the same state has, not the rail's ground.
    NERVE = """() => { const t = document.querySelector('[data-testid="desk-rail-nerve"]'); const rail = document.querySelector('[data-testid="session-rail"]');
      const l = t.querySelector('[data-testid="nerve-center-light"]'); return { tone: t.dataset.tone, read: t.dataset.read, name: t.getAttribute('aria-label'),
        light: getComputedStyle(l).backgroundColor, tile: getComputedStyle(t).backgroundColor, rail: getComputedStyle(rail).backgroundColor }; }"""
    page.wait_for_function("() => document.querySelector('[data-testid=\"desk-rail-nerve\"]')?.dataset.read === 'fresh'", timeout=15000)
    page.mouse.move(W // 2, H // 2)
    page.wait_for_timeout(400)
    small = page.evaluate(NERVE)
    # A press on an empty part of the folded rail unfolds it.
    empty = page.evaluate("""() => { const r = document.querySelector('[data-testid="session-rail"]').getBoundingClientRect();
      for (let y = r.bottom - 1; y > r.top; y -= 3) for (const x of [r.left + 3, r.left + 28]) { const e = document.elementFromPoint(x, y);
        if (e && e.closest('[data-testid="session-rail"]') && !e.closest('a, button')) return [x, y]; } return null; }""")
    check("8c-an-empty-part-exists", empty is not None, empty=empty)
    page.mouse.click(*empty)
    page.wait_for_function(RAIL_IS, arg="full", timeout=5000)
    unfolded = path(page)
    page.mouse.move(W // 2, H // 2)
    page.wait_for_timeout(400)
    full = page.evaluate(NERVE)
    words8 = {"green": "nothing needs you", "yellow": "needs a look", "red": "work is blocked"}
    check("8d-nerve-colour", small["tone"] == full["tone"] and small["light"] == full["light"] and small["tile"] == full["tile"]
          and (small["light"] != small["rail"] or small["tile"] != small["rail"]) and words8[small["tone"]] in small["name"], small=small, full=full)
    # What the old sidebar saved: its icon choice counts, its open headings are dropped at the next change.
    page.evaluate(f"() => localStorage.setItem({json.dumps(KEY)}, JSON.stringify({{ open: ['work', 'recent'], icons: true }}))")
    page.reload(wait_until="networkidle")
    page.wait_for_function(RAIL_IS, arg="icons", timeout=15000)
    page.get_by_test_id("rail-fold").click()
    page.wait_for_function(RAIL_IS, arg="full", timeout=5000)
    after = page.evaluate(STORED)
    page.evaluate(f"() => localStorage.setItem({json.dumps(KEY)}, '{{not json')")
    page.reload(wait_until="networkidle")
    page.get_by_test_id("nav-projects").wait_for(state="visible", timeout=15000)
    check("8e-saved-values", after == {"icons": False} and page.evaluate(RAIL_IS, "full") and unfolded == "/memory", after=after, unfolded=unfolded)

    # ── 9. a phone: the full drawer, groups in place ──────────────────────────────────────────
    phone = new_page(browser, 390, 844, is_mobile=True, has_touch=True)
    phone.add_init_script(f"localStorage.setItem({json.dumps(KEY)}, JSON.stringify({{ icons: true }}))")
    phone.goto(f"{origin}/?workspace=desk", wait_until="networkidle")
    top = {t: phone.get_by_test_id(t).count() for t in ("topbar-new-chat", "topbar-new-job")}
    phone.get_by_test_id("rail-drawer-toggle").click()
    phone.get_by_test_id("rail-drawer").wait_for(state="visible", timeout=5000)
    phone.wait_for_timeout(400)
    drawer = phone.evaluate("""() => ({ rail: document.querySelector('[data-testid="session-rail"]').dataset.rail, fold: !!document.querySelector('[data-testid="rail-fold"]') })""")
    steps = {}
    for g in ("govern", "behaviors"):
        phone.get_by_test_id(f"rail-sec-toggle-{g}").tap()
        phone.locator(f"#rail-sec-list-{g}").wait_for(state="visible", timeout=3000)
        phone.wait_for_timeout(300)
        steps[g] = phone.evaluate("""(g) => { const b = document.querySelector(`[data-testid="rail-sec-toggle-${g}"]`).getBoundingClientRect(), l = document.getElementById(`rail-sec-list-${g}`);
          const lb = l.getBoundingClientRect(), a = [...l.querySelectorAll('a')].map((e) => e.getBoundingClientRect());
          return { under: lb.top >= b.bottom - 2, inside: lb.left >= 0 && lb.right <= innerWidth, last: a.at(-1).bottom <= innerHeight, links: a.length }; }""", g)
        if g == "govern":
            phone.screenshot(path=str(SHOTS / "desk-sidebar-drawer-390x844.png"))
        phone.keyboard.press("Escape")
        phone.locator(f"#rail-sec-list-{g}").wait_for(state="hidden", timeout=3000)
        steps[g]["drawerStays"] = phone.get_by_test_id("rail-drawer").is_visible()
    phone.get_by_test_id("rail-sec-toggle-govern").tap()
    phone.get_by_test_id("nav-memory").tap()
    phone.wait_for_function("() => location.pathname === '/memory'", timeout=8000)
    phone.get_by_test_id("rail-drawer-scrim").wait_for(state="hidden", timeout=5000)
    wide = phone.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check("9-phone-drawer", drawer == {"rail": "full", "fold": False} and top == {"topbar-new-chat": 1, "topbar-new-job": 0} and wide <= 0
          and all(s["under"] and s["inside"] and s["last"] and s["drawerStays"] for s in steps.values())
          and steps["govern"]["links"] == 4 and steps["behaviors"]["links"] == 5, drawer=drawer, top=top, steps=steps, wide=wide)

    check("10-no-errors", not errors and sent == [], errors=errors[:5], sent=sent)
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
