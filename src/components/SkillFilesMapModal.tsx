import { useRef, useState } from 'react';
import { addSkill, parseFilesMap, replaceSkill, type SkillMutationResult } from '../api/skills.js';
import { useModalEscape } from './Modal.js';
import { SkillFindings } from './SkillFindings.js';
import type { SkillsWriter } from './skillsWriter.js';
import { SectionTitle } from './ui/PageFrame.js';
import { StateBanner } from './ui/StateBanner.js';
import { apiStatus, readErrorKind } from '../api/errors.js';

/**
 * The files-map modal behind two verbs: ADD a user-added skill (`POST /skills`) and REPLACE a
 * skill's own files wholesale (`POST /skills/:name/replace`). ADD takes ONE SKILL.md, pasted or chosen
 * from disk ({@link readSkillMd}); its header names the skill, and a different name in the name field is
 * said before anything is sent. v1 has no multi-file picker: for several files, and always for REPLACE
 * (a lone SKILL.md would silently drop the skill's other files), the operator pastes a JSON files map (`{"SKILL.md": "...", "refs/x.md": "..."}`), validated live
 * ({@link parseFilesMap}: an object of string contents, relative paths, `SKILL.md` present). The
 * write runs through the page's CAS writer; the daemon's guards answer (`SkillMutationResult`,
 * api-types 0.27.0): `blocked` keeps the modal open with the findings (nothing changed — a name
 * collision, a core rename, an `outside-closure` path); anything else closes it through `onDone`.
 * A revision conflict (409 — a stale `expectedRevision`, the only thing that answers 409) keeps the
 * modal MOUNTED — the name and the pasted files map are the operator's
 * work and are never dropped for a stale revision: the banner names the conflict, the catalog is
 * re-read through the writer, and the same map is retried against the revision it adopts
 * (review round 2).
 */

/** The daemon's name rule (its prefix with something after it, then the charset), echoed here so a name it would
 *  refuse is said before sending; the daemon is the authority. */
const NAME_RE = /^wicked-garden-[A-Za-z0-9_-]+$/;

/** One imported SKILL.md, in bytes of UTF-8 (the daemon's own cap per file is higher). */
export const SKILL_MD_MAX_BYTES = 256 * 1024;
const TOO_LARGE = 'This file is larger than 256 KB. Choose or paste a smaller SKILL.md.';
const NO_ACCESS = 'You can’t change skills on this crew. Nothing was saved.';

const PLACEHOLDER = '{\n  "SKILL.md": "---\\nname: wicked-garden-my-team-skill\\n---\\n…"\n}';

const MD_PLACEHOLDER = '---\nname: wicked-garden-my-team-skill\ndescription: When to use this skill.\n---\n\nSay how a helper should do the work.';
const EXAMPLE = `---
name: wicked-garden-release-notes
description: Write release notes from the changes since the last release.
---

# Release notes

1. List the changes since the last release.
2. Keep the ones a user would notice, and say each in one plain sentence.
3. Group them under Added, Changed and Fixed.
4. Name anything you could not confirm instead of guessing.
`;

