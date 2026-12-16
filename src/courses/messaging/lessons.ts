import type { Lesson } from '../types';

/**
 * Reading order of the messaging course: every slug in docs/curricula/messaging.md, in file order. A lesson is
 * published once src/courses/messaging/<slug>.ts exists (it exports `lesson`); the registry below picks the file
 * up and places it here. Set its Status to `live` in the curriculum and take its title out of `planned` in
 * modules.ts.
 */
export const ORDER = [
  // 01 why
  'call-or-message',
  'queue-vs-log',
  'at-least-once',
  // 02 queue
  'exchanges-bindings',
  'acks-prefetch',
  'dead-letters',
  'quorum-queues',
  // 03 log
  'partitions-offsets',
  'consumer-groups',
  'keys-ordering',
  'retention-compaction',
  'replication-isr',
  // 04 delivery
  'idempotent-producers',
  'kafka-transactions',
  'idempotent-consumers',
  'retries-backoff',
  'poison-messages',
  // 05 events
  'pub-sub',
  'outbox',
  'change-data-capture',
  'event-schemas',
  // 06 coordination
  'choreography-orchestration',
  'sagas',
  'durable-orchestrator',
  // 07 realtime
  'polling',
  'server-sent-events',
  'websockets',
  'fan-out-to-browsers',
  // 08 running
  'consumer-lag',
  'backpressure',
  'adding-partitions',
  'broker-monitoring',
];

const files = import.meta.glob<{ lesson: Lesson }>(
  ['./*.ts', '!./index.ts', '!./modules.ts', '!./lessons.ts', '!./kinds.ts'],
  { eager: true },
);
const bySlug = new Map(Object.values(files).map((f) => [f.lesson.slug, f.lesson]));
for (const slug of bySlug.keys())
  if (!ORDER.includes(slug))
    throw new Error(`messaging lesson "${slug}" is not in ORDER (src/courses/messaging/lessons.ts)`);

/** Published messaging lessons, in reading order. */
export const lessons: Lesson[] = ORDER.flatMap((slug) => bySlug.get(slug) ?? []);
