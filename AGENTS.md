# wicked-studio

The [wicked-pact working agreement](https://github.com/mikeparcewski/wicked-pact/blob/main/agreement/PACT.md)
applies here. This file says what this repo is, and wins on any conflict with the agreement.

The coder-facing skin of the wicked experience plane: a Vite/React SPA that is a
**pure HTTP/WS client** of the wicked-crew daemon — launch/steer governed runs,
answer HITL gates, browse projects/evidence/coverage, watch live CoreEvents.

## Wire contract (the one hard rule)

- Studio speaks ONLY crew's published surface: HTTP `/api/v1` + WS `/ws`.
- The only thing shared with crew is the published wire-contract package
  **`wicked-crew-api-types`** (`src/api/types.ts` re-exports it). Zero crew
  source imports — if a type is missing, it lands in the contract package first.
- crew bundles this repo's built `dist/` as its default local skin
  (`build:with-studio`); a studio release means bumping crew's devDep pin too.

## Where things live

- `src/api/` — HTTP client + wire types; `src/components/` — the UI.
- `.product/` — design docs (DES-*, BRIEF-*): read before reshaping a surface, **if you
  have them**. The directory is gitignored (`.gitignore` line 35) and not tracked
  in the current tree (removed in #316; older commits still hold it), so a fresh clone has none of it; do not treat a missing `.product/` as a
  mistake, and do not cite a `.product/…` path as something a reviewer can open.
- `tests/` — vitest (jsdom): `npm test`; typecheck with `npm run typecheck`.
- `e2e/` — Python Playwright journeys on the in-process fixture (`e2e/uxfix_fixture.py`), all on
  the Desk — the one shell since S18d retired the classic and compact-rail skins (no skin switch).
  `python3 e2e/run_journeys.py` runs the one journey list CI runs (two `journeys (desk K/2)` shards,
  `--shard K/N`); `--all` runs every journey except the few marked `LIVE` there (they need a real
  daemon or bridge). A new journey goes in `DESK_ONLY`; `--check-desk` (run by CI) fails if a listed
  journey is missing or listed twice.
- `testid-inventory.json` — regenerate with `npm run manifest:testids`, never hand-merge it.
  Removing a testid fails `tests/testidRemovals.test.ts` unless `e2e/testid-successors.json`
  names its successor.
- `site/` — the marketing site: its own app/deps, excluded from vitest.
- `wicked-worktrees/` — checkouts created by governed runs inside this repo (the engine
  excludes them through `.git/info/exclude`, not `.gitignore`); never edit or clean them by hand.

PR merge protocol: branch, wait for bot reviewers + CI, address comments, then merge.
