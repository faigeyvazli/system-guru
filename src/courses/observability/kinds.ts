import type { BlockKind } from '@/lib/iso/types';

/**
 * The Observability course draws with the stage's existing colours under its own words. Use these names in lesson
 * files (`O.value`, not `'live'`) so every lesson means the same thing by the same colour, and give each scene a
 * legend with `legend(...)`.
 *
 * Two pairs are too close to share a lesson (palette test, ΔE < 15): `bucket` with `position`, and `marker` with
 * `app`.
 */
export const O = {
  /** The data itself: a sample, a log line, a span, a profile frame. */
  value: 'live',
  /** A series or a label set: what a value belongs to (a metric name with its labels, a trace ID, a log stream). */
  series: 'key',
  /** Not settled yet: in memory and not yet persisted, an alert pending its `for`, a span still open, in flight. */
  pending: 'new',
  /** Still counted but on its way out: going stale, about to be dropped or compacted (dashed outline). */
  ending: 'expiring',
  /** Gone, dropped or failed: a sample thrown away, a deleted series, an error, a firing alert. */
  gone: 'dead',
  /** On disk: a TSDB block, a WAL segment, a log file, a chunk. */
  stored: 'chunk',
  /** A histogram bucket or a count. Do not use it in a lesson with `position`. */
  bucket: 'frozen',
  /** A position or a pointer: a timestamp, an offset, an exemplar link, a percentile line. Draw it flat. */
  position: 'redirect',
  /** A plain marker (a boundary, an empty place). Draw it flat. Do not use it in a lesson with `app`. */
  marker: 'pointer',
  /** An application, a service or a user sending requests (pillar). */
  app: 'txn',
  /** A monitoring component: Prometheus, the Collector, Alertmanager, an exporter, an SDK (pillar). */
  component: 'snapshot',
  /** A backend or a host: a storage system, a node, a database (pillar or block). */
  backend: 'header',
  /** Something that will happen later: the next scrape, an alert's wait, a scheduled evaluation. Draw it flat. */
  later: 'future',
  /** Anything else. */
  other: 'neutral',
} as const satisfies Record<string, BlockKind>;

export type ObservabilityKind = keyof typeof O;

/** Default legend words; a lesson may pass its own words for the kinds it uses. */
export const O_WORD: Record<ObservabilityKind, string> = {
  value: 'value',
  series: 'series',
  pending: 'pending',
  ending: 'going stale',
  gone: 'gone',
  stored: 'on disk',
  bucket: 'bucket',
  position: 'position',
  marker: 'marker',
  app: 'service',
  component: 'component',
  backend: 'backend',
  later: 'later',
  other: 'other',
};

/** A scene legend from Observability names, in the order given: legend('app', ['value', 'sample']). */
export const legend = (...entries: (ObservabilityKind | [ObservabilityKind, string])[]) =>
  entries.map((e) => {
    const [name, label] = Array.isArray(e) ? e : [e, O_WORD[e]];
    return { kind: O[name], label };
  });
