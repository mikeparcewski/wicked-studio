#!/usr/bin/env python3
"""
desk_agents_test.py — THE AGENTS PAGE (DES-seats-page §2–§4) at 1440x700 and 390x844 on the Desk.

Against the in-process fixture, with GET /roster, /diagnostics and /roster/record answered from
`e2e/fixtures/agents_wire.json` (a scrubbed rig-shaped wire: Claude Code signed out, Codex kept off
repository jobs, Pi unconfirmed, Copilot out of quota with writes kept in the repository, opencode
opt-in on an unapproved version, and a reviewer-only Claude Code). Every non-GET is aborted and must
stay at zero (the page is read-only, but for the named helpers of step 9).

  1. THE TABLE: one row per agent (the reviewer-only seat folds into Claude Code), the summary count,
     each row's readiness word, and quality checks "not reported" (crew does not send it yet).
  2. DEST: no rail link (operator 2026-10-13: the Desk's Agents tab hosts the panel); ⌘K "Agents" → /agents; /everything?tab=helpers → /agents; a row's fix button → /agents?fix=<key>
     with that agent's modal; ?fix=<unknown> → /agents, no modal; the Desk sign-in chore's fallback
     address is /agents?fix=<key>.
  3. THE MODAL: Claude Code's signed-out card, its command with $HOME (no home path anywhere in the
     dialog), Copilot's safety warning sorted above its quota warning, opencode's version card with
     crew's disclosure only behind Technical details.
  4. STATES: the roster read failing hides the summary count and shows "Couldn't load agents." while
     the Health tint stays as it was (agents never drive it); an empty roster names what to install.
  5. PHONE: 390x844 renders one card per agent with a full-width fix button of at least 44 px; the
     modal is a bottom sheet with a 44 px close.
  6. MEASURE: the light theme's problem button text clears 4.5:1 on its background.
  7. 0 page errors.
  8. FIRST USE: a fresh install (no `studio.setup`) opened at `/` lands on /agents?setup=1 with the
     setup steps; an agent's sign-in opens its modal over them and closing returns to the steps.
  9. NAMED HELPERS: "Add a helper" adds a second Claude Code with its own name, model and effort; a double name and a
     lost connection keep the entries, the retry adds it once; its Sign in opens Claude Code's dialog; a rename keeps
     its key; an observer gets no button; the form fits a phone. A helper on Codex takes its model from the open list, and
     the connections, apart from the helpers, list each tool once with the helpers that share it;
     the chat then offers it by its name and model; the one on Claude Code, signed out, is not offered there.

Captures: e2e/shots/desk-agents-*.png. Env: FEEDBACK_PORT (default 4391).
"""

import copy
import datetime
import json
import os
import sys
import time
import urllib.parse

from uxfix_fixture import HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4391"))
SHOTS = REPO / "e2e" / "shots"
WIRE = json.loads((REPO / "e2e" / "fixtures" / "agents_wire.json").read_text())
FAKE_HOME = "/Users/reel-operator"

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


def iso_ago(mins: int) -> str:
    return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=mins)).isoformat().replace("+00:00", "Z")


def fill_times(v):
    """The wire's '@ago:N' / '@in:N' placeholders, as ISO times relative to now (crew's bench window)."""
    if isinstance(v, dict):
        return {k: fill_times(x) for k, x in v.items()}
    if isinstance(v, list):
        return [fill_times(x) for x in v]
    if isinstance(v, str) and v.startswith("@ago:"):
        return iso_ago(int(v[5:]))
    if isinstance(v, str) and v.startswith("@in:"):
        return iso_ago(-int(v[4:]))
    if isinstance(v, str) and "@in:" in v:
        return v.split("@in:")[0] + iso_ago(-int(v.split("@in:")[1].split()[0])) + " " + " ".join(v.split("@in:")[1].split()[1:])
    return v


dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)
errors: list[str] = []
blocked: list[str] = []
refreshes: list[str] = []
mode = {"roster": "ok"}

CONTRAST = """(sel) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
    let out = [255, 255, 255]; for (const c of layers.reverse()) out = [0, 1, 2].map((i) => c[3] * c[i] + (1 - c[3]) * out[i]); return out; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const el = document.querySelector(sel); if (!el) return null;
  const bg = bgOf(el); const f = rgb(getComputedStyle(el).color); const ink = [0, 1, 2].map((i) => f[3] * f[i] + (1 - f[3]) * bg[i]);
  const x = lum(ink), y = lum(bg); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
}"""


