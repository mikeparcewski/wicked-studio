# Changelog

All notable changes to **wicked-studio** are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
(0.x: minor versions may contain breaking changes).

Backfilled 2026-08-29 from the git history and the npm registry; release dates are the
npm publish dates. Every version listed here exists on
[npm](https://www.npmjs.com/package/wicked-studio?activeTab=versions).

## [Unreleased]

## [0.25.0] — 2026-12-30

### Added

- The chat shows what needs you, in the Desk's order and with the same actions, so you can answer another job without leaving the conversation. The start screen lists up to five items with a link to the rest on the Desk. In a running conversation, one line above the message box shows the count and opens the list without moving the conversation.

- With a crew version that supports it, Studio opens on one chat for questions and jobs; the first time, setup comes first. The chat keeps your past conversations, takes files and proposes jobs you start yourself. A new chat can be opened from any page, in the project you are in, and pages such as Report, Steering and Memory have a chat that is told what the page shows. A plan that waits for you can be edited step by step under the plan, clear of its answer buttons. The sidebar lists conversations and jobs, those of the last seven days to begin with, and has a filter. Studio holds back when it is not sure: a first message still waiting for the chat to load stays in the box if you edit it, change its project or leave, and voice waits until the chat knows which job you mean and says so. An archived job of a chat opens on its own record page. With an older crew, Studio opens on the Desk.

- When you're signed in, Studio says that people with job access can read your request and results before you start work: in the testing panel, on the New job form's review step, on a proposed job, before you create a document or ask for a change to an app, in the Add a repository form and on each repository's page.

- When the connected service ranks what needs you, an ordinary decision can be answered in its own row on the Needs you page and in the chat, with who asks and what they ask for, if studio can confirm it is the same request. In that list, plans, deliveries, escalations and team pauses open on their own page, and the row says why. The row leaves when you answer and comes back, with the words you typed, if you undo or the answer is refused.

- With a Wicked Interactive version that reports it, a PDF made without a document's remote images, fonts or styles now says so, lists what is missing, and offers "Export again with remote content" for the same version.

- Evaluate opens with a summary of the last run: how many bad behaviours were blocked, how many good ones were allowed, and how many of your rules have an effect.

- On the Helpers page, Add a helper adds the same AI tool again under another name, with its own model and effort. You can change the name, model and effort later. These helpers share the tool's sign-in and never count as independent reviewers of each other's work. A helper can't be deleted yet; turn it off for new work instead. Antigravity can't be added a second time yet.

- The General and Advanced settings start with links to each of their sections.

- Insights has a new page, Studio usage. It shows which parts of Studio were shown and which were used. Counting is off until you turn it on there. The page says what is kept, what never is, and where. With accounts on, only people who can make changes on this crew can see the totals or turn counting on.

- The Workflows page lists the tasks you can start in the chat, your saved workflows and every workflow's steps, with a search. Any task opens in the chat as an unsent draft.

- On the Skills page, Add skill takes one SKILL.md: paste its text or choose the file from your computer. The name is read from the file, and a name that doesn't match is shown before you save.

- A job's record now says how it went, in the service's own words: steps that passed on the first try, steps nothing checked, time, tokens, data sources read and approved learnings in the brief. What is not on record is named as not recorded. A job of a campaign says when the rules of its project were not in force. An older service shows neither.

- When only one helper can work on a document from a chat, its card now asks before that helper checks its own work; Crew asks for a different model for the check where it knows one. Your answer counts for this job only. You can sign in a second helper instead. This needs a Crew that asks this question.

### Changed

- In Run insights, the trend charts and the before-and-after figures on recommendations show a wait above zero but under a minute as "<1 min"; sentences written by crew can still say "0 min". A schedule is set with an on/off switch and a row of choices for how often it runs. When crew reports how many cancelled runs recorded a chat answer first, the review header says so; if that review also has no improvements or recommendations, it no longer says "Nothing got better, nothing needs changing". With a crew version that does not report this count, the header is unchanged.

- The new-project window uses Studio’s menu for repository selection. Typing a repository’s name finds it, and the menu opens on the current choice. When the menu has focus, Escape closes it first. It fits a short browser window. (Refs #1666)

- You can expand the recording plan even when there is no presenter script, and it lists attached files and every click. The script editor explains that notes are for the presenter. In the full-screen video editor, the review controls can be behind “Review and retake”.

- When a step goes quiet, its card hides the check-in button if no later step could read the message, as far as Studio can tell. It names the helper that crew last reported working on the step, or else the assigned helper. "Move it to another helper" is now "Restart with" that helper, or "Retry the step" when the engine should choose. The card says that the watchdog may restart a silent step or ask you, depending on your settings. When live updates stop but the service still answers, the connection banner says that live updates are paused; otherwise it shows how to start the service. For a rule with no set effect, the explanation now says that it adds no required steps to the plan, and that review still checks finished work against it.

- Studio shares job list requests and limits how many decisions and questions it loads at once. The Desk and Voice count jobs that are waiting even before their details arrive. If a decision has changed during a disconnect, read it again before answering. The full job list can still be large (crew#2332).

- The Data sources page groups what you connect into tabs: Data & APIs, plus Web and Project management where your crew supports them. Each tab says what helpers can do with it. After you add a data source, its tab opens.

- Closing the page now stops background reads without cancelling a decision that is already being sent; delivery is still not guaranteed, and closing during Undo can still lose the answer.

- The video editor offers the Wicked Labs skin when the connected Interactive version supports it. You can also set subtitles for the title and end cards, longer captions preview as pages, and Studio waits longer for style and chapter changes to render.

- When crew says you may not open a terminal, Open Terminal in the command palette is shown disabled with the reason, instead of opening and then failing. So is Pi's sign-in when it runs on the computer crew runs on, because it opens a program that can run commands. Signing in any other helper works as before.

- Every answer in a chat shows the name of the helper that gave it, and when. The name stays with its answer when you pick another helper, reload, or open a closed or older conversation. Two profiles of one tool are told apart, also when they have the same name.

- The sidebar is in a new order. New starts a chat in the project on screen, and Insights, Projects, Repositories and Apps follow Search. Recents lists the last seven days of chats and jobs, with a filter; its heading opens the Jobs page, where New job now is. Governance and Behaviors open their pages beside the sidebar, and Settings is its own link. The Nerve Center is one line that shows its overview when you point at it or reach it with the keyboard, and a number when something needs a look. Every page keeps its address.

- In the narrow page chat, the "What next?" card is smaller, so more of the answer above it stays in view. All choices stay.

- Where the chat offers a repository's code graph and requirements graph, each now shows its state, its size and a warning when it is old or behind, as Understand does.

- The chat beside a job's full-screen editor now looks and reads like the chat everywhere else: formatted replies, names and times, and it opens at the newest message.

- Helpers says at the top what a helper is and what a connection is. Apart from the helpers, it lists each connection once, with the helpers that share it and its sign-in.

- Insights now reads as a report: what the numbers count, a link to each section, how the jobs ended, and a plain sentence when there is little history.

- What Studio keeps after each job, and after you add a repository, is now set in Learn, on its Capture tab. Settings links there.

- A project opens on its Overview, now the first tab of its page. Work, Jobs, Repositories and the other views are the tabs beside it, so you can move between them without going back.

- Schedules have one place: the Schedules tab in Settings, for reviews of recent work and for evaluations. Search finds it, and Build & settings links to it.

- The Workflows page says what a workflow is and offers creating one in the chat first, then building it by hand.

- Where another agent took part in the checks but its review does not count, the job's page says only that. Before, it began with "Accepted", which could be read as the review's result.

- **A refused start says why, in the launch form.** If no other agent can review the job, the form shows the reason for each agent instead of hiding it under technical details.

- **A result that met your newer change is kept beside it.** The document and the chat say which version it is, what it was made from and what it lacks, and open the version list at it.

- A finished job, decision or document in a chat now shows who reviewed it, and the review level, right under its card, without opening anything. A result another agent accepted looks as before.

- Every page now says who reviewed the work in the service's own words, with a level from 0 to 10, and shows a required review and an extra judge apart. "Review passed", "Independently accepted" and "reviewed and approved it" appear only when the service's record confirms the review; a step's text that starts with "VERDICT: PASS" is quoted as its own report. An older service shows "Review level not available" beside who took part.

### Fixed

- When a job ends without the choice it asked you to make, Studio shows that the decision is still missing. Starting the job does not count as your choice.

- Chat and the job view distinguish an empty answer or an unsaved result from completed work. The status and the job summary agree.

- On a job's page, Checks and evidence says "Not passed" only when something did not pass. Before, it also said so for a running job whose checks were fine but had no QE verdict yet, and for jobs where QE acceptance was off or not needed.

- The sign-in window offers a link only when it is a helper's whole sign-in page. Pi's link is no longer cut, and Pi's changelog is no longer offered as one. For Pi and OpenCode the window now says which entries to choose.

- In a low window or on a phone, Run and Cancel on an app's confirmation card can be reached, and the More panel no longer cuts off the capture form's project picker and Send.

- Learn no longer offers "Hold work to it" on a rule that names no kind of step; it says why and how to require a Test step instead. Before, the switch ended in an error.

- "Add with chat" on the Memory page now asks which project a note is for before it is proposed, and the proposal and its approval say where the note applies. Before, every such note applied to every project.

- Approve all and Reject all now answer ordinary approvals only. A delivery, a plan, a team pause, an escalation or a request studio does not recognize keeps its own row, is not in the button's number and is never sent with the group. If a question in the group is replaced while you look at it, it goes to its own review; once a job's question has been answered, its next ordinary question joins the group again. A reason you wrote for one request is no longer offered for the one that replaces it, and Mark done takes the job off the list at once. (Refs #1662)

- While Studio cannot refresh its job list, a deck's review says it is not known if the rewrite is still running, instead of saying that a helper is working on it. The line shown after you ask for a rewrite now says only that you asked, so it stays true when the rewrite stops. (Refs #1665)

- The Import rules dialog on the Steering page no longer files rules under Architecture without saying so: opened while the page shows every type, it asks you to choose one first. The result names the type used for rules whose file sets none of its own. (Fixes #1570)

- Pressing Try again on a failed or stopped job, or Fix it as a bug on a failed one, now shows a line that says a new job is being prepared and runs only when you press Start. (Refs #1577)

- An app's page shows the buttons for its own waiting decision after a reload, also when more than eight other jobs are waiting. (Refs #1663)

- Chat no longer shows a helper as signed out when Studio's service says it needs no sign-in.

- The deck editor tells Studio when a presentation starts and ends, so Studio can hide its private panels, such as speaker notes, while slides are shown to an audience.

- The sign-in window uses the sign-in details shown for the helper when you open it, even if the list has just refreshed. It shows guidance for the sign-in method the connected service offers. For an Antigravity API key, the instructions tell you to wait for the terminal prompt before you paste.

- When the document engine advertises feedback receipts, Studio uses them to match a page edit to its own saved version before offering Undo. If a receipt does not arrive, Studio looks for the edit in the version list, as it does with older engines. If two people save at the same moment and both receipts are lost, Studio can name the other person's version as yours. If Studio still cannot confirm the save, or the reply to a page or slide edit is lost, it asks you to check the versions.

- When a job finishes, the document card shows “Reading…” while it checks for a saved version and “Waiting for draft…” if the first draft has yet to arrive.

- A document with no version yet now links to the decision its draft is waiting for, and shows a stopped status if a draft started from a chat could not be saved.

- If a plan changes while you are reviewing it, your edits stay tied to the version you were shown, and the team view refreshes from the current decision.

- On the Desk, Review plan opens the job’s decision for inspection. Studio watches for changes while a decision waits and rechecks each group member before sending. Undo cancels the queued answer.

- The code graph uses a grid when it receives no connections. It can display custom symbol types, and the hotspots list labels its count as incoming connections.

- After a reload or a reopen, a held plan looks for the decision it is waiting on now instead of an earlier one. When the job's history does not explain a plan change, the plan card can use the plan the service is holding, as long as that plan matches the open decision. This also covers a job that runs without the team bus. You can then edit or approve it as usual. (Refs #1653)

- A Made link that names an older version now opens that version read-only, and keeps it when you choose between projects with a file of the same name. Custom editors can open by document kind when the connected services support it; without an installed editor for that kind, the document opens in the editor for its style.

- When Studio reads HTML speaker notes, adjacent paragraphs and internal `<br>` breaks now start new lines.

- While a deck proposal is waiting, the deck review looks up its job in the list that is already loaded on the page, when there is one, instead of reading the whole list each time.

- Studio keeps required steps in more plan edits. If a plan cannot be confirmed as the one the service is holding, the plan card blocks editing and approval. (Refs #1653)

- Creating an editor plugin from Plugins or the MCP inspector now starts the job in the project whose page you came from, when you get there through Build & settings, the command palette, or the links between those pages. From a chat or job page the project is not carried, even when the chat or job is in one. With an older crew, if the project list cannot be read or does not have the project, the separate New job form no longer says "Not in a project" for a job that goes into one: it shows "This project (name unknown)", and the review names it too. You can still choose no project.

- The phase report names its tile "Repository checks" and no longer says no checks have run when only the repository results are missing. The page and document editors hide the "Click an element" hint when the editor itself is narrower than 480px.

- If you leave a repository’s page while onboarding or Capture learnings is starting, Studio no longer pulls you to the job once it has started. The job keeps running.

- When crew leaves a helper out of a job because it uses the same AI tool as another helper, Studio shows which one and why, on the stand-in question, on the card of a job started in the chat and on the job's page, and no longer suggests picking the helper that was just left out.

- The Checks section of an open job panel now updates as the job reports progress.

- With a compatible crew, lists the team shares update on a page that is already open: approved and rejected gate answers, documents, rules, memories, proposals, schedules, apps, projects and campaigns. A teammate's new or changed document appears in the list and opens from there without a reload. While the pointer or the typing is in a list of gate answers, documents, rules, memories, proposals, schedules or apps, its new rows wait behind a “Show new changes” button. After a lost connection returns, these lists are read again.

- With several helpers signed in, a new chat adds only the helpers you picked for new work, as jobs do, and changing one pick no longer saves a named profile you never chose. The one you choose to answer always takes part, a named profile stands beside the helper it is based on, and Studio says so when it cannot read your choice.

- When you edit a plan with repeated steps, Studio keeps their original identities. For example, adding Review to a plan with two Research steps keeps both without adding a third.

- Words you typed into a memory proposal stay on the page to copy when someone else decides that proposal first.

- After a lost connection returns, a job's log and team view are read again. They no longer take the answer to a request made before the connection dropped. (Refs #1664)

- With an older crew that still shows the separate job form, opening Create editor plugin again from the same project page keeps your text and the project you chose in it. (Refs #1667)

- When you first choose the requirements for a Map requirements job in a chat, Studio shows why those from another repository cannot be selected. (Refs wicked-crew#2371)

- Opening a cell in the Rules table and leaving it unchanged saves nothing, even when someone else changed that rule meanwhile. When two people change the same field of a rule, Studio shows both values and saves nothing until you choose; if a value changes again before you choose, it shows the new one first. A new rule is not saved over one a teammate just made with the same id: your words stay so you can pick another id.

- On Helpers, the New project dialog opened from the setup steps stays open, with the name typed so far, when the page refreshes itself every 30 seconds. A git name or email typed into the steps is kept as well.

- Studio now shows all speaker notes sections for a slide. On older document engines, notes with several sections or a missing `notes` class stay read-only until you update Wicked Interactive.

- Voice checks for changes to a pending decision before it offers or sends an answer. If it detects a change, it leaves the answer unsent.

- Voice now deals with one job at a time. While a question about one job is open, or a job is pinned, a decision on another job is not read out, so "confirm" cannot go to a different job than the one you heard. You are told about the other job once the first is settled, including its time to undo, or when you unpin it. Going to another job closes an open question. "Confirm" with no question open sends nothing and asks which job you mean.

- With Streaming, a pause of less than 2 seconds after "yes" no longer confirms before you finish the sentence. If you approve, reject or send back when no decision is waiting any more, voice says that nothing was sent; your words and your note no longer go to the system chat.

- When a job cannot be archived or brought back on See everything, its row now says why: your account is not allowed to, or Studio could not confirm the change. Before, nothing was shown.

- A question asked on an archived job's page now goes to the chat the job came from. If it came from no chat, the new chat keeps the job's project. If Studio cannot read the job, it says so and keeps your question in the box until you name a project. You can still start other work there.

- When Studio's service cannot use the document service, opening a document now shows the reason and what to do. Before, it said that the page has no version yet. "Reload it" works once the service is back.

- In the code graph, the impact of one symbol no longer stands under the next one you choose, neither after a choice in Hotspots nor when a slow answer arrives late.

- In New job, when Studio could not read which helpers you picked for new work, switching off the first helper no longer switches on another one, and naming another lead no longer switches one off.

- The Approved and Rejected lists name a step by its own number again. They said one too many: a decision at step 2 read "Step 3". The same is corrected for unnamed steps in a rule's history, in the search window and in the step panel.

- Where a repository has no checks to run, Studio says "No repository checks ran" instead of a pass, at a gate, on a delivery and in a voice job summary. A receipt says "Checked by a stand-in" when a stand-in did the check.

- Adding a skill suggests a name the service accepts, and Studio tells you before sending if a name would be refused.

- Workflows shows the saved steps a project will use. Editing or copying a project workflow keeps it in that project.

- Opened from a project, the Workflows page keeps that project, so a workflow or task started there opens the chat in it.

- When Crew refuses to add a repository, Studio now names the reason in plain words: skills that aren't ready (uv missing, a failed download, a failed publish, or wicked-garden missing or too old), git that can't run for a clone, a folder that isn't a repository, a repository without a commit, or something unknown in Crew's data folder. A link opens the page that helps in a new tab, so what you typed stays. If Studio doesn't know the reason, it says so and shows Crew's answer under Technical details. The Skills page now words these causes the same way, and names what a publish or a change did.

- When another agent did a step and the lead accepted it, the job's page shows its review and review level again. If the work changed after its review, the delivery and Voice now say so for these jobs too. Before, Studio took the lead's check for new work and said nothing about the review.

- After you choose Streaming or Space bar, Escape closes full-screen Voice and releases the microphone even if no control has focus. If you switch away from the window while holding Space, Voice discards that unfinished recording.

- In Streaming mode, Voice keeps the audio it uses to detect the start of speech. This helps prevent the first word from being cut off.

### Known limits

- With accounts on, a job that was not started from a chat labels its request "You" for everyone who opens it, also when someone else started it. Crew's own record names the right person.

- A person with read-only access still sees buttons such as "Stop run". Crew refuses the action when they are used.

- The detail view of a review can still say "Checks passed" when no repository check ran. The decision, the delivery and the job summary say it correctly.

- Voice is in beta. Studio now says so on the microphone button, in the voice window, in the full-screen view and during first-use setup. Known problem: with Streaming, 2 seconds of silence end your turn while a confirmation is open (0.9 seconds otherwise). If you say "yes", pause for 2 seconds or longer, then "but not yet", the "yes" is confirmed before you finish speaking. For an approval or a stop, Studio waits 10 seconds before it acts, and saying more does not hold it back: press Undo within the ten seconds. A message to a job has no Undo: it is sent as soon as you confirm it. Check the job and the decision on the screen, and use the on-screen buttons for decisions. If you do answer by voice and need to pause, choose Space bar when voice asks how to listen: the recording stays open while you hold Space. Holding Space does nothing in Streaming.

## [0.24.4] — 2026-12-25

### Fixed

- Voice now requires a complete confirmation before sending a pending action. “Send it back” and “yes, but not yet” no longer confirm an approval, a stop or an instruction to a job.

### Known issues

**Use the on-screen buttons in the intended job to answer decisions, give instructions or stop work.**

- After a reconnect, Voice can apply an answer to a different decision on the same job. Reopen the job and read the current decision before answering. [#1647](https://github.com/mikeparcewski/wicked-studio/issues/1647)
- If Voice announces a second job while the first job’s confirmation is open, saying “confirm” still answers the first job. Close Voice and check the job name before you act.
- In continuous listening mode, a pause of 900 milliseconds or more after “yes” can confirm the action before Voice hears the rest of your sentence. Hold Space for the whole sentence or use the on-screen buttons.

## [0.24.3] — 2026-12-19

### Changed

- The desk journeys CI legs now have a 40 minute cap instead of 30: a healthy leg takes about 27 minutes, and a slow runner pushed it past 30 and cancelled the job (no test failed). No product behavior changes.

### Fixed

- A job whose helper is mid-step when the model gateway goes down now reads "Stalled · model gateway down" on the job page, Home and the Jobs list at once, with a plain card that says why, instead of "Working" until the job fails. Needs wicked-crew with `blockedBy` on `/system` runs; older crews read as before. (Refs wicked-crew#2293)

## [0.24.2] — 2026-12-18

### Added

- A recording's throwaway copy of Studio no longer disables the Apps composer, Publish and Report switches because the recorder frames it: Studio asks its own daemon once whether it is a scratch copy, and only that answer lifts the framed refusal. A normal daemon answers 404 and Studio stays as it was. (Refs #1595)

## [0.24.1] — 2026-12-18

### Added

- The Demo video form has a "Record in a throwaway copy of Studio" box: the video can then click and type through the real flow (add a repository, ask in chat) in a second, empty Studio started for it, with your consent shown on the review and the repositories it may add named. Needs wicked-crew with the scratch launch. (Refs mikeparcewski/wicked-crew#2243)

## [0.24.0] — 2026-12-15

Studio for wicked-crew 0.28.0 (which bundles it exactly). Team-mode sign-in with a bearer token, the Local models tab, the host sign-in paste box, editors and downloads that work on a daemon that requires sign-in. First published as release candidates 0.24.0-rc.1 to rc.3 (npm `next`).

**Known limits and certification status.** This release is **not certified as unattended**. The one gate run that ran unattended (0 human answers) was the E6 change run; its independent reviewer was a local pi model on one run. The J6 (editor and MCP build) journeys are PARTIAL: the builds still need the stand-in judge choice, a workflow gate approval and the install consent, and the MCP run needed several labelled test-human answers. Judge seats were limited during the final round (Copilot quota exhausted and benched, agy and pi signed out), so the judge and the reviewer were often the same model family (a stand-in codex). Both Copilot creator results are preserved: the RC.2 run on 12-12 rejected the Copilot creator unit (edits denied), which was the defect fixed by core#2216; the published RC.2 re-run on 12-13 had the Copilot creator edit and commit. Exact-candidate Copilot retests on RC.4 and RC.5 could not run (quota exhausted); that is an evidence-strength limit, not a release gate.
The named known limits are listed in the wicked-crew 0.28.0 release notes.

- Team mode: when the daemon asks for a bearer token (auth=required), Studio shows a "Sign in to this daemon" screen with a password field instead of failing every call. The token is held in this tab's memory only (no storage, cookie, URL or log), sent as an `Authorization` header to the daemon's `/api/v1`, and offered to WebSocket upgrades as a subprotocol so no URL carries it. A refused token signs the person out again; the lost-connection banner stays quiet while the screen is up. Settings has "Sign out of this daemon" while a token is held. The check is bounded, a late 401 from before a sign-in cannot reopen it, and stores that cached a pre-sign-in 401 read again after it. Not yet covered: pictures, videos, editor frames and downloads that the browser loads by address, which carry no header. Signing out, or a token refused while the app is running, reloads the page and empties this tab's session storage (the Ask box's saved thread), so the earlier person's loaded data and saved thread do not carry to the next one. Browser-level caches (HTTP cache, back-forward cache) and local storage are not cleared. Live events and terminals need a wicked-crew with the WebSocket subprotocol (REST and the sign-in work with any crew), and a split-host Studio needs one that exposes `WWW-Authenticate` to cross-origin pages (crew#2157); with Studio served by crew itself, the default, neither matters. Needs wicked-crew with the WebSocket subprotocol (REST works with any crew). Refs the RC1 known-limits list, item 6.
- The chat box under "Ask about …" sends on Enter (Shift+Enter is a new line; Cmd/Ctrl+Enter still sends; never mid-composition) (Refs #1568). A repository added without a git remote on a team daemon now says why it cannot be mapped and what to do (add an origin remote, remove it here, add it again) instead of the indexer's usage text (Refs #1569).

- A host sign-in's window (codex, pi, opencode) has a field under its terminal: "Browser page didn't load? Paste its address here" (Refs wicked-core#2202). When studio runs on another computer than the daemon, the browser's `localhost` page after the sign-in fails to load; pasting its address sends it to the sign-in on the daemon host (crew's `POST /seats/:cli/login-callback`). The field clears as soon as the address is sent, because it holds a one-time code. A login container's window (claude, copilot, agy) has no such field. An older crew without the route gets a line saying to update it.

### Changed

- Changelog entries are now one file per PR in `changelog.d/` instead of edits to `CHANGELOG.md`, so pull requests no longer conflict on the changelog. A `changelog fragment` CI job checks it; `npm run changelog:assemble -- <version>` folds the fragments into the release section.

### Fixed

- On a team daemon that requires sign-in, the document, page and deck editors open again: the studio asks the daemon for a one-minute link for that editor and loads the editor from it. (Refs wicked-crew#2213)

- On a team daemon that requires sign-in, the editor's Export Download link (PDF, Web page, PowerPoint, recording files), the run's "Download code (.zip)", the demo and walkthrough video, posters, contact sheets and evidence files, and the document version frames now work: the studio fetches each with your sign-in and saves or shows the result, or (for the frame) loads it from a one-minute link for that one version. Nothing changes on a local daemon with no sign-in: the links stay plain and add no requests. (Refs wicked-crew#2216)

## [0.23.0] — 2026-12-06

Carries #1547, #1551, #1553, #1554 and #1550 since 0.22.2. Updates `wicked-crew-api-types` from 0.239.0 to exact **0.240.0** (#1547). GitLab connections, repository access checks, and Jira browser sign-in need wicked-crew 0.26.0 or later; the GitLab token-prefix option needs a crew release carrying wicked-crew#2088.

### Added

- **Jira sign-in**: the source sheet defaults to **Sign in with Atlassian**, with **Use an API token instead** available as an alternative. It explains the requested access, lets you stop waiting or reopen the sign-in page, and offers **Sign in again** and **Sign out** for a source saved with browser sign-in. Sources refreshes when Sign in again, Sign out, or Save finishes, including after you leave the page and return (part of wicked-crew#2081; studio#1553).
- **GitLab connections and repository access**: add GitLab through glab's browser sign-in, with a host-specific command and no token field. Repository settings offers **Connect and check access** for GitLab and GitHub: see the signed-in account and separate results for reading issues, reading the repository, pushing a branch, and opening a merge or pull request. **Not checked** stays distinct from **OK** or **No** (part of wicked-crew#2011; studio#1547).
- **Self-managed GitLab**: an optional **Token prefix on this instance** field lets you name a custom prefix supplied by your administrator. The sheet validates the prefix before testing the connection and shows it on saved sources. This lets crew refuse and mask most matching personal, project, and group access tokens (part of wicked-crew#2083; studio#1550).

### Fixed

- **Finding the publish approval**: publish write rows and grant prompts point to the finished Compose job's **Publish the plan** block. Other write rows name the deliver gate, which handles comments and moves; GitHub's tool that serves both publishing and moving names both places. A saved source with its publish write granted lists plans ready to publish and links to the matching target, opens the job panel on narrow screens, and focuses the Publish block. **Helpers: reading only** makes clear that helper switches grant no write permission (part of studio#1552; studio#1554).

### Maintenance

- **Release checks**: use the repaired S04 mixed-roster selftest harness (studio PR #1551; wicked-ci PR #101).

### Known limits

- **Repository access checks** (wicked-crew#2011; studio#1547):
  - Azure DevOps shows credential state only.
  - Checks read the forge when requested; they do not attempt a push or open a request.
  - Credentials supplied by the daemon environment are identified. The card does not offer a browser sign-in that would leave those credentials unchanged.
- **Jira sign-in** (wicked-crew#2081; studio#1553):
  - A Jira source saved with an API token has no **Sign in with Atlassian instead** button. To switch, use **Add Jira** again under the same source name. This turns helper reads off until you switch them back on.
- **Publish links and write descriptions** (studio#1552; studio#1554):
  - The ready-plan list checks only the eight newest finished Compose runs and says when there are more.
  - An archived Compose run launched from chat opens its chat page without the job panel.
  - The publish-tool names are matched in Studio; a crew profile that changes those names needs a corresponding Studio update.
  - Every non-publish write row points to the deliver gate, including Jira tools such as `editJiraIssue` that crew never requests there. Crew's Jira flow requests only comments and moves at that gate, so the unused-tool description is misleading.
- **Custom GitLab prefixes** (wicked-crew#2083; studio#1550):
  - Ask your administrator for the prefix. The field accepts 2–20 letters, digits, underscores, dots, or hyphens, starting with a letter or digit; some prefixes GitLab allows cannot be entered.
  - Crew can still miss a token whose random part has no capital letter, or a token immediately after a dot or hyphen.
  - A saved prefix is changed by adding the source again.

## [0.22.2] — 2026-12-05

Release on main 7c429355, carrying 2 PRs since 0.22.1: #1545 and #1546. Patch: words and one button on an existing call; no API or contract pin change (`wicked-crew-api-types` stays 0.239.0). The entries below were written from the PR descriptions. Pairs with wicked-crew 0.25.0 or later: #1545 reads crew's GitLab deliver cards (crew#2011) and #1546 uses crew's existing `PATCH /mcp/tools/:subject` and its `write_grant_human_only` rule.

### Fixed

- **Desk**: a deliver gate on a GitLab origin reads as a merge request, and the fallback names no hosts (part of #1543). `plainDeliverSentence` had no GitLab case, so crew's GitLab card fell to the last line, which named only GitHub and Azure DevOps and said no pull request would open, while crew opens a merge request through glab's sign-in. Now crew's host-named forge cards (gitlab.com, a declared self-managed GitLab host, or a declared GitHub host) read "Pushes your changes as a new branch to `<path>` on `<host>` and opens a `<pull|merge>` request there. Merging stays yours." (gitlab.com reads as "GitLab"); a GitLab revision card reads "Adds your changes to merge request !N."; a card where the deliver phase refuses before staging anything says nothing would be delivered. Every match starts at crew's own lead, and the Azure DevOps, GitHub and forge-host cards are matched through crew's whole fixed sentence, so a git author name or a project name inside a card is not read as its target. The no-card fallback and the approve preview with no card now say "Whether a pull or merge request opens depends on where that origin is hosted." Limits: the launch composer's notice for an origin the daemon cannot read is unchanged; an Azure DevOps name holding a sentence end falls to the neutral fallback (#1545).
- **Sources**: a saved project-management source can grant or revoke a write tool on its own sheet (part of #1544). A saved sheet said "Not granted: save the source again to grant it." and offered only Done, so crew's publish refused with `write_tool_off` and nothing on the sheet could change that: the grant was only on the MCP tools page (the tool's "Tool enabled" switch), and saving again meant removing and re-adding the source, which drops its tracker links and stored credential. Now each saved write row (Jira's `createJiraIssue` first) says whether it is granted and has a **Grant** / **Revoke** button, using the tool's existing switch `PATCH /mcp/tools/:subject` (the MCP tools page's "Tool enabled" call). Grant is pinned to the saved schema and offered only while crew still has the write as saved; Revoke is always offered. Refusals keep the row as it was and are said in plain words (`write_grant_human_only`: "Only a person signed in to studio can grant <tool>. Nothing changed."; `schema_changed`: the tool changed on the server). A lost answer shows "Not known" until a list read started after it lands. Azure DevOps rows are unchanged. Limit: a PATCH that settles after the person leaves and reopens the Sources page shows on the next list read, not on the reopened sheet (#1546).

## [0.22.1] — 2026-12-01

Release on the train-24 cut 205d9f6c, carrying 1 PR since 0.22.0: #1539. Patch: it adds words for three refusals and changes no API or contract pin (`wicked-crew-api-types` stays 0.239.0). The entry below was written from the PR's description. Pairs with wicked-crew 0.25.0 or later (the refusals it reads are crew 0.25.0's); crew 0.25.1 bundles this release.

### Fixed

- **Trackers**: an action card that crew refuses before sending anything now says nothing was sent (part of #1538). `trackerActionRefusal` had no words for three refusals crew 0.25.0 names on `POST/GET /runs/:id/tracker-actions`, so each read "crew's answer didn't say whether that was done. Look at the issue before trying again." Now: `pm_writes_unavailable` (409, the AB# card on an Azure DevOps work item, whose MCP server names no signed-in account) reads "crew can't comment on or move issues in this tracker yet: its tool doesn't name a signed-in account, so no card could say who would post. Nothing was sent."; `registry_unavailable` (503) reads "This crew has no tracker registry, so it offers no tracker actions. Nothing was sent."; `bad_request` (400) reads "crew couldn't read what studio asked for" plus crew's sentence, then "Nothing was sent." `pm_writes_unavailable` uses studio's own words because crew's sentence is longer than the 120-character label cap. Limit: the `pm_writes_unavailable` words name one cause (no account tool), the only one crew 0.25.0 can reach; if crew adds a second cause, studio adds its words then (W2) (#1539).

## [0.22.0] — 2026-11-30

Release on the train-23 cut 5c83e62d, carrying 3 PRs since 0.21.0: #1529, #1527, #1533. The #1533 entry was on main already; the #1529 and #1527 entries were written from their PR descriptions. All three move the `wicked-crew-api-types` devDependency pin from 0.216.0 to 0.239.0 (crew 0.24.0's contract). Pairs with wicked-crew 0.24.0 or later: #1533 needs crew#2063 (crew 0.24.0); #1529 reads crew#2054's `gapped` and #1527 needs crew#2049's `site` (both in crew 0.23.0 and later). crew 0.25.0 bundles this release.

### Added

- **Data sources**: an **Azure DevOps** project-management source (part of wicked-crew#2011, A2). Add Azure DevOps (on the kinds rail and in Project management) asks for the organization (its name, or its https://dev.azure.com/ address) and a personal access token. crew starts Microsoft's own MCP server for that organization (`npx -y @azure-devops/mcp@2.11.1 <organization> -a pat -d core work-items search`, the PAT sent with `auth.encode: 'basic-user'`), and the sheet keeps the token in the keychain, as the Jira and GitHub sheets do. The token advice names the read scopes it needs (Work Items: Read, Project and Team: Read). The tool review lists the two bound reads, then the server's writes by name only: crew offers no comment or move on Azure DevOps yet, so none is offered a grant. Test connection on a saved source says how many projects the token reaches in the organization. Needs a crew release that carries wicked-crew#2063 (crew 0.24.0 does). Limit: a saved source started as `node @azure-devops/mcp@<v> <org>` pre-fills Organization, where crew reads no organization from that launcher (W4) (#1533)

### Changed

- **Contract pin**: `wicked-crew-api-types` 0.216.0 -> 0.239.0, crew 0.24.0's contract (#1529, #1533, #1527). The Azure DevOps source body is now checked against `McpServerConfigBody` with no cast; test fixtures carry `readAccepted` as crew sends it.

### Fixed

- **System**: a partial 7-day seat week says so on every `/system` surface (part of #1528). Crew's 7-day seat stats can be partial: `gapped` counts the read jobs whose event log marks lost records (wicked-crew#2054), and `truncated` means the run cap cut the read. Studio's parser dropped both, so the numbers read as the whole week. Now one parsed field, `SystemCli.statsPartial`, carries the words for why the week is partial (the gap first, then the cap), or null when the week is whole, when there are no stats, and, for the gap only, when an older crew sends no `gapped`. It shows on the Nerve Center helper cards ("Part of the week: … Counts may miss steps; pass and median may be off."), on the helper tiles ("· part of the week") and in the note under the report's "By helper" table. No number is blanked, matching crew (#1529).
- **Publish**: every Jira issue page in a product-publish answer is tied to the site crew names (part of wicked-crew#1999; the crew half is wicked-crew#2049, in crew 0.23.0). A Jira target must carry crew's `site` (a host, or the target's own cloud id); a Jira publication that names a `site` links only pages on that site, and a well-formed page anywhere else (or any page when the site is the cloud id) shows as its key with no link. A publication crew names no site for (its tracker was unlinked) is read as before. A publication beside a card links only pages on the card's site. This replaces the old "one host per publication" rule, under which a page on an unrelated host was shown as a link. GitHub answers are unchanged (#1527).

## [0.21.0] — 2026-11-30

Release on the train-22 cut c14defb6, carrying 3 PRs since 0.20.0: #1531, #1534, #1535. The #1534 entry was on main already, but under [0.20.0], which did not ship it; it moves here. The #1531 entry was written from its PR description; #1535 changes only the site and the README. Pairs with wicked-crew 0.24.0: crew#2059 fixes crew's own stall verdict on the reconnect line whose page half is #1534; this studio works with any crew.

### Added

- **Delivery**: a GitLab merge request crew delivered (wicked-crew#2042) is a PR on every delivery surface: the Delivery card and its badge, the run tab, the report, the narrator and the campaign views say "PR open" and link it, and the Delivery card offers Revise this PR. Only the one form crew records is a link (`https://<host>/<group>[/<subgroup>…]/<project>/-/merge_requests/<iid>`, no userinfo, port, query or fragment). A missing glab sign-in reads "GitLab credentials not configured", and an unknown provider reads "Delivery" instead of an empty word. Limits: it is labelled "Pull request #3", not "Merge request !3" (W2), and crew can't show a GitLab PR's state, as for Azure DevOps (wicked-crew#2011 C2, #1531).

### Fixed

- **live output**: a seat's live output shows each line once, at once, and the raw copy of a reconnect line no longer moves the page's live clock (wicked-crew#2057). Core sends each chunk twice, raw as `cliOutputDelta` and throttled as `unitOutputDelta`, and crew relays both: the page appended both to the live narration, so every line showed twice, and the copy of a seat's "Reconnecting..." line counted as new output, so the page read Working over crew's quiet or stalled verdict. Now one rule per concern. What the page shows comes from the raw copy, so a burst's last line shows while the seat pauses (core's throttle holds it until the next chunk or the fold) and a cancelled run shows its final text; a `unitOutputDelta` adds only text the page has not shown (a chunk held before the page joined, or a run whose raw copy does not reach the page). A release core shortened (one flush past 16 KiB keeps only its head and tail) adds nothing, because the raw copy already shows the whole text. The page's live clock and reconnect reading come only from `unitOutputDelta`. This works with any crew; crew's own verdict on such a seat is fixed in crew#2059. Limits: held text that core drains for a superseded attempt after its step was handed out again shows a second time, and a release whose end matches the start of the pending raw text by chance shows up to one 2 KiB piece twice (both W2); a cancel drops core's held text from the run's log (wicked-core#2061, W9) (#1534)

## [0.20.0] — 2026-11-29

Release on the train-21 cut 30fed3ed, carrying 3 PRs since 0.19.0: #1523, #1521, #1526. The entries were written from each PR's description. Pairs with wicked-crew 0.23.0: crew 0.23.0 stamps each live frame with `relayAt` (wicked-crew#2031), which this release reads, so the two ship together. Against an older crew (no `relayAt`) the page never lets a live frame override crew's quiet or stalled word, so it reads silent at most one poll late.

### Added

- **MCP tools**: Add existing has a **Send as user:token** switch for an stdio or http server (wicked-crew#2011). On, crew injects base64 of `crew:<the secret>` (`auth.encode: 'basic-user'`, wicked-crew#2025), which is what the Azure DevOps MCP server's `-a pat` reads, so you paste the token itself. The line under the fields shows the injected shape. A REST API doesn't offer it (#1521).
- **MCP tools**: a saved stdio, http or REST server (a REST one only when its OpenAPI document came from a URL) has **Replace secret…** in its **More actions** menu when its secret is in its own keychain entry, or **Add a secret…** when it has no secret. A secret crew reads from its environment or from the GitHub CLI is not offered: it is changed where it lives. Replace asks only for the new value; Add also asks where it goes (the env var, or the header and, for http and REST, its scheme). Every other setting is the saved server's. Preview probes the server with the value and writes nothing, Save writes it, and the server keeps its id and its tools' settings while their schemas are unchanged. Save re-reads the server first and refuses, saying why, if it changed since the form opened (#1525, #1526).

### Fixed

- A silent run no longer reads **Working** because a late live delta reached the page after crew's last evidence. The live override now compares crew's own relay time (`relayAt`, wicked-crew#2031) with `/system`'s `lastEventAt`, server time against server time, instead of two browser arrival times. A live copy and its recorded copy of one emission now match with `ts`, `seq`, `daemon` and `relayAt` set aside, so a reload does not keep a stale `resumed`, a lagging plan gate, a doubled plugin frame or a doubled Desk line (studio#1522, #1523). This closes the 0.19.0 Known limit.
- The MCP secret field (Add existing, and the new Replace secret) no longer copies the typed value into the input's `value` attribute: the field is uncontrolled and is read once when a preview stages it (#1526).

## [0.19.0] — 2026-11-29

Release on the train-20 cut a0440d22, carrying 6 PRs since 0.18.0: #1514, #1513, #1517, #1518, #1519, #1520. The entries were written from each PR's description. Pairs with wicked-crew 0.22.0: crew 0.22.0 lists Jira publish targets (wicked-crew#1997), which studio 0.18.0 reads as unreadable, so the two ship together.

### Added

- Product: publish a compose's plan to a Jira project linked to the job's project, beside GitHub (wicked-crew#1901, #1514). A target crew names `system: 'jira'` (`KEY@cloudId`) reads as Jira; with no `system` the answer is GitHub, read exactly as before.
- Repository settings: a Seat image card shows the repository's own seat base image (or "This daemon's default") and the toolchain layers its seats get, with the reason a layer is not added. Save sets it through crew's `PUT /repos/:id/seat-base`; "Use the default" clears it. The card shows what crew holds after each save, never the save's own answer (wicked-crew#1984, #1513).
- Settings: an Advanced tab (`/system?tab=advanced`) with Helper isolation, Stalled helpers, Time limits, Resources and cleanup, Network, Delivery, Learning and Councils. Each row has its default and "Use default"; a key the host environment sets is shown pinned and is never sent (wicked-crew#2013, #1519).

### Fixed

- A job's file opens in an installed custom-kind editor: Details → Changes and delivery → Files referenced → the file → "Open in <editor>" (#1516, #1517).
- MCP → Discovered tools lists only the servers in helper settings, not the daemon user's own CLI servers, which helpers never load (wicked-crew#2009, #1518).
- The run page no longer counts a seat's reconnect line as output, so a seat waiting on a down gateway does not read Working on its reconnect lines (wicked-crew#2007, #1520). Known limit: the page still weighs two browser arrival times, so a silent run can read Working after a late delta (studio#1522, W8, fixed on a later train).

## [0.18.0] — 2026-11-28

Release on the train-19 cut a44462fb, carrying 12 PRs since 0.17.2: #1498, #1496, #1495, #1490, #1502, #1503, #1504, #1506, #1510, #1508, #1509, #1511. The entries were written from each PR's changelog entry (from the PR description where it had none).

### Changed

- Launch: a job that takes stand-ins never offers reduced assurance. On a short roster crew asks the stand-in question instead, and a held run's creator-seat relaunch reads "Start it again with a stand-in…". A review, the evals and a demo keep the reduced-assurance tick on one helper (wicked-core#1843 P3, #1508).

### Fixed

- Gates: an answer to a gate names which opening of it you saw. If the gate closed and opened again at the same step while your view was behind, crew refuses the answer and the card shows the gate as it is now (studio#1493, #1495).
- Job card: a plan sent back at a mid-run plan gate reads "re-planning" from the team record, as at the first plan gate (#1492, #1498).
- Job card: a run past its plan gate no longer says "planning the real steps" when the team record holds no plan decision (#1485, #1490); a late live copy of a plan gate no longer flips an approved job back to "planning" (#1494, #1503).
- Run page: a failed step being tried again says so in the header and Now ("Trying again · attempt 2") (#1489, #1496); while a gate is open, the pill and header say "Waiting on you" or "Waiting", never "Trying again" or "Working" (#1497, #1500, #1502).
- Run page: a scripted (Tool) step reads "<Step> is working · N min" instead of "No output", offers no "Ask" or "Move it to another helper", and is not listed in Needs you as wedged (#1499, #1507, #1506).
- Desk inbox: when a snoozed row leaves, its focus goes to the All tab whatever the render timing (#1501, #1504).
- Needs you: a snooze on the ranked page also holds the gate out of the project's inbox, its count and the peek; Snooze on a gate crew lists uses crew's own key, and a hold hides nothing unless studio's last crew read was good (#1475, #1430, #1509).
- Learn: kept rules name the gate their drafts were read at, so a draft from an earlier opening is not kept at a re-opened gate (crew#1982, #1510).
- Nerve Center: when a read only ran out of studio's time while crew answered, it says crew is slow to answer, not "Can't reach crew" (crew#1950, #1511).

## [0.17.2] — 2026-11-27

Release on the train-18 cut d502b528, carrying 5 PRs since 0.17.1: #1480, #1482, #1486, #1488, #1487. The entries were written from each PR's changelog entry.

### Fixed

- Launch: Draft epics shows the stand-in choice when crew answers `409 stand_in_choice` (this job, every job, sign in another helper, or cancel), instead of showing that answer as an error (studio#1468, #1482).
- Gates: when every judge seat fails (out of quota, signed out), the gate names the cause and each seat's reason, says which answers help, and says that Retry meets the same judges, instead of "The step was escalated" (crew#1974, #1486).
- Run: run surfaces no longer name a stand-in reservation that was let go before it ran as a stand-in on the run (studio#1484, #1488).
- Chat helpers: the helper chips under a chat's job card now change that job's helpers. Each press draws the card again without (or with) the helper, and Start runs the helpers the card names (studio#1483, #1487).

### CI

- The selftest pins wicked-ci main aea26cb9, so U04/U06 answer the stand-in choice (wicked-ci#97, #1480).

## [0.17.1] — 2026-11-27

Release on the train-17 cut 1762d174, carrying 7 PRs since 0.17.0: #1466, #1450, #1476, #1467, #1477, #1478, #1479. The entries were written from each PR's changelog entry (the PR title where it had none).

### Fixed

- Launch and gates: the 390 launch composer, the install consent card's choices, Details' PR while a gate waits, and the stand-in audit rows (studio#1461, #1454, #1447; #1466).
- Voice: a voice question carries what voice mode shows around it (studio#1438, #1450).
- Requirements: **Generate it** asks what the model should cover before anything starts. The job waits in a new chat until you say it, and your words become its scope (studio#1472, #1476).
- Needs you: when you snooze a job on the ranked Needs-you page, your project's home and the Nerve Center say how many are snoozed, with the way back to them. On a phone, every inbox row you can snooze has its own Snooze (studio#1430, #1467).
- Nerve Center: when the system and your jobs both need a look, the chip gives the total, then the split: "3 need a look (machine busy, 2 jobs)" (studio#1429, #1467).
- Jobs: a Start that crew refuses after accepting it leaves the card ready to start again, under crew's reason. For example: "press Start with Review plan on". Before, the card was stuck on "The job's run couldn't be read" (studio#1474, #1477).
- Nerve Center: while live updates are paused, the chip says so beside crew's count instead of counting it, and the badge leaves it out. With one waiting job it reads "1 needs you · live updates paused" (studio#1469, #1478).
- Domain map: when the scope can't be read because wicked-garden is too old, the card now says so in words ("upgrade it") instead of printing garden's raw output and host path. Other scope failures are read down to garden's reason, with absolute paths shortened. A chat domain job's Start waits until a scope is read (studio#1473, #1479).

## [0.17.0] — 2026-11-26

Release on the train-16 cut a61c7864, carrying 10 PRs since 0.16.19: #1453, #1455, #1456, #1457, #1460, #1459, #1462, #1434, #1464, #1463. The entries were written from each PR's changelog entry (the PR title or body where it had none).

### Removed

- Settings no longer has "Requirements graph minimum coverage": a domain model has no share to reach (J6 S5). The requirements meter, its words and the graph-behind note say a minimum only while an engine from before J6 v3 sends one. A domain model launch no longer lists the helpers picked for other jobs ("Helpers: claude, agy, pi") beside the writer and checker it really uses: its options step says it uses its own two, and its review has no Helpers row (studio#1431, J6 W8) (#1434)

### Fixed

- A job's page keeps showing the job when a question is asked on it (studio#1442, train-14 proof). The question starts an ask turn in the job's chat, and the page then showed the ask instead: the header read "<the question> · Answered" and Details read "Step 1 of 1" while the job still ran its review rounds. A session that holds a job is now about its jobs (`headlinePool`): the header title, its state badge and Details follow the job, and the ask is answered beside it in the thread. While a job is live, the note under the box says Send asks a separate question (in a live chat too) and, when the job has a working step, carries "Message the job", which opens that step to message it. An ask at a real gate (not an answered turn) still makes the header say Waiting (#1456)
- A question typed on a job's own page can read that job. Before, its context said "can see: nothing beyond this message", so "who reviewed this" or "why did review fail" got "that record isn't reachable". The page's send now chooses the job(s) its chat holds (never an ask turn) and carries each job's record as studio holds it: its state; each step's description, helper (a stand-in named as the same helper checking again) and state, with crew's reason when it has one; and its delivery in studio's own words. A job turned off for the chat in the dock stays off. At most the chat's newest three jobs ride, and a later question tells the record again only when something in it changed. The page's "where" line names the job, not the last question asked on it (studio#1443) (#1457)
- "Message the job" on a job's page shows only when the working step can read a message: a power build reads one at its next turn. A step already working on this attempt reads none until it is dispatched again, and the engine refuses a message for it (wicked-core#1967). When a step's message box is refused, it now says the engine's reason and its way on in the open ("steer the step at its gate"), not only "The message could not be sent" (studio#1458) (#1460)
- The chat's inline Start, Desk's Start analysis and a repository's Capture learnings show the stand-in card when crew holds a job for want of helpers that did not build the work, as New job does. They no longer show a line of text. The card offers stand-ins for this job or every job, signing in another helper, or Cancel. On the inline Start, where a job runs only the helpers picked in its row, the card says which helper was picked, names the signed-in helpers left out, and offers "Pick another helper", which puts focus on the helpers row. A job started from the card opens as the launcher's own start would (studio#1444) (#1459)
- After the stand-in card's "Pick another helper", focus stays on the helper left out. A focus on the text box that was still waiting for its frame no longer takes focus back (part of studio#1444) (#1464)
- When a stand-in judges the steering rules, the run page names one judge, "Claude Code (stand-in)". It no longer lists parts of the stand-in's label, which has commas of its own, as more judges (studio#1451) (#1455). This entry was written under 0.16.19 by mistake after that release; it shipped in this one.

### Changed

- The self-test pins wicked-ci 3ca93005 (wicked-ci#91): the advisory S04 no longer fails a valid stand-in choice whose only unfillable rows are conditional (#1462)
- Tests: the two main flakes (chatArtifacts.a3 timing, graphCodeRings 50k bound) own their clock and measure growth (#1453)
- CI: a push to main's run is never cancelled; only a PR's newer push cancels its older run (#1463)

## [0.16.19] — 2026-11-26

Patch release on the train-15 cut 9a90caaa, carrying 12 PRs since 0.16.18: #1425, #1426, #1423, #1432, #1405, #1435, #1424, #1439, #1446, #1448, #1449, #1445.

### Added

- The J6 domain model in studio: scope card, model view, follow-ups (S1) (#1424)
- Add a memory picks the kind and one repository (studio#1095) (#1405)
- Snooze on the ranked Needs-you page, and N snoozed (#1416) (#1423)

### Fixed

- The stand-in card on a launch no longer says a picked helper is "the only helper signed in" when other helpers are signed in but were not picked for the job. It says which helpers were picked, names the signed-in ones left out, and offers "Pick another helper", which opens the form's helper options (/runs/new) or the wizard's Options step, in place of "Sign in another helper" (studio#1436).
- A project's page no longer says "Nothing is running" while its own In progress list shows a Working job: the sentence counts the list's jobs, so a job a need only slows (a helper signed out) is counted. In progress rows on the project page and the Desk say the step the job's session says (the running step, else the first one not finished), not the count of finished steps plus one (studio#1440).
- A seated stand-in is named as one wherever studio names a seat (studio#1437, the live proof wicked-core#1930 F8 asks for). On a run whose reviewer or judge is a stand-in (`claude~1`, `claude~2`), the Helpers line, the thread, the hand-off row, Helpers and spend, the spend line, team rows, live activity, gate cards, the receipt's who line, the run's final message ("Reviewed and approved by …"), the step sheet, gate details, the ⌥ peek, the ⌘K palette and a QE acceptance's reviewer now say "Claude Code (stand-in)", never the bare key. The run panel shows the engine's own sentences ("Claude Code stood in for the review, …", and the judge's). The hand-off row says "a stand-in review, not a different helper" instead of "reviewing on its own seat", and a receipt's `stand_in` skip reads "a stand-in checked instead". Tested on the recorded wire of run b0ade71f.
- A long rule check says it is checking the steering rules, never that the finished reviewer is silent (studio#1441) (#1448)
- Learn my style, held for the stand-in choice, shows the card; the card promises stand-ins only for roles one fills (wicked-crew#1932) (#1446)
- Add a memory offers a project's own repositories; repo_unknown and the 503 say nothing was saved; Bring back keeps kind and repo (studio#1433) (#1435)
- The data-source rename follow-ups from wicked-crew#1906: refusals, old addresses, another tab first (#1426)
- An unfinished record shows no check; a disabled option says no consequence (#1417) (#1425)

### Changed

- CI re-pins the selftest to wicked-ci main after wicked-ci #86 and #88 (the stand-in seam) (#1432)

## [0.16.18] — 2026-11-25

Patch release on the train-14 cut c705c91a, carrying 19 PRs since 0.16.17: #1391, #1392, #1393, #1394, #1395, #1398, #1396, #1403, #1404, #1409, #1407, #1412, #1410, #1408, #1413, #1420, #1415, #1421, #1422.

### Added

- Start at login card over crew's start-on-login read (#1324) (#1394)
- Retire a requirement whose code was deleted (#1386) (#1395)
- Client for crew's cross-repo project graph routes (#1079 A) (#1398)
- Blast radius drawn as rings by hop in place of the first 30 (#1290) (#1396)
- Also expose as a REST API on the MCP server workflow (studio#1399) (#1404)
- The video editor's chat changes the cut, and the editor plays the new version (studio#1140) (#1409)
- Rename a saved data source (wicked-crew#1514) (#1407)
- Publish a finished Compose run's plan to GitHub from the run panel (wicked-crew#372) (#1413)
- Snooze a Needs-you item from the inbox (crew#1124 studio half) (#1421)

### Fixed

- The run panel says Not installed after a consent Decline, not Cancelled (studio#1383) (#1391)
- An unregistered MCP install reads as that on the header, the passage edge and its lead (studio#1382) (#1392)
- Say a seat-refused denial in plain words on the gate, the peek and the step card (studio#1384) (#1393)
- The sign-in link shows above the terminal, clickable and with Copy link (studio#1362) (#1403)
- The cut card's words, said once and true in every state (studio#1140 R2) (#1412)
- The Languages bar names the sample it counts (studio#1406) (#1410)
- Space bar keeps, transcribes and sends nothing unless Space is held (#1400) (#1408)
- Hide crew's marker in the card preview; in_progress words; fixture provenance (#1419) (#1420)
- A repository not indexed yet says so, not a failed read (studio#1402) (#1415)
- A created issue crew has not checked yet reads 'not checked on GitHub yet' (wicked-crew#1919) (#1422)

## [0.16.17] — 2026-11-24

Patch release on the train-13 cut 26eaf7c6, carrying 62 PRs since 0.16.16: #1287, #1286, #1288, #1292, #1293, #1291, #1299, #1303, #1307, #1306, #1297, #1298, #1308, #1300, #1309, #1304, #1302, #1313, #1310, #1315, #1316, #1317, #1318, #1320, #1325, #1328, #1326, #1321, #1323, #1322, #1336, #1333, #1334, #1339, #1338, #1340, #1341, #1343, #1345, #1349, #1350, #1351, #1355, #1356, #1352, #1353, #1358, #1359, #1360, #1361, #1375, #1374, #1373, #1377, #1376, #1381, #1378, #1380, #1379, #1385, #1387, #1389.

### Added

- Set a rule's engine check from the add / edit form (#1310)
- A refused turn links its broken rules; Publish can allow a private-network issuer (#1295, #1296) (#1328)
- Remove a repository and drain for maintenance (#1323)
- Soft retire with Show retired, Restore and Delete for good; Forget a knowledge note (#1339)
- The rules table is a layout of the Steer page (#892, #689 row 46) (#1340)
- Say crew's launch assuranceNotice on the job's session, with the confirmed reduced-assurance relaunch (#1345)
- Capture opt-out on Add a repository, work-only helpers in job pickers, the eval memory axis (#1083, #1311, #1301) (#1349)
- The held plan says each step's controls; Draft epics promises no publish (core#1259, crew#372 words) (#1352)
- A short launch asks how to check the job instead of failing (stand-in choice, DES-STANDIN-001 S0) (#1361)
- Forget everything learned from one source (studio#1248) (#1375)

### Changed

- README:
  - Says where a job's power mode is switched off, and which launches crew runs in power mode.
  - Says what editor plugins may load (`network.media`).
  - Drops "warm CLI seats" (#957, #888).
- A Watchtower row for an archived chat run opens its chat, not the run's thread (#888). (#1304)
- Find --font-display readers in one pass, not a backtracking regex (#1356)

### Fixed

- The run's learnings line keeps checking after a failed read while it says "Distilling...", so it no longer stays on that word after the distil has finished (#943). (#1287)
- The run page's jump button counts output that lands inside a step block or a turn already on screen (#858).
- A run's event log is read in full even when live updates arrived first, and again after the connection comes back, so gate rows no longer read a stale log until reload (#1009). (#1286)
- The power panel shows a checkpoint pause that opened while your own flip, raise or pause answer was on its way, and a pause you answered never comes back (#945, #947). (#1288)
- The requirements header no longer says every uncounted row sits on a type shape; it names all three reasons (#1118).
- "Approve as your own judgment" asks for your reason in an empty box instead of opening on the reviewer's send-back note (#1118). (#1292)
- Understand → Coverage says what it is reading, stops waiting after 30 s, and offers Try again on a timeout or a failed read (#1289). (#1293)
- The project page no longer says "Built" when the cross-repo link step failed or left members incomplete (#1104).
- Added to existing surfaces: a running code-graph refresh and a repo re-index show their elapsed time against the budget the engine stops them at, and the project page says the last refresh's failure, naming a timeout and its budget (#1099). (#1291)
- Table headers in a run's messages no longer break mid-word (#846).
- The jump-to-latest button no longer covers message text: it sits beside the reading column on a desktop and under the thread on a phone (#985). (#1299)
- MCP: a server row offers Inspect only while an MCP inspector plugin is installed and on. The page's Inspector action stays, and explains how to add one. (#1014) (#1303)
- Leave out every run working document, in any project (#1307)
- A project's Needs you stops waiting on sources it cannot count (#1306)
- On a phone, choosing Chat in the navigation drawer closes the drawer (#974).
- The phone top bar shows the site name set in Settings › Theme (#983). (#1297)
- A gate card whose choices go on under its action row says "More below" (#1021).
- On a phone, a helper's "not available" row wraps inside the gate card (#1112). (#1298)
- Delete the never-set selected run; the in-flight check forgets an undone Stop (#1308)
- With a custom accent close to the page colour, calm pages (Steering, Memory, Agents, Jobs, Build & settings) keep a visible row hover and readable link words, and their inline links are underlined (#921). (#1300)
- Read crew's 200 "not generated" answer like its old 404 (#1309)
- Helpers: a seat's council and work roles are read apart (crew#916). A work-only seat is Ready for chats and is no longer reported unusable. A reviewer-only seat reads "Reviews only", joins a job's helpers and never leads. Only a seat with both off reads "Not available". The row details show Reviews and Work, each with the service's reason. (#856) (#1302)
- Journeys wait on conditions, Playwright pin made deliberate, nested-editor egress journey (#949, #1078, #946) (#1313)
- **Understand: an answer that lands while Compare or Coverage is shown is followed to its end when you go back to the chat (#940).** (#1315)
- **Chat jobs: picking a repository for a job in a new chat keeps the job in that chat (#1094).** The pick answers crew's question in place (crew#1672), instead of opening another chat and leaving this one behind. (#1316)
- The chat beside an edited cut knows which video it is; drawer lines name real controls (#1317)
- Background gate reads go one at a time; Helpers step 5 names the helpers new work uses (crew#1775, crew#1568 D05) (#1318)
- A slow gate's retry waits in its own slot; base-cleared failures are placed (#1319, #1276) (#1320)
- New job's power switch reads crew's posture; assurance notice and reduced-assurance retry (#1325)
- A partly refused page edit says which parts were not applied (#1326)
- The rail and composer read seat roles apart; a failed repository attach survives a remount (#1321)
- Structured unconfirmed addresses, per-tool read acceptance, no lost Agents-box click (#1322)
- A launch made before Style's saved record was read is never wiped by that late read (#1336)
- Retry preselects allow, launch_failed stops only its own Go, onboard creates the named project (#1333)
- Voice load word ranks with the load; escalation never names a job seat the engine ruled out (#1334)
- A rule with no effect no longer says it never blocks (#1338)
- A rule that did not land is never "Approved"; capabilities re-read after a busy ping (#1341)
- "Which repository?" folds past 6 with "N more"; host pages name no repository (#1343)
- G68 defect slice (steer table order, pause identity, read-accept schema, Passed follows the receipt, nerve flake) (#1350)
- Accept on "Close N runs nobody finished" lists the runs to archive or retry (crew#1165) (#1351)
- A not-due judge gate keeps a judged run's delivery label before the lift (core#1827 companion) (#1355)
- The profile box says the shapes were written into knowledge (crew#1625) (#1353)
- An Azure DevOps PR shows its link and Revise this PR; ADO hand-over and clone-path words (studio#1357, crew#1839) (#1358)
- The pill says Stopped or Not made, and why, instead of Building… forever (crew#1745) (#1359)
- A step two helpers work in files each one's tool rows under its name (studio#935 item 5) (#1360)
- The sign-in link opens on click, copies reach the clipboard, the window says how to copy (studio#1362) (#1374)
- A hand-off step whose gate waits on you says so, not "running" (studio#1372) (#1373)
- A finished job says what it came to: domain coverage, a declined install, an MCP install's registration (#1377)
- A finished mapping loop drops its stale percent and time left (studio#1366) (#1376)
- A quiet seat's heartbeat never resets a stall clock; Desk, project and Jobs rows say crew's silence (studio#1368) (#1381)
- A one-seat review schedule offers reduced assurance and keeps the accept (crew#1837) (#1378)
- Answered asks leave Working now and carry their question (#1380)
- Mark citations, name helpers, close a helper's abandoned reply (#1369, #1370) (#1379)
- A floor whose checks did not run for low disk reads as that, never a failed check (wicked-core#1846) (#1385)
- First-run setup follows crew's skills state, shows the delivery choice, and offers crew's setup commands with Copy (#1387)
- Step 5 shows the git author as an instruction to fill in, never a placeholder with Copy (studio#1388) (#1389)

## [0.16.16] — 2026-11-22

Patch release on the train-11 cut 7c5c2267, carrying 41 PRs since 0.16.15: #1217, #1218, #1219, #1220, #1221, #1222, #1224, #1226, #1228, #1229, #1230, #1231, #1232, #1233, #1234, #1235, #1236, #1237, #1238, #1240, #1241, #1245, #1246, #1249, #1250, #1251, #1254, #1264, #1266, #1267, #1268, #1269, #1270, #1271, #1272, #1275, #1277, #1281, #1283, #1284, #1285.

### Added

- Rebase and re-deliver a finished run's PR from the Delivery card (crew#1493, part 3 of 3). (#1234)
- **MCP tools:** adding a stdio server takes its non-secret settings (`NAME=value` per line). The preview shows each name as an app setting or a runtime control before you approve it by saving, and an agent's attempt to change them says that only the operator can (wicked-crew#1558). (#1269)
- **Gates:** the editor install consent says what each editor will ask to do, and that you allow each one later in Plugins (wicked-crew#1424). (#1272)

### Changed

- Deck editor: mark the Notes toggle data-wicked-reveal (refs #1214). (#1218)
- e2e: `desk_plain_words` checks the repositories page after Retry once the reload has settled, not mid-reload (removes a CI flake on journeys desk 2/2). (#1222)
- **Release CI only drafts the GitHub Release; coord publishes it after certification (#1189).** `release.yml` is now `publish -> registry -> github-release`: the registry job waits up to 15 min for npm to serve the version and fails (re-run failed jobs, never the publish) instead of warning; `github-release`, the only job with `contents: write`, creates the tag's Release as a draft with its CHANGELOG notes, never sets Latest and leaves an existing Release alone. Coord publishes it after JOURNEY CERTIFIED with `gh release edit v<X.Y.Z> --repo mikeparcewski/wicked-studio --draft=false --latest`. (#1231)
- Seed the gate store in the two #1245 tests so main is green (#1265). (#1275)

### Fixed

- Schedules: a blocked schedule row now says it is blocked since when, shows how many runs were missed, and links to the run that holds it (#1195). (#1217)
- **Agents:** "Use <seat> for new work" now saves to crew's `newWorkSeats` setting, so a seat you turn off is not proposed for new chats and jobs (studio's old browser-only default is gone). (crew#1587) Implemented by codex (gpt-6.1-sol); reviewed by the lane. (#1219)
- Fixed: a Power checkpoint card no longer says "This change grew past its plan" when the pause came from the code graph or another reason; it names the engine's actual reason (#1169). (#1220)
- Rule checks: a dispute that one arbiter settled now says so and names the arbiter and its footing ("settled by one arbiter: claude (distinct from every party)", "Arbiter's vote:"), instead of reading as an ordinary council tally (#1180). (#1221)
- Power mode: the pause card's code-graph headline now tells a stale graph ("couldn't be matched to the run's base commit") from a missing or unreadable one ("is missing or couldn't be read"), and a bare `no graph:` reason is no longer shown as growth (#1223). Implemented by codex (gpt-6.1-sol); reviewed by the lane. (#1224)
- A chat job's held plan now offers exactly the answers the engine lists: Approve, Change, Don't start or a named answer. An older daemon that sends no list still gets Approve and Change (studio#1177). (#1226)
- Decision dock: the sticky action bar now sits on the card's bottom edge, so text scrolling under it no longer shows again in a strip below the button (#1227). Implemented by codex (gpt-6.1-sol); reviewed by the lane. (#1228)
- **Gate answers follow the engine's note policy (studio#1177).** An answer the engine takes with or without words opens a box marked optional and sends empty. A listed Stop the engine takes without words no longer asks for a reason. A listed Reassign gets a note box, and the note rides the move. When a run's events can't be read, the engine's listed answers stay on the card beside the missing-evidence line and its Retry, with nothing preselected. Implemented by codex (gpt-6.1-sol); reviewed by the lane. (#1229)
- Setup and sign-in messages say "Start Rancher Desktop" instead of suggesting Docker Desktop, whose Kubernetes can't set the pod process limit helpers need. (#1230)
- The deliver card's Delivery details show who the push goes out as: "Pushes as: <login> (<where it is set>)" when crew pins a login, otherwise crew's own sentence (#1086). (#1232)
- After you skip or re-check steering rules, the job card says what you did ("Skipped 13 rules … with your reason; the rule check runs again.") instead of "Approved", and the step the engine runs again is shown as the current step, not as "1 failed" (#1088). (#1232)
- **The brand badge and the session banner count the same things** (#1091). Both read one source: crew's attention list on a crew with a system snapshot, otherwise the decisions and failures that need you. The banner shows this session's part of that list and no longer counts reviews the badge leaves out. (#1233)
- **Gate choices are named by their visible label** (#1092, WCAG 2.5.3). Each choice's accessible name is its label. Its hints, refusal reason and "Recommended" are its description. Implemented by codex (gpt-6.1-sol); reviewed by the lane. (#1233)
- The Details rail names a checking helper as "reviews" (never "built it" before the build ran), and Progress says "Waiting for your plan approval" at a plan gate. A job card's plan names floor-added Design and Architecture rows, not "Plan" twice. On a phone, the chat button no longer covers the end of a page (#1089, #1090, #1071). (#1235)
- Gate cards: Send back prefills the reviewer's failing ITEM lines (and broken rules), never its RULE N/A / KEPT lines (#1081). The repeat ask says why the step stopped, not always "the budget is spent" (#1082). Deliver again says it re-runs the checks on the same tree (#1098). A floor check's flaky tests (passed on retry) are listed apart under More about this (#930). (#1236)
- **Launch:** the deliver notice follows crew's preview on every daemon, so a job crew does not deliver says no PR before Send. The inline start row offers QE skip and force and checks a picked project's catalog. A job that asks "Requirements?" (Draft epics) lists the project's requirements to pick in the chat. New job opened from a repository says the job starts on it. (#1190, #990, #1054, #1053, #991) (#1237)
- Apps: a card says "Loading preview" until the editors list answers, never "not installed" while it loads. On a phone an app opens with its panel minimised. Typing in an app's frame goes to its chat, and Escape from the Apps and Insights frames works like Escape on the page. (#1238)
- Editors: a card action's status no longer replaces Undo. A restyle that changes nothing shows interactive's explanation. The editor test page samples insights editors and fits a phone. The video editor's chat says how a video changes. (#1238)
- Studio no longer sends the retired `demo.requested` recorder event, and the knowledge wording on Apps follows what the project's summary offers. (#1238)
- Apps: an app's action card is now read from crew's published card, so actions run against crew. Every app on the Apps page shows its preview once it scrolls into view. An inline edit committed by a quick click outside the app is no longer refused. The dashboard's card testid is `apps-tile`. (#1240)
- **Gate cards stay true across a reconnect and answer only the gate you saw (#1023, #1121, #1114).** A reassign names the gate or step its card showed and needs crew#1676. A gate answered in another tab while this one was offline is re-read when the socket comes back. A decision is never sent to a gate other than the one its card showed, and a late answer never clears a newer gate. Skip-QE and redo-QE offers are read from the engine's own words, not from a quoted failure. The plan card offers Send back whenever the gate names it. (#1241)
- Gate cards show what you decide on (#1244). A review FAIL and a capped review list the reviewer's failing items on the card. A team dispute shows each finding's claim and place, who raised it, each side's position, and how many council seats voted. A Land that skips open steering rules (wicked-core#1683) is drawn "Land, skipping …" and asks for your reason. At the triage gate of a failed tool check, "Approve as your own judgment" (wicked-core#1318) asks for your reason. The run, its receipts and the hand-over then say "tool check overridden by operator", with that reason. (#1245)
- A chat job waiting at a gate reads its own question first, so a video or feature job's **Approve completion** shows at once on a busy machine instead of after every other waiting run; until it loads the job says "Reading the question…", and offers Retry if the read failed (#1242). An answered chat is no longer shown as an open decision in the Phase report (#1243). The waiting step's number is its position in the job. (#1246)
- A chat's helpers can be set before its first message (the composer's helper row on a seeded chat). Generate it opens on the helpers you chose, and its job leaves out the ones you turned off. Try again on a failed job keeps its helpers. (#1080) (#1249)
- Voice mode starts the microphone only after you answer Yes, and its header says "not listening yet" until then (#1147). A document at version 0 is sent as chat context (#950). A job sent from the composer never clears a draft you edited after a remount (#1038). Chat replies sit under the question they answer (#975). A decision line that is recorded after the reply shows up without a reload (#670). (#1250)
- The run thread and its cards say what happened (#987, #995, #1076, #935, #1105, #894, #891, #874, #709). A QE or review bubble shows the verdict, never the worker's scratch. Your message shows only your words. A failed team-plan read is said in studio's words. A carried override is labelled as carried, not as yours. A power hand-off's checks read as overridden. A red base no longer reads as "tests this change broke". Spend says "partial" when seats are unmetered. Stop takes an optional reason, and "Why it stopped" shows it. The deliver card lists the checks deferred to the pull request. An escalation whose rework changed nothing says so. The run fold says the step count once, and long source lists fold. (#1251)
- A stalled run now reads "No output for N min" in the run panel's pill and on Everything, not "Working". An orphaned run no longer shows the silent-step card or its watchdog promise (#932, #981). (#1254)
- Jobs names the helper that built a job, not its reviewer (#988). (#1254)
- Nerve Center: the slowing card shows its remedy, and a fresh daemon's slow first read is retried before "Can't reach crew" (#931). A benched helper is quiet (#1004). A "Rebuild seat images" button with live progress (#936). The disk row names the repo-checks floor cache and its cap (#1096). (#1254)
- A home directory no longer shows in the decisions ledger, burn, the tech line, the gate's failing tests, the guided ask, power mode, the in-flight check, the run panel, the team roster, the run record, routing, assumptions, the governance audit, the delivery and stranded cards, or the source chips. It reads `~`, as it already did elsewhere, and a Windows path escaped inside JSON is now caught too (#1044). (#1264)
- **Sources:** saving a REST or MCP source sends the reads you ticked as accepted Apps reads, so apps can query the new source (pairs with wicked-crew 0.219.0 api-types, crew#1295). (#1266)
- **Editors:** an open editor, app or insights host re-reads its grants when crew announces a grant change, and drops them all when the editor is removed. A revoked permission is refused on the editor's next request without reopening it. Run-thread plugins lose a revoked topic at once (wicked-crew#1423). (#1267)
- A boundary deny card names the path it refused and the rule (#1255). (#1268)
- Fixed: a waiting gate shows its question and "Reading the choices…" while the run's events load, and the run block says when the question is still loading or failed to load (with Retry), never "needs you" with nothing under it (#1256). (#1270)
- Fixed: voice mode's spoken summary and its Waiting widget use the Desk's need-you count and wait for it, instead of saying "nothing waiting" before the data loads (#1257). (#1270)
- Fixed: voice mode calls a host with most of its cores busy "nearly full", not "calm", and keeps the first line of a new turn in view, including a reply filled in after "…" (#1258). (#1270)
- Fixed: Enter on a typed `/` command while the workflows are still loading is sent once they load, instead of staying at "Reading the workflows…" (#1261). (#1271)
- Fixed: when a job moves to a new chat on its repository, the chat it left is ended if it held nothing else, so one Enter leaves one chat (#1263). (#1271)
- Added: "Which project?" offers New project, which creates the project, attaches the repository and moves the job there (#1260). (#1271)
- Fixed: a deck's card and full-screen header show the deck's own title, not "presentation <id>" (#1262). (#1271)
- A document thread finds its draft run after a reload when crew keys the draft folder by project and document (crew#1280). (#1277)
- **gate:** the domain-map budget ask again shows its step's choices ("Map up to 20 more pages", "Lower the minimum to …% for <repo> and build the graph", "Stop here") with the step's recommendation marked, instead of the raw ids "continue" and "lower" beside an extra Approve (#1279, a regression from #1229). (#1281)
- A seeded start whose chat was deleted starts fresh on the next try. (#1283)
- Repositories follows the live run list. (#1284)
- Tell the truth about tracker reads; one word for the data switches. (#1285)

## [0.16.15] — 2026-11-20

Patch release on main fc451b69, carrying 15 PRs since 0.16.14: #1199, #1200, #1201, #1202, #1204, #1205, #1206, #1207, #1208, #1209, #1210, #1211, #1212, #1215, #1216.

### Changed

- **CI: the selftest pin moves to wicked-ci 3bd45ae (the advisory verdict now concludes, wicked-ci#76/#81).** The selftest job grants `checks: write` so the called workflow can publish its verdict check run; the advisory job still never blocks a merge.

### Fixed

- The New job form derives its gate words and launch payload together in one pure posture function, preserving crew's
  preview decisions and the existing request fields (studio#1179). The launch panel now points to the form for what
  it will ask before Send, instead of promising plan approval for every launch posture (studio#1173).
- Adding an HTTP MCP server or REST API now offers the same loopback/private address confirmation as Data sources (studio#1198). Ticking a range retries the preview with that range allowed; confirmations apply only to the kind, server URL and OpenAPI URL they were given for.
- A waiting run's plan card no longer stays on "reading the plan…" when the gate read is slow (studio#1197). A `GET /runs/:id/gate` that
  missed its 10 s deadline was dropped and never read again until a live frame refreshed the runs list; on a loaded host a large plan
  gate takes longer than 10 s every time. A missed or failed read of a run that holds no gate is now retried, 2 s doubling to 30 s,
  with a longer deadline each try (10 s doubling to 60 s), until the gate lands or the run stops waiting; retries share the runs
  list's four read slots. While no gate has landed the card says so and offers Retry.
  Known limits: retries live in the open tab and start only after the first read fails (nothing retries in a closed tab); a retry
  holds a read slot for up to 60 s; a failed forced refresh of a gate already in hand is not retried; crew's own slow gate answer is
  wicked-crew#1629.

### Merged since the last release (from each pull request's changelog entry)

- Decks keep Alt+A, Alt+R and Alt+X inside the editor, and typing while a part is selected on a deck card leaves the message box alone, so a stray Enter no longer sends a message. Selecting another part replaces the previous selection's chips (Refs studio#1109; studio#1138).

- **A brief 503 no longer hides the skip-QE offer (studio#1203).** The in-place skip-QE read retries a failed gate read, through the shared read slots (bounded by the gate read deadline, released on unmount), with the main gate read's backoff until it lands, instead of staying empty until the card remounts.

- Under Fixed: "Revise this PR" opens with the composer's default gate posture instead of inheriting the original run's "Ask me: Never" setting. Prefills without a gate posture use that default; Retry still preserves an explicit original posture (studio#1145).

- Fixed: a consent or free-text gate card now draws only the answers the engine lists, and a chat's gate card follows its list too (studio#1177).

- Voice setup no longer asks you to speak when it cannot hear: with the speech engine or model missing it says to tap or type, shows the mic as not listening, and the engine step now mentions the model download that follows. The Agents setup steps are no longer covered by the Ask bubble on a phone (studio#1163, studio#1162).

- A plan card offers Change something exactly when the engine lists `edit_plan`, and it opens the plan editor for a fixed-workflow run too (Revise this PR) (studio#1175).

- A job that started from a possibly stale base (the daemon could not fetch origin) now says so in its thread: one warning line (wicked-crew#1566).

- Voice full screen: the setup banner no longer leaves a cut-off first line of the transcript; the transcript sits in its own frame and scrolls inside it (#1162).

- Fixed: the bundled Apps, Doc, Page, Insights and Video editors now pass more of the third-party editor conformance contract: typing in them (and in the Slides style panel) reaches the chat box, Insights and Apps forward Escape and Cmd/Ctrl+K, Insights sizes its card, and Video's style tabs show their values when no video is loaded (studio#1109).

- Deck: the speaker-notes field carries `data-wicked-save` so editor conformance can find the control that saves.

- One name for the coding CLIs: the Helpers page, Desk, Your setup and the chat copy now say "helpers" instead of "agents" (#1164).

## [0.16.14] — 2026-11-19

Minor patch (feature): the New job form asks crew what a run will keep before it starts, and shows it. A power run shows its
own gate words (a hand-off, or no step gates) in place of the step-gate select, gains a Power mode switch, and Send carries
`power` exactly as shown (studio#1150, #1191). If crew cannot answer (network, an error, or a 404 from an older crew) the
form says so, offers Retry, and Send runs phased with the gate chosen on the form. An incomplete or null preview answer is a
visible failure with Retry, not a silent "loading" and not a half-drawn power card (studio#1192, #1194). Needs wicked-crew
0.18.18's `POST /runs/preview`; bundled by wicked-crew 0.18.18. Known limits: wicked-ci#76 (W6: the advisory selftest check
shows green over its U04 FAIL, so its green tick is not evidence); 0.16.13's limits stand.

## [0.16.13] — 2026-11-17

Patch (fix release): a source's Agents box never shows switches that aren't crew's latest answer as verified. After
"Read again", the warning and the switches now come from the same list read on both the data-source sheet
(studio#1182, #1183) and the project-management sheet (studio#1184, #1185), and a re-read that no longer lists the
source shows no switches. In 0.16.12 the box could, for up to two renders, show the pre-read switches enabled with no
"may be out of date" warning (a shown "query off" while crew had query on). Carries #1183 and #1185. Bundled by
wicked-crew 0.18.17. Known limits: wicked-ci#76 (W6: the advisory selftest check shows green over its U04 FAIL, so its
green tick is not evidence); 0.16.12's limits studio#1175, #1177 and #1180 still apply.

### Fixed

- A source's Agents box no longer drops "may be out of date" while still showing the switches from before the re-read
  (studio#1182). When "Read again" succeeded, the page cleared the warning in the same commit that brought crew's
  switches, but the open sheet read the switches from its own copy of the source, which caught up only through two
  effects later. For up to two commits the box showed the old switches with no warning, and they were enabled (a
  shown "query off" while crew had query on). The sheet now reads the switches from the page's latest record of the
  source, as the project-management sheet already did, so the warning and the switches always come from one answer.
  A re-read that no longer lists the source (removed or renamed at crew) shows no switches, instead of the sheet's old
  ones as verified.
- The same on a project-management source's sheet (studio#1184). Its Agents box already read the page's latest
  record first, but when a re-read no longer listed the source it fell back to the sheet's own copy and showed those
  switches as verified while the warning cleared. A list without the source now shows no switches there too.

## [0.16.12] — 2026-11-17

Patch (fix release): gate cards render exactly the answers the engine lists for the open gate (studio#1170; reads
crew's `GateInfo.actions` from wicked-core `gate_actions`, crew#1581 + core#1512), and "Revise this PR" / "Retry"
pre-fill the run's intent alone so text typed after it reaches the run (studio#1148). Carries #1172 and #1178.
Known limits: studio#1177 (W8, W8, W6, W6: consent and free-text rows keep their own resolver; a chat job's plan
passage ignores the list; the three-state note policy is reduced to needs-a-note; a failed event read hides a valid
list), studio#1175 (W6: a chatless plan card has no plan editor for a listed `edit_plan`), studio#1180 (W8: a
one-seat arbiter ruling shows as a council), wicked-ci#76 (W6: the advisory selftest shows green over its U04 FAIL).
With an older daemon (no action list) the cards keep their own resolver. Bundled by the next wicked-crew release.

### Fixed

- "Revise this PR" and "Retry" pre-fill the run's intent alone, without crew's linked-issues, learnings and rules
  blocks, so text typed after the pre-fill reaches the run (crew cuts a problem at its first linked-issues marker)
  (studio#1148).
- Gate cards render the answers the engine takes (studio#1170). When crew's gate read lists them (`GateInfo.actions`,
  api-types 0.211.0, from wicked-core `gate_actions`), the session gate row draws one control per listed answer and
  none other, worded by what it does at that gate, and the plan and hand-over card takes its answers from the list
  (a listed send-back and every other listed answer get a way). The capped review lands with carried items, and no
  retry is offered there (studio#1155, studio#1167). The distinct-evaluator retry offers Reassign on each distinct
  seat (studio#1174). Not yet on the list: consent and free-text rows, a chat job's plan passage, and a chatless
  card's plan edit (studio#1175, studio#1177). Without the list (an older daemon) the cards keep their own resolver.

## [0.16.11] — 2026-11-15

Patch (fix release): a repository's page follows the live run list, so "Indexing now" / "Working" clear when onboarding
finishes without a reload (studio#1161); a private repository added by URL shows crew's own refusal sentence
(`repo_clone_denied`, crew#1535); and the three RingGraph fixes of #1158 are pinned by fail-first tests (studio#1159).
Also carries #1154, the graph rings ring canvas (part 2 of 5; not wired into any screen yet). Carries #1154, #1158 and
#1166. Bundled by the next wicked-crew release.

### Added

- Graph rings (2 of 5): the cytoscape ring canvas `RingGraph` (concentric layout with a π/n_k angle
  shift and model radii, dashed guide rings, classified edges, hover-level dimming, a selected chain,
  screen-space label placement with oriented-rectangle collision and symbol LOD, a theme observer,
  and derived data-* attributes), plus the design tokens `--graph-level-1..5` (its fixed hop colours)
  in the dark base and the light theme, and `resolveTokenValue` / `resolveTokenPx` helpers for sinks
  that need a token as a raw string or a pixel number. Not yet wired into any screen.

### Fixed

- A repository's page left open through an onboarding now follows the live run list (studio#1161): the
  Code graph mark, Working now, Recent jobs and the Jobs tab leave "indexing now" when the run ends,
  and the page reads the repository and its graph again once when a run of that repository finishes.
  Cross-model review follow-up (studio#1161): the finished transition also refreshes the Code graph size
  from the knowledge store (no more stale "not built"); an archived run the live list has dropped is not
  resurrected from the page's own read; a working live list clears the page's own failed /runs read; the
  repository and graph re-reads apply independently (one failing no longer discards the other); and only
  the newest re-read of the current visit may land (older or post-navigation answers are dropped).
  Second review round (studio#1161): a forced knowledge read asked while that repository's read is pending is read
  once more when it settles, and the completion re-read and "Try again" share one graph sequence so an older failure never overwrites a newer graph.
- A private repository added "From a URL" shows crew's own sentence when the clone is refused
  (`repo_clone_denied`), instead of "Couldn't load the repository." (crew#1535).
- Tests for the three RingGraph fixes of #1158 now fail when each fix is reverted: the zoom refresh
  keeps the latest aria-label and hover level, and a selected chain's edges are never dimmed (studio#1159).
- Graph rings (2 of 5) ring-canvas cross-review follow-up: hover dimming no longer dims the selection
  or its selected chain (the tapped focus stays lit) and compares each edge's real level, so level-6/7
  edges dim correctly on graphs deeper than five rings; a hovered ring's labels win label collisions;
  `resolveTokenPx` probes with `display:none` so an unset token yields NaN instead of the page width;
  a hover-only change no longer refits or animates the viewport (only a selection recentres, stopping
  any in-flight animation first); and lifecycle fixes — a label-only `ariaLabel` change updates the
  host, a pending zoom frame is cancelled on unmount, a failed canvas context is cached, and empty
  labels are never placed. Still not wired into any screen.

## [0.16.10] — 2026-11-14

Patch: after "Land with carried items and a note" on a capped review, the workflow's final card offers Approve
completion instead of reading the stale FAIL verdict as an escalation (#1144, studio#1143). Also carries #1151, the
graph rings model and its code blast-radius adapter (part 1 of 5; not wired into the UI yet, no new dependencies).
Carries #1144 and #1151. Bundled by wicked-crew 0.18.15.

### Fixed

- After "Land with carried items and a note" on a capped review, the workflow's final card ("Approve completion after the
  final phase") now offers **Approve completion** first and recommended, lists the carried items, and keeps Stop. It
  no longer reads the review's stale FAIL verdict as an escalation, so there is no Send back as the suggestion and no
  "Retry this step with a note" (studio#1143). A terminal gate with no landed review is unchanged.

## [0.16.9] — 2026-11-12

Patch: at full size the editor's chat shows the seat's change card, and the full-size header names the step without
a run id and no longer overlaps its controls (#1139); MCP is a choice in the Steering type picker, and Settings → MCP
links to Steering and the Inspector as buttons (#1141). Carries #1139 and #1141. Bundled by wicked-crew 0.18.14.

### Fixed

- The full-size header names the step in words (or nothing), never a run or unit id, and its controls no longer overlap: it wraps as a whole when they don't fit on one row.
- At full size, the editor's chat shows what the seat proposed — the change card with Make the change — instead of only the words before it, so a change asked for in full screen can be answered there.

### Changed

- The Steering type picker lists MCP (the MCP policies, `?mcp=1`), and Settings → MCP names its links "Steering" and "Inspector" as buttons.

## [0.16.8] — 2026-11-12

Patch: the floating chat points to a proposed job instead of drawing nothing (#1135), and a job's passage gives a
question that asks for words a field and Answer (#1136, studio#1134), so a chat-made demo video can be told the app
address. Carries #1135 and #1136. Bundled by wicked-crew 0.18.13, whose daemon takes a typed answer for that address
(crew#1539).

### Fixed

- The floating chat says where a proposed job is: a seat's document/deck/page proposal now draws a pointer with Open in full chat, instead of nothing (the card lives on the chat's job passage).
- A job's passage answers a question that asks for words: the app address, who a demo is for, what to show — a field and Answer, where before there was nothing to press (studio#1134).

## [0.16.7] — 2026-11-12

Patch: the requirements header leads with the confidence-weighted share (S22), gate cards say why a gate is held on
steering rules and offer "Skip N rules" (#1132), never offer a refused action as the way on, and keep the consequence
on the selected option (#1124, #1127, #1129), apps work on phones (#1130), and GitHub Issues sources can use the
GitHub CLI login (#1128). A refused hand-over on the job passage offers its ways forward (Skip QE with a reason,
approve as your own judgment; #1131). Carries #1123, #1124, #1125, #1127, #1128, #1129, #1130, #1131 and #1132. Pins
wicked-crew-api-types 0.206.0 (#1128); the weighted header reads `coverage.weightedPct` (api-types 0.208.0) from the
wire directly. Bundled by wicked-crew 0.18.12, whose daemon sends that field.

### Added

- Data sources → Add → GitHub Issues offers "Use the GitHub CLI login" when crew reports the GitHub CLI signed in: preselected, with an account picker, no token field, and no token sent (the source saves `auth.ref` `gh-cli:<login>`). With the CLI missing or signed out the sheet says so in plain words and keeps the token field; an older crew that reports nothing keeps the token flow. crew's named refusals (`gh_account_mismatch`, `gh_not_installed`, `gh_signed_out`, `gh_token_unavailable`, `gh_cli_not_allowed`) read in plain words through `translateWireError`. A saved CLI-login source offers no Replace token.

### Changed

- Pins `wicked-crew-api-types` 0.206.0 (carries `McpServersResponse.ghCli` / `McpGhCliState`).
- Requirements headers lead with confidence-weighted coverage when available; the minimum and progress bar still use stated coverage.
- **A gate held on steering rules says why, and the choice says what it does** (studio#1084, studio#1085). The card now lists each cause the gate record carries, rules with a shared cause on one line, with the remedy where there is one: the judge could not run (with the engine's detail), the judge gave no line, no council could seat (only when its seats were benched), the record part could not be settled. The choice reads "Skip N rules" when every held rule is unchecked or disputed, since each is recorded as skipped by you; "Confirm or skip" stays for rules waived by your instruction, and the hover text says which.

### Fixed

- **A refused hand-over on the job passage offers its ways forward again.** The hand-over card reads the run's QE
  acceptance and crew's gate offer, restoring "Skip QE with a reason…" and withholding the Deliver recommendation
  even while acceptance is unread. A deliver refused after a lift that changed a previously overridden tree
  (core#1114's "Approve to re-run the checks on this same tree" wording) offers "Approve as your own judgment" again;
  only the engine's last options clause of either wording counts, and the refusal headline names all three ways
  forward when that clause offers the judgment.

- **Apps on phones (#1119).** A table scrolls sideways inside its card, an identifier such as CASE-A00224 stays on one line and text wraps only between words; the tab row scrolls (keeping the chosen tab in view), and the app spans the phone's width with its panel minimised (no 48 px right gutter). A select fed by more than 200 options says "200 of 457", ends with "Showing 200 of 457: search to narrow" and offers a search over every fetched option, keeping the current selection.
- **Gate cards never offer a refused action as the way on (#1115, #1116).** A card starts on the enabled recommendation, not a refused option (also when the recommendation arrives after the card is drawn, such as Skip QE at a QE-refused hand-over); a selected refused option disables the primary. Folded on a phone, the decision dock shows that way: "Skip QE with a reason…", no longer the refused Deliver with an enabled Deliver button. The skip-QE and floor-override consequence shows once, not again above the reason box, and the judgment at a refused hand-over says approving re-runs the deliver phase.
- **Picking a choice that needs a reason brings the reason box into view above the decision dock's sticky button.** On a
  phone the button row covered the box; it now also has a top border, so content scrolling under it reads as continuing.
- **A gate card's "If you choose this:" always describes the selected option (#1100).** It used to follow the card under the
  pointer, so with "Confirm or skip" selected it could read "Cancel the run" while the pointer rested on Stop. Hovering
  another option now shows a separate line marked "Preview:" that disappears on leave; the send button names the
  selected action ("Stop the run", "Stop the run with this reason", or the option's own label instead of a bare "Send").
- Timeout gate card (#1101): "Re-run with the targeted tests" no longer promises a waiver. It runs the declared
  targeted command and is withheld, with the engine's reason, when the denial text says none is declared
  (wicked-core#1392); an older prompt keeps the choice and says that an engine before core-ts 0.15.38 waives the test set
  instead. "Accept what passed" is now labelled as the waiver
  ("waive the tests", "tests waived by the operator"). Picking an option on a gate card (a click or the keyboard) brings
  its "If you choose this:" into view, above the decision dock's sticky primary, so the waiver is read before it is sent;
  on a phone, a key that picks in the folded sheet unfolds it, as a tap does.

## [0.16.6] — 2026-11-12

Patch: the Kubernetes runner on the Agents page and the Nerve Center (#1107), and gate cards that draw the gate's
own actions, skip-QE and operator judgment included (#1120, #1102). Pins wicked-crew-api-types 0.205.0 (#1106).
Bundled by wicked-crew 0.18.11, whose daemon reports the cluster this release reads.

### Added

- Kubernetes runner (with crew's cluster rows and the wicked-core k8s-swap train): the Agents page reads crew's
  "Kubernetes isn't running" as a stopped runtime (row button "Start Kubernetes"; the card says to start Rancher Desktop
  or Docker Desktop with Kubernetes on), and a sign-in refused by the cluster gets its own lead and next move per code:
  `cluster_unreachable`, `no_cluster`, `controller_missing`, `pids_unlimited`, `policy_refused`, `admission_pending`,
  `image_unavailable`, `exec_stream_lost`. The Nerve Center's new Kubernetes cluster row renders like every infra row.

### Changed

- **Pins wicked-crew-api-types 0.205.0** (was 0.197.0): the contract with `McpGhCliState`, `ChatSeatsBody` and
  `ChatSeatsResponse`, and `WorkUnitRepoChecks.targeted_test`. Studio's own copies that met the published types are
  gone or narrowed: the run-plugin reader takes the contract's `EditorView` and still validates the pack-written
  fields itself, and the Add server form's kind excludes `web`, which only the web source's install route writes.
  Supersedes #1058 (the 0.198.0 move).

### Fixed

- Session gate rows and the proposal card draw only the answers their gate lists (#1102): the payload's `choices` (else approve / reject), Send back where the engine accepts it, and the actions the engine names for that gate, read in `src/board/gateOffers.ts`. A deliver refusal after a lift now shows "Approve as your own judgment" (with its required rationale) whenever the engine's options name `operator_judgment`, however it words the retry; a hand-over QE refused shows "Skip QE with a reason…" whenever crew's gate read carries `skipQe`, including a card or a refused-hand-over row that opened live (re-read for each reopened gate), and only while QE still refuses the delivery. A refused hand-over always keeps Deliver again and Stop, however its options are worded. The template still words and orders the answers. `wicked-crew-api-types` 0.205.0 has no typed action-list field, so named actions are still read from the engine's prompt, by the existing position-checked readers. `tests/gateOffers.parity.test.tsx` compares each card's submitted actions with the engine's list for team dispute, review adjudication, consent, repeat, free text, plan, deliver, the deliver refusals, and the floor-failure, denied-unit, QE and judge-unavailable escalations.

## [0.16.5] — 2026-11-10

Patch: project pages made consistent (operator 2026-11-09). Bundled by crew 0.18.5.

### Changed

- **A new project opens on its homepage.** Create (and Retry attaching the repository) now land on `/projects/<id>`,
  as do a project's command-palette entry and the Open button on Everything > Projects. The Sessions list filtered
  to one project is no longer a project page: it lost its second project card (with its own Rename and Archive), and
  nothing on a project's pages links to it any more.
- **"More info" replaces the ⋯ on a project's homepage.** It is a quiet link to the project page's first tab (Work).
  An archived project's homepage shows an Archived tag.
- **The project page header keeps Open repository only.** The Documents button and the ⋯ with Edit and Archive are
  gone. The documents stay on the Work tab; More info, the homepage's "Work and documents" link and old
  `#project-documents` links all go there.
- **Running now, Failed and See all on a project's Work tab open its own Jobs tab** (`?tab=runs&filter=active` or
  `&filter=failed`, in the Sessions filter's words). The Jobs list starts on Active, or on Finished narrowed to Failed.
- **Project cards and rows only open the project.** The Projects page cards and the Everything > Projects rows no
  longer rename, archive or unarchive. An archived card says Archived and opens the project.

### Added

- **A Settings tab on every project page, placed last.** It holds the name and description (saved with one
  `PATCH /projects/:id`), a link to the project's personality in Learn, and a Danger zone. Archive explains what
  archiving does (no new jobs, chats, repositories or trackers, and agents stop seeing the project in chat; nothing
  is deleted) and asks inline before it archives. An archived project's Settings offer Restore, which needs no
  confirm. Work that is not in any project has no Settings tab, because crew refuses edits to it.
- **An archived project offers no new work.** Its homepage and Work tab say "This project is archived. Restore it in
  Settings to start work or add repositories." (Settings links to the tab). They no longer show the ask box, Add or
  Attach a repository, the first-job starts or Draft epics, all of which crew refuses for an archived project. The
  repositories the project holds are still listed.

## [0.16.4] — 2026-11-09

Patch: the operator's "Still seeing the extra modal for undo" (bundled by crew 0.18.4).

### Changed

- **Undo is inline, in the block where you acted: no more floating notice.** A queued decision shows its countdown
  ("Approving the plan for “…” in 8 s"), what will happen, the page-close note and Undo inside the card, row or bar
  it was taken in. That covers the gate card, the proposal card, the job passage, a Desk or inbox row, the approvals
  group, the Desk card, a Stop under the session header, the run tab, the in-flight check, a plan step, a power
  pause, accepting memory proposals and the voice screen.
  - When one decision appears in two places on a page (the inbox list and its reading pane), only the block you
    acted in has the full Undo. The others read "Waiting to send · N s".
  - Its result (sent, not sent, or failed, with the QE settings link) lands on the same block. A failure stays until
    you dismiss it. A result for a gate whose row has gone (answered elsewhere) shows where the row was.
  - A decision taken where nothing on screen shows it (a ⌘K Stop on a sheet opened over another page) takes you to
    the run's page, where its Undo is.
  - Navigating within studio doesn't cancel a queued decision. Closing the tab still sends nothing.
  - The live region announces each decision and result once, not every second.
  - Undo and Dismiss are buttons, and focus returns to the block's first action when the block folds.

## [0.16.3] — 2026-11-09

Patch: two operator reports and the repo watcher's UI (bundled by crew 0.18.3).

### Added

- **Repositories say whether their code map is kept current** (crew 0.18.3's repo watcher). Each row and each repository
  page shows one line: watching for changes (and when it last re-indexed), changes seen, re-indexing now, waiting on a
  job that is using the code map (each job linked), couldn't re-index with what to do, turned off, or past the limit. The
  repository page's Upkeep has "Keep the code map current" (the per-repository switch) and Re-index now, and says what
  "current" covers: symbols, files and references for what is on disk now; clusters refresh when the repository is
  onboarded again. Nothing shows on an older crew.

### Fixed

- **Sending from a chat's page no longer opens the Ask window.** Kicking off a job (Desk Start, then Enter on the new
  chat) and every reply on a chat's page used to open the floating Ask window, which opened the chat and posted, then
  stepped aside onto the page (about 2.7 s on a first message, 1.1 s on a reply). The send now runs behind the page: the
  window never opens, the message is sent once, the system chat's own conversation is left alone, and a send that fails
  (or arrives while the last answer is still being written) says why under the composer and puts the words back. Start
  still leaves your words unsent in the new chat until you press Enter. The unused hand-over from Understand's Ask to the
  window is removed (its Ask answers in its own page chat).
- **Understand no longer opens a panel inside the page.** Once you ask, the conversation is the Understand page itself:
  the title stays, the inner "Analysis · Understand" header row is gone, what it reads and who answers are one quiet line
  under the title, and "open in full" is a quiet action beside it. Your question shows as you typed it: on a crew that
  runs the `analyze` workflow (which tells the helper to cite the files it read) the grounding line is no longer added
  to your words, so it is gone from your message and from the chat's title; on an older crew it still reaches the
  helper and is not shown as yours.
- **The rail's Move to project picker stays open on the bottom rows too.** Focusing its first item scrolled the rail's
  scroller when the row sat at its edge, and the picker closed about 14 ms later; the focus no longer scrolls. The
  journey now checks the last row on the scroller's bottom edge at 1440 and 390, and that Tab inside the picker keeps it
  open.

## [0.16.2] — 2026-11-09

Patch: first-run fixes from the clean install of crew 0.18.1 (bundled by crew 0.18.2).

### Added

- **A chat adds a repository to a project.** Ask "onboard <git address> into <project>" and the chat shows a card with
  the address, the name, where it is cloned and the project; Add it registers, clones, adds it to the project and starts
  onboarding. Nothing happens until you choose. Drawn only where crew advertises it (`chatArtifacts.onboard`, crew
  0.18.2), and studio then declares `accepts: ['onboard']`.
- **Add to a project from a repository's page.** In projects now has "Add to a project…" (the same attach the project
  page's "Attach one already added" uses).

### Fixed

- **Add a repository has a real Project field.** It was a small "Unfiled" chip that read as a label. It is now a
  list, filled when the form opens, defaulting to the project you came from; the chosen project goes with the
  registration (crew 0.18.2 attaches it and files its onboarding), and a failed attach is said on the repository's
  page. With an older crew, studio still attaches it itself.
- **The document composer's "+ Add a repository…" no longer vanishes when nothing is registered.** It offers
  "+ Register a repository…", which opens Add a repository for that project in a new tab (the draft stays) and reads
  the list again when you come back.
- **The rail's Move to project picker stays open.** It closed about 14 ms after the click: the trigger's centring
  transform made the picker's fixed position relative to the rail's scroller. A new journey checks it at 1440 and 390.
- **Sign-in copy.** Pi's sign-in window says how to finish ("Signed in? Quit pi (ctrl+d) or close this window to save
  it"); codex and opencode say they close by themselves. The Desk says an agent "needs signing in", not "again", which
  was wrong for an agent never signed in.

## [0.16.1] — 2026-11-08

Patch: first-run wording fixes from the second clean-profile walk-through (#1065).

### Fixed

- **A repository folder that doesn't exist says so on the banner (first-run-2 C1).** Adding `~/code/nope` showed
  "Couldn't load the repository." with crew's own sentence hidden under Technical details. When crew refuses a path in
  plain words (the folder is missing, or the path is relative), that sentence is now the banner's line.
- **The sidebar marks one current page (first-run-2 P1).** Projects' marker no longer shows beside Nerve Center's or a
  chat's own; it shows only on Home and Projects.
- **A job that started nothing says so (first-run-2 N5).** A `/bug` sent with no helper signed in now reads "Nothing
  was started." beside "No helper is signed in yet", with crew's raw text under Technical details; a refusal with
  another cause keeps its words. The one-row composer grows with a wrapped message, up to a cap, instead of cutting
  its first line in half.

## [0.16.0] — 2026-11-08

Minor: publish and share an app (CS2), run plugins from a pack in every job's Details (CS7), allow or remove an installed editor (CS1, F37), the web as a source (CS9), which skills your helpers use, a chat job read as one passage whose documents and sources you pick from their tokens (CS12), theme and refine by chat, requirements that show code age and mismatches, archived apps with restore, disputed rules and council rulings, a context document that says what every agent sees, and first-run fixes that tell a new user what is missing. For crew 0.18.0. Pins wicked-crew-api-types 0.197.0.

### Added

- **A job's documents and sources open from their tokens (CS12, #1056).** In a chat job's passage, the documents
  token lists each usable document with "Leave out", and shows one crew can't use with the reason; the sources token
  lists each source you can pick with Add or Leave out, and shows one you can't pick with the reason. Each pick is one
  revision of the job. Cards that take documents or sources no longer say they need a newer studio.
- **Publish an app, and share it (CS2, #1047).** The Publish sheet asks where the app runs, who can open it (people
  who sign in through your identity provider, by group, email domain or role; Public only for an app with no action
  and only public queries) and which sites may embed it, then says what happens: crew checks every query and
  action, QE runs it on sample data at desktop and phone size, and you consent before anything is produced. Nothing
  is pushed. The run's check, QE and consent gates show in the app's thread. Afterwards the Share sheet gives the
  link, who can open it, the version, the image, the `docker run` line and the embed snippet. Teams is not offered.
- **Run plugins from a pack show in every job's Details (CS7, #1045).** An installed run plugin's section is labelled
  "From plugin · <title> <version> · observes run events" and hears only the run events you granted it. Plugins
  lists each topic it asked for with its reason and whether it was granted, and offers off and Remove, which take
  effect in an open job without a reload.
- **Nothing on Plugins is "coming soon", and you can remove an editor you installed (CS1, #1030).** The placeholder
  Apps card is gone (Apps is the built-in App plugin, with "Open Apps"); an installed editor gets Remove (press
  twice). A built-in editor is switched off instead.
- **Allow what an installed editor asks for (F37, #1040).** An editor's details list what it asks for as switches
  ("Can change documents (you can undo)" first); on allows it for the build shown, off withdraws it, and a rule's deny
  shows the rule instead of a switch. The note an editor shows when it lacks a permission links straight to that
  switch ("Allow it in Plugins").
- **Settings → Sources → The web (CS9, #1036).** The sheet lists what Install puts on this computer before anything
  does: the SearXNG search image pinned by digest (AGPL-3.0, run unmodified) and the page reader with every locked
  package. Install sends exactly what was shown. With no container engine it says so and offers no Install. Once
  installed, "Agents can query" starts off.
- **Which skills your helpers use (#1046).** The Skills page shows, per skill, when a helper last used it ("Used 2h
  ago · Codex"), "Not used since gen N" for a skill handed out but never opened or run, or "Use not visible" for a
  helper whose use can't be seen. A "Not used" filter lists the candidates to turn off, and the drawer has 30 and
  90 day counts per helper.
- **A chat job reads as one passage in the thread (E1a, #1018).** The job, its plan (Approve plan or Change), its
  gates under their steps, a queued answer with Undo, delivery, and its settled one-line form all read in the chat
  thread, the same as in the Job tab.
- **Change the look by chat (A7, #1024).** A theme proposal card shows every colour that changes, what a theme can't
  change, and the measured contrast; a low-contrast theme can't be previewed. Preview it, Apply saves only what
  changed, and Undo puts it back. Nothing runs.
- **A refine keeps your edits (A5, #1034).** The card lists your own edits to the document, each with Keep it or Let
  this change it; "Kept" shows only once the change has landed, and a hand edit made meanwhile offers Try again. The
  document's side chat shows the same card.
- **Requirements: code age, the minimum in force, and code that doesn't meet a requirement (#1031).** "Built from
  code N commits old" with Refresh map; "Minimum 66%, this repository's own (Settings: 80%)" with Change and Use
  Settings; a requirement whose code is wrong shows "Code doesn't meet it: …" and a filter lists them.
- **Apps: Archive with Restore, and restore an earlier version (#1028).** An Apps | Archived switch; Archive (with
  Undo, nothing deleted) and Restore; an app's Versions list restores an earlier accepted version (yours, reviewed or
  restored) after showing what it holds. On a phone an app is view and chat.
- **Disputed rules and council rulings on the gate (#1016).** A rule the judges disagree on reads "disputed: you
  decide" with both readings; a council ruling shows its tally and seats; process rows are shown apart and never
  count against the gate; Re-check and Skip are offered for a rule held behind another denial.
- **The job's working document is its context document (#1033).** It says what every agent gets ("In every agent's
  context from version N: Goal and Constraints"), what was cut to fit, when a version was refused and why, and who
  saw it.
- **Checks show the floor crew measured and the writer's notes (#1035).** Beside the page: the page count and leak
  scan crew measured itself, and the drafter's process notes, kept out of the document.
- **Editor full screen and page export (#1027).** Full screen keeps Ask, Export and Options and fits a phone; a page
  exports as a web page or a PDF; "Review this version" asks the reviewers about the version on screen.
- **Add a repository from the Document form (#1025).** "Add a repository…" attaches a registered repository to the
  project so the draft is grounded on it.
- **The `/` command list (DES-CATALOG-002 Lane E2; crew `chatJobProposals` + `workflowCatalogV2`).** On a daemon that
  takes job proposals from a chat, `/` lists the v2 catalog by verb: each job's command (`/migrate`), title and line,
  its variants as sub-commands (`/migrate upgrade`), and Yours. Typing filters it; with four or more words, crew's
  words layer leads with a **Looks like** row. A pick puts the job on the composer with its exact variant and depth,
  and nothing is sent until Enter, which puts the job in the chat as your proposal (its sentence and Start). A command
  typed whole, or an old `/workflow-…` command, does the same; `/workflow-test-analysis` reaches its own job. Only jobs
  that can start here are listed. New job, ⌘K New job and the named openers (Create an editor plugin, Learn, New demo
  video, Draft epics, Write tests) open in a chat instead of the New job window. An older daemon keeps today's flow.
- **A job that needs a project asks which, with chips (F39).** "Generate it" on a repository's Requirements files its
  Analyze a codebase · Domain job in the project that holds the repository. When none (or several) do, the job's
  "Project?" offers the projects as chips; a pick puts the same job in a new chat in that project, with Start.
- **A job that needs a repository can get one from a new chat (F41).** A job typed in a new chat whose words name one
  registered repository (`/analyze domain Map the domain of billing-api`) opens on it, filed in the project that holds
  it. When the words name none, the job's "Which repository?" offers the registered repositories as chips (the ones
  the words name first); a pick puts the same job in a new chat on that repository (and asks which project when the
  job needs one no single project holds). The chat the job left says "This job moved to … · Open it", after a reload too.
- **Run insights in a review run's thread (G2).** The review's own report, read-only in the card; open it to accept or
  dismiss a recommendation beside it (the same decide panel as `/insights`). A review crew hasn't recorded yet is read
  again until it is.
- **The App card in an app turn's thread (G3).** What the turn did in crew's words (the version it made and its change
  line, or why nothing landed), a picture of that version (crew's version read, wicked-crew api-types 0.196.0), and
  Open the app.
- **A demo's cut opens in its card (G7, piece 2).** Once the cut is made, the video card is bound to it (versions,
  theme, exports), and the run thread tells the recording verbs that it does, so "Edit the cut" can be offered (with
  studio#1026).

### Changed

- **`testid-inventory.json` commits no aggregates.** The `counts` header changed with every testid, so every open
  studio PR conflicted with every merge on it. The committed file now holds only the sorted per-entry lists (the
  contract); `dist/testid-inventory.json` still carries `counts`, computed at build, so consumers see the same shape.
  Two branches adding disjoint testids now merge cleanly (pinned by a `git merge-file` test).
- **A Demo video the engine records (wicked-core#1249, DES-DEMO-RECORD-001).** A run of either demo preset is a demo
  run, `demo-human-review` included (an app whose data stays out of model context: no model review, the person
  reviews the take at the record gate). At the plan gate, "What the engine will record" lists the approved
  storyline's chapters and steps in words, read-only against the app. The seat line names the engine as the
  recorder ("the engine records on this machine (sandbox-exec, the app's port only)") when crew says it did
  (`DemoView.producer`, read structurally until studio's wicked-crew-api-types has it).
- **A demo video you can review, record again, edit and export (plugins S4: G7, G8, G14, G15, G22, G23).**
  - At the review gate, the card shows who reviewed the take and what they found, with the three contact sheets
    (each opens full size). A demo whose app data stays out of model context says that no model reviews it.
  - **Record it again** sends the run back to the planner with a note: a finding, a chapter or the whole take,
    editable. You approve the new plan and the engine records every chapter again. It sends nothing if the take
    changed since it was shown. The per-chapter re-record is gone: the engine records whole takes.
  - The Video plugin's Options get a **Review** tab (the verdict, the findings and the contact sheets), and a
    model review shows as the plugin's Checks.
  - **Edit the cut** (once the run is done) makes the run's editable cut: crew imports the recorded chapters into a
    document. Opening it in the card comes with the run-artifact binding (S1).
  - A cut's versions survive a reload, and **Make this the working version** restores a cut through interactive's
    `POST /api/demo/restore` (wicked-interactive with cut history), never the page fork. Undo uses the same restore.
  - A cut exports as a video, a GIF or a poster.
  - The Video plugin's line and the Demo video job say "captions": the engine makes no voice-over.
  - Under 600 px the video's full screen is one column: the player first, the chapters below.
- **Redo the QE check (e2e-1105 F23; wicked-core#1312; pins wicked-crew-api-types 0.195.0).** When the isolated QE reviewer gave
  no verdict on the work (it couldn't run its checks, no reviewer could run, or no verdict could be bound), the gate
  row now leads with **Redo the QE check** (`retry_qe`), suggested. The QE step runs again from fresh evidence with a
  new reviewer session. It is not a verdict: only that reviewer's pass counts. The row offers it only where the
  engine's prompt names it, and the engine drops it after 2 redos on the same work. The headline names what the
  reviewer couldn't run ("The QE reviewer couldn't run its checks (no macOS sandbox tool on the seat), so nothing was
  judged. Redo the QE check?"). A binding failure, where no reviewer ran, now reads "The QE check's evidence could not
  be found. Run the QE check again?" instead of "didn't record a verdict". **Approve as your own judgment** stays its
  own labelled choice; an INCONCLUSIVE gate never labels that approve as a retry.

### Fixed

- **A published app's check renders again (CJ2).** The standalone Apps fixture used by the publish check shipped
  React's unreplaced `process.env.NODE_ENV` read, so the check page threw "process is not defined" and reported
  `render_unavailable`. Every editor, run-plugin and standalone Apps script is now built with `NODE_ENV` set to
  `production`, and a test fails if any of them still reads `process`.
- **A full command typed exactly wins the `/` list highlight (e2e-1105 CJ9).** "/plugin phase" typed so the list
  read it as free words ("Matches") kept "/plugin" (Studio plugin) highlighted, so Enter picked the editor plugin and
  left "plugin phase" behind as the job's words. The row a full command names exactly (read as the parser reads it,
  however it is spaced) now leads the list, and its pick keeps no words.
- **A helper on the container floor is not "Not installed" because this computer lacks its program (first-run).**
  With no `claude` on this computer's PATH, every helper read "Not installed" and "Sign in Claude Code" opened "Claude
  Code isn't installed on this computer" with no Sign in button, although the seat runs from its image and claude signs
  in through a login container. "Not installed" now means the helper can't be used on the floor that runs it: the
  engine found it missing at run time, or this computer lacks it on the host floor, or on the container floor for a
  helper whose sign-in runs here (crew's `sign_in_on: 'host'`: codex, pi, opencode) and that isn't signed in yet.
  The setup guide offers "Fix" (not "Sign in") for such a helper. Its step 4, "Start the container runtime", reads the
  runtime the way the Helpers rows do: done once a container helper's sign-in check answered, and "Docker isn't running:
  start it" while the rows say so. It used to read only a seat-image probe that times out on a loaded host, so it said
  "Not checked yet." with Docker up or down and the guide could never finish (first-run N3).
- **A broken warning can be skipped with a reason (e2e-1105 CJ9).** A gate held on a broken steering rule offered
  only Send back, Re-check, Retry with a note and Stop, so a warning that cannot be met (a pull request with no issue
  to name) stranded the run at delivery. When the engine marks a broken row `waivable` (a rule of severity warn or
  info; core-ts 0.15.34), the gate offers "Skip <rule>" with your written reason beside "Re-check the rules"; the
  skip is labelled on the run, the gate and the delivery. A broken error or critical rule, or a row from an older
  engine, still gets only the re-check (fail-closed). The reason box asks "Why this rule doesn't apply to this job…", and
  "Every other reason this step was stopped still stands" shows only when another reason is really open.
- **A pull request link names its repository (CJ13).** `/review-change https://github.com/<owner>/<repo>/pull/9` from a
  new chat opens on that repository instead of asking "Which repository?". A pull request, tree, blob, commit or clone
  link, or a repository link on a known git host, names its repository whatever its name; other links and a bare
  `owner/repo` path name nothing.
- **A new user is told what is missing and what to do (first run, #1051).** With no helper signed in, chat says so in
  one plain line with a "Sign one in" link, and the reasons per helper sit under a disclosure; a sign-in that fails
  says why, once; setup checks stay live; the Document form, New job and the sidebar say one thing at a time;
  estate's indexing output reads as a plain summary; "helper" is the one word for an agent; and a home path in health
  text is masked even behind `unix://`.
- **A refused Go again says why (F43, #1043).** An interrupted job whose helper can no longer work shows "Not
  started:" with crew's reason instead of "Interrupted", and Not now ends it, so it is never a dead end.
- **Re-enter or replace a saved source's token (#1011).** A Jira, GitHub or database source whose credential is kept in
  its own keychain entry shows the field again when that entry is missing, offers "Replace token" when it is set,
  saves it and tests the connection.
- **The Learn "linked issue" starter applies only when a pull request resolves an issue (#1017, F21).** An adopted copy
  of the old text shows "This starter changed" with both texts and an Update.
- **A waiting run's plan card shows right after a reload (#1022, F31)**, not after every parked run was read.
- **What a run made shows in its thread, filed or Unfiled (plugins S1, G1; DES-CHAT-ARTIFACTS-001 §7 slice A4).** A
  document made by an Unfiled chat or run (crew's `default` mount) now renders in the thread. A run's documents are
  the ones crew's `artifact_ref` names, crew's index binds to the run (`runs`), or, with no ref, its seam write root
  names (a draft root exactly). A run that can have made none reads no document list, so no Unfiled bridge starts for
  it. A chat proposal's card now has its run's artifacts right under it (the run's own block leaves them out, so each
  card shows once); an older attempt at the same document says why it didn't land.
- **No home folder prints anywhere in Studio (e2e-1105, privacy).** A path under the home directory reads `~/…` in
  the thread (a run's first message, a step's output, every reply drawn as Markdown, the title) and on every surface
  that already did so by default. "Show technical details" no longer shows the full path: a screen share with it on
  printed the account name. A file link still opens by its real path.
- **An edit the document engine refuses says so, and why.** A page edit wicked-interactive refuses (for example, one
  that would remove parts nested inside it) now reads "Not changed: the page refused this edit: it would remove 2
  parts nested inside what you edited", at once, instead of timing out.
- **An answered chat no longer reads "Waiting" with a red Stop run.** A chat whose ask is parked at its turn reads
  "Answered", and there is nothing to stop.
- **Run insights never say "$0.16, up from $0.16".** When a change rounds away, the line says "About the same as
  before ($0.16)".
- **A program's path is never shown as a helper.** A step crew runs on a binary (a node path) is crew's own step: it is
  not listed among the helpers, in the run's agents or in the receipt's "built by".
- **The app's chat answers a rules hold in place (F22).** When an app turn's review is held on steering rules no judge
  ruled on (unchecked, waived by instruction or disputed: "the work was not rejected"), the chat shows the run page's own
  gate row under the turn's steps, with Re-check the rules and Confirm or skip, and the held review reads as waiting on
  you, not failed. The chat first reads the run's recorded trail for that gate, so a live buffer that missed or outlived
  an attempt never offers a stale answer; any other gate keeps See the job. Not inside another page. The page says the
  same thing everywhere, from one reading (`useTurnRulesHold`): the busy line reads "Waiting on you: a rule needs your
  call", the app page's "Needs you" strip counts the hold ("1 waiting", answer it in the chat), and a rules hold's gate
  heading names the rule ("The rule learn-accessible needs your call before this step can go on"; a count for several)
  instead of "The step was escalated". The gate headline and the prompt-only surfaces (the gate toast, the Desk, the
  dock) use the same words, so the run page says it too. Needs crew with the
  matching fix (wicked-crew#1385: a held turn is no longer cancelled); on an older crew the turn ends refused as before.

### Removed

- Studio's own guess of a workflow from a launch's words (`detectWorkflow`): reading what words ask for is crew's.

## [0.15.0] — 2026-11-05

A feature release for crew 0.17.0: Apps by chat (K5) on the data sources sheet and panel (K3), Ask a question of a
source, the Agents box and the Knowledge map, project-management trackers (PM-1), dashboards on the Report, the plan
gate's note, the `/` menu matching New job, and the redesigned Repositories pages. Pins wicked-crew-api-types
0.186.0.

### Added
- **Every steering rule a job is checked against shows on the run, the gate and the delivery (DES-RULE-CHECK-001
  S4; crew api-types 0.190.0, core-ts 0.15.28).** The receipt says "N rules checked: K kept, B broken, X not
  applicable", with each rule's verdict and its evidence. A gate card held because a rule was not checked says so
  under its question and offers Re-check the rules or Skip with a reason (crew's `retry_rules` / `skip_rules`, sent
  only on your click). A rule about the delivery (the pull request text) shows as deferred to the deliver step until
  that step's verdict replaces it. The starter rules carry their engine checks.
- **New-app and Report suggestions built on the project's knowledge (DES-KNOWLEDGE-DATA-001 §9.1; crew
  api-types 0.189.0).** Make a new app and Report's Build a dashboard read the chosen project's knowledge summary
  (crew's `GET /knowledge/summary`) and offer apps built on what it knows: its described sources' tables, shapes and
  joins, its steering rules by type, what it remembers, a knowledge search. Each suggestion is a fixed sentence used
  only for its own project and filled only with names crew listed; on a crew without the summary the data
  suggestions stay as they were. The app chat offers one knowledge addition, and an app card's line reads "this
  project's knowledge" for an app built on it.

- **Repositories: a table of columns, and a repository's page with a header and six tabs (#998, operator
  2026-11-05).** `/repos` lists one row per repository (language · branch, Projects, Code map, Trackers, Last
  activity, and the next step), each a link to its page; Projects and Trackers come from crew's tracker links and are
  hidden on a crew without them. A repository's page has the project page's header and tabs: Overview, Knowledge,
  Jobs, History, Trackers (with tracker links only) and Settings, each its own address (`?tab=`). What blocks the code
  map is said above the tabs. On a phone each row stacks into one line.
- **Data sources: Test connection, and "Ask a question of this data" (#960; crew wicked-crew#1305, api-types
  0.179.0).** Every saved SQL or GraphQL source's sheet has Test connection (connected and described in N ms, TLS,
  read only or what the login can change, the read check), and the data panel's source rows get a menu: Test
  connection, Ask a question (SQL), Open the source. Ask: one agent drafts one read query from the structure only,
  crew checks it, and nothing runs until you click Run, which is live only for the exact text crew checked. Results
  (at most 50 rows, 1 MB) are shown to you only.
- **Apps are chat-first (DES-APPS-001 K5, #968; crew api-types 0.185.0).** Every app page has its chat beside the app
  (Preview and Edit), in one side panel with two tabs, Chat (the default) and Properties: selecting a tile in Edit
  opens Properties for it, switching back keeps the thread and the draft, and the panel folds to a rail with busy and
  unread dots (remembered; a bottom sheet on a phone). The thread is crew's turn log, so a reload and a second tab
  read the same thing. A message is one `apps-turn` run on the app's head; the reply shows the run's steps, its live
  activity and any question it asks, then the change line (`v4 · Added 1 chart and 1 query · reviewed by Codex`)
  with Undo and the job, or why nothing landed in crew's words. On `/apps`, Make a new app by chat: crew adds the app
  and the message is its first turn. Each dashboard card shows its first page's headline numbers live, only while
  the card is on screen and the tab visible (every 30 s, or the app's faster refresh, never under 10 s; at most 3
  reads at once). A framed studio changes nothing from the chat or the dashboard.
- **The plan gate takes a note (studio#992; crew#1139, wire core#1270 + crew#1350).** On a daemon whose
  `GET /health.capabilities.planGateNote` is true, a reply typed in the reply box under an open plan card is the
  approval's note: the box reads "Type a note to approve the plan with…", the switch says "Replies to this decision
  (Approve plan with your note)", and Send approves the plan (with your edited steps, if any) carrying the note as
  `amend`, through the same 10 s undo window. crew lands it on the plan's first creator step. The card keeps its quick
  replies (Approve plan / Change something / Not now / Don't start); picking Don't start, which has its own reason box,
  stands the note down. Without the capability nothing changes: the box asks a separate question and Approve sends no
  note.
- **Project-management trackers linked to projects and repositories (DES-PM-001 PM-1; crew api-types 0.187.0, mirrored
  until it is published).** Shown only on a crew that says it serves tracker links (`capabilities.trackerLinks`).
  Data sources gains **Jira** and **GitHub Issues**: the vendor's own MCP server and a token typed once (sent with the
  test only, then kept in the keychain by the save), the advice on restricting the token, each tool crew found reviewed
  for agents (**Reviewed**: bound to the linked trackers; **Not for agents**: crew can't bind it; **Asks you**: a write,
  only through an action the deliver gate asks about), Test connection's reach (the sites or repositories the token
  reaches, no issue read) and the Agents switches in PM words. These two sheets are hand-built until the generated
  connection surface replaces them. A project's Repositories tab gains **Linked trackers**: the trackers linked to it,
  each with Remove (a removal shows once crew's links say so); those that reach it through its repositories,
  read-only; the scope rule; and, where a tool's Agents switches keep the project out, a line that opens its Agents
  box. **Link a tracker** picks the tool and site and searches the projects it lists live. A repository's page gains
  the same card, with the projects a link there reaches; a project's own links never travel through a repository. A
  job's Run tab and a project chat show **Trackers this job (chat) can read**: crew's tracker set, each labelled with
  where it came from, and what is linked but not included. The launch composer gains **From an issue** (the set's issues
  grouped by tracker), sends the project with the linked-issues preview, and asks which tracker an ambiguous key means.
  The Knowledge map draws trackers, projects and the trail (`tracked_in`, `addresses`, `closes`).
- **Dashboards on the Report, and Show on Report (DES-REPORT-DASHBOARDS-001 rev 4, slice 1; no crew change).** Each
  app has a **Show on Report** switch, in its Properties (an **App** group whenever no component is selected, in Preview
  and Edit, and now on every crew app's page even where crew runs no app chat) and in its Apps card's new **⋯** menu.
  Report shows only the switched-on apps, as their Apps cards with live headline numbers (**Your dashboards**, right
  after the headline numbers): on the app's own project's Report and on Insight → Report, at most 4 across the daemon,
  with Open and **Unpin**, a gone app with Remove, and **Choose what shows here** (the Apps page, filtered to the project
  with `?project=`). One scheduler serves every card there (reads only while a card is on screen and the tab visible,
  at most 3 at once, cards 400 ms apart), and a read crew refuses also drops the card's picture. The list is the
  studio-owned settings key `studio.report` (`{shown: [slug…]}`), changed only by one serialized writer that computes
  each change when its turn comes, re-checks the cap there, judges crew's echoed value, writes nothing before a good
  read or from a framed studio, and goes read-only after a 403 ("Only an admin can change what shows on Report on
  this crew"). Report's header gains **Build a dashboard** (shown only when crew runs app turns and queries and the
  App editor is installed): the K5 composer in a sheet, seeded with Report's period and the names of the data sources
  the project's agents can see; the new app starts on Report, opens once that is confirmed, and its crumb leads back
  ("Report /", with the origin checked against stored, active projects). Report's chat never reads the dashboards
  (`data-page-chat-skip`).
- **Understand's Knowledge map, the data-shape review, and Profile on a source sheet (DES-KNOWLEDGE-DATA-001 §10, §19
  B4; crew api-types 0.186.0, mirrored locally with PM-1's 0.187.0 fields).** Understand gains a **Knowledge map** beside the
  repositories' code and requirements graphs (`/understand?view=knowledge`): the data shapes waiting for review on top
  (the one proposal review, kind `knowledge`: the table, its value-free summary, what it joins and which code describes
  it, Approve or Reject), and below it the map crew answers (`GET /knowledge/map`): data sources and their tables,
  repositories and their code, and the APPROVED shapes, with `joins`, `describes` and `governed_by` drawn with their
  names and line styles (never colour alone) and listed in words beside the drawing. A pending or declined shape is
  never drawn. A saved Postgres source's sheet gains **Data shapes**: **Profile this source** asks crew for a
  value-free profile (`POST /sources/:name/profile`: counts in bands, never a value), says what it found and how many
  shapes wait for review, and links to the review. Needs-you routes a data-shape proposal to the Knowledge map.
- **The Agents box on a data source, and what a job's agents read (DES-KNOWLEDGE-DATA-001 §7.1, §7.9, §19 B5; crew
  api-types 0.183.0/0.184.0).** A saved SQL source's sheet has an Agents box: **Agents can see this structure** (on),
  **Agents can query this source** (off; Postgres only, the one dialect crew's data gate reads rows from; it says that
  rows go to the agent's model provider, and turning it on takes a second click on a confirmation), and the projects
  whose agents may use it (none until you tick one, at most 64, or "Every project on this daemon"). The box writes only
  from its own click handlers, through crew's human-only `PUT /sources/:name/agents`, and shows crew's answer, never a
  guess. crew's named refusals read as plain words and say "Nothing changed" (a 403: only a person signed in as an
  operator can change it; a 409: turn "see" on first); an answer that may have landed (a gateway timeout, no answer)
  says so instead. A late answer never undoes a newer switch: per source, only the newest write's answer is applied,
  and every write that settles has the Sources page that is open now read crew's switches again (a sheet opened as new
  and saved follows them too); if that read fails, the box says its switches may be out of date and holds them until
  crew answers (Read again), and "What agents see" claims nothing meanwhile. Below the switches, the source's recent agent queries (time, job link, seat, rows or
  the refusal; never the SQL); a record studio can't read whole says so rather than showing a shorter one. The box is
  hidden when crew sends no `agents` field (an older crew; "What agents see" keeps its words) or one crew could not
  have sent (then "What agents see" says it is not known), and on GraphQL sources,
  which crew's switches route doesn't take. A job's gate cards and its delivery say which sources its agents read
  ("Agents read data: support-pg · 3 queries · 12 rows"), or "not known" when crew's record (or its answer) could not
  be read, never "none". The shapes are mirrored in `src/api/sourceAgents-wire.ts` until studio pins api-types 0.184.0
  or later.
- **The sidebar folds (operator, 2026-11-04).** Every heading (Work, Insight, Govern, Recent) is a disclosure button
  with a turning chevron and an icon that opens its home page (Work: Projects, Insight: Report, Govern: Steering).
  What is open is this browser's, from the last session (`studio.sidebar.v1`); with nothing saved, or nothing
  readable, Work is open and the rest shut. The heading that holds the page on screen is marked, and opens for that
  view only (not saved) when it is shut. A control beside the wordmark folds the rail to 56 px of icons, remembered
  the same way: each heading's icon opens its home page (Recent's unfolds the rail with Recent open), the brand and
  the expand control unfold it, and Nerve Center keeps its state's fill and says its state in its name. Phones keep
  the drawer. Learn moved to the foot, above Build & settings, for good, without its "Start here" mark: Home does
  the first run.
- **Understand reads like a chat (operator, round 10).** The page fills the Desk's height: the thread and its
  composer share one centred 760 px column, the composer pinned at the bottom (mic and Ask, as before), and the
  thread scrolls, not the document. A right sidebar holds Recent answers (crew's chat history merged with this
  browser's; the open one marked; each reopens in place), links to the code graph and the requirements graph of the
  repositories the open conversation asked about (all of them when none was chosen), and More (Compare side by
  side, Coverage), which take the main column with a way back. Under 1024 px the sidebar is a drawer behind the
  header's button. A follow-up keeps its conversation's repositories; a new question takes the ones its chat chose.
- **Repositories say what we know about each one (round 10).** Each row carries five small marks, each a link to
  the thing itself: Code graph (its size and age, the engine's findings first), Requirements (the real share against
  the minimum as a meter), Requirements graph (its build, domains, and whether it is behind), Domain runs and Other
  runs (the newest one linked). A repository's page shows the same marks as a "What we know" band. Reads are lazy
  (at most three at once, kept for a minute, timed out after 20 s), and a read that failed says unknown, never
  none. Every value is one crew already serves.
- **New job opens on a workflow catalog (round 11).** Search sits on top: titles, what you get, tags and synonyms,
  so a sentence ("write docs for the auth service") ranks the right workflow. Category chips with counts, and
  Filters (needs a repository / works without one, Show coming soon), narrow it. Best fit for the words New job was
  opened with comes first, then Your top (what you start most, recent first; hidden until you have launched
  something), then a section per category. A coming-soon or unavailable workflow is shown with its tag, never
  offered. **Talk it through first** opens the chat. The next step says what the workflow gives and needs, lists
  its inputs, and asks for a repository only when the workflow needs one; no repository means no pull request
  offer. Studio reads crew's `GET /workflows/catalog`; on an older crew it builds the list from `GET /workflows`
  and the presets (uncategorised, still searchable, no Your top). The data builder's coming-soon card is
  **Apps** ("Apps: a live app or dashboard over your APIs and databases", where studio says it itself).
- **The chat sees the artifact you have open (DES-CHAT-ARTIFACTS-001 A1, `capabilities.chatArtifacts.context`).**
  A chat message carries the artifact on the surface it was sent from (its chip, else the card in full screen, a
  pane, Made, or the composer's newest card), at the version shown once the editor's writes in flight have
  settled, with the parts you selected; the page summary rides as context instead of inside your words. An older
  crew is sent exactly what it was sent before. **Ask about this** on a document now works everywhere: a composer
  on screen gets the artifact's chip; else the chat the document was made in, if it is open; else a new chat
  beside it in the document's project.
- **A chat's proposal is a card in the thread; only your click answers it (A2,
  `capabilities.chatArtifacts.proposals`).** Crew's facts are lines on the card (what and the outcome, its sources
  with any struck one and why, the helpers, time and cost, what stops it, where it is filed). Make it (or Make the
  change, or Preview) is preselected but never focused, so Enter in the composer still sends; Make it and Not now
  answer crew (`POST /chats/:id/proposals/:pid`). A newer proposal replaces the open one; answered and replaced
  cards fold to one line, and an ended chat's cards come from its kept history. A Go that was interrupted keeps
  its facts and offers **Go again** (and, on a create card, **Change helpers**, since a helper may have signed out).
- **Change something on a create card opens New document answering the proposal (A3,
  `capabilities.chatArtifacts.create`).** The form is filled with crew's resolution: the title, what it is about,
  the sources as chips (a struck one with crew's reason), the repositories and two helpers. Make it answers the
  proposal with only what changed and never creates a document itself. A refusal is shown in crew's words: in the
  form while the proposal is still open, else under the card. Under the test configuration, the "starts nothing" notice follows `capabilities.chatArtifacts.stubOps`.
- **Apps: the `wicked-apps` runtime and the app host (DES-APPS-001 slice K4).** A first-party editor plugin of kind
  `app` interprets an app's spec (pages of tables, charts, KPIs, text, filters, forms, buttons, images and links on a
  12-column grid) and nothing else: no agent code runs, every value renders as text, and it styles itself only through
  its one stylesheet's CSSOM (no `style` attribute anywhere). **Preview** is the app as a viewer gets it; **Edit** has
  a palette, drag to move, a corner to resize and a Properties panel, and each gesture is one spec op on the version
  shown. The host applies the ops to its own copy of the spec, lands an edit burst (1 s) as ONE version through
  crew's `POST /apps/:app/edits` with its base, and moves Undo and Redo on crew's pointer, so tabs agree. Live rows
  (`data.query`) and actions (`data.action`) go through one data seam: crew's routes once `capabilities.apps.query` /
  `.actions` say crew runs them, sample rows and a sample card until then. Before an action runs, studio draws the
  card outside the app (the operation, every value and where it comes from, the request as sent) and runs it only on
  the person's Run there; a framed studio refuses every action. A link opens only an https host the app lists, after
  studio shows the whole address. It opens from Settings → Developer → Editor plugins → "Try it on a sample app".
  Its data permissions are the app host's own: crew's registry does not list them yet.
- **Apps under Work, a dashboard of apps, inline edits and Share (DES-APPS-001 slice K4, operator 2026-11-03).**
  - **Apps** sits under Work between Jobs and Repositories. `/apps` is a dashboard of the apps: one card each, with a
    small read-only preview of its first page drawn by the runtime, its headline numbers, its version and receipt, when
    it last changed and the sources it reads. Studio lists crew's apps when crew reports the apps capability, and the
    two sample apps (marked as samples, with sample numbers) until then. Drawing a card never starts a source read: with
    crew's apps a card shows no numbers until the app is opened. Every app crew lists gets a card. The first 24 get a
    preview, and a card whose details can't be read says so. A daemon that doesn't answer shows an error with Try
    again, never the samples. A card opens `/apps/<slug>` in Preview; its Edit link opens `?mode=edit`.
  - **Inline edits:** in Edit, double-click (or double-tap) a chart or table title, a KPI label, a Text's words, or a
    Button's, Link's or Filter's label to change it in place. Enter or leaving the field keeps the change, and Escape
    drops it. Each change is one spec op, and it lands in a version with the rest of its edit burst, as every other
    edit does. The field stays open while the person's own changes land, and closes with nothing sent if another tab
    changes those words first. Properties stays for the rest. The header says "Changes save as you make them · Undo
    to go back".
  - **Share** in the app header and on each card. If crew reports a published copy (`AppDetail.published`, the record
    K6 proposed), the sheet gives its link and its embed snippet, each with Copy, plus who can open it and the version
    published and when. Until then it says plainly that others need a published copy, which Publish will build. The
    Publish button is disabled ("Coming with Publish"), and the only link offered is this studio's own address,
    labelled as such.
  - **Edits from the frame:** the 1.5 s after focus leaves an app's frame counts only from the last moment the frame
    held both focus and the person's activation, so a click on studio's chrome after an idle frame grants it nothing.
- **Data sources: the source sheet, the data panel and row-write grants (DES-APPS-001 K3, #956; crew api-types
  0.175.0).** Add a data source: kind, connection, a secret field whose value never reaches React state or the DOM
  (only the preview request carries it, and it clears after Save), TLS, address confirmation, Test (crew's
  describe, named before it is sent, sent once), the privilege report, what agents see, and Allow writes (off by
  default, human only, confirmed both ways). The data panel lists sources and their tables; a row write is declared
  from a table's menu and is granted only after Allow writes, crew's table safety check and the missing GRANTs.
  `/sources` (Data sources) is in the sidebar's Work group when crew advertises it, in Build & settings and in the
  command palette; an older crew's page says it doesn't support data sources yet.

### Changed

- **The type and the marks (fonts-v3, the operator's pick 2026-11-02).** The text face is Wicked Sans A, an OFL cut
  of Inter (same family name and weights; its licence ships as `dist/fonts/LICENSE-WickedSans.txt`). The rail's
  wordmark and the phone top bar show the Wicked Studio lockup, the Shoreline mark beside the Wave W lettering, in
  place of the yellow dot and the serif name. A custom site name sits beside the Shoreline mark, and a custom logo
  beside the lettering. The favicon is the Shoreline mark. The design package is re-vendored from wicked-web
  1706c6d; its tokens are unchanged.
- **Memory, Steer and Jobs lists (operator 2026-11-01).**
  - **Memory:** the header's Review proposals and Add a memory buttons are gone. Pills over the list, like Steer's,
    switch between Active, Proposed (N) and Not accepted. Add a memory is the first item in the header's ⋯ menu.
  - **Steer:** the header's Add a rule button is gone; Add a rule is the first item in the ⋯ menu (disabled until the
    rules have loaded). The pills gain Not accepted. The pills (here and on Memory) are one tab stop; the arrow keys
    move between them.
  - **Not accepted** lists every rejected proposal the store kept. Estate marks a rejected proposal `rejected` and
    never deletes it, and crew's `GET /proposals` returns it. Nothing is hidden, because the wire doesn't record who
    rejected a proposal or why (wicked-crew#1261 asks crew to record it). Two kinds of row say what the record shows:
    - an original that an accepted memory edit names: "named as the original of an accepted edit" (crew rejects the
      original when you accept an edit);
    - an edited copy: crew also rejects a copy itself when approving it failed.

    The list is read-only, because crew can't reopen a rejected proposal. `?view=not-accepted` opens it on either
    page, and Steer's Proposed pill opens `/steering/proposals`; on a project's Steer tab the pills stay in the
    project. No crew change is needed.
  - **Jobs:** each row's line starts with the job's project, or "No project" for an unfiled job. A project picker in
    the list head (All projects / each project / No project, with counts for the list as shown) replaces the
    Project select that was hidden under Search and filter.

### Fixed

- **The rail's list fade keeps one ResizeObserver per list (studio#970, #971).** It made a new observer on every
  change of its rows, headings, fold or page, and WebKit now and then reported "ResizeObserver loop completed with
  undelivered notifications" on the desk app page. The list now gets one observer when it attaches.
- **Nerve Center keeps yellow for a fix you can make (operator, 2026-11-05).** A CLI nobody set up no longer makes
  anything yellow. The CLIs chip still counts it ("4/5 signed in") but turns yellow only for crew's seat items, or
  when fewer than two agents are signed in. It stays grey while a sign-in check has not answered. A signed-out
  helper that nothing needs reads "Not set up · Optional" when crew counted no work for it this week, and "Signed out ·
  Optional" otherwise. It no longer counts toward "N things need a look". The Helpers section adds one quiet line ("Not set up: OpenCode —
  optional"), and a green rail tile carries the same note in its tooltip. A seat that a job's item names, such as
  the reviewer a held job waits on, is never called optional: its tile is amber and counted. Yellow stays for crew's `cli:one-reviewer` item, whose
  tile words are "sign in a second agent", and for `cli:out:<seat>`, a signed-out seat with a job's work on it,
  whose helper tile reads "Signed out · A job needs it".
- **On a phone, the run page's jump-to-latest button no longer floats over the job's title.** With the decision
  sheet unfolded, the thread keeps almost no room, and the round "↓" button at its foot sat over the title (rig shot
  `gate-data-use-dark-390`). The unfolded sheet now hides the button. Folding the sheet brings it back, and the desk
  is unchanged. Checked by `tests/jumpLatestUnderSheet.css.test.ts` and the `phone-unfolded-no-jump-over-title` step
  of `e2e/desk_run_header_test.py`.
- **The Jira and GitHub Issues sheets say what crew said when a saved source's test fails, and group the tools by
  why (pm-real-jira).** A saved source whose Test connection fails no longer reads "Not connected": the sheet says the
  source is saved with its token, that only the test failed, and quotes crew's own message with its code and cause
  (for example the HTTP status and the scopes Atlassian says the token lacks). The tool list is grouped, each group
  with one line: Agents can use (limited to your linked projects; Jira's account details included), Writes (you
  confirm each one at delivery), and Not for agents by reason: can't be limited to your linked projects, not part of
  trackers (Confluence), not part of trackers (Teamwork Graph, people and Loom). Notes for crew's new bindings
  (`listJiraIssueComments`, `atlassianUserInfo`, `getAccessibleAtlassianResources`).
- **A workflow starts in the chat, not in a modal; Apps is a new app by chat; Add a repository on the project page
  (operator 2026-11-04 on the test rig: "clicking on a workflow opens a modal rather than starting an inline chat",
  "are apps showing as coming soon (in chat)", "don't I see a way to onboard a repo anymore").** A `/` pick of a
  workflow (or `/workflow-<key>` typed whole) puts its card on the chat's composer: the box asks the card's question,
  a row under it says what Enter starts and asks inline for what it still needs (a repository, a project, the
  reduced-assurance opt-in with one helper) as one-click choices, and Enter launches into this chat, where the plan,
  gates and progress follow. Every job started this way stops at its plan (`humanConfirm` before step 1 and, on a
  daemon with power mode, `power: false`). New job's card click does the same in the chat it was opened from, else in
  a new chat; Demo video and Draft epics keep their steps in New job. Crew's two new launch kinds (crew#1349,
  api-types 0.187.0): `app` (Apps: a new app by chat, the Apps page's own path) and `repo` (Add a repository: the
  register form, which onboards). A project's Repositories tab and its home page gain **Add a repository** (the
  register form in that project); the Repositories page's button says "Add a repository".
- **A run nothing is working on says so on the run page and the repositories too (crew#1042).** A live run a
  Needs-you row holds (an orphan the daemon restart left, a stall, an open question) read as waiting on you on the
  Desk only (studio#805): the run page said "Build is running" with a "now" badge on the chain ("Build: working,
  now"), and Repositories and a repository's page said "1 working" and "Working now". The held set is now one shared
  store (operator ruling 2026-10-18: studio-only, no crew field) that App fills from the Needs-you rows and that
  `isHeldRun` reads by run id, so every surface agrees: the run page's status line reads "Waiting on you — see Needs
  you" and its chain marks the step "waiting on you"; the repositories fold a held run as waiting, not working now,
  and count it with the gates. The wire status is untouched: gate logic and actions still read the daemon's word.
- **The `/` menu in a chat box lists what New job lists (operator 2026-11-04: "the slash commands in the chatbox
  don't match the list of workflows when I see the new job modal").** A composer's `/` menu now reads New job's catalog
  (crew's `GET /workflows/catalog`, with studio's own Demo video and Draft epics; an older daemon's list is still
  today's): the same entries under the same titles and categories, "Your top" first, each entry once, so Document,
  Presentation, Interactive document, Start a chat, Demo video and Draft epics are offered there too, and a workflow the
  catalog leaves out (`distill-learnings`, which crew runs by itself after each run) is not. A row is the card's title
  and outcome; one that is coming soon or not available is shown dimmed with why, and never started. The rows hold
  still while the menu is open, and `/workflow-<key>` typed whole leads with that workflow. Picking a row starts what
  New job's card starts, through one shared handler: a workflow, Demo video or Draft epics opens New job on that card
  with the rest of the line as its words; a document opens New document in the card's format with the words as its
  brief (New job's own Document cards now carry their words there too); Start a chat opens a new chat with them.
  `/workflow-<key>` typed by hand still names a workflow. A catalog that cannot be read says so ("Couldn't read the
  workflows") and lists nothing in its place; one that lists nothing says "This daemon lists no workflows." in New job
  and the menu alike (studio's own Demo video and Draft epics no longer stand in for an empty catalog). The launch
  form's problem box lists the same catalog's workflows.
- **The chat window: each reply sits under its own question, and nothing is drawn over an answer (knowledge journey
  2026-11-04).** A follow-up in the system chat was drawn after the chat's block while its reply streamed into the
  block above it, so the second question seemed to have no answer; a follow-up now joins its chat's block in every
  chat. The window also drew the narrow dock's boxed block, a "chat session" seat-chip header over a 288 px scroller
  pinned to its end, so a long answer's first lines sat clipped under the header. It now flows like a page chat (no
  seat header, no inner scroller; the window follows the end as an answer arrives), as the system-chat mockup draws
  it. A question stays above a reply that streamed in before its send was acknowledged, a failed follow-up and its
  error stay under it (before a retry), and a follow-up sent while a past chat's history loads comes after that
  history.
- **Understand's review labels each knowledge proposal by what it is, and Approve lands on its own card.** Every
  `knowledge` proposal said "Data shape", though most were notes agents filed about a repository. Only one that links
  something (`relate`/`relate_code`, what crew's map draws) is a **Data shape**; any other is a **Knowledge note**,
  whose card no longer says the map draws it, and the section is **Knowledge to review**. In a long review, Chromium's
  scroll anchoring moved the list two to five cards under the pointer when something else on the page changed, so an
  Approve could land on another card's; review cards are never scroll anchors now (every review list shares them: a
  card decided above the view no longer holds the view still).
- **An Apps line chart draws lines, not filled shapes (studio#963).** In the wicked-apps runtime's stylesheet each
  `.wk-series-N` rule sets `fill` and `stroke`, and it came after `.wk-stroke { fill: none }` with the same specificity,
  so a line series filled the shape between its points and its first point in the series colour (the Escalations
  sample's "SLA breaches per week" and every real line chart), the line over an area filled the area in solid colour,
  and an area gained an outline. The role rules are now scoped to the chart and placed after the palette. Checked in
  the runtime test (computed `fill: none` / `stroke: none`) and in the apps runtime journey on every engine, which also
  reads each chart's screenshot: the series colour covers about 0.6% of it (25-35% before the fix).
- **Document, deck, page and video runs (round 12, from a rig pass over each).**
  - A gate never offers a reviewer the engine refuses: the choices read crew's refused set
    (`WorkUnit.reassign_refused`), so "Approve and retry with <seat>" is never a 409.
  - The decision dock's reply box stands down while a card asks for its own words, or while another choice that
    takes a note (Retry with a note, Stop) is picked; before, it still posted a Send back.
  - A chat message refused because a turn is still running keeps its words in the box, and Send waits until the
    turn has closed. Nothing is sent on your behalf.
  - Every editor that declares a kind is an **Open with** choice on the artifact host, remembered per kind; an
    editor that cannot save says it only views. A pending permission is said in words ("asks to load images and
    fonts from the internet", not `network.media`).
  - Voice uses one running rule (working, quiet, stalled) for the Running jobs widget and the narration, and never
    shows the engine's synthetic step id. Made no longer lists a run's working document.
  - A live run whose elicitation read answered none is not read again until its status changes; every live run is
    read again after a reconnect, and a stale read records nothing.
- **The page and deck editors' nested frames cannot use WebRTC (F3; pairs with wicked-crew#1269, in crew 0.16.13).**
  The page editor (Document, Page) and the deck's slide frame show agent-authored HTML in a nested
  `sandbox="allow-scripts"` frame, whose inherited `connect-src 'none'` no browser applies to WebRTC. The last step
  before that frame's `srcdoc` (`guardNestedHtml`, `src/plugins/_shared/nestedGuard.ts`) now puts crew's WebRTC
  prelude first in every inline script and a Content-Security-Policy first in `<head>` whose `script-src` is exactly
  those scripts' hashes, with `frame-src`, `child-src` and `worker-src` `'none'`. `javascript:` URLs, inline handlers
  and new script text are refused. Thumbnails stay `sandbox=""`.

## [0.14.1] — 2026-11-03

A patch release for the package's own words: no UI or behaviour change since 0.14.0.

### Changed

- **Studio says it is the ADE (#952).** The README's lead line and the npm package description now read "The ADE
  (agentic development environment) for running a team of coding agents" where they said "The IDE".

## [0.14.0] — 2026-11-02

A minor release: UI v3 (#937), the studio the operator signed off on 2026-11-01, with release fix rounds 9b, 9c and 9d. It brings the Wicked Dark, Wicked Light and Ambient themes, Wicked Sans v2 on one strict type scale, a chat on every page, voice, power mode on the job page, guided asks, Learn and Memory, and the requirements view with real-requirements coverage and not-counted rows. Also: every message in a job's thread says when it was said (#929), and run plugins with the working document in the Phase report (#927, #928). The `wicked-crew-api-types` pin stays at 0.128.0; newer crew wire shapes are mirrored in `src/api/*` and read tolerantly, so an older crew degrades rather than breaks.

### Added

- **Voice: "show me this job", then "tell it …"** (lane voice-jobs, on voice mode phase 1). On the voice dashboard:
  - **Which job.** "Show me this job" is the job in view, else the run page voice was opened from, else the only
    running one. A name ("the webhook retries job") is fuzzy-matched against running and recent jobs (title words,
    plurals, a prefix, one letter off). Several close matches ask which with a guided choose-one ("the second one",
    a name, or a tap). "Show me the other one" swaps; "close it" closes; "pin it" keeps it there when another job
    needs you, and across voice sessions. A decision arriving brings its job into view unless another is pinned.
  - **The live tile.** A large tile beside the transcript (a short one above it on a phone): the job's state, phase,
    rigor (power mode), its newest repository checks, the newest line it said, a decision waiting, and the run page's
    own live activity (tool calls, edits, the quiet seat's working row, the step's meter).
  - **"Tell it …".** Mapped to one action without a model where the words say it: a steer note ("tell it to keep the
    old URL working"), a Constraint or Next for its working document, stop (a reason said, or asked for), raise rigor
    (one level, or the level said; a phased job says it has none), answer its open decision (the existing confirm and
    10 s undo), or check on it (crew's in-flight analyzer; its suggested steer or stop is offered, never taken). Words
    that match none of these, said while a job is in view, get ONE cheap classification by the system chat. Every
    action is confirmed on screen (Confirm / Not that, by voice or tap) before anything is sent, and goes through the
    same human-operator routes as a click: inject with `input: "voice"` (an older crew gets the plain note), the
    working-document version with `input: "voice"`, the ordinary Stop with its 10 s undo and `{reason, input}`, the
    rigor raise with the words heard as its reason.
  - **The thread says "You (by voice)"** on a note or working-document edit crew stamped as said by voice (crew
    api-types 0.161.0).
  - Tests: `tests/voice.jobs.test.ts` (reference resolution: focused, only running, fuzzy, ambiguous; intent mapping;
    the tile's facts; the thread rows), `tests/voice.jobsFlow.test.tsx` (fake mic + stub STT: show, pick, swap, close,
    and every action confirmed before it is sent), journey `desk_voice_jobs` (Chromium's fake capture device, a stub
    transcribe route: "show me the webhook retries job" then "tell it to keep the old URL working" → one inject with
    `input: "voice"` only after "confirm").
- **Phase reports live in the job's Details panel, as sections a plugin registers (program DES-LEARN §1.2).**
  - **The manifest registers them.** A run plugin's manifest declares `panels: [{slot: "run.details", id, title, instances, order, defaultOpen, summary}]`. The slot list is closed (v1: `run.details`). `order` runs 1–99: Now stays first at 0, the core sections keep 20–60, a tie puts the core section first, and plugins tie-break by id. `instances: "per-phase"` gives one section per phase of a power build. `defaultOpen` is `always`, `never`, `current` (the running phase open, the rest folded) or `while-live`.
  - **The host draws the chrome; the plugin draws the body.** Studio draws the fold, the phase's title, a "Plugin" mark, Pin and the attribution line. The body is the same sandboxed plugin on protocol 3 (`events.batch`), one instance per phase. A new `panel.summary {text, tone}` message gives the folded heading its line ("checkpoint 3 · rigor high · working"); `host.hello`'s `observe.panel` tells the plugin it is a section body, so it hides its own summary line.
  - **Open, folded and pinned are remembered per job** (open state at most 100 jobs, this browser). Pin moves a section to the top of the panel.
  - **The thread keeps one slim row per update.** "Phase report · Build updated · checkpoint 3 · Show in Details", or "· Intake finished". Show in Details opens the panel on that job (the overlay on a phone), opens the section, brings it into view and lights it. The thread's pin strip and Jump rows are gone.
- **Plugins page as cards (program DES-LEARN §2).**
  - **Cards.** Every plugin is a card: a preview, its icon on its colour, its title and tag (Built in · You installed · Coming soon), one line, and where it shows. A filter picks All · Job details · Editors · You installed.
  - **Previews.** The Phase report's preview is live: its own sandboxed frame replays its sample events, never a real job's, and is granted nothing. An editor shows its preview image, else a miniature of what it opens.
  - **Details.** A card opens its details: the preview, On (an editor's switch, human-only on crew; a built-in run plugin is always on), where it shows (the panel slot in words), the events it was granted (plain words plus each topic), what it may do and never does, and its manifest. An editor's details keep "Open a document in it" and the test-page door.
  - **Where the looks come from.** Editor looks arrive on `GET /editors` (`description`, `visuals`, crew-api-types 0.157.0). A built-in editor falls back to studio's own (`src/plugins/firstPartyLooks.json` + `<id>/icon.svg`), which `scripts/build-editors.mjs` also writes into each `editor.json`.
- **A working chat turn says what it is doing, and offers "Check on it?" once it runs long** (operator 2026-10-30: "On the 'studio working' activity in the chat, people get impatient").
  - **Every chat view:** the session thread (under "<seat> is thinking"), the system chat and Ask dock (under the chat session), page chats that run a job (under the now-bar) and a run's working step show the live list: the meter ("Claude · 3 min 12 s · 412k tokens · $0.21": tokens from the engine's live `usageProgress`, wicked-core#1212, else the step's `cliUsage`; cost only when known), a one-line rolling summary of the last half minute that moves every 25 s ("Reading 4 files in packages/crew/src/api", "Ran the tests: passed · edited 2 files in src/board"; derived from the step's own frames, never by a model), the tool rows with their age, and the seat's newest line.
  - **"This has been running 6 min · Check on it?":** after 3 min in a chat and 10 min on a run's step (`localStorage` `wicked.check.chatMinutes` / `wicked.check.stepMinutes`), a guided ask (DES-GUIDED-CHAT's tiles, the recommended one marked) asks crew (`POST /runs/:id/units/:ord/inspect`, crew-api-types 0.155.0): a seat that is not the step's own reads its record, read-only, and the card shows its verdict (Progressing, Looping, Stuck, Wasting tokens), what it is doing, how far along, the evidence, whose answer it is and what the check cost. What now? offers Let it run, Steer it (the suggested note, editable, sent to the step's seat) and Stop (the ordinary Stop with its undo), the recommended one preselected; nothing happens until the person chooses, then one record line. "Not now" asks again a threshold later. On a crew without the check it says so.
- **Each page has its own chat, drawn in the page with the page's data** (operator-approved mockup learn-and-panels state f, design DES-LEARN §6.2). Understand, Report, Nerve Center, Evaluate, Steering, Memory and Learn each open a chat beside the page (a 400 px column from 1200 px wide, a bottom sheet below). It is the system chat's engine (the same crew chat, citation check and history), and each page keeps its own conversation. A line under the title says what the page hands it ("Knows this page: …"). The page's data rides the first message, and the item you asked about rides each message about it. An answer is cited text followed by a guided **What next?** (a choice drawn by the shared `AskCard`, never buttons in the bubble). The choice collapses into "You chose: …". A follow-up sits in the thread above its own answer. The floating chat stays, for talking about something else while work runs.
  - **Report:** an **Ask** button opens the chat over all of the page's figures. Clicking any number, chart, table or shipped row (or pressing Enter on it) puts a question about it in the box, with the item as a chip; nothing is sent until you send it.
  - **Nerve Center:** "Chat about system state" (the diagnostics ride as they do in the system chat); a slowing item is askable; What next offers Check again and Open Agents.
  - **Understand:** the chat is the page. Your question starts a new read-only analysis (crew's `analyze` workflow, on the repositories you chose), and the cited answer and follow-ups come in on the page. Recent answers reopen in place.
  - **Memory:** Add with chat is the page's chat. The memories it would keep come back as a pick-several, and each one you pick is filed as a proposal for your approval (never written directly).
  - **Steering:** the page's chat answers questions about the rules on screen. Add with chat stays the steering assistant, which drafts rules; one of the two is open at a time.
- **Evaluate shows what to run, how to bring your own behaviours, and every past run** (mockup learn-and-panels state e, DES-LEARN §5).
  - **Recommended to run:** up to three cards, each saying why. They cover the steering type that let the most bad behaviours through last time, the jobs that failed this week (as behaviours), the system judgment that agrees least with what happened, types never evaluated, and rules no behaviour exercises.
  - **Bring your own behaviours:** upload a file (as before), paste a transcript (split into behaviours by speaker turn or paragraph, which you mark good or bad), or pick past jobs (their finished steps become behaviours, labelled by how review judged them). You review, name and import them as a set for the next run. Home paths never ride into a set.
  - **Past runs:** each run is listed with what it caught, what slipped through and its false alarms, plus **Analyze this run**. That button sends the run's detail (what slipped through, the nearest rules, the false alarms) into the page's chat and ends in a guided choice led by Draft rules for the gaps. Run it again and Ask a follow-up are the other choices.
- **Voice mode, phase 1: talk to the system, in the browser** (operator-approved mockup learn-and-panels state g, design
  DES-VOICE). The mic in a composer, or ⌥V from anywhere, opens a centred modal (about 35% of the window; 92% wide on a
  phone) with a live waveform from the mic. It asks, aloud and on screen, "Do you want to enter voice mode?". Ask it
  about voice first ("is my voice recorded?") and it answers, then asks again. No, Esc or the close button returns to
  the page; Yes opens full screen.
  - **Full screen:** a constrained transcript in the middle, framed by a live system dashboard. Its first question is
    "How should I listen?": **Streaming** (a partial line with a caret while you speak; it answers when you pause) or
    **Space bar** (it hears you only while Space or the mic button is held).
  - **Local speech to text:** recordings go to crew's `POST /voice/transcribe` (whisper.cpp on this machine) as 16 kHz
    mono WAVs, held in page memory and dropped. If the engine or model is missing, the modal says so; the model is
    fetched only when you press Download. Replies are read aloud by the browser's speech synthesis (toggle "Captions
    only"); captions are always on.
  - **What it does:** questions go to the system chat. "Tell the dark mode job to …" proposes a steer with Send / Not
    that. A gate arriving is read out and its tile pulses; a spoken answer ("approve it and ship it", "send it back
    with a note …", "reject it") always stops at an on-screen Confirm (the guided-ask card), then the usual 10 s undo
    (shown inline), and goes out with `input: "voice"`: "Approved by you · by voice, confirmed".
  - **Dashboard widgets you can remove, add and make:** machine load, health, helpers, running jobs, waiting decisions
    and the last 24 h's cost are built in. Each widget has a remove button; Add widget opens a pick-several picker;
    "Make a metric widget" builds one from any number in `/system` or `/diagnostics`, shown as a number or a chart. A
    widget is a plugin section in the `voice-dashboard` panel slot; the ones you make are declarative user plugins,
    saved with your layout per person on crew (`GET|PUT /voice/dashboard`), or in this browser on an older crew.
  - **Accessibility:** everything is reachable by keyboard (a "type instead" box goes where spoken words go), Esc
    leaves, reduced motion stills the waveform and the pulse.
- **Guided asks: every question you answer inline is one card, not a row of buttons in a bubble** (operator-approved mockup learn-and-panels state h, design DES-GUIDED-CHAT). One renderer, `AskCard` (`src/components/ask/`), draws six kinds over one typed `Ask` (`src/api/ask.ts`, mirroring crew-api-types 0.153.0 until the pin moves): choose one, yes / no, pick several, short text, a scale, and confirm-with-reason.
  - **Choose:** option cards in a radio group. The recommended one is marked and preselected. The option you are on (hovered, else selected) says what happens on one line under the cards ("If you choose this: …"), with room kept so a hover never moves a card. Nothing is sent until the one primary button.
  - **Reasons:** a danger option asks why before it goes. Stop now does, and the reason rides the decision into the Decisions ledger. Send back, steer, the floor override and skip QE keep their own boxes. A box opens only when you take the option, so a preselected Send back never sends a prefilled note unread.
  - **Gates keep their governance:** only a person answers, every answer still goes through the one gate wire with its 10 s Undo, and evaluator ≠ creator is unchanged. Every choice the gate offers is a card on the face (no Other options menu), with Stop last. Helpers that cannot take the step stay listed under them, with why and Sign in. The answered gate collapses to one line ("You chose: …", "Sends in 8 s", Undo).
  - **Questions from a helper** (an MCP server's or a seat's `ask`) draw as free text, yes / no, choose one (the producer's recommendation preselected) or, when crew says `multi`, pick several as chips. A pick-several answer goes as `content.values`. The answered question stays as one line where it was ("You picked: main, develop").
  - **Plan approval and the hand-over** are guided asks too. "Here's the plan…" offers Approve plan (marked and preselected), Change something (opens the plan editor), Not now and Don't start. The hand-over offers Deliver, Not now and Stop the run, each saying what it does. One primary takes the selected card through the same handlers and the 10 s undo; Deliver still asks "Are you sure?". Don't start and Stop ask why, and the reason rides the reject into the Decisions ledger. A hand-over that crew refuses for QE keeps Deliver as a disabled card with why, beside Run QE again, Skip QE with a reason (its reason box in the card) and Start again with QE skipped. The ask path's Continue in Build, Not now and End, and a refused answer's retry, use the same cards.
  - **A pick-several ask may allow none:** an explicit `multi.min: 0` lets the person send an empty pick, said as "Keep none" (the default stays at least one).
  - **The power-mode pause** ("This grew") is four cards with the recommendation preselected. Stop asks why, and the answer collapses to one line with its undo countdown.
  - **Keyboard and screen readers:** one Tab stop per group. Arrows, Home / End and a digit move the selection without sending; Enter answers. Every card, chip, slider and box has its own accessible name, and a disabled option says why.
- **Power mode on the job page (behind `capabilities.powerMode`, crew-api-types 0.149.0).** Nothing of it shows on a service without power mode.
  - **Header:** the power switch beside the job's name, then the state, then the rigor chip ("Rigor high ↑" when it rose since intake). The chip opens the rigor history and a Raise. On → Off asks first and is always allowed (the rest goes phased); Off → On says which phases stay phased; when phased is required the switch is Off and disabled, with the reason in its tooltip.
  - **Thread:** the intake QE-plan card ("QE plan · set at intake", what hand-off will apply, Raise rigor, More about this), the orchestrator's turns as "<seat> · orchestrator · 14:03" messages, slim activity rows (edited files with +/−, commits with their short sha), checkpoint markers ("Checkpoint 1 · commit 1 · rigor stays standard (score 34 → 36)", "Checkpoint 2 · commit 2 · picked up your note"), rigor markers ("Rigor ↑ standard → high · sign-in module touched — hand-off now runs the full suite") and, at hand-off, one card of steps (checks, the reviewer on its own seat, QE, compliance), each with its status, before the deliver dock.
  - **"This grew":** a checkpoint pause docks as a decision: Split into lanes (a New job prefilled with the rest; this job finishes the original change), Switch to phased, Continue at high rigor or Stop, answered on `POST /runs/:id/power/pause` after the undo window. The engine's recommendation leads.
  - **Settings and New job:** "Power mode for new jobs: On" in Settings; the New job form has the same switch, preset from it, and sends `power`.
  - **Phase report:** the built-in plugin hears the power topics (`wicked.run.intake.planned`, `rigor.rescored`, `checkpoint.reached`, `turn.*`, `handoff.stepped`, `power.toggled`) as closed rows (rigor words, numbers and seat ids; never reasons or summaries) and shows the stage, the rigor history, the checkpoint, the orchestrator's turn and the hand-off steps.
- **A finished job says what it learned, and the Memory queue says where each learning came from.** The job's last
  message in its conversation reads "3 learnings proposed · 2 waiting for you · Review" (crew `GET /runs/:id/learnings`,
  crew api-types 0.152.0); while the distil seat is still reading the run it says "Distilling what this run learned…"
  and reads again every 15 s. Review opens the Memory page's queue narrowed to that job's learnings (`?run=<id>`), with
  "Show every proposal" to go back. Each proposal now names who proposed it (the engine's `run_agent`; "crew (from the
  run's record)" for one crew worded) and links the run it came from ("Open its run"). Nothing shows on a crew without the route.
- **A requirements graph says how much of the code it covers, and each item whether it is corroborated** (operator
  ruling 2026-10-31; crew api-types 0.159.0, read ahead of the pin and absent on an older daemon). Repositories → a
  repo → Requirements: the header shows "82% of behaviours mapped · minimum 80%" (the hover says how many are not
  mapped yet and that the next run continues from them) and "N validated · M unconfirmed". Each item carries
  **validated · 3** (its count of independent sources: callers, tests, docs, agreeing extractors) or **unconfirmed**,
  and an unconfirmed item says why on the item itself ("Unconfirmed: src/actor.rs names it, but the code index skipped
  that file…"); the edit rail repeats it in full. Settings → General → Code graph: **Requirements graph minimum
  coverage** (default 80%, a whole percentage 1 to 100); a daemon without the setting says so at the field.
- **Every message in a job's conversation says when it was said.** The time follows the speaker: "Claude Code · Fix · 14:16–14:21" for a step (the span its last attempt ran), "You · 14:02" for what you typed, "studio · 16:14" for the final message, and the day too when it was not today. Times come from what crew recorded; a frame that came over the live socket is dated when the page received it, and a message with no recorded time shows none.
- **A plugin can observe a job's events and show one live block in its conversation (power mode spike 1).** The first one is the built-in **Phase report**: folded, it is one line ("Fix · step 6 of 10 · checks: 3 of 4 passed (reused from Fix) · 1 decision open"); unfolded, a compact dashboard of what's happening now, the checks (and what was reused), the decisions, the helpers, and the time and cost. The block sits at the job's first step; each later update adds a slim "Phase report updated · <step> · Jump ↑" row at that point of the conversation, which scrolls to the block, unfolds it and highlights it. **Pin** sticks it to the top of the conversation, folded, pulsing on each update; the pin is remembered per job in this browser. The block's foot says where it comes from ("From plugin · Phase report <version> · observes run events").
- **How it works.** The block is the editor-plugin sandbox (`sandbox="allow-scripts"`, the same `wicked.editor` handshake and MessagePort) on a new **protocol 3**: the host sends `events.batch` (rows on the plugin's granted topics, in the `wicked.run.<noun>.<verb>` names the bus mirror will use) and `host.fold`; the plugin may send `ui.fold`. It gets no request at all: every artifact request is refused `not_granted`, and its page has no network. Rows replay the job's durable log first (`GET /runs/:id/events`, only the event types its topics are made from), then follow `/ws` live, each at most once, and carry no prompt, path, log or environment.
- **Plugins page: Run plugins.** Each run plugin lists what it hears, in plain words with its reason. The built-in one is pre-granted, and says "Built in · pre-granted" there and on its block.
- **Requirements rows the coverage share does not count say so (round 9c, crew api-types 0.167.0, read tolerantly).** A
  row on a type shape, on code that is not product code, or in a file the code index skipped carries a **not counted**
  mark with its reason in place of the corroboration mark. A line under the coverage says how many stated rules and
  placeholders sit on type shapes ("441 stated rules and 1,017 placeholders sit on type shapes and are not counted.").
  The Config & data filter is hidden when crew reports no config and data rows. An older crew without these fields
  shows neither the marks nor the line, and keeps the filter.

### Fixed

- **Importing a steering rule the way the dialog says now works, and a refusal shows the service's reason (studio#934, J7).** The Import rules dialog said "one rule per item under ## Rules". A doc written that way was refused, because the service reads a frontmattered doc, and studio showed only "Studio’s service refused it". The dialog now says "a markdown rule doc in the format below", and **The format** opens a copyable starting doc: a `---` block with `id` and `title`, then `## Rules` items written as `` - `ID` (severity): statement ``. That example imports as written. A skipped entry now always ends with what the service said ("Studio’s service said: not a frontmattered rule doc — …"). The plain words come first when studio knows the cause. The table view's assistant uses the same import path.

- **Power-mode re-time UI gaps (crew ea73afc0, core acf30461).**
  - **A running checks floor is not a silent helper.** While the engine runs the repository's checks, the job page says "Running checks · test · 12 min", read from the floor's own 5-minute lines. The header says "Running checks". It no longer says "No output for N min from Claude Code" or offers "Move it to another helper": that warning is about a helper's own turn only.
  - **Activity rows say what the command did.** `sed -i`, `perl -i`, `tee`, `cat > file` and a python/node script that rewrites a file are edits ("Edited tests/x.test.ts"). Only a test runner is "Tests passed/failed". A `sed -n` on `tests/…` is a plain command.
  - **A retry's turn shows its own activity.** Each attempt restarts its turn numbers at 1. The live list and each turn's summary now read that attempt's turn, so a retry's tool calls show while they run, and a retry's summary is no longer a copy of the first turn's. A finished call stays in the list for about a minute after its turn ends.
  - **The Plan (architecture or design) step has its own phase report**, and it is the current phase while it runs. Before, the Review block read "not started" as the open block.
  - **The Checks block resolves from the floor's result** ("Checks · failed" once the floor failed), never "running" after the floor ended.
  - **Working document:** a gate answered by a resume at another step (a review sent back to the build) leaves Open questions. When crew writes the event lines itself (its working-doc view says `eventLines`, crew#1224), the Phase report writes none: it renders them and saves a person's edits. An older crew still gets the plugin's lines.
  - **A quiet helper says it is working.** When a helper sends no output for 15 s, the engine sends a "working" frame (core#1207). The live list shows one row, "Codex · working · last output 40 s ago", counted up live. The row goes away when the helper does something or its turn ends, and the turn summary never counts it. Codex's and Pi's commands, file changes and reads show as rows, the same as Claude Code's. An MCP call reads "Used estate search".
  - **The judge before the checks is shown.** Between a hand-off and the checks, a judge reviews the change (core#1211). The page now says "studio · A judge seat is reviewing the change · 1 min", and the header says "Judge reviewing", where before there was 1.5 min of silence. It shows no silence warning and offers no reassign.
  - **The deliver gate counts every gate the judge could not rule on.** A step whose receipt already carried a floor override hid the operator's later judgment at the same step. The card said "At 2 gates the judge could not rule" where the engine's own receipt had 3.
- **A repository with no requirements graph says so, and offers to generate it.** Repositories → a repo → Requirements
  read, in red, "the daemon refused this — requirements_graph.json not generated for this repo yet". It now says "No
  requirements graph yet for this repository", what the view would show, and **Generate it**. Generating takes a
  governed run, so the button starts nothing: it opens New job filled in with the generating workflow (crew names it in
  its typed 404, `code: notGenerated`, api-types 0.154.0) and the repository, and the operator launches it there. An
  older daemon's sentence is read the same way. The empty-corpus case's "Run domain extraction", which launched a run
  directly, now goes the same way.
- **Recent commits no longer push the repository page down.** The list is a fixed-height card (about six rows) that
  scrolls inside; **Show all** opens the full history in a dialog (crew's `git-history?limit=`, up to 500; an older
  daemon gives its 20).
- **Release fixes from the review of #937 (rounds 9b and 9d).**
  - A spoken gate answer is pinned to its own gate instance (`commitGateDecision` `expect: {ord, receivedAt}`): a
    stale voice card sends nothing ("Not sent: the gate … has moved on since you answered it.").
  - A busy speech engine (`voice_busy`) retries the recording, then says the words were lost, never drops them silently.
  - The Phase report owns only the lines it wrote, so a person's edit to a generated line is kept.
  - Memory capture and the memory table's save clear only what they sent; input typed during a save stays. The
    personality form keeps input typed during a save.
  - The Desk's memory reading never leaves an unhandled rejection. It reads `/proposals` and `/repos` from the Home
    queue's store, so a cold Home reads each once. A daemon without `/proposals` answers an empty list, so an empty
    memory says so.
  - After this page flips power mode or raises rigor, the power panel's turns, turn log and outcome keep updating
    once the session catches up.
  - In Wicked Light, the Needs-you folders and reading pane are no longer white on white. The artifact Versions list no
    longer covers the lens's Back button, and the walkthrough pane fits at 700 px.
  - Six desk journeys that still expected the retired dark/light themes or boxed chat messages now expect Wicked Dark
    and Wicked Light and the unboxed synthesis.

## [0.13.0] — 2026-10-28

A minor release: UI v2, the calm-page redesign (#924), with the gate fixes from the J4 re-run on crew 0.16.6.

### Changed
- **Calm pages.** Home, Jobs, Repositories, Report, Understand, Evaluate, Steering, Memory and Agents each open with one plain sentence and a few calm sections. The rail reads Projects · Jobs · Repositories, and the wordmark goes Home.
- **Projects home.** A Projects list and a project home; "Not in a project" holds the work that belongs to none.
- **Nerve Center and Needs you read one verdict.** The rail tile, the badge, Nerve Center and `/needs` all read crew's ranked `attention[]`. Look-alike work folds together, and cost shows only when it is known.
- **The decision dock.** Every decision a job asks sits above the composer, with a marker in the thread where it was asked. Each has a plain-cause headline, one recommended primary, Other options (unavailable helpers greyed, with Sign in) and More about this.
- **Insights and evals.** Run-insights recommendations as calm cards, with schedules under Build & settings. Evaluate gains "How well the system judges" (crew's default evals).
- **Understand Ask** opens a new chat on crew's analyze workflow (crew#1157).

### Fixed
- **A failed check's gate leads with the tests only this change fails (#922).** They are named on the face; the base's failures stay folded. When every failure also fails on the base, the face says so in plain words. The split comes from the engine's per-test lists, else its structured base comparison (the check and its re-run against `base.run.failureIds`), else its own words. A no-change answer's standing floor is read.
- **Failures only this change has make "Send back with the failing tests named" the primary**, with the tests in the note. It is never "Approve as your own judgment".
- **"Redo from the … step · about N min" is timed from each step's longest attempt, including its check run**, never from the operator's wait.
- **A missing override path says why**, in one line ("Your own judgment isn't offered while QE has no verdict on this tree"). Skip QE is offered in place wherever the engine offers `skip_qe`.
- **A gate with no judge reads the live roster.** It never asks you to sign in a second helper while one is signed in.
- **The thread says who acted.** Rounds the engine ran on its own read "The job retried automatically". Your plan approvals and the hand-over's Run QE again are yours.
- **A step silent for 5 min or more says so on the run page:** the header, the working line and the Now section read "No output for N min", with a card to ask the helper or move the step.
- **The plan names real phases:** core's triage and reproduce read Triage and Reproduce.
- **A hand-over QE refused takes the skip in place (#923).** "Skip QE with a reason…" answers crew#1181's `skip_qe` offer with a required reason and the gate's ord, through the undo window. "Start again with QE skipped…" stays under Other options.
- **A refused hand-over names its reason (#920)**, not only "[exit 1]".
- **An escalation's note says it re-runs the step, because it does (PRODUCT-WORKS J6).** The engine's approve at an escalation amends the escalated step itself and runs it again; only a judge-unavailable gate's approve and a capped review's adjudication (now labelled "Land with carried items and a note": it accepts the work and moves on) do not. A same-seat-evaluator gate ("…and approve to retry, or reject…") missed the prompt-phrase test and read "Approve with a note for the next step": the operator's note went to the same step, which re-ran for 13 minutes. Every escalation whose note lands on the escalated step now reads "Retry this step with a note"; a def gate keeps "Approve and steer" / "…for the next step".
- **Hovering a rail item is visible in every theme.** The first hover pass tinted items one surface step up, which on the rail's own ground looked the same as rest. Every rail item (the wordmark, the four icon buttons, group headers and icons, session rows, Show N more, the Workspace links with Settings, and the Nerve Center tile) now hovers with an accent-tinted fill and full-ink words; the icon buttons also draw an accent edge, and the Nerve Center tile's state fill deepens toward its own ink. Pressed is a stronger fill; the current page, the focus ring and reduced motion are unchanged. A new browser journey (`e2e/desk_rail_hover_test.py`) measures each item in wicked-dark, wicked-light, dark and light: the hover fill must sit at least 0.08 OKLab ΔE from rest over the rail, with its words at 4.5:1 or better.
- **Seat choices offer only helpers that can work (PRODUCT-WORKS J4).** On the test rig, after a container-runtime blip, the dead-seat card offered only "Reassign to GitHub Copilot CLI". That seat was out of quota and failed at once. A reassign now offers only helpers that are signed in and not benched. It reads the roster's active bench (`recent_bench` / `benchedUntil`, crew#1138), crew's `work_eligible`, and the run's own `benched_seats` with their lift times (wicked-core#1118). The other helpers are shown greyed out with their reason and lift time, beside a Sign in link. A card with no usable helper says who is back first and when ("wait until then and reassign the step to it, or sign another helper in"). The New job wizard preselects only helpers that can take work; a signed-out or benched one is shown greyed out with why and joins the job only when you tick it. The live feed says "Waiting for the container runtime…" while the engine waits out a runtime blip (`containerRuntimeWait`, wicked-core#1129).

## [0.12.3] — 2026-10-26

A patch release finishing the Desk redesign: the Work tab (#910) and the Desk's tabs grouped as four daily views and More (#913).

### Changed
- **The Desk's Work tab reads as structured activity, not a log (#910).** Each Happening now row is one item: a mark
  in the row's tone (problem, decision, done, working, quiet; screen readers hear its name), the job title as
  the one action, a relative time, and one line with the newest event in plain words and the agent's dot; a
  run of events on one job keeps every event, newest first, behind a disclosure on that line. The four stat
  tiles became one quiet At a glance strip (Running now, Failed, Agents ready, Spend; each still opens its
  list; a 2x2 grid on a phone whose long values wrap). Needs you, Happening now and the strip sit above the
  fold at 1440x700. Needs you is set apart by elevation instead of boxes in boxes, its folders are one bar that
  scrolls sideways on a phone, the chores callout is quieter, the reading pane scrolls instead of clipping a
  decision's moves, and Approve and Reject stay equal, with Reject with reason as a quiet text move.
- **The Desk's tabs are four daily views and More (#913).** Work, Runs, Repositories and Report are tabs; More
  holds Understand, Steer, Memory, Agents and Evaluate, each with one line saying what it is for. A view opened
  from More shows in the bar as a selected tab and More marks it current; on a narrow bar the open tab scrolls
  into view. Agents no longer repeats its own name as a heading, and Understand's wait says "Reading your
  jobs…". Every `?tab=` address, redirect and deep link is unchanged. More is a disclosure (button plus list,
  `aria-expanded`, Escape returns focus, 44 px targets on a phone), and the tablist keeps its arrow, Home and
  End keys.

## [0.12.2] — 2026-10-26

A patch release: Nerve Center as a compact header over five tabs (#911); the rail's New job first with one set of hover, pressed, current and focus states on every item (#909); and the Desk's run lists and stat rows redesigned (#912).

### Changed
- **Nerve Center is a compact header over five tabs, not one long page (#911).** `/watch` opens on a header that
  stays put: the verdict pill and its one sentence, when crew last answered, Re-check, and a row of five
  summary chips (Attention 3 · CLIs 3/5 signed in · Runs 1 waiting · Infra 1 down · Governance ok), each
  coloured by its area's worst state and opening its tab. Under it are tabs for Attention (each item as a card
  with its reason, its fix, its action and a link to its area, or a calm "All clear"), CLIs (the cards, then
  sign-in and this week), Runs (unfinished runs, then the feed), Infra (studio to crew, then each component
  with its state, reason, fix and Re-check) and Governance (the cards, then the evidence store). Each tab
  label carries a state dot, and Attention carries its count. The tab is in the address (`?tab=`), so links,
  Back and Forward, and a reload open the same tab. With no `?tab=`, the page opens on Attention when anything
  needs attention and on CLIs when nothing does. That choice is made once, on crew's first answer, so the page
  never switches tabs while you read. A feed link (`?filter=`) opens Runs. On a phone the tabs scroll sideways.
  Nothing #901 showed is gone, and a crew without the snapshot still gets the Health cards in their tabs. No
  chip or tab dot is green when the read is checking, failed or stale.
- **The rail reads New job, New project, Chat, Search, and every rail item answers the pointer (#909).** The
  wordmark, icon buttons, group headers, session rows, Show N more, Workspace links and the Nerve Center tile
  share one set of states: a hover tint and lift on raised items, an accent-tinted pressed state, an
  accent-wash current state with a 3 px bar, and a focus ring for keyboard focus (inset in the session list),
  in 140 ms, with no movement under reduced motion. The red Nerve Center tile does not brighten on hover, so
  its white words stay readable (AA).
- **The Desk's run lists and stat rows are quieter and fit a phone (#912).** The Runs and Report stat rows are
  one strip on one surface (label, a mark, the number at one size, and a note that wraps and is never cut)
  instead of five boxed tiles with wrapped labels. In the Runs table each agent is a dot and its name on one
  line, so a row is about 56 px tall instead of 96, "Not in a project" is shown quietly, and status never
  wraps. On a phone, Runs is a list (title first, then state and start time, agents and duration, the steps
  bar and the project) instead of a squeezed 7-column table, and the status, range and group-by controls keep
  one line and scroll sideways.

## [0.12.1] — 2026-10-25

A patch release: past chats sit as a column beside the conversation in a wide chat window (#907).

### Changed
- **Past chats are a column inside the chat window, beside the conversation (#907).** In a chat window at least
  520 px wide, past chats sit on the window's left as a 186 px column and the conversation narrows beside it,
  still in view; the column starts open, and the clock in the chat header hides or shows it (the choice holds
  for this page). The chat on screen is marked in the list, an ended one included. Each entry keeps its title
  on one line, and its age stays visible when the page it started on is cut short. In a narrower window and
  on a phone the list still lies over the chat, and picking a chat closes it.

## [0.12.0] — 2026-10-25

A minor release: Nerve Center (#901), a floating, page-aware system chat with past chats and upload (#900, #904), Settings as one page with General and Theme tabs (#905), and gate, session and plan cards that say what the engine recorded (#899, #902, #903). Past chats and uploads need crew 0.16.0 (`chatList` / `chatAttachments`); Nerve Center reads crew's `GET /api/v1/system` (`capabilities.system`) and falls back to the Health cards on an older crew.

### Added
- **The system chat is a floating, page-aware window (DES-SYSTEM-CHAT).** The Ask dock opens as a window about
  600 × 700, dragged by its header and resized from its corner (min 420 × 420). It always stays inside the
  viewport, and its size and position are remembered in this browser. **Full size** fills the content area
  beside the rail; restore returns to the last floating size. **Minimize** turns it into a small tray (bottom
  right by default, draggable) that names the CLI and says "ready", "thinking…" or "answer ready"; the
  conversation keeps running behind it. Only **Close** ends the chat. Ctrl/⌘+Shift+A minimizes and restores
  it. On a phone the chat is the whole screen.
- **One answering CLI, picked in the chat's header.** The default is your last pick, else your saved default
  seat, else the first CLI that can answer. A signed-out or benched CLI is listed but greyed out with the
  service's reason ("benched: access returns …", "signed out"), and Sign in when signing in is the fix. Each
  answer is footed "Answered by <CLI> · saw N sources".
- **"What the chat can see": scope chips** replace the "What it can read" dropdown. This page, the page's
  Project and Repo (else All repos) are on by default; Memory, Steering and Recent runs are off. **+ Add** finds
  any repo, run, project or document and adds it as a chip. The request carries exactly the chips that are on:
  Project, Repo and All repos ride the existing `POST /chats` scope fields, and the others ride the message's
  context pack, which also names what was not chosen. A later message carries the pack again only when the
  chips or the page changed.
- **Past chats inside the chat window** (the clock in its header), from crew's chat history: each says its
  title, the page it started on and its age, and clicking one reopens it with its messages; an ended chat
  is shown read-only and the next question starts a new one. A new chat records the page it started on.
  **Close ends the chat and keeps its history** (`POST /chats/:id/close`).
- **Upload by paperclip, drag-and-drop or paste.** Images, text and pdfs show as removable chips above the
  input and are uploaded to the chat with the message (`POST /chats/:id/attachments`); the message names
  them, so the seat can read them. Too many, too big or an unreadable type is refused before anything is
  sent, in plain words.
- **Suggested prompts follow the page** and use its live data: a held run asks "Why is this run held, and what
  should I do?" with its gate, Nerve Center asks "What's stopping work right now?" and names a CLI that is out,
  and a repository, project, steering, workflows and the Desk each get their own. Clicking a prompt sends it.
  The input says "Ask about <page>…" and the header says "Seeing: <page>".
- **Nerve Center: one dashboard for anything stopping work, and one rail tile that says it (DES-SYSTEM-VIEW).**
  `/watch` is now Nerve Center. It has a Needs attention strip (shown only when something needs you,
  worst first, each item with why, a fix and its one existing action), then four panels: CLIs, Runs,
  Infra and Governance. The panels stack on a phone. The Watchtower feed sits under them. Against a crew
  that serves `GET /api/v1/system` (`capabilities.system`), each panel reads that snapshot:
  - CLIs: one card per CLI with its 7-day units, pass %, median time, 429s, fallbacks and a per-day
    sparkline, plus its version pin, governance mode, sandbox and last error. A signed-out CLI offers
    Sign in.
  - Runs: unfinished runs worst first. A stalled run says `stalled`, never "Working", and a run at a gate
    links straight to the gate.
  - Infra: each component's state, reason, fix and raw probe, with Re-check. A probe that hung says
    `unknown` with its timeout.
  - Governance: cards for judges, floor outcomes, QE pass rate, gates answered by you vs judges, dead
    letters and steering rules.

  Against an older crew without the capability, the page shows today's Health cards plus the feed, with
  an upgrade note.
- **The rail's Nerve Center tile.** It is one larger label pinned at the bottom of the rail, and it
  replaces the Watchtower pill and the Health link. The whole tile fills soft green when all is clear,
  solid amber when something needs a look, and solid red when work is blocked. Red pulses once. The worst
  item is said beside the name ("Nerve Center · gateway down"). The colours are theme tokens for light
  and dark, with AA text on each fill. It re-reads on a bounded 30-second poll (and on focus, reconnect
  and Re-check), and it is green only over a fresh, successful read. A failed, pending or stale read
  shows yellow "can't reach crew" or "checking crew".

### Changed
- **The rail's start row is four equal icon buttons:** New project · New job · Chat · Search (⌘K), each named
  with a tooltip. The wide labelled New job button is gone. Chat restores a minimized chat, or starts a new
  one when the chat is closed.
- **Past chats and uploads need crew's chat list and attachments** (`chatList` / `chatAttachments`, crew's
  api-types 0.137.0). Against a crew without them the chat says so in one line, and the paperclip is not
  offered (it used to accept a file the send then dropped).
- **Everything › live chats' End keeps the chat's history** on a crew with `chatList` (it uses the close
  route; DELETE there also deletes the history).
- **General and Theme are one Settings page with two tabs (studio-settings-tabs).** The rail has one
  settings item, General, where it had General and Theme. It opens the Settings page on the General tab
  (today's General content, unchanged). The Theme tab has today's theme controls, unchanged, and a theme
  chosen there still applies and persists. The tab is in the address (`/system?tab=theme`), and `/theme`
  redirects to the Theme tab, so old links and bookmarks still work. General's "Open Theme" link and the
  ⌘K Theme row open the tab. The tabs are the app's `Tabs`: the arrow keys move between them, Enter or
  Space opens one, and `aria-selected` marks the open one.
- **`/health` redirects to Nerve Center.** Its four cards (Connection, Helpers, This week, Governance)
  live in Nerve Center's panels, so nothing the page showed is lost. Links that pointed at Health or the
  Watchtower now say Nerve Center. The ⌘K entry keeps "health" and "Watchtower" in its words.

### Fixed
- **A floor the operator overrode no longer reads "passed" (#899).** The deliver card, the side panel's Checks section and
  the finished run's message said the checks passed beside a failed check the operator had overridden. Every surface now
  says "Overridden by you: <check> failed on this change", adding "and its base" only when the engine's record says the
  failure was also on the base. The gate card suggests the override the engine names, and names the failing tests.
- **The thread and the side panel agree on the step in hand (#902).** Both read the run's cursor, so while a step's
  repository checks run the thread says "Working on Check…" and the panel marks Check "now", in the chain's own word.
  The working step gets its ⋯ menu (Message this step).
- **The plan editor and the step line show the steps the plan card proposes (#903).** All three read the plan the gate
  holds (its prompt's steps, floor steps included), falling back to the proposal only when the prompt cannot be matched
  to it with certainty.

## [0.11.8] — 2026-10-25

A patch release: a refused hand-over whose re-verify failed offers "Approve as your own judgment" when the engine offers it (#895, for wicked-core#1115).

### Fixed
- **A refused hand-over whose re-verify failed offers "Approve as your own judgment" (wicked-core#1115).** When
  the deliver phase's own re-verify fails on the tree it would ship (a lift onto a red tip), the engine now
  offers the operator's judgment over exactly that result. The refused hand-over row hardcoded "Deliver
  again" and "Stop", so it never showed the offer. It now shows the choice between them when the engine's
  verbatim clause sits in its own deliver options (never when the clause is only quoted inside the
  refusal). The rationale is required, and it sends `{approve: true, action: 'operator_judgment', amend}`.

## [0.11.7] — 2026-10-22

A patch release: a failed floor's gate offers "Approve as your own judgment" with a required rationale, and a gate or delivery whose floor was overridden says "Floor overridden by operator" (#869, for wicked-crew#1104 and wicked-core#1061).

### Added
- **A failed floor's gate offers "Approve as your own judgment" (crew api-types 0.135.0, wicked-core `operator_judgment`).** When a step's repository checks fail on load flakes or reds the floor misread, Send back and Retry only loop. The card now offers the operator's judgment inline, where the engine's prompt names the arm (a repo-checks floor on an agent step, no other layer of the gate denying). The consequence comes first, on the hover and above the box: "Overrides the failed floor; recorded on the run and delivery; QE acceptance still required." The rationale box opens empty, is required, and "Approve with this rationale" stays off while it is blank. The answer is `{approve: true, action: 'operator_judgment', amend}`. A gate and a delivery whose floor was overridden say "Floor overridden by operator", with who and why, never "judged by operator". The crew-api-types pin is unchanged: the new fields are read null-safe.

## [0.11.6] — 2026-10-20

A patch release: a gate no judge could rule on offers "Re-run the judge", operator judgments are labelled "Judged by operator", and the judge-unavailable gate stops promising that approving re-runs the check (#866, for wicked-crew#1098 and wicked-core#1054).

### Added
- **A gate no judge could rule on offers "Re-run the judge" when a judge seat can rule now (crew api-types 0.134.0, wicked-core `rejudge`).** The card reads crew's gate read (`GET /runs/:id/gate`, `rejudge`) when it opens and every 20 seconds while it waits. With an eligible seat it offers "Re-run the judge" first, as the suggested move: a helper checks the same work, and the step does not run again. With none, the line names each missing seat and why (for example "Pi (benched for this run: quota_exhausted)"). An older crew sends no offer, and the card then promises no re-run.
- **A gate and a delivery the operator judged say "Judged by operator".** The receipt reads `operatorJudges`: the label sits beside its lead, the line under it names who judged the work, and the seats line says "judged by operator (<who>)", never a judge seat. The gate's receipt and the delivery's carry the judgment the engine writes on the unit after its evaluation.

### Fixed
- **The judge-unavailable gate no longer promises that approving re-runs the check.** Its line said "Sign another helper in, then approve to re-run the step with that check", and its button read "Approve and steer". An approve there is the operator's own judgment of the work as it stands, so the button now reads "Approve as your own judgment" and its hover says the gate and the delivery are labelled "judged by operator" and no independent check runs. The line says when to use it. A team member's step is the exception: its approve re-runs the step, so it keeps its retry wording and gets no Re-run. Only this attempt's escalation counts: an earlier attempt's judge hold does not relabel a later gate.

## [0.11.5] — 2026-10-20

A patch release: a container agent's live-check warning shows again (#864, for wicked-crew#1095).

### Fixed
- **A container agent's "Its sign-in didn't answer a request" warning shows again (wicked-crew#1095).** Studio hid every `live_check_failed` on a container seat, because crew used to raise it for all of them although the container floor sends no live request (crew#1006). Crew now treats the seat's own last step on that floor, within 30 minutes, as its live check, and warns only when that step timed out or its CLI failed. So the warning is real, and studio no longer drops it. A container agent's card and modal show it the same way as a host agent's. The card's words now hold on both floors: "reads as signed in, but the last request studio's service sent it got no answer", "its next step may fail", and "a request it answers clears this". Crew's own line, which names the check that failed, is in Technical details, and the Sign in button stays for container agents. A container agent no step has run on yet shows no warning, because only the credential broker answered.

## [0.11.4] — 2026-10-19

A patch release: the agent sign-in modal says the sign-in is being checked once the login window closes (#862).

### Fixed
- **"Checking the sign-in…" once the claude login window closes (#862).** After the login terminal closed, the modal kept saying "Finish signing in to Claude Code in the window that opened" while crew ingested and checked the sign-in, so the operator kept pressing Enter and concluded it had failed. The container sign-in hook now tells the modal when the window has closed (a new optional `onChecking` argument to `signIn`), and the modal shows a spinner and "Checking the sign-in with Claude Code... This can take up to a minute. There is nothing more to type." until crew answers with the existing success or crew's refusal. The state lives in the per-agent auth lock, so a modal reopened mid-check shows it too. The login window's note no longer says claude asks for the token to be pasted back: the operator pastes only the browser code into claude's own prompt (wicked-core#1041). New test id `agents-check-spinner`.

## [0.11.3] — 2026-10-19

A patch release: Option-drag selects in the terminal while a program has mouse reporting on (#860), the run page's header redesign (#855), and Dependabot lockfile bumps (js-yaml 4.3.2, http-cache-semantics 4.3.0; #859).

### Fixed
- **Copying from the terminal while a program has mouse reporting on (#860).** claude's `setup-token` sign-in leaves mouse reporting on, so a drag in the terminal went to the program as clicks and selected nothing: the token could not be copied. Option-drag now always selects (`macOptionClickForcesSelection`), and right-click no longer replaces the selection with the word under the pointer (`rightClickSelectsWord: false`), so the whole selected token stays selected for Copy.

### Changed
- **The run page's header is the title and one state badge (#855).** The Details button is gone. A failed, stopped or cancelled run's badge is filled red. Stop reads "Stop run" in red, and its confirm is the filled red button. Text on the red clears WCAG AA in every theme (new token `--status-fail-fg`, checked in `tests/tokens.contrast.test.ts`).
- **The Details panel is open by default beside the conversation.** Its own close folds it to a slim handle at the right edge, which has an accessible label, takes keyboard focus and opens the panel again. The browser remembers whether you left it open or closed (`studio.runDetailsOpen`). Below 1200 px the panel starts behind the handle and opens over the page; Esc closes it there.
- **"Waiting on you" is a banner below the header.** It shows only while something on the page waits on you, and the thread moves down to make room. Hovering or focusing the yellow "N needs you" opens a short list of what is waiting: the kind, the step, the question and how long it has waited, each with Go to it, which scrolls to it in the thread.

### Added
- **Jump to latest (#855).** When the thread is not scrolled to the newest message, a ↓ button above the composer goes back there. It shows how many messages arrived while you were reading, and after the jump new messages scroll into view again. With reduced motion it jumps instead of scrolling smoothly.

### Removed
- **The "since you left" card on the run page (#855).** It covered the top of the thread, and the Details panel and the "needs you" banner already show what changed and what waits. It was used nowhere else, so the component, its model, its per-session visit clock (`studio.sessionVisits`) and its styles are deleted. The Desk's "While you were away" handover is a separate feature and is unchanged.

## [0.11.2] — 2026-10-18

A patch release: a container sign-in reports crew's real ingest outcome (#854).

### Fixed
- **A container sign-in that did not sign the agent in says so (#854).** When the login window closed, studio waited for
  crew's ingest outcome but threw away its result and re-checked as if the sign-in had worked. A refused ingest
  (for example a `claude setup-token` token that was never pasted back) now shows on the agent's modal as "The
  <agent> sign-in didn't finish." followed by crew's reason (it never claims the agent is signed out: a refused
  re-sign-in leaves an earlier working sign-in in place), and the agent is free to sign in
  again. Success still comes only from the ingest plus the broker's fresh reading.

## [0.11.1] — 2026-10-18

A patch release: the run panel's team lines, ⌘K ranking, and two follow-ups from 0.11.0 (#852).

### Fixed
- **The run panel's watcher line counts like with like (#850, #852).** It reads "1 monitor per step · 2 seats watched", never "2 of 1 monitor"; a seat that watched any step reads as watching even if it was refused on its own step.
- **"Done by other helpers" credits a team step to the member that did it (#851, #852).** The lead's review re-claim no longer takes the step over.
- **⌘K ranks a command by the words you typed (#852).** A command whose label holds the typed words as written still leads; one that matches only as scattered letters follows the real results, so "tiny" + Enter opens the tiny-math hit. The `>` and `go:` scopes are unchanged.
- **The governance panel drops a load's answer after it closes (#852).** `GovernanceAudit` ignores a load that finishes after unmount or after a newer load. This was the teardown race behind the extra errors in the 0.11.0 release run.

### Changed
- **Search's wire types come from `wicked-crew-api-types` (#852).** `src/api/search.ts` re-exports them instead of keeping its own copy.

## [0.11.0] — 2026-10-18

A minor release: global search, New job's lead-agent picker, the run page's one right panel and its team view, and the rail's action row on every page (#842, #844, #847, #848). Contract: wicked-crew-api-types 0.128.0.

### Added
- **Global search, one modal.** The rail's Search, the phone top bar's Search, and ⌘K / Ctrl+K on any page open the same modal. Two or more letters ask crew's `GET /search` (wicked-crew-api-types 0.127.0). Requests are debounced by 150 ms, and a newer one aborts the one it replaces. Results are tabbed **All · Runs · Projects · Repos · Transcripts · Rules · Memories · Docs**, with a count on each tab. All shows each type's best five and a "See all" row; a tab pages its type with "Load more". Matches are marked in titles and in a snippet line. Enter opens the hit where studio shows it: a run or unit transcript opens its session (its chat when the daemon stamps one), a chat its session, a project its dashboard, a repo its page, a rule the Rules page, a memory the Memory tab filtered to its words (`?q=`), and a document the session that made it. Typed commands still come first, so a page name or `> New job` is one Enter away, and the `>`, `go:`, `p:`, `run:` and `repo:` prefixes work as before. With nothing typed, the modal lists your recent searches (this browser only). It says when nothing matches, when a source is still being read (and asks again), and when a source could not be searched. Against a daemon without `/search`, it matches what studio already holds and says so.
- **New job asks who leads.** The options step has a **Lead agent** picker: **Random** (the default; the engine picks when the job starts) or one of the helpers that is on and can take work. The lead does every step not handed to another helper; the others watch and check its work. The review step says who leads, and the launch sends `primary` only for a chosen seat, and only to a daemon that takes it (`GET /health.capabilities.launchPrimary`, crew#1077).
- **The run page says who is on the run's team.** The right panel's Agents and spend section shows who leads (and whether you chose it or it was picked at random, or took over after a failure), how many watch and why ("score 30 → 1 monitor"), each watcher's state, and the steps other helpers did or checked. A watcher that could not open is listed with its reason, never left out. It reads the run's team rows (`GET /runs/:id/team` and the live frames).
- **The rail's action row, on every page:** **New job** (labelled), then **Search**, **Chat** and **New project** as icons, each with a name and a tooltip. New job and Chat start in the project on screen, and their names say which.

### Changed
- **The wire contract is wicked-crew-api-types 0.128.0 (was 0.120.0).** `LaunchRunBody.primary` (the lead agent, crew#1077) now comes from the contract; studio's own declaration of it is gone.
- **The container sign-in window no longer says studio never sees your token.** claude's container sign-in now runs `claude setup-token` (wicked-core#1024), and its last step asks you to paste back the token claude prints. The paste goes from studio's terminal to the login container unechoed. The line under the terminal now says that studio never *shows* a password or token, rather than claiming studio never handles one.
- **Page headers name the page and keep only that page's own actions.** The Desk header loses its ⌘K bar, Chat and New job; a project's header loses New job and Chat and keeps Documents, Open repository and ⋯. Search, New job and Chat are in the rail on every page, including run pages and settings, which had none. The floating chat bubble is phone-only now (the rail is a drawer there). Testid successors: `desk-command` → `desk-rail-search`, `desk-new-job` / `project-new-job` → `desk-rail-new-job`, `desk-chat` / `project-chat` → `desk-rail-chat`, and the old search-mode label (`search-corpus-label`, `search-why`, `search-why-popover`) → `search-status`.
- **The run page has one right panel, in folding sections.** The Details panel (its one "Run" tab) and the ⋯ "Look underneath" sheet (17 tabs) were two right-side surfaces over the same run. They are one panel now, headed Details, with six sections: Now, Plan and steps, Changes and delivery, Checks and evidence, Agents and spend, and Record. Each old sheet tab is a smaller fold inside one section, and its reads start only when you open it. The section that matters for the run's state opens by default: Plan at a plan gate or while it runs, Changes when it finished or waits on a hand-over, Checks at any other gate, and Now alone (it says why) when it failed. A section with nothing in it yet is one closed line. What you open or close is remembered per run state in this browser. Headers are buttons with `aria-expanded`. The header's ⋯ is gone. A link that asked for a sheet tab (⌘K, a sign-in line, `#governance`) opens the panel at that fold. At a gate, Now has **Go to the question**. Step and helper sheets are unchanged.
- The panel overlay no longer runs 10 px off a 390 px phone screen.

## [0.10.2] — 2026-10-18

A patch release: each composer keeps its own helper choice, and a step's message never ends on an empty "Commands run" heading.

### Fixed
- **The New job wizard keeps its own helper choice, and the Ask drawer gets the helpers row its refusal names (#843, #840).** Helpers turned off in the wizard stayed off for every later Desk Ask, because both read one saved choice. When nothing admitted was left, the drawer refused with "turn one on in the helpers row", a row it did not have. Each composer now keeps its own choice: a job's pick never changes who answers an Ask, and an Ask's pick never changes a job. The Ask drawer shows a helpers row above its input until the chat opens. When the helpers left on cannot answer (out of quota, benched, signed out), the refusal names them and the daemon's reason.
- **A step's message no longer ends on an empty "Commands run" heading.** The run thread shows the first 14 lines of each step's report and cuts at the last blank line before that. In the governed-worker report, that blank line sits between `## Commands run` and its table, so every step showed the heading with nothing under it. A cut now drops any heading whose body it removed. **Show all** still opens the full report, table included.

## [0.10.1] — 2026-10-17

A patch release: the :7721 round-2 E2E defects (#837).

### Fixed
- **A finished run's page opens at its newest message (#834).** The thread treated any scroll it did not make itself as the operator's. When the run's step words filled in after the page opened, the browser moved the thread, and that move stopped the follow and was saved as "their place": the page opened 753 px short, and every later open came back short too. A scroll now counts as the operator's only after their own wheel, touch, key or pointer input on the thread.
- **"Approve with a note for the next step" no longer labels a retry (#832).** On an escalation whose approve re-runs the phase ("confirm to retry the phase", for example a verify FAIL), the approve-with-note arm now reads **Retry this step with a note**, and its title says the run does not move on.
- **An empty project's Needs you settles (#833).** The settled count's hold-still clock and last count were shared across every caller. The rail counts every run and a project's Desk counts its own, so on an empty project each reset the other's clock and the card stayed on its skeleton. Each counted scope now settles on its own.
- **A dead-seat gate says why, and offers what can work (#835).** When a run's seat cannot work (for example, out of quota), the gate reads "Copilot is out of quota — move the step to another helper, or stop?". It explains the cause on the card, with a link to sign another helper in. It no longer offers an approve, approve-with-note or send-back that only retries the benched seat; Reassign (when the job has another helper) and Stop remain.
- **Steer shows every rule's reach on its row (#836).** A global rule reads **Everywhere** (the Memory page's word); before, only a project-scoped rule showed its reach, and "everywhere" was hover text only.

## [0.10.0] — 2026-10-17

A minor release: the run page is a chat, Memory is its own Desk tab, and the UX round from the 2026-10-16 operator review.

### Added
- **Memory is its own Desk tab (#823).** `/memory` (and `?view=proposals`, also in ⌘K) sits beside Steer: tiles read the store's totals from `GET /memory/coverage`, memories can be edited (crew's `POST /memory/edit`) and memory proposals reviewed there. Steer is the enforceable rules and policy proposals.
- **Learn from a brand with a file you choose (#822).** For a PDF or an image, the Theme page's Learn from a brand offers an upload or file picker instead of a text box asking for a path on the service's machine (wicked-interactive's `PUT /d/:doc/api/theme/source`).
- **New job starts with chat on the chat's own page; agent turns are bubbles (#820).** Ticking "Don't show this again" and choosing chat in New job both land on the chat's session page.
- **Needs you is a designed inbox (#819).** One card with a mail list and a reading pane, a segmented folder control, and setup items for agents and memory, in every theme.

### Fixed
- **Desk reassign, hand-over and ask fixes from the :7721 E2E certification (#818; #813 #814 #815 #816).** A reassign no longer offers a seat the engine refuses (`WorkUnit.reassign_refused`), a reloaded refused hand-over draws its escalation card (`GateInfo.gateKind`), a failed run says why, and a closed ask shows its answers.
- **A QE review gate says why it stopped and retries the QE review only (#824; #761 #762).**
- **Launch wording (#825; #763 #767 #726).** One delivery wording per config, each job kind keeps its own words, and steps read in plain words.
- **Documents (#826; #765 #766 #768).** New document needs two helpers (one writes, one checks), the form is a real form, a document lands where it is filed, and a page with no version says what its draft is doing.
- **Plain words and offline behaviour (#828; #684 #734 #735 #733 #639 #713 #663).** Nothing writes while the service is offline, one notice per question, and the whole goal is one step away.

### Changed
- **Workspace and session pages are centred and constrained (#817).** One page measure (`--page-max`, `--page-max-narrow`, `--thread-max`, `--page-pad`) instead of per-page widths.
- **General settings drops the agents block; Not in a project is a project dashboard (#821).** Sign-in and agent setup live on the Agents tab.
- **A run's page is a chat (operator 2026-10-17: "Is that experience really a chat experience?").** One centred 768 px conversation: your messages as right-aligned bubbles, each agent's turn as a left-aligned bubble under its name. A run speaks in turns rebuilt from what crew records, so an old run opens on its conversation at the newest message: the plan (Approve plan / Edit / Not now inline while it waits), your answers, one message per finished step from its captured output, a question in the flow, one quiet "Working on Build…" line, and a final message in plain words ("Done. Tests pass (38), and codex reviewed and approved it. Pull request #12 is open.") with the pull request, Changes and Evidence as chips. The run's record is one Details fold under its messages; the details panel is closed by default behind the header's Details and now also says the status, times, delivery, why a run stopped and its record. Code blocks carry a Copy button. The plan card's button reads "Approve plan".
- **Site, README and the npm description say what ships today, in plain words.** The site hero no longer describes a "single runner" review fallback (a review on the builder's own agent is refused unless the job is launched with reduced assurance), and Memory is no longer described as part of Steering (Steer and Memory are separate Desk tabs). The hero and README lead with chat-first jobs, Agents-tab sign-in and sandboxed agents; the Desk board shows the real tabs; *Get it* names the container runtime; demos are described as captioned screen recordings with no voice-over. The package description takes effect on the next publish.

## [0.9.6] — 2026-10-16

A patch release: New job can start a chat instead.

### Added
- **New job can start a chat instead (operator 2026-10-16, DES-CHAT-FIRST-001 C5).** The job picker's footer has
  "Don't show this again — start in chat", with the note "You can turn New job back on in Settings → View." Ticking it
  saves the choice and moves you straight to a fresh chat, carrying anything you had typed and the project. From then on
  a plain New job (Desk, ⌘K, the rail, a project) opens a chat. Anything that names a job still opens the picker with its
  context: Learn, an editor plugin, a demo video, Draft epics, a composer's `/workflow-…`. Settings → View gets
  **Show New job** to turn it back. The choice is saved in crew's settings (`studio.composer.startInChat`). If the
  daemon doesn't keep the value it was sent, the switch says "Not stored … applies to this session only" instead of
  showing it saved.

## [0.9.5] — 2026-10-16

A patch release: the run page reads as a conversation from its first line, and shows a step being worked on.

### Changed
- **The run page reads as a conversation from its first line (operator feedback, 2026-10-15).**
  - **Kickoff bubble:** a run started outside a chat (New job, an added step) opens on your own bubble with the words that started it, instead of a status card under a header. A chat crew has closed (reclaimed: no scope, no messages) gets the same bubble from its runs' words, so it no longer opens on a card alone. An Ask run's scope briefing is never shown as your words.
  - **Working line:** while a step executes, the thread's foot says so: the helper's name with "working", then "Working on <step>…" with a live dot, announced politely to screen readers. Nobody has to type again or click because nothing seems to move. A run Needs you holds, a finished run, and a chat already showing its own "thinking" line get no working line.

## [0.9.4] — 2026-10-15

A patch release: a run Needs you holds reads as waiting on you across the Desk, never "working".

### Fixed
- A run Needs you holds (a stall, an orphan, an open question, a steer hold) reads as **Waiting on you** across
  the Desk (#805). Before, its DTO still said `executing`, so the Runs tab, the rail, the Report, the Watchtower and
  the peeks called it working beside "Running now 0" and "nothing is working on it". One mechanism now: App marks
  such a run (`markHeld`, a client-side copy) and `statusWord` reads the mark, so every surface that names a run's
  state agrees. The peeks and the Desk sheet stop treating its step cursor as live work. A run at a gate keeps
  "waiting on you", and the wire status, gate logic and actions are unchanged.

## [0.9.3] — 2026-10-15

A patch release: the project page builds the project's code graph, a question card names the seat that asked, and the Desk no longer calls open chats "runs working".

### Added
- The project page builds the project's code graph (#802). The Repositories section shows the graph's
  standing in crew's words and a **Build code graph** button (**Refresh code graph** once it is built)
  that calls `POST /projects/:id/graph/refresh` — the control crew's chat scope names ("build it from
  the project page"). The button says it is building until crew answers, then shows what was indexed
  and names any repository that could not be (#803).

### Fixed
- A run's question card names the seat that asked. With helpers, the card read "Codex · is asking" for a question a pi
  helper asked: it named the seat running the run's current step. It now reads the asking seat from the question
  (`seat`, from wicked-core's ask frame), else the asking step's seat (`ord`), and only then the current step's seat, as
  before. Kept across a reload when the daemon returns them on `GET /runs/:id/elicitation` (#801).
- The Desk's "Nothing needs you" line no longer counts an open chat as a run working. It read "5 runs working" beside
  "Running now 0 · nothing executing": the five were chats waiting for their next message. A paused run read as working
  the same way. The calm line and the Desk's Alt peek now count by the Running now card's own rule ("N runs working, M
  chats open", "nothing running right now; M chats open", "· N running · M chats open"), and the card's note says
  "working now" / "nothing running", since it also counts runs that are still planning (#804).

## [0.9.2] — 2026-10-15

A patch release for crew 0.12.1: a repository whose onboarding couldn't start keeps its project and says why, and an Ask chat whose repositories changed asks for a new chat.

### Fixed
- Registering a repository whose onboarding can't start (for example, a missing tool on the daemon's PATH) keeps it in the chosen project and says why on its page, with Re-run onboarding (#797, wicked-crew#1019).
- An Ask chat whose project gained a repository after it started says so and asks for a new chat, instead of an error (#799, wicked-crew#1020).

## [0.9.1] — 2026-10-15

A patch release: a failure because QE acceptance is required says why and links to the setting that turns it off (#793), a fallback judge is named on receipts and the verdict card (#792), and fixes to the built-in editors, the Ask dock header and the QE-off status line.

### Added
- **A fallback judge is named** (#792): when the engine seats a fallback judge because the preferred one was benched or unavailable (`AssuranceReceipt.judgeFallbacks`, wicked-crew-api-types 0.121.0, read defensively), the receipt's who-line on the gate row, the deliver card and the delivery panel shows the engine's own line instead of a plain "judged by". The verdict card names the fallback judge, and a delivery keeps its other judges.
- **A failure because QE acceptance is required says why, and links to the switch that turns it off** (#793). Wherever crew refuses something because QE acceptance is required, studio shows one calm warning instead of crew's raw sentence (which stays under Technical details). It says what failed and why ("Not started: this job needs QE acceptance", "Not delivered: QE acceptance hasn't passed. Nothing was pushed."). Then, only when this computer's service reports `qeAcceptance: 'required'` (read fresh from `GET /health` for each refusal, and again when the window regains focus), it says QE acceptance can be turned off in Settings, with a link that lands on the "Require QE acceptance before delivery" switch (`/system#qe-acceptance`: scrolled to, focused and ringed). A refused delivery is told that the switch applies to jobs started after it, because a running job keeps the decision it started with. When QE acceptance is already off, the warning says the job keeps the requirement it started with and what else to do, and offers no link. It covers a launch refused in the composer and in the New job wizard (crew's 400, matched on `code: 'qe_acceptance_required'`, or an older crew's sentence on both of its fixed parts), the deliver card, the gate row and the reassign control after a refused approve, the stranded card and the Delivery card after a refused post-hoc deliver (crew's 409 `qe_acceptance_required`), a deliver card that is waiting on QE acceptance before it is pressed, and, in a short form, the decision toast and the approvals bar's failure rows.

### Fixed
- Built-in editors run on protocol 2 when crew serves them (#794): the host reads the registry's surfaces in the parsed wire form (`full.modes: null`, `options: null`) instead of refusing them and falling back to protocol 1 (wicked-studio#791).
- The Ask dock's header names the project it reads (`Tiny tip r3 · 1 repo`), not its raw id, and a resumed chat no longer shows a cut-off "scope: not stated…" (#795, wicked-studio#789).
- A job launched with QE acceptance off in Settings says "QE acceptance: off on this computer (Settings)" on its own line under the status, which no longer gets cut off (#796, wicked-studio#788).
- **A launch refused because QE acceptance is required is sent once** (#793). The composer's fallback for a pre-0.18 daemon re-sent a launch without `deliver` whenever a 400's message mentioned "deliver". Crew's QE refusal mentions it, so every refused launch was posted twice (crew refuses the second one the same way, since `deliverGate: 'auto'` stays on it). A QE refusal is never retried.

## [0.9.0] — 2026-10-14

The editor stack on protocol 2: every first-party editor (Page, Slides, Document, Video) and the MCP inspector is a `wicked.editor/2` plugin, drawn by the host as a card, an options panel and full screen; the run page is the chat; and QE acceptance can be turned off in Settings. Pins `wicked-crew-api-types` 0.120.0.

### Added
- **The host surfaces** (#775, H2, H7): PluginCard (the card in the thread, with host chrome and the plugin's declared actions), HostPanel (the Run tab, plugin and host tabs, host-drawn controls; a ribbon below 1200 px) and FullShell (the same frame at full screen, with Simple/Advanced and a chat drawer), all drawn from the plugin's declaration. The editor test page shows the three surfaces.
- **The run page is the chat** (#776, H3): who responded on every turn, the host panel's Run tab, and the run host context the cards share. A plugin's frame has 90 s to load and then 3 s for `plugin.ready` from its load, so a daemon slow to serve a bundle no longer tears a healthy editor down; a tab picked before the handshake is the one the options frame opens on.
- **Page and Slides on protocol 2** (#777, H4): Page's card is the page preview (a click points at an element for "Ask about this"), its options the Style tab, and full screen the editor (Simple edits words, Advanced adds colours and Remove). Slides' card is the current slide at 16:9 with prev/next; options are Style and Speaker notes; full screen fills the canvas at 16:9, marks content cut off past the slide, and offers Fit | 100% and true full screen. Review is a host tab. The **Style tab** applies interactive's built-in themes, colours and fonts as one `theme.set` each (permission `artifact.theme`).
- **Document, a protocol-2 editor** (#778, H4b): `wicked-doc` (kind document) with the Style and Coverage tabs. Coverage lists the repository's requirements and where the document mentions each; a click points at it.
- **Video, a protocol-2 editor** (#779, H6): `wicked-video` (demo videos and walkthroughs). The card is the player with chapter chips; options are Chapters (reorder, rename, trim, take), Captions and Theme; full screen has Simple and Advanced (trim handles, take picker, Text and Theme inspectors). Chapter edits are versions the host checks against the cut's chapter list; Re-record stays a host control.
- **The MCP inspector on protocol 2** (#780, H5): the card holds the tool list, the argument form, Call and the result; options are Resources, Prompts and Log; Advanced adds the raw JSON-RPC. One call at a time; a stale reply is ignored.
- **QE acceptance off in Settings** (#785): Settings › General › "Require QE acceptance before delivery" (crew's `SystemSettings.qeAcceptance`). When the service has it off, the New job wizard and the chat launch form say so calmly instead of offering the skip, send no skip (the service adds it, labelled), and keep Force for one job.

### Changed
- `wicked-crew-api-types` 0.116.0 → 0.120.0 (still pinned exactly). The local typings that waited for it (`qeAcceptance`, `councilSize` and `deliverIdentityLogin` on the settings, and an editor's `surfaces`) now use the contract's own types.
- A project's Steer, Agents and Evaluate tabs no longer carry the "applies to every project" notes (#784).

### Fixed
- **A host Approve beside an artifact is offered only for a plain pre-run review gate** (#787). Before, a late join could approve a delivery gate from an artifact card without its push disclosure. Every other gate is answered on its card in the thread. A run's recording no longer shows an empty Versions tab, and the presenter's script is editable again at the plan gate.
- **Protocol-2 packs can pass conformance** (#776). Studio's conformance page (`/editors/conformance`) ignored `surface`, `tab` and `mode`, so every protocol-2 instance it hosted was the card, no pack could pass cases 14 and 15, and crew refused the install. It now mounts the instance it is asked for and reports the options values it accepted.
- **Editor reliability** (#787): a group replays its latest pointing, so Options opens on the slide you picked; a write from the Options panel (a theme, a speaker note) gets the card's edit line and Undo; a helper's new version no longer clears an unfinished paragraph edit (it applies when the edit ends); the run page's "checked at 0:34" chips seek the video in the walkthrough card again; the MCP inspector page draws the plugin through the shared host surfaces.
- **One "Agents ready" count** (#786) on the Desk and the Agents tab, from the same readings; while an agent's sign-in reads unknown, the Agents tab re-reads the roster every 15 s (at most 8 tries in a row). Tile notes wrap.

## [0.8.0] — 2026-10-14

Desk v2: one Desk with Work, Report, Understand, Steer, Agents and Evaluate tabs; the Steer, Evaluate and Agents tabs rebuilt on real data; Slides for decks; a clearer run page; and editor plugin protocol 2 on the host side. Pins `wicked-crew-api-types` 0.116.0.

### Added
- **Slides, a built-in editor plugin for decks** (`wicked-deck`, DES-PRESENTATION-EDITOR-001 P-D1). A deck opens in it instead of studio's own editor:
  - a filmstrip of the slides in document order, numbered by their place. Before, a moved slide kept its old number;
  - the current slide shown large, with ← → / PgUp / PgDn / Home / End, and a number then Enter in the filmstrip;
  - add a slide laid out like one of the deck's own, duplicate, move (drag, or ⌥↑ / ⌥↓) and delete (⌘⌫, never bare Backspace). Each is one version with Undo;
  - speaker notes under the slide, saved when you leave the field. A version that landed meanwhile is never overwritten;
  - typing on a slide's text, as in the page editor;
  - Present, full screen, where ← → and Space move and Esc leaves.

  It is listed on the Plugins page, and "Try it on a sample deck" opens it in the editor test page. It needs wicked-interactive with deck operations (#293). On an older engine it says so.
- **Deck review at full size**, drawn by studio beside the editor:
  - Approve or Ask for changes (with a note) per slide, on the version shown. An approval carries forward only while the slide is unchanged; otherwise it reads "Approved on version 4 — changed since". Approvals are a record of review and don't hold up delivery;
  - the deck's audience (Executives, Engineers, Customers, or your own words) can be recorded, or the deck rewritten for it. That starts one helper run over the slides and opens as a proposal: compare it slide by slide, then Keep it or Drop it. Drop puts the version it adapted back.

  This needs wicked-interactive's review store (#294).
- The Plugins page opens real documents in the built-in editor. Its row lists the documents it opens, newest first, and a click opens that document full size in the editor, with its versions, instead of only the sample page. Written documents still open in studio's own editor, and the row says so.
- **New job › Demo video** (#749, closes #664): a way back in to the demo recorder. The same form opens from ⌘K "New Demo", a deck or document's header, and Made › Videos.
- The app builder ("Vibe") is listed as coming soon on the Plugins page and at the end of the New job cards. It is disabled and links nowhere: apps are built by pipelines today.
- **The Steer and Evaluate tabs, rebuilt** (#758). Steer is one surface for `/rules`, `/steering/dashboard` and `/steering/policies`: rules in force, proposals and caught-in-the-last-eval tiles, the seven steering types as filter cards with a severity bar, the rule list (In force, Proposals, Retired) with search and Retire, import, add with chat, a health card, and "Edit as a table". Evaluate has Caught, Gaps and False alarms tiles, Run evals, coverage by steering type, gaps to close with **Draft rules** (it fills the steering assistant's composer; nothing is sent until you press Send), every behaviour with its nearest rule, and the run history. A failed eval read says so instead of "no eval yet".
- **The Agents tab** (#759, DES-seats-page S3 + S4): one row per AI agent on crew's `/roster`, with its sign-in, whether it is ready for work, how its actions are checked, its version and its fixes; each agent opens one modal. Check now re-checks that agent on the service (`GET /roster?refresh=`). A new install that is not ready yet opens on the setup steps. `/agents` and `/everything?tab=helpers` open the tab.
- **Sign in and Sign out in a login container** (#782, login scheme C4): for an agent crew marks `sign_in: 'container'` (wicked-crew#1006, under `WICKED_SEAT_FLOOR=container`), Sign in opens the agent's login container in studio's terminal over crew's PTY, in a window over the agent's modal, and the result re-checks the agent; Sign out signs it out through crew. Every other agent keeps the copy-the-command steps.
- **Editor plugin protocol 2, host side** (#773, `wicked.editor/2`): a plugin declares its inline card, its options tabs and full screen (with optional Simple/Advanced), and the host renders them from the declaration. Protocol 1 plugins keep working through a mapping. No UI change yet.

### Fixed
- A document opened from Everything made (`?open=`) now opens in the editor its recorded style picks. It had passed the document's kind as its style, so an unstyled or page document opened in studio's own editor instead of the built-in plugin, and a page document opened from a `kind=documents` address was not found.
- Picking a version of a document opened on the Made list shows that version. The list had no address to write, so the pick did nothing.
- **The run page says what is happening** (#760): a closed-chat ask run shows its open question with Approve / Approve and steer / Stop; the decision card sits right under the status sentence; a failed run says Failed everywhere and gives the engine's own reason when no step was refused; the status names the step ("Waiting on you at Test", "Failed at Build"); one step is marked now / waiting on you / stopped here.
- A worker's open question survives a page reload (#769). An accepted review on a distinct agent counts as a check, so "nothing checked" shows only when nothing was (#770). A deck rewrite whose edit run ended with no new version says it stopped and offers Try again (#771). A demo video beside the thread fills its pane at 16:9 and the thread clears it; inline it is 16:9 up to 720 px (#772). (#774)
- The Agents tab's tiles show their numbers inside the Desk (#783).

### Removed
- The deck branch of studio's own document editor, and its slide strip. Decks open in Slides.

### Changed
- The Desk is rebuilt as one system with six tabs, each with its own address (`/?tab=`). **Work** (the default) puts Needs you first, as an inbox with a reading pane. Each decision is answered there with its own choices, and failures get Retry, Open job and Mark done. Four stat blocks sit beside it (Running now, Failed, Agents ready, Spend), each opening its list, with a live stream of what is happening on every job below. **Report** has the time range, project, agent, workflow and group-by filters, stat tiles, charts (rounded bars, gradient areas, a donut; built on Recharts), Improve this, and ready-made questions that open Chat. **Understand** sets agents, workflows, jobs or projects side by side and can start a governed analysis of them on the Learn workflow. **Steer**, **Agents** and **Evaluate** host Steering, the Agents page and Evals. Their old addresses redirect to the tabs, keeping deep links. The rail's Workspace group is now Skills, MCP, Plugins and Repositories. Watchtower opens filtered from `?filter=`.
- The light theme is easier to read: secondary text and timestamps are darker (at least 7:1 on cards, and the quietest labels at least 6:1 everywhere), cards stand off the page with a hairline and a soft shadow, and the page sits a clearer step under the cards. The dark theme is unchanged.
- The built-in editor plugin is named "Document" (was "Page editor").
- New job opens on a grid of cards, one per kind of job (the same jobs, in the same order), each with a small line drawing, its name and its purpose. Four cards across and three rows in view, with the rest scrolling inside the dialog. Two across below 900 px wide and one on a phone. Arrow keys move across the grid and Enter picks. The dialog is a little wider.

## [0.7.13] — 2026-10-12

The front door: a mission-control Desk, a project dashboard, and a Workspace rail without Product or Testing.

### Added
- The Desk is attention-first mission control. One sentence says what started, what waits on you, what is running, what failed and what waits on review. A pulse band (7 / 30 / 90 days) shows jobs started, waiting, failed, delivered, typical job and spend. Needs you is split into Decisions, Failures, Also worth a look and To review. The bottom composer is replaced by a ⌘K bar, Chat and New job. The rail badge counts decisions and failures only (#741).
- The project page is a dashboard: quick actions (New job, Chat in this project, Open repository, Documents), How it's going (jobs by state, started, delivered, quality checks passed, typical time, spend), and a three-step "Get this project going" for an empty project (#742).
- A Plugins page (`/plugins`) lists editor plugins, opens one on the editor test page and starts the editor-plugin workflow; it was under Settings → Developer → Editor plugins (#744).
- The project dashboard has a Requirements section and a list page (`/projects/:id/requirements`); Draft epics is a launch-wizard job with a choose-requirements step (#744).

### Changed
- The rail's Workspace group is Steering, Skills, MCP, Plugins, Evals, Repositories, General settings, with Health at the foot. Health is tinted by state and always says its state word. "Additional settings" is now "General settings" (Configuration, Workflows, Theme); "MCP tools" is now "MCP" (#744).
- Studio pins `wicked-crew-api-types` 0.114.0 exactly (#743).

### Removed
- The Product page: `/product` redirects to the project dashboard's Requirements section (or See everything › Projects). The rail's Testing link: writing tests is the wizard's "Write tests" job, and `/testing/campaigns` opens it (#744).

## [0.7.12] — 2026-10-12

Watchtower.

### Added
- New Approved and Rejected filters list your gate answers (approved, approved with a note, rejected, sent back) with the session, step, time and note, and an Open link to the session (#739).

### Fixed
- Finished and Delivered now list runs that ended before finish times were recorded, dated by when they started. Every empty filter says why and offers Show everything. A failed session read shows a banner instead of an empty list (#738).

## [0.7.11] — 2026-10-12

### Fixed
- The rail's Workspace links are visibly smaller and muted, under a small WORKSPACE header (#736).

## [0.7.10] — 2026-10-11

Plain words, and a deliver card that never offers a refused delivery (reel UX gate findings).

### Fixed
- A run that needs QE acceptance and hasn't passed it no longer offers Deliver; it says what to do instead. Health, the session sheet and System speak of helpers and checks, not seats, judges and councils (#731, #724).
- Gate notices are a strip above the page; the move menu fits the window; New project fields are stacked; the needs count no longer changes while it is still loading or while a read fails (#730, #722, #723).

### Changed
- Settings pages keep one name each across the rail, the settings overview, ⌘K and the page title (Configuration, Additional settings, Steering, Evals); notification choices use the shared segmented control; the Workflows page names workflows in plain words (#729, #725).

## [0.7.9] — 2026-10-11

opencode is opt-in.

### Changed
- opencode is opt-in in the launch wizard and the helper rows: unticked with "opt-in: known to stall" until you pick it (#721, with wicked-core#907 and wicked-crew#980).

## [0.7.8] — 2026-10-11

A launch wizard, a Settings page, and plain words where paths and jargon used to lead.

### Added
- Starting a job opens a launch wizard (what, where, options, review) from the composer's `/` menu, ⌘K New job, Learn and Settings; the inline launch strip is gone. Capture's controls use the shared button and field styles (#719).

### Changed
- The rail's Workspace links are a smaller tier. "Additional settings" opens a Settings page. Health is last. `/health` Governance speaks plain words, with paths and log lines behind Technical details (#717).
- Session cards say in plain words how many checks didn't run. Repository cards and delivery notes no longer show file paths up front; they are under "Where it is" (#718).

## [0.7.7] — 2026-10-11

The learn walkthrough asks follow-ups, and the rail's project icon opens the project.

### Added
- The learn walkthrough's gate offers "Ask a follow-up", a multi-turn loop until you approve (#714, with wicked-core#899).

### Fixed
- The rail's and the Desk cards' project icon opens the project dashboard (`/projects/:id`), not the requirements flow; "Not in a project" gets an open icon to See everything › Projects (#715).

## [0.7.6] — 2026-10-11

Every section passes the UI contract (S1–S6): plain words, honest counts, one status line, no engine internals on the default layer, and phone layouts. A running session can be stopped from its own page.

### Fixed
- A running session can be stopped from its own page (with a confirm). A session whose runs can't be read says so with Retry instead of loading forever (#710).
- See everything never shows "0 runs" when it couldn't read your work. Rows say one status word and keep their actions in one menu; helpers are described in plain words; the page works on a phone (#701, S4).
- Session page, sheets and run files/events no longer show engine internals in the default layer. Sheet tabs overflow into More. The diff viewer never hangs on a late or empty answer. Failed runs offer Resume and Start over. Ask threads say who answers and who checks it in plain words (#699, S2).

### Changed
- The Desk, the Watchtower and ⌘K adopt the UI contract: honest needs counts, one offline banner, one gate toast with a count, standing instructions in plain words, and phone layouts (#706, S1).
- The composer and the launch form name each helper once and never offer the judge seat; a session's workflow launch defaults to the session's repository; one focus ring on the composer; the launch form's deliver notice shows home paths as `~`; `/runs/new` controls use the shared field styles (#700, S3).
- Steering and Testing follow the UI contract: the Testing bar is honest at 0, the KPI tiles became facts lines, the rules and grid pages have one name each, proposals and memories have no raw ids, and on a phone the assistant is a sheet (#708, S5).
- Repositories, repo detail, project and Product pages, then Skills, MCP tools, Workflows, Theme, System and the not-found page, use the current design language: plain words, one status line, labelled controls, no internals on the default layer, and phone layouts (#703, #707, S6).

### Added
- Any session in the rail or on the Desk can be moved into a project, or back to "Not in a project", from its move button. The Desk's "New project" is a real button (#705).

## [0.7.5] — 2026-10-11

studio works on a phone, on shared UI primitives; a tidier left nav and a Health page; the Learn page; editor plugins in Settings; Council size; the moved addresses are retired (X1).

### Added
- The Learn page (`/learn`): learned topics per repository, with freshness and refresh schedule controls (#696).
- Settings → Developer → Editor plugins: lists the editor plugins (built in and installed) with what each can do and a button to open it in the editor test page, and adds **Create an editor plugin** (seeds `/workflow-editor-plugin` in the Desk composer). The editor test page lists the installed editors when none is named; the conformance host is off ⌘K (#691).
- Settings → Reviews → Council size (1–5, default 3), saved as the daemon's `councilSize` (#694).

### Changed
- studio works on a phone: below 768 px the rail is a drawer behind a menu button. The shared UI primitives and tokens the section updates build on (#692, closes #680).
- The left nav is tidier: Health is a link to a new `/health` page with a status dot and word; "Additional settings" is a real button with links only; a Workspace group sits under a separator; project headers have "New work in" and "Open" quick buttons; "+ Start something" is gone (#693).
- Helpers no longer show a "(judge)" suffix in their names; text fields get a proper inset and readable typed text (#698).
- Filter bars on Steering, Testing, Skills and Repositories use the shared field and chip styles, and empty filters are hidden (#695).
- The slash-launch strip is one tidy row: the workflow is named once, the Repository and "Ask me" controls are labelled, "Deliver when done" is a switch, and a missing repository shows as validation on its control. The /runs/new form uses the same gate wording (#697).
- **X1 — the moved addresses are retired.** `/work`, `/projects`, `/chats`, `/execute`, `/vibe`, `/demo`, `/make`, the bare `/runs`, `/runs/:id[/timeline]`, every `/p/:id/…` project-shell address and `/chat/…` no longer redirect; they show the not-found page, which keeps the typed address. Every link studio builds points at the current address (#690).

## [0.7.4] — 2026-10-10

An archived run opens to its record (studio#675), and the workflow builder saves presets (X-MIG M11 studio B).

### Fixed
- Opening an archived run from See everything › Archived shows its record, marked Archived, with Unarchive available. Before, the session waited forever on "not in the run index yet" (studio#675, #678; governed run cdfa0a49).

### Changed
- The workflow builder saves presets: steps over the engine's phase catalog, saved with `PUT /presets/:name`. A step can raise its entry's gate and flags but not lower them, and built-in presets are read-only (edit one as a copy) (#677).

## [0.7.3] — 2026-10-10

The compact `/` and `@` menu (studio#674).

### Fixed
- The `/` and `@` menu shows each row on one line: a muted prefix, the key in bold (once), and an ellipsized description, with the full text on hover. The menu stays inside the viewport with an internal scroll, is fully visible on narrow screens, and marks the active row clearly in light and dark. The same menu serves the Desk composer, a session's composer and the launch form's problem box (studio#674).

## [0.7.2] — 2026-10-10

The QE acceptance decision (wicked-crew#941, wicked-core#861) and the incomplete-inventory note (wicked-crew#721).

### Added
- The run's **QE acceptance decision** is shown on the session, on every gate and on the delivery. It reads one of: required; waived (score N), with the reason; or skipped by the operator, with the reason (studio#672).
- The launch form offers **Skip QE acceptance** (a reason is required) and **Force QE acceptance** for workflows that change the application: feature, bug, migration and mcp-server. In crew 0.9.3, `deliverGate: "auto"` on those workflows needs an explicit skip (studio#672).
- The run record says when an enumerating step's inventory is incomplete: partial or unreadable claims, or unit outputs that could not be read. It reads this from crew's `GET /runs/:id/inventory` (studio#667).

### Changed
- `wicked-crew-api-types` 0.106.0 (studio#672).

## [0.7.1] — 2026-10-10

The final-codebase zip and the credentials-missing state (wicked-crew#720).

### Added
- Every run with a final-codebase zip offers **Download code (.zip)** in its thread and its run record, whatever the delivery outcome: delivered, push refused, credentials missing, wrong account, lift conflict, or a run that failed after building. The link carries the zip's size and sha256 (studio#668).
- A deliver phase refused for want of GitHub or Azure DevOps credentials says so, names what to set, and says that approving the deliver gate retries it (studio#668).

## [0.7.0] — 2026-10-10

Assurance (wicked-core#850): every gate row and the delivery carry the run's assurance receipt (studio#657). A creator-seat refusal offers the explicit "Run with reduced assurance" opt-in, which the launch form and the composer also offer on a one-seat launch, and a post-hoc hand-over that nothing re-verified is labelled unverified (studio#658). Also: the Product view (studio#655), Coverage and Domain on the project page (studio#653), the consent gate's install choices (studio#648), a gate that says whether the diff changed since your last decision (studio#644), the composer's helpers row (studio#645, #649, #652), and the waves 4–5 fixes since 0.6.8.

### Added
- Every gate row and the delivery carry the run's **assurance receipt**:
  - what was required and what ran;
  - who built and checked the work, and whether on separate seats;
  - what was skipped, and the tree and attempt.

  A floor-only approval reads differently from independently accepted work. A reduced-assurance run says so on the session, the gate and the delivery. A gate held for a missing judge reads "Waiting for a judge seat", with the sign-in move (core#850; studio#657).
- The dead-seat gate's creator-seat refusal says why the run stopped and offers **Run with reduced assurance**. That opens the launch form with the brief and the opt-in ticked, and nothing starts until you launch. The launch form and the composer's `/workflow` row offer the same explicit opt-in, with its disclosure, on a one-seat launch. A ticked opt-in is never silently dropped. A post-hoc hand-over that nothing re-verified is labelled "Unverified delivery", and the delivery shows the QE acceptance check (core#850 EX-01, EX-03, EX-04; studio#658).
- A **Product** view (rail → Product) lists a project's requirements across its repositories, and **Draft epics** starts a governed compose run that opens in its session (#157; studio#655).
- The project page shows **Coverage** and **Domain** across the project's repositories, read from crew's project folds. Every repo is listed, with crew's reason when it could not be read (#158; studio#653).
- The **consent gate** offers the engine's install choices (Install for workers / Also install into my CLIs / Decline). Each lists the files it would write, and names the operator's own files as such (core#820; studio#648).
- Gate rows and the hand-over card say whether the diff changed since your last decision on the run, and which files differ (#244; studio#644).
- The Desk and session composer show which helpers a send uses and let you leave some out. A `/workflow-*` launch and an Ask's first send carry only those seats (#631; studio#645).
- The plan editor offers a lower-only worker pool on a step (#617; studio#628).
- The launch composer says "Starting… Ns" and offers a run that started while its POST is still outstanding (#404). The discipline skill shows on the composer, System and the unit line, and a `base_skill_refused` launch renders its remedy (#275; studio#643).

### Changed
- The deliver consent line reads the unit's structured card and amendments (api-types 0.100.1) instead of re-parsing the description. The hand-over's Delivery details list its approved intent amendments (core#686; studio#642).
- An `@helper` chip picks who answers without rewriting the question (#631; studio#649).
- Roster reads fold onto `useRoster`. The Continue-in-Build headline redacts every absolute-path shape and reads as one line (#311; studio#638).
- Internal: the document-thread store drops the bare-frame hold and the unused generation-silence budget. Project-less interactive frames file under Unfiled at once (#245; studio#637).
- The run-lifecycle browser suite (LC-1…LC-5) runs again, on the session thread, in CI's journey shards (#312; studio#647).
- README and site describe the one Desk shell, sessions, project scope and the evaluator≠creator honesty labels; wicked-web re-pinned (studio#656).
- README and site describe the Product view and the assurance receipt and reduced-assurance opt-in; the site board gains the product panel (studio#661).
- Dependencies: consolidated patch bumps (source-map-js 1.2.2, site sharp 0.35.5) (studio#629). The api-types pin is 0.102.0 (studio#658).

### Fixed
- Ask thread: the run-block header now shows the plain title ("A conversation about \<repo>") instead of crew's raw "# Chat scope" heading (studio#585; studio#630).
- The session composer says Send starts a separate Ask while a run here is live (#606; studio#628).
- Session gate rows offer Send back only where the engine accepts it. Details never print the engine's ` ||| ` marker. A team dispute's Send back carries the unresolved findings (#627, #571, #547; studio#634).
- A refused hand-over is answerable in the session thread. It leads with the remote's reason and says what Deliver again re-pushes: branch, repository and diffstat (#403; studio#641).
- An Ask's PA failover is said in the thread even when the first helper never answered. A chat's thread has its own Stop, with 10 s to undo (#631; studio#652).
- New document (Everything › Made) chooses its council again. Seats that will not answer are left out and named, the choice rides the create as `clisJson`, and Create waits for the roster (#302; studio#635).
- The session artifact no longer offers Export on the v0 placeholder. The files already exported for the shown version are listed from the bridge, so downloads survive a reload (#236, #234; studio#636).
- Everything › Made shows the grounding chip on documents listed from the daemon-wide index, not only on the per-project fallback (crew#896; studio#640).
- The Test landing lists the single-repository tests it launched, and a cancelled run no longer counts against the pass rate. An all-cancelled campaign reads cancelled (#216; studio#646).
- Paths print as `~/…` and `$TMPDIR` instead of the operator's home and temp directories in Gate Details and the Health rail (#650, #651; studio#654) and on the Skills page (#560; studio#632).
- Site: no scroll snapping under prefers-reduced-motion; wicked-web re-pinned to dcf9b5e (#554; studio#633).

## [0.6.8] — 2026-10-09

S19 names a workflow by typing it: `/workflow-<key>` in the composer (S19a, studio#614), and the workflow buttons give way to the same grammar on the launch form (S19b, studio#620). Also: gate-row follow-ups (studio#619), the System page's Log out through the daemon, linked issues on the launch form and surface fixes (studio#621), the composer and worker-pool follow-ups (studio#624), and the steering form's rule-type label (studio#625).

### Added
- S19a: a workflow is named in the Desk composer by typing `/workflow-<key>` as the FIRST token, and Enter launches it (DES-STUDIO-REBUILD-001 §5.5/§5.7). The keys come from the daemon — `GET /workflows` ordinary defs plus the project scope's `GET /presets`, never authored in studio — and a system flow is never offered; `/workflow-` opens two groups, **Start work** (the workflow rows, first-token only) and **Add a step** (the phase rows), with the menu line derived from the catalog ("2 phases: recon → build"). Picking a row drops the token and names the work in one `/workflow-<key>` chip (a second pick replaces it, `×` or Backspace in the empty box removes it) plus an options row for the repository, the gate (the form's First gate / Every unit / No gates posture select) and Deliver; Enter with no chip takes the Ask path unchanged. The composer performs the launch itself — `POST /runs` with `{problem: <intent>, workflow, repoRef, projectId?, clisJson, humanConfirm, deliver, deliverGate?, chatId?}` — `humanConfirm` read off the SAME launch preview the form uses (the `before:N` shift past the PA's scope step included, so the composer and the form can never disagree), and it opens the new run's session. The no-repo refusal and its ready line moved from `ChatInput.tsx` into pure `launchModel.ts` helpers shared by the launch form (no behavior change); `capabilities.deliverGate` gates the `deliverGate: 'auto'` opt-out and `capabilities.chatIdOnLaunch` gates the `chatId` so a chat session keeps its provenance. Refused with no repository, nothing is posted. (studio#614).
- The launch form shows the linked issues a workflow launch will append — "N linked issues will be appended (≈K chars)", each issue with a leave-out toggle sent as `excludeLinkedIssues` (gated on `capabilities.linkedIssuesExclude`; a preview error is a line, never a blocker) (studio#596, crew#825; studio#621).
- A failed run offers **Resume** in its session block (one `POST /runs/:id/resume`, the refusal said beside it); Retry stays the start-over (studio#615; studio#619).
- The run record shows each unit's worker pool ("build: pool 3 · seated 2 · monitors claude#2"), and a pool seated short names its missing instances and the remedy (studio#617, wicked-core#810; studio#624).
- "Fix with a note" on a read-only phase's floor gate — a seat other than the phase makes the fix, then only the floor re-runs; the `floor_fix` rework is narrated and the gate's floor note shown (studio#612, wicked-core#782; studio#619).

### Changed
- **S19b:** the workflow buttons go and the launch form takes `/workflow-<key>`. Removed: the launch options' "Choose workflow" select, the "Detected: <wf> workflow · Apply" banner and the Desk's "Start something" row. The launch form's problem box takes the composer's grammar (a leading `/` opens the same "Start work" menu; the pill reads `/workflow-<key>`); the Desk shows a quiet "Type / for workflows" hint under its composer with Capture beside it; ⌘K "New Build" puts `/workflow-` in the composer with the menu open; a saved preset's line says "launch it with /workflow-<name>". Removed testids map to successors (`launch-workflow`, `desk-start-chip` → `composer-menu-item`; `desk-start-row` → `composer-hint`) (studio#620).
- System › CLI seats › **Log out** runs the seat's own logout through the daemon (crew 0.8.9 `POST /seats/:cli/logout`); studio no longer derives a command, and a 404 hides the button. The api-types pin is 0.99.0 (studio#621).
- The session gate row reads the engine's restored-tree gate as a **retry** (Retry / adopt the edit / Reassign / Stop, no Send back) (studio#600; studio#619).
- No Send back is preselected when an agent judge refused a review its evaluator passed (studio#601; studio#619).
- A pre-run gate reads "Start the <step>?", no longer like the step's output gate (studio#606; studio#619).
- A deliver gate re-opened after a failed hand-over says so ("The last hand-over didn't work", "Deliver again"), every deliver card can **Stop the run**, and "Not now" says the question stays open (studio#606; studio#621).

### Fixed
- A gate answer past its undo window survives a tab close (`keepalive`), and leaving the page while one is in flight asks first (studio#606; studio#621).
- No Reassign on a Tool unit's gate (studio#606; studio#619).
- Everything › Projects is styled: the Active / Archived chip lens, a titled card, button controls, no dangling separator (studio#613; studio#621).
- The version lens's "Back to the working version" is clickable, and version rows read "18h · Make this the working version" (studio#616; studio#621).
- The look-underneath sheet's Activity lines and the QE acceptance reason draw home paths as `~/` (studio#618; studio#621).
- ⌘K New Demo puts "Make a demo of " in the Desk composer (studio#622; studio#624).
- The composer's `/` menu opens again for a new token after Escape (studio#623; studio#624).
- The steering rule form shows the rule type as a read-only label instead of a select that was disabled for every rule (coverage exception X6; studio#625).

## [0.6.7] — 2026-10-09

S16a moves the run page into the session thread and deletes the old shells. The run page's controls come first (S16a-1, studio#602), then its addresses (S16a-2, studio#605). The run page itself is deleted (S16a-3, studio#607). The project shell's addresses move onto the Desk and every question is answered in its thread (S16a-4a…4g, studio#608). The project shell, the old gate card and the chat page are deleted (S16a-4h/4i, studio#609). Also: the session gate row answers the engine's new `consent` gate (studio#610, crew#888), and a NOT PASS gate's wording follows the reviewer's own verdict (studio#604).

### Added
- The session gate row answers the engine's `consent` gate (a `consent_before` phase such as the mcp-server install) with **Approve** (gives consent, runs it) or **Decline** (cancels without running it). Nothing is preselected (studio#610, crew#888).
- **S16a-1a…1d:** the run page's controls now live in the session thread. A finished run opened fresh shows its hand-over receipt. A stranded run gets a "Deliver — open a PR" door, which the Desk row opens. The gate row carries the recommended move's consequence, the creator seat's record, the standing-order offer, "Why it failed", the source line and "Rerun from <step>". The plan card carries the plan's score. The run record (why it stopped, amendments, short council, the verdict in the Steps tab, watch lines, Jump in) is in the thread. Retry, Archive, Draft update and the technical handles are under the session. The mode pill and PreGateAnnotate's durable note are not carried over (studio#602).
- **S16a-4a…4g:** the project shell's addresses move onto the Desk (studio#608):
  - A grown artifact has an address (`/s/:id/a/:key?size=`). At full size it lists its versions, with a read-only `?v=N` lens and "Make this the working version".
  - Documents and demo videos open in their session. Made gains "New document" and "Delete…".
  - A chat is its session: `/chat/:id` lands on `/s/:id`, and a new chat or build starts in the Desk composer with the project's `@` chip.
  - `/p/:pid/build` lands on the project's Sessions, and `/p/:pid/campaigns` on Testing scoped to the project.
  - Every question a run or a chat asks is answered in its session thread. The Ask dock, the Steering dock and the Testing panels show "Answer in its thread ›" instead of a gate card.

### Changed
- **S16a-2a…2d:** the run page's address moved. `/runs/:id`, `/runs/:id/timeline` and `/p/:pid/build/:run` now land on the run's session thread with their query and fragment, and Back never re-enters the old address. Every Desk link, sheet link, palette entry, Everything link and MCP usage link opens the session. The gate row says a choice's consequence before you take it, reads a head-cut verdict whole, and lets typed letters reach the composer. `wave1_switch` and `wave2b_switch` are retired (studio#605).

### Fixed
- A NOT PASS gate reads "the reviewer said FAIL" only when the reviewer's own verdict denied the step, not when the agent judge refused a reviewer PASS (studio#604, #601).

### Removed
- **S16a-3:** the run page. ChatPanel's run view goes, along with FailureBanner, RunTimeline, UnitList, WorkUnitDetail, FollowUpComposer, RerunPreview and AgentTerminal and their 19 suites. The launch form moves to `LaunchPanel`. Each of the 51 removed testids names its session successor (studio#607).
- **S16a-4h + 4i:** the project shell is deleted: ProjectShell, the mode switcher, the Build dashboard, Document mode (canvas, thread, panel, version strip, takes), Video mode and the project Tests view, with 37 suites, 8 `--all`-only journeys and 260 testids. The old gate card and the chat page are deleted too: SteeringGate, ApprovalDock and GroupChat, with 33 suites and 103 testids. Their gate behaviours are held by the session's GateRow and ProposalCard pins. The chat-open helpers the Ask dock uses move to `board/chatOpen.ts` (studio#609).

## [0.6.6] — 2026-10-08

The Desk is the only shell (S18d, studio#599): the classic skins' remaining pieces of value moved onto the
Desk first (S18a, studio#595; S18b + S18c, studio#591), then the classic and compact-rail skins were retired.
Also: an answered ask's turn gate no longer counts after a reload (#598), the session gate row suggests every
recommended move (#597), and documents show crew's grounding record (#594).

### Added
- S18a: two gate-answering ports from the classic skin land on the Desk (DES-STUDIO-REBUILD-001 Amendment 5). (1) The approvals group row ("2 approvals") answers in place — **Approve all** / **Reject all**, plus an optional **Reject with reason…**, fanning out one `POST /runs/:id/gate` per member through the shared batch path (the one 10 s undo window, per-id failure rows with retry-just-this-one — never an optimistic "approved all"); the group still expands to open each member. (2) The Desk question row's **Reject** choice opens an optional one-line reason that upgrades the decision to `{approve:false, amend}` — while the keyboard fast path (a digit, or Enter on a moved-to choice) still commits the bare reject at once.
- S18b + S18c: the classic skins' remaining pieces of value now live on the Desk's pages: a session search on Everything › Sessions, Cancel and a project scope on Everything made, the project Documents root on `/projects/:id`, narrated Activity, the observed-spend line and retry lineage on the sheets, and the Theme logo in the rail brand. The helpers live Desk files took from classic-skin files (`ago`, `headingForPath`, `GATE_HASH`, `STATUS_STYLE`, `ReplayMove`, `SESSION_RAIL_PX`) moved to live modules, the runs-bar offset (`RUNS_BAR_PX`) is gone, and Archivo is the stylesheet's sans (#591).

### Removed
- S18d: the classic and compact-rail skins are retired, and the Desk is the only shell. This removes 42 src files, 46 vitest suites, 16 e2e journeys and the skin-matrix CI job. Legacy `skin` / `skin_migrated` settings keys are ignored. Every removed testid names its successor in `e2e/testid-successors.json` (#599).

### Fixed
- Documents: document rows and the document thread show a grounding chip from crew's structured grounding record (#567); learn-a-look errors and thread lines show home paths as `~/…` (#592); a walkthrough whose storyline the lint refused says so, with the reason, instead of "Checking the storyline" (#593) (studio#594).
- Session gate row: suggests every kind of recommended move (#556), not only send-back. The session page reads a run's events once and keeps a failed read failed (#558). The send-back note keeps the reviewer's Concerns, labelled, and reads one item per bold-paragraph finding (#559). The desk_gate_kinds journey's deliver-branch, needs-you-focus and retry-row steps can now fail (#557) (studio#597).
- Needs-you: after a reload, or on a Desk that never opened the chat, an answered ask's turn gate no longer counts in Needs-you, the approvals group, the run stats, the project brief, campaign groups, the handover's decisions or repo waiting lists. Studio reads crew's `ask_turn` (crew#854/#863) (#588, studio#598).

## [0.6.5] — 2026-10-08

Everything › Sessions gains an "Every run" table beside the grouped view (S17b, studio#586), and a
finished run with no governance evidence says so once (S17c, studio#589, delivered by governed run
`dee87f48` on the rig). Also: an orphaned run says so and offers Resume (#545), a denied-unit gate
row offers Approve with the suggested arm (#573), one vocabulary for plan step names (#574), the
delivered card links its PR and the deliver card reads its evidence truthfully (#575, #577), and a
refused ask member is no longer listed as a reviewer (#540).

### Added
- S17c: a finished run with no governance evidence says so once ("No governance evidence was recorded for this run — it ended <ago>"), with the individual reasons collapsed under ⋯; the run's chain sentence says "· nothing checked".
- #545: a run the daemon restart orphaned says so — the session thread shows "The daemon restarted while this step was running; nothing is working on it." with one action, Resume (`POST /runs/:id/resume`); the Desk's needs-you queue counts it (above any stall verdict, with `Resume ›`); the Watchtower says "N runs were orphaned by a restart". The verdict is the engine's `runOrphaned` report as the newest dispatch-or-orphan frame of the run's trail (crew#830) — read once per executing run for a late join, kept current by the live frames.
- S17b: an "Every run" table on Everything › Sessions (DES-STUDIO-REBUILD-001 Amendment 5, §5.4). A view switch beside the filter chips toggles Grouped (the default) and Every run (`?view=runs`, carried like a filter); the tab header says the full count ("124 runs · 97 sessions"). The table is one row per run — state, what, project, repo, workflow, started, updated — every column sorts on click (default newest-updated), a text filter spans title/id/project/repo/workflow, the state chips apply, and it pages at 100. It paints the moment `GET /runs` answers, never waiting on the board-model fan-out; the Archived lens lists archived runs in the same table with Unarchive, and a per-row ⋯ opens the run, looks underneath, and (for a finished run) offers Reuse as preset / Draft update / Archive.

### Fixed
- #540: the ask thread's shape line names a reviewer only when its join attached — a member whose join failed ("No reviewer — <seat> can't join") is no longer listed as "<seat> reviews"; an ask run whose `problem` is crew's chat-scope statement is titled by what the conversation is about ("A conversation about <repo>"), never "# Chat scope" — the chat's own question still wins when the transcript is at hand.
- Session gate row: a unit DENIED by input governance (the engine's `boundary_deny` pause) now carries the engine's own arms — **Approve** re-runs the phase (suggested when the floor and the judge passed), Approve and steer, Stop — instead of Send back / steer / Stop with nothing suggested; there is no reviewer finding to send back on a denied unit (#573).
- Plan editor: the reorderable list, its move refusals, its order line and the card's "The order changes" line now name each step as the proposal sentence and the chain line do — from the plan's step ids (Scope · Clarify · Plan · Build · Challenge · Test · Review · Deliver), distinct across the plan — instead of by catalog alone (Research, Review, Review) (#574).
- Session thread: the finished run's receipt ("✓ Done · Finished · delivered") now links the pull request it opened — the same `Pull request ↗` the Handed-over row carries — or names the pushed branch when no PR was opened (#575). The deliver card's acceptance line no longer says "(missing ⇒ deny)" above a Deliver that will succeed: when crew's QE acceptance gate has no verdict to judge, the line says that Deliver does not consult it and names what this hand-over rests on — the run's own floor and reviewer gates, off its events; a FAILED verdict or an unreadable ledger keeps crew's words and the bad tone (#577).

## [0.6.4] — 2026-10-07

Projects are visible and manageable again under the Desk (DES-STUDIO-REBUILD-001 Amendment 5,
slice S17a — projects are reached from Everything, never a new rail entry): a Projects tab on
`/everything`, a New project door on the tab and on the Desk, and `/p/:id` landing on the
project's own scoped Sessions view under a project header (studio#576, delivered by governed run
`049f77d8` on the rig). Also the S15e gate row as seen on real paused runs in the 0.6.3 desk reel
— the row is styled, the send-back note keeps its caret, and each gate kind asks its own question
(studio#568, #569, #570) — and an engine cancel is no longer attributed to the operator's
send-back note (studio#537).

### Added
- S17a: Projects tab on Everything with active and archived registers, project actions, and a New project door on the tab and Desk. `/p/:id` now opens the project's scoped Sessions view with a project header.

### Fixed
- **The session-thread gate row is styled, the send-back note keeps its caret, and each gate kind asks its own question (studio#568, #569, #570; #572).** As seen on real paused runs in desk-reel chapter 35 (crew 0.8.3 / studio 0.6.3). **#568** — no stylesheet defined any `wk-session-gate-*` class: `src/styles/components.css` gains the block (after the `wk-prop-*` rules) — the choices as pills in a radio group, the suggested one dashed with a `suggested` tag, a focus ring on the focused choice and on the row, ⋯ / Details / the note as disclosures with a ▸/▾ marker, the note full-width under the choices, and the fold's `Undo` button set apart from "Undo 10 s"; tokens only. `tests/sessionView.gateRow.g19.test.tsx` reads `GateRow.tsx`, extracts every `wk-session-gate-*` class it renders and fails when one has no rule in the stylesheet chain (it also pins `index.css → global.css → components.css`). **#569** — the Send-back note lost focus to the composer: `GateRow`'s `useLayoutEffect(..., [model])` re-focused the row on every model recompute while `#gate` was in the URL (and `model` recomputes on every thread update — units re-polled, an event appended, the roster read); once the row held focus, `useTypeToComposer` sent the next letter to the composer. Now the `#gate` focus happens once per gate (keyed on `gateKey`), never while the note is open or focus is already inside the row; the note opens with the caret at the end of its pre-filled text (Chrome's programmatic focus put it at 0 — why the recorded POST body began with `"\n"` + the typed text in front of the pre-fill); `Escape` cancels the note and hands focus back to the row (Cancel does the same). **#570** — the question was generic on every non-def kind: `plainGateQuestion` (`src/board/deskWords.ts`) gains `pausedStepQuestion`, the engine's pause prompts as one line each — `The reviewer said FAIL — send it back?` (only when the prompt names the request-changes arm), `The reviewer changed the work instead of judging it — retry on the restored tree?`, `The step did not pass review — how should it go on?`, `The floor failed — how should the step go on?`, `A Bash call was denied — how should the step go on?` (the refused tool named), `Governance denied this step — how should it go on?`, `The team disagreed — approve or reject the work?`, plus the triage-escalated / could-not-start / generic-escalation lines; the Desk's needs-you row and the gate toast share the function and now read the same words. No testid changes. Tests: 9 vitest files, 168 cases (red first: 4 failed against 0.6.3 — 21 unstyled classes, the re-focus on a thread update, the caret at 0, Escape inert); DESK journey `desk_gate_kinds`.
- **An engine cancel is never attributed to the operator's send-back note (studio#537 part (a); #564).** On the rig, run `ada5b0aa` was cancelled by the engine when the creator unit timed out; the operator's last gate answer, 2 h 45 min earlier, was "Send back to the creator" (`gate.decided {approve:false, action:'request_changes', amend}`), and the run page read **"Run cancelled. You rejected it: \"Fix the reviewer's failing items…\""** — the cancel attributed to the operator, with the send-back note (which rewound the creator and was acted on) shown as the rejection reason. `rejectNoteOf` (`src/store/provenance.ts`) treated every `gate.decided` with `approve: false` and words as a rejection; on the wire (api-types 0.92.0 `GateDecision`) `approve: false` + `action: 'request_changes'` is a send-back, not a rejection — only the absent-`action` legacy arm and `action: 'reject'` reject. Now, from the same one audit fetch per detail view, the cancelled banner reads: a real rejection with words → `Run cancelled.` + `You rejected it: "…"` (unchanged); no rejection and the daemon's `run.turn.timedout` audit mark on record → `Run cancelled — the engine stopped it: a worker turn hit its time ceiling.`; no rejection and a send-back on record → `Your last send-back to the creator (acted on — not a rejection): "…"`; nothing on record → `Run cancelled.` — nothing is invented (an operator's own Cancel also leaves no rejection, so the engine sentence is emitted only on the audit mark). `data-cause` on the banner (`rejected` / `engine-timeout` / `unattributed`) and `data-testid="failure-send-back-note"`; `isRejection` / `isSendBack`, `sendBackNoteOf`, `ENGINE_TIMEOUT_AUDIT`, `CancelStory` / `cancelStoryOf`, `cancelStories` in the store; `FailureBanner.tsx`'s cancelled branch. Part (b) of #537 (phase counts 5 vs 6 of 11) is verified after S17; part (c) (`/units/:ord/output` serving attempt 0) is crew's, filed there. Tests: `tests/provenance.store.test.ts`, `tests/FailureBanner.test.tsx`.

## [0.6.3] — 2026-10-07

Every gate kind is answerable in the session thread (DES-STUDIO-REBUILD-001 Amendment 5 §1;
DESIGN-interaction rules 5 and 6, slice S15e): plan and deliver gates stay a proposal card, every
other gate — def / run-level, a reviewer-FAIL escalation, a seat-failure or retry gate, a team
pause, a free-text question, an enumerated choice, an unknown kind — is one compact row of 2–4
choices with the recommended one preselected, answered through the same single `confirmGate`
caller as the Desk (10 s undo, double-submit guard, 409 "gate moved"), folding to a receipt that
survives the gate clearing and a remount. Every gate deep link (Needs-you, Watchtower, the
desktop notification, peek-jump `G`, triage `a`) now lands at `/s/run:<id>#gate`. Also the
Repositories card's captured-learnings line and five corrections from the wave-1/2 defect lists
on the released 0.6.2 Desk (studio#405, #406, #408, #485, #546).

### Added
- **Every gate kind is answerable in the session thread (S15e; DESIGN-interaction rules 5 and 6, DES-STUDIO-REBUILD Amendment 5 §1; wicked-studio#539, #547, #403).** `RunBlock` in `/s/run:<id>` now answers every open gate: plan and deliver gates stay a `ProposalCard` (`proposalKindOf` returns `'plan' | 'deliver' | null`; the `'step'` kind and `stepQuestion` are gone), and every other gate — def / run-level, a reviewer-FAIL escalation, a seat-failure or retry gate, a team pause, a free-text question, a gate carrying its own enumerated choices, and a gate of unknown kind — is a `GateRow` (`src/components/session/GateRow.tsx`, model `src/board/gateRowModel.ts` → `sessionGateChoices`): one compact row of 2–4 choices with the recommended one preselected ("suggested"), arrows / Home / End move, a digit picks and sends, Enter sends once the operator has moved, the raw prompt, verdict layers, failing items, reviewer note and the floor's per-check lines sit behind a `⋯` disclosure, and an answered row folds to one line — "You chose: Approve · Undo 9 s" through the 10 s undo window, then "You chose: Approve, 04:22". Choice sets: def / run-level → Approve · Approve and steer · Send back · Stop (steer sends `amendScope: 'creator'` only when a later creator phase exists, the run page's rule); escalation → Send back (preselected when `recommendGateMove` says so, note pre-filled from the reviewer's failing items) · the engine's escalation arms (extend / targeted / accept partial / adopted suggestion) · Approve and steer · the first Reassign candidate · Stop, the rest in `⋯` (3 inline + Stop); retry → Retry · Reassign · Stop, with no Reassign after a launch refusal (another seat meets the same environment); team / choices → the engine's choices, first 4 inline, rest in `⋯`, an unrecognised choice value renders disabled ("No wire for this choice yet — answer on the run page"), and when every choice is unknown the row still offers Stop and "Send a note instead"; free-text → one Send that opens the note; unknown → Approve · Stop. Every answer goes through `commitGateDecision` / `commitGateReassign` (the single `confirmGate` caller; `gateWireSingleCaller.test.ts`), so the 10 s undo, the double-submit guard and the 409 "gate moved" words are the same as the Desk's. The sent answer is a receipt in `GateActionState` (`receipt: { kind: 'plan' | 'deliver' | 'row', chosenLabel, sentAt }`), so the fold and the proposal's outcome survive the gate clearing and a remount of the thread (rule 5) — no component-local ref. Arriving at `#gate` focuses the row (or the deliver card's primary button). The deliver card's "Delivery details" disclosure shows the diffstat parsed from `GET /runs/:id/diff?base=merge-base` ("N files changed, +A, −D"; falls back to the changed-file count of the gate's `repoChecksEvaluated` event when the diff is unavailable), the branch (`session.run_branch`, else the diff's), the repository, and the floor's per-check lines. Every gate deep link lands in the thread at the row: the Desk's Needs-you row and the Watchtower's waiting-session link (`gateOpenPath` → `/s/run%3A<id>#gate`, project known or not), the desktop-notification click, peek-jump `G`, and the triage cursor's `a`; a gated waiting session's own link carries `#gate`. New: `src/board/gateRowModel.ts`, `src/components/session/GateRow.tsx`; changed: `src/board/{gateActions,needsYou,peekTarget,desktopNotify,deskModel,proposalCard}.ts`, `src/components/session/{SessionView,ProposalCard}.tsx` (`RunBlock` exported; `GateRow` and `ProposalCard` each hydrate the run's events on the session page). Tests: `tests/gateRowModel.s15e.test.ts`, `tests/sessionView.gateRow.s15e.test.tsx` (incl. the remount receipt through `RunBlock`), `tests/proposalCard.test.ts`; DESK journey `e2e/desk_gate_kinds_test.py` (def row, steer opens the note, approve + undo, Enter inert until moved, reviewer escalation send-back, deliver details with diffstat + branch, Needs-you → `#gate`, seat-failure Reassign / Stop / Approve and steer, 409 gate moved). Carried as follow-ups, not in this slice: a `team_dispute` gate without engine `choices` offers Approve / Reject only; the row preselects only a recommended send-back; one session-level event hydration path; the send-back prefill of "Concerns" and bold-paragraph verdicts.
- **The repository card shows when learnings were captured (studio#294; #562).** After a capture-learnings run the Repositories card only bumped the generic run count, so a captured repo was indistinguishable from one never captured and nothing told a fresh operator the "Capture learnings" verb exists. The card now carries one captured-learnings line derived from the repo's newest `capture-learnings` run the way the graph line is derived from its newest `onboarding` run — `learnings captured · 2h ago — durable memory holds this repo's history` (button "Capture learnings again"), `capturing learnings now — …` while executing / awaiting, a failed capture named as such — and the `repoStats.capture` read backs it. Tests: four vitest files (50 cases); DESK journey `desk_repo_page`.

### Fixed
- **The narrator never prints the ` ||| ` instruction separator (studio#405; #550).** The engine joins a planned unit's description to its phase instructions (and any approved intent amendment) with ` ||| `. Every gate already split it; the narration's "Planned … — …" lines did not, so the raw marker showed in the run thread, the Desk sheet's Activity tail and the Watchtower lines. `src/components/narrator.ts` — the `unitPlanned` arm now takes segment 0 of `description` (split on `INSTRUCTION_SEP`) before the existing prefix strip, `restates()` and `clip()`.
- **An unchanged lift is not red when a later step fails (studio#408; #551).** The DeliverLift card wore `--status-fail` whenever `liftIsFailure(view)` was true — true for *any* `stepFailed` of the deliver unit — so an `unchanged` lift ("base unchanged — main is still at …", good news) rendered red when the push was refused afterwards. New `liftItselfFailed(view)` in `src/components/deliverLiftModel.ts` drives the card's tone (`data-lift-tone="pass|fail|muted"`); `liftIsFailure` is unchanged for RunDelivery, RunTimeline and SteeringGate, which read it as the attempt predicate; the failure line keeps its own `--status-fail`.
- **A zero-hit memories search says so instead of "No memories in the store" (studio#406; #552).** Both empty states read `memories.length === 0`, but `memories` is the search result (Memories page) / the preview's listing (dashboard), not the store — a zero-hit query said "No memories in the store." under a header saying "2 in store". `MemoriesPanel` now distinguishes a zero-hit search (with a Clear search control) from an empty store, re-reads coverage after a retire, and `GovernanceDashboard`'s `MemoriesBrowse` receives the KPI tile's `coverageTotal` for the preview's empty copy.
- **The skills recovery block shows `~/`, not the home directory (studio#546; #553).** When `GET /skills` answers 503 the recovery block printed the engine's snapshot input as an absolute path under the daemon's state home — account name and folder layout included — in the default layer (the desk reel had to blur it). `SkillsPage.tsx` now passes `engine.engineInput` through the page's `useDisplayPath()` hook, the rule the header's root line and the `WICKED_SKILLS_SNAPSHOT` title already follow. Test: `tests/SkillsPage.recovery.test.tsx`.
- **The plan picker opens only on a fresh team read (studio#485; #555).** "Edit the plan…" was seeded from `planGate.view?.editSeed` — the cached team view — with nothing checking that the view was read for the gate instance now open, so a successor plan gate opening before its team read landed showed the predecessor's plan, and approving posted it. `SteeringGate.tsx` now reads `usePlanGate().fresh` / `.reading` (from #482): the controls wait behind a "Reading the plan for this gate…" line while reading, and a `gateInstance` effect closes an open editor when the gate instance changes.
- **The Health rail settles once `/health` answers (studio#280 item 2; #563 — shipped in 0.6.3, this line added in the 0.6.4 cut).** RC1 saw the rail-foot Health registry read "API server checking… / seats checking… / governance checking…" 2.5 s after the expand while the daemon's `/health` answered in < 50 ms. The component had no notion of a probe that does not settle: a pending fetch read "checking…" forever, an answer carried no clock, a rejection said only "unreachable", and only the diagnostics read was guarded against a slow earlier answer landing over a later expand. Now every probe settles visibly, inside `HealthRailSection.tsx`: answered → `ok · 0.6.2` + `checked HH:MM:SS` (its own span — the detail text is verbatim); rejected → `✗ unreachable — <the error's sentence>` + its clock, heart degraded; pending past `PROBE_DEADLINE_MS` (4 s) → `no answer after 4 s — still waiting` + **check again** (re-runs the expand's probes without a collapse); a kept answer from an earlier expand with this expand's probe past the deadline → the kept answer with its clock, `data-state="stale"` + **check again**, the seats list kept under `no answer after 4 s · showing the last answer`. One expand generation guards `/health`, `/roster` and `/diagnostics` (a slow earlier answer never lands over a later one); an unmount-only cleanup retires in-flight probes. Untouched: fetch on gesture (zero requests before the expand, one of each per expand), answers survive a collapse for the summary dot, the heart/dot signals, the seat-row anatomy, the governance rows. `CheckRow` gains `since` / `testId` / `state` / `action`; `probeOverdueWord()`; `probeDeadlineMs` prop (tests shorten it). Items 1, 4 and 5 of #280 are closed as fixed / no Desk form in the issue thread; item 3 (`/health` address) is a follow-up after S16a. Tests: `tests/HealthRailSection.test.tsx` (new describe, 6 cases); DESK journey `desk_rail`.

## [0.6.2] — 2026-10-06

The ask is one thread (DES-STUDIO-REBUILD-001 Amendment 6; DES-ASK-TEAM-CHAT-001). On a daemon
whose `capabilities.askPath` is true — the ask path landed in wicked-crew after the 0.8.1 publish
and ships in 0.8.2, on wicked-core-ts ≥ 0.7.38; the bullets' live proofs ran against that main
build, which still named itself 0.8.1 — one primary
helper answers — chosen, or picked at random among the signed-in seats — a reviewer watches and
its findings are quiet lines under the reply, Continue in Build is a card in the thread, and the
session's Helpers sheet names the path's seats by role. On an older daemon the thread says so and
keeps the released behaviour. Also the W12 reel's corrections to the released 0.6.1 Desk: the
chrome fits a 700-px window, Settings and Theme say what is true, demos and onboarding sessions
read in plain words.

### Added
- **The session's Helpers sheet names the ask path's seats by role (DES-ASK-TEAM-CHAT-001 §10, slice ASK-S3, first half).** Under `capabilities.askPath` the look-underneath's Helpers tab reads `GET /chats/:id.path` and leads with the path, by ROLE (what the wire records — identities, not what a seat is doing right now): **"claude primary helper · picked at random"** (or "· your pick"), **"pi reviewer"** (**"· also answered a question the primary helper asked"** when the reviewer answered a HELP: line too), **"codex helped — answered a question the primary helper asked"**; no reviewer reads **"No reviewer attached."**, or — only when the roster shows no other seat — "No reviewer — only claude is signed in." with **Sign in**, which opens the Sign-ins tab. Every named seat opens its helper sheet, like the run rows, which follow as before. Without the capability the tab is the run rows alone. The Watchtower half of ASK-S3 waits on crew's ASK-C3 (the `path.repicked` / absent-reviewer / non-answered-help entries are not shipped yet). New: `useAskPath` in `src/components/sheets/ObjectSheet.tsx`; testids `sheet-helper-role`, `sheet-helper-signin`. Tests: `tests/sessionSheet.askHelpers.test.tsx`; the DESK journey `e2e/desk_ask_team_test.py` opens the sheet and reads the roles.
- **The ask's turn gate stays undrawn after a reload on a real daemon; the LIVE ask-path journey (DES-ASK-TEAM-CHAT-001 §9 E2E).** The LIVE proof against a real wicked-crew 0.8.1 daemon (core-ts 0.7.38, seats claude + opencode) found the one wording the fixture had invented: the engine's terminal gate reads "Approve completion after the final phase (unit N): <step> — …" (`actor.rs`), so a reload read the real ask's turn gate back without a kind, classified it as a real gate and drew the run's block and a Desk row. The late-join words now carry the engine's three prompts (`src/board/askThread.ts`). `e2e/live_ask_path_test.py` (LIVE list, operator-run against `CREW_ORIGIN`): builds the studio with `VITE_API_HOST` baked, asks from the Desk, waits for the real reply and proves one voice, the who-line against `path.started`, the reviewer line against `member.joined` and `GET /chats/:id.path`, the undrawn turn gate (run `awaiting_human`, session "waiting", no Desk row) and 0 page errors. Run 5 on 2026-10-06 passed 7/7 (PA opencode picked at random, claude reviewing).
- **Continue in Build happens in the thread (DES-ASK-TEAM-CHAT-001 §4.7, slice ASK-S2).** When the primary helper proposes work — a `plan.proposed{kind:change}` that adds the first creator step, scored on the touch it declared (`path.scored{basis:intent}`), the floor's additions (`plan.revised`), and the engine's crossing-into-work approval row (`gate.opened{plan_approval, reason:first_creator}`, core ASK-K2b) — the session thread shows ONE proposal card where the proposal landed: **"Continue in Build? claude proposes: Build → Check (required)."** with "band 20–39 · touches 2 declared paths · 12 dependents" (the touch set is declared paths — a directory counts as one; a proposal with no declared scope says "high risk — the helper declared no scope" beside whatever band the engine gave it, §8 F10) and three answers through the one decision path (`POST /runs/:id/gate`, `board/gateActions.ts`): **Continue in Build** = approve (the run's block and chain line appear once the engine accepts the rev; the shape line yields to the chain); **Not now** = approve with the ACCEPTED rev's steps (nothing accepted is removed, no build; the card stays as "Not now — the conversation goes on; the proposal stays here" with **Bring it back**, which prefills the composer with "Go ahead with the plan you proposed." — the operator's own words, so the helper re-proposes; nothing re-posts a dead proposal); **End** = reject (the path is cancelled; "Conversation ended"). The run's own block stays hidden while the plan gate of a pending build proposal is open — the card is that gate's surface. Between the answer and the engine's `gate.decided` row the card says what was answered (never "Starting the work" for a Not now), for at most 15 s; an open proposal with no cached gate holds the block away for at most 60 s (the runs reconcile reads the gate back); a deliver, escalation or any other gate on the run takes precedence over the card. Every row is correlated to ITS proposal (`proposal_id`, the bound `gate_id`; a reopen for the same plan rev after a refused answer rebinds); a refused answer keeps the three choices (no "Try again" that would re-send an approve), also when the gate it was made on is gone; Not now re-approves the NEWEST accepted rev; a step reads "(required)" only when the floor added it. The Not now and End notices say what was answered in the operator's words. Under `capabilities.askPath` the prefill promote is gone: the legacy chat page's "Continue in Build →" becomes **Build this**, which puts the operator's words in the composer (`promoteToBuild` survives only on the pre-capability branch). New: `askProposal` / `AskProposal` (`src/board/askThread.ts`), `askProposalWords` and the ask branch of `proposalCard` (`src/board/proposalCard.ts`), `ProposalCard`'s `ask` / `onBringBack` / End, `AskProposalBlock` in `SessionView.tsx`. Tests: `tests/askProposal.test.ts`, `tests/sessionThread.ask.s2.test.tsx`; DESK journey `e2e/desk_ask_path_test.py` over the fixture's `ask_path` replay ("Build this" → the card → Not now → Bring it back → re-proposal → Continue in Build → the chain line; a fresh ask → End). New testids: `session-ask-proposal`, `session-proposal-end`.
- **The ask thread: one helper answers, a reviewer watches, and the session shows it as ONE thread (DES-ASK-TEAM-CHAT-001 §4.8, slice ASK-S1; DES-STUDIO-REBUILD-001 Amendment 6).** The operator saw "claude and opencode answering with each's opinion"; what was designed is a team path driven by one agent. With wicked-crew's `capabilities.askPath` (crew ≥ 0.8.1 on core-ts ≥ 0.7.38), a question typed on the Desk or in a session starts a team path: crew picks ONE eligible signed-in helper at random (or the one named with `@helper` before the first send — `ChatOpenBody.primary`), scores the ask, seats a reviewer, and the primary helper's answer is the only reply. The session thread now folds three sources into one list in time order — the transcript (and the turns this client deposited or streamed before the transcript has them), the path's `wicked.team.*` rows as quiet lines, and the other runs' blocks: **"claude answers · picked at random"** (expands to the pick and roster, the score and band, the shape — *answer · research · check · build*), **"codex is reviewing"**, the PA's reply as the one bubble on the agent side (labelled "claude · answering" while it streams; "claude is thinking" while the answer step is claimed and nothing has landed), **"reviewer · 1 finding: …"** under the reply (expands to the evidence and suggestion; "claude: declined — …" / "reviewer holds" appended as they land), **"asked codex: … · answered"** under the reply (expands to the answer; "codex did not answer (timed out)" / "no other helper is signed in" otherwise), **"No reviewer — only claude is signed in."** with Sign in (the session sheet's Sign-ins), **"claude didn't answer in 10 min"**, **"codex takes over — claude stopped answering"**, **"claude started over after a restart"**, the one-seat refusal **"Can't build from here: only claude is signed in; sign in another helper so review can run."**, **"Conversation ended"**. Every quiet line is the look-underneath of its row. The ask run's own block, chain line and proposal card stay hidden while the plan has no creator step — the thread IS the chain, and a shape line under it names the steps — and come back once one is accepted, or when the run opened a gate the composer cannot answer (a hand-over, an escalation, a plan approval) or stopped. The ask's TURN gate (the engine's def / terminal HumanConfirm AT an answer step — a unit the reply's `ord`, the runs list's `answer-N` units or `step.claimed` placed; a gate at any other unit, a gated research step included, is drawn — while the plan has no creator step) draws nothing: the next message is the answer; the gate store leaves it undrawn and RECORDS it (a gate cached before the run was known as a path is reclassified when the runs list says so) — the one positive fact the Desk acts on (that gate row is skipped; every other row of the run stays; an unknown gate stays a gate), the session reads "waiting", and a gate reconciled on a late join (no kind) is told apart by the engine's own words ("Approve unit N before it runs" / "Approve the output of unit N" — a hand-over, an escalation or a plan approval is kept). Once a creator step is accepted every gate on the run is drawn. A finding or help line sits under the reply of ITS answer step (matched by unit, not by time — a slow final pass publishes after later turns), the who-line keeps the FIRST pick and the absent-reviewer line names the helper of its own moment (a re-pick does not rewrite history), every quiet line expands to its row, an un-teamed path (no team transport) and a failed team read are said in the thread, and the Ask dock's "Open in full chat" leads to the session (not the fan-out surface) and renders the relay's reply as the canonical text. A message while the PA is answering (409 `turn_in_flight`) is said as "claude is still answering — wait for the reply; your message was not sent." and the draft is kept. On the chat's own session page the Ask dock steps aside once a send is accepted (one thread, never the conversation twice); a finished reply re-reads the transcript so its citations and decisions land; the thread keeps its newest line in view while the operator is at the bottom. A re-pick retires the former helper's half-typed bubble and its late frames (the quiet line says what happened); a failed or timed-out attempt drops the half-typed bubble. A recorded turn gate is reconciled against the runs list and superseded by any real gate on the run, so a transition missed across a reconnect never hides a later gate. A returning visitor's saved place is re-applied as the thread fills (a short thread clamps it) and nothing follows until they scroll again; a reply streaming in keeps the thread on its newest words. Without the capability (an older daemon) nothing is classified as an ask path — every gate is drawn, whatever a run's steps are called — and the thread renders as before and says once, in grey, "Older daemon: every helper answers at once — no primary helper, reviewer or help requests in this conversation." New: `src/board/askThread.ts` (the pure fold), `src/store/askThread.ts` (the live turns, the ask runs), `src/hooks/useTeamFold.ts`, `src/components/session/AskThread.tsx`; `capabilities.askPath`; `ComposerSend.primary`. Tests: `tests/askThread.test.ts`, `tests/askThreadStore.test.ts`, `tests/sessionThread.ask.test.tsx`, `tests/sessionThread.follow.test.tsx`, `tests/needsYou.askTurn.test.ts`, `tests/AskDock.askPath.test.tsx`; DESK journey `e2e/desk_ask_team_test.py` over the fixture's `ask_path` replay of the frames the crew lane captured live (one voice, the quiet lines and their look-underneath, a second turn with a help exchange, the undrawn turn gate, the one-seat roster, the older daemon). New testids: `ask-line`, `ask-line-toggle`, `ask-line-detail`, `ask-line-signin`, `ask-typing`, `session-ask-shape`, `session-ask-older`.

### Changed
- **`wicked-crew-api-types` 0.40.0 → 0.92.0, and the hand-mirrored wire types are gone (DES-ASK-TEAM-CHAT-001 §5.3, slice ASK-S1 part 1).** The devDependency pin catches up with the published contract (the ask-path fields: `HealthCapabilities.askPath`, `ChatOpenBody.primary`, `ChatMessageResponse.runId/stepId`, `ChatDetailResponse.path`, `wicked.team.path.repicked`, `TeamFindingRaisedPayload.target`, `TeamHelpAnsweredPayload.outcome`, `TeamMemberJoinedPayload.seat: string | null`). Every declaration that was copied into `src/api/*.ts` "until the pin catches up" is now an import re-exported under the same name — 218 types across chat-wire, mcp-wire, watch-wire, wave6-wire, skills-wire, teamPlan, demo, walkthrough, decisions, considered, capture, proposals, memory, steering, wiki, gateHistory, standingOrders, deliveryFreeze, governanceReplay, seatRecord, editors, docChecks and types — so no importer moved. The byte-pin tests that guarded the two VERBATIM mirrors (`tests/skillsWire.test.ts`, `tests/wave6Wire.test.ts`) and the vendored fixture `tests/fixtures/api-types-0.40.0-skills.d.ts` are deleted: the package is the evidence now; the wave-6 null-safe readers keep their tests in `tests/wave6Readers.test.ts`. Kept on purpose, each with its reason in the file: studio's READ-SIDE SUBSETS `TeamRow` / `RunTeamResponse` / `TeamEventFrame` (studio folds rows by `event_type` over `Record<string, unknown>` payloads; the contract's `TeamEventPayloads` union would make the chain and plan models cast), the campaign family (the contract's `CampaignRunSpec` requires `clis` / `entity_mode`, which no surface reads), the typed `MemoryBrowseQuery` input that serializes to the contract's `ListMemoriesQuery`, `SteeringImportBody` / `SteeringImportEntry` (the contract names the INPUT entry what studio calls the RESULT entry), the delivery readings in `types.ts` that tolerate the 0.11–0.18 wire reshape, and the engine-mirrored wiki / steering rule shapes the contract does not carry. `ChatThread` narrows the transcript record to `seat` before reading `cliKey` (0.92.0's union carries `decisions` and `system` records too). Two divergences the adjudication found in the kept-local copies are corrected to the contract: the steering rule's effect union gains `warn` (the badge colours it and the rule form offers it — the hand-written union had dropped the value the contract declares), and `listMemories` sends facet filters as the contract's ONE JSON-encoded `facets` object (crew parses exactly that; the old `facet.<key>=<value>` spelling had no caller and was never read) and drops the exact-`scope` parameter crew never read (`scope_prefix` is the wire). `tests/wireContract.structural.test.ts` keeps the two structural guards the deleted wave-6 pin test carried (no row-level `test_set` join; no `workflow` key on the recon body).

### Fixed
- **Demo mode in plain words: the demos list reads by what the demo is of, and the demo page names a gate the run waits on (studio#520, #521).** On the released 0.6.1 Desk, Project › Demo mode › "This project's demos" printed each run's raw `problem`, which on crew 0.8.1 carries the brief's absolute home path ("…follow the demo brief at <home>/.wicked/demos/<id>/BRIEF.md. Demo root: …") with "Show technical details" off — the reel had to blur the frames (the daemon half is wicked-crew#813). Now a row reads by what the demo is of — "Demo of <url>" (the first URL in the text) — or the one title fold, and goes through the home-path formatter either way. And the demo's own page said "The team is scoping the demo before planning starts." while the run was `awaiting_human` on an **escalation** gate (a denied tool call): only the team plan gate had a card. Now the page reads the run's open gate beside the demo view (`GET /runs/:id/gate`, 404 = none; never awaited by the demo read), and a gate that is not one of the demo's own three (team / plan / review) gets a card — "Waiting on you: step N needs a decision before the demo goes on", the prompt's first line, and **Open the run →** (the run's page with the gate in view) — while the stage line says the run is waiting on a decision (`data-waiting="gate"` on `demo-run`). Tests: `tests/DemoMode.plainWords.test.tsx`; DESK journey `e2e/desk_demo_plain_test.py` (a demo run with a home path in its problem: the row reads "Demo of http://…" and no home path is on the page; the demo page on `preparing` with an escalation gate open shows the card with the prompt head, the waiting line, and Open the run lands on `/p/:id/build/:runId`).
- **See everything › Sessions: an onboarding run names its repository, and Unarchive re-reads the list (studio#510, #511).** On the released 0.6.1 Desk the five onboarding runs of a seed rendered as five rows that all read "Onboard repository" — in the Done rows and, bare, in the Archived lens, where each offers Unarchive, so the operator could not choose the right one. `humanTitle` keeps the clause before the first `: `, which for "Onboard repository: notes-b" is exactly the part every onboarding shares; #423 fixed the Desk rail with "Set up notes-b" and the Everything page (S15c) re-introduced the dropped name through `runTitle` (the finished rows, via `RunLink`) and `humanTitle` (the Archived lens). Now the fold is ONE helper, `onboardTitle` in `runIdentity`, that `runTitle` and the rail's `plainRunTitle` both go through — every title of an onboarding run reads "Set up <repo>" (the palette's labels included; its match highlight is computed against the label it shows). And Unarchive re-reads the runs list through the same `onRetryRuns` that Archive on a finished row calls, so the run shows under its state filter (Stopped / Done) without leaving the page — before, Unarchive edited only the lens's local rows and the run stayed missing from Sessions until some other navigation reloaded the list (the reel waited 62.8 s on the Stopped lens for a row that never came). Tests: `tests/runIdentity.onboard.test.ts`, `tests/everythingPage.archived.test.tsx`; DESK journey `e2e/desk_everything_archive_test.py` (onboarding rows named on the Done filter and in the Archived lens; Unarchive → one `GET /runs` re-read, and the row is on the Stopped lens in place).
- **The chrome fits a 700-px-tall window: anchored overlays, the skill drawer, long settings errors, Esc from the player (studio#514, #515, #516, #509).** Four defects the W12 reel found on the released 0.6.1 Desk at 1440x700. *Standing orders from the rail's Additional settings (#514):* `AnchoredOverlay` placed the panel below its Manage toggle (y ≈ 628) with a 160-px height floor, so it ran off the viewport — its input and Read-it-back / Keep / Not-that were under the fold, and `position: fixed` meant nothing could scroll them in. Now an overlay that does not fit below its anchor opens above it (`data-placement="above"`, pinned by `bottom`), and in either direction its height is capped to the room that side has; the Desk header's Manage still opens below. *Skills (#515):* the drawer was a fixed `inset-y-0` aside over the header's Refresh baseline / Analyze / Publish and the catalog re-read — the re-read being meant for exactly the moment a skill is open. Now the drawer starts where the header ends (the page measures its header, `skills-header`, and pins the drawer's `top` to it; re-measured on resize, scroll and header growth). *Configuration (#516):* a long `worker_config_root` refusal rendered on one line and made the control column as wide as the sentence, so the label column collapsed to a word per line. Now the two text-input rows' control column is the input's width (`w-56`) and their inline errors wrap at it (`overflow-wrap: anywhere`). *The Demo video (#509):* Esc did not shrink the artifact while the player had the focus. Measured in Chromium, the cause is narrower than the issue guessed: a keyboard entry into the player (Shift+Tab from the first chapter mark) lands the focus on one of the native controls' own buttons, inside the browser's user-agent shadow tree, from where **no** key event reaches the page at all — not keydown, not keyup, not even a window-level capture listener — while a player focused by a click or by `focus()` delivers its keys normally. Now the `<video>` re-points an entry from outside at the player itself (`focusPlayerOnEntry`; Space and the arrows still drive it, Tab from it still walks the native buttons — moves between them fire no focus event at the host, so they are never pulled back), and `ArtifactMorph` also listens in the capture phase on its own element so Esc from the focused player shrinks one step (the browser's own fullscreen is left alone; a field inside the artifact still owns its Esc). Tests: `tests/anchoredOverlay.test.tsx`, `tests/SkillsPage.drawerTop.test.tsx`, `tests/artifactMorph.escVideo.test.tsx`, `tests/walkthroughEditor.playerFocus.test.tsx`; DESK journey `e2e/desk_fit_test.py` (1440x700: the rail overlay's box, input and placement inside the viewport; every Skills verb's hit point is the verb and the re-read click lands with the drawer open; a 130-character 400 wraps to 3+ lines under the input with the label column intact; Shift+Tab onto the player then Esc shrinks pane → inline).
- **Settings and Theme say what is true: the site name on the Desk rail, the notification refusal that stays, the theme that survives a daemon restart, a brand-learn Cancel that creates nothing (studio#512, #513, #517, #518).** Four defects the W12 reel found on the released 0.6.1 Desk. *Site name (#512):* Theme › Site name promised "the product name shown beside the logo in the chrome", but under the Desk skin (the default since S15b) the only consumer was the classic `AppChrome`; the rail's brand was the literal "wicked studio". Now the rail brand (`desk-rail-brand`, new testid) reads the saved name and follows a change typed on the Theme page; blank keeps the default wordmark. *Notifications (#513):* with the browser's permission already denied, picking Desktop calls `requestPermission()`, which resolves "default" (no prompt is shown) while `Notification.permission` stays "denied"; the page used the request's result as the state, so the "permission blocked" line vanished and the radio snapped back to Off with no explanation. Now a decisive answer (granted / denied) is the state, and for "default" the browser's own permission is read: still denied = the blocked line stays; default = "the browser did not grant it — pick Desktop again to be asked" (`data-state` on the line names it). *Appearance (#517):* the store started from the dark default and only `GET /settings` ever changed it, so every cold load flashed dark until the stored wicked-light arrived (~0.4 s on a fast daemon; whole pages in the reel's slow / 500 / stopped passes) and an unreachable daemon left the UI dark for as long as it was away. Now `applyAppearance` remembers what it applied in `localStorage` (`studio.appearance.cache`, sanitized on read), the store starts from that record and applies it before the first render, and a failed settings read leaves it standing; the stored settings stay the source of truth once they answer. *Brand learn (#518):* `ensureScratchDoc` awaited the project's document list (seconds, while the bridge comes up) and then created the scratch document unconditionally, so a Cancel during "Preparing the scratch document…" could not stop the create that followed — and that create launches a governed drafting run on the daemon (wicked-crew#811). Now the abort signal rides both calls (`listDocs` / `createDoc` take an optional `{ signal }`) and is re-checked between them; a cancelled preparation ends as an `AbortError` the surface treats as the cancel it is. Tests: `tests/deskRail.siteName.test.tsx`, `tests/NotificationSettings.denied.test.tsx`, `tests/appearance.cache.test.ts`, `tests/scratchDoc.abort.test.ts`, a Cancel-while-preparing case in `tests/BrandLearn.test.tsx`; DESK journey `e2e/desk_settings_honest_test.py` (the rail brand reads the saved name and a typed one; blocked stays said and a dismissed prompt is named, with the radio back to Off; wicked-light at the first script run with `GET /settings` refused, and wicked-dark once the daemon says so; a slow document list cancelled → no `POST …/interactive/api/docs`).
- **The Demo video artifact's state line sits between the header and the player at every size (studio#507).** On the released 0.6.1 Desk the inline "Demo video" artifact played in place (S15d, #503), but its state line ("✓ Ready to watch · 3 chapters · 1:45 · codex reviews, claude records") rendered half-hidden behind the card's "Demo video" header. The preview's content (padding + the line + a fixed 150px player) overran the 200px card by 19px — the player's own controls were cut at the card's foot — and `overflow: hidden` left the preview a scroll container, so the first scroll-into-view (the focus landing on the player: Tab from a chapter mark, a click on its controls) slid the whole body up 19px and the line went under the header. Now the inline stage takes the height the state line leaves (a 16:9 box as tall as the row; the player, its controls and the line all fit between the header and the card's foot, at whatever width the line wraps to) and the preview is `overflow: clip` — never a scroll container, so nothing can slide it; the words beside the player keep to the row and scroll on their own when many chapters wrap at a narrow width (a focus on a lower mark scrolls the side, never the body). The pane and full sizes are unchanged, and #503 holds: one tree at every size, the `<video>` never remounts, a playing take keeps its place. New testid `artifact-head` on the artifact's header. Journey `e2e/desk_demo_video_status_test.py` (DESK): both themes × inline / pane / full at 1440x900 and a narrow 960x700 card at inline, at rest and with the focus on the player — the state line's box below the header's and inside the card, the player's below it and inside the card, every chapter mark inside the card, nothing to scroll; the same `<video>` node across the morph; Tab off the player lands on the first chapter mark and Esc shrinks from there (with the focus on the native player its controls take Esc — a #503 limit, studio#509).

## [0.6.1] — 2026-10-05

The released Desk, corrected by the operator's review of 0.6.0 (DES-STUDIO-REBUILD-001 Amendment 5,
as revised): the session is the running chat and a finished demo's video plays in it; the rail is
Desk · Watchtower · the sessions list · Skills · MCP tools · Steering · Health · "Additional
settings" (Configuration, Repositories, Workflows, Evals, Theme); `/everything` carries what the
retired list pages carried, the §5.4 moves redirect to it; and signing a CLI helper back in is one
command shown in plain words with Copy and "check again".

### Fixed
- **A finished demo's video plays in the session, and the run stays in the thread (DES-STUDIO-REBUILD-001 Amendment 5 items 1–2, slice S15d; studio#502).** The operator opened the released Desk on a finished `demo` run and found "no video or video editor anywhere": the "Demo video" artifact's inline preview was a text card (`✓ Ready to watch · 3 chapters`) and the player lived only behind the unlabelled ⤢. Now the preview IS the take (DESIGN-interaction rule 1): the inline artifact holds the `<video>` on `GET /runs/:id/demo/file`, playable in place beside the state line (which gains the length once known — `· 1:45`), the seats and the chapter marks; the same element grows into the editor, and `WalkthroughEditor` renders ONE tree at every size so the morph never remounts the player (a take playing inline keeps its place in the pane). Picking a chapter seeks and makes it the subject of the next message — an `about: chapter 2 · …` chip on the session composer (rule 2). The presenter's script is editable in the editor only while crew accepts the edit (the plan gate; `PUT /runs/:id/demo/script` answers 409 at any other stage), and a finished demo's narration reads as fixed and says where to ask. A failed walkthrough's preview stays its failing frame. The run's block in the thread no longer offers "Open the run page →"; its ⋯ opens the session sheet, which now carries what the old run page had, in plain words: **Steps** (every step in order, its state and helper, each a way into that step's own sheet on "What it did"), **Changes** (the worktree diff) and **Evidence** (the bundle download) — the §5 table names the homes (`RAW_CONTROLS`). Tests: `tests/demoVideo.s15d.test.tsx` against a real crew 0.8.0 `GET /demo` answer (`tests/fixtures/demo-crew-0.8.0-done.json`), `tests/sessionThread.s15d.test.tsx`; DESK journeys `desk_demo_video` and `desk_session_live`; `desk_walkthrough` reads the state line as a prefix. Removed testid `session-run-open` → `session-run-look`.
### Added
- **"See everything" — `/everything`, one page with four tabs (DES-STUDIO-REBUILD-001 §5.4, §11 S15c).** Sessions (what Work, Chats, Execute, Projects and the project chronicle listed, as sessions grouped by project; `?filter=` keeps the old words — Working, Waiting on you, Done, Blocked, Stopped — and `?project=` scopes to one project), Everything made (documents, pages, decks and videos across every project, from the daemon's index when it has one), Helpers (the roster and each seat's sign-in), Handed over (the runs whose work left this machine as a pull request or a push). The tab, filter, scope and kind are the address, so every view is deep-linkable and Back-correct; the tabs are an ARIA tablist. New: `src/board/everythingModel.ts`, `src/components/everything/EverythingPage.tsx`, `src/hooks/useMovedRoutes.ts`; tests `tests/movedRoutes.s15c.test.ts`; journey `e2e/desk_everything_test.py` (DESK).
- **CLI sign-in in plain words (Amendment 5, decision 5).** Wherever a helper is signed out — the Desk's "needs signing in again" row, Health's seat move, Configuration's seat card, `/everything › Helpers` — Sign in opens one panel: which CLI, that studio cannot sign in for it, the ONE command to run in a terminal exactly as the daemon sent it in the roster's `login_invocation` (its own login verb with the worker home it runs the seat from — read from the wire, never guessed; a seat with no line gets an honest sentence), a Copy button, and "I've signed in — check again", which re-reads `GET /roster` and deposits it so every row built on the roster clears itself when the seat is back. Studio no longer opens a terminal and runs the login for you. A first-run Desk with no signed-in helper leads with the sign-in. Sign in is offered wherever the roster says the sign-in lapsed — including a seat the daemon also calls council-ineligible, Health's ordinary seat rows (not only the week's move), and the helper's sheet; the Copy button's name and tooltip never print the home directory (the clipboard gets the line as given). New: `src/components/SignInPanel.tsx`; `useRoster` follows later roster deposits; tests `tests/signInPanel.test.tsx`; journey `e2e/desk_signin_test.py` (DESK); the fixture gained `roster_signed_in` and `roster_login_lines`.

### Changed
- **The Desk rail, top to bottom (Amendment 5, as revised): Desk · Watchtower · the sessions list · Skills · MCP tools · Steering · Health · "Additional settings".** Watchtower takes the place the bell held (its hover card opens downward there, and stays closed while the Watchtower page itself is open, so it never covers the feed's controls); the Notifications entry is gone (the Desk is the notification surface; Watchtower is the full feed). Skills, MCP tools and Steering sit in the rail because they change what in-flight work does; Steering is the Rules page (`/rules`), renamed in the rail and in ⌘K. "Everything else" is now "Additional settings" and holds exactly Configuration (today's Settings), Repositories, Workflows, Evals, Theme — in that order — plus the orders/away and freeze controls; nothing that redirects is in it. Testing campaigns is reached by ⌘K and from Configuration (a link on the page). Test ids: `desk-rail-rules` → `desk-rail-steering`, `desk-rail-everything` → `desk-rail-additional` (successors named); new `desk-rail-watch`, `desk-rail-skills`, `desk-rail-mcp`. Tests `tests/deskRail.s15c.test.tsx`; journey `e2e/desk_rail_test.py` (DESK); `desk_home`, `desk_look`, `desk_cmdk_routes`, `mcp_tools`, `skin_contract` read the new rail.
- **The §5.4 moves — redirects for moves, never for typos, under every skin.** `/projects` → `/everything`; `/chats`, `/work[?filter=]`, `/execute[?filter=]`, the bare `/runs[?filter=]` and the twice-retired `/make` → `/everything?tab=sessions[&filter=]`; `/vibe` → `/everything?tab=made&kind=documents`; `/demo` → `/everything?tab=made&kind=videos`; `/p/:id/chronicle` → `/everything?tab=sessions&project=:id`; `/p/:id` → the project's newest session (`/s/:id`), or its empty Sessions tab when nothing has been started. Each replaces its history entry. The classic skins' nav (`LeftSidebar`) points its ▦ dashboards and view-all rows at the live addresses; the old pages' components stay in the tree for S16. `/p/:id/<not a mode>` is a dead address now, never a silent swap onto the project. ⌘K's GO TO lists Everything (four tabs), Steering (`/rules`), Configuration, and a project's sessions; the retired list pages are not destinations. **Not moved yet (S16a):** `/runs/:id` → `/s/:id` and `/p/:id/:mode[/:artifact]` → `/s/:id[/a/:key]` — 23 of the 65 CI journeys drive those addresses for behaviours the session page does not carry yet (the gate trust record, re-run from a phase, the reject-note banner, seat reassignment, the demo start form) and `/s/:id/a/:key` is not a route yet; `tests/movedRoutes.s15c.test.ts` pins the deferral so it goes red when they move. What the retired list pages did is kept on the Sessions tab: a finished run's row is the Work page's row with its next-use moves (Reuse as preset, Draft update, archive), an **Archived** lens lists the archived runs with Unarchive, archived projects are named with a link to restore them, and the daemon's live-chat census (the one `GET /chats` the needs-you fold already makes — walking the routes re-reads nothing) lists warm chats that are not a session yet — reconciled with what this client has seen since (a chat opened later is listed; one that ended is dropped) — each with End. Titles on every tab (the finished row's too) read through the home-path formatter; a dead address under `/everything` is not-found. A chat the daemon reports closed (`chatClosed`) leaves the live-chat list; one that comes back is listed again. The Archived lens honours the project scope, archive notes read through the home-path formatter, and archiving a run re-reads the list. `/p/:id` follows the board's placement rule — the DTO's `project_id` wins; membership files a run only when the DTO names no project. The run's failure banner's "All runs" link points at the Stopped lens.

## [0.6.0] — 2026-10-04

The rebuild's minor (DES-STUDIO-REBUILD-001 §6.5): the Desk is the default skin. Everything since
0.5.19 that was built for the desk now opens by default. That covers the session with its page,
document, deck, walkthrough and video in place, the page editor plugin, the ordered plan, Rules on
its own page, the placed walkthrough, and the rules a reply was given. An install that stored the
old default skin opens on the Desk. The classic `studio` skin and `compact-rail` stay on the Theme
page, so going back is one pick.

### Added
- **The Desk is the default skin — the flip (DES-STUDIO-REBUILD-001 §6.5, §11 S15b; BUILD-PLAN W11).** `DEFAULT_SKIN_ID` is now `desk`, and an unknown skin resolves to it. The classic `studio` skin and `compact-rail` stay on the Theme page, so going back is one pick there, or a revert of this change. An install whose stored `studio.appearance` predates the flip carries the old default as its skin, so it opens on the Desk, with its theme and accent left as stored. Reading still never writes (§3.3): the record moves past the flip, `skin_migrated: true`, with the operator's next change, and from then on the stored skin is what they chose and stands across reloads. A new install, with nothing stored, opens on the Desk with the wicked-light theme and the harbor accent, and nothing is written for it. `index.html` pre-renders `data-skin="desk"`. Not in this change: the §5.4 redirects. `/everything` is not a route yet, and §5.4's redirects are not skin-scoped, so sending `/runs/:id` and `/p/:id/:mode` to `/s/:sessionId` would retire the run and project pages under the classic skins this change keeps selectable. Every old route still renders under every skin and stays reachable by its nav entry or ⌘K. The CI matrix keeps the `studio` and `compact-rail` behaviour legs next to the two desk shards until S16b removes compact-rail. Tests: `tests/skinFlip.s15b.test.ts` (the default, a pre-flip record, a post-flip choice that survives a reload, a new install), the registry and appearance tests moved to the new default, and the classic-shell rigs (`e2e/uxfix_fixture.py`'s stored record, `vision_slice7`, `studio_standalone`) pick `studio` the way the Theme page does.
- **Every behaviour journey now runs under the desk skin, and the Desk carries what Home carried (DES-STUDIO-REBUILD-001 §6.4, §11 S15a).** Before the flip, the Desk lacked six things Home offered. Now: standing orders with "Mark me away", and "Just the top one", sit in the Desk's header. Capture is the Start row's last chip. Dead-lettered governance events are a chore "for whoever runs studio", with the same dry run, then confirm, then re-read as the Governed tile. Back to the Desk puts its scroll back (`data-place-scroll="desk"` plus the history scroll Home used). Behaviour change for every skin: a failed run that a later run retried (`retry_of` names it) no longer has a Needs You row, the rule the "Retry failed" move already used. CI's desk leg is now two shards. It runs the 29 desk-only journeys plus 33 behaviour journeys under `STUDIO_SKIN=desk`. Eleven of the 33 needed a desk branch, where the journey reads `STUDIO_SKIN`: `wave2a_safety`, `wave2a_undo`, `type_to_composer`, `wavea_home`, `wavec_home_runs`, `wave2b_handover`, `wave2b_queue`, `capture`, `main_scroll`, `wave1_raw` and `wicked_theme`. `standing_orders` passes as written now that the header carries the panel. The three journeys about Home's bands and count tiles (`wave1_dark`, `wave1_stall`, `wave1_tone`) name their Desk counterpart: the new `e2e/desk_calm_test.py` covers dark when healthy, a stall as an exception, and zero is quiet. `run_journeys.py --check-desk` fails CI if a behaviour journey neither runs under desk nor names a counterpart. `--shard K/N` splits a list. `BEHAVIOUR` and its `[studio, compact-rail]` legs are unchanged.
- **The page editor acts at once, with Undo: remove, recolour, the whole section, phone/tablet/desktop widths — and the page's checks beside it (DES-EDITOR-PLUGINS-001 §7.1 R-a…R-d, §5.8; slice EP-P3).** A picked element's peek in the `wicked-page` plugin offers Remove (also ⌘⌫ / Ctrl+Backspace; bare Backspace never removes), a fill and a text colour from the page's own theme (its `--wi-*` colours, sent as concrete values the engine's grammar accepts) plus Default (`revert-layer`, back to the document's stylesheet), and Whole section (also ⌥↑, or a second click; the bridge now reports each block's `section`). Each is one version with the host's line — "Removed …", "Restyled …" — and Undo. The header sets the width the page lays out at (Phone 390, Tablet 820, Desktop 1280; only the nested frame changes, scaled to fit); Tab moves through the plugin's own controls and leaves at either end. Under the page, at pane and full size, the host draws crew's checks read (the four reviewers' verdicts, who reviewed and whether that seat is independent, "on version N" for an older one, and a finding's "Point at it" as a chip in the host's words); an older daemon without the read shows no panel. A picked container's chip no longer fuses its parts' words. Journey `e2e/desk_page_acts_test.py` (DESK).
- **The walkthrough is placed, and the second live E2E is a runnable journey (DES-STUDIO-REBUILD-001 §11 S13; §9 item 4; DES-WALKTHROUGH-PROOF-001 §8 "Live proof through the studio UI").** S13's three placement items landed with WT-U1 (#475) and WT-U2 (#483): the run's walkthrough grows through the artifact frame's three sizes in the session, "checked at m:ss ▸" chips sit in the chain's step slot, and "checked" — and "N of N done and checked" — come only from crew's `check_state`. What was missing was the proof itself: `e2e/live_walkthrough_deliver_test.py` (LIVE, operator-run against a real daemon: `STUDIO_URL`, `WALK_RUN`) follows a run's walkthrough through the UI — inline and moving while it records; a failure's pane at the failing moment, full screen on the same element, Esc one step at a time; "Ask helpers to fix" read back as exactly one more gate decision in `GET /runs/:id/events`; the re-record followed to its verdict (`WALK_RERECORD_S`); the chips reconciled with `GET /runs/:id/acceptance`; Export ▾ Video byte-equal to the take's stitched mp4 through the file route; the hand-over card's acceptance line and the one "Are you sure?", with nothing sent before the yes (the yes itself is the operator's unless `LIVE_APPROVE_DELIVER=yes`; `deliver` alone needs no walkthrough on the run). Every wait and every leg's moment is recorded; a leg whose evidence the daemon does not serve is capped `machinery-verified` and named. `live_walkthrough_deliver_selftest` (DESK, CI) runs the same script over the fixture's `r-walk-fail` / `r-walk-pass` / `r-walk-yours` and checks the fixture's own recorder, so the proof lane runs a script CI has exercised.
- **Rules has its own page again — `/rules` and `/rules/:ruleId`, DC's components on one frame (DES-STUDIO-REBUILD-001 §5.4, §11 S12; DES-DECISION-CAPTURE §3 B9/B11, §5.2).** The address the old RuleManager held is a real route under every skin: crew's rules as sentences, grouped — from your words, testing rules, other — newest first, retired last; one line says what is in force. A rule opens on its own address as the same drawer the steering grid shows (scope and effect as one sentence, ORIGIN, history, where it was considered; "Hold work to it" only where that drawer already renders it), and Esc returns to the list. Every decision line, considered row, Desk sentence and Evals gap that names a rule lands here (`rulePath`). The steering grid stays one link away as "All rules". No rule model was added: the page groups and counts what crew serves. ⌘K lists the page. Esc is one step at a time over the rule page: a sheet opened from the drawer ("look underneath" on where a rule was considered) is a layer in the Escape chain, so Esc closes the sheet and the drawer under it stays.
- **A page opens in the `wicked-page` editor plugin — the first built-in plugin in the kind slot (DES-EDITOR-PLUGINS-001 §4, §5, §7.1, §9.3; slice EP-P2).** S8's page element editor is now a `wicked.editor/1` plugin: ONE self-contained HTML bundle (`src/plugins/wicked-page/`, built by `scripts/build-editors.mjs` into `dist/editors/wicked-page/{index.html,editor.json}` on every `vite build`) that crew's registry discovers at boot, pins by sha256 and serves hash-checked with the bundle policy (`default-src 'none'`, `connect-src 'none'`; web images and fonts only through the first-party `network.media`). In the session, a run's **page** is opened by whichever editor crew's registry names for `page` (`GET /api/v1/editors`, `src/api/editors.ts`, `store/editors.ts`): the plugin frame (`sandbox="allow-scripts"`, an opaque origin) renders the page in a NESTED sandboxed frame with the `data-wid` bridge, and everything S8 proved holds against it — the preview inline, the pane and full screen as the same element (pane ↔ full never re-parents the plugin frame), a click on an element makes it the subject (`selection.set` with ids only; the **host** writes the chip's words from its own inventory of the version), typing on it edits in place (the plugin sends one `version.write` with `before`; the host checks the anchor against its inventory, posts ONE `feedback.submitted`, finds the edit's own version and draws "Changed the headline — version 2. Undo" under the page), Undo forks the version before the change with `expect_head` (a helper's version in between → "Not undone … (version 5)"), and `<b>x</b>` lands as those characters. The first printable key typed on the page with nothing picked goes to the session composer with the focus (`ui.typed`); Esc with nothing picked, ⌘K and the navigation ⌥ chords are forwarded and re-pressed in the host (`ui.key`); a plugin that fails to start, reloads itself or stops answering is torn down with "Reload it". The engine's decided grants are read in crew's shape (`{permission, decision, ruleIds, token}` — only an `allow` grants; an `ask` is named in a note) — EP-P1's reader took a bare list and would have granted a real daemon's plugin nothing. With no registry (an older crew) or no editor claiming `page`, the page shows read-only with "No editor is installed for pages" and why. The document and deck editors (S9) stay the studio component until EP-P4 re-hosts them; `PageEditor` is no longer the page's editor. New: `src/components/session/PluginArtifact.tsx`, `src/editors/interactiveDocAdapter.ts` (the `interactive-doc` adapter: read, versions, write with the landing poll, undo/fork with `expect_head`), `tests/editorsApi.test.ts`, `tests/interactiveDocAdapter.test.ts`, `tests/editorBundles.test.ts` (the bundle is one file, loads nothing from outside, under the 5 MB cap, version-stamped). The fixture lists and serves the dist's first-party editors as crew does and answers grants in crew's decided shape. Journeys: `e2e/desk_page_editor_test.py` re-targeted at the plugin (every S8 step, plus: one handshake, the plugin frame the same element across pane ↔ full, 0 requests from the plugin and page frames beyond the bundle entry, one registry read); `e2e/editor_conformance_test.py --bundle wicked-page` (cases 1–12 against the real plugin).

- **WT-U2 — checked chips, the deliver card's acceptance line, Hold work to it** (DES-walkthrough-proof §3 scenes 21, 22, 28, 29-30; §4.9, §4.12). A chain step a sealed walkthrough proves wears "checked at 0:34 ▸" — the word only from crew's `GET /runs/:id/acceptance` per-step `checkState`, the moment from the take's chapter marks (crew asserts none) — and opens the run's walkthrough there; a failed check reads "check failed at 0:41"; a plan whose override removed the pair reads "end-to-end testing is yours"; the chain sentence becomes "N of N done · M checked" / "done and checked". The deliver card carries crew's acceptance line verbatim (WT-W3 `summary.line`) with a tone. A testing rule's drawer gains the one explicit "Hold work to it" switch: on = `allow_with_conditions` + obligations from the closed vocabulary (`step:test`, `step:walkthrough`, `step:security_review`), off = advisory (no effect; trigger and obligations kept) — one `POST /governance/rules` each; a decision rule shows none. Journey `e2e/desk_checks_test.py`; fixture `acceptance_wt` + the `r-walk-yours` run.
- **A run's plan is an artifact you can put in order (DES-STUDIO-REBUILD-001 §5.7, §11 S10; §6 Q-R5: order only).** A planned run's block in the session shows its plan in the artifact slot beside its page (`artifact[data-kind=plan]`, `PlanOrderEditor`): the steps as a numbered list, inline as a preview, open beside the thread or full screen as the same element. At a `plan_approval` gate a step moves up or down with its arrows; the new order is a **draft on the gate card** — "The order changes: Research → Plan → Review → Build." with "Approve with these changes" — and only the card's approve sends it, as the gate's answer, through the one decision path and its 10 s undo window (S7's rule for a `/` command's added step now covers the order; `GateDraft.order`). Steps the engine will not let move show as fixed with one word and the reason — the lead helper's scope step (first), hand-over (last), a step that has run already (the ratchet, DES-TEAMING-002 §8.5), a step the floor added for this risk — and a refused move is said, not hidden. "Add a step" offers the catalog here too (the same draft at a gate; mid-run the same 10 s window as `/`). Mid-run the editor says the order is set — a running plan only grows (§8.7) — every row fixed. Not built, as decided: lanes, a time axis, and "done when" (no engine concept or wire). Pure model + tests: `src/board/planOrder.ts`, `tests/planOrder.test.ts`. Journey (DESK): `e2e/desk_plan_order_test.py`.
- **A run's walkthrough, and a demo's video, open in the session like its page does (DES-WALKTHROUGH-PROOF-001 §3 scenes 18–20, 23 and 41; slice WT-U1).** The artifact slot S8 added now hosts two more kinds beside the page (`ArtifactMorph` takes a `slot`: a kind and a body drawn at each size; `RunArtifacts` adds them to the run's block). **`walkthrough`**: a run whose plan carries the `walkthrough_review` step shows its recording inline — the state in one line ("● Recording · chapter 4 of 6", "✗ Failed at 0:41", "✓ Passed · 6 chapters"), who checks apart from who builds, the chapter marks with their verdicts, what happened underneath in red and the failing frame — read from crew's `GET /runs/:id/walkthrough` (polled while it moves, re-read when the run's status changes), offered only where the daemon mints evidence roots (`health.capabilities.walkthroughRoots`). Opened (pane, then full screen, Esc back) it is the video editor: the take with the playhead on the failing moment, chapters as seek points, the narration, every check at its moment with its kind and its evidence under ⋯ (through the contained file route), the red mark on the timeline, and **Export** (the video, and the poster when the take wrote one). At a failed walkthrough's own escalation gate — crew's rule, the run parked on a denied unit of the pair — it offers **Watch · Ask helpers to fix · Edit the check**: fix is one `request_changes` carrying what the walkthrough caught in words (through the same 10 s Undo as every gate answer), edit is the storyline `PUT` then one approve. Any other open gate offers neither. **`demo-video`**: a demo run's video in the same slot, without checks — play, full screen, chapter seek, the narration, and Export Video / GIF / Poster (`POST /runs/:id/demo/export`, only while the daemon will make them). Nothing here says "checked": that word is the acceptance read's (WT-U2). A result that carries verdicts only (what the recorder writes today, wicked-garden#1208) reads honestly: the failure and its chapter, no invented checks, nothing to watch. Words and geometry are pure in `src/board/walkthroughModel.ts` (`tests/walkthroughModel.test.ts`); the wire is hand-mirrored in `src/api/walkthrough.ts` until studio bumps `wicked-crew-api-types`. Journey: `e2e/desk_walkthrough_test.py` (in `DESK`) on the fixture's new `walkthrough` switch.
- **The page a run is producing is in the session, and it is the control (DES-STUDIO-REBUILD-001 §11 S8; DESIGN-interaction rules 1–3).** A run's block in the session thread now shows the document its draft seam is writing (the project's documents whose bound run it is, `runBinding.isDocRun`) as a live preview (`artifact[data-size=inline]`). A click grows it to a **pane** beside the thread (the thread and composer make room), ⤢ to **full screen**, Esc shrinks one step — the same element throughout, never re-parented (DOC-1), morphed with View Transitions where the browser has them and not at all under reduced motion (`ArtifactMorph`, `store/artifactSizes.ts`). Inside it, the built-in **page element editor** (`PageEditor`) renders the head version in a sandboxed `allow-scripts` frame instrumented with the `data-wid` bridge: pointing highlights an element; a click picks it and makes it the subject of the next message — an "about: “…”" chip on the session composer; typing on the picked element edits it in place and lands ONE deterministic `content-edit` (`feedback.submitted`, `before` as the staleness guard) → one version, with a line under the page ("Changed headline — version 2. Undo"). **Undo** forks the page before the change as the new head with `expect_head` (interactive 0.10.0, C5; `postFork` gains the argument and a `HeadMovedError`): when a helper's version landed in between the bridge refuses with `409 head_moved` and the line reads "Not undone — a helper changed the page since (version N)" — the helper's work is never buried. What you type is text: `<b>x</b>` lands as those characters, never markup (interactive #247). Pure model + tests: `src/board/artifactMorph.ts`, `tests/artifactMorph.test.ts`. Journey (DESK): `e2e/desk_page_editor_test.py` — inline → pane → full → Esc ×2, the pick and its chip, the touch edit, Undo (version 3), Not undone (a helper's version 5 posted straight to the bridge), `<b>x</b>` as text; the fixture's fork learns `expect_head` and its content-edits land as text.
- **A written document and a deck open in their own editors (DES-STUDIO-REBUILD-001 §11 S9; DES-EDITOR-PLUGINS-001 §7.2).** The artifact in a run's block now opens in the editor its recorded style names (`DocSummary.style`, `editorKindOf`): a page as before, a **document** (`doc`, `brochure`) or a **deck** (`ppt`) — `artifact[data-kind]`. Both are the page editor's parts: the same frame, the same touch edit (one `content-edit` → one version, Undo with `expect_head`). A **deck** has a slide strip beside the frame (`slide-strip`, `SlideStrip.tsx`): the slides the engine anchored, named by their titles; a click brings the slide into view and makes it the subject ("about: slide 3 — “…”"). A **document** at full screen has a requirements column (`doc-coverage`, `DocCoverage.tsx`) only when `GET /repos/:id/requirements` serves requirements for the run's repository: the same rows and total as that read, each with where the document names it (a click goes there) or that it does not; with no repository, a failed read or no requirements, the column is absent. **Export ▾** in the header (PDF / web page for a document, PowerPoint / PDF for a deck) uses the existing export wire and answers on a line under the page with a Download link. The element is named in plain words — "Changed slide 3’s title — version 2.", "paragraph 2" — never by its raw anchor id (`anchorWords`). Not built: slide reorder and speaker notes (no engine operation, EP-I3), margin comments and answered/missing coverage (the RFP chain). Journey: `e2e/desk_doc_editors_test.py`.

- **The rules a reply or a step was given, and where a rule came from (DES-DECISION-CAPTURE §3 B10/B11; slice DC-S8).** Under the last reply of a chat turn, and in a run step's sheet, one quiet line reads what crew's `/considered` read says: "2 of your rules considered · 1 set aside · cited 1 (unchecked)" (`considered-line`, `src/board/consideredLine.ts`). It opens to one row per rule — *Considered*, *Cited by the step — unchecked* (the step wrote `[rule:<id>]` and the id is in force; whether it followed the rule is not checked by anything, so that verdict is never claimed and the word "Followed" appears nowhere — pinned by a grep test), *Set aside — other project / replaced / retired / not confirmed yet*, and an invented or out-of-scope citation as unverified, by its id. A row opens its rule on the Rules page. Nothing is drawn when no rule touched the turn, on a daemon before DC-S7, or when the read was refused. The rule drawer (`/steering/policies?rule=`) now leads with scope and effect as one sentence (`rule-sentence`), and for a rule remembered from the operator's words shows **ORIGIN from crew's ledger only** — the verbatim words, who said them, when, how it was remembered and a link to the conversation or run (ids under technical details) — its **history** (remembered, undone — retired never deleted, restated, made to apply everywhere, what it replaces) and **where it was considered**: every turn and step studio has read whose Consideration names the rule, plus a bounded look into the rule's project's recent steps; each step row looks underneath. No "Hold work to it" control (DC rev 2 N7). Journey (DESK): `e2e/desk_rules_test.py`; the fixture serves the DC-S7 `/considered` reads for chat-pay's turns and r-pay-2's steps and, under `steering_rules`, `GET /governance/rules`.

### Fixed
- **The launch form says what a launch will be when the engine is slow, and when there are no steps (studio#431, #429).** The launch preview no longer waits forever. If the engine hasn't answered in 10 s it says "The engine didn't answer in 10 s — the summary below is studio's own reading of this launch." A timed-out preview is not cached, so asking again re-requests it, and an answer that arrives later still lands (only the newest request's). **Send** pressed while the preview is late waits for the engine's answer (bounded to 60 s), since that answer places the first gate, rather than refusing the launch as a failed preview (`PREVIEW_TIMEOUT_MS`, `previewAnswer`, `src/store/planCatalog.ts`). A launch on a repository with no steps, preset or workflow runs as one neutral unit (no PA scope, no review, no delivery), while the page says the PA scores and plans it. It still sends, because a repository as context is a designed launch, but the form now says so first (`launch-plan-note`). The run-level gate's card calls a lone unplanned step "One unplanned step — no PA scope, no review, no delivery", not "The plan you are approving". Journey: `e2e/desk_launch_test.py` (DESK list); the fixture gains `preview_delay_ms`.
- **An escalation card works from the whole verdict, and says which layer denied (studio#430).** The engine keeps a long verdict's 4 KB tail, head-cut with "…", as the denial reason and the escalation's `verdictSummary`, so the card's send-back built its note from findings 5-9 of 9. The note sent to the creator was missing the most important ones. When either text is head-cut, the card now reads the reviewed unit's whole output once (`GET /runs/:id/units/:key/output`, per run and unit). If that output ends with the tail the engine kept, which shows it is the same verdict, the card recommends from it. Otherwise the tail is read with its "…" removed, so the first kept finding still counts. When the judge passed and the evaluator unit's own `VERDICT:` denied, the card says so: "judge (pi): pass · evaluator's own verdict: FAIL — the evaluator is what denied it" (`layerLine`, `gate-verdict-who-denied`). Before, a DENIED head sat over "judge: pass". Journey: `e2e/desk_gate_moves_test.py` gains the step; the fixture gains `gate_move_tail`.
- **Reassign from an escalation gate is one move, and a steering-grid save never sends or reverts to a stale copy (studio#480, #476).** **Reassign** on a seat-failure escalation used to approve the gate, then `POST /reassign` once the run resumed. The approve re-dispatched the unit on the seat that had just failed, the card unmounted, and a refused move showed nowhere. With no steer to carry, the seat now rides the decision in one `POST /runs/:id/reassign {cli}` through the same 10 s undo window (`commitGateReassign`). crew approves and reassigns together and refuses a bad seat before approving, so a refused move keeps the gate open and the card shows the daemon's sentence and **reassign again**. A "Not moved" notice is raised too. A steered retry keeps approve-then-reassign; a reassign refused after its approve is now also said as a notice. Every steering-grid save goes through `planCommit` (`src/board/steeringCommit.ts`):
  - A save that changes nothing against the row it was edited from sends nothing (the reel's stale re-send).
  - A save is the current row plus its own changes, so fields saved since are kept.
  - If a changed field moved on since the edit began, the save is refused, by name.
  - A refused save reverts to the row as it was when the save was made, never to an older copy. Journey: `e2e/desk_gate_moves_test.py` (DESK list). The fixture gains `seat_escalation`, `reassign_refuse` and `GET /__fixture/reassign-posts`.
- **The repo page says "run onboarding" only when no graph was built (studio#461).** An onboarded Markdown-only repo opened on "Language mix not indexed yet — run onboarding" and "Graph not yet indexed", beside a Code graph card that read "Symbols 0 of 7 shown". A failed graph read said the same thing. The page now tells three cases apart (`src/board/repoGraphState.ts`): never built ("run onboarding"), built with nothing to rank ("7 symbols indexed across 2 files — none of them code to rank here.", "No code files in the indexed graph (2 files)."), and a failed read ("Couldn't read the code graph (…)" with **Try again**, which re-reads the graph alone). Journey: `e2e/desk_repo_page_test.py` (DESK list); the fixture gains `repo_graph` (`docs` / `fail`).
- **A failed read, a focused field, a project name, a rejoined chat, a rejected plan, a step gate and a floor-filled plan say what is true (studio#466, #473, #463, #451, #478, #469, #470).** When `GET /runs` fails, the Desk says it could not read your work, in the daemon's words, with **Try again** (`desk-runs-failed`, `desk-runs-retry`). It derives nothing from the missing list: no "N repos never indexed" row, no "Index all" batch launch, no "Nothing has been started yet" (`useRuns` keeps the error; `useNeedsRows` derives no repo row until the first runs answer). ⌘K / ⌘P and ⌘⇧F open the palette from a focused text field such as `/chat/new`'s composer. A field that handles the chord itself (the palette's own input, an editor) keeps it through `preventDefault`. A project name follows one rule, the daemon's (1-120 characters after trimming; `src/board/projectName.ts`), in the New project modal and on the Projects page alike. The modal no longer refuses capitals and punctuation. **Continue in Build** on a rejoined chat whose seats have not replied yet carries the chat's live seats, not an empty selection. A plan rejected with a note ends cancelled. The run page's banner now shows the note ("You rejected it: …", read from crew's `gate.decided` audit, `detail.amend`), and its all-runs link opens the **Cancelled** filter, which lists the run. The gate row's Reject button says how to reject with a note (⌥R on the selected row). A session that says "Waiting on you" for a step gate (before a unit runs, a step's output, an author's own question) now carries that gate's card. It reads "Start the triage step?" or "Accept the review?" in the Desk row's words, with Go / Not now through the one decision path (`ProposalKind` `step`; studio#469). A plan gate whose floor added steps proposes the plan the gate asks about, not the PA's earlier proposal on the team bus. The proposal names all 11 steps in the chain's words and says "3 required by the floor: Test plan, Architecture, Security check". The chain under it lists the same steps (floor steps marked), so "N of M" doesn't change when Go is pressed (`gatePlanOf`, `withGatePlan`; studio#470). Journey: `e2e/desk_run_state_test.py` (DESK list); the fixture gains `runs_fail`, `reject_note` and `floor_plan`.
- **A typed `<b>x</b>` no longer lands double-escaped through the editor host (EP-P1).** The host HTML-escaped `text` ops before posting them — the design's pre-#250 rule — but the engine already lands a `content-edit` as text (interactive #250), so a plugin's edit would have shown `&lt;b&gt;` on the page. The host now sends the text as typed; the engine keeps it text. The wire `selector` is the element's `data-wid` itself, as the engine resolves it and studio's own batches send it (the host had emitted a CSS selector the engine never matched).
- **A paragraph longer than 400 characters can be changed by typing.** The frame's bridge cut every block's text at 400 characters, and that text is the `before` snapshot the engine checks — so an edit to a longer paragraph was called stale and no version landed. A block that holds no other block now carries its whole text; a container carries only its opening, and a cut text is marked (`WidBlock.cut`) and never offered for editing. The edit field is a text area the size of the element, so a paragraph reads as a paragraph while it is changed. A container picked by its edge says it holds other parts instead of opening a field the engine would refuse. A chip already on the composer quotes its element (or its slide) as the page reads now: after the operator's own edit, an Undo or a helper's version it takes the current words; a chip that was removed is not put back (`relabelAboutChip`). A new version's frame opens scrolled back to the element that was edited, not at the top.
- **The default layer never prints your home directory (studio#458, #460, #462 — the rule #444 set for the hand-over card).** The Settings page printed the settings file's absolute path, the Skills page the plugin root's, and an onboarding run's open index output the graph file's — each with the account name and the local folder layout, in a screen share or a recording. One formatter, `src/board/homePath.ts` (`displayPath` for a path field, `displayText` for engine prose), turns an absolute path under a home directory — `/Users/<name>`, `/home/<name>`, `/root`, `C:\Users\<name>` — into `~/…` in the default layer; **Show technical details** shows the full path (`src/hooks/useHomePath.ts`). Applied wherever the daemon's paths render: Settings (`settings-path`, plain type now, not monospace — studio#425), Skills (root, baseline, snapshot and engine titles), every unit-output renderer (the run thread's "Show output", the unit transcript, the Term tab, the step sheet), the registered repositories (list, rail, detail page, project rows, chat scope), the core#406 repository findings, and the governance store paths. Tests: `tests/homePath.test.ts`; the desk journey `e2e/desk_home_paths_test.py` visits every route the ⌘K GO TO group lists (each destination and one of each parametric shape), opens every transcript, and asserts that neither the page text nor any hover title carries the home directory — against the fixture's new `home_paths` switch, which moves every path it serves under `/Users/reel-operator`.
- **The Desk waits for `/runs` before it says "Nothing needs you" (studio#459).** While the first `GET /runs` was in flight the Desk already printed the all-clear and "Nothing has been started yet.", so a slow daemon's first words were a false calm. The headline, the needs-you fold and the projects sentence now hold until the first runs answer arrives, showing "Checking what needs you…" / "Checking…" (`desk-loading`, `desk-projects-loading`) in their place. Journey: `e2e/desk_home_paths_test.py` with the fixture's `runs_delay_ms` switch holding `/runs` for 2.5 s.
- **No home directory and no engine scaffold in four more places (studio#464, #467, #468, #479).** A run paused before its first step showed crew's whole unit prompt on the Desk ("Approve the next step: triage — <goal> ||| PHASE SCOPE: …"); it now reads "Approve the triage step", and ` ||| ` is engine text everywhere a gate question is worded. The seat sign-in panel printed the worker home's absolute path in its "Running …" line and the shell echoed it; the line reads `~/…` and the terminal draws that home directory as `~` (what runs is unchanged). Ask's context pack rides the first message and is stored with it: the pack's stores line now carries names and sizes only, and every transcript shows what the operator typed with the pack folded behind "Sent with studio's context" (opened, it reads `~/…`). The run page's What / Where worktree, the Files referenced rows and their hovers, the file viewer's header, the timeline's file cards, the Delivery section's worktree and push target, and a unit's output in the gate-under-review and legacy history panes all read `~/…` in the default layer; "Show technical details" shows the full paths. The Desk journey `desk_home_paths` covers the new routes: the pre-unit gate row, a delivered run's rail sections and outputs, the sign-in panel and a chat with a stored pack.

## [0.5.19] — 2026-10-01

### Added
- **No fabricated citation renders unmarked: a reply's cited files, symbols and commit SHAs wear the daemon's verdict (crew#561, F-RC1-117 — Wave 1 criterion 2; crew `chatCitations` on `/ws`, `wicked-crew-api-types` 0.67.0).** On the RC1 Phase 6 re-run a seat answered with 26 commit SHAs, two of which existed in no repository, and the thread rendered all 26 as identical plain text. The daemon now verifies every citation against the repositories the chat can read and sends its verdicts; a reply shows them two ways. **Inline:** a citation the seat wrote in backticks wears its state where it sits — struck through with `UNVERIFIED` when it is in no repository, `→ the real place` when the line ref was off, `unchecked` when the daemon's bounded pass did not reach it; the hover says why. **On the reply:** a footer counter — "24 verified · 2 unverifiable" — and one chip per flagged citation, so a citation written outside backticks is named too. The seat's text is never edited: marked, not rewritten. A reply that cites nothing, a chat with no read roots and a daemon predating the frame all render exactly as before — silence, never "verified". A **reload keeps the marks**: the daemon records the verdicts as their own transcript record (api-types 0.68.0, `kind: "citations"`), and the rejoin replay folds it onto the reply it belongs to — without that, the fabricated SHA came back as plain text on the next page load. Wire types are mirrored in `src/api/chat-wire.ts` until studio's `wicked-crew-api-types` pin reaches 0.68.0. Tests: `tests/chatCitations.test.tsx` (the counter, the inline mark, the corrected ref, a fenced block left alone, and the frame landing on the reply it answers) and the journey `e2e/chat_citations_test.py` (a repo-scoped chat at 1440x700, both skins: the reply before the verdicts, then the marks).
- **A gate can amend the run's intent, and the run head says it did (wicked-core#555, crew api-types 0.67.0).** `request_changes` reaches the creator and **Approve + steer** reaches one unit; nothing amended the acceptance list the EVALUATOR is handed, so a mid-run descope could only end in a relaunch — and the evaluator kept failing a withdrawn item (the same tree passed on one attempt and failed on the next). The gate card gains **Amend intent** beside Approve + steer (and beside Request changes on an escalation card): approve-shaped, the note required, no scope — the engine appends the amendment to every unit at or after the cursor, which is what makes it reach the later evaluator. Its undo toast says what actually happens — "The run's acceptance list changes: every phase from here on — the evaluator included — is judged against your amendment instead of the withdrawn launch item" — not "the run resumes". The run head then carries each amendment beside the intent it changed (`RunIntentAmendments`, read off the RUN RECORD's `intent_amendments`, so it survives a reload), with the unit it took effect at and when it was decided. Nothing renders on an unamended run or against a daemon before the field. The arm and the record are typed in `src/api/wave6-wire.ts` until studio's api-types pin reaches 0.67.0. Tests: `tests/amendIntent.k7.test.tsx`.
- **The deliver identity is a setting you can see and set (wicked-crew#549).** The deliver phase pushed under whatever credential the daemon resolved at push time, and the gate said only "under the daemon's GitHub sign-in". System → Runs gains **Deliver identity (GitHub login)**: the account the phase must push as. The daemon checks it against gh's active login AND the credential git would use for the remote's host, and refuses before staging anything when either disagrees, naming both. Empty means the daemon's `GH_ACCOUNT`, and unset there means it pushes as whatever login gh holds — the description says so rather than implying a pin. A login, never a token: the field's own text says it, the daemon stores no secret, and a value that is not a login shows the inline hint client-side (a bad login would refuse every delivery) with the daemon's own 400 landing at the field, not in the page banner. Tests: `tests/SystemSettings.deliverIdentity.test.tsx`.
- **MCP tools: register MCP servers, see what each unit may do with their tools, and approve first use (DES-MCP-TOOLS-001 slice S6; crew `/api/v1/mcp/*`, `wicked-crew-api-types` 0.63.0).** A new rail section, **MCP tools** (`/mcp`), sits between Skills and Steering. Each server row shows its health and age, auth state, enabled tools and a posture summary for the chosen run mode (Gate every step / Gate by risk / Auto), for example "1 read run · 2 write ask". Expanding a row lists its tools with their class and annotations, an enable switch, **Approve** / **Revoke**, and a **Policies** matrix: one row per phase role (creator, evaluator, recon), one column per seat, each cell the engine's own decision (`POST /mcp/policies/preview`, recorded nowhere) with the rule ids that fired; a steering rule id opens its Steering row. **Add existing server** probes a pasted command or URL, previews the tools and their decisions as if saved now, and saves exactly that preview by its `previewHash`. Approving is an audited policy edit crew makes (server = first use; tool = first use and writes); Remove states its consequence first; servers found in a worker home are flagged. **Steering → Policies** gains an **MCP** filter chip (`?mcp=1`) and **Add ▾ → Add MCP policy**: a Subject picker over the registry fills `applies_to`, and a When builder (phase role, seat, class, argument pattern) compiles to `trigger.contains`, which stays visible and editable. The wire types are mirrored in `src/api/mcp-wire.ts` until studio bumps its `wicked-crew-api-types` pin. Journey: `e2e/mcp_tools_test.py` (paste, preview, save, approve at 1440x700, both skins).
- **Demo mode makes a real demo of your running app: plan gate → record → review gate → watch (#373).** Demo mode (the former Video mode) is a governed run of wicked-core's `demo` preset, the wicked-garden demo skill's plan, record and review, on the crew api-types 0.61.0 wire (`src/api/demo.ts`, hand-mirrored until studio's contract pin reaches it). **Start:** say who the demo is for, what to show and the app's URL; nothing launches until all three are filled, and the launch is `POST /projects/:id/demo`. **Plan gate:** the presenter script and the chapter list are the deliverable; approve, edit the script (a PUT at the gate only) or send the plan back with a note. A held team plan (`team_gate`) is approved first. **Record:** each chapter shows recorded, recording or waiting. **Review gate:** the three contact sheets and the reviewer's per-issue verdicts (re-encode, re-record one chapter, fix the app); accept, or "Re-record this chapter" sends `request_changes` naming that chapter only. A review the engine failed offers no Accept, only Review it again or re-record. **Watch:** the stitched MP4 with chapter markers that seek it, Download, and Draft update. Governance is stated where it is true: the recorder and reviewer seats (evaluator ≠ creator), whether the recording was read-only, and whether the script labels synthetic data. `/demo` lists the demo runs, the ones waiting on a gate first. The mode is labelled Demo everywhere.

### Removed
- **The old demo storyboard and wizard (M9b).** `VideoStoryboard`, `DemoWizard`, `demoWire` and `demoHtml` are gone with crew's interactive-demo pipeline; a demo document opens in Document mode.

### Fixed
- **A failed review's headline is its finding however the reviewer heads it (ship-prove-4 R4, #410).** Live on 0.5.18 the evaluator headed its section "Critical finding:", which only a heading starting with "findings" opened, so the send-back headline fell back to every bullet and led with "Read governed-worker skill — exit 0. (+3 more)". A findings heading is now recognised singular or plural, with a severity before or after, as a markdown heading, in bold or as an "X:" line (Findings, Critical finding, Concerns, Issues, Problems, Blocking issues, Blockers). Known non-finding sections (Commands run, Evidence, Verified, What I checked/did, Suggestions, Notes, Summary, Counts, Open questions) are never read as findings. With nothing left, the headline says the review failed and points to its full verdict; it never lists commands. Tests: `tests/gateMoveModel.r4b.test.ts`, on the run's real evaluator text (`tests/fixtures/shipProve4Review.ts`).
- **The launch's delivery checkbox promises a pull request only on a GitHub origin (ship-prove-4 R3b, #411).** The notice already read crew's deliver-target preflight, but the checkbox above it still said "Open a PR when done" on a local origin where no pull request can be opened. The label now reads the same preflight: "Open a PR when done" on a GitHub origin, "Push the branch when done" on a local or other-host origin, "Deliver when done (needs an origin remote)" with no origin remote, and "Deliver when done" while the origin is unread or unknown. Tests: `tests/ChatInput.deliverTarget.r3.test.tsx`.
- **A failed review's "why it failed" list and send-back headline show the finding, not the evaluator's "Commands run" (ship-prove-3 R4).** A governed evaluator writes a sectioned report (What I did / Commands run / Counts / Findings / Open questions / VERDICT); every bullet of it was read as a failing item, so the recommended send-back read "Read `…/SKILL.md` — exit 0. (+8 more)". The Findings section now outranks every other reading — the items under a failing severity (a "Critical:" group or a "Critical — …" line), else its bullets, else its prose; "Verified …" lists and "Concerns: none." are not failures, and file links render as `path:line`. Commands and evidence stay in the raw verdict underneath. An unsectioned review reads as before.
- **The launch says what delivery will really do on the repo's origin, and the deliver approve toast repeats the gate card (ship-prove-3 R3; crew `GET /repos/:id/deliver-target`, `wicked-crew-api-types` 0.69.0).** On a local-origin repo the composer promised "approve it and the run pushes its branch → opens a PR on <repo>", which was false. The notice now carries crew's deliver-gate sentence for that origin ("…a local path, so no pull request can be opened against it…", or "…to <owner>/<repo> on GitHub and opens a pull request there…"); a daemon that cannot say gets the condition ("…pushes its branch to the origin of <repo> → opens a PR there if that origin is a GitHub repository"), never a named PR destination. The undo toast after approving the deliver gate reads the same card sentence instead of a generic "opens a pull request on <registry name>".
- **A push-only delivery reads as delivered, not stranded (ship re-proof N1; crew `delivery: 'pushed'`, `wicked-crew-api-types` 0.69.0).** A run whose branch went to a non-GitHub origin showed "Stranded — … sitting uncommitted… No PR is on record" and a "Deliver — open a PR" button. The Delivery card now says "Delivered as a pushed branch — no pull request was opened, because the origin is not a GitHub host gh can resolve", names the branch and the remote, and offers no action; the badge reads "branch pushed"; the deck, census and campaign rollups count it as delivered (with no PR link), and it never lands in Needs-you.
- **The deliver gate's consent line says what will actually happen (ship re-proof N3).** It read only "Deliver pushes the run branch: 4 files changed…" while the truth for a non-GitHub origin ("no pull request can be opened") sat behind "show the full prompt" and a raw ` ||| `. The line now leads with the workflow's own target sentence from the deliver unit, then the diffstat; without a card it claims no pull request either way. No gate prompt renders the ` ||| ` separator, and the Home gate row recognises the engine's "Approve delivery before unit N runs" prompt.
- **The deliver lift's "base unchanged" line no longer states a SHA it cannot trust (ship-proof F1, wicked-core#682).** On a deliver RETRY the card read *"origin/main is still at c9caa85"* — and `c9caa85` was the RUN BRANCH head, not the base. `outcome: unchanged` means the base did not move, so `baseBefore` and `baseAfter` are the same commit BY DEFINITION; wicked-core's old `Unchanged` arm set `base_before = HEAD`, which equals the base only until a phase commits, so every retry put a false SHA on the consent surface for the one irreversible action. The engine is fixed — and studio ships against engines it did not release, so the card now JUDGES the pair instead of trusting it (`unchangedBaseSha` / `liftContradictsItself` in `deliverLiftModel.ts`). Only `baseAfter` is ever named — on an `unchanged` lift that field is the base tip in every engine that has shipped, while `baseBefore` is the field the defect put the run-branch head in, so a frame carrying only `baseBefore` (an unresolved base tip) names nothing rather than falling back to it. A mixed full/abbreviated pair identifies ONE commit and is not read as a contradiction. A pair that agrees is named exactly as before. A pair that disagrees names NOTHING: the card keeps the claim it can stand behind — "the lift found no change to origin/main — the tree the checks verified is the tree that would ship" (what the frame establishes: the lift found the same base, not that nothing ever moved) — and adds one line saying the daemon reported two different commits and that neither is identified as the base, showing both halves, telling the operator to read the ref themselves before approving, and naming the upgrade. `data-base="named"` / `"untrusted"` on `deliver-lift-summary` so a journey can tell them apart. The run narrator's line is fixed the same way. `lifted`, `conflict`, `skipped` and `failed` are untouched — they name two bases BECAUSE the base moved. Tests: `tests/RunDelivery.lift.test.tsx` (the C7 retry frame, red on the previous main with `origin/main is still at c9caa85` verbatim), `tests/deliverLiftModel.test.ts`, `tests/narrator.wire433.test.ts`.
- **The plan gate's consequence names the plan it gates, deliver included (ship-proof F4).** The line read *"approve runs 6 phases: understand → design → build → review → test → critique"* while the plan on the same card was `pa-scope → clarify → design → build → adversarial-review → test → review → deliver` — 8 units. It was derived from `PlanGateView.editSeed`, which is what the plan EDITOR is seeded with: it strips the two steps an operator cannot author (`pa-scope`, the launch's own `deliver`) and names steps by CATALOG rather than by their own id. Used as if it were the plan, the count, the names AND the presence of `deliver` — the only phase with an external side effect — were all wrong on the card that approves it. `planGateOf` now also reads `planSteps`: every step of `plan.proposed`, in order, nothing stripped and nothing renamed — each with the `id` the card shows it under AND the `catalog` that says what it is, because those answer different questions. The consequence line displays the ids, finds the deliver step by CATALOG (so a deliver step under any step id is named, and a step merely CALLED `deliver` that instantiates something else is not), reconciles the floor's additions — which are catalog names — against both fields so an addition already in the plan under another id is not listed twice, and says the side effect out loud rather than leaving `deliver` to be spotted in an eight-item arrow list. A step the payload could not name is COUNTED and shown as `(unnamed phase)`: dropping it would make the count disagree with the plan again, which is the whole defect. The edit seed still seeds the editor — the two are different things and the fix is that they are no longer confused. Tests: `tests/gateMoveModel.test.ts` (the C7 plan, red on the previous main with the 6-phase sentence verbatim; plus a floor-only addition and a plan with no deliver step) and `tests/SteeringGate.planGate.test.tsx`.
- **Skills: a published snapshot behind the installed garden plugin is named, with Refresh as the next move (#388).** The MCP S8 dogfood's first governed run failed INSIDE a worker with `scripts/mcp/shim.py: not found under the plugin root …/snapshots/000005`: the snapshot was generation 5, published from a baseline captured before wicked-garden#1192 added that file — and every MCP call a worker makes goes through that shim. The remedy (Refresh baseline → Publish) worked, but nothing on the page had said the root was behind the install, for two independent reasons, both fixed. (1) Nothing compared them: crew now reports the INSTALLED plugin's bundle content hash (`SkillsManifestResponse.installed`, wicked-crew#718's sibling change) and the page shows a row when it differs from the baseline — consequence first ("Workers are running skills older than the plugin installed on this host"), then the install's version, kind, hash and HEAD sha beside the baseline's, then **Refresh baseline** and **Publish** on the row itself. A comparison the daemon could not make is stated, never read as current, and a daemon too old to report it says nothing. The comparison is the content hash, not the version string — the dogfood's install had the same declared version. (2) The existing per-skill `unpublished` badge is judged over the files a SKILL owns, so it is structurally blind to the support tree — `scripts/`, `schemas/`, `.claude-plugin/`, `pyproject.toml` — which is exactly where the missing shim lived. The same row now names unpublished support files, with the first three paths, and in that state **Publish** is the primary verb and the copy does not tell the operator to refresh a baseline that is already current. Screenshots at 1440x700 caught two things measurement did not: markdown backticks rendering as literal text, and a headline that named the installed VERSION beside a header line showing the same number — it now says "the same version number, different files" when they match, which is the dogfood's own case. Tests: `tests/skillsApi.test.ts` (`baselineDrift`, `unpublishedSupport`) and five cases in `tests/SkillsPage.test.tsx`.
- **MCP: a pasted secret is written when you SAVE, together with the server (wicked-crew#719).** Adding a server wrote the secret to the OS keychain with `PUT /mcp/servers/:name/secret` and then previewed and saved, because crew refuses to probe an authenticated upstream without a secret. A failure anywhere after that write left a keychain entry with no server — invisible, because a keychain service's entries cannot be enumerated — or a server whose secret never landed. The value now rides the preview body (`secret`) and crew writes it inside the save, so the pair commits together: ONE request, the reference derived from the server's name rather than learnt from a pre-write, and the value kept in the form (nothing was written, so a correction still works) until the save. The panel's copy and the replace-a-live-secret consent say "when you save" instead of "when you preview", which is what they now do, and the stale-write hazards that consent guarded are structurally gone — nothing is written back mid-flight. A preview that answers AFTER the secret was corrected is now dropped rather than shown (review of PR #391, HIGH): the value is deliberately not part of the form key, so the success path needed the same value guard the failure path already had — otherwise Save would have committed the preview staged with the typo by its `previewHash`, beside a form showing the correction. `mcpApi.putSecret` went with the old flow.
- **Workflows: a drop-in definition the engine refused is named, with its reason (wicked-crew#718).** crew listed defs wicked-core had skipped at boot, so the selector offered `mcp-s8-dogfood` and the launch 400'd `unknown workflow`. crew now serves only what the engine accepted — so nothing can launch a refused def — and reports the rest as `unavailable`; the Workflows surface shows them with core's verbatim reason (`gate evaluates nothing: write-a-note — the phase declares executes_code but pins no validator …`), so the operator who authored the drop-in learns why from the page instead of from a failed launch. A daemon too old to report the field shows no row. Tests: `tests/WorkflowViewer.refused.test.tsx`.
- **An authenticated MCP server can be added at all, and a bearer API is sent its scheme
  (DES-MCP-TOOLS-001 §7, found by the S8 dogfood).** The add panel takes the secret's **value**, not
  only a reference: pasting one writes it to the OS keychain (`PUT /mcp/servers/:name/secret`) before
  the preview, then the field clears and the panel names the reference crew stored. Previously the
  panel could only offer a `keychain:` reference it had no way to fill, and crew refuses to probe an
  authenticated server unauthenticated ("auth.ref … resolves to no secret: set it, then try again"),
  so **every** authenticated server failed at Preview; `mcpApi.putSecret` existed and had no caller.
  A refused write (a secret under 8 characters, no OS store) stops before the preview and says why.
  A secret write that outlives the form it was started from is not written back: the value is in
  the keychain, but the reference never lands on a panel the operator has since retargeted at
  another server, and correcting a typed secret while its predecessor is still being written keeps
  the correction (codex review rounds 1-2 on #387). A header-injected secret also gains its **scheme** (`McpAuthConfig.prefix`, which the broker
  already honoured as `${prefix}${secret}`): without a field for it, an `Authorization: Bearer
  <token>` API was sent the bare token and answered 401. stdio servers, whose secret is the env
  var's whole value, are offered no scheme. A typed scheme is sent with the one space a header
  needs — `Bearer` and `Bearer ` both send `Bearer <secret>`, a separator scheme like `token=`
  is left alone — and the panel shows the header it will send, spacing included, because a
  trailing space in a text box is invisible and `Bearertoken` 401s exactly like no header.
  Pasting a secret for a name that is **already registered** replaces the credential that server's
  running calls use, before anything is saved — so the panel says exactly that and will not
  preview until the operator ticks it, and retyping the name or the value takes the consent back.
  (The keychain write is still not atomic with the save: crew has no staged-secret route, so an
  abandoned replacement leaves the new value in place. Named where it happens.) A pasted value
  decides the reference, so a half-typed one no longer blocks it, and any edit clears the last
  failure along with the held preview.
- **Retire on a memory row removes that one memory (#206).** The row's Retire now calls crew's
  `POST /memory/retire-item` and erases exactly that memory; its confirm says the rest of the scope
  stays. The subtree erase is a separate, quieter "Retire scope…" whose confirm names the whole
  subtree and its count. A daemon that cannot erase one memory (crew before the route, or a
  wicked-estate before erase-by-id) is named in the note. Nothing is deleted then, and nothing
  falls back to the subtree.
- **Run rows name what the run is (#230).** A row reads Onboarding, Document, Bug fix, Feature, … from
  the daemon's `run_identity` (a run that answered a document reads Document), not "Build" for every
  run. A one-word label before a colon ("Runs: …", "Recon: …") no longer becomes the whole title. A
  delivered run shows its delivery chip on the row.
- **The recon launch copy says what recon does (crew#473).** The intake gate comes before the survey
  and approves the survey itself; the plan is the run's output and nothing is launched from it. The
  problem framing is now one sentence, because the planner turns each sentence into a unit.
- **Chat replies show the answer (#237).** A collapsed reply's teaser is its first heading or first
  real sentence, not a leading `---` or the seat narrating its own tool use ("I'll explore…"); the
  now-bar uses the same teaser. claude's "Compacting... Compacting completed." session notice is
  dropped from the reply. A GFM table whose header row was glued to the sentence before it (a
  stream that joined two blocks) renders as a table instead of one fused paragraph.
- **A question several seats answered says the answers are unreconciled (#238).** Once every seat
  of a round has replied and two or more answered, the thread adds "N seats answered separately
  and nothing reconciled them — they may disagree; compare before acting". Continue in Build now
  carries the whole conversation instead of its last 6000 characters.
- **Each chat seat states its grounding, and every reply its cost (#277).** Warm seat chips read
  "grounded" or "ungrounded" from the chat's code-graph binding, with the daemon's reason on
  hover. A reply whose seat reported no usage reads "unmetered" instead of a blank, and the chat
  header totals the priced replies and counts the unmetered ones.
- **The gate card offers the new escalation arms, each with its consequence first, and only where crew accepts them (wicked-core#469, #467; crew#699).** A repo-checks floor that did not finish (`denial.source: repo_checks_timeout`) now renders the escalation layout with three more buttons: re-run the checks with twice the time (`extend`), re-run with the targeted tests (`targeted`), and accept what passed (`accept_partial`: the checks that did not pass or did not run are waived and listed; offered only when the floor report names one). An evaluator the worktree guard denied, whose edit the engine restored and pinned, offers "Adopt the evaluator's edit" (`accept_suggestion`), naming the paths, the suggestion ref and the creator phase it goes back to; it is offered only when the denied unit is an evaluator with a creator before it. Each sends `POST /runs/:id/gate {approve: true, action}` and nothing else (the arm takes no note), typed locally in `src/api/wave6-wire.ts` because studio pins api-types 0.40.0, and its undo toast says what it does. A timeout gate no longer recommends "Retry with the validator's findings", since the floor judged nothing. Tests: `tests/SteeringGate.escalation.test.tsx` (the timeout and suggestion blocks fail on the previous main).
- **The gate card leads with the work under review and names where the gate came from (#232).** A pre-run gate ("Approve unit N before it runs: …") now opens with "Under review: <phase>" (the engine's `awaitingHuman.reviewingOrd`, else the last finished unit), its output one click away (read only when opened), and "Approve runs next: <phase>". The footnote no longer claims every gate is "Workflow-declared": it reads the engine's `gateKind` (`run_level`, `def`, `deliver`, `terminal`) and says nothing when the daemon names none. The run header's working unit now comes from the live log (the latest `unitExecuting` not since finished or gated), so it no longer lags a unit behind the feed. Tests: `tests/gateCard.w2s3.test.tsx`, and the gate-source cases in `tests/SteeringGate.escalation.test.tsx`.
- **A judge the engine skipped reads as "judge skipped — reason", never as a verdict (#306).** `agentVerdict: "skipped"` (wicked-core#539: the only eligible judge seat was the creator's) is read as no judge verdict on the gate card, the decisions ledger and the verdict detail, each of which shows the engine's `judgeSkippedReason` and `judgeDistinct: false` instead of a verdict chip or "agent judge". Typed locally (`judgeVerdictOf`, `judgeSkippedOf` in `src/api/wave6-wire.ts`). A `"pass"` verdict is unchanged.
- **A steer at a pre-run gate can target the fix phase (wicked-core#465, studio half).** When the unit about to run is not the creator and a creator phase follows (the intake gate before triage), the card asks where "Approve + steer" goes: the creator phase (the default, sent as `amendScope: "creator"`) or the unit about to run. An intake steer written for the fix no longer lands on triage.
- **Gate card follow-ups from #308 (#310).** R6: every failure escalation (the dead-seat, never-seated and promptless worker-failure gates) renders the escalation layout. R7: the reassign-absent assertions now seed a seated failed unit and check `steering-reassign-row`, so they can fail. R8: the Revise seed scans back to the last evaluation that said something instead of stopping at a delivered run's clean deliver evaluation. R9: a host that does not hydrate events (the steering-author and testing panels) still reads the floor-failed prompt and the request-changes verdict prompt as escalations; the legacy worktree-guard prompt keeps Approve. R10: correcting the #299 bullet below, the floor-failed layout keys on the `repo_checks` denial alone, not on the prompt.
- **The Document composer chooses its council (#302).** The launch composer's seat chips are
  toggles now, not an inert row: defaulted like the Build composer's (the stored default seats,
  else every seat enabled for councils) minus the seats the roster says will not answer (not
  council-eligible, or signed out), which are named on a "council: claude · pi — left out: …"
  line. The choice rides the create as `clisJson` (crew#631), so the draft run convenes exactly
  those seats; with every seat unchecked, Create is refused. The Video wizard is unchanged.
- **No export on the v0 placeholder, and the collapsed panel says what it holds (#236).** The
  export bar is not offered on v0 (the bridge's "Building…" placeholder) in the panel, the
  version strip or the board tile. The collapsed rail labels its tabs, and Chat reads
  "Chat · Export", so a document opened directly shows where the conversation and the downloads
  live.
- **Studio no longer offers levers that cannot work (#315).** With every selected seat benched or
  not council-eligible, Send is disabled and a line names each seat's reason (Cmd+Enter posts
  nothing either), instead of a "Ready to send" beside the composer's own warning and a launch that
  fails at distribution. A gate whose unit's launch was refused by its environment (the engine's
  "refused its environment" or "failed again … before its work was judged", or a `stepFailed` of
  kind `environmentRefused`) shows no reassign row and says why; a seat-attributable failure offers
  only seats that can take the retry and names the rest with the roster's reason. Retry failed
  relaunches no run whose pool the roster says no seat can take, and a relaunch carries only the
  seats that can.
- **A team message at a plan gate gets a receipt (#367).** After the inject lands, the emptied
  composer and its hint line say what was sent and that it is queued for the team's next turn while
  the plan gate stays open; typing again clears it. A failed send still shows the error.
- **Approving the deliver gate says what leaves the machine (#368).** Its undo toast (and the gate
  chip's title) now reads "Pushes branch `wicked/<id>` and opens a pull request on `<repo>`, under
  the daemon's GitHub sign-in" instead of "The run resumes past this gate". Other gates keep the old
  line.
- **Losing the daemon now says how to get it back (crew#551).** The lost-connection banner was
  written but never mounted, so a studio whose daemon had gone (a reboot, a crash) showed only a red
  pill in the health rail. `ConnectionStatus` is now a banner that App mounts: while `/ws` is down it
  says the connection to the wicked-crew daemon is lost and reconnecting, and names the same one-line
  fix `wicked-crew status` prints (`wicked-crew serve`, or at every login `wicked-crew serve
  --install-service`). It renders nothing while connecting or connected.
- **A run the stall watchdog handed to you survives a reload (#284).** After the watchdog spent its
  automatic recoveries, a reloaded run page showed an executing run with nothing but Cancel. Crew
  now serves the watchdog's frames in `GET /runs/:id/events`; studio folds them back when it
  hydrates the run's log, so the run page shows a needs-you card ("Needs you: unit 5 (deliver)
  silent 30 min; 2 automatic recoveries spent (bash → claude → codex)") with **Reassign the unit**
  and, for an agent unit, **Nudge the worker**, and the needs-you queue counts the run again. A
  replayed watchdog frame no longer duplicates its live copy in the run log.
- **P never shows "Nothing needs you" while a gate is up (#369).** The queue builds its gate rows
  from the run list, which trails the live gate frame by a refresh; a gate the live store holds but
  the queue has not folded yet is now the peek target.
- **Team-model routing reads as a routing, not "degraded: undefined" (#332).** A `teamed` unit
  renders "Routed <seat> (team model, no council)" in the assumptions panel and "Routed: <seat>"
  in routing provenance. `wicked-crew-api-types` moves to 0.40.0 (the `teamed` arm); the wave-6
  and skills mirrors are re-vendored to it (line ranges; the `routingMethod` union gains `teamed`).
- **Home scrolls.** At 1440x700 the landing's own column was `overflow: hidden`, so the portfolio
  wall, the Quiet band and Unfiled runs sat below the fold with no way to reach them. The Home pane
  is now the one scroller (the rail and the status bar stay put) and the wall windows its rows
  against it; a run page whose gate card outgrows the pane scrolls too. New journey `main_scroll`
  (in the behaviour set) wheels to the last Home section and checks every top-level page for a
  clipped pane.
- **Wave A home, verified on the live rig at 1440x700.** The tile repair moves ("Retry", "Replay")
  sat over the tile's value row and covered a two-digit value's delta badge or unit; they now take
  their own line under the tile. A failed run with no `ended_at` (the daemon booted after it ended)
  now ages by the engine's terminal clock `finished_at` instead of showing "age unknown". A daemon
  without the replay route (404, crew before #689) is named as too old, with the host CLI that
  still drains the outbox, instead of "the daemon refused this — not found".

### Changed
- **Letters always type: every global shortcut moved off bare letters, for every skin (DES-STUDIO-REBUILD-001 §5.6, slice S2a).** A focused card or button used to swallow `j`, `a`, `r`, `x`, `p`, `g`, `b`, `n`, `t`, `u` and `?` as commands — a stray `a` approved a gate. Global chords now carry ⌥ (matched on the key's position, so macOS Option works): ⌥J/⌥K walk the triage cursor and the needs-you queue (the arrows still do), ⌥A/⌥R approve/reject the selected or focused gate, ⌥X selects a gate for batch resolution (Space no longer does), ⌥P/⌥G/⌥B peek/jump/back, ⌥N opens the steer note, ⌥T/⌥U switch a finished run's lenses, and ⌥/ opens the shortcut overlay. Ctrl/⌘ chords (⌘K, ⌘P, ⌘⇧F, ⌘⇧K, ⌘⇧A) are unchanged. The registry refuses a bare printable chord at registration, and `tests/chordModifiers.test.ts` enumerates every chord under `src/`. The skin contract is restated in `src/theming/skins.ts` and `e2e/skin_contract_test.py`: a skin changes no behaviour; every route is reachable under every skin, by its nav or ⌘K; keyboard behaviour is identical across skins. The safety semantics are unchanged: the 10 s undo window, one decision per gate, Esc never dismisses a decision.
- **Letters always type into a composer (DES-STUDIO-REBUILD-001 §5.6 rule 4, slice S2b).** A letter, digit or symbol typed with no modifier while focus is on the page, a card or a button — not in a field, and not inside a control that owns its keys (a radiogroup, listbox, menu, tabs, slider) — now lands in a composer: the open Ask dock, else the page's composer (chat, launch, the Steering assistant), else the Ask dock, opened holding what you typed (opening it only reads). The gate card's steer box never takes these letters, because its send approves the gate: typing never answers a question. Nothing is sent until you send it yourself. Space still presses the focused button. Tests: `tests/typeToComposer.test.tsx`, `tests/AskDock.test.tsx`, and the journey `e2e/type_to_composer_test.py` (body, a focused card, a focused Approve button, the launch composer, the gate thread and a radiogroup; 0 gate POSTs past the 10 s window), now in the CI behaviour set.
- **"While you were away" is one line that never holds the page.** The handover was a four-column
  panel that grew with its items and pushed every Home section down (with ~3 items per column, the
  Needs You queue started 552 px down at 1440x700). It is now one fixed-height strip: "Since 21:11 ·
  3h ago — [2 decisions due] [1 broke] [1 finished] [1 done for you] · Got it". *Decisions due* and
  *broke* scroll to and briefly highlight their rows in the Needs You queue, where Open gate and
  Retry already live. *Finished* opens an overlay listing each finished run with Open, Draft update
  and Reuse as preset (the Runs list's next-use model). *Done for you* opens an overlay of what your
  standing orders and the system did, each with Open and its audit entry. Overlays float over the
  page, so opening one moves nothing. Escape or an outside click closes them, and focus returns to
  the chip. "Got it" records the visit, and the handover also clears itself once every item it
  listed has been acted on or resolved.
- **Standing orders no longer take a permanent row.** With none in force they are a small header
  chip ("Orders: none · Mark me away"). With some, they are one header line ("3 orders active ·
  while away: will approve … · Manage · Mark me away"), and the full preview and crew's invariant
  sit in its tooltip and at the head of Manage, which is now an overlay.
- **Palette and controls polish (tokens and CSS, no layout changes).** A slate-ink surface ramp
  with a cool bias, tinted ink, hairline border tokens, an iris-blue default accent (230/74/68,
  replacing the stock violet 258/72/62; "Reset to default" on Theme picks it up) with dark text on
  it, a warn-orange status, and a light theme whose text, accent and status colours all clear
  WCAG AA (the old light theme's amber measured 1.2:1). One button vocabulary (`wk-btn` primary /
  secondary / danger / quiet, with hover, active, focus-visible and disabled states) on the gate
  card, Home's verbs, the Needs You rows, the run header and the undo toasts; the gate card's
  recommended move is the single primary; status fills are washes rather than slabs.
- **Design-council pass on the polish (wicked-studio#370).** The Ask bubble reserves room instead
  of covering the composer, the Home tail and the toast pointer; disabled controls are a dashed,
  unfilled structure rather than a faded copy; focus draws a ring plus a transparent outline so it
  survives forced-colors mode; the gate card reads its consequence before its verb and keeps its
  answers in fixed slots (Reject is always the right column); status dots carry a shape per state;
  every control is a 24px target; field edges clear 3:1 (`--border-input`); amber means only
  "waiting on you"; one page-title token. `tests/tokens.contrast.test.ts` measures every ink step
  (4.5:1) and the field edge (3:1) on every surface in both themes.

### Added
- **Capture anything, where you already are (Studio OS behaviour 8, on the Wave A–C pattern).**
  A **Capture** verb sits beside **Do Work** in Home's verb row, and the same drop is in the Ask
  dock. Paste notes or a transcript, add files, or drop a whiteboard photo, and pick the project.
  The consequence is said before the send: the team files what these say as proposals on that
  project, they land in Needs You on Home, and nothing is kept until you accept it. The drop posts
  `POST /projects/:id/capture` (crew api-types 0.48.0), and crew files a small run whose only output
  is proposals in the ONE queue. There is no second review surface: while the run works, studio
  re-reads the pending queue into the needs-you sources, so the rows land in Home's EXISTING
  proposal triage (#357). The triage line names what the team filed each row as ("Memory only — a
  captured decision: …", "Changes enforcement — lands a development rule (warn) from your
  capture"), and "Accept N memory-only" covers the harmless ones. The Capture verb carries the last
  capture's count ("· 5 waiting"); the open drop and the Ask dock show the full line (how many wait,
  split by consequence, with **Review in Needs You**). Journey: `e2e/capture_test.py`, in the
  behaviour set.
- **Standing orders: the Away switch says what it will do (Studio OS behaviour 10, on the Wave A–C
  pattern).** Home's Standing-orders strip carries the away switch with its consequence first: a
  preview built from the orders in force ("While you are away: 3 orders active: will approve band
  0-19 (LOW) unit reviews on Northwind; …; deliver gates always wait"), beside crew's invariant (no
  order answers a deliver gate or a high-risk plan approval; a message an order writes is queued,
  never sent). The list is the ONE list: orders made at a gate ("make it a rule", #356) and by the
  trust receipt (#360) appear with the ones typed in words, each saying where it came from, and the
  rule words read band and preset orders. Add an order in plain words, **Read it back** (crew's seat
  parses it, the rule is said back), **Keep this order**; a rule the invariant refuses cannot be
  kept. The handover gets a "What your standing orders did" section (only when an order acted),
  naming the order behind each approve, hold or queued message. The order types are the ones
  `src/api/gateHistory.ts` already declares; the rest of the wire is hand-declared until studio's
  `wicked-crew-api-types` pin carries it. Journey: `e2e/standing_orders_test.py`, now in the
  behaviour set.
- **Home's elements carry their own next move (Wave A, lane home: ideas 3, 5 and 14).**
  *Collapse clones*: two or more never-indexed repos fold into ONE Needs You row whose line states
  the consequence ("Launches 9 onboarding runs · ~N min each (median of K past onboards)", or "time
  unknown" when none has finished) and whose "Index all 9 repos" launches one onboarding run per
  repo through `POST /repos/:id/onboard`, reporting what launched and what was refused.
  *Numbers are repair moves*: the Governed tile's dead-letter count carries "Replay", which asks
  `POST /governance/deadletters/replay` (crew#689) for a DRY RUN first and shows what would move and
  that failures stay quarantined; the real replay posts only on confirm, then diagnostics is re-read.
  The Failed tile carries "Retry", previewing the failures in its window not yet retried and
  relaunching exactly those (onboarding runs through their repo's onboard route, the rest through
  `POST /runs` with `retryOf`, the run's seats as roster seat objects where the roster still has
  them, and `deliver: 'none'` on repo-scoped workflows). *Broken-clock pill*:
  an absent or impossible age (before 2020, i.e. a seconds-as-ms slip, or in the future) renders as
  an "age unknown" / "impossible age" pill linking to the record, never "20702d", on the Needs You
  queue, Home's recent activity and quiet chips, and the runs list; a group's age and the "oldest
  waiting" line ignore broken clocks. `tests/waveA.home.test.tsx` and `e2e/wavea_home_test.py`
  (added to the behaviour set) pin it.
- **Chat stays off delivery when it is an engine preset (DES-TEAMING-002 M3, crew api-types 0.48.0).**
  `chat` and `onboarding` are now the engine's built-in presets: `GET /workflows` no longer lists
  them and `GET /presets` carries `system: true` on them. The run-kind lookup
  (`isSystemWorkflowIn`) reads a preset's `system` flag when no def has the name, so the chat
  surface's `workflowOverride: 'chat'` launch is unchanged: no `deliver` key, no deliver notice,
  and no launch preview for a system preset. On an older daemon the def still answers first.
- **The plan UI for team runs (DES-TEAMING-002 T9).** The composer's **Phases** picker lists the
  engine's catalog (`GET /catalog`), not a list of our own; a composed plan launches as `plan`
  (with an optional touch set), never `workflow`. Before Send, a **launch preview**
  (`POST /plans/preview`, for a composed plan or a named preset) shows the score, the band, the
  steps the floor added, and whether the launch pauses and why. A plan the PA will scope first
  (`graph: "pending_pa_scope"`) shows no score and no floor markers, because its floor is only the
  baseline's. `before:N` is sent as `before:N+1` when the preview's first step is the PA's
  `pa-scope` step (ord 1). The engine accepts only a number there, so the shift is read off the
  preview. A live preset or user-plan run gets a **Plan** section on its run page: adding phases
  sends `POST /runs/:id/plan` with a fresh `requestId` per edit and shows the answer's band,
  high-risk flag and floor additions. Retrying a lost answer re-sends the same `requestId`, and
  `duplicate: true` reads "Already applied". The types are hand-declared from
  wicked-crew-api-types 0.47.0 (`src/api/teamPlan.ts`) until a published version carries them.
  `e2e/t9_plan_ui_test.py` covers all of it under both skins.

- **The Needs-you queue lives in the app shell.** Its inputs (live chats, campaigns, the repo
  register, pending proposals) are loaded by one app-level store (`store/needsSources.ts`) and
  folded by one hook (`useNeedsRows`), so Home, the right rail and peek read the same ranked rows
  on every route. Under `compact-rail` the right rail now shows on every route, and peek off Home
  sees proposals, chats, campaigns and repo graphs, not only gates and the `/ws`-fed stores. Each
  input is read once and re-read only when Home finds it older than 30 s, so a route walk re-reads
  nothing. The shell's board model and the launch composer share the one `GET /repos`, and the
  pages that already read chats, proposals or repos deposit their answers into the store without
  a request. `e2e/needs_shell_test.py` covers the rail on a run page, peek on a run page, and the
  request budget.
- **Skin contract.** Studio's shape is now a skin over the one behaviour layer. A skin is a
  manifest (`theming/skins.ts`): token overrides of the same semantic-token names tokens.css
  declares (never a primitive, never a colour), a shell layout (`classic` | `right-rail`), and a
  variant for each behaviour surface (Needs-you queue, live runs, handover, peek card, undo
  toasts, nav rail). The active skin rides `studio.appearance.skin` beside the theme, is stamped
  on `<html>` as `data-skin` (default `studio`, the current look), and is chosen in a new Skin
  picker on the Theme page. The proof skin `compact-rail` docks the Needs-you queue into a
  full-height right rail on Home, collapses the left nav to icons, and tightens the type and
  spacing scales. Every destination the full nav exposes stays reachable in the icon rail:
  each section's glyph, Notifications, Settings (an icon flyout with Theme / Workflows /
  System) and Health (the heart icon, opening the health registry in a flyout), each with an
  aria-label; the icon variant no longer hover-expands. The e2e fixture's `STUDIO_SKIN` env var boots any journey under a skin;
  `e2e/skin_contract_test.py` checks that the structure changes, the queue behaves the same, and
  the nav's destinations are the same set under both skins.
- **Wave 1 — dark when healthy.** The home board's WORKING band collapses to one count line
  (`Working (n)`, expandable); only exception bands (Needs you) open by default, so a healthy
  portfolio shows no animated card and the one gated project is the only expanded card. The rule
  lives in `board/bandExpansion.ts`; the expansion and the board's scroll ride the history entry
  (`hooks/useHistoryState.ts`), so Back restores them.
- **Wave 1 — raw in one step.** Palette verbs for ANY run by id or intent words: `>events <run>`
  opens `/runs/:id/events` (the run's raw event JSON), `>files <run>` opens `/runs/:id/files` (the
  existing worktree/diff viewer), `>config` opens `/system`. Each is a route, so browser Back
  returns to where you were with the palette closed. Targets live in `palette/runTargets.ts`.
- **Wave 1 — outbound harness.** A "Draft update" action on every run drafts the PR description
  (completed run) or a status update (anything else) from crew's `GET /runs/:id/deliver-text`, in
  an editable text area with a Copy action. One data function (`api/outbound.ts`,
  `{kind: 'pr' | 'status', runId}`) and one action list (`OUTBOUND_ACTIONS`, Copy only today).
- **Wave 2b — one queue ranked by consequence.** The home needs-you queue adds MCP elicitations,
  agent steer requests (the bell's unread `steer_requested`), the stall watchdog's needs-a-human
  escalations (`workerStallEscalated`, superseding the board's stalled-run row) and pending
  steering/memory proposals. One ranking function (`compareNeeds` in `board/needsYou.ts`): the
  kind's consequence class, then the waiting-age band (longest waiting first), then stakes, then
  exact age and key. Alike simple items fold into one expandable row ("2 approvals",
  `board/needsQueue.ts`). Focus the queue and j/k walk it; Enter expands a group or does the row's
  verb (`hooks/useNeedsQueue.ts`). A failure now dates from the daemon's `ended_at` first.
- **Wave 2b — handover on arrival.** Studio records your last visit (a visible tab, in
  localStorage). After an absence of at least 30 minutes (`studio.handover.awayMinutes` in crew's
  settings store overrides the default), Home opens with a "While you were away" panel in a fixed
  order: decisions due, what broke, what finished, and what the system did for you (system-actor
  audit entries via `GET /audit?since=`, crew#677). Every row links to its run. Dismissing the panel
  keeps it closed until the next absence (`board/handover.ts`, `store/visit.ts`).
- **Wave 2b — switching projects with a brief.** Switching projects from the context header keeps
  your current mode and lands where you last were in that project under that mode: the route, and
  the scroll once the surface can hold it. A band then shows what changed since you left,
  e.g. "since 14:05: 1 run finished, 1 gate". Leaving a project snapshots its runs' statuses, and
  the brief compares against that snapshot (`board/projectBrief.ts`, `store/projectVisits.ts`,
  `hooks/useProjectVisits.ts`).
- **Wave 2b round 2 (review of #336).** The queue's cursor no longer pulls focus back from Ask or
  any input on a live update, and focus and selection now agree: a click or a Tab onto a row
  selects that row, and focus leaving the queue clears the selection. Enter acts only when the
  selected row (or the queue itself) has focus, so Enter on a focused Retry runs Retry. The wall's
  triage keys (j/k, a/r, x/Space, Enter) stand down while the queue has focus, so `a` can no
  longer approve a wall-selected card's gate from inside the queue. The minute heartbeat now
  treats a gap past the threshold (a laptop that slept with the tab open) as an arrival instead of
  overwriting it. The handover's "system" section says it is checking while the audit read is in
  flight and says the daemon cannot say only when the read fails. The project brief snapshots only
  live runs and counts a run as new only when its `created_at` is after you left.
- **Wave 2a — peek, jump, back.** `P` shows the top item that needs you (for a gate, its prompt
  and the evaluator verdict it is asking about) in place, with the URL unchanged; `G` goes to that gate;
  `B` puts you back exactly where you were: the route, every `data-place-scroll` scroller's
  offset, the focused control, and any panel registered with `usePlacePanel`. All three are in the
  shortcut registry, so the `?` overlay lists them under "Peek, jump, back". Behaviour in
  `board/peekTarget.ts`, `store/place.ts`, `hooks/usePeekJump.ts`; `PeekCard` only renders.
  The peeked item is the top of wave 2b's ONE ranked queue (`needsYouRows` → `compareNeeds`;
  a folded group stands for its top member), so peek and jump follow the queue's ranking.
- **Wave 2a — preview, then commit, with an undo window.** A gate decision from the board chip,
  the triage keys (`a`, `r` + note), the palette verbs, or the batch bar is queued for 10 s with an
  Undo toast ("Approving in 10 s", what will happen, Undo); the `POST /runs/:id/gate` goes out only
  when the window ends. Undo sends nothing and the gate stays open; closing the tab inside the
  window sends nothing either, and the toast says so. A batch is one window, then the sequential
  fan-out. Behaviour in `board/undoQueue.ts`; `UndoToasts` only renders.
  Every human gate decision in studio rides it: the thread's gate card (buttons and its `a`/`r`
  keys), the project dashboard, the steer composer, the reassign control and the unit detail all
  decide through `commitGateDecision`, and `tests/gateWireSingleCaller.test.ts` fails if any other
  module calls the gate POST.
  A queued decision is about ONE gate: it records the gate's `ord` and sends it (crew#681 answers
  409 `gate_changed` / `gate_unknown`; any refusal is shown as "Not sent: …" with the server's reason,
  never resent). If that gate
  is answered elsewhere, the run moves on, or a NEW gate opens on the run during the window, the
  decision is dropped unsent and the toast says so. Every outcome is visible whichever surface is
  mounted (sent / failed / not sent); a refused second decision is never silent. The toast names
  the gate ("Approving beta · b1 in 8 s"); the gate card shows the shared queued state with its
  controls disabled; peek, triage selection and batch skip gates that already carry a decision;
  a reject reason survives Undo; `B` after chained jumps returns to the first origin; `P`/`G`/`B`
  stand down under a modal or the `?` overlay.

### Changed
- **A gate decision that outlived its gate is refreshed, not retried.** On crew's 409
  `gate_changed` / `gate_unknown`, the one decision path (`board/gateActions.ts`) re-reads the
  open gate, shows it, and says the gate moved; nothing is re-sent.
- **Runs are classified by the daemon's `run_identity`.** A run's kind comes from
  `run_identity.system` / `.kind` (api-types 0.46.0), and a launch's from the def's `is_system`.
  Studio's own `SYSTEM_WORKFLOW_IDS` list is deleted. On a daemon before 0.46.0, a cold cache shows
  a machine-owned run's worktree line (a fact), never the "no deliver phase" claim.

### Fixed
- **Dogfood fixes on the launch screen and the plan gate (2026-09-27 findings D1-D4, D6, D10,
  D11, D15).** A `plan_approval` gate now shows why the plan scored as it did (score, band, the
  score's reasons from `GET /runs/:id/team`, what the floor added and why), hides the scope
  step's verdict and the doubled "manual mode", and offers approve, approve with an edited plan
  (the T9 picker, seeded from the held plan) and reject; "Approve + steer" and the steering
  composer are gone there (the daemon refuses amend text), and the bottom composer sends a team
  message instead. The launch screen says the team model in one line, shows the no-PR notice only
  for a build launch without a repo, gains a repo picker beside Project, hides `deliver` in the
  phase picker when the launch delivers, reads the roster's `auth` for "sign in needed", and drops
  the file-attach control that never sent its files (a launch cannot carry files to its run).
  Home's "Never indexed" age reads the wire's epoch seconds (was "20702d").
- **Back after opening a gate.** The thread's gate card consumed the `#gate` hash with
  `history.replaceState(null, …)`, which wiped wave 1's in-app mark from the history entry, so a
  later Back from that entry went to a fallback page instead of the previous one. The entry's
  state is now kept whole (`keepEntryState`).
- **Wave 1 — project switch reused the previous project's run.** The project shell's per-mode
  artifact memory was not scoped to the project, so after switching project a mode tab could route
  into the old project's run (`/p/beta/build/a1`). The memory is now keyed by project
  (`hooks/useModeMemory.ts`).
- The palette hands focus back without scrolling the view the operator left.
- **Wave 1 round 2 — a stalled run is never hidden.** An active run whose freshest activity
  evidence (a streamed frame, or its durable event tail — never an attach/project clock) has
  decayed past the triage threshold (30 min silent) is `stalled`: `bandFor` puts it in NEEDS YOU
  and the needs-you queue carries a `stalled-run` row, so home is never "calm" over a wedged run
  (`board/boardAttention.ts` `isStalled`, `store/activityClocks.ts`).
- **Wave 1 round 2 — zero is quiet.** Count tiles (Needs you / Failed / Review and the delivery
  strip) take their tone from `board/countTone.ts`: a zero is neutral, a status colour marks only a
  non-zero exception (`data-tone` on each tile).
- **Wave 1 round 2 — draft edits survive the run finishing.** The draft's kind is fixed when it
  opens, so a status flip no longer refetches over the operator's edits.
- **Wave 1 round 2 — Back never leaves studio.** App-pushed history entries are marked; the raw
  views go Back only from a marked entry and otherwise navigate to `/`. Escape over the files view
  with the palette open closes only the palette (capture-phase, palette-yielding, like Modal). A
  pending scroll restore is cancelled by the operator's first scroll.
- **studio#333 — the Ask bubble no longer covers Chat's Send button.** On `/chats` → New chat at
  1440×700 the floating launcher (#326) sat on the composer's Send, clipping it to "S…". The
  launcher takes a `bottomOffsetPx` — the same contract as the run right-panel's `rightOffsetPx`,
  on the other axis — and GroupChat reports its composer band's LIVE height (a ResizeObserver —
  the band grows when "Choose repos…" opens the scope picker; 0 on unmount) which the shell passes
  through, so bubble and panel lift above the composer whatever it shows. The composer band and its
  Send button carry `chat-composer` / `chat-send` testids; `e2e/ask_launcher_333_test.py` asserts
  the Send box never intersects the bubble, closed AND with the picker open (red before, green
  after). The lift is clamped to the viewport's height — the bubble and its gutter always stay on
  screen and the panel's height never goes negative on a short viewport. The Chat empty-state helper
  now names the #327 scope vocabulary (System / Everything / Project repos / Choose repos) instead
  of "a repo list, or unscoped".
- **Registry lag no longer costs the release its GitHub Release page (#331).** On `v0.5.14` npm
  accepted the publish, the post-publish "The registry can actually serve it" probe 404'd through
  its whole 60 s window, and `Create the GitHub Release from CHANGELOG` was skipped — then the
  same version resolved about a minute later and the release had to be cut by hand. The probe now
  backs off over ~6 minutes (10+15+20+30+45+60+60+60+60 s across 10 attempts) and, if the registry
  is still lagging, emits a `::warning::` and exits 0 instead of failing the job: the publish is
  what gates the release page, and the probe reports whether the version was servable yet.
  `tests/releaseWorkflow.test.ts` pins the order of publish → probe → release, that the probe
  carries no non-zero exit and no `if:` guard on the release step, and that the backoff covers at
  least five minutes. Checked for the same shape in wicked-ci's reusable `node-release.yml`: it has
  no serve probe and no GitHub Release step, so nothing to fix there.

## [0.5.14] — 2026-09-23

### Added
- **studio#323 R4 — Chat scope is system + everything / project / repos, in Chat AND Ask.** GroupChat's
  three chips (All project repos / Choose repos / Unscoped) become four: **System** (the platform
  itself — no repositories, no code graph), **Everything** (every registered repo, not an enumerated
  list), **Project**, **Repos…**. System and Everything name their kind on the open (`scopeKind`,
  wicked-crew-api-types 0.39.0) and stay choosable inside a project (the project rides as filing
  only); Project and Repos keep the legacy body older daemons accept. The opened chat states the
  resolved `system` / `everything` scope. The Ask dock gains a scope select in its empty state,
  defaulting to the route's project, else Everything; the seats it offers follow that scope's
  admission, and its header states the scope the daemon resolved. A daemon predating named kinds
  (400 unknown field `scopeKind`) is named as such. Pins `wicked-crew-api-types` 0.39.0 (mirrors in
  `wave6-wire.ts` / `skills-wire.ts` relabelled; the chat-refusal region re-vendored to carry the
  upstream `ChatSingleSeatDegradation` / `ChatMessageResponse` additions).

### Fixed
- **The evaluator ≠ creator disclosure is no longer silent for `same_cli_instance` or an unknown
  value.** `narrateDistributionWarning` (routing line + run head) handled only `creator_seat`, so a
  review unit on a distinct seat INSTANCE of the builder's own cli (wicked-core#595, crew#666) — or
  any value a newer engine sends — showed nothing. It now reads "evaluator ≠ creator held by seat
  instance only — the reviewer runs the same cli as the builder", and any other non-null value gets
  a generic "not recognised … treat the review as not independent" disclosure, as the contract says.
- **A reopened Ask dock restates the open chat's scope.** The scope the daemon resolved is persisted
  with the Ask session (`wicked.ask.session`, studio#323 R3) and read back on reopen, so the header
  says `scope: …` for the resumed chat instead of offering a scope choice; a session saved without
  one reads "scope: not stated by the daemon".

- **Ask no longer resumes a session the daemon already reaped (studio#328).** On reopen, the resumed session's `GET /chats/:id` probe now follows GroupChat's rule: a 200 with no seats means reclaimed, so the dock drops the resumed block (no "still on the line" note, no "Open in full chat" to a dead chat), forgets the stored `wicked.ask.session`, and the next question opens a fresh session. A probe that fails keeps the session and shows the transient error.

- **Ask floats bottom-right, its chats show up on Chats, and it opens into the full chat (studio#323 R1–R3).** The Ask entry left the rail chrome (the `?` circle beside the logo) and is now a floating chat bubble fixed bottom-right (`AskLauncher`, `data-testid="ask-launcher"`), clear of the runs bar and — when a run is selected — the right panel; the Ask dock floats as a panel anchored above it instead of pushing a 384px layout column. Ctrl/⌘+Shift+A still toggles it. The Chats page now reconciles the daemon's `GET /chats` with the client's live-chats store (the same store the rail reads), deduped by id, so an Ask-started chat is listed there — a successful list is authoritative (a store session it omits that was last seen before the request is dropped, never a live card to a dead `/chat/:id`), and the store is the fallback when the list fails; every live card carries an origin marker (Ask / Chat / Session when unknown) and the first question as its title instead of `live · <8 hex>`. The Ask dock gained **Open in full chat**, which routes to `/chat/:id` for the dock's session (the full chat replays the daemon-kept transcript). Closing and reopening Ask no longer mints a second session: the active Ask chat id is persisted in `sessionStorage`, reopening resumes it (and replays its transcript in the dock), and a resumed session falls back to a fresh one only when the daemon proves it is gone (`GET /chats/:id` answers no seats) — a 5xx or network failure keeps the session and shows the error. On a narrow viewport with a run selected, the launcher overlays the right panel rather than pushing the Ask panel off-screen.

- **Health rail section is bounded and scrollable (studio#322).** The expanded Health section rendered as an unbounded `shrink-0` sibling below the rail's only scroller (`overflow-y-auto`), so any roster or governance payload that grew taller than the remaining viewport was silently clipped with no way to reach the bottom rows. The section root now carries `flex flex-col max-h-[45vh]` and the expanded body carries `overflow-y-auto min-h-0 flex-1`, giving the section its own bounded scroll area. Reproduces at the default 5-seat roster with a realistic governance payload; verified with a Playwright check at 1440×700.

- **MemoriesPanel: retire confirm count is no longer overwritten by a stale scope-coverage call.** Clicking "Retire…" on a second memory before the first scope's coverage fetch resolved would let the stale first response overwrite the second scope's count in the confirm banner. The fetch is now in a `useEffect` keyed on the retiring scope **string** (not the row object), with an `active` flag that discards any response that arrives after the scope has changed. Keying on the object had a second failure: re-clicking "Retire…" on the row already being confirmed cleared the count while the effect — seeing the same object — never re-fired, so the blast-radius count silently disappeared. The count is now cleared only when the scope changes.

- **RequirementsModal: "Run domain extraction" has an in-flight guard and surfaces failures.** The button was `void`-ing the `launchRun` promise, silently swallowing errors and allowing rapid repeated clicks to spawn concurrent runs. The button is now disabled while the launch is in flight (showing "Launching…"), and **stays disabled after a successful launch** ("Extraction launched", naming the run) — `launchRun` resolves in tens of milliseconds while the extraction runs for minutes, so a guard that re-armed when the POST settled still let a second click start a duplicate run. The launch is recorded as a studio-origin run in the provenance store, as ChatInput already does. A failed launch re-arms the button and surfaces the daemon's error.

- **RequirementsModal: Escape closes the edit rail before closing the modal.** Pressing Escape while the `RequirementEditRail` was open called `onClose()` on the modal directly, discarding unsaved title/notes/status edits without warning. Escape now closes the rail first; a second Escape (with no rail open) closes the modal, matching the layer-by-layer §7.7 contract.

- **Steering "Add row" works on an unseeded store (studio#212).** The `{!unseeded && <SteeringGrid>}` guard was blocking the grid from mounting when the store had never been seeded, making the "Add row" menu entry inert — the draft row could never appear because the grid that holds it wasn't rendered. The guard is removed; `SteeringGrid` now renders unconditionally. The grid's own "No steering rules in the store." empty-state sentence is suppressed when the store is unseeded — the `steering-unseeded` banner continues to own that visual so the two messages do not conflict; the grid and its `FilterStrip` remain mounted so `Add row` can create the first rule. Seeding a store's first rule from the empty state now works as intended.

- **RequirementsModal closes on Escape and offers a launch button on empty corpus (studio#229).** The modal rolled its own overlay without wiring `useModalEscape`, so pressing Escape did nothing. It now wires `useModalEscape`, matching the contract all other modal-family components follow — through a handler that closes an open edit rail first (see the Escape entry above). Additionally, when a repo's extraction has never run (`corpus === 0`) the modal previously showed plain text "Run domain extraction on it to populate this view." with no way to act; it now renders a "Run domain extraction" button that posts `POST /runs` with `workflow: 'domain-extraction'`.

- **Memory retire confirm shows blast-radius count before the destructive action (studio#206, blast-radius half).** Selecting a memory row to retire now fetches `GET /memory/coverage?scope_prefix=<scope>` whenever the retiring scope changes, and displays the count in the confirm banner (e.g. "3 memories will be erased") before the operator confirms. The count is cleared on cancel or after confirm completes. No per-id delete is added — the estate wire exposes no per-memory delete endpoint.

- **Export links survive a reload (wicked-studio#234 — stopgap).** `VersionStrip` now calls `hydrateExports` on document open and every version change. For each of the three formats (`html`, `pdf`, `pptx`) it probes the deterministic download name (`<doc-slug>_v<n>.<fmt>`) at `/d/<docId>/api/export/file/<name>` through crew's interactive proxy using a 1-byte Range GET (HEAD would false-positive on HTML fallbacks). A 200/206 response seeds `exportAnswers` so `ExportMenu`'s `readyHere` is true after a reload and the "Downloads" strip renders; a 404 or any probe error is silently ignored — for a pdf or pptx export that does not exist, no download is ever shown (their expected MIME types cannot be confused with an HTML fallback), and a 404 or probe error renders nothing for every format. The settled `href` is the exact URL probed, matching the URL a POST answer returns for the same file on the same bridge (AC-2). **Disclosed stopgap**: `wicked-interactive#236` is the tracking issue for a bridge listing route that will replace this probe when it lands; until then this module is the authoritative source for reload-surviving links. **Known limitation**: the probe cannot prove an html export exists — wicked-interactive 0.9.3 serves a real HTML export as `text/html` and an HTML fallback from an unmapped path also answers `text/html`, so for the html format a download for an export that does not exist can still be shown (`wicked-studio#319`).

- **Export probe validates content type per format (wicked-studio#234 content-type guard).** `hydrateExports` previously gated solely on `res.ok`, which let any HTML-fallback (a 200 + `text/html` from an unmapped path) seed a READY link for a pdf or pptx export that does not exist. The probe now validates the response content type per format (`text/html` for html, `application/pdf` for pdf, `application/vnd.openxmlformats-officedocument.presentationml.presentation` for pptx); a missing, empty or mismatched type leaves the format button unchanged, and a 404 or any probe error renders nothing for every format. This guard is not equivalent to VideoStoryboard's recording probe, which gates on `type.startsWith('video/')` — a test an HTML fallback can never satisfy — because here the expected type for html IS `text/html`. **Known limitation (stopgap, tied to the bridge listing route `wicked-interactive#236`)**: for html the probe can still show a download for an export that does not exist, since a real HTML export and an HTML fallback from an unmapped path both answer `text/html` (`wicked-studio#319`).

- **FacetAutocomplete: clear the blur-close timer on unmount.** The 120 ms `setTimeout` in `onBlur` was never cancelled on unmount, so if the component was torn down while the timer was live its callback fired into a destroyed environment and produced an unhandled `ReferenceError`. Added a `useEffect` cleanup that calls `clearTimeout(blurTimer.current)` on unmount.

## [0.5.13] — 2026-09-21

- **AC1 — Run cost from the run record (wicked-crew#496, 2026-09-18).** Execute run rows (`CenterDashboard RunRow`) and the run identity strip (`RunTimes` in `WhatWhere`) now render cost from the DTO's `cost_usd` field only — never from `cliUsage` session fold. Three display shapes: a numeric `cost_usd` → formatted dollar chip (sub-cent shows `<$0.01`; `usage_seats_reported`/`usage_seats_unmetered` appended when present); `null` → "unmetered"; absent or non-finite → "cost not in run record" with `data-testid="run-cost-chip"` and a `title` citing crew#496 so operators know the daemon version that lands the field. The field is read as optional-unknown with no api-types bump.

- **AC2 — KPI spend tile reads DTO cost sums when present (#303).** `DeckKpiRibbon`'s spend tile now prefers DTO sums: when any non-archived live run carries a numeric `cost_usd`, the tile shows "Spend · runs" labeled from those sums; when no run has the field it falls back to the `observedSpend` session-fold labeled "Spend · session". The Burn tab is unchanged.

- **AC3 — Storyboard record button follows daemon status (#304).** `VideoStoryboard DemoSurface` now polls `GET /d/:doc/api/demo/status` on mount and on every folded frame (via `lastSignalAt`, which advances on each `wicked.interactive.*` frame the store ingests). `in_flight: true` → button is `data-state="recording"` + disabled + step label. A 409 `in_flight` answer from a local POST renders the bridge's `remedy` text verbatim (no retry suffix). A crew-triggered recording (no local POST) surfaces the same state. The `recordFromThread` call transitions through `data-state="queuing"` while the POST is pending.

- **AC4 — Provenance channel case-insensitive, and absence no longer reads as API (#303).** `store/provenance.ts` now accepts the daemon's lower-case channel set (`studio|cli|api`) case-insensitively. Rendered labels stay "via studio" / "via CLI" / "via API". Added `'CLI'` to the channel union. **User-visible copy change:** the provenance line's no-audit-entry branch (`ProvenanceLine.tsx`) now reads **"launch not recorded"** instead of "launched via API (actor unknown)" — wicked-crew#632 omits the channel and actor fields when it has none, so their absence means unknown rather than API, matching how an `unrecorded` channel already rendered.

- **The project management page is reachable again — Edit and Archive/Restore are no longer dead UI (#249, fixes #214).** `/projects/:id` was being redirected to `/p/:id` by `useLegacyRedirect`, so `ProjectDetailPage` — the only surface that owns Edit (rename/describe) and Archive/Restore (`ProjectDetailPage.tsx:190`/`:209` are the sole callers) — could not be reached by navigating the app, and operators could not archive or restore a project at all. (The page also carries repo attach/detach, but that one is shared rather than exclusive — the same `<ProjectRepositories>` renders on the `/p/:id` dashboard too, and a repo can be bound at registration from `/repos` — so it was never lost to the redirect.) The redirect arm is removed; `/projects/:id` now renders the management page. Archived project cards on `/projects` open it (where **Restore** lives) while active cards still open the `/p/:id` dashboard, and the dashboard gains a **Manage** link (`data-testid="dashboard-manage"`) carrying a real `/projects/:id` href, so it is keyboard-accessible and middle-clickable. This also **restores** `NewProjectModal`'s shipped intent: its "Empty" start has always been defined as `/projects/:id` ("Empty = its detail page", `NewProjectModal.tsx:33-38`, pinned by `tests/NewProjectModal.test.tsx:44`), which the redirect had been defeating. **Doctrine note:** `.product/DES-MERGE-001.md` §1.5 is amended in the same commit — `/projects/:id` is **not** retired; the shell (`/p/:id`, where work is seen and started) and the management page (`/projects/:id`, where the project is administered) are two overlapping surfaces accepted for now, and §1.1's "nothing produced" description of the page is footnoted as no longer true since #207.

- **Escalation gate: Retry / Request changes / Reject / Cancel run verbs (#299).** On every engine escalation gate — triage-escalated (`"Unit N failed and triage escalated"`), floor_failed (`"confirm to retry the phase, or reject to cancel the run"` with `repo_checks` denial), and verdict_not_pass (`"confirm to retry the phase, request changes …"` with `evaluator_verdict` denial) — the gate card replaces the standard Approve layout with four labelled actions: **Retry** (`confirmGate({approve:true})`); **Request changes** (`confirmGate({approve:false, action:'request_changes', amend})` — requires a note, disabled until the textarea has text); **Reject** (`confirmGate({approve:false})` — note optional); **Cancel run** (`cancelRun`). The deliver-unit escalation (`lift !== null`) keeps Retry / Reject / Cancel run (no Request changes, as rewinding to the creator cannot fix a git-push or rebase-conflict failure). Each verb carries its own `data-testid` (`steering-retry`, `steering-request-changes`, `steering-reject`, `steering-cancel`). The confirm line names all four: "Retry re-runs the failed unit · Request changes rewinds to the last creator phase (note required) · Reject cancels the run · Cancel run stops the run without a gate decision". Non-escalation gates keep the existing layout unchanged. `isEscalationGate` in `gateVerdictModel.ts` is the predicate; `isFailureEscalation` is unchanged, used only for the seat-reassign lever (F-7R2-007).

- **Deliver gate card: diffstat + full-diff expander (#300).** When the gate is on the deliver unit (`lift !== null`), the card fetches `GET /runs/:id/diff?base=merge-base` and renders a `<details>` summary (`data-testid="deliver-gate-diffstat"`) showing files-changed / +additions / −deletions and a "(diff truncated at 1 MB)" note when `truncated: true`. The raw unified diff is in `deliver-gate-full-diff`. If the request fails, the block is silently absent.

- **Delivered run: "Revise this PR" action in the Delivery panel (#301).** When a run is in `pr-open` state and the host provides `navigate`, a **Revise this PR** button (`data-testid="run-revise-pr"`) appears below the PR link. Clicking it calls `setRetryPrefill` with `revisesPr: {number, title, headRef}` (from the PR URL, session problem, and `run_branch`) and navigates to `/runs/new` — the Build composer prefills from the deposited shape. `retryOf` is `null` (this is a revision, not a retry). **Prefill disclosure:** the deposited `problem` is seeded from the run's own problem statement because the 0.7.38 daemon serves no PR-review-thread route — the prefilled intent is `"Revise PR #N (<headRef>): <session.problem>"`. When the run's event log holds a `gateEvaluated` event with an evaluator verdict (`evaluatorVerdict` wins) or denial reason, that text is appended after ` — ` as context for the revision run.

- **Tests: `tests/deliverLiftModel.test.ts` — 43 vitest unit tests for `src/components/deliverLiftModel.ts`** (the deliver phase's pre-push story fold: `deliverLift`, `liftOutcomeLabel`, `liftIsFailure`, `reverifyChangedTree`, `splitElided`/`ELISION_MARKER`, `textCarriesFailure`).

- **Tests: `tests/PLAN-run-lifecycle.md` + `tests/run-lifecycle.test.tsx` — a run-lifecycle test plan and 6 vitest gap tests for scenarios that were uncovered on main (#258).** The plan maps the run lifecycle across five UI surfaces (launch form, gate answering, archive/unarchive, project switcher, repo onboarding), marking every scenario covered / new / not-implemented. The tests close the genuinely uncovered cases: a failed `cancelRun` leaves the gate open with the daemon's error and does not call `onResolved` (GA-6); a rejected unarchive leaves the row visible, the silent-fail-by-design path (AU-4); toggling the Archived chip off hides the archived group while the normal list stays (AU-5); `Register & onboard` stays disabled until both repo fields are filled and enables once they are (RO-1/2/3); and `ambientProject` pre-binds **and locks** the register form's project field so clicking it does not open the dropdown (RO-6). Test-only — no `src/` change. The companion Playwright suite (LC-1…LC-5) is **not** included: it fails against current main and no CI job executes `e2e/*.py`, so it is tracked separately in **#312** and preserved on `archive/run-lifecycle-e2e-258`; the plan's Area 6 records those five scenarios as specified-but-not-implemented.

- **Continue in Build (#297): PR-safe headline, replied-only seats, first-gate posture, scoped navigation.** The "Continue in Build" bridge in GroupChat now derives the intent's first line from the first user question (≤ 72 chars, absolute paths redacted) with the transcript below a `---` separator (no more hardcoded copy preamble); carries only the seats that actually replied (not all warm seats); sets `humanConfirm: { before: 1 }` (first-gate by default); and navigates via `launchPath(ambient, 'build')` so a project-scoped chat lands inside its project shell.

- **CLIs chip row (#302): Document, Video, and Testing composers show disabled seat chips pending crew schema support.** `DocumentThread`, `DemoWizard`, and `TestingLaunchPanel` render the known roster as greyed-out CLIs chips with a one-line note; the chips become interactive once crew adds `clisJson` / a seat field to `InteractiveDocCreateRequest` / the demo create body / `TestingReconBody` / `TestingAuthorBody` (pending crew#631).

- **Run provenance survives page reload (#298): sessionStorage witness + forward-compat `detail.channel` read.** `markLaunchedHere` persists the studio-launch record to `sessionStorage` (survives same-session reload) in addition to the Zustand store; `deriveProvenance` reads `detail.channel` from the run record first (crew#632 — the daemon does not write it yet); until then a per-tab sessionStorage witness carries 'via studio' across a same-tab reload; a second tab or another browser still reads 'via API'; when neither the record nor the witness says anything the channel is reported as not recorded, never as 'API'.

## [0.5.12] — 2026-09-15
_Built against `wicked-crew-api-types` **0.38.0** (unchanged since 0.5.11)._

- **System seat cards: opencode provider login + Log out action (#293).** `not_required` seats that carry a `login_invocation` now offer provider **Sign in** (the `free_tier` note demoted to a small secondary line below the row); a new **Log out** action runs the command-in-terminal through the same terminal modal, with the logout line derived client-side from `login_invocation` (trailing `login`→`logout`, env prefix preserved; underivable ⇒ no button). UI-only — no new daemon route.

## [0.5.11] — 2026-09-14
_Built against `wicked-crew-api-types` **0.38.0** (unchanged since 0.5.10). FIX-IT-ALL wave 3 for the studio: #290 (L8 — escalation copy table, repo-check classification render, wire-fact readers, full-diff merge-base, one Send predicate, workflow round-trip, System auth rows) · #291 (L5 — the picker reads the daemon's `chat_admission`, an `ok` reply is the answer, Retry re-seats a refused seat). Bundled by wicked-crew 0.7.36._

- **Chat: an `ok` reply is the answer; the seat picker offers only the seats the daemon would seat; a refused seat gets Retry on the live chat (F-W1-004 / F-W1-005, wave-1 P6 gate; R-L5-2, R-L5-3).**
  - `finalizePending`: an `ok: true` `chatReply` IS the bubble (core-ts ≥ 0.7.27 makes `chatReply.text` the block after the seat's last tool call — the "Let me explore… Now let me read…" narration streamed as deltas and is not repeated); a NOT-ok reply (an eviction's budget sentence + partial) keeps `retainOnFinalize`'s longer-text rule, so nothing streamed before a cut is lost (E4). On an older engine the reply ⊇ the stream — unchanged.
  - [+ Add] and the default chips read the daemon's `chat_admission` verdict for the CURRENT scope mode (crew ≥ 0.7.36 `GET /roster`; the same predicate its `POST /chats` pre-filter runs — one source of truth, no client-side copy of the rule; the F-W1-003 decision lands in that verdict daemon-side). Seats the daemon would refuse are not offered; one line under the picker names them with the daemon's reason. A pristine selection re-seeds when the scope mode changes before the first send. Without the verdict (older daemon) the picker behaves as before: every seat offered, the incapable ones labeled "no chat config".
  - A failed seat chip on a live chat carries **Retry** → `POST /chats/:id/seats` (the engine's per-seat ensure in the recorded scope; same chat id, same pool key) — the chip folds the answer (ready / failed with the daemon's reason, narrated), a re-seated seat rejoins the next send's audience; a daemon without the route says so on the chip.

- **Escalation gates say what happened, from the engine's own class × denying layer (fixall L8-8E(i);
  crew #559 / F-RC1-047 = F-RC2-061; DES-L8 r2 §5 PR-8E).** One copy table (`denialCopy.ts
  escalationCopy(condition, denialSource, facts)`) shared by the narrator feed and the run timeline:
  `boundary_deny × {input_governance, ""}` (the hook-veto arm whose source the engine folds away) reads
  "a command was refused by governance: `<cmd>`" — a governance-refused `ls` no longer reads "tried to
  write outside its workspace"; `evaluator_mutated_worktree` branches on `restored` (restored + N paths
  discarded + the suggestion ref, or "could NOT be restored; inspect the worktree"); `dead_seat`,
  `floor_failed × {repo_checks, repo_checks_timeout, pinned_validator, substance, deliverables}`,
  `verdict_not_pass × {agent_validator, worker_failure, evaluator_verdict}` each have their sentence;
  `defGate` / `outputCaptured` become footnotes; an unknown pair keeps today's wording (nothing is
  guessed). `denialSourceLabel` learns `repo_checks_timeout`, `dead_seat`, `evaluator_verdict`.
- **Repository checks render the engine's head-vs-base classification (D3 of the benchmark review;
  api-types 0.38.0 `RepoCheckRun.classification/preExisting/regressions`).** `GateFloorCheck` carries
  the three fields; `checkOutcome` reads `regression` as "regression — N new failure(s)" (red) and
  `pre_existing_in_sandbox` (or the legacy `floor_env_mismatch`) as "failed on head AND base —
  pre-existing, not this change" (not red); a frame without the field reads exactly as before.
- **Wire facts that had no reader now render:** the unit header gains `discipline: <name> §<role>` from
  `unitDispatched.baseSkill`, with "discipline named only (not handed)" ONLY on `handed === false`
  (absent ⇒ unknown, core #479 / studio #275); `sandboxPosture` (F-E2E-039) and `worktreeRetained`
  (F-RC1-064) frames get timeline rows; the narrator reads the watchdog's `workerStalled.quietForMs`
  when `stalledSecs` is absent (no more "quiet for ?s") and narrates `workerStallEscalated` — "Needs
  you — worker silent N min — automatic recoveries spent" (studio #284 / F-BM-006, the minimal live
  render; the reload-safe needs-you card needs crew to persist the frames — coordinator to place).
- **Full diff asks for `base=merge-base` (fixall L8-8E(ii); studio #244; BC-54).** `api.getRunDiff`
  gains a third argument and the run page's Full-diff viewer sends it: committed + uncommitted run work
  vs the fork point, instead of the worktree vs HEAD (which showed only uncommitted files).
- **Send and its line agree by construction (fixall L8-8E(iii); F-089 = F-E2E-035, F-RC2-005/024/045).**
  The composer's "Ready / Not ready to send" prefix reads the SAME `canSubmit` predicate that disables
  the button. **"Revise PR #N" pre-fill** (DES-L9 §5): `RetryPrefill.revisesPr` deposits the PR; the
  body carries `revisesPr` ONLY when `GET /health.capabilities.revisesPr === true` (else the chip reads
  "this daemon cannot revise a PR — upgrade wicked-crew" and nothing is sent), with `deliver: 'pr'`.
- **Saving a workflow round-trips `skill_ref` / `allowed_skills` / `required_deliverables` /
  `validator_pin` (fixall L8-8E(iv); F-RC1-093).** One def→builder mapper (`builderPhaseOf`) feeds the
  editor and the JSON import; `buildDef` writes the four fields back verbatim instead of nulling them.
- **System reads seat standing off `auth`, offers Re-authenticate, and names the daemon's settings
  path (fixall L8-8E(v); F-E2E-040 = F-RC2-043, F-004/013/010, studio #280 item 4; BC-56).** Seat rows
  use the health rail's `seatStandingWord` fold (`signed_in` / `signed_out` / `not_required` (free tier)
  / `unknown`); a seat whose own stderr reported the failure (`auth_source: 'seat-stderr'`) reads
  "sign-in failed: <evidence>" and its button says **Re-authenticate**; the page shows `GET
  /settings.path` (crew 0.7.36) instead of a hard-coded home-relative literal, and says when the
  daemon does not report it.
- **Run clocks prefer the run's own record (crew #496 / studio #230; BC-52).** `runWhenWord` takes
  `AgentSession.created_at` (the sidebar and the command palette pass it); `runEndedWord` renders
  `ended_at` as "finished N ago" and `null` for an undated run — never derived from now.
- **Code Graph tile reads "150 of 5,470 shown" (crew #505 / F-RC1-100 / F-E2E-022; BC-53)** from
  `CodeGraphData.totals` when the daemon sends it; the slice alone on an older daemon.
- Housekeeping: the Testing page's gap hint drops the embedder clause (F-E2E housekeeping, `TestingPage`).

## [0.5.10] — 2026-09-15
_The published bundle is built against `wicked-crew-api-types` **0.38.0** — the exact
devDependency pin bumped from 0.37.0 in #283 (the wave-1 train's one api-types release; additive:
`ChatDetailResponse.messages`, `UnitDistributedEvent.distinctnessFallback`,
`GateEvaluatedEvent.evaluatorVerdict`, the skills `unchanged` / `claude-dispatch` / `baseSkill` shapes),
with both wire mirrors re-vendored from the published `index.d.ts`. FIX-IT-ALL wave 1 for the studio:
#283 · #285 · #286 · #287 · #288 — plus #273, #281 and #282, landed since 0.5.9. wicked-crew 0.7.35
bundles this dist as its default local skin._
### Added
- **Documents root control on the project dashboard (#279).** The one lever that isolates a project's documents — `interactiveRoot` — was API-only. The header's meta region now shows the project's binding (or "the daemon's default root — this project's own partition") with Set… / Change… / Clear, through the new `setProjectInteractiveRoot` (`api/wave6-wire.ts`) over crew's existing `PATCH /projects/:id {interactiveRoot}`; the daemon's refusal is shown at the control and the docs tile re-lists off the new root. The `default` project is read-only here (the route refuses it).
### Fixed
- **The "Capture learnings" card files its run under the ambient project (FIX-IT-ALL L4-⑩; F-RC1-049 /
  F-E2E-015).** From a project page the `capture-learnings` launch now carries `projectId:
  <ambient project>` on the existing `launchRun` wire (`LaunchRunBody.projectId`, api-types 0.38.0), so
  the run lands under `/p/<proj>/…` like every other launch from that page; from the flat `/repos`
  page no `projectId` is sent and the run stays Unfiled honestly (there is no repo→project map to
  guess from). The button title says "filed under the current project" when it applies.
- **Skills page: Publish re-reads the engine line, and an `unchanged` publish says so (fixall L6-4a; F-RC1-017 / crew#547 item 3; DES-L6 r2 §5 PR-L6-4).** After an applied Publish the page now calls `loadEngine()` explicitly: the catalog re-read refreshed the engine line only when it succeeded, so a failed re-read left "generation N" on the previous generation until a page reload. A publish that answers `unchanged: true` (api-types 0.38.0 — the daemon minted nothing because the tree hashes to the current generation) reads "Unchanged — generation N is still current (…); nothing was re-published." instead of announcing a new generation. The `claude-dispatch` portability copy (typed ahead of its detector in 0.38.0) is edited to the operator wording the design pins — "invokes a Claude-only tool (Task/Skill/AskUserQuestion) — a dispatch no other seat can follow" — not re-added (review-L8-283 N3).
- **Seatless-run failure card: headline truncated at `(Failed):` and "sign a seat in" remedy shown for tool-only failures (F-E2E-014, refs #272).**
  `cleanPrompt` split on the first `[`, which in a triage-escalation prompt is the opening bracket of the engine's cause — so the cause was demoted to the collapsed "why this gate fired" disclosure (starting mid-token, since `slice(bracketIdx + 1)` stripped the bracket) and the headline stopped at `(Failed):`. The `ReassignControl` lever rendered for any failure escalation regardless of `assigned_cli`, so a run that never had a seat was told to retry on another seat / sign one in.
  - `cleanPrompt` now keeps the leading `[` in the extracted footnote text (`slice(bracketIdx, …)` not `slice(bracketIdx + 1, …)`).
  - `SteeringGate` skips footnote extraction entirely for escalation prompts (`isFailureEscalation`): the full prompt — cause included — renders in the headline, which now carries `overflow-wrap: anywhere` so a long unbroken cause wraps instead of overflowing.
  - `isSeatFailure(escalation, failedCli)` (new predicate in `gateVerdictModel.ts`) gates `ReassignControl` in both `SteeringGate` and `CenterDashboard`: a PROVEN seatless escalation (`failedCli === null` — the unit is known and has no seat) renders no seat lever; a seat failure keeps the existing lever and Approve label unchanged; a host that cannot resolve the unit's seat (`failedSeatOf` → `undefined`: no `units` passed — the steering-author and testing-launch panels, the landing inbox before the run is loaded) keeps the lever as before, never reading "unknown" as "seatless" (#274, found by the independent review of the first cut).
- **Chat: the send targets the seat chips minus the seats refused at open, so an evicted seat is re-seated by the next message; `chatSeatRefused` renders; a rejoin replays the persisted transcript; a reply shows what it cost (DES-L5 wave 1 — studio#277 / F-RC1-114, studio#237 / F-RC1-115, F-RC1-111).**
  - `GroupChat` posts `targets` on every `POST /chats/:id/messages` (`client.ts` already accepted them): the header's seat chips minus `refusedRef` — the 201's `refused[]` + `ok: false` outcomes, `GET /chats/:id.refused` on a rejoin, and every `chatSeatRefused` frame. A seat the engine EVICTED (a turn over its budget, a dropped session) stays a greyed chip and, named in `targets`, is re-warmed by the engine on that send — was: the warm pool only, so an evicted seat never came back (P6: claude evicted twice, the chat quietly went on with one seat).
  - NEW `case 'chatSeatRefused'` in the frame switch: "not seated: <reason> (<source>)" as a fail-tone narration line with the seat chip, the chip greyed with the same reason, the seat out of the audience.
  - Rejoin replays `GET /chats/:id.messages` (api-types 0.38.0, crew ≥ 0.7.35) as bubbles — turn ordinals by first-seen `turnId`, the send counter continues — and the boundary note reads "Rejoined — N earlier messages restored"; a seat that spoke but is no longer warm keeps a failed chip wearing its last reason. An older daemon (field absent) keeps today's wording and an empty log.
  - `chatReply.usage` (additive; `null` on pi/agy) lands on the `SeatMsg` and renders as the bubble's footer (`12.3k in · 800 out · $0.04`; no `$` when `costUsd` is null; cache counts on the title). The composer carries the static budget copy once seats are warm ("Replies are budgeted per turn; …", no number — the engine's `WICKED_CHAT_TURN_SECS` is env-only).
- **Project dashboard DOCUMENTS tile stayed "0 — No documents yet" for any project without its own root binding (#233, F-048; DES-L7 §5 I3).**
  `ProjectDashboard` returned early from the `listDocs` effect when `interactiveRootOf(project)` was null — but the daemon resolves every project's root itself (the binding, else `WICKED_INTERACTIVE_ROOT`, else the project's own partition of the default root), so a default-partition project's documents were listed by the bridge and invisible on its page. The effect now waits only for the project row.
- **A recording that fails over the bus is now visible on the storyboard (#278, the live half).**
  `video-record-error` rendered only the POST's own catch; the thread store already folds the bridge's `status.posted {state:"error"}` into `lastError` (live over `/ws`, or hydrated from `GET /api/conversation` after a reload), and the storyboard never read it. `VideoStoryboard` now renders `lastError[key]` unconditionally beside the request error (same `data-testid="video-record-error"`, `data-source="thread"`), hidden only while a new attempt is in flight. The persistence half (the owning bridge writing the line) landed in interactive 0.9.3.
- Disclose `distinctnessFallback: 'creator_seat'` beside unit routing and in the run-head note, even when no seats were benched (#276). Include any degraded reason; older daemons with an absent or null fallback retain existing rendering.
### Security
- **site: patch Astro AVIF/SVG advisory chain (#227).** `site/package.json` lifts the Astro
  constraint from `^7.1.3` to `^7.2.8`; npm resolves to **7.3.2**, patching
  [GHSA-26w7-cxv4-gfx2](https://github.com/advisories/GHSA-26w7-cxv4-gfx2) (Astro < 7.2.8 Sharp/libheif
  AVIF RCE). The updated Astro tree also pulls **svgo 4.1.0**, patching
  [GHSA-w27v-7q3p-w38r](https://github.com/advisories/GHSA-w27v-7q3p-w38r) and
  [GHSA-4vpr-x523-8j87](https://github.com/advisories/GHSA-4vpr-x523-8j87) (svgo removeScripts
  SVG sanitisation bypasses). `npm audit` reports **0 vulnerabilities** after the update.

## [0.5.9] — 2026-09-13
_The published bundle is built against `wicked-crew-api-types` **0.37.0** — the exact
devDependency pin bumped from 0.36.0 in #270 (the deliver-gate wire: `HealthResponse.capabilities.deliverGate`,
`LaunchRunBody.deliverGate`, `AgentSession.auto_deliver`); this cut lands the Archive control (#268, the
harness-delivered fix for #219) and the composer's deliver-gate posture (#269, F-E2E-030)._
### Fixed
- **Archive control for terminal runs in the run header and on WorkPage rows (#219, refs #211).**
  Studio could *unarchive* a run (crew#265) but never *archive* one — `archiveRun(id, false)` was the
  wire's only caller, so a terminal run left the active work list only through the API and the
  seed-surfaces suite's RUN-ARC journey (#211) had to run `[SUBSTITUTE]`. The run header of every
  terminal run (`completed` / `failed` / `cancelled`, on both `/runs/:id` and `/p/:pid/build/:runId`)
  now carries **Archive** (`run-archive`) in the slot Cancel occupies on a live run: confirm-gated
  (`run-archive-confirm`, Yes / Keep, Escape = Keep), refusals surfaced inline as `role="alert"`
  (`run-archive-error`) with the confirm held open, and on success the run index refreshes and the
  view navigates back so the run leaves the list. Every terminal Work row — the Completed / Failed /
  Cancelled groups on the All tab and the filtered Completed / Failed / Cancelled tab views — gets
  an inline **Archive** button (`run-archive-row`) beside the run, the shipped Unarchive-row pattern;
  Active rows and live runs get nothing. Both paths `POST /runs/:id/archive {archived: true}`;
  Unarchive is unchanged.
  - *Review findings landed in-wave (independent review of #268, M-1 / L-1 / L-2):* this entry; the
    header offers no Archive on an already-archived run (`session.archived_at` set — reachable
    through the Archived chip), so there is nothing to re-archive; and the WorkPage tests now cover
    the filtered tab views and the Failed / Cancelled groups, not only Completed.
- **The composer promised a push with no gate (acceptance finding F-E2E-030).** Under the default
  "First gate" posture the deliver notice read "When this finishes it pushes its branch → opens a
  PR" — and that is exactly what run `0ab5ccb8` did, unattended. The engine now gates the deliver
  phase by default (wicked-core#456) and crew accepts `deliverGate: 'human' | 'auto'`
  (wicked-crew#543). The composer says WHEN the push happens: the default postures read "pauses
  at the deliver gate; approve it and the run pushes its branch → opens a PR on <repo>", the
  confirm line gains `deliver: after you approve the deliver gate` (`launch-confirm-deliver`), and
  the body sends NO opt-out. Only the explicitly unattended postures — Autonomous, or the gate
  option now labelled **"No gates · auto-deliver"** — send `deliverGate: 'auto'`, and their notice
  says "with NO deliver gate — this posture is auto-deliver". The intake plan's deliver row names
  the gate from `session.auto_deliver` ("human gate before it pushes its branch + opens the PR" /
  "auto-deliver — … no gate"; `intake-plan-deliver-gate`) and stays silent on an engine that
  predates the gate, so no promise is made that the engine cannot keep. The composer makes the
  same promise only when the DAEMON can keep it: it reads `GET /health.capabilities.deliverGate`
  (crew ≥ 0.7.33) and, against a daemon without it, says "this daemon delivers WITHOUT a deliver
  gate (upgrade crew to 0.7.33+ to confirm the push first)", offers no auto-deliver option and
  never sends `deliverGate` (the older launch schema rejects it). "No gates" is labelled
  auto-deliver only where the select is honoured (not in Ask mode, where every unit is gated).

### Changed
- **Pin `wicked-crew-api-types` 0.37.0** (the deliver-gate wire, crew#543) and re-vendor both wire
  mirrors from the installed `index.d.ts`. Built against api-types 0.37.0: `HealthResponse`
  (`GET /health`, previously undeclared) with `capabilities.deliverGate`, `LaunchRunBody.deliverGate:
  'human' | 'auto'`, and `AgentSession.auto_deliver` — the three shapes #269 hand-declared as
  "≥ 0.37" in `src/api/client.ts` (`getHealth`) and `src/api/types.ts` (`LaunchBodyWithDeliver`) now
  come from the package, and `tests/deliverGateWire.test.ts` pins them to the installed `index.d.ts`
  (compile-time `satisfies` + the declaration lines) so a pin that loses them fails the suite. 0.37.0
  is ADDITIVE and touches neither the skills block nor the wave-6 shapes: all 16 VERBATIM regions of
  `src/api/skills-wire.ts` (+ its fixture, now `tests/fixtures/api-types-0.37.0-skills.d.ts`;
  `index.d.ts:1995-2445` / `4720-4779`) and `src/api/wave6-wire.ts` are byte-identical to 0.36.0 and
  relabelled by line range only (+26 above the `LaunchRunBody` addition, +38 below it).

## [0.5.8] — 2026-09-12
_The published bundle is built against `wicked-crew-api-types` **0.36.0** — the exact
devDependency pin, unchanged from 0.5.7 (#264); this cut lands the fix that reads the `test_sets`
that wire actually declares (#266)._
### Fixed
- **The Test landing reads the daemon's top-level `test_sets` (api-types 0.36.0) — counts, PLAN and
  PR per produced set.** The 0.5.7 landing (`CampaignsPage`, the Home "Test" door, `campaignStats`)
  read a PROVISIONAL row-level `Campaign.test_set` / `RunGroup.test_set` join that 0.36.0 never
  declared, so against a 0.36.0 daemon no card showed a produced set. The daemon serves the sets as
  `CampaignsListResponse.test_sets: TestSet[]` (snake_case, `run_id`-keyed, tagged with the
  `qe-tests-<repo>` label an authoring run is filed under); `listCampaigns` now normalizes them
  (`testSets: null` = a pre-0.36 daemon — absence, never a fabricated zero), the store holds them,
  and the fold joins them onto each campaign / label-group card by `run_id` (and by label for a
  group). Each set renders its verified chip, `produced · executed · passed · failed` (plus
  "· N not executed" when the verify phase left tests unrun), the PLAN (opens the producing run)
  and the engine's PR (`isPrUrl`-gated); the Tests tile's context and the Home door append the
  registered sets once the wire carries them. The provisional join, its `testSetOf` row reader and
  the dead `POST /testing/recon` + `workflow` ladder rung (`qe-author-tests` shipped together with
  `POST /testing/author`, so no daemon lists the workflow without the route; 0.36.0's
  `TestingReconBody` declares no `workflow` key) are deleted — `tests/wave6Wire.test.ts` now guards
  that neither shape returns. Fixtures (`tests/fixtures/wave6.ts`, `e2e/uxfix_fixture.py`) serve the
  real 0.36.0 shape; the testid inventory gains `campaign-card-testset-{verified,pr,more}`.
  - *Review findings landed in-wave (independent review of #266, F-1..F-4, R2-1):* the Tests
    tile's context now LEADS with the sets word — painted as `1 set · 11/11 passed`, sized to clear
    the `…` glyph at 1440 px, with the unabridged `1 test set · 11/11 passed …` line as the span's
    hover `title` — the redundant "N ad-hoc group" word is gone, and every `StatTile` context
    carries its full text as `title` (`stat-context`; a `contextTitle` prop when the painted line
    is an abridgement); sets no card can show are said as `· N
    unattributed` and `test_sets` rows served without a `run_id` as `· N malformed` (never
    folded away — `listCampaigns` now returns `malformedTestSets`); a 0.36 daemon's real zero
    renders as `no test sets registered yet` on the tile and `N tests · 0 test sets` on the Home
    door, while a pre-0.36 daemon still says nothing about sets; the launch panel reads
    `/testing/author`'s `runs[].label` and says `filed under qe-tests-<repo> on the Test landing
    — the set fills in when the verify phase registers it` (`testing-launch-filed-label`) instead
    of "appears … when the run registers its test set". The Chrome rig asserts the sets word is
    VISIBLE (glyph box inside the context span), not merely present in `textContent`.

## [0.5.7] — 2026-09-11
_The published bundle is built against `wicked-crew-api-types` **0.36.0** — the exact
devDependency pin on this cut (#264), and the wire the bundle's mirrors and `satisfies` checks are
typed against: both wire mirrors (`src/api/skills-wire.ts`, `src/api/wave6-wire.ts`) are byte-pinned
to it. Two wire gaps (a row-level `Campaign.test_set` / `RunGroup.test_set` join;
`TestingReconBody.workflow`) stay studio-worded and test-guarded — see *Changed* below._
### Added
- **New test launches the governed `qe-author-tests` workflow; the Test landing shows the produced
  set; honest UNGATED / degraded gates; a files view once the worktree is gone** (wave 6 — the
  governed testing journey: acceptance findings F-075 / F-076 / F-7R2-003 / -005 / -006 / -008 /
  -009 / -010 / -011 / -012 / -013 / -014 / -017, studio half). Develops against a PROVISIONAL wire
  mirror (`src/api/wave6-wire.ts`) spelled exactly as the wave-6 briefs name the fields; every
  reader is null-safe, so an older daemon changes nothing. `tests/wave6Wire.test.ts` pins the
  posture: a pin bump to ≥ 0.36.0 without a VERBATIM re-vendor fails the suite (the #257 pattern).
  - *Routes* (F-075 / F-7R2-009): `/testing` and the retired `/testing/harness` land on the TEST
    landing (`/testing/campaigns`), as `src/api/testing.ts` documented all along; Evals keeps
    `/testing/evals` as a sub-page; the rail heading follows. Home's "Run recon" verb is now
    **New test** and opens the launch panel (`?new=test`). "Add with chat" on the landing is
    labelled **Add testing rules** — it authors testing STEERING RULES, not tests.
  - *New test is governed* (F-7R2-003 / -004 / -012): the panel reads `GET /workflows` on mount;
    a daemon that lists `qe-author-tests` gets the governed launch (the chip names the five
    phases: recon → author → verify → review → deliver — the ENGINE's deliver phase opens the PR,
    never the worker), and `launchGovernedTest` walks the wire ladder, each step only when the
    previous wire is ABSENT: `POST /testing/author` → `POST /testing/recon` + `workflow` (a strict
    schema naming it unrecognized ⇒) → one `POST /runs {workflow, repoRef, projectId,
    humanConfirm: 'before:1'[, groupLabel]}` per resolved repo. A daemon that lists no such
    workflow shows the honest banner **"this daemon has no governed test workflow — plain run"**
    BEFORE the launch and takes today's free-text recon. Every named refusal surfaces untouched.
  - *Project chips are droppable* (F-076 / F-7R2-010): "attach the project, drop repos". A
    narrowed project launches one `POST /runs` per remaining repo — `repoRef` scopes, `projectId`
    FILES — so an explicit single repo keeps its `project_id` (the pinned recon body's `projectId`
    would union the dropped members back in); the dropped line names them and offers "restore
    all"; every member dropped is refused on the button, before any wire call.
  - *After launch* (F-7R2-011): the panel LINKS every launched run (`testing-launch-fanout-run`,
    the single run too), names the workflow, the wire it rode (`testing-launch-route`) and the
    test/group label, then the waiting line; the intake gate arrives on the app's one /ws fold.
  - *The intake card shows the PLAN* (F-7R2-008): on the pre-run gate for the run's first unit —
    the panel's copy of the card and the run page's — `IntakePlan` lists every planned phase with
    its executor (agent / tool), skill, `writes code`, `evaluator ≠ creator`, and seat (the one
    routed, else "council picks from <pool>"), read once off `GET /runs/:id` when the gate arrives.
  - *The Test landing shows the produced set* (F-7R2-014): a card's `test_set` (the campaign
    registration a completed run lands) renders "N test files · T tests · E executed · P passed ·
    F failed" — the counts the VERIFY phase re-derived, with "K never executed" when
    `executed < tests` — plus the PLAN path; the workflow chip reads `qe-author-tests` off the live
    runs from launch. A pre-0.36 row renders no counts (absence, never a fabricated zero). The
    empty state says what fills it.
  - *Honest UNGATED gates* (F-7R2-005 / -017): `gateEvaluated.ungated` / `ungatedReason` win over
    the card's fold — the gate card reads **"UNGATED — no eligible judge seat"** (the floor that DID
    run is still listed; the judge axis is said not held), the run-page verdict card carries the
    same line, and the narrator says "Gate UNGATED on <phase> — <reason>; repository checks ran,
    no distinct judge" — never "Checks ran — pass" for a judge-less gate.
  - *Degraded councils* (F-7R2-006 / F-4R2-007): `unitDistributed.degradedReason` renders on the
    run head (`run-degraded`: "council degraded: 4 of 5 seats benched: …", with the affected-unit
    count) and on the routing line in the feed. The narrator now reads the camelCase
    `agreementPct` the engine actually emits (api-types ≤ 0.35.0 declared `agreement_pct`, which
    the wire never carried — so the pct was always missing); the snake_case read stays as the
    fallback until the 0.36.0 pin declares camelCase.
  - *The remote-write fence* (F-7R2-012): a `workerToolCallDenied` (a creator/evaluator seat's
    `git push` / `gh pr create` …) renders in the feed with the seat, role, the refused command as
    code and the remedy — the engine's, or "delivery is performed by the run's deliver phase".
  - *Files view once the worktree is gone* (F-7R2-013): `GET /runs/:id/diff` answering
    `source: "branch"` is labelled as the run branch vs its base (committed work shown; an empty
    branch says so); a pre-0.36 daemon's 409 cause card names the run branch and the upgrade. The
    run page's Files section offers **Full diff** on EVERY state — the empty one included, which
    was exactly the completed run with no files view.
  - Tests: the launch ladder (22), the panel (14), the gate model + cards (9), the narrator (13),
    the files view (6), the landing card (8), the run head (6), the mirror posture (7); the
    Playwright loopback rig `e2e/governed_testing_test.py` (fixture switch `governed_testing` /
    `governed_testing_workflow_absent`: GET /workflows, POST /testing/author + the intake gate
    over /ws, GET /campaigns with `test_set`, the completed run's degraded / UNGATED / refused-write
    trail, the branch-source diff) at 1440x700 and 400px; testid inventory regenerated. Wire gaps
    recorded for the crew PR: the recon body's `projectId` cannot express a narrowed project; the
    campaign registration shape (`test_set`) and the `/testing/author` route are provisional names.
  - *Pin*: `wicked-crew-api-types` **0.35.0** exact (crew#533 — published while this landed; 0.36.0,
    the wave-6 wire, was not). The skills mirror + `tests/fixtures/api-types-0.35.0-skills.d.ts` are
    re-vendored by label (the 0.34.0 skills and `diagnostics.skills` blocks are byte-identical in
    0.35.0, shifted to `index.d.ts:1768-2186` / `4223-4272`); two additive catch-ups — the Health
    rail names the widened `info` finding severity, the wave-2 fixture's `legacyOutbox` carries the
    new required `scope`. The wave-6 mirror stays PROVISIONAL under 0.35.0 (none of its names are
    declared there — `tests/wave6Wire.test.ts` asserts exactly that).
  - *Skills page recovery from `GET /skills` 503* (acceptance findings F-A45-001 HIGH / F-A45-002
    MEDIUM — the F-083 stale-rules refusal "current does not point at a valid published snapshot …
    re-publish or remove the link"). The unavailable card used to offer only Refresh (a second 503);
    the remedy the finding names was unreachable. It now carries the engine's word — `GET
    /diagnostics` → `skills.state` + every `findings[]` message (`skills-recovery-finding`) — and two
    controls with pending/result states: **Refresh baseline** (`POST /skills/refresh-baseline`) and
    **Publish** (`POST /skills/publish`). Every mutation is CAS-guarded by the revision the 503
    withholds, so the page learns it through `POST /skills/analyze` (the dry run reads the MANIFEST,
    not `current`) and says so when analyze 503s too (the manifest itself is unreadable — the
    daemon host's job). After a Refresh the baseline is STAGED and the catalog still answers 503
    until Publish: the result renders inline ("garden 12.33.0 staged (… taken · kept · added ·
    removed · conflicts) — publish to activate"), the engine line is re-read, the catalog is NOT
    (F-A45-002). A Publish that writes a snapshot re-reads the catalog and flips the page to the
    loaded state with the note; a blocked publish renders its findings on the card. A 409 says the
    catalog moved and re-learns the revision on the next click.
  - *One roster story on the composer and the rail* (F-A45-006 studio half). The composer's seat
    warning derived from the `signed_in` file/env heuristic alone, so it said "codex + opencode
    aren't signed in" while the Health rail — reading crew#533's `auth` / `council_eligible` /
    `free_tier` — showed opencode green "no sign-in needed". Both now read the rail's
    `seatStandingWord`: `auth: not_required` is never a sign-in problem, `auth: signed_out` warns
    even when the heuristic is null, a daemon-declared `council_eligible: false` gets its own
    sentence with the daemon's reason (`ineligible-warning`); a pre-0.35 roster keeps the heuristic.
  - *`/vibe` and the Home door count what the daemon serves — without spawning a bridge per project*
    (F-A45-008 MEDIUM, bounded by the independent review of #263, F-1/F-2). The corpus listed only
    "projects opened this session" (the docs cache's deposits), so a fresh browser on a daemon holding
    three documents read "DOCUMENTS 0" and Home said "Vibe 0 documents". A per-project docs GET
    (`GET /projects/:id/interactive/api/docs`, the only per-project route) MATERIALIZES the project's
    partition and cold-starts one `wicked-interactive` bridge (~60 s) — so NOTHING fans out on mount.
    The one request the corpus surfaces and Home make on their own is the CHEAP daemon-wide index
    `GET /interactive/docs` (api-types 0.36.0, the wave-6 crew PR — served from the state-home doc
    ledgers, no bridge; presence-checked: a pre-0.36 daemon answers 404 and the corpus stays "documents
    in opened projects (k of N)" — the honest word, never "all N projects" on the strength of unasked
    bridges). The per-project fan-out is the operator's explicit `[load for all projects]` gesture:
    SEQUENTIAL (one bridge at a time), the project being asked named in the progress line,
    cancellable (`cancel` stops after the current project answers; what landed stays). A project
    whose bridge cannot answer (503 `bridge_unavailable`) is recorded as UNREACHABLE with the daemon's
    sentence — the label reads "N projects · M unreachable", the count excludes it, the button stays
    live for it — never counted as "no documents". The per-project view is a FILTER chip (`All
    projects` / one per project with live counts), the CURRENT project — read off the router's
    pathname, so it follows navigation — first; with no project named the corpus is newest-first.
    Home's Vibe door says "N documents in opened projects" until a census (the index, or the gesture)
    has answered for every project. The docsCache header is amended accordingly.
  - *Independent review of #263 (REVISE → fixes, one bundled commit)*: F-1/F-2 above; F-3 the launch
    button is disabled ("resolving workflows…") while `GET /workflows` is pending — a click could
    launch a silent plain run — and a failed read shows the banner before enabling the plain run as
    an explicit choice; F-4 a NARROWED project launches through `POST /testing/author` (projectId +
    the exact `repoRefs`) when the daemon has it, the per-run `POST /runs` fan only as the
    route-absent fallback (recorded wire gap: that fan's `deliver: 'pr'` default appends a second
    deliver phase to a def that already ends in one); F-5 a PASS whose frame says `judgeCli: null`
    (the single-seat floor-only case) appends "no distinct judge reviewed this verdict (floor only)"
    on the gate card and "— no distinct judge" in the feed; F-6 the mirror-posture test also guards
    studio's own spellings (`test_set`, `testing/author`, `TestSetCounts`) and requires every wave-6
    declaration inside a VERBATIM region at the pin; F-7 the mirror's `workerToolCallDenied` carries
    `carrier` and `tool` (the feed names the tool); F-8 `ApiError.body` keeps a refusal's JSON, so a
    skills 409's `revision` is adopted and the next click needs no second analyze; F-9 the governed
    rig's drop-chip scene is real (the fixture project carries a `crew.repo` member); F-10 the fan
    note says "each pauses at its own intake gate; approve them one at a time"; F-11 the degraded
    count is distinct ords; F-12 the current project follows the router; F-13 the inventory scan
    has a 30 s budget. *r2 (APPROVE)*: R2-1 the `/testing/author` narrowing is stated as a
    REQUIREMENT on the crew PR (projectId = filing, repoRefs = the exact scope — not the recon
    route's union) and guarded — an answer with more `runIds` than requested repos renders "the
    daemon launched N runs for M requested repositories — it did not honour the narrowed scope"
    (`testing-launch-scope-note`) and the scope is never claimed; R2-2 the Vibe tile title follows
    the census word; R2-3 the fixture answers the daemon-wide index with Fastify's bare `Not Found`
    so the rig exercises the presence-check's `absent` branch; R2-4 the gesture never falls back
    to "all" silently — "every project is already listed — reload" when nothing is unknown.
  - Tests: `SkillsPage.recovery` (9), `ChatInput.seatStanding` (5), `MadeDashboard.corpus` (12 — no
    fan-out on mount, the index, the sequential + cancellable gesture, unreachable bridges); the
    `/vibe` + Home loopback rig `e2e/vibe_corpus_test.py` (4/4 steps — the fresh page asks no bridge
    beyond the board model's rooted reads, the gesture never has two docs GETs in flight); both rigs
    accept `PLAYWRIGHT_CHANNEL` (e.g. `chrome`) to run on an installed browser when the Playwright
    cache is absent (review R2-6 — a rig never installs anything); testid inventory regenerated.

### Changed
- **Pin `wicked-crew-api-types` 0.36.0** (the wave-6 wire, crew#536; `skills.stale-rules`, crew#535) and
  re-vendor BOTH wire mirrors from the installed `index.d.ts`. The skills mirror + fixture
  (`tests/fixtures/api-types-0.36.0-skills.d.ts`, `index.d.ts:1969-2419` / `4682-4741`) carry the
  ADDITIVE block: `SkillsManifestResponse.current.rules` / `drift`, `PortabilityRulesIdentity`,
  `SnapshotRowDrift`, the `skills.stale-rules` finding kind. The wave-6 mirror (`src/api/wave6-wire.ts`)
  drops its PROVISIONAL declarations for 14 VERBATIM regions byte-pinned by `tests/wave6Wire.test.ts`
  against the installed package: `POST /testing/author` (`TestingAuthorBody` / `TestingAuthorResponse`
  with `runs[]`, `plan`, `gate`, `scope`; the registered `TestSet`), `CampaignsListResponse.test_sets`,
  `RunDiff.source` / `branch` / `base`, `gateEvaluated.ungated` / `ungatedReason` / `floorNote` /
  `judgeSkippedReason`, `repoChecksEvaluated.sandboxLevel` / `sandboxError` / `detectError`,
  `unitDistributed` camelCase (`seatConstraint` included), `workerToolCallDenied` (`carrier` / `role` /
  `tool`), the `acpFallback` auth kinds, `runBaseResolved.runBranch`, the roster's `auth` /
  `auth_source` / `free_tier_source` / `council_eligible` / `council_bench`, chat `refused[]`, the
  `GET /interactive/docs` rows. The `unitDistributed` snake_case fallbacks (`agreement_pct`,
  `degraded_reason`) are dropped — 0.36.0 declares them `@deprecated`; the engine never emitted them.
  Two WIRE GAPS stay studio-worded and test-guarded: a row-level `Campaign.test_set` /
  `RunGroup.test_set` join (0.36.0 serves the sets as top-level `test_sets: TestSet[]`, so the Test
  landing's per-card counts render only when a daemon joins the row) and `TestingReconBody.workflow`
  (the launch ladder's middle rung; a 0.36.0 daemon answers the first rung, `POST /testing/author`).

## [0.5.6] — 2026-09-11
_The published bundle is built against `wicked-crew-api-types` **0.34.0** — the exact
devDependency pin on this cut, and the wire the bundle's mirrors and `satisfies` checks are typed
against. The crew#533 roster fields named below (`auth` / `free_tier` / `council_eligible` /
`council_ineligible_reason`, api-types 0.35.0) are read defensively when a daemon sends them;
the pin itself moves in a later release._
### Added
- **Reassign to <seat> + retry on a failure-escalation gate** (phase7-r2 acceptance finding
  F-7R2-007, HIGH). At every "Unit N failed and triage escalated" gate the card offered Approve — a
  retry on the SAME dead seat — Approve + steer, Reject and Cancel; recovery was
  `POST /api/v1/runs/:id/reassign {cli}` by hand, five times, racing the re-dispatch window. Both
  gate cards (the run page's `SteeringGate`, the landing inbox's card) now carry `ReassignControl`:
  the run's OTHER seats (`session.clis` minus the seat that failed the unit) with the roster's word
  on each — signed-in first, a seat with no sign-in observed hedged as "may fail or be benched"
  (today's roster carries no council-eligibility field; crew#533's `auth` / `council_eligible` /
  `council_ineligible_reason` / `free_tier` are read when a daemon sends them — `seatStanding`),
  inactive last, daemon-declared ineligible after that — and one action that approves the retry
  (the steer text rides it), waits for the run to resume (`GET /runs/:id` until `executing`, 30 s
  bounded — the daemon reassigns only an executing run), then calls the existing
  `POST /runs/:id/reassign {cli}` (`api.reassignRun`). Every step is stated
  (`steering-reassign-status`); a refused reassign leaves the approve standing, shows the daemon's
  sentence and offers the reassign alone again. Plain Approve is relabelled "Approve (retry on
  <seat>)" on that gate. A host without the run view (the steering-author and testing-launch panels)
  reads the run once for its pool on a failure escalation only. Recorded on the steering timeline as
  `reassign`. (Wire gap, recorded: the reassign route refuses an `awaiting_human` run, so the approve
  must precede it.)
- **The wicked-core#431 wire on the gate, the delivery card, the run head and the feed** (#250/#431
  consumer follow-through — pins `wicked-crew-api-types` 0.33.0, the wire wicked-crew#527 publishes).
  Every field is read off the frames the daemon sends and rendered only when present, so an older
  daemon changes nothing.
  - *Gate card — the judge seat* (`gateEvaluated.judgeCli` / `judgeDistinct`): the verdict header
    names WHO judged (`· judge: codex`); `judgeDistinct: false` adds a same-seat warning — the judge
    fell back to the single default runner, so evaluator ≠ creator is not held on that verdict.
  - *Denial card — the restored tree* (`evaluatorMutatedWorktree.restored` + `worktreeRestored`):
    a worktree-guard denial the engine already remedied says "the evaluator's edit was discarded and
    the creator's verified tree restored", lists the discarded paths from the restore record, and
    gives `git show refs/wicked/suggestions/<run>/<ord>/<attempt>` as copyable code — with a real,
    keyboard-reachable **copy** button beside it — when the edit was pinned (an honest "not pinned"
    otherwise). **Approve is relabelled "Retry against the restored tree"** (and "Retry + steer") on
    exactly that gate, on the run page's gate card AND the landing inbox's card, from one predicate
    that mirrors the engine's own guard (`denial.source === 'worktree_guard'` and `restored`) — keyed
    on the evidence frames, not on the prompt, which the engine also changed ("confirm to retry the phase" → "Approve to retry the phase
    against the restored tree"; the card's NOT PASS match holds for both spellings). A failed
    restore (`restored: false`) is said, with the engine's error, and the manual remedy stands.
  - *Delivery card / deliver gate — the lift* (`deliverLiftEvaluated`, the deliver ord's
    `repoChecksEvaluated`, the deliver unit's `deliver:` refusal): the rail's Delivery body and a
    gate opened on the deliver unit render what the pre-push lift did — `unchanged` / `lifted`
    (base and tree before → after, the re-verify per check with the forced-install source
    `package-lock.json (forced: lockfile drift)`) / `conflict` (the files, "nothing was rebased and
    nothing was pushed", the LIFT-CONFLICT remedy) / `skipped` / `failed` — and the engine's
    refusal as the wire carries it (`stepFailed.detail` is a head+tail excerpt; the elision marker
    renders dimmed between the kept words), once: the gate card omits its copy when the engine's
    triage-escalate prompt already quotes it, the rail when the rejected unit's framed
    `denial_reason` does. A red check exposes its recorded `stderr` / `stdout` tail (`RepoCheckRun`,
    declared since 0.31.0) as a collapsed, monospace, phone-width-wrapping block — on the deliver
    lift and on the gate card's floor. A deliver unit refused BEFORE the lift (a `HEAD` off the run branch)
    has no lift frame and renders its `deliver:` text on its own; a `passed: false` re-verify over
    all-green rows is explained as the checks having CHANGED the worktree.
  - *Run head / timeline — the base* (`runBaseResolved`): a `base` row on the run's context card and
    a `based on` head row on the evidence timeline — "origin/main @ f57069d · 5 behind · lifted to
    the tip" — plus timeline rows and detail panels for the restore, the lift and a refused write.
  - *Feed*: narration lines for the run base, the creator-tree restore, each lift outcome, a refused
    write-class tool call (`evaluatorToolCallDenied`) and the one deliberate ACP reroute
    (`acpFallback.fallbackKind: 'read_only_requires_wrapped'` — routing, not a failure); every other
    `acpFallback` kind stays silent as before.
  - Tests: unit suites over synthetic frames in the wire's exact spelling (`tests/fixtures/wire433.ts`,
    mirroring wicked-crew's wire-contract literals) for each surface — every frame declared `satisfies`
    its 0.33.0 named type, and `tests/wire433.shapes.test.ts` re-derives the key-set and union diff
    against the installed `index.d.ts` at run time; the deliver fixtures carry what the WIRE carries
    (`stepFailed.detail` as the engine's 150/250 head+tail excerpt, the triage-escalate prompt quoting
    the 450/750 excerpt, `denial_reason` framed as `Worker FAILED on unit N …`); the loopback rig
    `e2e/wire433_test.py` (fixture switch `wire433`) drives the three surfaces in a real browser.

### Changed
- **Skills page: a badge per KIND of portability reason, and the claude-only KPI split** (#256,
  F-079 — pins `wicked-crew-api-types` 0.34.0, whose additive `SkillEntry.portability`
  `{portable, reasons[], evidence?[]}` is the publisher's per-reason verdict, crew#531). The one
  `claude-only` badge lumped "the author used a Claude-only path" together with "this skill needs
  the Claude harness" and hid the fix. Now any AUTHORING reason (`plugin-root`, `skill-dir-var`,
  `cwd-script`, `relative-link`, `cross-skill-path`) renders **not portable**
  (`skills-not-portable-badge`; the hover title lists the reasons and the first `file:line`
  anchor, and is the badge's accessible name) while `requires-harness:claude` alone renders
  **needs Claude harness** (`skills-needs-claude-badge`; title = the reason). The wrapper keeps
  `skills-claude-only-badge` for one release so existing selectors resolve; a daemon that predates
  the field (no `portability`) falls back to `portable` alone — the generic **not portable** badge
  with the previous sentence, never a fabricated reason. The Portable tile's context reads
  `N not portable · M need Claude harness` (the value stays the portable count); the chips
  `not-portable` + `needs-claude` replace `claude-only`; the drawer gains a **Portability** line —
  every reason with one clause of "why", and every `file:line` anchor as monospace text that wraps
  at phone width. `skillCounts` gains `notPortable` / `needsClaude` (`portable + notPortable +
  needsClaude === total`). The wire mirror (`src/api/skills-wire.ts`) and its parity fixture move
  to the 0.34.0 block (picking up the 0.29.0 `installer-copy` source kind and the `skills.source` /
  `skills.manifest` diagnostics findings the 0.27.0 mirror lagged). The Reach KPI group is as wide
  as the two-tile groups so the context line never ellipsizes, the badge's ink is `--ink-high` on the
  amber fill so it reads in both themes, and the page header + verbs wrap at phone width. Review
  follow-through: a `non-portable` analyze/publish finding wears its `portabilityReason` as a chip
  (hover = the reason's one clause), and a `portability` verdict that disagrees with `portable` is
  named — `data-contradiction` on the row and badge, a hint line in the drawer — never swallowed and
  never a different badge (`portable` stays the admission key).

### Fixed
- **Document thread hardening** (phase4-r2 acceptance findings F-4R2-003 / -005 / -006 / -014 / -016).
  - *Export bar — readiness per format* (F-4R2-016): `ExportMenu` looked up the FIRST ready answer for
    the version, so an un-consumed HTML download shadowed the PDF that finished after it — the PDF
    button spun for 120 s while the file already sat in the thread. Each format button now asks for
    its own (version, format) answer and flips the moment its own reply lands. The bridge's additive
    layout report (wicked-interactive#219: `layout`, `layout_source`, `page_size`, `pages`) is read
    null-safely off the export response AND the `export.generated` echo and rendered where present —
    "PDF ready — 2 pages · A4 portrait" under the row, on the anchor's hover text, and on the thread
    line; an older bridge that sends none of it changes nothing.
  - *Heartbeat narration* (F-4R2-005): crew's seams re-emit the current phase's line every ≤15 s, so
    one draft read as 39 narration rows ("Crew phase 2/3: writing the draft (draft)…" ×16). A repeat
    of the NEWEST narration now folds into it — one row, a repeat count and a span that ticks live
    while the thread generates — live and on the restored transcript alike. The same words after
    another line are a new phase, not a fold. (Keying narration on the unit ord needs the wire: the
    seams' `status.posted` frames carry no `unit_ord` / `run_id` — recorded as a crew wire gap.)
  - *Reload mid-run* (F-4R2-006): the composer read `terminal` for up to one heartbeat interval over
    an executing run, because neither the frames nor the announce history carry a run id. On doc open
    the thread now reads `GET /runs` once and adopts the run whose declared write root names the doc
    (`interactive-drafts/<doc>`, `interactive-chats/<doc>-m-…`, `interactive-edits/<doc>-v…`,
    `interactive-demos/<doc>`): a LIVE run flips the composer to `generating` with one honest line
    ("Still in progress — a governed run picked this up before the page reloaded and is executing
    now" — or "…is waiting at a gate" for a run parked at a human gate) and an "open run" link on the
    chip; the run's lifecycle frame ends the live state if the seam's terminal frame never reaches
    the thread.
  - *Deliverable-floor failure, for a human* (F-4R2-014): the crew seams' "The crew run answering
    your ask failed (run …). Reason: [wicked-crew] deliverable floor: … EXPECTED: /abs/path … Inspect
    it via the crew API (GET …)" line rendered verbatim in the document chat. It is now a card: one
    sentence derived from the floor's own EXPECTED path ("The revise step produced no file, so this
    turn did not land — nothing changed in your document"), a link to the run page, a **Retry** on the
    wire that failed — a chat ask re-posts as a chat ask (`doc-actionable-retry[data-kind=resend]`),
    an edit batch re-posts as a batch on the same anchors when the thread still holds its items
    (`data-kind=resend-batch`), and a draft or demo spec — which no message can re-send — gets the way
    back said instead (`doc-run-failed-wayback`) — and the raw dump — absolute paths, issue ids, the
    API URL — whole behind a collapsed "details" fold. All four crew seams' sentences parse, the demo
    seam's "authoring this demo's spec" included. The head send resolves as answered when its run
    fails (one retry, on the card — never a second "send failed · retry" chip on the bubble). The
    failure itself is unchanged: the floor did its job.
  - *Document name before Create* (F-4R2-003): the launch composer shows the id the bridge will mint
    (its own slug of the quoted name or the brief's first six words), live and editable, so a 409
    "doc already exists" is preventable; when one still happens the copy names the colliding document
    with a link ("open it") and offers "use a different name" inline (the next free-looking name in
    the field), with the daemon's own sentence kept, dimmed.
  - Tests: `runFailure`, `runBinding`, `docThread.collapse`, `exportReport` unit suites; the
    `DocumentThread.runFailed` / `DocumentThread.name` component suites; `ExportMenu` gains the
    two-formats case; the loopback rig `e2e/ux5_document_hardening_test.py` (fixture switches
    `export_report`, `doc_fail_floor`, `doc_heartbeat_ms`, `doc_bound_run`, `create_409_existing`)
    drives the export chip, the failure card's Retry, the folded heartbeat, the reload restore and
    the 409 way-out in a real browser.
- **Repo readiness honesty + the project graph control** (phase2-r2 acceptance findings F-2R2-003 /
  -004 / -008 / -009).
  - */repos KPIs and card status* (F-2R2-003): "GRAPHS READY 9 of 9 · INDEX GAPS 0" and "graph ready —
    onboard completed" over two repos whose engine findings said no live graph existed. The graph story
    is now the run history CORRECTED by `RepoEntry.findings` (wicked-core#406): a repo whose finding
    names the re-onboard remedy (`in_tree_code_graph_ignored`, no live graph) or `code_graph_root_
    unresolvable` reads **"graph missing — re-run onboarding"** (`repo-graph-state[data-state=missing]`),
    is excluded from Graphs ready, counted on Index gaps ("2 graph missing · …"), and gets its own
    `Graph missing` filter chip; tooltips say what the reading derives from.
  - *Project dashboard REPOSITORIES rows* (F-2R2-004): the `project-repo-findings` mount existed but
    the row's registry lookup stayed undefined until the attach picker's gesture warmed the repo
    cache. A project WITH repo members now warms the one session cache on mount (still at most one
    `GET /repos` per session), so rows show the finding and **Re-run onboarding**.
  - *Build project graph* (F-2R2-008, studio half): a new `ProjectGraphAction` calls crew's existing
    `POST /api/v1/projects/:id/graph/refresh` (`api.refreshProjectGraph`; standing from the new
    `api.getProjectGraph`, `GET /projects/:id/graph`) with honest state — the build is synchronous on
    the daemon and says so ("Building… indexing 9 repositories — this can take a few minutes"), the
    result is the daemon's indexed / skipped / failed labels. On the project dashboard (standing +
    control, hidden on a daemon without the route) and on the chat scope card for a project scope
    whose reason names an unbuilt graph (the result says it grounds NEW chats — the open chat keeps
    the scope it opened with). The scope card's reason is now customer copy: the raw `POST …`
    sentence is dropped, "repo-less" is said only when the scope names no repository, the daemon's
    own words stay (raw sentence on hover).
  - *Health rail seat rows* (F-2R2-009): an active seat with `signed_in: false` wore a green ✓ and
    "active · signed out" as if nothing followed. It now wears the amber `!` and says **"signed out —
    councils may bench this seat"** (`rail-seat-row[data-signed-in][data-standing]`) — hedged, because
    today's roster (api-types 0.33.0) carries no eligibility field and the rig saw a "signed out" seat
    answer on its free tier — with the free-tier possibility on hover; the heuristic is never folded
    into the heart. When a daemon sends crew#533's `auth` / `free_tier` / `council_eligible` /
    `council_ineligible_reason` (api-types 0.35.0) the row believes those instead ("no sign-in needed
    (<tier>)" with a ✓, "not council-eligible — <the daemon's reason>", "signed out — still
    council-eligible"), and only a daemon-declared ineligibility degrades the heart.
  - Tests: `RepositoriesPanel.graphMissing`, `ProjectRepositories.findings`, `ProjectGraphAction`,
    `GroupChat.graphBuild`, `HealthRailSection.signin`, `ProjectDashboard.graph`.
- **The gate card's verdict block is about THIS gate's unit** (F-7R2-018): on an escalation gate
  about unit N the block rendered the LAST `gateEvaluated` at or below N — unit N−1's vacuous pass
  under a card about the unit that failed. `gateVerdictFor` keys an escalation gate ("Unit N failed
  and triage escalated" / "Unit N verdict is NOT PASS") on unit N's own evaluation AND its latest
  attempt (the last `unitDispatched` for N — an earlier attempt's denial is not this gate's) and
  renders no block when there is none; a pre-run gate keeps the previous phase's verdict
  (F-3R2-006). The block carries `data-phase-attempt`.
- **Narration never says "Checks ran" without a floor** (F-7R2-017): a `gateEvaluated` with
  `hasDeterministicFloor: false` reads "Gate passed without checks on <phase> (ungated)" (no judge,
  no policy), "Judge passed <phase> — no repository checks ran", or "Evaluator policy passed …";
  a denial without a floor reads "Gate denied on <phase>: … — no repository checks ran". A frame
  without the field (an older engine) keeps the legacy wording.
- Tests: `gateVerdictModel.escalation`, `SteeringGate.reassign`, `CenterDashboard.reassign`;
  `narrator.test` gains the floor/no-floor cases.

## [0.5.5] — 2026-09-11
### Added
- **Wave-2 consumers: the repo card renders the engine's findings, the Health rail renders
  `diagnostics.governance`, and New Chat carries a scope control** (#251, #246, #248 — pins
  `wicked-crew-api-types` 0.32.0, the wave-2 crew release).
  - *Repo findings* (#251, wicked-core#406 via crew#517): `RepoEntry.findings[]` renders on the
    Repositories fleet card, the repo detail header and the project page's repo rows — one labelled
    row per finding with the engine's own message. An in-tree `.codegraph/` beside a live graph is a
    tidy-up warning; an in-tree graph with NO live graph (the F-024 checkouts after the upgrade) is an
    error whose row carries **Re-run onboarding**, wired to each surface's existing onboard trigger
    (`POST /repos/:id/onboard`); `code_graph_root_unresolvable` is an error naming the daemon-
    environment fault. Silent for a clean checkout and for a daemon that predates the field.
  - *Governance in Health* (#246, crew#495 / F-022): expanding the rail's Health section also reads
    `GET /diagnostics` and renders the `governance` block — the store path and which rule chose it,
    the record counts (an honest "engine cannot count" for `null`, never 0), the dead-letter fold
    (count as a floor when truncated, by type / by reason, the timestamp range, the outbox, the
    pre-fix HOME outbox) and every finding as a severity-styled row whose message carries the
    `wicked-crew governance replay …` recipe. A `store: null` boot and any error finding turn the
    heart red (and show the collapsed-header dot) and degrade the home board's **Governed** tile
    (fail-coloured, the reason underneath — never a clean percentage over evidence that is not
    landing); a warning degrades the heart to amber. A daemon without the block, or without the
    route, reads "not reported by this daemon".
  - *Scoped New Chat* (#248, crew#502 / F-067): the create window carries a **Scope** control —
    *All project repos* (the default once a project is bound: `projectId` alone rides the open and
    the daemon scopes to every `crew.repo` member), *Choose repos…* (a multi-select from
    `GET /repos`, loaded on that gesture; sends `repoRefs` by id) and *Unscoped* (an explicit click).
    An Unfiled chat with no choice does not open on send — the gap is stated on the row, nothing is
    posted, the draft stays. A scoped open with the default (untouched) seat chips omits `clis`, so
    the daemon admits only governed seats and the 201 re-seeds the chips; an edited selection rides
    as asked and refused seats say why. The opened chat states `ChatOpenResponse.scope` under the header: the
    repositories (names; paths on hover), read-only, whether a code graph grounds the seats and the
    daemon's reason when not, and any project member the registry no longer knows; a rejoin states
    `ChatDetailResponse.scope`, and a daemon that said nothing is reported as "not stated". The
    route's refusals render as inline sentences by status — 404 (every missing ref named), 400
    (an ambiguous name → name it by id), 409 (a daemon-side conflict), 501 (the engine predates chat
    scope, with a **Continue unscoped** fallback that mints a fresh unscoped chat outside the shell).

### Fixed
- **Gate cards state the evaluator verdict they are asking about** (#250, acceptance finding
  F-3R2-006 — the UI half of wicked-core F-036/F-039). The verify pre-run gate ("Approve unit 4
  before it runs") and the deliver gate showed only their prompt while the `fix` phase's PASS —
  criterion, deterministic floor, the judge's reasoning — sat in the already-hydrated event log;
  the DENIED gate said "Unit 4 verdict is NOT PASS — confirm to retry…" while the reason
  (evaluator≠creator, the changed path, the restore command) was only in an expandable thread
  line. `SteeringGate` now renders a `gate-verdict` block from the run's own `gateEvaluated` (the
  last one at or below the gate's ord), with the F-039 `repoChecksEvaluated` floor per check
  (name · exit code · duration · manifest source, plus what was skipped) and the F-036
  `evaluatorMutatedWorktree` record (seat, phase, changed paths, tree ids) attached from the SAME
  fold — a retry's verdict never inherits the previous attempt's evidence. A denial names the
  layer (`denial.source`: worktree guard, repository checks, …) and quotes the engine's reason
  verbatim, backticked commands rendered as copyable code. An ungated phase is labelled a
  default-allow, never a pass (FINDING-025); no evaluation yet ⇒ no block, never a verdict
  fabricated from the prompt. Zero new requests. `wicked-crew-api-types` 0.30.0 → 0.31.0
  (purely additive: `UnitDenial`, `GateEvaluatedEvent.denial`, `RepoChecksEvaluatedEvent`,
  `EvaluatorMutatedWorktreeEvent`). The judge SEAT is not on this wire, so the card claims none.
- **The landing's delivery strip no longer counts onboarding runs as "Vacuous — needs retry"**
  (#250, F-3R2-018). The daemon stamps `delivery: 'vacuous'` on every completed repo-scoped run
  whose worktree is untouched — the DESIGNED outcome of `onboarding` and the other system
  workflows — so a fresh install read "9 Vacuous — needs retry" and buried the one real signal.
  `deliveryCounts` (shared by the strip and the KPI ribbon's Review tile) now licenses the
  vacuous bucket with the Delivery section's own `canDeliver` rule — a deliver unit on the run, or
  a workflow positively known not to be a system one (`is_system`, the one budgeted
  `GET /workflows`) — and the cell reads "Vacuous — no change to deliver": the condition, not a
  prescription. The licence can only withhold a count, never invent one.
- **`.codegraph/estate.db` is no longer tracked** (#220). A fresh clone shipped the operator repo's code-graph
  identity, so onboarding the clone failed with `REPO COLLISION` (and an older wicked-core wrote into the
  tracked file); the graph is per-checkout, built by `wicked-estate index` under the daemon state home
  (wicked-core#406). The file is untracked (local copies are left on disk) and `.codegraph/` is ignored.

## [0.5.4] — 2026-09-10

### Fixed
- **Document thread — bare status frames file under the doc's MOUNTED thread (acceptance finding
  F-045, belt and braces).** Crew's own interactive seams narrated their governed runs with
  `document_id` alone, so every heartbeat was filed under the Unfiled mount while the project-bound
  thread heard nothing and, 90 s into a live run, showed "no worker has picked this up — the
  generation service may be down" with a Retry that would have injected a duplicate. Crew now stamps
  `project_id` on every seam emit (wicked-crew, F-045); independently, `docThread.ingest` files a
  frame that names a doc but no project under the project a `DocumentThread` is currently MOUNTED for
  that doc (`bindDoc`/`unbindDoc`, registered by the component — never inferred from retained
  history, which a previous same-slug thread would poison). The composer claims the doc for its
  project the moment the create is SENT — under the bridge's CANONICAL id (`docSlug`, the bridge's
  own `DOC_NAME` + `slugify` rule replicated byte for byte and pinned against observed ids), which
  is what every frame carries — as a pending binding the mounting thread adopts (released on a
  refused create), so a frame that beats the bridge's answer files on the project thread; a frame
  with no binding at all is HELD and released exactly once onto the thread that binds, expiring to
  Unfiled only when nothing is bound for 10 s (never while a pending create or an ambiguous pair
  is open; an unmount that leaves one thread releases the held frames to it). The stall banner
  therefore appears only after a genuine 90 s silence.

### Added
- **Launch composer — what the document (or demo) is ABOUT and in what format (F-046, studio half).**
  `DocSubjectPicker` offers the project's `crew.repo` members by name as toggles on BOTH the Document
  and the Video launch composer (sent on the create as `repo_refs`; crew validates them against the
  project and grounds the governed draft/demo run on THOSE repositories instead of the project's first
  member — the demo wizard carries them through `demoDraftBody`) and the bridge's four formats on
  both composers (sent as `style`, the demo flow included; "from the brief" sends nothing and lets
  crew infer it from the brief's format words, so a print/A4 brief reaches the bridge's print
  instructions). Discovery has visible
  loading / error states with a retry: the composer refuses to submit while the repositories are
  unknown, unless the user explicitly chooses to create without repository grounding — which the
  thread then records. The picks reset when the launch context changes and after a create.
- **Create body typed from the shared wire declaration.** `CreateDocBody` is now
  `wicked-crew-api-types` 0.30.0's `InteractiveDocCreateRequest` (and `DemoStepDraft` its
  `InteractiveDemoStepDraft`) — no local mirror to drift. `wicked-crew-api-types` is pinned to
  `0.30.0` exactly; the package publishes from wicked-crew on the F-045/F-046 merge.

## [0.5.3] — 2026-09-10

### Fixed
- **Launch composer: a multi-repo project must be told which repo a build run works in (F-028).**
  Choosing a project auto-attached every one of its repos as chips and the launch body took
  `repoRef = repoRefs[0]`, so an explicit tick on the repo the operator meant was silently outranked
  by whichever project member happened to be listed first — acceptance run `1f12f9ab` dispatched a
  studio bug fix into wicked-core with four councils voting before it could be stopped. The chips are
  now **context**: the one repo the run works in is derived by `resolveLaunchTarget`
  (`src/components/launchTarget.ts`, the single definition the Send guard, the wire body, the deliver
  notice and the pre-send summary all read) — Target-repo choice > explicit popover tick > the lone
  attached repo > for **build-kind** work with several candidates **ambiguous, no default** (a
  required `launch-target-repo` select with `launch-target-reason`; Send disabled, Cmd+Enter fires
  nothing; the deliver notice reads `no-target`); non-build launches keep the first repo as context, as
  before. Auto-attached chips keep their `(from project)` marker after a tick (`data-auto-attached`
  is now per chip) and the target chip carries `data-target="true"`. The deliver notice names the
  repo the PR lands on — `→ opens a PR on owner/repo` off the registered `git_url`, the registered
  name otherwise (`repoSlugOf`; `data-deliver-repo`). A pre-send confirmation step (`launch-confirm` with `launch-confirm-workflow` / `-target` / `-gate`;
  `data-workflow` / `data-target` / `data-gate`) reads workflow + target repo + gate posture before
  Send. The operator's **latest act stands**: a tick made after a Target choice wins ("select A,
  then tick B" sends B), and removing the chosen repo drops the choice. The popover's gate select is
  now `launch-gate` (its former `launch-confirm` testid names the confirmation step). Wire unchanged
  (`LaunchRunBody.repoRef`). Tests: `tests/launchTarget.test.ts`,
  `tests/ChatInput.target.test.tsx`; seed suite: `LNCH-T` (`e2e/seed_surfaces_test.py`, authored,
  not yet executed — see `docs/testing/seed-surfaces-plan.md` §3).
- **Run page: `Cancel run` for every non-terminal status, outside gates (F-029).** A run in
  `distributing` had no cancel anywhere on `/runs/:id` — `steering-cancel` lives inside a gate card
  that had not opened, and the header's stop control was an unlabelled icon that read as decoration —
  so a mis-bound run burned seats until the operator hit `POST /runs/:id/cancel` by hand. The header
  now carries a labelled `run-cancel` button for planning / distributing / executing / awaiting_human;
  it asks first (`run-cancel-confirm`: `run-cancel-yes` / `run-cancel-keep`, Escape keeps), speaks the
  wire directly (`api.cancelRun`) and refreshes the run index; a refusal stays on screen
  (`run-cancel-error`, `role="alert"`) instead of being swallowed. Terminal runs offer none. `ChatPanel` no longer
  takes an `onKill` prop (the header speaks the wire itself; the Ctrl/⌘+Shift+K shortcut and the
  palette verb are unchanged). Tests: `tests/ChatPanel.cancel.test.tsx`; seed suite: `RUN-CXL`
  (observed at TST-1's gate on a second page; authored, not yet executed).

## [0.5.2] — 2026-09-09

### Added
- **Repositories section on the project page (#208, closes #207).** `ProjectRepositories` lists a
  project's `crew.repo` members and attaches / detaches them from the surface an operator actually
  lands on (`/p/:id`; also the legacy `/projects/:id`, whose generic Members list now shows only the
  non-repo members): a registered-repo picker over the one session repo cache (fetched on the field's
  first focus, never on mount; already-attached repos excluded) that sends the pinned
  `AttachMemberBody` (`POST /projects/:id/members` `{kind:'crew.repo', ref, attachedBy:'studio'}`),
  an inline-confirmed detach (`DELETE /projects/:id/members/:mid`), one `busy` lock shared by attach
  and detach (both derive the next membership from the members they closed over, so two in flight
  would report from a stale base), failures surfaced in `project-repo-error` — never swallowed — an
  empty state that names the consequence (a project-scoped test cannot launch until a repo is
  attached), and the section omitted for the synthesized `default` project. The dashboard's bound-repo
  chips render from the same membership read, so an attach lights the chip with no second fetch.
  Before this a UI-created project could never launch a project-scoped test: nothing in the product
  called `attachProjectMember` with `kind:'crew.repo'`, and crew's multiscope resolver 400s a
  project-only launch over zero repository members.
- **Skills section (#209).** `/skills` — the file manager over the daemon's one effective
  garden-shaped plugin root (the skills keystone, crew#480): the KPI band and catalog with
  kind / provenance / core / claude-only / upgrade / conflict / unpublished badges, the enabled
  switch through the daemon's guards, the drawer with the skill's own files and the root support
  files under tabs, a textarea editor (Save → `PUT` → the daemon's findings, CAS on the revision
  the content was read at), the read-only **Baseline side** of the open file (`?side=baseline`;
  for a held-back name collision it names the upstream file actually read), Reset (typed
  confirmation), Replace / Add (a pasted files map), Refresh baseline, Analyze (dry run) and
  Publish. A "Skills" rail section sits before Steering. Every mutation answers the contract's
  2xx `{verdict, findings, revision}` envelope (a `blocked` verdict is a normal answer with
  nothing written); a 409 — exclusively a stale `expectedRevision` — freezes the page behind the
  reload prompt.
- **Engine line on `/skills`.** `GET /diagnostics` → `skills` (the api-types 0.28.0
  `diagnostics.skills` block, mirrored) rendered under the snapshot line: the state vocabulary
  `published | fallback | blocked | config-error | disabled` with its findings — whether the engine
  is actually being handed a verified snapshot, and why not.
- **Tests-feature deterministic test layer (#210).** T1–T20 / T24 of the Tests-feature test plan
  (council run `1aba96f6`; the codex REVISE's required changes applied), the scenario id in every
  test name: the launch wire's presence gate and its negative guarantee — named 404 / 400 /
  strict-zod 400 / 500 / 501 / transport rethrown after ONE call, never retried over `/runs`
  (`tests/testingLaunch.wire.test.ts`); the four `POST /runs/:id/gate` bodies and the bodyless
  cancel (`tests/gateWire.test.ts`); the launch panel's scope matrix, locked chips, picker, consent,
  double-submit → one POST, and gate arrival before/after the response (`tests/TestingLaunch.test.tsx`);
  the page's probing → populated states and the `?new=` intent (`tests/CampaignsPage.test.tsx`);
  route wiring through the project shell (`tests/ProjectCampaignsView.test.tsx`); and **T30**, a
  rename-consistency guard over every rendered string — text, `title`, `aria-label`, `placeholder` —
  on the Test surfaces (`tests/renameConsistency.test.tsx` + `tests/renameGuard.ts`). The revised
  plan ships in-repo (`docs/testing/tests-feature-test-plan.md`: T21–T23 rewritten as non-launching
  probes, T25–T29 governed / Playwright left as documented next steps).
- **Seed-surfaces E2E suite (#211).** `e2e/seed_surfaces_test.py` seeds and exercises every studio
  surface through the real UI (Playwright) against a disposable, hermetic daemon — own port, scratch
  HOME / TMPDIR, every `WICKED_*` store pinned into the temp dir, the bridge pinned to
  `wicked-interactive@0.8.1` and resolved offline — with persistence + scoping assertions, product
  gaps as narrowly scoped `xfail` rows carrying their issue numbers (studio#212 / #213 / #214 / #216,
  crew#472), one governed scenario proven from durable events, and an isolation proof that the rig
  wrote nothing identifiable into the live daemon or the operator's stores. Certified run 12:
  52 rows — 36 pass · 0 fail · 15 xfail · 0 xpass · 0 skip · 1 blocked (DEM-REC, studio#217).
  `--self-test` runs 229 in-process checks of the rig's own guards; `--rescrub-report` re-derives the
  committed report deterministically. Rig, coverage matrix, findings and known limitations in
  `docs/testing/seed-surfaces-plan.md`; the scrubbed report in `docs/testing/seed-surfaces-report.json`.
- **Live Test-feature run (#215).** `e2e/test_feature_live.py` drives "Run recon" / "New test"
  through the studio UI on the dogfood daemon (crew 0.7.25 / studio 0.5.1): three governed runs
  serialized behind a preflight, the intake gate approved on the real SteeringGate card, every testid
  it uses verified against `testid-inventory.json`, no deliver / push / PR gate ever taken, nothing
  registered, modified or deleted. Write-up in `docs/testing/test-feature-live-report.md`; raw
  measurements in `e2e/artifacts/test-feature-live/report.json`. What worked end to end: the launch
  UX (verb → picker → chip → submit posts exactly the pinned `TestingReconBody`; the gate on the panel
  card over `/ws` in 67–80 s; approve → `POST /runs/:id/gate` 200; runs reach terminal state). Findings
  recorded for follow-up: the approved plan is never executed (0 sibling runs, 0 campaigns — crew#473),
  the only human gate is pre-execution, a one-sentence brief plans 3 units every time (core#393), two
  plans for the same brief share 0 % of scenario ids, and studio-side operator-view defects (a dangling
  `campaign` label when `campaignRegistered:false`, the Test landing never showing single-repo recon
  runs, rename leftovers).

### Fixed
- **Campaign → Test rename regression (#210, closes #203).** 15 rendered "Campaign" strings — the
  rail ＋ label, the project-shell crumb, the chat group-attach pill, the Needs-You row text and verb,
  the scoreboard not-found / loading / attached tooltip, the launch panel's fan-out and resolved copy
  and link, the landing's probing / unsupported copy, `TESTING_UNSUPPORTED_COPY`, the "+N older" chip
  title and the "No tests match" line — now speak the Test vocabulary; backend / route / store-key /
  testid vocabulary stays `campaign` by design. **The Test rail ＋ now creates**: it used to land on
  the Tests page with nothing open; a `?new=test` / `?new=recon` arrival intent (`testingLaunchPath` /
  `readLaunchIntent` in `src/api/testing.ts`) opens that panel on mount and is consumed with one
  `replace` navigation, and the rail's "Run recon" row rides `?new=recon`. The project-scoped view
  moved out of `App.tsx` into `ProjectCampaignsView.tsx` (`project-campaigns-crumb`);
  `testid-inventory.json` regenerated.
- **The Skills API layer speaks the real crew#480 wire — fix pass 4 of #209.** Against the
  integrated bundle `/skills` rendered an error: studio's hand-mirrored types expected a
  `manifest.support` map, string `revision`/`expectedRevision`, hash-carrying file entries and a
  `SkillFileContent.hash`, none of which exist in the contract. Every declaration is now a
  byte-for-byte MIRROR of the contract's skills block (`src/api/skills-wire.ts`, pinned by
  `tests/skillsWire.test.ts` against a vendored fixture of the same line ranges), and every
  reader/writer consumes it: numeric revisions, `manifest.files` records (support files are the
  records no skill owns; the DEEPEST registered skill dir owns a file), `SkillFileTree` rows
  `{path, size, record}`, `SkillReadResult {content|null, size, truncated, binary}` (Save disabled
  on either flag), the `provenance` field as the wire's (no longer derived), `upgradeAvailable` /
  `upstreamDir`, the `published` record and `current` snapshot, `SkillPublishResult.snapshot` and
  `SkillRefreshResult`'s merge tallies in the notes. Every finding kind renders generically with
  its skill, the skill it is against (core-marked), `file:line`, evidence and explanation. A
  **503** (unseeded root / corrupt `current` / no seam) renders the named unavailable state with
  the daemon's sentence — never an empty catalog; the bare 404 stays the "predates" state.
  **Contract pin:** the mirror pins the skills block that `wicked-crew-api-types` **0.28.0** carries
  (crew#480 — re-minted from 0.27.0 after the #475/#480 collision; the block is content-identical,
  only the version token moved). The package pin stays `^0.25.0` in this release; the swap to
  `export type { … } from 'wicked-crew-api-types'` (deleting the fixture + pin test) follows once the
  pin can move to the published 0.28.0.

## [0.5.1] — 2026-09-08

### Fixed
- **Honest dashboard stat framing (#200, Copilot review).** The home essence tile for tests reads
  "Governed tests (each test groups its sibling runs)" instead of "Test runs" — the value is the
  test/campaign count, not a run count. The Memories store band no longer falls back to the
  query-scoped loaded count for the store-wide total (shows "—" when coverage is absent), and the
  facet-value tile states it counts the loaded recall page, not the whole store.
- Renamed the exported `CAMPAIGN_PROBLEM_PREFIX` → `TEST_PROBLEM_PREFIX` to match the "New test"
  verb it now frames.

## [0.5.0] — 2026-09-08

### Changed
- **The command-deck landing rebuild.** A ground-up redesign of `/` on real wire data: a themed KPI
  ribbon (FLOW / ATTENTION / TRUST&SPEND) on the real `AgentSession.created_at` clock (true 30d
  windows + prior-window deltas, degrading to positional when no run is dated), a needs-you feed with
  severity stripes, a verified-vs-needs-review strip, a live-pulse burn chart, and section doors.
- **Nav usability wave.** Test split out below Execute (a standalone, project-optional work section,
  renamed from "Campaigns"); Evals moved beside Steering; work/system dividers + a Settings bar; the
  daemon health bar stays at the rail's foot.
- **The deck design applied to every section dashboard** (the shared `StatTile` reskin).

### Added
- The Evals section lists the persisted eval-run history + drilldown (`GET /testing/evals[/:id]`).
- Bumped `wicked-crew-api-types` 0.8.0 → 0.25.0; new `--section-{test,vibe,demo}` tokens.

## [0.4.15] — 2026-09-07

### Added
- **Governed-knowledge dashboard (#195).** `/steering/dashboard` is the new Steering
  landing: a KPI band (Needs review · Memories · Active rules by severity), a
  consolidated review inbox (memory + policy proposals in one place, approve/reject
  inline), and browse. A "Needs review" governed-knowledge band on the project homepage.
  The propose→promote review queue is no longer buried at the bottom of the Policies and
  Memories pages.
- **`FacetAutocomplete` (#195).** The facet chip filters became a `key=value` typeahead.

### Changed
- **Nav tweaks (#194).** Removed the logo connection dot; the Health heart is colored by
  health; Ask is a compact `?`-circle; Testing is relabelled "Test" and moved below Make;
  a custom site name in Settings → Appearance.

## [0.4.14] — 2026-09-07

### Added
- **Capture learnings action (#189).** A per-repo verb on the Repositories panel
  launches the governed `capture-learnings` workflow over the repo (`launchRun`
  with `workflow:'capture-learnings'`) — a tracked run the operator watches that
  mines the repo's churn + hotspots into faceted memory and policy proposals,
  reviewed in the Steering surfaces. Marks the run launched-here (studio
  provenance), mutually disables with Onboard, and guards against double-click.

## [0.4.13] — 2026-09-06

### Changed
- **Unified governed-knowledge surface (DES-MEM-FACETED-001, #187).** Steering is now the home for both **Policies** and **Memories**, each sub-section carrying *manage existing* AND *proposals*: the seven steering-type pages collapse into one type-filtered Policies view (all rule-management preserved) with policy proposals folded in; a new Memories sub-section browses the memory store, retires (subtree-scoped), and reviews memory proposals. The standalone Proposals surface is retired into these sub-sections (`/proposals` and legacy `/steering/:type` redirect).

## [0.4.12] — 2026-09-06

### Added
- **The proposal approval-queue surface** (DES-MEM-FACETED-001, #185). A dedicated queue for
  governed-knowledge proposals: browse pending proposals, filter by type, and approve or reject
  each in place. The `Proposal` type is defined locally for this release (per the `src/api/wiki.ts`
  pattern) pending `wicked-crew-api-types@0.21.0`.

## [0.4.11] — 2026-09-05

### Changed
- **Chrome + rail control affordances (#183, operator direction).** The rail header now spaces
  Notifications, Ask, and the menu as distinct actions rather than one cluster. NotificationBell
  is centered inside a token border, with the unread count moved from an overlaid badge to inside
  the border (right of the label, shown only when unread > 0). Ask takes the slot next to the
  logo where the connection "live" word used to sit; the status dot stays as the minimal
  glanceable state and still expands the rail-foot Health section on click.

## [0.4.10] — 2026-09-02

### Added
- **Campaign cards tell the whole story** (#27, #181, on the 0.19.0 wire). Delivery rollup —
  "n of N landed" with per-sibling PR links (`isPrUrl`-gated) and stranded siblings surfaced as
  needs-you; a live one-line narration per card from the freshest member-run CoreEvent (rendered
  through `narrator.ts`, the one template source); ad-hoc grouping — the launch composer attaches
  a run to an existing campaign or a create-on-first-use label group, and grouped runs co-render
  on the campaigns dashboard.

## [0.4.9] — 2026-09-01

### Added
- **The delivery surface** (crew#393's studio half, #178). The launch composer's "Open a PR when
  done" toggle (default ON for repo-scoped code-work launches, posted explicitly); the run
  detail's Delivery card renders the 0.18.0 tri-state — delivered (PR link), **stranded** (amber,
  one-click Deliver with the daemon's own error shown verbatim on failure), none; home needs-you
  counts stranded completed runs. Pre-0.18 daemons that 400 on the key get one retry without it.
- **Docs and demos can be deleted from the UI** (#119, #179). Confirm names the doc; success
  drops the row and re-lists; a two-store divergence (crew's partial 500) renders the wire
  sentence verbatim with a retry armed; ghost 404 / build-in-flight 409 / bridge-unavailable 503
  each render honestly.

### Fixed
- **Ask & chat nits from the live campaign** (#176, #177). The Ask quick-prompt seeds the NEWEST
  failed run; dock replies render sanitized markdown; collapsing a long seat reply keeps its bytes
  (expand restores byte-equal text); the chat header's seat chips and feed read one attribution
  source.

## [0.4.8] — 2026-09-01

### Added

- **The home command center** (#174) — the homepage answers three questions in priority order:
  *what needs me* (one deduped queue of waiting gates, failed runs, blind repos, stalled chats,
  and campaign gaps — every row actionable in place: dock deep-links, retry/re-index prefill),
  *is the portfolio healthy* (six KPIs from the shared folds — the needs-you tile counts the
  queue's own fold so they can never disagree — plus the narrated activity pulse and the project
  wall), and *where do I go* (creation verbs, a board-level Ask invite, and the per-section
  essence strip). Calm copy is owned solely by the queue's zero-row branch, so "All quiet"
  beside visible failures is structurally impossible. NarrativeBand, ActivityRiver, LiveFeed,
  and RunOutcomeBar are deleted — their questions are now answered once, not twice.

## [0.4.7] — 2026-09-01

### Added

- **Chat and Repositories become command surfaces** (#169) — the dashboard kit applied to the
  last two list sections: conversation cards with seat chips and a live/needs-you-first order,
  and the repo fleet view with derived graph state, windowed pass/fail splits, and
  re-index-as-prefill.
- **Testing lands on Campaigns** (#170) — the Testing section opens on a campaigns dashboard
  (Harness folds into the landing's creation verbs), and launches gain **project selection and
  multi-codebase attachment**: the pinned `{projectId, repoRefs}` wire against crew's new
  `POST /testing/recon`, honest `runIds` fan-out rendering, and a presence-gated single-repo
  fallback for older daemons.
- **Steering becomes a spreadsheet** (#171) — inline cell editing with Enter/Esc/Tab semantics,
  add-row with reserved-namespace validation, retire-with-reason; advanced fields stay in the
  drawer. And the **assist dock**: the reusable right-panel chat (design:
  `.product/DES-ASSIST-DOCK.md`) where chatting launches the governed authoring run, the propose
  gate renders as a pinned approval card inside the panel, and attachments fork
  import-directly vs analyze-with-chat.
- **Ask** (#172) — an app-wide assistant entry in the rail (below Notifications, its own accent
  idiom, ⌘⇧A) opening the assist dock with an app-context pack that cites the daemon's new
  diagnostics (component versions, stores, per-CLI ACP health) when served, with honest
  degraded copy on older crews; quick-prompt chips prefill common questions.
- **Steering reports on itself** (#172) — a usage band on the Steering landing: gate
  evaluations, denials, % of runs governed, allow/deny split, top-fired vs unused rules
  (clicking through to the filtered grid), and the latest eval's caught/gap rate.

## [0.4.6] — 2026-09-01

### Added

- **Section dashboards** (#167) — Projects, the project homepage, and Make become full-width
  command surfaces on the executive-dashboard model: a ≤6-tile KPI band per section
  (performance / pipeline / risk) with honest deltas (a delta renders only against a full
  same-size prior window — never a fabricated surge) and inline sparklines, a first-class
  FilterStrip (search + status chips + window picker), and card grids where every card is a
  door. The action layer rides on top: creation verbs on every header, "needs you" floats
  first with gate cards deep-linking straight to the approval dock, and failed items carry
  Retry-as-prefill. One shared kit (StatTile / FilterStrip / DashboardGrid / sparklines).

### Changed

- **The run header condensed** (#166): one row + the phase strip; started/ended/took moved
  into the What/Where insights panel; Timeline and Units left the primary tabs for an
  Inspect ▾ menu — the Feed is the run view. +79px (+19%) more feed above the 1440×700 fold.

## [0.4.5] — 2026-08-31

### Fixed

- **The narrator reaches the chat surface** (#164): GroupChat now renders the narrative by
  default — user messages and short crew replies stay first-class turns, long per-seat worker
  output collapses to seat-chip narration lines with the raw bytes behind expanders (the full
  verbatim transcript stays behind the view toggle), streaming shows as honest progress lines,
  artifacts render as cards, and the now-bar + pinned approval dock mount on chat too. Direct
  follow-up to 0.4.4 user feedback: "what I see is still the outputs from the individual agents."
- The approval dock no longer vanishes mid-decision on chat sessions: the run-refresh reconcile
  pruned gate ids absent from `GET /runs` (a chat session id never appears there), unmounting the
  gate card ~400ms after it appeared and eating any half-typed note — a counted pin registry
  (`awaitingPins`) both reconciles respect keeps a mounted surface's gate alive (#164).

## [0.4.4] — 2026-08-31

### Added

- **The run narrator** — the build-chat redesign (design doc `.product/DES-RUN-NARRATOR.md`).
  One chronologically stable feed narrated by a deterministic template layer over the event
  stream (raw output collapses behind expanders; ordering fixed at the source for backfill and
  live-merge), a **sticky now-bar** always showing what is happening right now, a **pinned
  approval dock** that never scrolls away (approve / amend / reject-with-note — the reject path
  now carries the note), **artifact cards** inline as files and documents are produced, and a
  labelled follow-up bar replacing the ambiguous composer on finished runs (#161).
- A real **not-found view** — unknown routes keep the typed URL and offer links instead of
  silently landing on a default page (#160).

### Fixed

- The usability review's dead ends (#160): the Escape/overlay contract with focus return + a
  skip link; the Work window is an honest "last 30" with full-set search, a first-class
  show-all chip, and a threshold-colored success rate; lists derive short human titles instead
  of raw prompt text; Steering type pages show type-scoped stats (empty types lose store-wide
  noise; diagnostics fold behind a toggle); single-seat council decisions read "allowed — no
  policy applied" instead of vote theater; evals split blocked-vs-passed, link gap hints into
  the rule drawer, and name their corpus; dead-end empty states gained CTAs plus ten
  plain-language copy rewrites.
- **Failed runs explain themselves** (#162): the failure banner translates engine denials into
  plain words with advice ("Unit #2 tried to write outside its workspace and was stopped to
  protect your files."), reading the structured denial from wicked-core-ts ≥ 0.7.6 with an
  honest prose fallback on older daemons; the engine's verbatim reason stays as a detail line,
  and rule denials link into the Steering drawer.

## [0.4.3] — 2026-08-31

### Added

- **Steering** — the governance surface, rebuilt end-to-end. A top-level Steering nav item
  (above Settings) lands on seven compact type cards (Architecture, Development, Security,
  Testing, Operations, Compliance, Design/UX) with live rule counts; each type page is a clean
  rule list (severity chip, id + statement, non-default weight) with a single **Add ▾** action
  offering Add individual / Import / Add with chat (the governed-run authoring flow) — nothing
  renders open by default. Rule detail, provenance, retire/update live in a click drawer.
  Replaces the Wiki page and the old always-open management forms (#153, #154, #156).
- **Testing** — a top-level Testing nav item (above Steering) with three pages: **Harness**
  (campaign recon trigger, intake gate, launch, add-with-chat), **Campaigns** (the scoreboard,
  moved here; the old route redirects), and **Evals** (run the steering-rule evals per type or
  all, caught/gap/false-positive summary + results table, gap rows expand to the nearest
  non-firing rules with similarity, corpus upload). Honest states throughout: a pre-0.7.5
  engine answers with the upgrade callout, a hint run without an embedder shows the
  facet-only-degrade notice, an empty corpus renders an empty state (#155).
- The data-testid contract (TH-13 / test-R13): `testid-inventory.json` — a committed, versioned
  inventory of every `data-testid` the UI declares, regenerated with `npm run manifest:testids`
  and emitted into `dist/testid-inventory.json` by the build so consumers verify against the
  dist actually served. `tests/testidInventory.test.ts` re-scans `src/` and fails CI on drift.

### Changed

- The steering client is reconciled to crew's shipped wire byte-for-byte — import
  `{type?, entries[]}`, author `{instructions, type?, documents?}` → `{runId}` (#154).

### Removed

- The Settings **Policies** panel and PolicyManager (policies merged into steering rules;
  `/policies` redirects to `/steering`), and the context-free **Domain** and **Coverage**
  Settings panels (`/domain` and `/coverage` redirect to `/system`; per-run coverage evidence
  keeps its home in the run view; the project-scoped successor is tracked in #157/#158) (#156).

## [0.4.2] — 2026-08-30

### Added
- **Architecture Wiki page** (nav): scoreboard health header, faceted rules browser
  (provenance, wiki URIs, evidence counts), RuleSet grouping, retire kill-switch with
  typed confirmation, About/authoring panel; honest 501/unseeded/empty states throughout.
- **Campaign scoreboard** (TH-14): ladder + node status from Campaign* WS frames, verdict
  chips, evidence links, cost column; sibling-run delivery rollup off `session.delivery`.
- **GovernanceAudit honesty** (AW-18): renders the acceptance conformance section with an
  explicit "unenforced" state — an unenforced run is never claimed guardrailed.
- **data-testid inventory** as a versioned build artifact with a CI drift test (TH-13).

## [0.4.1] — 2026-08-29

The truth-pass release: the docs and the site describe the product that shipped, and the
governance rule template actually saves. This is the version wicked-crew 0.7.1 bundles as its
default local skin.

### Changed

- Board attention bands read their copy from one source of truth (#121).
- Site: repositioned as "where product work happens", scoped honestly (#131); the
  project-as-context story — the multi-repo graph — added (#130); hero, scroll-snap, and
  fixed-topbar band fixes (#132, #133, #134).
- Truth pass (docs-R9): the site's project-shell copy flipped to present tense — the dedicated
  project browser is shipped, not "landing next" — and the editorial guard comment that enforced
  the stale claim now enforces the shipped one; README rewritten to the 0.4.x surface; the
  crew-daemon floor corrected to v0.7.0+ (verified against the wire: `PUT /runs/:id/guidance`
  is 0.7.0-only); onboarding copy corrected from "index → annotate → domain" to the two units
  crew actually runs (index → annotate).

### Fixed

- The governance rule template is saveable and the version row truthful (AW-1, #141).
- Unresolved-reference caveat and coverage empty states clarified post-migration (#140).
- Document/demo delete: pin the missing wire instead of inventing one (#138).
- Test stability: no FontFaceSet across the Playwright boundary (#137); doc-canvas LANDED case
  no longer reads the DOM in the frame's swap gap (#139).

## [0.4.0] — 2026-08-25

### Changed

- Delivery: the worktree is a fact — the delivery panel no longer gates it on the workflow
  catalog (#128).

This is the version certified by the 21-scenario functional campaign (21/21 PASS,
`estate-review/STUDIO-CAMPAIGN.md`): projects, repo intelligence (code graph, ego focus,
blast radius, domain graph + coverage, requirements), governed runs with HITL gates,
group chat, governed PTY terminals, workflow builder, governance surfaces, settings
persistence, document/video modes, and deep links.

## [0.3.0] — 2026-08-25

The largest release to date (~77 commits): four design programs landed.

### Added

- **DES-UX-002 — the agentic terminal of the future**: portfolio nerve center with active-card
  enrichment (#113, #118), run evidence timeline (#111), work chronicle (#112), the steering
  annotation layer with durable pre-gate guidance notes riding crew's `PUT /runs/:id/guidance`
  (#114, #117).
- **DES-UX-001 — the trust spine**: one canonical runs surface (#95), run identity (#96),
  provenance + retry (#91), failure forensics — failed runs answer "why did this fail" (#90),
  thread truth (visible sends, anchored versions, reload survival) (#97), the Unfiled path
  (#98), toast lifecycle (#99), live execution + bookmarkability (#101), export + theme-learn
  feedback (#102), chat repair (#103), keyboard coherence + composer preflight (#104),
  roster-resolved capability-aware seat chips (#109).
- **DES-FEEDBACK-002/-003 — FDE ergonomics**: universal command palette + global shortcut
  registry (#76), keyboard gate triage — j/k select, a approve, r reject-with-note (#77),
  in-studio file & diff viewer (#79), five-path accordion rail (#80), fixed bottom runs panel
  (#81), health rail-foot + `/make` dashboard (#82), `/projects` `/chats` `/repos` reporting
  dashboards (#83), narrative landing with the 24h activity river (#84), header project pivot +
  honest global search (#85), chat grid/columns + document version compare (#86), desktop gate
  notifications + batch gate resolution (#87).
- **DES-VISION-001 / DES-UXFIX-001 — the visual re-envision**: design-token foundation through
  full token conversion (#56–#60), appearance settings — logo, accent, theme, live preview
  (#61), brand-learn (#62, #75), Theme page (#64), attention decay + bands (#49), segmented
  mode spine (#52).
- Build runs open a PR by default, with a settings toggle (#124).
- Delivery visibility: what a run produced, where the operator already is (#125).
- Doc canvas block-level click-to-edit (#116) and the video surface restored on the real
  record wire (#120).

### Fixed

- Theme client speaks the real bridge wire — invented routes removed, contract probes FATAL
  (#73, #75).
- Send-lifecycle honesty: no fork-per-send, live first generation, reload-surviving send state
  (#108); chat cold-start roster truth (#107).
- Copy triage: internal vocabulary out of the product (#47).

## [0.2.0] — 2026-08-19

The merged interactive layer: wicked-interactive's UI moved into this skin (DES-MERGE-001).

### Added

- Project routes + the four-mode switcher — chat / build / document / video (#29).
- The orchestrator home board, static then live, with answerable gate chips (#30, #31, #32).
- Typed studio client for crew's proxied interactive service (#28).
- Document mode: canvas iframe (#33), version strip + fork (#34), the one conversation thread
  (#35), point-and-comment on the sandboxed bridge (#37), exports as thread artifacts (#40),
  learn-a-theme + sources attach (#41).
- Video mode: storyboard + player against the proxied demo endpoints (#38), record and
  re-record from the thread (#39).
- Merged preflight / install gate (#42).
- Live narration + unified launch/steer conversation on the run thread (#24, #25).
- Seat sign-in terminals, worker config root, launch check in settings (#23); runtime
  seat-health chips on the dashboard, launch roster, and chat composer (#18, #19, #20).

### Removed

- Unrouted legacy views (#22).

## [0.1.1] — 2026-08-16

### Added

- `ws.wickedagile.com` — the product site, with its own e2e suite and Pages deploy (#1).
- Wire contract consumed from npm: `wicked-crew-api-types` (#2).
- Projects UI: list, detail, create, archive (DES-PROJECT-001, #13) — the first projects
  surface in the skin.
- Run view: outputs primary in the main panel + Files tab system-open (#17); Archived chip
  for finished history (#14).
- npm trusted-publisher release workflow (#16).
- `.product` artifact set: REQ-001–005, DES-001, TEST-001, RAID, acceptance evidence (#4, #6).

### Fixed

- Gate toasts scoped to the currently viewed run; pointer-events on the notification container
  (#9, studio#10).
- Gate HITL card data + cache-read token visibility (#7).
- `wicked-crew-api-types` pinned to the npm registry version (#5).

## [0.1.0] — 2026-08-12

### Added

- Initial release as its own product: carved out of the wicked-crew monorepo
  (`packages/studio`) with the package's full in-monorepo history preserved via
  `git subtree split` (92 commits).
- The SPA as a pure HTTP/WS client of the wicked-crew daemon: runs, gates, live CoreEvents.

[Unreleased]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.14...HEAD
[0.16.14]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.13...v0.16.14
[0.16.13]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.12...v0.16.13
[0.16.12]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.11...v0.16.12
[0.16.11]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.10...v0.16.11
[0.16.10]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.9...v0.16.10
[0.16.9]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.8...v0.16.9
[0.16.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.7...v0.16.8
[0.16.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.6...v0.16.7
[0.16.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.5...v0.16.6
[0.16.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.4...v0.16.5
[0.16.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.3...v0.16.4
[0.16.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.2...v0.16.3
[0.16.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.1...v0.16.2
[0.16.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.12.3...v0.13.0
[0.12.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.12.2...v0.12.3
[0.12.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.8...v0.12.0
[0.11.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.7...v0.11.8
[0.11.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.6...v0.11.7
[0.11.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.5...v0.11.6
[0.11.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.4...v0.11.5
[0.11.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.3...v0.11.4
[0.11.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.10.2...v0.11.0
[0.10.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.6...v0.10.0
[0.9.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.5...v0.9.6
[0.9.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.13...v0.8.0
[0.7.13]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.12...v0.7.13
[0.7.12]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.11...v0.7.12
[0.7.11]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.10...v0.7.11
[0.7.10]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.9...v0.7.10
[0.7.9]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.8...v0.7.9
[0.7.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.7...v0.7.8
[0.7.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.8...v0.7.0
[0.6.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.7...v0.6.8
[0.6.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.6...v0.6.7
[0.6.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.5...v0.6.6
[0.6.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.4...v0.6.5
[0.6.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.19...v0.6.0
[0.5.19]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.14...v0.5.19
[0.5.14]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.13...v0.5.14
[0.5.13]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.12...v0.5.13
[0.5.12]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.11...v0.5.12
[0.5.11]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.10...v0.5.11
[0.5.10]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.9...v0.5.10
[0.5.9]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.8...v0.5.9
[0.5.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.7...v0.5.8
[0.5.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.6...v0.5.7
[0.5.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.5...v0.5.6
[0.5.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.15...v0.5.0
[0.4.15]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.14...v0.4.15
[0.4.14]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.13...v0.4.14
[0.4.13]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.12...v0.4.13
[0.4.12]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.11...v0.4.12
[0.4.11]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.10...v0.4.11
[0.4.10]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.9...v0.4.10
[0.4.9]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.8...v0.4.9
[0.4.8]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.7...v0.4.8
[0.4.7]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mikeparcewski/wicked-studio/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/mikeparcewski/wicked-studio/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/mikeparcewski/wicked-studio/releases/tag/v0.1.0
