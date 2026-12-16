import type { Module } from '../types';

/** The eight modules from docs/curricula/redis.md, in reading order, with the lessons not written yet. */
export const modules: Module[] = [
  {
    id: 'core',
    number: '01',
    title: 'One thread, one big table',
    blurb: 'How one thread serves every client, where each key lives, and what a round trip costs.',
    planned: [
      'Why one thread is fast enough',
      'Every key lives in one hash table',
      'A string is not always a string',
      'What a pipeline saves',
    ],
  },
  {
    id: 'types',
    number: '02',
    title: 'Data types from the inside',
    blurb: 'Hashes, lists, sorted sets and sets: the compact form for small values and the structure for large ones.',
    planned: [
      'Small hashes are packed in one row',
      'A list is a chain of small arrays',
      'How a sorted set ranks a million scores',
      'A set of numbers is stored as numbers',
      'Counting a billion visitors in 12 KB',
      'One big key blocks everyone',
    ],
  },
  {
    id: 'memory',
    number: '03',
    title: 'Expiry and memory',
    blurb: 'When a key with a deadline really goes away, and which keys Redis drops when memory is full.',
    planned: [
      'A key with a deadline',
      'What happens when memory is full',
      'Guessing which key is oldest',
      'Expiring one field of a hash',
      'Where the memory really goes',
    ],
  },
  {
    id: 'persistence',
    number: '04',
    title: 'Surviving a restart',
    blurb: 'Snapshots, the append-only file, and how many writes a crash can lose with each.',
    planned: [
      'A snapshot taken by a copy of the process',
      'A diary of every write',
      'Keeping the diary short',
      'What a crash can cost you',
    ],
  },
  {
    id: 'atomic',
    number: '05',
    title: 'Several commands as one',
    blurb: 'Transactions, optimistic locking, scripts that run next to the data, and locks that expire.',
    planned: [
      'Many commands, no one in between',
      'Change it only if nobody else did',
      'Running logic next to the data',
      'A lock that expires on its own',
    ],
  },
  {
    id: 'replication',
    number: '06',
    title: 'Copies and failover',
    blurb: 'How a replica follows its primary, what it can miss, and who picks the next primary.',
    planned: ['How a replica catches up', 'A replica can miss the last writes', 'Who promotes a new primary'],
  },
  {
    id: 'cluster',
    number: '07',
    title: 'Splitting data across nodes',
    blurb: 'Redis Cluster: hash slots, redirects, keys that must stay together, and moving slots.',
    planned: [
      '16,384 slots and a hash of your key',
      'When a client asks the wrong node',
      'Keys that must live together',
      'Moving slots to a new node',
    ],
  },
  {
    id: 'app',
    number: '08',
    title: 'Redis in an app',
    blurb: 'Caching without a stampede, keeping client copies fresh, streams, and finding slow commands.',
    planned: [
      'A thousand requests miss the cache at once',
      'Telling clients their copy is stale',
      'Pub/Sub forgets, a stream remembers',
      'Finding the command that stalls Redis',
    ],
  },
];