def wire(page) -> None:
    def roster(rt):
        if rt.request.method != "GET":
            return rt.fallback()
        if mode["roster"] == "error":
            return rt.fulfill(status=500, json={"error": "roster unavailable"})
        if mode["roster"] == "empty":
            return rt.fulfill(status=200, json={"roster": []})
        r = fill_times(copy.deepcopy(WIRE["roster"]))
        if mode["roster"] == "first":
            # First use (§5): the same agents, none signed in yet (the one simulated state).
            r = [{**s, "auth": "signed_out", "council_eligible": False, "account": None, "recent_bench": None,
                  "issues": [{"code": "signed_out", "severity": "problem", "params": {}, "message": "signed out"}]}
                 if s.get("auth") == "signed_in" else s for s in r]
            r = [{k: v for k, v in s.items() if v is not None} for s in r]
        for i, s in enumerate(r):
            if "probed_at" in s:
                s["probed_at"] = iso_ago(4 + i)
        q = urllib.parse.parse_qs(urllib.parse.urlparse(rt.request.url).query).get("refresh")
        refreshes.extend(q or [])
        rt.fulfill(status=200, json={"roster": r, **({"refresh": {"key": q[0], "outcome": "probed"}} if q else {})})
    page.route(lambda url: urllib.parse.urlparse(url).path.endswith("/api/v1/roster"), roster)

    def diag(rt):
        resp = rt.fetch()
        d = resp.json() if resp.ok else {}
        d["seatGovernance"] = WIRE["seatGovernance"]
        d["acp"] = WIRE["acp"]
        rt.fulfill(status=200, json=d)
    page.route("**/api/v1/diagnostics", diag)
    now = int(time.time() * 1000)
    page.route("**/api/v1/roster/record*", lambda rt: rt.fulfill(status=200, json={**WIRE["record"], "since": now - 7 * 86_400_000, "until": now}))

    def guard(r):
        if r.request.method not in ("GET", "HEAD", "OPTIONS"):
            blocked.append(f"{r.request.method} {r.request.url}")
            return r.abort()
        return r.fallback()
    page.route("**/api/v1/**", guard)


def address(page) -> str:
    """The page's own address: a Desk-hosted tab (Desk v2: `/agents...` -> `/?tab=agents&at=...`) reads its `at`."""
    u = urllib.parse.urlparse(page.url)
    q = urllib.parse.parse_qs(u.query)
    if (u.path == "/" or u.path.startswith("/projects/")) and "at" in q:
        return q["at"][0]
    return u.path + (f"?{u.query}" if u.query else "")


# Nerve Center's tile folds the Desk's needs-you count (an older crew's "waiting on you", which this fixture is), and
# that count settles on its own clock (useSettledNeeds: every source answered, then NEEDS_QUIET_MS still). Until then
# the tile is handed 0, so a fresh read can be green for a moment and turn yellow once the count lands. Its tone is
# read only once the read is fresh AND the count has settled (`data-needs`, studio#949).
NERVE_SETTLED = ("() => { const t = document.querySelector('[data-testid=\"desk-rail-nerve\"]');"
                 " return t?.dataset.read === 'fresh' && t.dataset.needs === 'complete'; }")

