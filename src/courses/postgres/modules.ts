import type { Module } from '../types';

/**
 * The nine modules from docs/curricula/postgres.md, in reading order. The lessons page only shows a module once it has a published lesson.
 */
export const modules: Module[] = [
  {
    id: 'disk',
    number: '01',
    title: 'How data sits on disk',
    blurb: 'Pages, row versions, cleanup, the transaction counter and big values.',
  },
  {
    id: 'indexes',
    number: '02',
    title: 'Indexes from the inside',
    blurb: 'How each kind of index lays out its pages, and which questions it can answer.',
  },
  {
    id: 'planner',
    number: '03',
    title: 'How the planner decides',
    blurb: 'Row estimates, join strategies and reading a query plan.',
  },
  {
    id: 'queries',
    number: '04',
    title: 'Queries from the inside',
    blurb: 'Subqueries, CTEs, recursion, window functions and cached plans, as the planner and executor run them.',
  },
  {
    id: 'memory',
    number: '05',
    title: 'Memory and safety',
    blurb: 'The page cache, the WAL, crash recovery and replicas.',
  },
  {
    id: 'locks',
    number: '06',
    title: 'When sessions collide',
    blurb: 'Row locks, lock queues, isolation levels and deadlocks.',
  },
  {
    id: 'objects',
    number: '07',
    title: 'Objects that act for you',
    blurb: 'Views, triggers, foreign keys, upserts and sequences: what each one does behind your statements.',
  },
  { id: 'scale', number: '08', title: 'Growing big', blurb: 'Partitions, parallel workers and connection limits.' },
  {
    id: 'ops',
    number: '09',
    title: 'Running it in production',
    blurb: 'Backups, logical replication, autovacuum tuning, upgrades, access control and monitoring.',
  },
];

export const moduleById = new Map(modules.map((m) => [m.id, m]));
