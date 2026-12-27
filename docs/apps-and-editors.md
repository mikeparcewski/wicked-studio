# Apps and editors

[Start here](../README.md#get-started) · [Projects and jobs](using-studio.md) · [Coverage and limits](whats-tested.md)

Suppose support needs a way to find duplicate receipts. An app can show which
orders to investigate. A short slide deck can explain the fix. A demo can show a
new teammate where to look. Start with made-up orders so you know what each
result should say.

## Build a dashboard

Use a desktop browser, a project, a human operator or admin and a Crew service
that offers the app store, app chat and the App editor. For the file example,
use Node.js 24.12 or later in the 24 series, 25.1 or later in the 25 series,
or 26 or newer on the Crew host. If **Apps** shows only sample apps, you can
explore their made-up rows. Those samples don’t connect to your data.

1. Save the following as `receipts.csv`.

   ```csv
   order_id,receipts
   101,1
   102,2
   103,1
   ```

2. In **Behaviors → Data sources → Data & APIs**, choose **Add a data source**
   and **Upload (CSV, XLSX, SQLite)**. Use a fresh name such as
   `receipts_sample`, select the file, choose **The first row is the header**
   and select **Upload source**.
3. On the saved source, find **Helpers**. Leave **Helpers can see this
   structure** on and select just the trial project. Wait for the footer to
   confirm the project can use the source. The app needs this scope to read
   the snapshot. The helper can see its structure.
4. Open **Apps**. Check the project shown under the request, or pick the
   same project if there’s a choice. **Peer review** is the default. With one
   helper, open **Peer review** and choose **Build with one seat and accept
   the draft myself**. The button changes to **I review**. You can switch
   back to **A second seat reviews** without losing an unsent request. When
   the project and reviewer are right, send this request.

   > Use receipts_sample. Show the number of orders, total receipts and the
   > number of orders with more than one receipt. List only those orders in a
   > table with order_id and receipts. Keep it read-only.

5. With **I review**, choose **Preview checked draft**. Check for **3 orders,
   4 receipts and 1 affected order**. The table should show only order 102 with
   2 receipts. Use **Accept draft** or **Discard draft**. If the draft changes,
   preview it again. With peer review, inspect the review outcome, open the
   resulting version and run the same check yourself.

If the result is wrong, check the source name, header and project.

### Check the numbers yourself

You can check the sample without a helper or an app. Return to **Data sources**
and open `receipts_sample`. Choose **Write the SQL yourself**. The table is
`receipts`, from the filename. Enter one query at a time. Choose **Check**,
review the column names, then choose **Run**. Each edit needs a new check.

How many orders and receipts are there?

```sql
SELECT count(*) AS orders, sum(receipts) AS total FROM receipts
```

Expect 3 orders and 4 receipts. Which orders got more than one?

```sql
SELECT order_id, receipts FROM receipts WHERE receipts > 1
```

Only order 102 should appear, with 2 receipts. How many orders does that affect?

```sql
SELECT count(*) AS affected FROM receipts WHERE receipts > 1
```

Expect 1. Change order 102 to three receipts in a fresh copy of the sample and
repeat with the same filename and a fresh source name. The total rises to 5, but
the count of affected orders stays at 1. A dashboard showing 2 here is counting
extra receipts.

### Edit or share the result

- In **Edit**, try moving a card, resizing it or changing a heading. Use
  **Versions** to inspect a previous version. **Restore** makes a new version
  and keeps the intervening history. On a phone, use the viewer and chat where
  available. Return to a desktop for layout edits and version controls.
- **Share** can copy a Studio link before an app is published. Recipients still
  need access to Studio. **Publish** is a separate job. It requires a service
  that supports publishing and a running container engine on the host.
- For a signed-in site, arrange the site address, identity provider and audience
  with your administrator. Choose the appropriate OpenID Connect or Microsoft
  Entra rule. Studio disables **Public** if the app has any actions or a query
  that isn’t public. Check the published version, address and who can actually
  open it before circulating a link.

## Choose what a helper can read

A data source has several decisions. Which projects can use it? Can a helper
see the structure? Can a helper read rows? Can an app perform a particular
write? Check each separately. For SQL sources and uploads, start with the
**Helpers** section. The usual defaults show structure, allow no helper
queries and name no projects. **Every project** also covers jobs and chats
outside projects. Turning off structure blocks app access too.
**Ask a question of this data** is separate: it always gives its one helper the
table and column names, also with structure turned off. Do not use it if those
names must stay on this computer.

**Profile this source** saves its data shapes straight into knowledge, without a
review, and profiling again replaces them. See
[Crew’s data sources guide](https://github.com/mikeparcewski/wicked-crew/blob/main/docs/data-sources.md).

| Source | What to check |
|---|---|
| Uploaded file | Crew keeps a read-only snapshot. Excel uses the first sheet. Uploading again under that name replaces the snapshot. Helpers can inspect the structure. An app can read the data in scope. |
| PostgreSQL | Start with a read-only database account. Check the connection and table access. **Helpers can query this source** asks for a second confirmation. Results can reach a model provider. Review **Recent helper queries**. |
| MySQL | Apps can read in scope. Helper access covers structure only. |
| REST and MCP | Enabled, registered tools can reach apps across projects. Review the tools before registering them. |
| Issue tracker | Where available, open **Project management** and connect Jira, GitHub Issues, Azure DevOps or GitLab. Link the intended tracker project and check helper reads separately from any action that changes an issue. |

For a saved SQL source, try **Test connection**. Where **Ask a question of
this data** is available, inspect the proposed SQL before **Run**. Editing
the SQL requires a new check. For an app that needs a database write, review
the exact declaration and its grant on the saved connection. Leave writes
off for the dashboard above.

## Make a document

Crew uses [Wicked Interactive](https://github.com/mikeparcewski/wicked-interactive)
for documents. It can start the bridge on the host using a local executable
or `npx`. Check that the service can resolve the package and use the project’s
document directory. Have two available helpers for writing and checking.

1. In the project chat, ask for a release brief. Check the project, source
   material and helpers on the proposal. Select an editable detail to change
   it. Choose **Create draft** to start or **Not now** to decline. If the card
   offers **Make it**, use that to start or **Change something** to revise
   the request. Check the visibility notice before including conversation details.
2. To choose a format directly, open `/everything?tab=made` on your Studio
   service and choose **New document**. Select the project, brief, name and
   sources. Choose **Web page**, **Document**, **Slides** or **Brochure (print)**,
   or let Crew infer the format. Confirm the helpers and choose **Create**.
3. In the Page or Document editor, select editable text and press **Enter**.
   Change the text and press **Enter** again to save. Clicking away cancels
   the edit. For slides, reorder two slides and update the speaker notes.
   Reopen the version and check both. In **Review**, choose **Compare** for
   a proposed revision. **Keep it** accepts the revision. **Drop it** can
   restore the earlier deck if the version you reviewed is still current.
4. Check an export in its destination viewer. PowerPoint export redraws
   content, so review wrapping, fonts, notes and layout. If the export reports
   omitted media, check which assets it couldn’t load before retrying.

### Ask for a review after a page edit

Save the page and check the version number. Open **Checks** and choose
**Review this version**. Studio sends the displayed version to Crew.
For a release brief, read the four roles as different questions.

| Reviewer | What to look for |
|---|---|
| Intent | Does the page answer the question it promised to answer? |
| Copy | Is the wording clear and consistent? Which claims need support? |
| Accessibility | Can readers follow the headings, labels, links and image descriptions? |
| Quality | Does the layout leave text overlapping or sections empty? Are links broken? |

Four roles can share a provider. Check the recorded reviewer and author
before treating the review as independent. A missing attribution leaves
that question open.

A version is reviewed when all four roles have a verdict on it. Read each
one. **Changes asked for** and **Could not run** both need attention.
If a prior review appears, check its version number. After a change,
request a review of the new version. Asking again on a version that
already has four verdicts can show those existing results.

If the panel still has gaps after 15 minutes, choose **Read again** later.
A late result stays with the version it reviewed. If **Checks** is
missing, verify the installed Studio and Crew builds and the selected
document. See [how a version travels through the editor](architecture.md#follow-a-page-edit).

### Talk beside a document or app

In the editor, open chat and read the line under the message box. **Send**
can ask a separate question. To steer the job itself, choose **Message the
job** if the current step offers it. After the job ends, a new question
continues the conversation. In an app, check the contributors shown for
that turn and follow the job link for its record when available.

## Record a demo

Choose **Demo video** in the job form on a service with recording support.
For an existing app, give a local HTTP address the recorder can reach on the
Crew host, such as `http://127.0.0.1:8080/orders`, with no `#` fragment.
The recorder can’t sign in to Crew’s own pages or apps on a service that
requires authentication. Use a separate local example with synthetic data.
Check the recording tools and FFmpeg on the host before starting.

State who the audience is and what they should see. Ask to open the duplicate
orders table and select order 102. Review the plan. Watch the whole take and
use chapter markers to check the table and selected row. At review, choose
**Record it again** to tell the planner which chapter needs work. Approve
the revised plan to record all chapters again.

After the job ends, **Edit the cut** can open a separate editable copy. Trim or
reorder chapters and compare the rendered result with the original take.
Saving script notes adds no audio. The cut renderer produces silent video.
Check that labels and captions are legible without narration.

## Inspect or create a plugin

Open **Behaviors → Plugins**. Choose an editor to see what it opens and what
it may do. A job plugin can add a section to the job view. Check its event
topics and the section it uses. A human operator or admin can manage editors.

- Try an enabled editor’s test page first. A deck editor can open a sample
  deck and a video editor a sample cut. Verify the editor and version before
  giving it real material.
- The editor runs in a frame with scripts enabled. Review its actual grants.
  The built-in Page and Document editors have `network.media` by default for
  images and fonts. An editor from someone else never gets it.
  Consider what those requests disclose to external hosts.
- Choose **Create a plugin** with the desired project in view. Depending on
  Crew, this starts a conversation with the editor workflow selected or opens
  a job form. Describe the kind of document and the smallest useful edit.
  Review the files and permission requests at installation.
- Return to **Plugins** to check the installed version. Grant only what the
  editor needs. For a read-only review, leave document changes off. Verify
  the state after changing a switch or installing an update. You can turn an
  editor off. Installed editors offer **Remove** with confirmation. Built-in
  editors stay installed.

### For plugin authors

Use `/editors/dev` on the Studio service to try an editor. The host negotiates
versions 1, 2 and 3 of the [`wicked.editor` protocol](../src/editors/protocol.ts#L10).
For job events, [declare the editor surfaces](architecture.md#extend-the-editor)
and confirm version 3. Check the topics granted in
`host.hello` and handle `events.batch` messages. Start with the
[host tests](../tests/editorHost.test.ts#L324)
and [event checks](../tests/editorProtocol3.test.ts#L72). The
[browser conformance check](../e2e/editor_conformance_test.py#L104) uses
`/editors/conformance` with a specific bundle and test options.

See [coverage and limits](whats-tested.md) for the remaining live trials.

**Checked on this release** means we ran it on the build you install. **Tested** means automated tests run it. **Not tried yet** means it’s built and we haven’t run it in this setup. **Beta** means it works with known rough edges.
