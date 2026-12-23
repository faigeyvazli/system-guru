/**
 * The reader's own marks on interview situations, kept in localStorage on their device under a key of their own, so
 * resetting reading progress leaves them. One entry per situation, keyed "<course>/<slug>". Every write dispatches
 * PRACTICE_EVENT on window; the storage event covers other tabs.
 */
import { SITE } from '../site';

const KEY = `${SITE.storagePrefix}:practice:v1`;
export const PRACTICE_EVENT = `${SITE.storagePrefix}:practice`;

export type Mark = 'got' | 'again';
export type PracticeStore = Record<string, Mark>;
export const MARK_WORDS: Record<Mark | 'new', string> = { got: 'Got it', again: 'Review again', new: 'Not tried' };

/** Every saved mark. Empty when storage is unavailable or the data is not ours. */
export function readMarks(): PracticeStore {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, m]) => m === 'got' || m === 'again'));
  } catch {
    return {};
  }
}

/** Save a mark, or forget it with undefined. */
export function setMark(key: string, mark: Mark | undefined) {
  const store = readMarks();
  if (mark) store[key] = mark;
  else delete store[key];
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: marks just are not kept.
  }
  window.dispatchEvent(new CustomEvent(PRACTICE_EVENT));
}

export function markCounts(keys: string[], store: PracticeStore) {
  const got = keys.filter((k) => store[k] === 'got').length;
  const again = keys.filter((k) => store[k] === 'again').length;
  return { all: keys.length, got, again, new: keys.length - got - again };
}

/** "3 of 12 got it · 1 to review", or "Not started". */
export function markSummary(keys: string[], store: PracticeStore) {
  const c = markCounts(keys, store);
  if (!c.got && !c.again) return 'Not started';
  return `${c.got} of ${c.all} got it${c.again ? ` · ${c.again} to review` : ''}`;
}

/** Call `fn` now and whenever marks change, in this tab or another one. */
export function watchMarks(fn: (store: PracticeStore) => void) {
  const run = () => fn(readMarks());
  run();
  window.addEventListener(PRACTICE_EVENT, run);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) run();
  });
}
