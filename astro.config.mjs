// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Self-hosted at build time. The Google provider downloads the same variable files fonts.googleapis.com
// served before, so text renders pixel-identically. Weight 700 is not requested: flat stage labels ask
// for it and the browser synthesizes it from 600, as it did with Google Fonts.
// optimizedFallbacks is off and the fallback stacks are the ones the site used before: Astro's generated
// metric-matched fallback ("<family> fallback: Courier New" / "Arial") sits right after the family, so
// glyphs outside the latin subset (the ← → keys, stage arrows, ≈) would render in Courier New or Arial
// instead of Menlo or the system font.
// SITE_URL and BASE_PATH are set by the GitHub Pages workflow (.github/workflows/pages.yml): the site is served
// from https://faigeyvazli.github.io/system-guru/. Locally and in tests both are unset, so it runs at /.
export default defineConfig({
  site: process.env.SITE_URL ?? 'https://system-guru.example',
  base: process.env.BASE_PATH ?? '/',
  output: 'static',
  integrations: [sitemap()],
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'IBM Plex Sans',
      cssVariable: '--font-sans',
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      optimizedFallbacks: false,
    },
    {
      provider: fontProviders.google(),
      name: 'JetBrains Mono',
      cssVariable: '--font-mono',
      weights: [400, 500, 600],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-monospace', 'SF Mono', 'Menlo', 'monospace'],
      optimizedFallbacks: false,
    },
  ],
});
