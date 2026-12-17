import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allLessons } from '@/courses';
import { KIND_LABEL } from '@/lib/iso/labels';
import { THEME_COLOR } from '@/lib/theme';
import { contrast, deltaE, readThemedTokens, themedTokenNames } from './color';

/** Every published lesson of every course. */
const lessons = allLessons().map((e) => e.lesson);

const css = ['tokens.css', 'iso.css'].map((f) =>
  readFileSync(new URL(`../../src/styles/${f}`, import.meta.url), 'utf8'),
);
const all = new Map(css.flatMap((c) => [...readThemedTokens(c)]));
const declared = css.flatMap(themedTokenNames);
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
  // Single-row floors print tile numbers on the slab's front face.
  ['--stage-slot', '--stage-slab-left'],
];
// expiring shares live's colours on purpose (it adds a dashed outline), so it is not a colour of its own.
const KINDS = Object.keys(KIND_LABEL).filter((k) => k !== 'expiring');

/** Themed tokens that are not hex by design, so the parser skips them. Each must still exist. */
const NOT_HEX = ['--stage-block-edge'];

describe('the palette parser', () => {
  it('parsed every light-dark() token to a hex pair, except the listed non-hex ones', () => {
    for (const name of NOT_HEX) expect(declared, `${name} is listed in NOT_HEX but not declared`).toContain(name);
    const missed = declared.filter((n) => !NOT_HEX.includes(n) && !all.has(n));
    expect(missed, 'light-dark() tokens the parser did not read').toEqual([]);
    const notHex = [...all].filter(([, v]) => !/^#[0-9a-f]{6}$/i.test(v.light) || !/^#[0-9a-f]{6}$/i.test(v.dark));
    expect(
      notHex.map(([n]) => n),
      'parsed tokens that are not #rrggbb in both themes',
    ).toEqual([]);
  });

  it.each(themes)('the %s theme-color meta matches --bg', (theme) => {
    expect(THEME_COLOR[theme]).toBe(get('--bg', theme));
  });
});

describe('course kinds', () => {
  // The map colours each course like its header cube: the kind tokens copy the brand tokens, and must not drift.
  const COURSES = ['postgres', 'messaging', 'redis', 'kubernetes', 'observability'];
  it.each(COURSES.flatMap((c) => ['top', 'left', 'right'].map((face) => [c, face])))(
    '--kind-course-%s-%s matches the brand colour',
    (course, face) => {
      for (const theme of themes)
        expect(get(`--kind-course-${course}-${face}`, theme)).toBe(get(`--brand-${course}-${face}`, theme));
    },
  );
});

describe.each(themes)('%s theme', (theme) => {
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
    const steps = [...l.scene.steps, ...Object.values(l.scene.whatIf?.steps ?? {})];
    const kinds = [...new Set(steps.flatMap((s) => s.blocks.map((b) => b.kind)))]
      .filter((k) => k !== 'expiring')
      .sort();
    for (let i = 0; i < kinds.length; i++)
      for (let j = i + 1; j < kinds.length; j++) pairs.add(`${kinds[i]}|${kinds[j]}`);
  }
  // The progress map draws all five course kinds and neutral in one scene.
  const mapKinds = [
    'course-postgres',
    'course-messaging',
    'course-redis',
    'course-kubernetes',
    'course-observability',
    'neutral',
  ].sort();
  for (let i = 0; i < mapKinds.length; i++)
    for (let j = i + 1; j < mapKinds.length; j++) pairs.add(`${mapKinds[i]}|${mapKinds[j]}`);
  it.each([...pairs].map((p) => p.split('|')))('%s and %s look different (ΔE ≥ 15)', (a, b) => {
    expect(deltaE(get(`--kind-${a}-top`, theme), get(`--kind-${b}-top`, theme))).toBeGreaterThanOrEqual(15);
  });
});
