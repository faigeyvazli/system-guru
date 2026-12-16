import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAnswers, QUIZ_EVENT, quizOf, readQuiz, saveAnswer, scoreOf, scoreWords } from '@/lib/quiz';

const KEY = 'system-guru:quiz:v1';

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
  win.addEventListener(QUIZ_EVENT, () => events++);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', win);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('quiz store', () => {
  it('is empty with nothing saved', () => {
    expect(readQuiz()).toEqual({});
  });

  it('saves answers per lesson and step, the latest one winning', () => {
    saveAnswer('postgres/wal', 2, false);
    saveAnswer('postgres/wal', 5, true);
    saveAnswer('postgres/wal', 2, true);
    expect(readQuiz()).toEqual({ 'postgres/wal': { '2': true, '5': true } });
    expect(events).toBe(3);
  });

  it('scores only the steps that ask now', () => {
    saveAnswer('postgres/wal', 2, true);
    saveAnswer('postgres/wal', 5, false);
    saveAnswer('postgres/wal', 7, true); // a question since removed from the lesson
    expect(scoreOf(readQuiz(), 'postgres/wal', [2, 5, 6])).toEqual({ right: 1, answered: 2, questions: 3 });
    expect(scoreOf(readQuiz(), 'postgres/toast', [1, 4])).toEqual({ right: 0, answered: 0, questions: 2 });
  });

  it('clears one lesson, or every lesson of a course', () => {
    saveAnswer('postgres/wal', 2, true);
    saveAnswer('postgres/toast', 1, true);
    saveAnswer('redis/expiry', 3, true);
    clearAnswers('postgres/wal');
    expect(Object.keys(readQuiz())).toEqual(['postgres/toast', 'redis/expiry']);
    clearAnswers('postgres/');
    expect(Object.keys(readQuiz())).toEqual(['redis/expiry']);
  });

  it('ignores data that is not its own', () => {
    storage.setItem(KEY, JSON.stringify({ a: { '1': true, x: true, '2': 'yes' }, b: [true], c: null }));
    expect(readQuiz()).toEqual({ a: { '1': true } });
    storage.setItem(KEY, '{not json');
    expect(readQuiz()).toEqual({});
  });

  it('survives storage that throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readQuiz()).toEqual({});
    expect(() => saveAnswer('postgres/wal', 1, true)).not.toThrow();
  });

  it('words a score for the finish panel, and short and spoken for a course row', () => {
    expect(scoreWords({ right: 1, answered: 1, questions: 2 })).toEqual({
      full: '1 of 2 right · 1 skipped',
      short: '1/2 right',
      spoken: '1 of 2 questions right',
    });
    expect(scoreWords({ right: 2, answered: 2, questions: 2 }).full).toBe('2 of 2 right');
  });

  it('reads the key and question steps from an element', () => {
    const el = (dataset: Record<string, string>) => ({ dataset }) as unknown as HTMLElement;
    expect(quizOf(el({ quiz: 'postgres/wal', questions: '[2,4]' }))).toEqual({ key: 'postgres/wal', steps: [2, 4] });
    expect(quizOf(el({ quizItem: 'redis/ttl', questions: '[1]' }))).toEqual({ key: 'redis/ttl', steps: [1] });
    expect(quizOf(el({ quiz: 'a', questions: '{oops' }))).toEqual({ key: 'a', steps: [] });
    expect(quizOf(el({}))).toEqual({ key: '', steps: [] });
  });
});
