# Which Studio build are you using?

[Start Studio](../README.md#get-started) · [Architecture](architecture.md) · [What’s tested](whats-tested.md) · [Website build](../.github/workflows/pages.yml)

## Check a Crew installation

Use the same terminal environment and executable that start your service.

```sh
wicked-crew --version
```

[Crew prints the versions](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/src/core/versions.ts#L28)
of the installed Crew, Core binding and bundled Studio. If the last line
reads `wicked-studio none`, check for a missing bundle or
[unreadable version information](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/src/api/diagnostics.ts#L493).
This command reads files. A running service can still be using an earlier
installation. After an upgrade, wait for active jobs to finish, restart
the intended service and reload the browser.

The source here declares [Studio 0.25.0](../package.json#L3). A checkout
can include changes after a release while retaining the same number. For
an issue, include the installed versions, the source commit for a custom
build and whether Crew or a separate server supplied the page. Check
[service requirements](using-studio.md) for the feature you used.

## Check a source build

Use a full checkout with Git history, npm and Node.js 24 as in
[CI](../.github/workflows/ci.yml#L75). The [package](../package.json#L86)
declares Node.js 22 or later. Run from the repository root.

```sh
WICKED_STUDIO_SKIP_PREPARE=1 npm ci
npm run lint
npm run typecheck
npm test
VITE_API_HOST= npm run build
test -f dist/index.html
test -f dist/testid-inventory.json
test -f dist/usage-catalog.json
npm pack --dry-run --ignore-scripts
```

The [usage catalog](../vite.config.ts#L47) lists the views, components and
actions this build can count. Keep it with the matching client. It contains
the list of available counters. Recording usage requires a separate choice.

Keep the API host setting consistent when comparing files. An unset variable
and an explicitly empty value can produce different JavaScript hashes even
when requests go to the same origin.

- The [prepare hook](../scripts/prepare-dist.mjs#L25) normally builds
  when `dist/index.html` is absent. The install above skips that hook’s
  build. The explicit build refreshes the output even if a previous
  `dist/` exists.
- The [browser client](../src/api/client.ts#L100) uses the page origin
  with an empty `VITE_API_HOST`. A host and port baked in during a
  [separate local build](../README.md#standalone-build) select HTTP and
  WS. Rebuild with an empty override before packaging for the usual
  same-origin setup.
- Inspect the pack list for `dist/index.html`, assets, [font licenses](../vite.config.ts#L63),
  the [test ID inventory](../vite.config.ts#L27), the
  [editors and their manifests](../scripts/build-editors.mjs#L206)
  and the [Apps runtime](../scripts/build-editors.mjs#L230).
  The package’s [file list](../package.json#L27) ships the browser build.
  To integrate at the API level, see [choose an integration](architecture.md#choose-an-integration).

The [inventory comparison](../tests/testidRemovals.test.ts#L138) can skip
locally without a base commit. CI requires one. Browser journeys are
[another CI job](../.github/workflows/ci.yml#L129) using Python 3.12,
Playwright and Chromium. That job makes its own `dist-sameorigin/`.
Keep results for that build separate from package checks on `dist/`
and from [website checks](../.github/workflows/site-e2e.yml).

## How the UI reaches users

1. For product changes, follow the [changelog guide](../changelog.d/README.md).
   The [tag workflow](../.github/workflows/release.yml#L19) installs,
   typechecks, tests and builds Studio. It [compares the tag and package
   versions](../.github/workflows/release.yml#L70) before publishing to
   npm and [checks registry availability](../.github/workflows/release.yml#L98).
2. Crew 0.29.0 selects Studio 0.25.0. For comparison, the
   [Crew 0.28.6 source](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/package.json#L87)
   selects Studio 0.24.3. A new Studio package alone leaves that choice
   unchanged.
3. In a clean Crew checkout, [`build:with-studio`](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/package.json#L47)
   adds a step after the service build. The [copy script](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/scripts/bundle-studio.mjs#L34)
   locates the installed dependency, requires `dist/index.html` and
   replaces Crew’s `dist/studio/` with the complete bundle. Check the
   installed combination with a sample project before sharing it.

**What becomes public when?** The tag workflow publishes the npm package
first. After the registry check it creates a draft GitHub release if one
doesn't exist. An existing release keeps its state and notes. Holding the
draft leaves the package available on npm. Check both before retrying
a failed step.

The website has its own Pages workflow. A push to
`main` or a manual run can rebuild `site/dist/`. To confirm an editor
fix reached someone, check the Studio bundle served by their running
Crew installation and reload that page.

**Checked on this release** means we ran it on the build you install. **Tested** means automated tests run it. **Not tried yet** means it’s built and we haven’t run it in this setup. **Beta** means it works with known rough edges.
