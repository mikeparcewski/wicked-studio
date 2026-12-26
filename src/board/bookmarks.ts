import type { SessionView } from '../api/types.js';
import { inProject } from '../interactive/runBinding.js';
import { readEverythingQuery } from './everythingModel.js';
import type { FormerPath } from './formerPaths.js';
import { conversationPath, readingPath, runChatIdOf, sessionPath } from './sessionModel.js';

function detail(path: string, search: string, hash: string): string {
  const q = new URLSearchParams(search);
  const jump = new URLSearchParams();
  for (const key of ['jump', 'jumpRun']) {
    const value = q.get(key);
    if (value && (key === 'jump' || jump.has('jump') || hash === '#governance' || hash === '#gate')) jump.set(key, value);
  }
  return path + (jump.size ? '?' + jump.toString() : '') + (hash.startsWith('#') ? hash : '');
}

/**
 * Where a saved address of the former chat opens: the same conversation, its job, or an empty draft in its project.
 * Every other retired address stays not found (rule X1), so it answers `null`. Never replay a request, auto-start work
 * or carry arbitrary action parameters.
 */
export function chatBookmarkTarget(
  old: FormerPath, search: string, hash: string, runs: readonly SessionView[], runChatId: boolean,
): string | null {
  const [first = '', item = ''] = old.ids;
  const scoped = old.shape === '/p/:id/chat' || old.shape === '/p/:id/chat/:id';
  const project = scoped ? first : readEverythingQuery(search).project;
  // An id no store holds: the chat opens empty, never on the conversation this tab had open before.
  const fresh = () => conversationPath({ draft: 'new', project });
  const saved = (id: string, known: readonly SessionView[]): string => {
    if (known.some((r) => r.session.id === id)) return detail(sessionPath('run:' + id), search, hash);
    // A link to a gate, a turn or a step keeps its own address. The rest open the conversation.
    const at = detail(sessionPath(id), search, hash);
    return at === sessionPath(id) ? readingPath(id) : at;
  };
  switch (old.shape) {
    case '/chats': return conversationPath({ project }) + '&history=1';
    case '/vibe': case '/chat/new': case '/p/:id/chat': return fresh();
    case '/chat/:id': return saved(first, runs);
    case '/p/:id/chat/:id': {
      if (item === 'new') return fresh();
      // A project-scoped shortcut cannot resolve a same-named object in another project.
      const inScope = runs.filter((run) => inProject(run, first));
      const matches = (run: SessionView): boolean => run.session.id === item || (runChatId && runChatIdOf(run) === item);
      if (runs.some(matches) && !inScope.some(matches)) return null;
      return saved(item, inScope);
    }
    default: return null;
  }
}
