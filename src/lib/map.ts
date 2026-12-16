/**
 * The progress map on /courses/: one block per module of every course, coloured by course and as tall as the share
 * of its lessons the reader has finished. Pure: the page builds the compact course list at build time (mapCourses)
 * and the browser turns it and the progress store into a Scene, so lesson data never ships to the browser.
 */
import { courseHref, progressKey } from '@/courses/paths';
import type { Course, CourseId } from '@/courses/types';
import type { Block, BlockKind, Scene } from './iso/types';
import type { ProgressStore } from './progress';

export interface MapModule {
  /** Two digits, as on the course page: "03". */
  number: string;
  title: string;
  /** Progress keys ("<course>/<slug>") of the module's published lessons. */
  keys: string[];
}

export interface MapCourse {
  id: CourseId;
  short: string;
  /** The course page, with the site's base path. */
  href: string;
  modules: MapModule[];
}

/** Columns on the floor: the most modules any course has. */
export const MAP_COLS = 9;

const KIND: Record<CourseId, BlockKind> = {
  postgres: 'course-postgres',
  messaging: 'course-messaging',
  redis: 'course-redis',
  kubernetes: 'course-kubernetes',
  observability: 'course-observability',
};

/** Short course names for the floor's right face (about 4 characters fit a row). */
const ROW_LABEL: Record<CourseId, string> = {
  postgres: 'PG',
  messaging: 'MSG',
  redis: 'RDS',
  kubernetes: 'K8S',
  observability: 'OBS',
};

/** Build time: every course's modules that have published lessons, with their progress keys. */
export function mapCourses(courses: Course[]): MapCourse[] {
  return courses.map((c) => ({
    id: c.id,
    short: c.short,
    href: courseHref(c.id),
    modules: c.modules
      .map((m) => ({
        number: m.number,
        title: m.title,
        keys: c.lessons.filter((l) => l.module === m.id).map((l) => progressKey(c.id, l.slug)),
      }))
      .filter((m) => m.keys.length > 0),
  }));
}

export const blockId = (c: MapCourse, m: MapModule) => `m-${c.id}-${m.number}`;

export const moduleHref = (c: MapCourse, m: MapModule) => `${c.href}#module-${m.number}`;

/** Done lessons (`done: true`, as on the course page), lessons, and whether any lesson has saved progress. */
export function moduleStats(m: MapModule, store: ProgressStore) {
  const done = m.keys.filter((k) => store[k]?.done).length;
  return { done, lessons: m.keys.length, started: m.keys.some((k) => store[k]) };
}

/** What a block is called when it is a link. */
export function mapBlockName(c: MapCourse, m: MapModule, store: ProgressStore) {
  const s = moduleStats(m, store);
  return `${c.short} · Module ${m.number} · ${m.title}: ${s.started ? `${s.done} of ${s.lessons} done` : 'not started'}`;
}

/** The name of the picture-only map (narrow screens). */
export function mapSummary(data: MapCourse[], store: ProgressStore) {
  const all = data.flatMap((c) => c.modules);
  const started = all.filter((m) => moduleStats(m, store).started).length;
  return `Progress map: ${started} of ${all.length} modules started`;
}

/** A store in which every lesson is done: the frame the map's viewBox is cut to, so it never jumps. */
export function fullStore(data: MapCourse[]): ProgressStore {
  const keys = data.flatMap((c) => c.modules.flatMap((m) => m.keys));
  return Object.fromEntries(keys.map((k) => [k, { step: 0, max: 0, total: 1, done: true, at: 0 }]));
}

/**
 * One floor (a column per module number, a row per course, back to front in home order) and one step of blocks.
 * Not started: flat and grey. Started: the course's kind, 0.25 tall plus 0.75 × the share done, so a finished
 * module is 1 unit tall, the most a block may rise without covering the block one row behind it.
 */
export function mapScene(data: MapCourse[], store: ProgressStore): Scene {
  const blocks: Block[] = data.flatMap((c, row) =>
    c.modules.map((m) => {
      const s = moduleStats(m, store);
      return {
        id: blockId(c, m),
        // Column from the module number, so a module without lessons leaves its tile empty instead of shifting the rest.
        x: Number(m.number) - 1 + 0.14,
        y: row + 0.14,
        h: s.started ? 0.25 + (0.75 * s.done) / Math.max(1, s.lessons) : 0.12,
        kind: s.started ? KIND[c.id] : 'neutral',
      };
    }),
  );
  return {
    floors: [
      {
        x: 0,
        y: 0,
        cols: MAP_COLS,
        rows: data.length,
        colLabels: Array.from({ length: MAP_COLS }, (_, i) => String(i + 1).padStart(2, '0')),
        rowLabels: data.map((c) => ROW_LABEL[c.id]),
      },
    ],
    legend: [...data.map((c) => ({ kind: KIND[c.id], label: c.short })), { kind: 'neutral', label: 'not started' }],
    steps: [{ title: 'Progress', body: '', blocks }],
  };
}
