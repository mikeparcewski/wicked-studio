#!/usr/bin/env python3
"""
stalled_gateway_down_test.py — wicked-crew#2293 (J-CONTROL.03 / J-TROUBLE.02, "a stalled run shows stalled").

The model gateway goes down while a helper is mid-step. Crew's /system row for that run reads `stalled` at once with
`blockedBy: "gateway"` (the body in e2e/fixtures/system-gateway-down.json is crew's own route output for that case,
tests/system-route.test.ts there, with its run id `run-live` renamed to this corpus's `r1`). Checks, at 1440x700 and
390x844 in both themes:

  header   r1's run page badge says "Stalled · model gateway down", never "Working"; the card names the cause and has
           no Nudge / Move lever (neither can reach a model).
  home     the rail's session row and the Jobs list say the same, not "Working".
  clear    with the gateway up again (crew's `working` row, no blockedBy) the badge is back to "Working" and no card.

Captures: e2e/shots/stalled-gateway-{header,home}-{1440,390}-{dark,light}.png.
Env: FEEDBACK_PORT (default 4371). Prints a JSON report; exit 0/1.
"""

import json
import os
import sys
from pathlib import Path

from uxfix_fixture import OPEN_RAIL_SECTIONS, HIDE_GATE_TOASTS, REPO, ensure_build, set_fixture, start_server

PORT = int(os.environ.get("FEEDBACK_PORT", "4371"))
SHOTS = REPO / "e2e" / "shots"
BODY = Path(__file__).parent / "fixtures" / "system-gateway-down.json"

report: dict = {"ok": False, "steps": {}}


def fail(step: str, why) -> None:
    report["steps"][step] = {"ok": False, "error": why}
    print(json.dumps(report, indent=2))
    sys.exit(1)


def check(step: str, ok: bool, **detail) -> None:
    report["steps"][step] = {"ok": bool(ok), **detail}
    if not ok and os.environ.get("JOURNEY_ALL_STEPS") != "1":
        print(json.dumps(report, indent=2))
        sys.exit(1)


def body(held: bool) -> dict:
    """Crew's recorded /system body, with the run id mapped to this corpus's executing run, optionally healed."""
    b = json.loads(BODY.read_text().replace("run-live", "r1"))
    if not held:
        for r in b["runs"]:
            if r["runId"] == "r1":
                r.update(liveness="working", reason="working: last event 5 s ago")
                r.pop("blockedBy", None)
        b["attention"] = [a for a in b["attention"] if a["id"] != "infra:gateway"]
        for row in b["infra"]:
            if row["key"] == "gateway":
                row.update(state="ok", reason="running", remedy=None)
    return b


dist = ensure_build(fail)
origin = start_server(PORT, dist)

from playwright.sync_api import sync_playwright  # noqa: E402

SHOTS.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXE") or None)
    for (w, h) in ((1440, 700), (390, 844)):
        for theme in ("dark", "light"):
            page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
            page.add_init_script(OPEN_RAIL_SECTIONS)
            page.add_init_script(
                "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); "
                f"s.textContent = {json.dumps(HIDE_GATE_TOASTS)}; document.head.appendChild(s); }});")
            def theme_now() -> None:
                # The app owns the attribute on load: set it after the page settled (desk_agents_test does the same).
                page.evaluate("(t) => t === 'light' ? document.documentElement.setAttribute('data-theme', 'light') : document.documentElement.removeAttribute('data-theme')", theme)
                page.wait_for_timeout(250)
            tag = f"{w}-{theme}"

            set_fixture(origin, wave1=True, wave1_stall=False, gate_now=[], gate_simple=[], status_over={}, system_over=body(True))
            page.goto(f"{origin}/s/run%3Ar1", wait_until="networkidle")
            page.get_by_test_id("session-status").first.wait_for(state="visible", timeout=15000)
            try:
                page.wait_for_function("() => /Stalled/.test(document.querySelector('[data-testid=\"session-status\"]')?.textContent || '')", timeout=15000)
            except Exception:  # noqa: BLE001 — the check below reports what it read
                pass
            page.wait_for_timeout(400)
            theme_now()
            badge = page.get_by_test_id("session-status").first.inner_text().strip()
            card = page.get_by_test_id("silent-step-headline")
            headline = card.first.inner_text().strip() if card.count() else None
            now_text = page.get_by_text("is stalled: the model gateway is down").count()
            levers = page.get_by_test_id("silent-step-nudge").count() + page.get_by_test_id("silent-step-move").count()
            page.screenshot(path=str(SHOTS / f"stalled-gateway-header-{tag}.png"))
            check(f"header-{tag}", badge == "Stalled · model gateway down" and headline is not None
                  and headline.endswith("the model gateway is down") and levers == 0 and now_text >= 1,
                  badge=badge, headline=headline, levers=levers, now_text=now_text)

            page.goto(f"{origin}/", wait_until="networkidle")
            page.wait_for_timeout(800)
            page.get_by_test_id("desk").wait_for(state="visible", timeout=15000)
            rows = page.evaluate("""() => [...document.querySelectorAll('[data-testid="desk-progress-row"]')]
              .map((s) => s.textContent.trim().replace(/\\s+/g, ' ').slice(0, 160))""")
            r1 = next((r for r in rows if "upload size limits" in r), None)
            theme_now()
            page.locator('[data-testid="desk-progress-row"]', has_text="upload size limits").first.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            page.screenshot(path=str(SHOTS / f"stalled-gateway-home-{tag}.png"))
            check(f"home-{tag}", r1 is not None and "Stalled" in r1 and "Working" not in r1, r1=r1, rows=rows)

            set_fixture(origin, system_over=body(False))
            page.goto(f"{origin}/s/run%3Ar1", wait_until="networkidle")
            page.get_by_test_id("session-status").first.wait_for(state="visible", timeout=15000)
            page.wait_for_timeout(600)
            healed = page.get_by_test_id("session-status").first.inner_text().strip()
            check(f"clear-{tag}", healed == "Working" and page.get_by_test_id("silent-step").count() == 0, badge=healed)
            page.close()
    set_fixture(origin, wave1=False, system_over=None)
    browser.close()

report["ok"] = all(v.get("ok") for v in report["steps"].values())
print(json.dumps(report, indent=2))
sys.exit(0 if report["ok"] else 1)
