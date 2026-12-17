import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allLessons, courses } from '@/courses';
import { questionProblems } from '@/lib/iso/question';
import {
  FLAT_LABEL_MIN,
  FLOOR_LABEL_MIN,
  flatLabelSize,
  floorLabelSize,
  floorsOf,
  sceneViewBox,
  solid,
} from '@/lib/iso/stage';
import { whatIfProblems } from '@/lib/iso/whatif';

/** The rows of docs/curricula/<course>.md, in file order: title, slug, status. */
const curriculumRows = (course: string) =>
  [
    ...readFileSync(new URL(`../../docs/curricula/${course}.md`, import.meta.url), 'utf8').matchAll(
      /^\|[ \t]*\d+[ \t]*\|[ \t]*([^|\n]+?)[ \t]*\|[^\n]*?\|[ \t]*`([a-z0-9-]+)`[ \t]*\|[ \t]*(live)?[ \t]*\|/gm,
    ),
  ].map((m) => ({ title: m[1], slug: m[2], live: m[3] === 'live' }));

describe.each(courses.map((c) => [c.id, c] as const))('the %s course', (id, course) => {
  const { lessons, modules } = course;
  const rows = curriculumRows(id);

  it('matches the live rows of its curriculum, in order', () => {
    expect(lessons.map((l) => l.slug)).toEqual(rows.filter((r) => r.live).map((r) => r.slug));
  });

  it('has unique slugs and module ids', () => {
    expect(new Set(lessons.map((l) => l.slug)).size).toBe(lessons.length);
    expect(new Set(modules.map((m) => m.id)).size).toBe(modules.length);
  });

  it('keeps lessons in module order, each in a known module', () => {
    const order = lessons.map((l) => modules.findIndex((m) => m.id === l.module));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('plans only lessons its curriculum lists and has not published', () => {
    const open = new Set(rows.filter((r) => !r.live).map((r) => r.title));
    for (const t of modules.flatMap((m) => m.planned ?? [])) expect(open, t).toContain(t);
  });

  if (course.status === 'planned')
    it('publishes nothing while planned, and plans every lesson of its curriculum', () => {
      expect(lessons).toEqual([]);
      expect(modules.flatMap((m) => m.planned ?? [])).toEqual(rows.map((r) => r.title));
    });
});

describe.each(allLessons().map(({ course, lesson }) => [`${course.id}/${lesson.slug}`, lesson, course] as const))(
  '%s',
  (_key, lesson, course) => {
    const { steps, inspector } = lesson.scene;

    it('belongs to a known module', () => {
      expect(course.modules.map((m) => m.id)).toContain(lesson.module);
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

    it('asks only well-formed questions', () => {
      expect(questionProblems(lesson.scene)).toEqual([]);
    });

    it('switches only between well-formed versions', () => {
      expect(whatIfProblems(lesson.scene)).toEqual([]);
    });

    // The stage frame is measured over both values; replacement blocks must fit the lesson's own frame, so adding a
    // switch never moves a lesson's stage.
    it('keeps what-if blocks inside its own frame', () => {
      expect(sceneViewBox(lesson.scene)).toBe(sceneViewBox({ ...lesson.scene, whatIf: undefined }));
    });

    const replaced = Object.entries(lesson.scene.whatIf?.steps ?? {}).map(
      ([n, s]) => [`what-if step ${n}`, s] as const,
    );
    it.each([...steps.map((s, i) => [`step ${i + 1}`, s] as const), ...replaced])('%s is consistent', (_n, step) => {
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
  },
);
