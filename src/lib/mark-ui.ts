import { markDone, type MarkItem, watchProgress } from './progress';

/**
 * Every [data-mark] button on the page: a click marks its lessons done, or undoes that when all of them already are.
 * The button's text, name and data-state follow saved progress (in this tab and others), so a lesson's toggle, its
 * module's toggle and the rows around them always agree.
 *
 *   data-mark='[{"key":"postgres/wal","total":8}]'   the lessons
 *   data-off / data-on                                the visible text in each state (kept in [data-mark-label])
 *   data-aria-off / data-aria-on                      the name, when it differs from the text (icon buttons)
 *   data-said-off / data-said-on                      what the polite status line says after a click
 */
export function mountMarkToggles(root: ParentNode = document) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-mark]:not([data-mark-ready])')];
  if (!buttons.length) return;
  const status = document.getElementById('mark-status');
  for (const b of buttons) {
    b.dataset.markReady = '';
    const items: MarkItem[] = JSON.parse(b.dataset.mark ?? '[]');
    b.addEventListener('click', () => {
      const on = b.dataset.state === 'on';
      markDone(items, !on);
      if (status) status.textContent = (on ? b.dataset.saidOff : b.dataset.saidOn) ?? '';
    });
  }
  watchProgress((store) => {
    for (const b of buttons) {
      const items: MarkItem[] = JSON.parse(b.dataset.mark ?? '[]');
      const on = items.length > 0 && items.every((i) => store[i.key]?.done);
      b.dataset.state = on ? 'on' : 'off';
      const label = b.querySelector<HTMLElement>('[data-mark-label]');
      const text = on ? b.dataset.on : b.dataset.off;
      if (label && text) label.textContent = text;
      const name = on ? b.dataset.ariaOn : b.dataset.ariaOff;
      if (name) b.setAttribute('aria-label', name);
    }
  });
}
