# Changelog fragments

Every PR adds **one new file** here (one per distinct change; more than one is fine), `changelog.d/<slug>.md`, and does **not** edit `CHANGELOG.md`. Two PRs
then do not conflict on the changelog. (Two PRs that pick the same slug do conflict on that one new file; rename one fragment and the conflict is gone.) The release step folds the fragments into a `CHANGELOG.md` section.

```
category: fixed
What a user sees now, in one or two sentences. (Refs #123)
```

- `<slug>` is lowercase letters, digits, `.`, `-`, `_`, e.g. `pr-1234-sign-in-screen.md` (the PR number or branch name keeps it unique).
- `category`: `added`, `changed`, `deprecated`, `removed`, `fixed`, `security` or `known-limits`.
- Nothing user-visible (refactor, test-only, CI)? Add a fragment with `category: none` and a line saying why, or label the PR `changelog-exempt`.
- Not needed: docs-only PRs, dependency-bot PRs, and release PRs (they assemble the fragments). A release PR must leave no fragment behind: if one merged after you assembled, merge main; if your release is still the newest section, run `npm run changelog:assemble -- <version> --refresh` (folds it into the assembled section, date kept). If a newer release landed, `--refresh` refuses: re-cut the release PR from current main (`git switch -c <new-branch> origin/main`, then `node scripts/changelog-fragments.mjs assemble <version>`) or move the late fragment's bullet into the newer section by hand and delete the file.
- `node scripts/changelog-fragments.mjs validate` checks your file; the PR's `changelog` job runs `check-pr`.
- Release: `npm run changelog:assemble -- <version>` writes `## [<version>] — <date>` into `CHANGELOG.md` and deletes the fragments. Run it in the release PR.