ROWS = """() => [...document.querySelectorAll('[data-testid="agents-row"]')].map(r => ({
  key: r.dataset.agent, ready: r.dataset.ready,
  fix: r.querySelector('[data-testid="agents-fix"]')?.innerText ?? null,
  status: r.querySelector('[data-testid="agents-status"]')?.innerText ?? null,
  qe: r.querySelector('[data-testid="agents-qe"]')?.dataset.qe ?? null }))"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1440, "height": 700}, device_scale_factor=1)
    ctx.add_init_script("document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
                        f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    wire(page)
    set_fixture(origin, wave1=True, wave2b=True)

    # ── 2a. no rail link (operator 2026-10-13: Agents is a Desk tab, hosted by studio-desk-v2) ──
    page.goto(f"{origin}/", wait_until="networkidle")
    page.get_by_test_id("desk").wait_for(state="visible", timeout=15000)
    # Nerve Center's tile settles (a fresh read over a settled needs count) before its state is compared.
    page.wait_for_function(NERVE_SETTLED, timeout=15000)
    rail = page.evaluate("""() => ({ link: !!document.querySelector('[data-testid="desk-rail-agents"]'), health: document.querySelector('[data-testid="desk-rail-nerve"]').dataset.tone })""")
    page.goto(f"{origin}/agents", wait_until="networkidle")
    page.get_by_test_id("agents-list").wait_for(state="visible", timeout=10000)
    check("rail", not rail["link"] and page.get_by_test_id("agents-panel").count() == 1, **rail)
    healthy_before = rail["health"]

    # ── 1. the rows (the calm page, 2026-10-26: one row per agent, ONE status word; a signed-out agent says Sign in) ──
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "desk-agents-table.png"))
    rows = page.evaluate(ROWS)
    # The glance numbers sit behind the page's closed "Readiness and safety checks" disclosure: read their text.
    summary = page.get_by_test_id("agents-tiles").text_content()
    sentence = page.get_by_test_id("agents-ready-count").inner_text()
    about = page.get_by_test_id("agents-about").inner_text()
    above = page.evaluate("() => document.querySelector('[data-testid=\"agents-about\"]').getBoundingClientRect().bottom <= document.querySelector('[data-testid=\"agents-list\"]').getBoundingClientRect().top")
    check("table", [r["key"] for r in rows] == ["claude", "codex", "pi", "copilot", "opencode"]
          and [r["ready"] for r in rows] == ["Not ready", "Ready, except repository jobs", "Ready", "Out of quota", "Not recommended"]
          and [r["status"] for r in rows][:3] == [None, "Ready, except repository jobs", "Ready"] and (rows[3]["status"] or "").startswith("Out of quota")
          and rows[4]["status"] == "Not recommended"
          and [r["fix"] for r in rows] == ["Sign in", None, None, None, None] and sentence == "1 of 5 are ready to work." and above and "A helper is who you pick" in about and "A connection is the AI tool behind it" in about
          and all(r["qe"] is None for r in rows) and "which helpers can run quality checks" in page.get_by_test_id("agents-foot").text_content() and "1 / 5" in summary and "1 more with limits · 1 held back for now · 1 not recommended · 1 signed out" in summary and "1 on a sandbox floor only, 1 on a repository boundary only" in summary and "plus 4 notes" in summary, rows=rows, summary=summary, sentence=sentence)

    # ── 3. the modals ────────────────────────────────────────────────────────────
    page.locator('[data-testid="agents-fix"][data-agent="claude"]').click()
    page.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    m = page.evaluate("""() => { const d = document.querySelector('[data-testid="agents-modal"]');
      return { agent: d.dataset.agent, title: d.querySelector('h2').innerText, cards: [...d.querySelectorAll('[data-testid="agents-issue"]')].map(c => c.dataset.code),
               cmd: d.querySelector('[data-testid="agents-command"]')?.innerText ?? null, leak: d.outerHTML.includes('reel-operator'),
               role: d.getAttribute('role'), modal: d.getAttribute('aria-modal') }; }""")
    page.screenshot(path=str(SHOTS / "desk-agents-modal-claude.png"))
    check("modal-claude", address(page) == "/agents?fix=claude" and m["title"] == "Claude Code" and m["cards"][:1] == ["signed_out"]
          and m["cmd"] == 'CLAUDE_CONFIG_DIR="$HOME/.wicked-worker/claude" claude' and not m["leak"] and m["role"] == "dialog" and m["modal"] == "true", **m)
    page.keyboard.press("Escape")
    page.wait_for_function("() => !document.querySelector('[data-testid=\"agents-modal\"]')", timeout=5000)
    check("modal-closes", address(page) == "/agents", landed=address(page))
    # A row with no fix link opens its agent from the row itself.
    page.locator('[data-testid="agents-open"][data-agent="copilot"]').click()
    page.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    cop = page.evaluate("() => [...document.querySelectorAll('[data-testid=\"agents-modal\"] [data-testid=\"agents-issue\"]')].map(c => c.dataset.code)")
    quota = page.locator('[data-testid="agents-issue"][data-code="quota"]').inner_text()
    page.get_by_test_id("agents-modal-close").click()
    page.wait_for_function("() => !document.querySelector('[data-testid=\"agents-modal\"]')", timeout=5000)
    # A3: crew's window is studio's retry, never the provider's reset.
    check("modal-copilot-order", cop[:2] == ["fence_scoped", "quota"] and "Out of quota" in quota and "studio tries it again by" in quota
          and "not when your plan resets" in quota, cards=cop, quota=quota[:400])

    # ── 3b. the sign-in hooks' default affordances: Check now (GET ?refresh=<key>) and Sign out (a copied command) ──
    page.locator('[data-testid="agents-open"][data-agent="codex"]').click()
    page.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    foot = page.evaluate("""() => ({ check: !!document.querySelector('[data-testid="agents-check-now"]'),
      signout: document.querySelector('[data-testid="agents-signout-how"] summary')?.innerText ?? null,
      signin: !!document.querySelector('[data-testid="agents-signin"]') })""")
    page.get_by_test_id("agents-check-now").click()
    page.wait_for_function("() => ['in', 'status-only', 'cant-confirm'].includes(document.querySelector('[data-testid=\"agents-check-result\"]')?.dataset.state)", timeout=10000)
    foot["result"] = page.get_by_test_id("agents-check-result").get_attribute("data-state")
    page.get_by_test_id("agents-modal-close").click()
    check("hooks", foot["check"] and foot["signout"] == "Sign out" and not foot["signin"] and "codex" in refreshes and foot["result"] == "in", refreshes=refreshes, **foot)
    page.goto(f"{origin}/agents?fix=opencode", wait_until="networkidle")
    page.get_by_test_id("agents-modal").wait_for(state="visible", timeout=10000)
    oc = page.evaluate("""() => { const d = document.querySelector('[data-testid="agents-modal"]'); const t = d.querySelector('[data-testid="agents-tech"]');
      const outside = d.innerText.replace(t ? t.innerText : '', '');
      return { cards: [...d.querySelectorAll('[data-testid="agents-issue"]')].map(c => c.dataset.code), tech: !!t, techClosed: t ? !t.open : null,
               leak: outside.includes('fails closed') || outside.includes('ACP') }; }""")
    # Crew's own disclosure text reaches Technical details only (§4.3).
    check("modal-opencode", oc["cards"][:1] == ["version_unproven"] and oc["tech"] and oc["techClosed"] and not oc["leak"], **oc)

    # ── 2b. the other doors in ───────────────────────────────────────────────────
    dest = {}
    page.goto(f"{origin}/", wait_until="networkidle")
    page.get_by_test_id("desk").wait_for(state="visible", timeout=15000)
    page.keyboard.press("ControlOrMeta+k")
    page.get_by_test_id("palette-input").fill("Helpers")
    page.wait_for_timeout(400)
    row = page.locator('[data-testid="palette-row"][href="/agents"]').first
    dest["cmdk_label"] = row.inner_text().split("\n")[0]
    row.click()
    page.wait_for_timeout(600)
    dest["cmdk"] = address(page)
    page.goto(f"{origin}/everything?tab=helpers", wait_until="networkidle")
    page.wait_for_timeout(500)
    dest["helpers_tab"] = address(page)
    page.goto(f"{origin}/agents?fix=nobody", wait_until="networkidle")
    page.wait_for_timeout(600)
    dest["unknown_fix"] = address(page)
    dest["unknown_modal"] = page.get_by_test_id("agents-modal").count()
    # Home v2: the landing carries no sign-in chores; the Agents view's row is the sign-in door, in place.
    page.goto(f"{origin}/", wait_until="networkidle")
    page.get_by_test_id("desk").wait_for(state="visible", timeout=15000)
    page.locator('[data-testid="desk-story"][data-count]').wait_for(state="visible", timeout=15000)
    dest["landing_chores"] = page.locator('[data-testid="desk-chore"]').count()
    page.goto(f"{origin}/?tab=agents", wait_until="networkidle")
    chore = page.locator('[data-testid="agents-fix"][data-agent="claude"]')
    chore.first.wait_for(state="visible", timeout=10000)
    dest["chore"] = chore.count()
    if dest["chore"]:
        chore.first.click()
        page.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
        dest["chore_modal"] = page.get_by_test_id("agents-modal").get_attribute("data-agent")
        dest["chore_stays"] = address(page)
        page.keyboard.press("Escape")
    check("dest", dest["cmdk"] == "/agents" and dest["cmdk_label"].startswith("Helpers —") and dest["helpers_tab"] == "/agents"
          and dest["unknown_fix"] == "/agents" and dest["unknown_modal"] == 0
          and dest["landing_chores"] == 0
          and dest["chore"] >= 1 and dest.get("chore_modal") == "claude" and ((dest.get("chore_stays") or "").startswith("/agents") or dest.get("chore_stays") == "/?tab=agents"), **dest)

    # ── 6. MEASURE: the light problem button ──────────────────────────────────────
    page.goto(f"{origin}/agents", wait_until="networkidle")
    page.get_by_test_id("agents-list").wait_for(state="visible", timeout=10000)
    page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
    page.wait_for_timeout(200)
    light = page.evaluate(CONTRAST, '[data-testid="agents-fix"][data-tone="fail"]')
    # The warning tone now lives on the status word (Out of quota).
    warn = page.evaluate(CONTRAST, '[data-testid="agents-row"][data-agent="copilot"] [data-testid="agents-status"]')
    page.evaluate("() => document.documentElement.removeAttribute('data-theme')")
    page.wait_for_timeout(200)
    dark = page.evaluate(CONTRAST, '[data-testid="agents-fix"][data-tone="fail"]')
    check("measure", light is not None and light >= 4.5 and dark >= 4.5 and warn >= 4.5, light_fail=light, light_warn=warn, dark_fail=dark)

    # ── 8. FIRST USE (§5.1): a fresh install opened at `/` lands on the setup steps ──
    mode["roster"] = "first"
    set_fixture(origin, setup=None)
    pf = ctx.new_page()
    pf.on("pageerror", lambda e: errors.append(str(e)))
    wire(pf)
    pf.goto(f"{origin}/", wait_until="networkidle")
    pf.get_by_test_id("agents-setup").wait_for(state="visible", timeout=15000)
    pf.wait_for_timeout(300)
    first = pf.evaluate("""() => ({ count: document.querySelector('[data-testid="agents-setup-count"]').innerText,
      moves: [...document.querySelectorAll('[data-testid="agents-setup-move"]')].map(b => b.innerText),
      place: document.querySelector('[data-testid="agents-setup-step-project"]').dataset.done })""")
    first["landed"] = address(pf)
    pf.screenshot(path=str(SHOTS / "desk-agents-first-use.png"))
    pf.locator('[data-testid="agents-setup-move"][data-agent="pi"]').click()
    pf.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    first["modal_at"] = address(pf)
    pf.keyboard.press("Escape")
    pf.wait_for_timeout(300)
    first["back_at"] = address(pf)
    first["still_steps"] = pf.get_by_test_id("agents-setup").count()
    pf.close()
    set_fixture(origin, setup={"completedAt": 1})
    mode["roster"] = "ok"
    check("first-use", first["landed"] == "/agents?setup=1" and first["count"] == "No helper can take new jobs yet."
          and "Sign in Pi CLI" in first["moves"] and first["modal_at"] == "/agents?setup=1&fix=pi"
          and first["back_at"] == "/agents?setup=1" and first["still_steps"] == 1, **first)

    # ── 9. NAMED HELPERS: a stand-in for crew's `/seat-defaults` (kept in memory) over the same roster ──
    NAMED = "claude#studio_" + "0" * 31 + "1"
    seats: list[dict] = []
    seat_api = {"lose": False, "trust": "operator", "writes": [], "hold": False, "held": []}

    def seat_defaults_get(rt) -> None:
        rt.fulfill(status=200, json={"providers": [
            {"key": "claude", "name": "Claude Code", "ready": False, "modelCatalog": True, "efforts": ["low", "medium", "high", "xhigh", "max"]},
            {"key": "codex", "name": "Codex", "ready": True, "modelCatalog": True, "efforts": ["low", "medium", "high", "xhigh"]},
            {"key": "pi", "name": "Pi CLI", "ready": True, "modelCatalog": True, "efforts": ["low", "medium", "high", "xhigh", "max"]},
            {"key": "copilot", "name": "GitHub Copilot CLI", "ready": True, "modelCatalog": False, "efforts": []},
            {"key": "opencode", "name": "opencode", "ready": False, "modelCatalog": True, "efforts": []}]})

    def wire_seats(pg) -> None:
        wire(pg)

        def named_roster(rt):
            r = fill_times(copy.deepcopy(WIRE["roster"]))
            base = {s["key"]: s for s in r}
            # Crew has no named helpers for Antigravity: the form says so.
            r.append({**copy.deepcopy(base["codex"]), "key": "agy", "display_name": "Antigravity", "binary": "agy"})
            drop = ("login_invocation", "logout_invocation", "sign_in", "sign_in_on")
            for s in seats:
                b = base[s["defaults"]["provider"]["key"]]
                r.append({**{k: v for k, v in b.items() if k not in drop}, "key": s["key"], "display_name": s["defaults"]["name"], "seat_defaults": s["defaults"]})
            rt.fulfill(status=200, json={"roster": r})

        def seat_defaults(rt):
            if rt.request.method == "GET":
                if seat_api["hold"]:
                    seat_api["held"].append(rt)
                    return None
                return seat_defaults_get(rt)
            seat_api["writes"].append(rt.request.method)
            body = rt.request.post_data_json
            key = urllib.parse.unquote(urllib.parse.urlparse(rt.request.url).path.rsplit("/", 1)[1])
            if rt.request.method == "POST":
                key = f"{body['provider']['key']}#studio_{len(seats) + 1:032x}"
                seats.append({"key": key, "defaults": body})
            else:
                next(s for s in seats if s["key"] == key)["defaults"] = body
            # The save landed, and the answer never came back.
            if seat_api["lose"]:
                seat_api["lose"] = False
                return rt.abort()
            rt.fulfill(status=201 if rt.request.method == "POST" else 200, json={"key": key, "defaults": body})
        # Playwright asks the newest route first, so these answer before the read-only guard.
        pg.route(lambda url: urllib.parse.urlparse(url).path.endswith("/api/v1/roster"), named_roster)
        pg.route("**/api/v1/seat-defaults**", seat_defaults)
        pg.route("**/api/v1/rigor/models/**", lambda rt: rt.fulfill(status=200, json={"defaultModel": "m-small", "models": [
            {"id": "m-small", "label": "Small"}, {"id": "m-large", "label": "Large"}]}))
        pg.route("**/api/v1/rigor", lambda rt: rt.fulfill(status=200, json={"profiles": [], "jobProfiles": [], "chatModelClis": ["claude", "codex"],
            "modelCatalogClis": ["claude", "codex"], "modelsAtOpen": True, "handoff": {"supported": True, "modes": ["next_safe"]}}))
        pg.route("**/api/v1/whoami", lambda rt: rt.fulfill(status=200, json={"actor": {"id": "local", "kind": "human", "trust": seat_api["trust"]}, "authMode": "off"}))

    def pick(pg, field: str, item: str) -> None:
        pg.get_by_test_id(f"agents-seat-{field}-button").click()
        pg.locator(f'[data-testid="agents-seat-{field}-list"] [data-item="{item}"]').click()

    def tools_read(pg) -> None:
        pg.wait_for_function("() => document.querySelector('[data-testid=\"agents-seat-tool-button\"]')?.textContent.startsWith('Choose a tool')", timeout=5000)

    FOCUS = "() => document.activeElement?.dataset?.testid ?? null"
    pn = ctx.new_page()
    pn.on("pageerror", lambda e: errors.append(str(e)))
    wire_seats(pn)
    pn.goto(f"{origin}/agents", wait_until="networkidle")
    pn.get_by_test_id("agents-add").click()
    pn.get_by_test_id("agents-seat-form").wait_for(state="visible", timeout=5000)
    nh = {"focus_open": pn.evaluate(FOCUS)}
    pn.get_by_test_id("agents-seat-name").fill("codex")
    tools_read(pn)
    nh["once"] = pn.get_by_test_id("agents-seat-once").inner_text()
    pick(pn, "tool", "claude")
    # Model and effort are what the form is for: both on screen at this window's 700 pixels, with no scrolling.
    nh["seen"] = pn.evaluate("""() => ['agents-seat-model-button', 'agents-seat-effort-button'].map((id) => {
      const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; })""")
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-form-700.png"))
    nh["shared"] = pn.get_by_test_id("agents-seat-shared").inner_text()
    nh["not_ready"] = pn.get_by_test_id("agents-seat-not-ready").inner_text()
    pick(pn, "model", "type")
    pn.get_by_test_id("agents-seat-model-id").fill("m-large")
    pick(pn, "effort", "high")
    pn.get_by_test_id("agents-seat-save").click()
    nh["double"] = pn.get_by_test_id("agents-seat-error").inner_text()
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-error.png"), full_page=True)
    pn.get_by_test_id("agents-seat-name").fill("Claude for reviews")
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-form.png"), full_page=True)
    seat_api["lose"] = True
    pn.get_by_test_id("agents-seat-save").click()
    pn.get_by_test_id("agents-seat-error").wait_for(state="visible", timeout=5000)
    nh["lost"] = pn.get_by_test_id("agents-seat-error").inner_text()
    nh["kept"] = [pn.get_by_test_id("agents-seat-name").input_value(), pn.get_by_test_id("agents-seat-model-id").input_value(), pn.get_by_test_id("agents-seat-effort-button").inner_text()]
    pn.get_by_test_id("agents-seat-save").click()
    pn.get_by_test_id("agents-seat-form").wait_for(state="detached", timeout=5000)
    named = pn.locator(f'[data-testid="agents-row"][data-agent="{NAMED}"]')
    nh["row"] = named.inner_text()
    nh["writes"] = list(seat_api["writes"])
    nh["saved"] = pn.get_by_test_id("agents-seat-saved").inner_text()
    pn.wait_for_timeout(100)
    nh["focus_back"] = pn.evaluate(FOCUS)
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-added.png"))
    # Apart from the helpers, each tool is one connection, naming every helper that shares it.
    pn.get_by_test_id("agents-connections-toggle").click()
    con = pn.locator('[data-testid="agents-connection"]')
    con.first.wait_for(state="visible", timeout=5000)
    nh["connections"] = con.evaluate_all("els => els.map(e => e.dataset.agent)")
    nh["shares"] = con.first.inner_text()
    nh["about"] = pn.get_by_test_id("agents-connections-about").inner_text()
    pn.get_by_test_id("agents-connections").scroll_into_view_if_needed()
    pn.screenshot(path=str(SHOTS / "desk-agents-connections.png"), full_page=True)
    pn.locator('[data-testid="agents-connection-open"][data-agent="claude"]').click()
    pn.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    nh["connection_opens"] = pn.get_by_test_id("agents-modal").get_attribute("data-agent")
    pn.keyboard.press("Escape")
    pn.get_by_test_id("agents-modal").wait_for(state="detached", timeout=5000)
    named.scroll_into_view_if_needed()
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-list.png"))
    named.get_by_test_id("agents-fix").click()
    pn.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    nh["signin"] = pn.get_by_test_id("agents-modal").get_attribute("data-agent")
    pn.keyboard.press("Escape")
    pn.get_by_test_id("agents-modal").wait_for(state="detached", timeout=5000)
    named.get_by_test_id("calm-row-details").click()
    # A quick Enter, before the tools are read: the form says it is reading, sends nothing, then saves by itself.
    seat_api["hold"] = True
    named.get_by_test_id("agents-seat-edit").click()
    pn.get_by_test_id("agents-seat-name").fill("Second Claude")
    pn.keyboard.press("Enter")
    pn.wait_for_function("() => document.querySelector('[data-testid=\"agents-seat-save\"]')?.textContent.startsWith('Reading')", timeout=5000)
    nh["early_writes"] = list(seat_api["writes"])
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-early-enter.png"))
    seat_api["hold"] = False
    for rt in seat_api["held"]:
        seat_defaults_get(rt)
    pn.get_by_test_id("agents-seat-form").wait_for(state="detached", timeout=5000)
    pn.wait_for_timeout(100)
    nh["renamed"] = named.get_by_test_id("agents-open").inner_text()
    nh["focus_edit"] = pn.evaluate(FOCUS)
    # A helper on a signed-in tool: its model comes from the list the tool gave.
    pn.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
    pn.get_by_test_id("agents-add").click()
    tools_read(pn)
    pn.get_by_test_id("agents-seat-name").fill("Codex deep")
    pick(pn, "tool", "codex")
    pn.wait_for_function("() => document.querySelector('[data-testid=\"agents-seat-model-button\"]').textContent.includes('(Small)')", timeout=5000)
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-form-light.png"), full_page=True)
    pn.get_by_test_id("agents-seat-model-button").click()
    nh["models"] = [t.replace("✓", "").strip() for t in pn.locator('[data-testid="agents-seat-model-list"] [role="menuitemradio"]').all_inner_texts()]
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-models.png"), full_page=True)
    pn.locator('[data-testid="agents-seat-model-list"] [data-item="model-m-large"]').click()
    pn.get_by_test_id("agents-seat-save").click()
    pn.get_by_test_id("agents-seat-form").wait_for(state="detached", timeout=5000)
    # The chat offers it by name, and shows its model once picked.
    DEEP = "codex#studio_" + "0" * 31 + "2"
    set_fixture(origin, chat_workspace=True)
    pn.goto(f"{origin}/", wait_until="networkidle")
    pn.wait_for_function("() => document.querySelector('[data-testid=\"chat-cli\"]')?.disabled === false", timeout=15000)
    pn.get_by_test_id("chat-cli").click()
    nh["chat"] = pn.evaluate("() => Object.fromEntries([...document.querySelectorAll('[data-testid=\"chat-cli-option\"]')].map(b => [b.dataset.key, [b.querySelector('.wk-chatcli-label').textContent, !b.disabled]]))")
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-chat.png"))
    pn.locator(f'[data-testid="chat-cli-option"][data-key="{DEEP}"]').click()
    pn.wait_for_timeout(500)
    nh["chat_picked"] = [pn.get_by_test_id("chat-cli").inner_text().strip(), pn.get_by_test_id("chatws-model-button").inner_text().replace("▾", "").strip()]
    pn.screenshot(path=str(SHOTS / "desk-agents-seat-chat-picked.png"))
    set_fixture(origin, chat_workspace=False)
    seat_api["trust"] = "observer"
    pn.goto(f"{origin}/agents", wait_until="networkidle")
    pn.get_by_test_id("agents-manage-refused").wait_for(state="visible", timeout=5000)
    nh["observer_moves"] = pn.get_by_test_id("agents-add").count() + pn.get_by_test_id("agents-seat-edit").count()
    pn.close()
    seat_api["trust"] = "operator"
    phn = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pp = phn.new_page()
    pp.on("pageerror", lambda e: errors.append(str(e)))
    wire_seats(pp)
    pp.goto(f"{origin}/agents", wait_until="networkidle")
    pp.get_by_test_id("agents-add").click()
    tools_read(pp)
    pick(pp, "tool", "claude")
    nh["phone"] = pp.evaluate("""() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth,
      low: Math.min(...[...document.querySelectorAll('[data-testid="agents-seat-form"] :is(input, select, button)')].map(e => e.getBoundingClientRect().height)) })""")
    pp.screenshot(path=str(SHOTS / "desk-agents-seat-phone.png"), full_page=True)
    pp.get_by_test_id("agents-seat-model-button").click()
    nh["phone_list"] = pp.evaluate("""() => { const r = document.querySelector('[data-testid="agents-seat-model-list"]').getBoundingClientRect();
      return [r.left >= 0, r.right <= window.innerWidth, document.documentElement.scrollWidth <= window.innerWidth]; }""")
    pp.screenshot(path=str(SHOTS / "desk-agents-seat-phone-models.png"), full_page=True)
    pp.keyboard.press("Escape")
    pp.get_by_test_id("agents-seat-no-delete").scroll_into_view_if_needed()
    pp.screenshot(path=str(SHOTS / "desk-agents-seat-phone-end.png"))
    phn.close()
    check("named-helpers", nh["focus_open"] == "agents-seat-name" and "never count as independent reviewers" in nh["shared"] and "signed out" in nh["not_ready"]
          and "already have a helper called Codex" in nh["double"] and "lost its connection" in nh["lost"] and nh["kept"] == ["Claude for reviews", "m-large", "High ▾"]
          and nh["connections"] == ["claude", "codex", "pi", "copilot", "opencode", "agy"] and "Used by Claude Code and Claude for reviews" in nh["shares"]
          and "Not signed in" in nh["shares"] and "Signing out of a connection stops every helper" in nh["about"] and nh["connection_opens"] == "claude"
          and nh["writes"] == ["POST"] and nh["early_writes"] == ["POST"] and seat_api["writes"] == ["POST", "PUT", "POST"] and "Claude for reviews" in nh["row"] and "m-large · High effort" in nh["row"] and "is added. It can’t work until you sign in to Claude Code." in nh["saved"] and all(nh["seen"])
          and nh["focus_back"] == "agents-add" and nh["signin"] == "claude" and "Second Claude" in nh["renamed"] and nh["focus_edit"] == "agents-seat-edit"
          and nh["once"] == "Antigravity can’t be added a second time yet." and nh["models"] == ["Codex’s own default (Small)", "Small", "Large", "Type a model ID…"]
          and nh["chat"].get(DEEP) == ["Codex deep", True] and not any(ok for key, (_, ok) in nh["chat"].items() if key.startswith("claude"))
          and nh["chat_picked"] == ["Codex deep", "Large"] and all(nh["phone_list"]) and nh["observer_moves"] == 0 and not nh["phone"]["overflow"] and nh["phone"]["low"] >= 44, **nh)

    # ── 4. states: a failed roster read; an empty roster ──────────────────────────
    mode["roster"] = "error"
    # The runs list answers late here, so the needs count settles well after Nerve Center's first fresh read: the
    # race studio#949 lost now and then is forced every time, and the tone is still read only once both settled.
    set_fixture(origin, runs_delay_ms=2500)
    page2 = ctx.new_page()
    page2.on("pageerror", lambda e: errors.append(str(e)))
    wire(page2)
    page2.goto(f"{origin}/agents", wait_until="networkidle")
    page2.get_by_test_id("agents-banner").wait_for(state="visible", timeout=10000)
    page2.wait_for_function(NERVE_SETTLED, timeout=20000)
    set_fixture(origin, runs_delay_ms=0)
    st = page2.evaluate("""() => ({ banner: document.querySelector('[data-testid="agents-banner"]').innerText,
      count: !!document.querySelector('[data-testid="agents-tiles"]'), action: !!document.querySelector('[data-testid="agents-check-all"]'),
      health: document.querySelector('[data-testid="desk-rail-nerve"]').dataset.tone })""")
    page2.screenshot(path=str(SHOTS / "desk-agents-error.png"))
    check("error", "Couldn’t load helpers." in st["banner"] and not st["count"] and not st["action"] and st["health"] == healthy_before, **st)
    page2.close()
    mode["roster"] = "empty"
    page3 = ctx.new_page()
    page3.on("pageerror", lambda e: errors.append(str(e)))
    wire(page3)
    page3.goto(f"{origin}/agents", wait_until="networkidle")
    page3.get_by_test_id("agents-empty").wait_for(state="visible", timeout=10000)
    em = page3.get_by_test_id("agents-empty").inner_text()
    check("empty", "No helpers found on this computer." in em and "Claude Code, Codex" in em
          and page3.get_by_test_id("agents-tiles").count() == 0, text=em)
    page3.close()
    mode["roster"] = "ok"
    ctx.close()

    # ── 5. phone ─────────────────────────────────────────────────────────────────
    ph = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pp = ph.new_page()
    pp.on("pageerror", lambda e: errors.append(str(e)))
    wire(pp)
    pp.goto(f"{origin}/agents", wait_until="networkidle")
    pp.get_by_test_id("agents-list").wait_for(state="visible", timeout=10000)
    phone = pp.evaluate("""() => ({ cards: document.querySelectorAll('[data-testid="agents-row"]').length,
      fixH: Math.min(...[...document.querySelectorAll('[data-testid="agents-fix"]')].map(b => b.getBoundingClientRect().height)),
      overflow: document.documentElement.scrollWidth > window.innerWidth })""")
    pp.screenshot(path=str(SHOTS / "desk-agents-phone.png"))
    pp.locator('[data-testid="agents-fix"][data-agent="claude"]').click()
    pp.get_by_test_id("agents-modal").wait_for(state="visible", timeout=5000)
    sheet = pp.evaluate("""() => { const d = document.querySelector('[data-testid="agents-modal"]').getBoundingClientRect();
      const x = document.querySelector('[data-testid="agents-modal-close"]').getBoundingClientRect();
      const c = document.querySelector('[data-testid="agents-check"]').getBoundingClientRect();
      return { bottom: Math.round(window.innerHeight - d.bottom), width: Math.round(d.width), close: Math.round(Math.min(x.width, x.height)), check: Math.round(c.height) }; }""")
    pp.screenshot(path=str(SHOTS / "desk-agents-phone-modal.png"))
    pp.goto(f"{origin}/agents?fix=opencode", wait_until="networkidle")
    pp.get_by_test_id("agents-tech").first.wait_for(state="visible", timeout=10000)
    sheet["tech"] = pp.evaluate("() => Math.round(document.querySelector('[data-testid=\"agents-tech\"] summary').getBoundingClientRect().height)")
    check("phone", phone["cards"] == 5 and phone["fixH"] >= 44 and not phone["overflow"]
          and sheet["bottom"] == 0 and sheet["width"] == 390 and sheet["close"] >= 44 and sheet["check"] >= 44 and sheet["tech"] >= 44, **phone, **sheet)
    ph.close()

    check("read-only", not blocked, blocked=blocked[:5])
    check("no-errors", not errors, errors=errors[:5])
    browser.close()

report["ok"] = all(s.get("ok") for s in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
