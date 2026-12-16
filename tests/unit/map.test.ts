import { describe, expect, it } from 'vitest';
import { courses } from '@/courses';
import {
  blockId,
  fullStore,
  MAP_COLS,
  mapBlockName,
  mapCourses,
  mapScene,
  mapSummary,
  moduleHref,
  moduleStats,
} from '@/lib/map';
import type { ProgressStore } from '@/lib/progress';

const data = mapCourses(courses);
const MODULES = courses.reduce((n, c) => n + c.modules.length, 0);
const done = (keys: string[]): ProgressStore =>
  Object.fromEntries(keys.map((k, i) => [k, { step: 0, max: 0, total: 1, done: true, at: i }]));
const pg = data[0];
const disk = pg.modules[0];

describe('mapCourses', () => {
  it('lists every course in home order with its modules and lesson keys', () => {
    expect(data.map((c) => c.id)).toEqual(['postgres', 'messaging', 'redis', 'kubernetes', 'observability']);
    expect(data.reduce((n, c) => n + c.modules.length, 0)).toBe(MODULES);
    expect(disk.number).toBe('01');
    expect(disk.title).toBe('How data sits on disk');
    expect(disk.keys).toContain('postgres/update-writes-new-row');
    expect(pg.href).toBe('/postgres/');
  });
});

describe('mapScene', () => {
  it('draws one floor: a column per module number, a row per course', () => {
    const f = mapScene(data, {}).floors![0];
    expect(f).toMatchObject({ x: 0, y: 0, cols: MAP_COLS, rows: 5 });
    expect(f.colLabels).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09']);
    expect(f.rowLabels).toEqual(['PG', 'MSG', 'RDS', 'K8S', 'OBS']);
  });

  it('starts with one flat grey block per module', () => {
    const blocks = mapScene(data, {}).steps[0].blocks;
    expect(blocks).toHaveLength(MODULES);
    expect(new Set(blocks.map((b) => b.kind))).toEqual(new Set(['neutral']));
    expect(new Set(blocks.map((b) => b.h))).toEqual(new Set([0.12]));
    expect(blocks.every((b) => !b.label)).toBe(true);
  });

  it('colours a started module by course and raises it by the share of lessons done', () => {
    const one = mapScene(data, done([disk.keys[0]])).steps[0].blocks.find((b) => b.id === blockId(pg, disk))!;
    expect(one.kind).toBe('course-postgres');
    expect(one.h).toBeCloseTo(0.25 + 0.75 / disk.keys.length);
    const all = mapScene(data, done(disk.keys)).steps[0].blocks.find((b) => b.id === blockId(pg, disk))!;
    expect(all.h).toBeCloseTo(1);
  });

  it('counts a lesson in progress as started but not done', () => {
    const store: ProgressStore = { [disk.keys[0]]: { step: 2, max: 2, total: 8, done: false, at: 1 } };
    const b = mapScene(data, store).steps[0].blocks.find((x) => x.id === blockId(pg, disk))!;
    expect(b.kind).toBe('course-postgres');
    expect(b.h).toBeCloseTo(0.25);
  });

  it('puts module n of course r on tile (n, r) and leaves tile 9 empty for 8-module courses', () => {
    const blocks = mapScene(data, {}).steps[0].blocks;
    const at = (id: string) => blocks.find((b) => b.id === id)!;
    const tile = (id: string) => [Math.floor(at(id).x), Math.floor(at(id).y)];
    expect(tile('m-postgres-09')).toEqual([8, 0]);
    expect(tile('m-observability-01')).toEqual([0, 4]);
    expect(blocks.filter((b) => Math.floor(b.y) === 1)).toHaveLength(data[1].modules.length);
  });

  it('never raises a block above 1 unit, so the row behind stays visible', () => {
    const blocks = mapScene(data, fullStore(data)).steps[0].blocks;
    expect(Math.max(...blocks.map((b) => b.h ?? 0))).toBeCloseTo(1);
  });
});

describe('names, links and the summary', () => {
  it('names a module with its course, number, title and progress', () => {
    expect(mapBlockName(pg, disk, {})).toBe('PostgreSQL · Module 01 · How data sits on disk: not started');
    expect(mapBlockName(pg, disk, done([disk.keys[0]]))).toBe(
      `PostgreSQL · Module 01 · How data sits on disk: 1 of ${disk.keys.length} done`,
    );
  });

  it('links a module to its section on the course page', () => {
    expect(moduleHref(pg, disk)).toBe('/postgres/#module-01');
  });

  it('sums the map up for a picture-only stage', () => {
    expect(mapSummary(data, {})).toBe(`Progress map: 0 of ${MODULES} modules started`);
    expect(mapSummary(data, done([disk.keys[0]]))).toBe(`Progress map: 1 of ${MODULES} modules started`);
  });

  it('counts done and started lessons per module', () => {
    expect(moduleStats(disk, {})).toEqual({ done: 0, lessons: disk.keys.length, started: false });
    expect(moduleStats(disk, done([disk.keys[0]]))).toEqual({ done: 1, lessons: disk.keys.length, started: true });
  });
});

describe('the map grid', () => {
  it('fits every module number in the floor', () => {
    for (const c of data)
      for (const m of c.modules) expect(Number(m.number), `${c.id} ${m.number}`).toBeLessThanOrEqual(MAP_COLS);
  });

  it('places a block by its module number, so a missing module leaves a gap', () => {
    const gappy = [
      {
        ...pg,
        modules: [
          { ...disk, number: '01' },
          { ...disk, number: '03' },
        ],
      },
    ];
    const blocks = mapScene(gappy, {}).steps[0].blocks;
    expect(blocks.map((b) => Math.floor(b.x))).toEqual([0, 2]);
  });
});
