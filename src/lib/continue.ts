import { type ProgressStore, watchProgress } from './progress';

export interface OrderEntry {
  slug: string;
  /** 1-based lesson number across the course. */
  n: number;
  /** Shown by the home page's continue card; ignored by pickContinue. */
  title?: string;
  /** Number of steps in the lesson. */
  total?: number;
}

/**
 * The lesson a "Continue" button should open: the unfinished lesson opened most recently, else the first
 * unfinished one. Saved lessons that are not in `order` (removed or renamed) are ignored. Undefined when no
 * lesson in `order` is saved or every one is done (the button keeps its default).
 */
export function pickContinue(order: OrderEntry[], store: ProgressStore): OrderEntry | undefined {
  if (!order.some((l) => store[l.slug])) return undefined;
  const open = order.filter((l) => !store[l.slug]?.done);
  const started = open.filter((l) => store[l.slug]).sort((a, b) => store[b.slug].at - store[a.slug].at);
  return started[0] ?? open[0];
}

/** Point every [data-continue] link at pickContinue's lesson, and keep it current as progress changes. */
export function mountContinueButtons(order: OrderEntry[]) {
  const buttons = [...document.querySelectorAll<HTMLAnchorElement>('[data-continue]')].map((a) => {
    const label = a.querySelector<HTMLElement>('[data-continue-label]') ?? a;
    return { a, label, href: a.getAttribute('href') ?? '/', text: label.textContent ?? '' };
  });
  if (!buttons.length || !order.length) return;
  watchProgress((store) => {
    const target = pickContinue(order, store);
    for (const b of buttons) {
      b.a.href = target ? `/lessons/${target.slug}/` : b.href;
      b.label.textContent = target ? `Continue lesson ${target.n}` : b.text;
    }
  });
}
