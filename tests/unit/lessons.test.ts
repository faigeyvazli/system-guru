import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';
import { FLAT_LABEL_MIN, FLOOR_LABEL_MIN, flatLabelSize, floorLabelSize, floorsOf, solid } from '@/lib/iso/stage';

const curriculum = readFileSync(new URL('../../docs/curriculum.md', import.meta.url), 'utf8');
/** Slugs of the `live` rows in docs/curriculum.md, in file order. */
const liveSlugs = [
  ...curriculum.matchAll(/^\|[ \t]*\d+[ \t]*\|[^\n]*?\|[ \t]*`([a-z0-9-]+)`[ \t]*\|[ \t]*live[ \t]*\|/gm),
].map((m) => m[1]);

describe('the lesson registry', () => {
  it('matches the live rows of docs/curriculum.md, in order', () => {
    expect(lessons.map((l) => l.slug)).toEqual(liveSlugs);
  });

  it('has unique slugs', () => {
    expect(new Set(lessons.map((l) => l.slug)).size).toBe(lessons.length);
  });

  it('keeps lessons in module order', () => {
    const order = lessons.map((l) => modules.findIndex((m) => m.id === l.module));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe.each(lessons.map((l) => [l.slug, l] as const))('%s', (_slug, lesson) => {
  const { steps, inspector } = lesson.scene;

  it('belongs to a known module', () => {
    expect(modules.map((m) => m.id)).toContain(lesson.module);
  });

  it('gives one label per column and per row where it labels a floor', () => {
    for (const f of lesson.scene.floors ?? []) {
      if (f.colLabels) expect(f.colLabels).toHaveLength(f.cols);
      if (f.rowLabels) expect(f.rowLabels).toHaveLength(f.rows);
    }
  });

  it('fits every floor label along its floor at 9px or more', () => {
    for (const f of floorsOf(lesson.scene)) {
      if (f.label)
        expect(floorLabelSize(f), `floor label "${f.label}" on ${f.cols} columns`).toBeGreaterThanOrEqual(
          FLOOR_LABEL_MIN,
        );
    }
  });

  it('has 6 to 10 steps', () => {
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps.length).toBeLessThanOrEqual(10);
  });

  it.each(steps.map((s, i) => [i + 1, s] as const))('step %i is consistent', (_n, step) => {
    const ids = step.blocks.map((b) => b.id);
    expect(new Set(ids).size, 'block ids are unique within a step').toBe(ids.length);

    for (const link of step.links ?? []) {
      expect(ids, `link ${link.id} starts at a block on stage`).toContain(link.from);
      expect(ids, `link ${link.id} ends at a block on stage`).toContain(link.to);
    }

    if (inspector) {
      for (const row of step.rows ?? []) {
        expect(row.cells.length, `row ${JSON.stringify(row.cells)} has one cell per column`).toBe(
          inspector.columns.length,
        );
      }
    }

    for (const b of step.blocks) {
      const s = solid(b);
      if (s.h < 1 && b.label) {
        expect(
          flatLabelSize(s.w, b.label.length),
          `label "${b.label}" on ${b.id} fits at ≥ 10px`,
        ).toBeGreaterThanOrEqual(FLAT_LABEL_MIN);
      }
    }
  });
});
