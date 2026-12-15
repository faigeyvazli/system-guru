import { lessonStatus } from './course';
import { watchProgress } from './progress';

/**
 * Keep progress marks inside `root` current:
 * - [data-progress-item=slug] gets data-status = started | done;
 * - its [data-progress-label] reads "Done", "Step n of m", or its data-default;
 * - [data-module-done='["slug",…]'] reads "· n of m done" and hides at 0.
 * Used by the lessons page, the course drawer and the home module grid.
 */
export function mountProgressMarks(root: ParentNode = document) {
  const items = [...root.querySelectorAll<HTMLElement>('[data-progress-item]')];
  const modules = [...root.querySelectorAll<HTMLElement>('[data-module-done]')];
  if (!items.length && !modules.length) return;
  watchProgress((store) => {
    for (const item of items) {
      const p = store[item.dataset.progressItem ?? ''];
      const status = lessonStatus(p);
      if (status === 'new') delete item.dataset.status;
      else item.dataset.status = status;
      const label = item.querySelector<HTMLElement>('[data-progress-label]');
      if (label)
        label.textContent = p?.done ? 'Done' : p ? `Step ${p.step + 1} of ${p.total}` : (label.dataset.default ?? '');
    }
    for (const m of modules) {
      const slugs: string[] = JSON.parse(m.dataset.moduleDone ?? '[]');
      const done = slugs.filter((s) => store[s]?.done).length;
      m.hidden = done === 0;
      m.textContent = `· ${done} of ${slugs.length} done`;
    }
  });
}
