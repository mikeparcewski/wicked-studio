# How Studio connects the team

[Use Studio](using-studio.md) · [Apps and editors](apps-and-editors.md) · [Build and release](releases.md) · [What’s tested](whats-tested.md)

One project can contain a checkout fix and a page explaining it. The job
that changes the code and the version of the page you review have different
identifiers. Keep both when you report an issue or build a client.

## Choose an integration

| Goal | What to use | What else you need |
|---|---|---|
| Give the team a browser workspace | Serve the [built Studio files](../package.json#L27) with the project’s Crew service | A browser, compatible Crew and the capabilities required by each job |
| Connect your own interface to the job engine | Crew’s HTTP and WebSocket endpoints, with [type-only declarations](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew-api-types/package.json#L6) for TypeScript | A running Crew service and any required sign-in. Your client implements the requests. |
| Edit HTML in a build step | The [Interactive JavaScript entry point](https://github.com/mikeparcewski/wicked-interactive/blob/3edcca5a439970517925109ecd39d660a76fbffd/src/index.js#L4) | Node.js and that module’s dependencies. Your application saves the result. |
| Add an editor or job panel inside Studio | [Editor protocol](#extend-the-editor) | A compatible host, a plugin bundle and the permissions your feature uses |

The five experiments in [Wicked Labs](https://wickedlabs.ai/) can work
together in Studio. Crew connects the configured workers and tools. Garden
supplies skills and tools. Estate maps code and holds memory. Installing the
browser files alone does not set up any of these services.

## Browser and service

[React mounts the application](../src/main.tsx#L18). The browser gets
its capabilities and data through [Crew’s HTTP API](../src/api/client.ts#L236).
The [wire declarations](../src/api/types.ts#L20) are build-time types.
The browser has no reason to import Crew implementation files.

A normal production build uses the current page’s origin for `/api/v1`
and connects to `/ws` with WS or WSS according to the page protocol.
Setting [`VITE_API_HOST`](../src/api/client.ts#L100) at build time selects
an explicit host and port with HTTP and WS. Use that option for local
development. For shared access, [use sign-in and a protected connection](using-studio.md#connect-from-another-computer).

If you serve Studio yourself, use the complete `dist/` as the web root.
The built page requests assets from `/assets/` at the origin root. Mounting
the files only under `/studio/` leaves those URLs unresolved. Route `/api/`
to Crew and forward WebSocket upgrades for `/ws` and
[`/ws/terminals/:id`](../src/api/client.ts#L125-L126). Serve static files
before returning `index.html` for client-side navigation. Crew’s own
[static routing](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/src/api/server.ts#L3637)
keeps those service paths out of the page fallback.

## Follow a code job

1. In [the launch client](../src/api/client.ts#L402) a request to
   `POST /api/v1/runs` returns a `runId` on success. Use it to reopen
   the job and inspect [its evidence](../src/api/client.ts#L277).
2. [Studio subscribes](../src/App.tsx#L263) to [events over the socket](../src/hooks/useEventStream.ts#L35).
   The client [retries a closed connection](../src/hooks/useEventStream.ts#L60).
   If updates stop, reload the job and check the live service before
   submitting another launch.
3. When a decision is required, check the job and current request.
   Studio [posts the decision](../src/api/client.ts#L446) to the job’s
   gate endpoint. Look at the next status and final checks before
   accepting the result.

## Follow a page edit

Interactive is the editorial engine. A document belongs to a particular
workspace. The browser uses [the project’s Crew route](../src/api/interactive.ts#L254)
to reach it. A saved version number identifies what a reviewer saw.

1. Save the edit and select the version. The editor passes [the displayed
   version](../src/components/editorHost/hostTabs.tsx#L48) to **Checks**.
2. **Review this version** sends [the document ID and version](../src/board/checksPanel.ts#L92)
   through the [project events endpoint](../src/api/interactive.ts#L591).
   Interactive [validates the version](https://github.com/mikeparcewski/wicked-interactive/blob/3edcca5a439970517925109ecd39d660a76fbffd/src/service/server.js#L1405).
   Crew [defines the review roles](https://github.com/mikeparcewski/wicked-crew/blob/228ad3aa92963341661adb55bc453d9ddaadcf66/packages/crew/src/interactive/review-events.ts#L91).
3. Studio reads [the checks for that version](../src/api/docChecks.ts#L66).
   While waiting, the [panel](../src/components/session/ChecksPanel.tsx#L54)
   schedules another read ten seconds after the last one finishes. After
   fifteen minutes, check again manually. The panel can recognize a
   [previously completed review](../src/components/session/ChecksPanel.tsx#L73).
4. All four [review roles](../src/board/checksPanel.ts#L12) must have
   results for [that version](../src/board/checksPanel.ts#L84). A completed
   review may have findings or missing checks. [Read the verdicts and
   attribution](apps-and-editors.md#ask-for-a-review-after-a-page-edit).

## Extend the editor

Start with [the shipped editor definitions](../scripts/build-editors.mjs#L26).
Choose the artifact kind, sizes and permissions you need. A full-screen
editor and a panel can present different views of the same artifact.

The [`wicked.editor` envelope](../src/editors/protocol.ts#L10) uses
version 1. The [negotiated protocol](../src/editors/protocol.ts#L18)
is separate. The host first selects the highest shared version from 1, 2
and 3. For versions 2 and 3, include a valid `surfaces` declaration in
[`plugin.ready`](../src/editors/protocol.ts#L407). It must match the
registered declaration when one exists. If this [check fails](../src/editors/host.ts#L527),
the host uses version 1 if the plugin offered it. Otherwise the plugin
cannot start. For job events, confirm protocol 3 and the granted topics
in [`host.hello`](../src/editors/host.ts#L557) before listening for
[`events.batch`](../src/editors/host.ts#L575).
See the [negotiation tests](../tests/editorProtocol3.test.ts#L64).

[Permissions](../src/editors/model.ts#L100) determine what a frame can do.
The Page and Document editors have `network.media` in their built-in
defaults. If the service lacks the grants route, the [fallback](../src/editors/model.ts#L164)
gives third-party editors no permissions. Inspect the installed bundle
and [try it on a sample](apps-and-editors.md#for-plugin-authors).

**Checked on this release** means we ran it on the build you install. **Tested** means automated tests run it. **Not tried yet** means it’s built and we haven’t run it in this setup. **Beta** means it works with known rough edges.
