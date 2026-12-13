# Changelog fragments

Every PR adds **one new file** here (one per distinct change; more than one is fine), `changelog.d/<slug>.md`, and does **not** edit `CHANGELOG.md`. Two PRs
then never conflict on the changelog. The release step folds the fragments into a `CHANGELOG.md` section.

```
category: fixed
What a user sees now, in one or two sentences. (Refs #123)
```

- `<slug>` is lowercase letters, digits, `.`, `-`, `_`, e.g. `pr-1234-sign-in-screen.md` (the PR number or branch name keeps it unique).
- `category`: `added`, `changed`, `deprecated`, `removed`, `fixed`, `security` or `known-limits`.
- Nothing user-visible (refactor, test-only, CI)? Add a fragment with `category: none` and a line saying why, or label the PR `changelog-exempt`.
- Not needed: docs-only PRs, dependency-bot PRs, and release PRs (they assemble the fragments). A release PR must leave no fragment behind: if one merged after you assembled, merge main and run `npm run changelog:assemble -- <version> --refresh`, which folds it into the section you already assembled (date kept).
- `node scripts/changelog-fragments.mjs validate` checks your file; the PR's `changelog` job runs `check-pr`.
- Release: `npm run changelog:assemble -- <version>` writes `## [<version>] — <date>` into `CHANGELOG.md` and deletes the fragments. Run it in the release PR.