/** The one plain `name` in a SKILL.md header, or null. A preview only: the daemon parses the full YAML on save. */
export function skillMdName(contents: string): string | null {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(contents)?.[1];
  if (header === undefined) return null;
  const names = [...header.matchAll(/^name:[ \t]+(?:"([^"\n]*)"|'([^'\n]*)'|([^"'\s#][^\r\n]*?))[ \t]*(?:[ \t]#[^\r\n]*)?\r?$/gm)];
  if (names.length !== 1) return null;
  const name = (names[0]![1] ?? names[0]![2] ?? names[0]![3] ?? '').trim();
  return name === '' ? null : name;
}

/** A pasted SKILL.md as the files map the daemon takes: anything that is not JSON is read as Markdown. */
function readSkillMd(text: string): { name: string | null; files: Record<string, string> | null; issue: string | null } | null {
  const contents = text.replace(/^\uFEFF/, '');
  if (/^\s*[{[]/.test(contents)) return null;
  const name = skillMdName(contents);
  const issue = new TextEncoder().encode(contents).length > SKILL_MD_MAX_BYTES ? TOO_LARGE
    : name === null ? 'SKILL.md must start with a header between two --- lines, with one name in it.' : null;
  return { name, files: issue === null ? { 'SKILL.md': contents } : null, issue };
}

export function SkillFilesMapModal({ mode, name, writer, onClose, onDone }: {
  mode: 'add' | 'replace';
  /** The skill being replaced; ignored in `add` mode (the operator names the new skill). */
  name: string | null;
  writer: SkillsWriter;
  onClose: () => void;
  /** Fires after the wire answered with anything but `blocked`, with the skill's name. */
  onDone: (name: string, result: SkillMutationResult) => void;
}): React.ReactElement {
  /** The name typed here; null until someone types one, and the field then shows the name SKILL.md declares. */
  const [typedName, setTypedName] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const [reading, setReading] = useState(false);
  /** Why the chosen file was not taken; whatever was in the form stays. */
  const [fileIssue, setFileIssue] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The daemon refused this person (403): trying again cannot help. */
  const [denied, setDenied] = useState(false);
  const [blocked, setBlocked] = useState<SkillMutationResult | null>(null);
  /** The last write hit a revision conflict: nothing was written, the draft is kept, the catalog
   *  is (being) re-read — the operator retries the same map against the new revision. */
  const [conflict, setConflict] = useState(false);
  useModalEscape(onClose);

  const md = mode === 'add' && text.trim() !== '' ? readSkillMd(text) : null;
  const shownName = typedName ?? md?.name ?? '';
  const target = mode === 'add' ? shownName.trim() : name ?? '';
  const nameIssue = mode !== 'add' || target === '' ? null
    : !NAME_RE.test(target) ? 'Skill name: use wicked-garden- followed by letters, digits, dashes or underscores.'
    : md !== null && md.name !== null && md.name !== target ? `The names don’t match: SKILL.md says ${md.name}, the skill name is ${target}. Use the same name in both.`
    : null;
  const parsed = text.trim() === '' ? null : md ?? parseFilesMap(text);
  const issue = nameIssue ?? (parsed === null ? null : parsed.issue);
  const armed = !busy && !reading && target !== '' && parsed !== null && parsed.files !== null && nameIssue === null;

  /** A chosen file only fills the form: saving stays the person's own click. */
  const pickFile = async (file: File): Promise<void> => {
    setFileIssue(null);
    if (!/\.md$/i.test(file.name)) { setFileIssue('Choose a Markdown file, such as SKILL.md.'); return; }
    if (file.size > SKILL_MD_MAX_BYTES) { setFileIssue(TOO_LARGE); return; }
    setReading(true);
    try {
      // `fatal`: a file that is not text is refused, never saved with its bytes replaced.
      setText(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
      setBlocked(null);
      setError(null);
    } catch {
      setFileIssue('Studio couldn’t read that file as text. Paste its contents below instead.');
    } finally {
      setReading(false);
    }
  };

  const submit = async (): Promise<void> => {
    if (!armed || parsed === null || parsed.files === null) return;
    const files = parsed.files;
    setBusy(true);
    setError(null);
    setDenied(false);
    setFileIssue(null);
    setBlocked(null);
    setConflict(false);
    try {
      const result = await writer.run((rev) => (mode === 'add' ? addSkill(target, files, rev) : replaceSkill(target, files, rev)));
      if (result === null) {
        // A stale revision: the daemon wrote nothing. The name + files map stay exactly as pasted;
        // the catalog is re-read here so the retry rides the current revision.
        setConflict(true);
        await writer.reload();
        setBusy(false);
        return;
      }
      if (result.verdict === 'blocked') {
        setBlocked(result);
        setBusy(false);
        return;
      }
      onDone(target, result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDenied(apiStatus(e) === 403);
      setBusy(false);
    }
  };

  const title = mode === 'add' ? 'Add a skill' : `Replace ${name ?? ''}`;
  const verb = mode === 'add' ? 'Add skill' : 'Replace files';

  return (
    <div className="wk-pg-skills-scrim" >
      <div
        data-testid="skills-files-modal"
        data-mode={mode}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="wk-card wk-pg-skills-modal"

      >
        <SectionTitle>{title}</SectionTitle>
        <p className="" style={{ color: 'var(--ink-muted)' }}>
          {mode === 'add'
            ? 'Paste a SKILL.md or choose the file. For a skill with several files, paste a JSON map of relative paths to contents.'
            : 'Replace this skill’s files with the JSON map below, including SKILL.md. Files missing from the map are removed.'}
          {' '}Your changes are checked before saving. Publish to share them with your helpers.
        </p>
        {mode === 'add' && (
          <div className="flex flex-wrap items-center gap-2">
            <input ref={picker} type="file" hidden data-testid="skills-import-file" accept=".md,text/markdown"
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file !== undefined) void pickFile(file); }} />
            <button type="button" data-testid="skills-import-pick" disabled={busy || reading} onClick={() => picker.current?.click()} className="wk-btn wk-btn--secondary">
              {reading ? 'Reading…' : 'Choose a file…'}
            </button>
            <button type="button" data-testid="skills-import-example" disabled={busy || reading || text.trim() !== ''} onClick={() => setText(EXAMPLE)} className="wk-btn wk-btn--quiet">
              Start with an example
            </button>
          </div>
        )}
        {fileIssue !== null && <p data-testid="skills-import-issue" role="alert" style={{ color: 'var(--status-fail)' }}>{fileIssue}</p>}
        {mode === 'add' && (
          <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
            Skill name
            <input
              data-testid="skills-files-name"
              type="text"
              value={shownName}
              onChange={(e) => setTypedName(e.target.value)}
              placeholder="wicked-garden-my-team-skill"
              spellCheck={false}
              aria-invalid={nameIssue !== null}
              className="wk-field"

            />
          </label>
        )}
        <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          {mode === 'add' ? 'SKILL.md or files map (JSON)' : 'Files map (JSON)'}
          <textarea
            data-testid="skills-files-map"
            value={text}
            readOnly={reading}
            onChange={(e) => { setFileIssue(null); setText(e.target.value); }}
            placeholder={mode === 'add' ? MD_PLACEHOLDER : PLACEHOLDER}
            spellCheck={false}
            aria-invalid={parsed !== null && parsed.issue !== null}
            className="wk-field wk-pg-skills-code"

          />
        </label>
        {issue !== null && (
          <p data-testid="skills-files-issue" className="break-words" style={{ color: 'var(--status-fail)' }}>{issue}</p>
        )}
        {error !== null && (
          <StateBanner data-testid="skills-files-error" kind={readErrorKind(error)} what="the skill files" error={error}
            {...(denied ? { said: NO_ACCESS } : { onRetry: () => void submit() })} />
        )}
        {blocked !== null && <SkillFindings verb={verb} result={blocked} testId="skills-files-findings" />}
        {conflict && (
          <p
            data-testid="skills-files-conflict"
            role="alert"
            className="rounded px-2 py-1"
            style={{ color: 'var(--ink-muted)' }}
          >
            <span className="font-semibold" style={{ color: 'var(--status-gate)' }}>The skills catalog changed under this page — nothing was written.</span>
            {' '}
            {busy
              ? 'Reloading the catalog…'
              : `Your ${mode === 'add' ? 'name and files map are' : 'files map is'} kept and the catalog was reloaded — ${verb} again to write against the current revision.`}
          </p>
        )}
        {!armed && <p className="wk-field-note">{busy ? 'Wait for the files to finish saving.' : issue !== null ? 'Fix the problem above to continue.' : mode === 'add' ? 'Paste or choose a SKILL.md and check its name to continue.' : 'Paste a valid files map to continue.'}</p>}
        <div className="flex items-center justify-end gap-2">
          <button
            data-testid="skills-files-cancel"
            type="button"
            onClick={onClose}
            className="wk-btn wk-btn--quiet"

          >
            Cancel
          </button>
          <button
            data-testid="skills-files-save"
            type="button"
            disabled={!armed}
            onClick={() => void submit()}
            className="wk-btn wk-btn--primary"

          >
            {busy ? (conflict ? 'Reloading…' : 'Writing…') : verb}
          </button>
        </div>
      </div>
    </div>
  );
}
