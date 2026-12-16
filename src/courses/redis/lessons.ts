import type { Lesson } from '../types';

/**
 * Reading order of the Redis course: every slug in docs/curricula/redis.md, in file order. A lesson is published once
 * src/courses/redis/<slug>.ts exists (it exports `lesson`); the registry below picks the file up and places it here.
 * Set its Status to `live` in the curriculum and take its title out of `planned` in modules.ts.
 */
export const ORDER = [
  // 01 core
  'event-loop',
  'keyspace-rehash',
  'string-encodings',
  'pipelining',
  // 02 types
  'small-hashes',
  'quicklist',
  'sorted-sets',
  'intsets',
  'hyperloglog',
  'big-keys',
  // 03 memory
  'expiry',
  'eviction-policies',
  'approximate-lru',
  'hash-field-expiry',
  'memory-fragmentation',
  // 04 persistence
  'rdb-snapshots',
  'append-only-file',
  'aof-rewrite',
  'what-a-crash-costs',
  // 05 atomic
  'multi-exec',
  'watch',
  'scripts-functions',
  'distributed-locks',
  // 06 replication
  'replication',
  'replica-lag',
  'sentinel-failover',
  // 07 cluster
  'hash-slots',
  'moved-ask',
  'hash-tags',
  'resharding',
  // 08 app
  'cache-stampede',
  'client-side-caching',
  'pubsub-vs-streams',
  'slow-commands',
];

const files = import.meta.glob<{ lesson: Lesson }>(
  ['./*.ts', '!./index.ts', '!./modules.ts', '!./lessons.ts', '!./kinds.ts'],
  { eager: true },
);
const bySlug = new Map(Object.values(files).map((f) => [f.lesson.slug, f.lesson]));
for (const slug of bySlug.keys())
  if (!ORDER.includes(slug)) throw new Error(`redis lesson "${slug}" is not in ORDER (src/courses/redis/lessons.ts)`);

/** Published Redis lessons, in reading order. */
export const lessons: Lesson[] = ORDER.flatMap((slug) => bySlug.get(slug) ?? []);
