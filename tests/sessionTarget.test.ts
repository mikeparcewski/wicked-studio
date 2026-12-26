import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { conversationPath, readingPath } from '../src/board/sessionModel.js';
import { legacyDeskTarget } from '../src/board/navModel.js';
import { parseRoute } from '../src/hooks/useRoute.js';
import { makeView } from './factories.js';
import { jobDestination, plainSession, useSessionTarget } from '../src/hooks/useSessionTarget.js';

const at = (path: string) => {
  const u = new URL(path, 'http://localhost');
  return { ...parseRoute(u.pathname), search: u.search };
};
afterEach(() => { vi.restoreAllMocks(); });

describe('one primary reading destination', () => {
  it('carries the named job into its own chat without swallowing deep links', () => {
    const runs = [makeView({ id: 'r1', chat_id: 'a' }), makeView({ id: 'r2', chat_id: 'a' }), makeView({ id: 'standalone' })];
    const target = jobDestination(at('/s/run%3Ar1'), runs);
    expect(target).toEqual({ conversation: 'a', job: 'r1' });
    expect(conversationPath(target!)).toBe('/?workspace=chat&conversation=a&job=r1');
    expect(conversationPath({ draft: 'fresh', job: 'r1' })).toBe('/?workspace=chat&draft=fresh');
    for (const path of ['/s/a', '/s/run%3Astandalone', '/s/run%3Ax', '/s/run%3Ar1?jump=2', '/s/run%3Ar1/a/key']) {
      expect(jobDestination(at(path), runs)).toBeNull();
    }
    expect(jobDestination({ ...at('/s/run%3Ar1'), hash: '#gate' }, runs)).toBeNull();
  });
  it('routes known chat destinations directly, even when their history is closed', () => {
    expect(readingPath('one/two')).toBe('/?workspace=chat&conversation=one%2Ftwo');
    expect(readingPath('one/two', 'r1')).toBe('/?workspace=chat&conversation=one%2Ftwo&job=r1');
    expect(readingPath('run:one')).toBe('/s/run%3Aone');
    expect(conversationPath({ conversation: 'a', project: 'default' })).toBe(readingPath('a'));
    expect(plainSession(at('/s/one?project=stale'), '')).toBe('one');
  });
  it('preserves job-only links and precise targets', () => {
    for (const url of ['/s/run%3Ax', '/s/a/a/a-key', '/s/a?jump=5', '/s/a?jumpRun=r', '/s/a?size=full&v=2',
      '/s/a?publish=r1&target=x', '/s/a?source=bookmark&jump=5', '/jobs', '/projects/s']) {
      expect(plainSession(at(url), ''), url).toBeNull();
    }
    for (const hash of ['#gate', '#governance', '#deliver']) expect(plainSession(at('/s/a'), hash)).toBeNull();
  });
  it('opens the chat from an ordinary link, whatever else its address carries', () => {
    for (const url of ['/s/a?source=bookmark', '/s/a?utm_source=mail&other=future', '/s/a?project=p&source=x']) {
      expect(plainSession(at(url), ''), url).toBe('a');
    }
    for (const hash of ['#', '#top', '#turn-1']) expect(plainSession(at('/s/a'), hash), hash).toBe('a');
    const runs = [makeView({ id: 'r1', chat_id: 'a' })];
    expect(jobDestination({ ...at('/s/run%3Ar1?source=bookmark'), hash: '#top' }, runs)).toEqual({ conversation: 'a', job: 'r1' });
  });
  it('waits until Crew has said what it serves, then opens the chat for every plain chat address', () => {
    const read = vi.spyOn(api, 'getChatMessages');
    const view = renderHook(({ path, ready }) => useSessionTarget(at(path), ready), {
      initialProps: { path: '/s/a', ready: false },
    });
    expect(view.result.current).toBe('checking');
    view.rerender({ path: '/s/a', ready: true });
    expect(view.result.current).toBe('redirect');
    view.rerender({ path: '/s/b?project=p', ready: true });
    expect(view.result.current).toBe('redirect');
    // A chat whose record is gone still opens the chat: there is no other screen to fall back to.
    expect(read).not.toHaveBeenCalled();
    view.unmount();
  });
  it('never holds or moves a job, a gate, a version or a file', () => {
    for (const path of ['/s/run%3Ar1', '/s/a/a/key', '/s/a?jump=5', '/jobs']) {
      const view = renderHook(() => useSessionTarget(at(path), false));
      expect(view.result.current, path).toBe('detail');
      view.unmount();
    }
    const gate = renderHook(() => useSessionTarget({ ...at('/s/a'), hash: '#gate' }, true));
    expect(gate.result.current).toBe('detail');
  });
  it('keeps the intent of old workspace links', () => {
    expect(legacyDeskTarget('?tab=work', true)).toBe('/?workspace=desk');
    expect(legacyDeskTarget('?tab=projects', true)).toBe('/projects');
    expect(legacyDeskTarget('?tab=needs', true)).toBe('/needs');
    expect(legacyDeskTarget('?tab=report&focus=spend', true)).toBe('/report?focus=spend');
  });
});
