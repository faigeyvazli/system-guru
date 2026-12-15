import { defineConfig } from '@playwright/test';

/** Runs against the built site (`astro preview` on 4322) so the dev server on 4321 can keep running. */
export default defineConfig({
  testDir: 'tests/e2e',
  // Baselines were rendered on macOS with Playwright's Chromium; a Linux CI run needs its own.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  // Tight on purpose: the same machine and the same Chromium render pixel-identically, and Phase 1
  // refactors colours, so a small hex change must fail.
  expect: { toHaveScreenshot: { maxDiffPixels: 50, threshold: 0.05, animations: 'disabled' } },
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4322',
    browserName: 'chromium',
    // No autoplay and zero-length stage tweens: screenshots are deterministic.
    reducedMotion: 'reduce',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' } },
    {
      name: 'mobile',
      use: { viewport: { width: 375, height: 812 }, hasTouch: true, colorScheme: 'dark' },
      testIgnore: /stage\.spec\.ts/,
    },
    { name: 'desktop-light', use: { viewport: { width: 1440, height: 900 }, colorScheme: 'light' } },
    {
      name: 'mobile-light',
      use: { viewport: { width: 375, height: 812 }, hasTouch: true, colorScheme: 'light' },
      testIgnore: /stage\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'npm run build && npx astro preview --port 4322 --ignore-lock',
    url: 'http://localhost:4322',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
