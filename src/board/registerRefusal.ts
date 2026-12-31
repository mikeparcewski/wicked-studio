import { ApiError } from '../api/errors.js';
import { baseSkillRefusalOf } from './launchModel.js';
import type { SkillsReading, SkillsStage } from './firstUse.js';

/**
 * Why crew refused to add a repository, in Studio's own words. Every sentence here is fixed: crew's text is only
 * matched, or handed on for Technical details, and a command is one Studio knows. What crew does not prove is not claimed: an older crew records
 * its skills state only when it starts (a blocked Publish does not update it), so those sentences speak of the last record.
 */
export interface RegisterRefusal {
  message: string;
  /** The Studio page that helps; the caller builds the address. */
  help: 'skills' | 'system' | null;
  /** Crew's own text, for Technical details: given whenever the message is a general one, so no cause crew named is hidden. */
  details: string[] | null;
}

const GARDEN_COMMAND = 'npx wicked-installer install wicked-garden';
const RECORDED = 'When Crew last recorded the state of its skills';
const SKILLS_UNKNOWN = 'Crew can’t add a repository yet: a skill that every job needs isn’t ready. Open Skills to see its state.';

/** The stages whose sentence names the cause. The others are general. */
const NAMED: ReadonlySet<SkillsStage> = new Set(['install-uv', 'download-uv', 'sync-uv', 'publish-blocked', 'install']);

/**
 * The cause a newer crew names in its answer (the optional `cause`): the one place that reads it. Closed list: an older
 * crew sends none and a later one may send a code this Studio does not know, and both answer null, so the caller goes on
 * with crew's sentences and its diagnostics.
 */
const CAUSES = ['uv_missing', 'download_failed', 'setup_failed', 'publish_blocked', 'publish_error', 'garden_missing',
  'garden_too_old', 'garden_not_published', 'git_missing', 'not_a_repository', 'no_commits'] as const;
export type RefusalCause = (typeof CAUSES)[number];
export function refusalCause(error: unknown): RefusalCause | null {
  const body = error instanceof ApiError ? error.body : null;
  const cause = typeof body === 'object' && body !== null ? (body as { cause?: unknown }).cause : null;
  return CAUSES.find((c) => c === cause) ?? null;
}

/** A named cause as the reading that has the same words, so a cause and a diagnosis never say it differently. */
const CAUSE_READING: Partial<Record<RefusalCause, SkillsReading>> = {
  uv_missing: { stage: 'install-uv', command: null, garden: null },
  download_failed: { stage: 'download-uv', command: null, garden: null },
  setup_failed: { stage: 'sync-uv', command: null, garden: null },
  publish_blocked: { stage: 'publish-blocked', command: null, garden: null },
  garden_missing: { stage: 'install', command: null, garden: 'missing' },
};
const PUBLISH_ERROR = 'The last time Crew tried to publish its skills, it stopped with an error. Open Skills and choose Publish to see it. Then add the repository again.';
/** While an older generation is published, a restart may not publish the new one (it never does over an edited skill). */
const THEN_PUBLISH = ' If this comes back, open Skills and choose Publish.';

function skillsMessage(reading: SkillsReading | null): string {
  switch (reading?.stage) {
    case 'install-uv': return 'Crew reported uv was missing. Install uv on the computer running Crew if needed, then restart Crew and retry.';
    case 'download-uv': return `${RECORDED}, uv couldn’t download the Python tools they need. Check the internet connection of the computer running Crew, restart Crew, then add the repository again.`;
    case 'sync-uv': return `${RECORDED}, uv couldn’t set up the Python tools they need. The Crew log has the uv error, for example a failed download. Fix it, restart Crew, then add the repository again.`;
    case 'publish-blocked': return `${RECORDED}, something in the skills stopped them from being published. Open Skills and choose Publish to see what it is.`;
    case 'install': return reading.garden === 'missing'
      ? `${RECORDED}, the skills package (wicked-garden) was missing. On the computer running Crew, run ${GARDEN_COMMAND}, restart Crew, then add the repository again.`
      : gardenOld();
    case 'publishing': return 'Crew is still preparing its skills. Wait a moment, then add the repository again.';
    case 'published': return 'The skills look ready now. Add the repository again. If this comes back, open Skills to see what is left.';
    default: return SKILLS_UNKNOWN;
  }
}

