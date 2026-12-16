/**
 * Answers to lesson questions, kept in localStorage on the reader's device beside reading progress (../progress),
 * which this module never touches. One entry per lesson, keyed "<course>/<slug>": step index (as a string) → right
 * or wrong, the latest answer only. Every write dispatches QUIZ_EVENT on window; the storage event covers other tabs.
 */
import { SITE } from '../site';

const KEY = `${SITE.storagePrefix}:quiz:v1`;
export const QUIZ_EVENT = `${SITE.storagePrefix}:quiz`;

export type QuizStore = Record<string, Record<string, boolean>>;

export interface Score {
  right: number;
  answered: number;
  questions: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const parse = (raw: string): QuizStore => {
  const parsed: unknown = JSON.parse(raw);
  if (!isObject(parsed)) return {};
  const out: QuizStore = {};
  for (const [key, answers] of Object.entries(parsed)) {
    if (!isObject(answers)) continue;
    const kept = Object.fromEntries(
      Object.entries(answers).filter(([step, right]) => /^\d+$/.test(step) && typeof right === 'boolean'),
    ) as Record<string, boolean>;
    if (Object.keys(kept).length) out[key] = kept;
  }
  return out;
};

/** Every saved answer. Empty when storage is unavailable or the data is not ours. */
export function readQuiz(): QuizStore {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parse(raw) : {};
  } catch {
    return {};
  }
}

function write(store: QuizStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: answers just are not kept.
  }
  window.dispatchEvent(new CustomEvent(QUIZ_EVENT));
}

/** Record the reader's answer to the question before step `step` (0-based) of lesson `key`. */
export function saveAnswer(key: string, step: number, right: boolean) {
  const store = readQuiz();
  store[key] = { ...store[key], [String(step)]: right };
  write(store);
}

/** The lesson's score over the steps that ask now (`steps`, from questionSteps). */
export function scoreOf(store: QuizStore, key: string, steps: number[]): Score {
  const answers = store[key] ?? {};
  const given = steps.filter((s) => String(s) in answers);
  return { right: given.filter((s) => answers[String(s)]).length, answered: given.length, questions: steps.length };
}

/** The words for a score: `full` for the finish panel, `short` and `spoken` for a course row. */
export function scoreWords(s: Score) {
  const skipped = s.questions - s.answered;
  return {
    full: `${s.right} of ${s.questions} right${skipped ? ` · ${skipped} skipped` : ''}`,
    short: `${s.right}/${s.questions} right`,
    spoken: `${s.right} of ${s.questions} questions right`,
  };
}

/** The lesson key and question steps an element carries (data-quiz or data-quiz-item, and data-questions). Parse once. */
export function quizOf(el: HTMLElement): { key: string; steps: number[] } {
  let steps: number[] = [];
  try {
    const parsed: unknown = JSON.parse(el.dataset.questions ?? '[]');
    if (Array.isArray(parsed)) steps = parsed.filter((n): n is number => Number.isInteger(n));
  } catch {
    // No usable list: the element asks nothing.
  }
  return { key: el.dataset.quiz ?? el.dataset.quizItem ?? '', steps };
}

/** Forget one lesson's answers ("postgres/wal") or a whole course's ("postgres/", ending in a slash). */
export function clearAnswers(prefix: string) {
  const store = readQuiz();
  const gone = (k: string) => k === prefix || (prefix.endsWith('/') && k.startsWith(prefix));
  write(Object.fromEntries(Object.entries(store).filter(([k]) => !gone(k))));
}

/** Call `fn` now and whenever answers change, in this tab or another one. */
export function watchQuiz(fn: (store: QuizStore) => void) {
  const run = () => fn(readQuiz());
  run();
  window.addEventListener(QUIZ_EVENT, run);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) run();
  });
}
