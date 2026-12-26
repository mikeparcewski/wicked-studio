import { create } from 'zustand';
import { api } from '../api/client.js';
import { sharedRead } from '../api/sharedRead.js';
import type { Project } from '../api/types.js';

/** The project list, one request for the readers that ask together (the store and the board after a reconnect). */
export const readProjects = sharedRead(() => api.listProjects());

/** One order over every write of the shared project list: a slower, older answer never replaces a newer one. */
let turn = 0;
let shown = 0;
export const askProjects = (): number => (turn += 1);
/** Put an answer in the shared list, unless a newer one is there. */
export function showProjects(asked: number, list: (held: Project[]) => Project[]): boolean {
  if (asked < shown) return false;
  shown = asked;
  useProjectsStore.setState((s) => ({ projects: list(s.projects), error: null }));
  return true;
}

interface ProjectsStore {
  projects: Project[];
  loading: boolean;
  error: string | null;
  /** Fetch the active project list and replace store state. */
  load: () => Promise<void>;
  /** Read it again after a teammate's change: no loading state, and what is held stays when the read fails. */
  refresh: () => Promise<void | false>;
  /** Optimistically add a newly-created project. */
  addProject: (p: Project) => void;
  /** Optimistically update a project in-place (rename, archive, restore). */
  updateProject: (p: Project) => void;
}

export const useProjectsStore = create<ProjectsStore>((set) => ({
  projects: [],
  loading: false,
  error: null,

  load: async () => {
    const asked = askProjects();
    set({ loading: true, error: null });
    try {
      const { projects } = await api.listProjects();
      showProjects(asked, () => projects);
      set({ loading: false });
    } catch (e) {
      // A newer answer is already shown: this failure is old news.
      set(asked < shown ? { loading: false } : { loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },

  refresh: async () => {
    const asked = askProjects();
    let read: Project[];
    try { ({ projects: read } = await readProjects()); } catch { return false; }
    // The board keeps the active projects only, other pages the whole list: the held list keeps its own scope.
    showProjects(asked, (held) => {
      const unfiled = held.some((p) => p.id === 'default');
      const archived = held.some((p) => p.status === 'archived');
      return read.filter((p) => (unfiled || p.id !== 'default') && (archived || p.status !== 'archived'));
    });
    return undefined;
  },

  addProject: (p) => {
    readProjects.forget();
    set((s) => ({ projects: [p, ...s.projects.filter((x) => x.id !== p.id)] }));
  },

  updateProject: (p) => {
    readProjects.forget();
    set((s) => ({ projects: s.projects.map((x) => (x.id === p.id ? p : x)) }));
  },
}));
