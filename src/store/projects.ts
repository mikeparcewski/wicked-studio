import { create } from 'zustand';
import { api } from '../api/client.js';
import { sharedRead } from '../api/sharedRead.js';
import type { Project } from '../api/types.js';

/** The project list, one request for the readers that ask together (the store and the board after a reconnect). */
export const readProjects = sharedRead(() => api.listProjects());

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
    set({ loading: true, error: null });
    try {
      const { projects } = await api.listProjects();
      set({ projects, loading: false });
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },

  refresh: async () => {
    let read: Project[];
    try { ({ projects: read } = await readProjects()); } catch { return false; }
    // The board keeps the active projects only, other pages the whole list: the held list keeps its own scope.
    set((s) => {
      const unfiled = s.projects.some((p) => p.id === 'default');
      const archived = s.projects.some((p) => p.status === 'archived');
      return { projects: read.filter((p) => (unfiled || p.id !== 'default') && (archived || p.status !== 'archived')) };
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
