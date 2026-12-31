# wicked-studio

> [![npm](https://img.shields.io/npm/v/wicked-studio)](https://www.npmjs.com/package/wicked-studio) · [![CI](https://github.com/mikeparcewski/wicked-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/mikeparcewski/wicked-studio/actions/workflows/ci.yml) · [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**Give a coding agent a question, turn the answer into a job and see who checked the change.**

A customer got two receipts for one order. Start by asking where checkout retries a
payment. Follow the cited lines, ask another helper what happens if the first payment
succeeded, then propose a fix. Before you accept it, look for the test that submits
the order twice. A green check for a different case still leaves your question open.

Studio is the team workspace for the five [Wicked Labs](https://wickedlabs.ai/)
experiments. [Crew](https://github.com/mikeparcewski/wicked-crew) is the job
engine and serves the workspace. [Interactive](https://github.com/mikeparcewski/wicked-interactive)
is the editorial engine. Use the same project to fix checkout, make a support
dashboard and write a release brief. [Garden](https://github.com/mikeparcewski/wicked-garden)
supplies skills and tools. [Estate](https://github.com/mikeparcewski/wicked-estate)
maps code and holds memory.

You can also use a [Crew client](https://github.com/mikeparcewski/wicked-crew)
or [edit HTML in your own build](https://github.com/mikeparcewski/wicked-interactive/blob/3edcca5a439970517925109ecd39d660a76fbffd/src/index.js#L4).
To use Studio itself you need a compatible Crew service.

Reading the npm package? Open the [Studio 0.25.0 guide index](https://github.com/mikeparcewski/wicked-studio/blob/v0.25.0/README.md) for the guides and examples linked below.

[Get started](#get-started) · [Projects and jobs](docs/using-studio.md) · [Apps and editors](docs/apps-and-editors.md) · [What’s tested](docs/whats-tested.md) · [Architecture](docs/architecture.md)

## Get started

**Joining an existing team?** Open the Studio address your administrator gives you
and sign in when asked. All you need on your computer is a browser. See
[working with a team](#working-with-a-team) before sharing work.

**Setting up your own service?** On the Mac that will run Crew, follow the
[installation guide](https://github.com/mikeparcewski/wicked-installer/blob/main/docs/INSTALL.md)
to prepare the host. Run the installer and select **Choose a bundle**. Pick
**Quick Start** for code or **Creative Suite** to include the Interactive document service.

```sh
npx wicked-installer
```

Resolve any missing prerequisites in the installer’s readiness report. Run
`npx wicked-installer status` to check again. If Crew is already set up, skip
the installation. Start one service and leave it running.

```sh
npx wicked-crew serve
```

Wait for `WICKED_CREW_READY` and open [Studio on this computer](http://127.0.0.1:7701/).
If you selected a different port, use the port in that line. Open **Governance →
Helpers**. Open a helper and sign in if needed. If the sign-in card stays
open, choose **I’ve signed in: check again**. Otherwise use **Check now**
when offered. If Studio finds no helpers, follow **How to install a helper**
on the Crew host, then choose **Check again**.

### Your first conversation

Use a small repository you trust and can share with your model provider. A Node.js
project with a `package.json` and a `test` script makes this easy to check.

1. Choose the **+** beside **Projects**, give the project a name and open it.
   The first tab is **Overview**. It shows work in progress and a place to continue in chat.
2. Select **Add a repository**. Confirm the project, choose **On this computer**
   and enter the repository’s full path on the Crew host. Check its name.
   For the map alone, clear **Then capture learnings from it** if offered.
   Choose **Register and onboard**.
   Wait for the setup job to finish. On the repository page, choose **Open graph**
   and find a function you know. If the map is missing, check the job and use
   **Map this repository** when offered. [Troubleshoot setup](docs/using-studio.md#when-something-is-missing).
3. From the project, choose **New**. Check the project name, open **Context**
   and select your repository by name. Choose the helper that answers and ask *What command does the test script in package.json run? Quote the
   line and give me its path. Don’t edit anything.*
4. Compare the answer with `scripts.test` in your checkout. Open the conversation
   again from **Recents**. You should find the question and answer together. If the
   file is missing, check which repository the conversation could read.

## What you can do

- **Work with one helper or several.** An **Understand** analysis uses one helper and no reviewer
  when Crew offers that workflow. In ordinary chat, choose a lead, switch models
  where supported or ask for a separate advisory opinion. For an independent code
  review, use distinct agent tools and check the job’s receipt.
- **Start a change.** Ask for a job in chat or type `/` to browse workflows. Read the
  version, steps, helpers and proposed delivery before choosing **Start**. The
  **Recents** heading opens Jobs, where **Start a job** or **New job** gives you
  another way in.
- **Set a standard for the next project.** Use **Learn** to draft rules from
  examples. Review suggestions before adopting them. Use **Governance → Evaluate**
  to try the rules against examples of behavior. [See how learning works](docs/using-studio.md#rules-memory-and-learning).

- **See what finished.** Open **Insights**. Choose a period, read how many jobs
  ended and jump to **Quality** or **Cost**. Look for a small sample warning
  before drawing a conclusion. [Usage counting](docs/using-studio.md#usage-consent)
  is optional and separate from job results.

### How you stay in control

Where Crew offers power mode, it defaults on unless the service setting changes it.
For an eligible proposal, turn on **Review plan** before starting to review the
plan first. In the New job form use **Power mode** on a named workflow. The switch
is absent for Draft epics or Demo video. Crew decides eligibility. A workflow
outside the supported repository presets and composed plans runs phased even with power on.

At delivery, check the diff, the tests and the reviewer named on the record.
A stand-in, a waived test and independent acceptance mean different things.
[Read a job’s checks](docs/using-studio.md#read-the-result) before handing it over.

### Apps and data

Start in **Apps** with a project and a data source. Ask for a count of orders with
duplicate receipts. Compare the dashboard with a known order. Choose peer review
or preview and accept a checked draft yourself. [Build an app and control access to data](docs/apps-and-editors.md#build-a-dashboard).

### Plugins

Open **Behaviors → Plugins** to see which editors open your documents and which
plugins add sections to a job. Try an editor on a sample before using it on a
real file. The built-in Page and Document editors have `network.media` by default
for external images and fonts. An editor from someone else never gets it. [Inspect an editor’s permissions](docs/apps-and-editors.md#inspect-or-create-a-plugin).

### Working with a team

Crew starts on loopback with sign-in off by default. Before sharing, enable sign-in,
give each person a separate identity and use HTTPS or an SSH tunnel to loopback.
Keep the service and its local cluster on the host. A project groups work.
It doesn’t restrict who can read a shared job. [See roles, remote access and handoffs](docs/using-studio.md#share-a-service).

## Requirements

- **Crew host** for the setup above — Node.js 22.12 or newer, npm, Git, uv,
  Garden skills, Estate for indexing and a local Kubernetes cluster. On a Mac use
  Rancher Desktop with Kubernetes enabled, the dockerd engine and a positive
  per-pod process limit of at most 4096. The installer
  checks the prerequisites. [File uploads have a higher Node.js minimum](docs/apps-and-editors.md#choose-what-a-helper-can-read).
- **Other hosts** — Native Windows is unsupported for governed runs with
  repository checks. On Linux, install `bubblewrap` for the default host
  checks. On WSL2 run the service and keep checkouts inside the distribution.
  [Check the host requirements](https://github.com/mikeparcewski/wicked-core/blob/main/README.md#platform-support)
  before launching a job. The browser can run on a different computer.
- **Agent tools** — Start with one available helper for chat. With Crew’s
  default container setup, Claude Code and GitHub Copilot CLI sign in through
  temporary containers. Codex, OpenCode and Pi use their CLI on the Crew host.
  [Check connections and helper settings](docs/using-studio.md#choose-who-answers).
  Have a second, distinct tool ready for independent review. Provider charges may apply.
  When you use a Claude subscription, the Claude Code worker receives the sign-in
  token. Read [how Crew handles credentials](https://github.com/mikeparcewski/wicked-crew/blob/main/docs/seats.md)
  before giving a worker access to a repository.
- **Browser** — use a current browser with WebSockets and a secure context for chat.
  Local loopback works for development.

## Keeping it up to date

Update Crew through the installer, restart the service when the work is idle and
reload Studio. `npx wicked-crew --version` reports the versions in that installation.
The running service can still be an older process. These guides describe the source
in this checkout. [Crew releases](https://github.com/mikeparcewski/wicked-crew/releases)
bundle particular Studio builds, and some controls depend on the capabilities Crew reports.

## For developers

Studio is a Vite and React client. Keep all Crew interactions on its published
`/api/v1` and `/ws` interfaces. Shared types come from `wicked-crew-api-types`.
Add missing wire types there first. Keep Crew source imports out of Studio.

See [how the browser, Crew and editors fit together](docs/architecture.md)
and [how to verify a build](docs/releases.md). The [Astro website package](site/package.json)
is a separate project.

### Develop

With Crew running on the default port, use Node.js 24 as in CI. In a second
terminal at the root of a full checkout, run the following commands.

```sh
WICKED_STUDIO_SKIP_PREPARE=1 npm ci
VITE_API_HOST=127.0.0.1:7701 npm run dev -- --strictPort
```

Open `http://127.0.0.1:4200`. The install flag skips the automatic build on
a clean checkout. The port flag keeps Vite on an origin Crew recognizes.
If the port is busy, stop the other preview or development server first.

### Standalone build

Use the full [source checkout](https://github.com/mikeparcewski/wicked-studio)
with dependencies installed as in [Develop](#develop). The npm package contains
the built browser files. It has no server command or package-level JavaScript API.

Keep Crew running on port 7701 and stop the Vite development server to free
port 4200. Set `VITE_API_HOST` at build time to a host and port without a scheme.

```sh
VITE_API_HOST=127.0.0.1:7701 npm run build
npm run preview -- --host 127.0.0.1 --strictPort
```

Open `http://127.0.0.1:4200` and check that you can see the projects from your
Crew service. The override uses HTTP and WS. For shared HTTPS access, rebuild
without the override and [serve the bundle with Crew](docs/architecture.md#browser-and-service)
at the same origin. See the [client resolver](src/api/client.ts#L106)
and [standalone browser check](e2e/studio_standalone_test.py).

### How Crew ships this UI

Studio packages the built `dist/`. Crew’s `build:with-studio` copies its pinned
Studio dependency into the service. Shipping a new UI also requires updating
that pin. A source checkout with the same version number can contain later work.

### Contributing

Work on a branch. Run the checks from the repository root.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Read [the contributor guide](AGENTS.md) for browser journeys. After changing a
`data-testid`, run `npm run manifest:testids` and review the
[inventory](testid-inventory.json) diff. The [inventory check](tests/testidInventory.test.ts#L53)
compares it with the source. For product changes, add a
[changelog fragment](changelog.d/README.md). Open a pull request and address
review and CI feedback.

### Provenance

Studio began in Crew’s `packages/studio`. The [earlier repository](https://github.com/mikeparcewski/wicked-studio-archived)
is archived.

## License

[MIT](LICENSE)

**Checked on this release** means we ran it on the build you install. **Tested** means automated tests run it. **Not tried yet** means it’s built and we haven’t run it in this setup. **Beta** means it works with known rough edges.
