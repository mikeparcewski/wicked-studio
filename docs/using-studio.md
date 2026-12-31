# Working in Studio

[Start here](../README.md#get-started) · [Apps and editors](apps-and-editors.md) · [Coverage and limits](whats-tested.md)

Suppose checkout sometimes sends a second receipt. You want to know which request
caused it, whether a fix works when a payment times out, and what to tell support.
Keep the investigation, the change and the support brief in one project. Each
has a different way to check the result.

## Set the scope

Use the **+** beside **Projects** and name the project. It opens on
**Overview**, where you can check work in progress and decisions that need you.

Type a question on the project’s landing page and choose **Continue in chat**.
Check the project name and read the draft before sending. **Work** includes
requirements and documents. **Jobs** lists the project’s runs. In **Settings**
you can edit the name and description. An administrator can archive or restore
the project. Archived projects stop taking new work.

For a repository already in Studio, choose **Attach one already added** on
the project’s landing page. Search by name in **Repositories** and choose
**Attach** beside the matching name. The same checkout can belong to more
than one project. The unfiled list has no repository membership of its own.

For a new checkout, choose **Add a repository** on the project’s landing page.
Check the project name at the top of the form before registering it.

| Choice | What to supply | What to check |
|---|---|---|
| **On this computer** | A name and the full folder path on the computer running Crew | **Register and onboard** should open the repository’s page. |
| **From a URL** | A Git URL Crew can clone, a name and optionally a checkout folder on the host | **Clone and onboard** should show the registered location. |
| **Then capture learnings from it** | Leave it selected to request suggestions after indexing | Automatic capture is on by default. Project or installation settings can turn it off. For indexing alone, clear the box if it appears. |

Open the repository’s **Jobs** tab and check that setup finished. Choose
**Open graph** and compare a caller and a function with their source files.
The graph can display just part of the index. For the total symbol count,
return to the repository overview.

If registration succeeded but the project link failed, attach the existing
registration from **Repositories**. If the folder moved, correct the path
on the Crew host before indexing again.

### Read before changing anything

Open **Understand** in the project. With several registered repositories,
check which ones are selected. Ask
*Where can checkout call the receipt sender twice? Show the caller and the test
that covers a timeout.* When Crew offers the read-only analysis workflow, it uses
one helper. A service without that workflow falls back to ordinary chat.

Compare any cited file, line or commit with the repository. Where Crew supplies
citation checks, Studio marks references it couldn’t verify or had to correct.
An unchecked reference still needs a look. Even a real file can be the wrong
evidence for an answer.

In a repository conversation, open the chat details and expand the repository
list. Choose **Code graph** or **Requirements graph** for one of the listed
repositories. If Studio couldn’t read the graph, try opening it before
assuming you need to index the repository again. A repository removed from
the registry can remain in the list by name. Page-specific chats omit these
graph shortcuts.

To plan across repositories, open **Requirements** for a repository. **Generate it**
or **Keep mapping** starts the setup for a mapping job when offered. A placeholder
isn’t a validated requirement, and rows marked **not counted** explain why.
On the project’s **Work** tab, open the requirements list, select up to 40 items
and choose **Draft epics**. Confirm the project and selection before starting.
The result is a document to review. Studio does not yet publish epics to a tracker.

## Choose who answers

A *helper* is an agent you can choose in Studio. A *seat* is a configuration
of that agent. Two named helpers can use different models or effort levels
and share one sign-in.

Open **Governance → Helpers**. Under **Connections**, expand the connection
count and open the tool you want. Follow its sign-in instructions. Run any
terminal command on the Crew host. Pi sign-in normally needs a human
administrator. If the sign-in card stays open, choose
**I’ve signed in: check again**. Otherwise use **Check now** when offered.
Signing out of a connection affects every helper that uses it.

To save a different model or effort level, a human operator or administrator
can choose **Add a helper** once Studio lists a tool. Give the helper a
**Name**, choose its **AI tool** and **Model**, then set **Effort** if offered.
Choose **Add helper**. Pick the new helper for a chat or job. A human
administrator can open it and turn on **Use … for new work** to include it
by default across the service. Two helpers on one tool still count as one
tool for independent review.

1. Open the project and choose **New**. Inspect **Context** before sending.
   The project’s repositories are the usual scope there. For a fixed list,
   select up to 32 repositories by name. **All registered repositories** is
   a separate choice. Outside a project, **Platform context** starts with no
   repository selected.
2. Choose the helper that answers. When Crew supports team answers, other
   eligible helpers picked for new work can join the chat. For an investigation
   with one helper, use **Understand** when its read-only analysis workflow
   is available.
3. Check that any attached project, job or document matches the question.
   Send the question. The **Context** choice stays fixed for that chat. With
   project or all-repository access, Crew can refresh the list on later
   messages and include newly added repositories. Start a new chat to
   choose a different scope.
4. Where Crew offers a handoff, choose a different helper or model for the next
   turn. The chat model affects replies. A job uses its own assigned helpers and
   review settings. If **Ask for an opinion** is available, ask a specific question
   such as *Which failure case did we miss?* An **Advisory opinion** doesn’t
   count as a job review.

**Files.** Attach, drop or paste PNG, JPEG, GIF, WebP, text or PDF. The client
limits a message to 10 files, 10 MiB per file and 20 MiB combined. Files identified
as `application/json`, including a JSON evidence bundle, fail the chat attachment
check. Crew makes the final decision. Send attachments in the main conversation
before asking for an opinion.

**Finding work again.** **Recents** starts with the last seven days of activity.
Filter by keyword, state or time. Use **Search** (⌘K or Ctrl+K) for a particular
job, including one of several in the same conversation. Ending a chat asks for
confirmation and keeps the history.

**Voice (Beta).** Where Crew provides voice, try it on the host. It requires
a human operator or admin, a loopback connection to Crew, a working microphone,
browser permission, whisper.cpp and a speech model. Studio asks before the
model download. You can decline the microphone. Review the on-screen action
before confirming a spoken decision.

### Plan the worker setup in chat

If Crew offers **Set up infrastructure**, open a regular conversation
of your own with one workspace helper. Try this question without
attachments or an opinion request.

> `/infra @kubernetes What should I check on the Crew host before running a job?`

`/infra` defaults to Kubernetes. To switch guides, click the current
guide name or **Choose a guide** beside the plan-only notice. Studio keeps
your question as you switch.
Check the question before sending. Keep credentials and configuration
files private.

The helper can suggest checks for this turn. It cannot inspect the host
or apply changes through `/infra`. If the guide is unavailable, ask the
administrator to check which guides are enabled and published. If no
helper can start, ask the administrator to check the
[host installation](../README.md#get-started) first. A `cluster inspect`
command checks a target. Setting up workers requires a separate action
on the host.

## Turn the investigation into a job

**Check who will see the work.** On a shared service the job, its brief and
copied inputs can be visible to other job readers even if the chat is private.
Review the proposed text and sources before starting.

In chat, type `/` and choose a workflow Crew offers. Try a bug fix with a
specific acceptance condition.

> When the payment provider times out after accepting a payment, retrying the
> same order should send one receipt. Add a regression test for that case and
> show the failing and passing results. Keep the receipt text unchanged.

Choosing an item lets you finish the brief. Sending a workflow request can
produce a proposal. Read the version and which helpers do the work. A newer
proposal can change either. Pressing Enter in the ordinary message box while
a proposal is visible sends a message. Use the proposal’s own action to start
that version. While one job is active, you can inspect a second proposal in
the same conversation. **View current job** opens the work holding up the next start.

For a catalog view, open **Recents → New job** or **Start a job**. The setting
to start in chat can send a generic New job straight to chat. For a named
workflow in the form, check its repository, project, helpers and delivery
target. Choose pull request delivery only when the host has access to the remote.
Read the final summary and confirm the actual destination.

### Decide when to review

Power mode lets one agent lead the build over a series of turns. Checkpoints
can change the level of scrutiny as work grows. When offered, **Review plan**
on a chat proposal turns off power mode for that start and holds the job for a
plan review. A phased job follows the workflow’s individual steps. Crew may
require this even when power mode is the default.

When a job needs you, open the decision to see its choices and any recommendation.
For a revised plan, check the added steps and who will be asked. Send proposed
changes with the decision where available. **Undo** on a queued decision works
while the countdown is visible. Closing a notification leaves the decision open.
**Approve all** applies to eligible ordinary approvals, leaving plans and
deliveries for separate review.

During the build, follow tool calls and edits in the job. Where the power build
offers a message, the agent reads it on its next turn. If the connection drops,
check the job again before repeating a request.

## Read the result

Open the job and inspect its steps and **Changes**. For the checkout example,
look for two attempts with the same order identifier, one successful payment
and one receipt. Check a different order still gets its own receipt. Compare
the code and the test output with the exact change you plan to deliver.

When Crew supplies an assurance receipt, read what was required, what ran,
who built and evaluated the work and which checks were skipped. Check the
attempt and revision. A later attempt can invalidate an earlier receipt.

| On the record | How to use it |
|---|---|
| **Reviewed by another agent …** and **Review level: 7 of 10** | What happened, and beside it how much that review counts, from 0 to 10. It informs you and decides nothing. A job keeps the scale it started with. A reviewer who asked for changes, and an older record, have no number. |
| **Review level not available** | This service is from before review levels. Read who took part instead. |
| **A different helper took part in the checks** | Someone else checked it, but the record does not confirm that its review accepted the work. |
| **Independently accepted** | Identify the builder, reviewer and judge where listed. Use different agent tools for independent review and check providers if your standard requires different providers. |
| **Stand-in** | An eligible job can use a fresh session of the same tool for a required role. This is a weaker check. Sign in another helper if independence matters. **Use stand-ins for every job** changes the service setting. |
| **Reduced assurance** or **Floor-only approval** | Read the checks that actually ran. The former relaxes review requirements. The latter can reflect automatic checks without a separate judge. |
| **Waiting for an independent check** | Read why the check stopped. When offered, **Re-run the judge** checks the work as it stands. **Approve as your own judgment** records your decision without an independent check. |
| **QE acceptance** | A separate check of the result against the request. Look for its outcome. Required, waived by score, disabled and skipped with a reason are different states. Where offered, forcing acceptance keeps the check required. Skipping it requires a reason. |
| **Unverified delivery** | Check the delivered revision again before relying on the earlier results. |

Use **Evidence → Download the evidence** on the job to save the record. Check
the job identifier and contents before sharing it. For an open pull request
shown on the delivery card, **Revise this PR** can prepare a follow-up on that
branch. Verify the target before starting.

### Use the result in the next job

A teammate with operator access can prepare the support brief on the same
Crew service. Give them the shared job ID. They can use their own chat.

1. Open the same project and choose **New**. Under **What the chat can see**,
   choose **Add**, search by job ID and select the matching **Run**. If it
   isn’t listed, type `run:<id>` in your question with the full ID.
2. Ask *Which test shows that a retry sent only one receipt? What evidence
   do we have that the fix is live?* Check the answer against the original
   job and the release record. Crew can shorten the job brief. A passing
   test alone says nothing about deployment.
3. With Interactive available, ask for a [one-page support brief](apps-and-editors.md#make-a-document).
   Check the sources and helpers on the proposal. Before sharing, [review
   the saved version](apps-and-editors.md#ask-for-a-review-after-a-page-edit).

### Read across jobs

Open **Insights** and choose a period. A job counts when it ends. A running
job can appear in your project before it appears in the totals. Use the
section links to jump to **Job outcomes**, **Quality** or **Cost**. A small
sample can tell you which job to investigate. Wait for more history before
drawing a trend.

## Rules, memory and learning

For a reusable checkout rule, describe an observable outcome such as *Every
payment retry test checks both the charge count and the receipt count.* Keep
a note like *Our test gateway can simulate a timeout after acceptance* in memory.
A rule says what to check. A memory gives later helpers relevant context.

**Keep a note in one project.** In **Governance → Memory**, choose
**Add a memory…**. Under **Recall it on**, change **Every project** to
the project you want. For a repository-specific note, also choose
**Only on this repository**. Check both choices before **Add and approve**.
Confirm the project on the saved note.

In Memory’s **⋯** menu, choose **Add with chat** and tell the helper what
to remember. When **Which should helpers remember?** appears, all notes
start selected. Clear any you want to leave out. Open **Choose a project**
and pick one active project for the selected notes. Choose **Every project**
only if all of them apply across projects. To limit a note to one repository,
use **Add a memory…** instead.

Choose **Propose for review** and check how many notes were filed. In
**Memory → Proposed**, read **Can be recalled after approval** on each
note before choosing **Approve**. **Edit** changes only the words. If
the scope is wrong, choose **Reject** and propose the note again with
the right scope.

If you've already approved a note marked **Everywhere**, choose **Retire**
on that individual note and add a scoped replacement. Retiring a note
cannot remove it from a brief a helper already received.

- In **Learn → Style**, supply examples you’re authorized to share. Team
  documents and example repositories can start separate jobs. Review the
  proposed rules and memories before keeping them. The source and pending
  proposals can be stored while you decide.
- An administrator can choose **Learn → Rules → Tests with every fix**.
  Choose **Open** on the saved rule to see it in **Steering**. For a new
  copy, **Obligations** includes `check:test-fails-on-base`. A review can
  check whether the regression test fails without the fix. Check the review
  verdict and test output. Restoring a retired rule keeps its saved settings.
- **Advisory** means the starter adds no step to the plan. Leave that review
  check in place. **Hold work to it** is disabled on a new starter with no
  phase or tool in **Applies to**. The explanation tells you how to add a
  separate planning rule. You can still remove an existing hold.
- To require a **Test** step, try a separate rule in a sample workspace.
  In **Governance → Steering**, filter to **Testing**. Choose **… → Add a rule**,
  write the requirement and enter `plan.compose` in **Applies to**. Press Enter,
  save and open the new rule. Choose **Hold work to it**, select the Test step
  and confirm. Without a narrower scope this can affect the whole workspace.
  Preview the plan. If you need both Test and Review, ask for Review explicitly.
- **Personality** adjusts the voice of the replies, with a project override.
  **Brand** handles colors.
- An administrator can change **After-job learnings** in
  **Learn → Capture**. The default is
  **Collect and summarize**. Summarizing uses an eligible helper that didn’t
  build the job. Without one, a job may produce no suggestions. **Collect**
  omits that summary. **Off** disables after-job learning. The repository
  onboarding switch is separate and starts on. Choose **Save**, visit another
  Learn tab and return to **Capture** to confirm the choice. A full browser
  reload can require a new sign-in. The host can lock a choice. **Settings →
  Advanced** links here.
- If a finished job proposes memories, **Review** opens its proposals in
  **Governance → Memory**. Inspect the source job and scope. Approve only
  lessons that should inform future work. Matching approved notes can appear
  in a later workflow brief. A missing memory store can leave them out.
- On services using `WICKED_DECISIONS=on`, **Remember** can turn a recognized
  instruction into a rule. Check the proposed rule and project first. The
  default ledger mode doesn’t show that control.
- To try a rule, use **Governance → Evaluate** with example behavior. Inspect
  both misses and false alarms before extending the rule to more projects.

Use **Settings → Schedules** for **Review recent work** and **Run
evaluations**. Check the switch and cadence, or use the button to run one
now. Schedules for followed topics remain in **Learn**.

### Usage consent

**Insights → Studio usage** is available when Crew supports counting. Usage
starts off. A human operator or admin can read the combined totals and
choose **Count what I use in this browser**. With sign-in enabled, that
choice belongs to the signed-in person in that browser. An observer has
neither the switch nor access to totals. Do Not Track or Global Privacy
Control keeps counting off.

The usage report counts Studio’s own page and component names, which page
came before, and whether kinds of requests were accepted or failed. It
excludes the words you type or read and the names of your projects,
repositories, files and people. These limits describe the usage counts.
Crew separately stores the chats, jobs and documents you create.

Crew keeps combined daily totals on its host for 30 UTC dates. Turning
counting off stops new collection and drops queued counts. Earlier totals
remain until they age out. If the browser can’t save the change, check the
switch again after reloading. To turn this feature off for the installation,
an administrator can start Crew with `WICKED_STUDIO_USAGE=off`.

Start with **People** for seven days. Compare **Shown** with **Used** for
a component and choose **Automated checks** separately. Counts reflect
participating browsers. Reloading a page can count another visit. An accepted
request can still lead to a failed job. **Save as file** downloads JSON for
the selected traffic group and period.

In **Studio usage**, a project’s landing page is **Project overview**. You
can distinguish visits to **Learn** tabs such as **Capture** and identify
**Schedules** in Settings.

If the link is absent, check whether the installed Studio bundle includes
`usage-catalog.json` and Crew loaded it at startup. A separate browser build
alone cannot enable counting on a service missing that catalog.

### Reuse a process

Open **Behaviors → Workflows**. Where Crew supports chat, **In chat** lists
tasks. Select a task to see its details, then choose **Open in chat**.
Check the project and finish the unsent request. **Saved** lists workflows
you can open, edit or duplicate.
**All steps** shows the full workflows. A service without chat offers the
steps directly.

If Crew supports creating workflows in chat, choose **Create in chat** to
start an unsent `/workflow` request. Try *Review checkout changes, require
a retry test and hold delivery for a human.* Use **Build by hand** if you
already know the steps. Where chat creation is unavailable, **New workflow**
opens the builder.

Check the project before editing. When a project and the workspace have
workflows with the same name, check the steps on the project's saved card.
Edits to an inherited workspace workflow apply to the workspace. If Studio
can’t read saved workflows, refresh before choosing one.

For a draft from chat, choose **Review workflow**. Check the steps and
approval points before **Save workflow**. This saves it for the whole
workspace, even from a project chat. The manual builder uses **Save preset**.
Use `/` in chat to find a saved workflow under **Yours** when available.

### Add a skill

1. Open **Behaviors → Skills** and choose **Add skill…**. Review the instructions
   and their source before sharing them with your helpers.
2. Paste one `SKILL.md` or use **Choose a file…** to open a Markdown file up to
   256 KB. Keep one `name` in the header between the two `---` lines.
   It must start with `wicked-garden-`, for example `wicked-garden-release-notes`.
   Studio fills in the name. If you entered another name, make the two match.
3. Check the text. Selecting the file leaves a draft. Choose **Add skill** to
   save it. You need permission to change skills. Review the findings before
   publishing.

For several files, paste a JSON object with relative paths as keys and file
contents as strings. **Replace files** requires the complete map, including
`SKILL.md`. It removes files left out of the map.

For an existing file, **Save** records an edit and **Publish** makes
the new snapshot available to workers. Fix any blocking findings before
publishing again. Use **Behaviors → MCP** to manage tool servers. In
**Governance → Steering** a rule can target a specific server and tool.
Treat local tool commands as programs run on the Crew host.

## Share a service

One Crew serves the browser interface, API and live updates. The computer
running Crew also owns its repository paths, agent sign-ins and local cluster.
Before you share it, give operator and admin access only to people you trust
with that machine. Hosted model providers can receive prompts, code and other
material an agent reads. Review network access and data grants first.

### Give each person an identity

Sign-in is off by default. In local mode callers share the local administrator
identity. Use [Crew’s access guide](https://github.com/mikeparcewski/wicked-crew/blob/main/docs/auth.md)
to register a separate identity and token for each person on the host. Choose
the role explicitly. Use agent identities for automation.

| Role when sign-in is on | Typical access |
|---|---|
| Observer | Read shared jobs and results. Cannot start jobs or answer decisions. |
| Operator | Also start, steer and cancel jobs and answer ordinary decisions. A human operator can add and edit named helpers, approve memory proposals and manage editors. |
| Admin | Also change service settings and governance rules, archive or restore projects and read the team audit. Changing the default helpers for new work requires a human admin. A general terminal also requires a human admin by default. |

These roles apply across the installation. With sign-in required, Crew filters
a person’s chat and the runs that answer it by owner. A job explicitly started
from a proposal is shared. Its brief, copied inputs and results can become visible
to other job readers. Treat project documents as shared from their first version.
Keep private material out of prompts you turn into shared work.

### Connect from another computer

1. On the host, let active work finish, stop the local service and restart it
   with sign-in required after registering tokens.

   ```sh
   WICKED_CREW_AUTH=required npx wicked-crew serve
   ```

2. Keep Crew on loopback. Use a trusted HTTPS reverse proxy that forwards the
   Studio site, `/api/v1` and WebSocket upgrades under `/ws`, or use an SSH
   tunnel and open the forwarded address on `127.0.0.1` in the browser.
   Chat uses browser APIs that require a secure context. A plain HTTP network
   address can load the page and still leave chat unable to start.
3. Sign in with your own token. Studio keeps it in memory. Reloading can ask
   you to sign in again. For a trial, use two accounts with a harmless sample
   job. Confirm the observer can open the shared job and cannot answer its
   decision. Check the chat and job separately.

### Continue on another Crew

Set up Crew, skills and a local cluster on each host that will run jobs. Pick
the receiving service deliberately. Carry an approved file or brief into a new
job and identify the starting revision. For a pull request opened elsewhere,
Crew’s launch API can target an open pull request in the same repository
using `repoRef`, `workflow`, `deliver: "pr"` and `revisesPr`. Studio’s revision
button starts from a delivery it knows about. Each service keeps its own job
list. A running job stays on the service where you started it.

## When something is missing

- **Repository setup stops.** Expand **Technical details** if offered. If
  Crew reports a missing base skill, ask the administrator to check
  `GET /api/v1/diagnostics` on the Crew host. The service can open Studio
  while its skills are still unavailable. Check the Garden source, confirm
  that `uv` runs in the service environment and make sure the Python packages
  are available. After correcting the cause, restart Crew and confirm that
  `skills.state` is `published` and `skills.baseSkill.present` is `true`.
  Check for an existing registration before you try again.
- **Update wicked-crew to use chat.** Crew answered but lacks a required
  capability. **Open the Desk** to inspect existing jobs while you arrange an
  update. If Studio says it couldn’t read Crew, check the connection and use
  **Try again** first.
- **A helper is signed out.** Open its entry and check again on the host.
  Where available, **More for helpers → Check sign-ins now** refreshes the roster.
- **A control is missing or disabled.** Check the current project, role,
  installed services and workflow. Older services can omit features or
  report that an operation is unavailable. Look up the
  [specific checks and remaining live trials](whats-tested.md).

**Checked on this release** means we ran it on the build you install. **Tested** means automated tests run it. **Not tried yet** means it’s built and we haven’t run it in this setup. **Beta** means it works with known rough edges.
