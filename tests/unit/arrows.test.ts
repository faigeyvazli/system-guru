import { describe, expect, it } from 'vitest';
import { heroScene } from '@/components/home/hero-scene';
import { allLessons, courses } from '@/courses';
import { fullStore, mapCourses, mapScene } from '@/lib/map';
import { flatLabelArea, linkCurve, solid, type ScreenPoint } from '@/lib/iso/stage';
import { stepsFor } from '@/lib/iso/whatif';
import type { Scene } from '@/lib/iso/types';

/** Every published lesson of every course. */
const lessons = allLessons().map((e) => e.lesson);

/** Point inside a convex polygon (either winding). */
function inside(p: ScreenPoint, poly: ScreenPoint[]) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

const at = (c: ReturnType<typeof linkCurve>, t: number): ScreenPoint => ({
  x: (1 - t) * (1 - t) * c.start.x + 2 * (1 - t) * t * c.control.x + t * t * c.end.x,
  y: (1 - t) * (1 - t) * c.start.y + 2 * (1 - t) * t * c.control.y + t * t * c.end.y,
});

/** Labels an arrow runs over: its own source and target labels, sampled along the drawn curve. */
function coveredLabels(scene: Scene) {
  const found = new Set<string>();
  scene.steps.forEach((step, si) => {
    const byId = new Map(step.blocks.map((b) => [b.id, solid(b)]));
    for (const link of step.links ?? []) {
      const a = byId.get(link.from);
      const b = byId.get(link.to);
      if (!a || !b) continue;
      const curve = linkCurve(a, b);
      for (const [end, s] of [
        ['from', a],
        ['to', b],
      ] as const) {
        const area = flatLabelArea(s);
        if (!area) continue;
        for (let i = 0; i <= 60; i++) {
          if (inside(at(curve, i / 60), area)) {
            found.add(`step ${si + 1}: ${link.id} runs over ${end} label "${s.label}"`);
            break;
          }
        }
      }
    }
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

describe('arrows and labels', () => {
  it('only flat labels have an area to keep clear', () => {
    expect(flatLabelArea(solid({ id: 'a', x: 0, y: 0, kind: 'live', label: '100' }))).toHaveLength(4);
    expect(flatLabelArea(solid({ id: 'b', x: 0, y: 0, kind: 'live' }))).toBeNull();
    expect(flatLabelArea(solid({ id: 'p', x: 0, y: 0, h: 1.4, kind: 'txn', label: 'A' }))).toBeNull();
  });

  it.each(scenes)('%s: no arrow runs over the label it starts or ends at', (_slug, scene) => {
    expect(coveredLabels(scene)).toEqual([]);
  });
});
