/**
 * Reading progress, kept in localStorage on the reader's device. Nothing leaves the browser.
 *
 * One entry per lesson slug: the step last shown (to resume), the furthest step reached, the step
 * count when it was saved, and whether the lesson is done. A lesson is done once its last step has
 * been shown; it stays done after that. Every write dispatches PROGRESS_EVENT on window so open
 * pages can update, and the storage event covers other tabs.
 */

const KEY = 'postgres-guru:progress:v1';
export const PROGRESS_EVENT = 'postgres-guru:progress';

export interface LessonProgress {
  /** 0-based step shown last. */
  step: number;
  /** 0-based furthest step reached. */
  max: number;
  /** Number of steps when this was saved. */
  total: number;
  done: boolean;
  /** Last update, ms since epoch. */
  at: number;
}

export type ProgressStore = Record<string, LessonProgress>;

/** A saved entry that can be a position in a lesson: finite numbers, at least one step, step inside it. */
const isEntry = (v: unknown): v is LessonProgress => {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  if (!['step', 'max', 'total', 'at'].every((k) => Number.isFinite(e[k])) || typeof e.done !== 'boolean') return false;
  const { step, max, total } = e as unknown as LessonProgress;
  return total > 0 && step >= 0 && max >= 0 && step < total;
};

/** All saved progress. Empty when storage is unavailable (private mode, blocked) or the data is not ours. */
export function readProgress(): ProgressStore {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ProgressStore = {};
    for (const [slug, entry] of Object.entries(parsed)) if (isEntry(entry)) out[slug] = entry;
    return out;
  } catch {
    return {};
  }
}

function writeProgress(store: ProgressStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: progress just is not kept.
  }
  window.dispatchEvent(new CustomEvent(PROGRESS_EVENT));
}

export const lessonProgress = (slug: string): LessonProgress | undefined => readProgress()[slug];

/** Record that step `step` (0-based) of `total` is on screen. Reaching the last step marks the lesson done. */
export function saveStep(slug: string, step: number, total: number) {
  const store = readProgress();
  const prev = store[slug];
  const done = (prev?.done ?? false) || step >= total - 1;
  const max = Math.max(prev?.max ?? 0, step);
  if (prev && prev.step === step && prev.max === max && prev.done === done && prev.total === total) return;
  store[slug] = { step, max, total, done, at: Date.now() };
  writeProgress(store);
}

/** Forget everything. */
export function clearProgress() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
  window.dispatchEvent(new CustomEvent(PROGRESS_EVENT));
}

/** Call `fn` now and whenever progress changes, in this tab or another one. */
export function watchProgress(fn: (store: ProgressStore) => void) {
  const run = () => fn(readProgress());
  run();
  window.addEventListener(PROGRESS_EVENT, run);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) run();
  });
}
