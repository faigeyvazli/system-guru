import { describe, expect, it } from 'vitest';
import { heroScene } from '@/components/home/hero-scene';
import { lessons } from '@/lessons';
import { faceNumberMarks, floorsOf, project, solid, type ScreenPoint } from '@/lib/iso/stage';
import type { Scene } from '@/lib/iso/types';

/** Convex hull (monotone chain) of screen points. */
function hull(points: ScreenPoint[]): ScreenPoint[] {
  const s = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (pts: ScreenPoint[]) => {
    const out: ScreenPoint[] = [];
    for (const p of pts) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(s), ...half([...s].reverse())];
}

/** Separating-axis test for two convex polygons; touching edges do not count as overlap. */
function overlaps(a: ScreenPoint[], b: ScreenPoint[]) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = { x: q.y - p.y, y: p.x - q.x };
      const pa = a.map((v) => v.x * n.x + v.y * n.y);
      const pb = b.map((v) => v.x * n.x + v.y * n.y);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Everything that covers a face number: blocks and floor slabs in front of it (larger y). */
function coveredNumbers(scene: Scene) {
  const floors = floorsOf(scene);
  const marks = floors.flatMap((f, fi) => faceNumberMarks(f).map((m) => ({ ...m, fi })));
  const found = new Set<string>();
  scene.steps.forEach((step, si) => {
    for (const b of step.blocks) {
      const s = solid(b);
      const corners: ScreenPoint[] = [];
      for (const dx of [0, s.w])
        for (const dy of [0, s.d]) for (const dz of [0, s.h]) corners.push(project(s.x + dx, s.y + dy, s.z + dz));
      const shape = hull(corners);
      for (const m of marks)
        if (s.y >= m.faceY && overlaps(shape, m.box)) found.add(`step ${si + 1}: ${b.id} covers tile ${m.n}`);
    }
  });
  floors.forEach((g, gi) => {
    const top = (
      [
        [g.x - 0.3, g.y - 0.3],
        [g.x + g.cols + 0.3, g.y - 0.3],
        [g.x + g.cols + 0.3, g.y + g.rows + 0.3],
        [g.x - 0.3, g.y + g.rows + 0.3],
      ] as const
    ).map(([x, y]) => project(x, y, 0));
    for (const m of marks)
      if (m.fi !== gi && g.y - 0.3 >= m.faceY && overlaps(top, m.box)) found.add(`floor ${gi} covers tile ${m.n}`);
  });
  return [...found];
}

const scenes: [string, Scene][] = [...lessons.map((l) => [l.slug, l.scene] as [string, Scene]), ['hero', heroScene]];

describe('tile numbers on the slab face', () => {
  it('only single-row numbered floors print on the face', () => {
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 1 })).toHaveLength(3);
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 2 })).toHaveLength(0);
    expect(faceNumberMarks({ x: 0, y: 0, cols: 3, rows: 1, numbers: false })).toHaveLength(0);
  });

  it.each(scenes.filter(([slug]) => slug !== 'toast'))('%s: no block or floor covers a tile number', (_slug, scene) => {
    expect(coveredNumbers(scene)).toEqual([]);
  });

  // Enabled in Task 3 (TOAST floor moves).
  it.skip('toast: no block or floor covers a tile number', () => {
    expect(coveredNumbers(lessons.find((l) => l.slug === 'toast')!.scene)).toEqual([]);
  });
});
