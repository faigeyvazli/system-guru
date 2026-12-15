/** Colour maths for the palette tests: hex parsing, WCAG 2 contrast ratio, CIE76 ΔE in CIELAB (D65). */
export const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const lab = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
export const deltaE = (a: string, b: string) => {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/** Names of every `--name: light-dark(` declaration in a CSS file, parsed or not. */
export const themedTokenNames = (css: string) => [...css.matchAll(/(--[\w-]+)\s*:\s*light-dark\(/g)].map((m) => m[1]);

/**
 * Read `--name: light-dark(#light, #dark)` declarations from a CSS file.
 * Returns name → { light, dark }. A value that refers to another token (`var(--warn)`) is resolved
 * through the same map.
 */
export function readThemedTokens(css: string): Map<string, { light: string; dark: string }> {
  const out = new Map<string, { light: string; dark: string }>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)\s*;/g)) {
    out.set(m[1], { light: m[2], dark: m[3] });
  }
  const resolve = (v: string, theme: 'light' | 'dark'): string => {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref ? resolve(out.get(ref[1])?.[theme] ?? v, theme) : v;
  };
  for (const [k, v] of out) out.set(k, { light: resolve(v.light, 'light'), dark: resolve(v.dark, 'dark') });
  return out;
}
