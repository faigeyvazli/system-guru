import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProgress, lessonProgress, markDone, PROGRESS_EVENT, readProgress, saveStep } from '@/lib/progress';

const KEY = 'system-guru:progress:v2';
const LEGACY_KEY = 'postgres-guru:progress:v1';

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

let storage: ReturnType<typeof fakeStorage>;
let events: number;

beforeEach(() => {
  storage = fakeStorage();
  events = 0;
  const win = new EventTarget();
  win.addEventListener(PROGRESS_EVENT, () => events++);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', win);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('progress', () => {
  it('is empty with nothing saved', () => {
    expect(readProgress()).toEqual({});
  });

  it('saves the step, the furthest step and the total', () => {
    saveStep('wal', 2, 8);
    expect(lessonProgress('wal')).toMatchObject({ step: 2, max: 2, total: 8, done: false });
    expect(events).toBe(1);
  });

  it('keeps the furthest step when going back', () => {
    saveStep('wal', 5, 8);
    saveStep('wal', 1, 8);
    expect(lessonProgress('wal')).toMatchObject({ step: 1, max: 5 });
  });

  it('marks a lesson done on its last step, and it stays done', () => {
    saveStep('wal', 7, 8);
    saveStep('wal', 0, 8);
    expect(lessonProgress('wal')?.done).toBe(true);
  });

  it('does not write when nothing changed', () => {
    saveStep('wal', 3, 8);
    saveStep('wal', 3, 8);
    expect(events).toBe(1);
  });

  it('drops entries that are not ours', () => {
    storage.setItem(KEY, JSON.stringify({ ok: { step: 1, max: 1, total: 6, done: false, at: 1 }, bad: { step: 'x' } }));
    expect(Object.keys(readProgress())).toEqual(['ok']);
  });

  it('drops entries whose numbers cannot be a lesson position', () => {
    const ok = { step: 1, max: 1, total: 6, done: false, at: 1 };
    storage.setItem(
      KEY,
      JSON.stringify({
        ok,
        last: { ...ok, step: 5, max: 5 },
        noSteps: { ...ok, step: 0, max: 0, total: 0 },
        negativeStep: { ...ok, step: -1 },
        negativeMax: { ...ok, max: -1 },
        pastTheEnd: { ...ok, step: 6 },
      }),
    );
    expect(Object.keys(readProgress())).toEqual(['ok', 'last']);
  });

  it('survives corrupt JSON', () => {
    storage.setItem(KEY, '{not json');
    expect(readProgress()).toEqual({});
  });

  it('clears everything', () => {
    saveStep('postgres/wal', 3, 8);
    clearProgress();
    expect(readProgress()).toEqual({});
    expect(events).toBe(2);
  });

  it('clears one course only', () => {
    saveStep('postgres/wal', 3, 8);
    saveStep('messaging/pub-sub', 1, 8);
    clearProgress('postgres/');
    expect(Object.keys(readProgress())).toEqual(['messaging/pub-sub']);
  });

  it('moves Postgres Guru progress under the postgres course, once', () => {
    const ok = { step: 1, max: 1, total: 6, done: false, at: 1 };
    storage.setItem(LEGACY_KEY, JSON.stringify({ wal: ok, bad: { step: 'x' } }));
    expect(readProgress()).toEqual({ 'postgres/wal': ok });
    expect(storage.data.has(LEGACY_KEY)).toBe(false);
    expect(JSON.parse(storage.data.get(KEY) ?? '{}')).toEqual({ 'postgres/wal': ok });
  });

  it('prefers current progress over an old store', () => {
    saveStep('postgres/toast', 2, 8);
    storage.setItem(LEGACY_KEY, JSON.stringify({ wal: { step: 1, max: 1, total: 6, done: false, at: 1 } }));
    expect(Object.keys(readProgress())).toEqual(['postgres/toast']);
  });

  it('starts fresh from an unreadable old store', () => {
    storage.setItem(LEGACY_KEY, '{not json');
    expect(readProgress()).toEqual({});
    expect(storage.data.has(LEGACY_KEY)).toBe(false);
  });

  it('marks unopened lessons done in one write, and undo forgets them again', () => {
    markDone(
      [
        { key: 'postgres/wal', total: 8 },
        { key: 'postgres/toast', total: 9 },
      ],
      true,
    );
    expect(events).toBe(1);
    expect(lessonProgress('postgres/wal')).toMatchObject({ done: true, total: 8, marked: true });
    markDone([{ key: 'postgres/wal', total: 8 }], false);
    expect(lessonProgress('postgres/wal')).toBeUndefined();
    expect(lessonProgress('postgres/toast')?.done).toBe(true);
  });

  it('keeps the place of a lesson you read when you mark it and undo it', () => {
    saveStep('postgres/wal', 3, 8);
    markDone([{ key: 'postgres/wal', total: 8 }], true);
    expect(lessonProgress('postgres/wal')).toMatchObject({ step: 3, max: 3, done: true });
    markDone([{ key: 'postgres/wal', total: 8 }], false);
    expect(lessonProgress('postgres/wal')).toMatchObject({ step: 3, max: 3, done: false });
  });

  it('does not write when nothing changes, and reading a marked lesson makes it a read one', () => {
    markDone([{ key: 'postgres/wal', total: 8 }], false);
    expect(events).toBe(0);
    markDone([{ key: 'postgres/wal', total: 8 }], true);
    markDone([{ key: 'postgres/wal', total: 8 }], true);
    expect(events).toBe(1);
    saveStep('postgres/wal', 2, 8);
    expect(lessonProgress('postgres/wal')).toMatchObject({ step: 2, done: true });
    expect(lessonProgress('postgres/wal')?.marked).toBeUndefined();
    markDone([{ key: 'postgres/wal', total: 8 }], false);
    expect(lessonProgress('postgres/wal')).toMatchObject({ step: 2, done: false });
  });
});
