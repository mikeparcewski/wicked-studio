"""
desk_usage_steps.py — STUDIO USAGE: off until a person turns it on, off again at once, and never a typed word.
The last part of the Insights journey (desk_page_chat_test.py calls `usage_steps`), in browser contexts of its own.

From Insights a person opens Studio usage. Before the switch: moving around and typing sends nothing. After it: a
component that was used and one that was only shown are told apart in the table, and what was typed in Search is in
no request. After switching off (with the keyboard) nothing more is sent. A read-only account gets no switch, no
totals and sends nothing, also with a choice already saved in its browser. At 390 pixels nothing sticks out.

The two usage routes, `/whoami` and the capability are Playwright routes over the fixture (the totals are added up as
crew does). The browser says a test program steers it, so everything here counts as an automated check.

Captures: e2e/shots/desk-usage-*.png.
"""

import json
import time

from uxfix_fixture import HIDE_GATE_TOASTS, REPO

SHOTS = REPO / "e2e" / "shots"
TYPED = "zebra words nobody may keep"


def open_studio(browser, origin: str, trust: str, saved: str | None = None):
    """A signed-in person's page, with the totals this crew holds for them."""
    page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
    sent: list[dict] = []
    errors: list[str] = []
    totals: dict[str, dict] = {}
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
                         f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    if saved is not None:
        page.add_init_script(f"localStorage.setItem('wicked.studio.usage', {json.dumps(saved)})")

    def health(route) -> None:
        res = route.fetch()
        body = res.json()
        body["capabilities"]["studioUsage"] = True
        route.fulfill(response=res, json=body)

    def usage(route) -> None:
        if route.request.method == "POST":
            batch = route.request.post_data_json
            sent.append(batch)
            for e in batch["events"]:
                key = json.dumps(e, sort_keys=True)
                totals.setdefault(key, {**e, "date": time.strftime("%Y-%m-%d", time.gmtime()), "count": 0})["count"] += 1
            return route.fulfill(json={"received": len(batch["events"])})
        automated = "traffic=automated" in route.request.url
        return route.fulfill(json={"today": time.strftime("%Y-%m-%d", time.gmtime()), "retentionDays": 30, "dropped": 0,
                                   "traffic": "automated" if automated else "browser", "rows": list(totals.values()) if automated else []})

    page.route("**/api/v1/health", health)
    page.route("**/api/v1/insights/usage**", usage)
    page.route("**/api/v1/whoami", lambda r: r.fulfill(json={"actor": {"id": "sam", "kind": "human", "trust": trust}, "authMode": "required"}))
    page.goto(f"{origin}/report")
    page.get_by_test_id("report-usage-link").wait_for()
    return page, sent, errors


def usage_steps(browser, origin: str, dist, check) -> None:
    """Every step and assertion, reported through the journey's own `check(step, ok, **detail)`."""
    names = json.loads((dist / "usage-catalog.json").read_text())
    check("usage: the build carries the list crew needs", all(names[k] for k in ("views", "components", "actions")))
    page, sent, errors = open_studio(browser, origin, "operator")

    def look_around() -> None:
        """Projects, the Governance menu (opened, nothing in it chosen) and some words typed in Search."""
        page.get_by_test_id("nav-projects").click()
        page.get_by_test_id("rail-sec-toggle-govern").click()
        page.get_by_test_id("nav-agents").wait_for()
        page.wait_for_timeout(900)
        page.get_by_test_id("desk-rail-search").click()
        page.get_by_test_id("palette-input").fill(TYPED)
        page.wait_for_timeout(900)
        page.keyboard.press("Escape")

    look_around()
    check("usage: off: nothing is sent", sent == [], sent=len(sent))
    page.get_by_test_id("nav-report").click()
    page.get_by_test_id("report-usage-link").click()
    switch = page.get_by_test_id("usage-switch")
    switch.wait_for()
    check("usage: the switch starts off and the page says what is kept and where",
          switch.get_attribute("aria-checked") == "false" and "Nothing from this browser is recorded" in page.get_by_test_id("usage-state").inner_text()
          and "on the computer that runs this crew" in page.get_by_test_id("usage-kept").inner_text())
    page.screenshot(path=str(SHOTS / "desk-usage-off.png"))

    switch.click()
    look_around()
    page.get_by_test_id("nav-report").click()
    page.get_by_test_id("report-usage-link").click()
    page.get_by_role("radio", name="Automated checks").click()
    page.wait_for_timeout(900)
    page.get_by_test_id("usage-refresh").click()

    def cells(name: str) -> list[str]:
        page.get_by_label("Filter by name").fill(name)
        row = page.get_by_role("row").filter(has=page.get_by_role("rowheader", name=name, exact=True))
        row.wait_for()
        return row.get_by_role("cell").all_inner_texts()[:2]

    used, shown = cells("Governance Menu"), cells("Sidebar Helpers")
    check("usage: a used component and one only shown are told apart", int(used[1]) >= 1 and int(shown[0]) >= 1 and shown[1] == "0", used=used, shown=shown)
    allowed = set(names["views"]) | set(names["components"]) | set(names["actions"])
    kept = [v for b in sent for e in b["events"] for k, v in e.items() if k not in ("kind", "entry")]
    check("usage: only names of the closed list, no typed word", len(kept) > 0 and set(kept) <= allowed and "zebra" not in json.dumps(sent))
    page.get_by_label("Filter by name").fill("")
    page.screenshot(path=str(SHOTS / "desk-usage-on.png"))

    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(300)
    over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check("usage: nothing sticks out at 390", over <= 0, over=over)
    page.screenshot(path=str(SHOTS / "desk-usage-390.png"))
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_timeout(900)

    switch.focus()
    page.keyboard.press("Space")
    check("usage: switched off with the keyboard", switch.get_attribute("aria-checked") == "false")
    before = len(sent)
    look_around()
    page.wait_for_timeout(900)
    check("usage: off again: nothing more is sent", len(sent) == before, before=before, after=len(sent))
    check("usage: no page errors", errors == [], errors=errors)

    page.context.close()

    reader, reader_sent, _ = open_studio(browser, origin, "observer", saved="on:sam")
    reader.get_by_test_id("report-usage-link").click()
    reader.get_by_test_id("usage-refused").wait_for()
    reader.get_by_test_id("nav-projects").click()
    reader.wait_for_timeout(1200)
    check("usage: a read-only account cannot switch it and is not counted", reader.get_by_role("switch").count() == 0 and reader_sent == [])
    reader.context.close()
