import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProgress, lessonProgress, PROGRESS_EVENT, readProgress, saveStep } from '@/lib/progress';

const KEY = 'postgres-guru:progress:v1';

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
    saveStep('wal', 3, 8);
    clearProgress();
    expect(readProgress()).toEqual({});
    expect(events).toBe(2);
  });
});
