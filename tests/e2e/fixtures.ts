import type { Page } from '@playwright/test';

/** Save reading progress before the page loads. Entries: slug → { step (0-based), total, done }. */
export async function seedProgress(
  page: Page,
  entries: Record<string, { step: number; total: number; done?: boolean }>,
) {
  const store = Object.fromEntries(
    Object.entries(entries).map(([slug, e], i) => [
      slug,
      { step: e.step, max: e.step, total: e.total, done: e.done ?? false, at: 1000 + i },
    ]),
  );
  await page.addInitScript((s) => localStorage.setItem('postgres-guru:progress:v1', s), JSON.stringify(store));
}
