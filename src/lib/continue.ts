import { type ProgressStore, watchProgress } from './progress';

export interface OrderEntry {
  /** Progress key, "<course>/<slug>". */
  key: string;
  /** The lesson page. */
  href: string;
  /** 1-based lesson number within its course. */
  n: number;
  /** Short course name, shown by the home page's continue card. */
  course?: string;
  /** Shown by the home page's continue card; ignored by pickContinue. */
  title?: string;
  /** Number of steps in the lesson. */
  total?: number;
}

/**
 * The lesson a "Continue" button should open, from `order` (one course on a course or lesson page, every course
 * elsewhere): the unfinished lesson opened most recently, else the first
 * unfinished one. Saved lessons that are not in `order` (removed or renamed) are ignored. Undefined when no
 * lesson in `order` is saved or every one is done (the button keeps its default).
 */
export function pickContinue<T extends OrderEntry>(order: T[], store: ProgressStore): T | undefined {
  if (!order.some((l) => store[l.key])) return undefined;
  const open = order.filter((l) => !store[l.key]?.done);
  const started = open.filter((l) => store[l.key]).sort((a, b) => store[b.key].at - store[a.key].at);
  return started[0] ?? open[0];
}

/**
 * The words on a Start or Continue link: the verb, the course ("Continue Messaging") and the lesson ("Lesson 19"),
 * which narrow headers drop. Without a course name, the lesson stands in for the course and the detail is empty.
 */
export function continueLabel(verb: 'Start' | 'Continue', entry: Pick<OrderEntry, 'course' | 'n'>) {
  return entry.course
    ? { verb, course: entry.course, detail: `Lesson ${entry.n}` }
    : { verb, course: `lesson ${entry.n}`, detail: '' };
}

type Part = 'verb' | 'course' | 'detail';
const PARTS: Part[] = ['verb', 'course', 'detail'];

/**
 * Point every [data-continue] link at pickContinue's lesson, and keep it current as progress changes. The link's
 * [data-continue-verb], [data-continue-course] and [data-continue-detail] (ContinueWords.astro) get continueLabel's
 * words; with nothing to continue, the link keeps the Start words it was built with.
 */
export function mountContinueButtons(order: OrderEntry[]) {
  const buttons = [...document.querySelectorAll<HTMLAnchorElement>('[data-continue]')].map((a) => ({
    a,
    href: a.getAttribute('href') ?? '/',
    parts: PARTS.flatMap((part) => {
      const el = a.querySelector<HTMLElement>(`[data-continue-${part}]`);
      return el ? [{ part, el, text: el.textContent ?? '' }] : [];
    }),
  }));
  if (!buttons.length || !order.length) return;
  watchProgress((store) => {
    const target = pickContinue(order, store);
    const words = target && continueLabel('Continue', target);
    for (const b of buttons) {
      b.a.href = target ? target.href : b.href;
      for (const p of b.parts) p.el.textContent = words ? words[p.part] : p.text;
    }
  });
}
