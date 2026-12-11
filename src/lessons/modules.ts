import type { Module } from './types';

/**
 * The six modules from docs/curriculum.md. The site only shows a module once it has a published lesson.
 */
export const modules: Module[] = [
  { id: 'disk', number: '01', title: 'How data sits on disk', blurb: 'Pages, row versions, cleanup, the transaction counter and big values.' },
  { id: 'indexes', number: '02', title: 'Indexes from the inside', blurb: 'How each kind of index lays out its pages, and which questions it can answer.' },
  { id: 'planner', number: '03', title: 'How the planner decides', blurb: 'Row estimates, join strategies and reading a query plan.' },
  { id: 'memory', number: '04', title: 'Memory and safety', blurb: 'The page cache, the WAL, crash recovery and replicas.' },
  { id: 'locks', number: '05', title: 'When sessions collide', blurb: 'Row locks, lock queues, isolation levels and deadlocks.' },
  { id: 'scale', number: '06', title: 'Growing big', blurb: 'Partitions, parallel workers and connection limits.' },
];

export const moduleById = new Map(modules.map((m) => [m.id, m]));
