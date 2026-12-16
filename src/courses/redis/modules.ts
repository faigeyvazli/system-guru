import type { Module } from '../types';

/** The eight modules from docs/curricula/redis.md, in reading order. */
export const modules: Module[] = [
  {
    id: 'core',
    number: '01',
    title: 'One thread, one big table',
    blurb: 'How one thread serves every client, where each key lives, and what a round trip costs.',
  },
  {
    id: 'types',
    number: '02',
    title: 'Data types from the inside',
    blurb: 'Hashes, lists, sorted sets and sets: the compact form for small values and the structure for large ones.',
  },
  {
    id: 'memory',
    number: '03',
    title: 'Expiry and memory',
    blurb: 'When a key with a deadline really goes away, and which keys Redis drops when memory is full.',
  },
  {
    id: 'persistence',
    number: '04',
    title: 'Surviving a restart',
    blurb: 'Snapshots, the append-only file, and how many writes a crash can lose with each.',
  },
  {
    id: 'atomic',
    number: '05',
    title: 'Several commands as one',
    blurb: 'Transactions, optimistic locking, scripts that run next to the data, and locks that expire.',
  },
  {
    id: 'replication',
    number: '06',
    title: 'Copies and failover',
    blurb: 'How a replica follows its primary, what it can miss, and who picks the next primary.',
  },
  {
    id: 'cluster',
    number: '07',
    title: 'Splitting data across nodes',
    blurb: 'Redis Cluster: hash slots, redirects, keys that must stay together, and moving slots.',
  },
  {
    id: 'app',
    number: '08',
    title: 'Redis in an app',
    blurb: 'Caching without a stampede, keeping client copies fresh, streams, and finding slow commands.',
  },
];
