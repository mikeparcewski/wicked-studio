category: changed
Changelog entries are now one file per PR in `changelog.d/` instead of edits to `CHANGELOG.md`, so pull requests no longer conflict on the changelog. A `changelog fragment` CI job checks it; `npm run changelog:assemble -- <version>` folds the fragments into the release section.
