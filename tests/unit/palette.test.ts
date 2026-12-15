import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessons } from '@/lessons';
import { contrast, deltaE, readThemedTokens } from './color';

const tokens = readThemedTokens(readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8'));
const stage = readThemedTokens(readFileSync(new URL('../../src/styles/iso.css', import.meta.url), 'utf8'));
const all = new Map([...tokens, ...stage]);
const themes = ['light', 'dark'] as const;
const get = (name: string, theme: (typeof themes)[number]) => {
  const v = all.get(name)?.[theme];
  if (!v || !v.startsWith('#')) throw new Error(`${name} has no ${theme} hex value`);
  return v;
};

/** Text tokens and the surfaces they are drawn on. Each pair needs 4.5:1 (WCAG AA, normal text). */
const TEXT = [
  '--text',
  '--text-2',
  '--text-muted',
  '--accent',
  '--warn',
  '--danger',
  '--info',
  '--chunk',
  '--key',
  '--frozen',
];
const SURFACES = ['--bg', '--bg-raise', '--surface', '--surface-2'];
const PAIRS: [string, string][] = [
  ...TEXT.flatMap((t) => SURFACES.map((s) => [t, s] as [string, string])),
  ['--tok-str', '--code-bg'],
  ['--tok-com', '--code-bg'],
  ['--info', '--code-bg'],
  ['--warn', '--code-bg'],
  ['--accent-ink', '--accent'],
  ['--accent-ink', '--accent-hover'],
  ['--stage-floor-label', '--stage-slab-top'],
  ['--stage-slot', '--stage-slab-top'],
];
const KINDS = [
  'live',
  'new',
  'dead',
  'redirect',
  'frozen',
  'pointer',
  'header',
  'chunk',
  'future',
  'txn',
  'snapshot',
  'key',
  'neutral',
];

// Enabled in Task 4, once tokens.css and iso.css carry light-dark() values.
describe.skip.each(themes)('%s theme', (theme) => {
  it.each(PAIRS)('%s on %s reads at 4.5:1', (fg, bg) => {
    expect(contrast(get(fg, theme), get(bg, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it('control borders reach 3:1 on the page and on surfaces', () => {
    for (const bg of ['--bg', '--surface'])
      expect(contrast(get('--line-strong', theme), get(bg, theme))).toBeGreaterThanOrEqual(3);
  });

  it.each(KINDS)('a flat label on a %s block reads at 4.5:1', (kind) => {
    expect(contrast(get(`--kind-${kind}-on`, theme), get(`--kind-${kind}-top`, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(KINDS)('a %s block stands out from the floor', (kind) => {
    expect(deltaE(get(`--kind-${kind}-top`, theme), get('--stage-slab-top', theme))).toBeGreaterThanOrEqual(12);
  });

  // Two kinds drawn in the same lesson must not look alike. live and expiring share colours on
  // purpose (expiring adds a dashed outline), so expiring is not a colour of its own.
  const pairs = new Set<string>();
  for (const l of lessons) {
    const kinds = [...new Set(l.scene.steps.flatMap((s) => s.blocks.map((b) => b.kind)))]
      .filter((k) => k !== 'expiring')
      .sort();
    for (let i = 0; i < kinds.length; i++)
      for (let j = i + 1; j < kinds.length; j++) pairs.add(`${kinds[i]}|${kinds[j]}`);
  }
  it.each([...pairs].map((p) => p.split('|')))('%s and %s look different (ΔE ≥ 15)', (a, b) => {
    expect(deltaE(get(`--kind-${a}-top`, theme), get(`--kind-${b}-top`, theme))).toBeGreaterThanOrEqual(15);
  });
});
