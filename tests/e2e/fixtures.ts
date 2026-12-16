import type { Page } from '@playwright/test';

type Entries = Record<string, { step: number; total: number; done?: boolean }>;

const store = (entries: Entries, prefix: string) =>
  Object.fromEntries(
    Object.entries(entries).map(([key, e], i) => [
      prefix + key,
      { step: e.step, max: e.step, total: e.total, done: e.done ?? false, at: 1000 + i },
    ]),
  );

/**
 * Save reading progress before the page loads. Entries: key → { step (0-based), total, done }. A bare slug is a
 * PostgreSQL lesson; "<course>/<slug>" names any course.
 */
export async function seedProgress(page: Page, entries: Entries) {
  const withCourse = Object.fromEntries(
    Object.entries(entries).map(([k, e]) => [k.includes('/') ? k : `postgres/${k}`, e]),
  );
  await page.addInitScript(
    (s) => localStorage.setItem('system-guru:progress:v2', s),
    JSON.stringify(store(withCourse, '')),
  );
}

/** Save progress the way Postgres Guru did (bare slugs, the old key), to check that it is moved over. */
export async function seedLegacyProgress(page: Page, entries: Entries) {
  await page.addInitScript(
    (s) => {
      // Only before the first load: the site moves it, and a reload must not bring it back.
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('postgres-guru:progress:v1', s);
        sessionStorage.setItem('seeded', '1');
      }
    },
    JSON.stringify(store(entries, '')),
  );
}

/** Save question answers before the page loads: "<course>/<slug>" → step index → right. */
export async function seedAnswers(page: Page, answers: Record<string, Record<number, boolean>>) {
  await page.addInitScript((s) => localStorage.setItem('system-guru:quiz:v1', s), JSON.stringify(answers));
}
