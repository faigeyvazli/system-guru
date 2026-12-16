/**
 * Reading progress, kept in localStorage on the reader's device. Nothing leaves the browser.
 *
 * One entry per lesson, keyed "<course>/<slug>" (see progressKey in src/courses): the step last shown (to
 * resume), the furthest step reached, the step count when it was saved, and whether the lesson is done. A
 * lesson is done once its last step has been shown; it stays done after that. Every write dispatches
 * PROGRESS_EVENT on window so open pages can update, and the storage event covers other tabs.
 */
import { SITE } from '../site';

const KEY = `${SITE.storagePrefix}:progress:v2`;
/** Postgres Guru's store: keyed by bare slug, every lesson a PostgreSQL one. Moved to KEY on first read. */
const LEGACY_KEY = `${SITE.legacyStoragePrefix}:progress:v1`;
export const PROGRESS_EVENT = `${SITE.storagePrefix}:progress`;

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
  /** Set when the reader marked the lesson done without opening it: undoing the mark forgets it again. */
  marked?: boolean;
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

const parseStore = (raw: string, prefix = ''): ProgressStore => {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: ProgressStore = {};
  for (const [key, entry] of Object.entries(parsed)) if (isEntry(entry)) out[prefix + key] = entry;
  return out;
};

/** Move Postgres Guru's progress to the current key, once. Returns what was moved, or undefined. */
function migrateLegacy(): string | undefined {
  const old = localStorage.getItem(LEGACY_KEY);
  if (!old) return undefined;
  let moved = '{}';
  try {
    moved = JSON.stringify(parseStore(old, 'postgres/'));
  } catch {
    // Unreadable old data: start fresh.
  }
  localStorage.setItem(KEY, moved);
  localStorage.removeItem(LEGACY_KEY);
  return moved;
}

/** All saved progress. Empty when storage is unavailable (private mode, blocked) or the data is not ours. */
export function readProgress(): ProgressStore {
  try {
    const raw = localStorage.getItem(KEY) ?? migrateLegacy();
    return raw ? parseStore(raw) : {};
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

export const lessonProgress = (key: string): LessonProgress | undefined => readProgress()[key];

/**
 * Record that step `step` (0-based) of `total` is on screen in the lesson saved under `key` ("<course>/<slug>").
 * Reaching the last step marks the lesson done.
 */
export function saveStep(key: string, step: number, total: number) {
  const store = readProgress();
  const prev = store[key];
  const done = (prev?.done ?? false) || step >= total - 1;
  const max = Math.max(prev?.max ?? 0, step);
  if (prev && prev.step === step && prev.max === max && prev.done === done && prev.total === total) return;
  store[key] = { step, max, total, done, at: Date.now() };
  writeProgress(store);
}

/** A lesson to mark: its progress key and its step count. */
export interface MarkItem {
  key: string;
  total: number;
}

/**
 * Mark lessons done by hand, or undo that. One write and one event for all of them (a whole module at once).
 * A lesson marked without being opened is forgotten again on undo; one the reader opened keeps its place.
 */
export function markDone(items: MarkItem[], done: boolean) {
  const store = readProgress();
  const at = Date.now();
  let changed = false;
  for (const { key, total } of items) {
    const prev = store[key];
    if (done) {
      if (prev?.done || total < 1) continue;
      store[key] = prev ? { ...prev, done: true, at } : { step: 0, max: 0, total, done: true, at, marked: true };
    } else {
      if (!prev?.done) continue;
      if (prev.marked) delete store[key];
      else store[key] = { ...prev, done: false, at };
    }
    changed = true;
  }
  if (changed) writeProgress(store);
}

/** Forget everything, or only the lessons whose keys start with `prefix` ("postgres/" for one course). */
export function clearProgress(prefix?: string) {
  try {
    if (prefix === undefined) localStorage.removeItem(KEY);
    else {
      const kept = Object.fromEntries(Object.entries(readProgress()).filter(([k]) => !k.startsWith(prefix)));
      localStorage.setItem(KEY, JSON.stringify(kept));
    }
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
