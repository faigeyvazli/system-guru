import { describe, expect, it } from 'vitest';
import { heroScene } from '@/components/home/hero-scene';
import { allLessons, courses } from '@/courses';
import { fullStore, mapCourses, mapScene } from '@/lib/map';
import { faceNumberMarks, floorsOf, project, SLAB_H, solid, type ScreenPoint } from '@/lib/iso/stage';
import { stepsFor } from '@/lib/iso/whatif';
import type { Scene } from '@/lib/iso/types';

/** Every published lesson of every course. */
const lessons = allLessons().map((e) => e.lesson);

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

/**
 * Everything that covers a face number. Blocks are drawn after every floor, so any block whose screen shape
 * overlaps a number covers it, whether it stands in front or behind. Floors are drawn in array order, so a
 * later floor's slab covers an earlier floor's numbers.
 */
function coveredNumbers(scene: Scene) {
  const floors = floorsOf(scene);
  const marks = floors.flatMap((f, fi) => faceNumberMarks(f).map((m) => ({ ...m, fi })));
  const found = new Set<string>();
  const box3 = (x: number, y: number, z: number, w: number, d: number, h: number) => {
    const corners: ScreenPoint[] = [];
    for (const dx of [0, w])
      for (const dy of [0, d]) for (const dz of [0, h]) corners.push(project(x + dx, y + dy, z + dz));
    return hull(corners);
  };
  scene.steps.forEach((step, si) => {
    for (const b of step.blocks) {
      const s = solid(b);
      const shape = box3(s.x, s.y, s.z, s.w, s.d, s.h);
      for (const m of marks)
        if (overlaps(shape, m.box)) found.add(`step ${si + 1}: ${b.id} covers ${m.side} ${m.label} of floor ${m.fi}`);
    }
  });
  floors.forEach((g, gi) => {
    const slab = box3(g.x - 0.3, g.y - 0.3, -SLAB_H, g.cols + 0.6, g.rows + 0.6, SLAB_H);
    for (const m of marks)
      if (gi > m.fi && overlaps(slab, m.box)) found.add(`floor ${gi} covers ${m.side} ${m.label} of floor ${m.fi}`);
  });
  return [...found];
}

const mapData = mapCourses(courses);
const scenes: [string, Scene][] = [
  ...lessons.map((l) => [l.slug, l.scene] as [string, Scene]),
  ...lessons
    .filter((l) => l.scene.whatIf)
    .map((l) => [`${l.slug} (what if)`, { ...l.scene, steps: stepsFor(l.scene, 1) }] as [string, Scene]),
  ['hero', heroScene],
  ['map, nothing done', mapScene(mapData, {})],
  ['map, everything done', mapScene(mapData, fullStore(mapData))],
];

describe('tile numbers on the slab face', () => {
  it('numbers columns on the front face and, on multi-row floors, rows on the right face', () => {
    const sides = (f: Parameters<typeof faceNumberMarks>[0]) => faceNumberMarks(f).map((m) => `${m.side} ${m.label}`);
    expect(sides({ x: 0, y: 0, cols: 3, rows: 1 })).toEqual(['front 1', 'front 2', 'front 3']);
    expect(sides({ x: 0, y: 0, cols: 3, rows: 2 })).toEqual(['front 1', 'front 2', 'front 3', 'right 1', 'right 2']);
    expect(sides({ x: 0, y: 0, cols: 3, rows: 2, numbers: false })).toEqual([]);
    expect(sides({ x: 0, y: 0, cols: 2, rows: 2, colLabels: ['+0', '+1'], rowLabels: ['0', '2'] })).toEqual([
      'front +0',
      'front +1',
      'right 0',
      'right 2',
    ]);
  });

  it('row-layout labels bytes by offset: row start plus column', () => {
    const f = floorsOf(lessons.find((l) => l.slug === 'row-layout')!.scene)[0];
    const marks = faceNumberMarks(f);
    expect(marks.filter((m) => m.side === 'front').map((m) => m.label)).toEqual([
      '+0',
      '+1',
      '+2',
      '+3',
      '+4',
      '+5',
      '+6',
      '+7',
    ]);
    expect(marks.filter((m) => m.side === 'right').map((m) => m.label)).toEqual([
      '0',
      '8',
      '16',
      '24',
      '32',
      '40',
      '48',
    ]);
  });

  it.each(scenes)('%s: no block or floor covers a tile number', (_slug, scene) => {
    expect(coveredNumbers(scene)).toEqual([]);
  });
});