/**
 * Crew refuses for an old installed package and for old published skills with one code. When it says that a newer package
 * is installed but not published, installing it again never helps: what does is to publish it, or first uv if crew names it.
 */
function gardenOld(said = '', cause: RefusalCause | null = null): string {
  if (cause === null ? said.includes('is installed but was not published') : cause !== 'garden_too_old') {
    return (cause === null ? /\binstall uv\b/i.test(said) : cause === 'uv_missing')
      ? 'The newer skills package (wicked-garden) is installed, but Crew couldn’t publish it because uv was missing. Install uv on the computer running Crew if needed, then restart Crew and retry.' + THEN_PUBLISH
      : 'The newer skills package (wicked-garden) is installed, but Crew hasn’t published it. Open Skills, choose Refresh baseline, then Publish: the result shows what is in the way. Then add the repository again.';
  }
  return `The skills package (wicked-garden) that Crew uses is too old for this version of Crew. On the computer running Crew, run ${GARDEN_COMMAND}, then restart Crew. If this comes back, open Skills to see what is left.`;
}

/**
 * `folder`: the local path the person sent, or null for a URL (never repeated: it can hold a credential).
 * `reading`: crew's skills state read after this refusal, or null while it is not known.
 * Null: not a refusal this function speaks for (no answer from the service).
 */
export function registerRefusal(error: unknown, folder: string | null, reading: SkillsReading | null): RegisterRefusal | null {
  if (!(error instanceof ApiError) || error.status === 0) return null;
  const known = (message: string, help: RegisterRefusal['help'] = null): RegisterRefusal => ({ message, help, details: null });
  const cause = refusalCause(error);
  const skill = baseSkillRefusalOf(error);
  if (skill !== null) {
    if (cause === 'publish_error') return known(PUBLISH_ERROR, 'skills');
    const named = cause === null ? undefined : CAUSE_READING[cause];
    if (named !== undefined) {
      const older = typeof skill.baseSkill?.gen === 'number' && named.stage !== 'publish-blocked';
      return known(skillsMessage(named) + (older ? THEN_PUBLISH : ''), 'skills');
    }
    // Crew's step stands beside its reason in `remedy`; an older crew repeats it inside the reason.
    const said = [error.message, ...(skill.remedy === '' || error.wire.includes(skill.remedy) ? [] : [skill.remedy])];
    return { message: skillsMessage(reading), help: 'skills', details: reading !== null && NAMED.has(reading.stage) ? null : said };
  }
  const code = typeof error.body === 'object' && error.body !== null ? (error.body as { code?: unknown }).code : undefined;
  if (error.status === 422 && code === 'garden_required') return { message: gardenOld(error.wire, cause), help: 'skills', details: [error.message] };
  if (error.status === 409 && code === 'state_home_unregistered') {
    return known('Crew found something in its own data folder that it doesn’t recognise, so it starts no work. Nerve Center names it. Move it out of that folder, restart Crew, then add the repository again.', 'system');
  }
  // These three have no code. An older crew sends no cause either: then only its exact sentences count.
  if (error.status === 400 && code === undefined) {
    const said = error.wire.trim();
    const is = (named: RefusalCause, sentence: RegExp): boolean => cause === null ? sentence.test(said) : cause === named;
    if (is('git_missing', /^(?:git could not run: |spawn git ENOENT\b)/)) {
      return known('Crew couldn’t run git. Check that git --version works on the computer running Crew. If you have just installed git, restart Crew. Then add the repository again.');
    }
    if (is('not_a_repository', / is not a git repository$/)) {
      return known(`Git couldn’t open ${folder ?? 'the checkout'} as a repository. Check the path. Running git status in that folder shows the reason.`);
    }
    if (is('no_commits', / has no commits yet \(a worktree needs at least one commit\)$/)) {
      return known(`${folder ?? 'The repository'} has no commits yet, and Crew needs at least one. Make a first commit, then add the repository again.`);
    }
  }
  return { message: 'Crew reported a problem while adding this repository. Studio doesn’t recognise the reason; Crew’s answer is under Technical details.', help: null, details: [error.message] };
}
