import type { Lesson } from '../types';

/**
 * Reading order of the Observability course: every slug in docs/curricula/observability.md, in file order. A lesson
 * is published once src/courses/observability/<slug>.ts exists (it exports `lesson`); the registry below picks the
 * file up and places it here. Set its Status to `live` in the curriculum and take its title out of `planned` in
 * modules.ts.
 */
export const ORDER = [
  // 01 signals
  'three-signals',
  'time-series',
  'counters-gauges',
  'cardinality',
  // 02 prometheus
  'scraping',
  'prometheus-tsdb',
  'rate-and-resets',
  'recording-rules',
  // 03 latency
  'averages-hide',
  'histograms',
  'native-histograms',
  'aggregating-percentiles',
  // 04 logs
  'structured-logs',
  'log-indexing',
  'log-volume',
  // 05 traces
  'spans',
  'context-propagation',
  'trace-sampling',
  'exemplars',
  // 06 opentelemetry
  'opentelemetry',
  'otel-collector',
  'semantic-conventions',
  // 07 alerts
  'alerting-rules',
  'alertmanager',
  'slos',
  'burn-rate-alerts',
  // 08 together
  'red-use',
  'profiling',
  'watching-the-watcher',
];

const files = import.meta.glob<{ lesson: Lesson }>(
  ['./*.ts', '!./index.ts', '!./modules.ts', '!./lessons.ts', '!./kinds.ts'],
  { eager: true },
);
const bySlug = new Map(Object.values(files).map((f) => [f.lesson.slug, f.lesson]));
for (const slug of bySlug.keys())
  if (!ORDER.includes(slug))
    throw new Error(`observability lesson "${slug}" is not in ORDER (src/courses/observability/lessons.ts)`);

/** Published Observability lessons, in reading order. */
export const lessons: Lesson[] = ORDER.flatMap((slug) => bySlug.get(slug) ?? []);
