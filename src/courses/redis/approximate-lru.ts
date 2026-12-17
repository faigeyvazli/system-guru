import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the keyspace as one row of eight keys (key:a … key:h), each labelled with what the eviction policy reads:
 * seconds idle under LRU, the LFU counter under LFU. In front, a second row is the eviction pool: flat records of
 * the best candidates so far, sorted so the best one (the next to evict) is on the right. The real pool holds 16;
 * the stage draws 5 places.
 */

const POOL_X = 1.5;
const POOL_Y = 2.5;

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
type Name = (typeof NAMES)[number];
const TILE: Record<Name, number> = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 };

/** Seconds idle, as OBJECT IDLETIME would print them. */
const IDLE: Record<Name, number> = { a: 12, b: 300, c: 7, d: 45, e: 90, f: 2, g: 610, h: 33 };

type Mark = 'sampled' | 'pool' | 'evicted' | 'oldest';

const lruKeys = (names: Name[], marks: Partial<Record<Name, Mark>> = {}): Block[] =>
  names.map((n) =>
    tup(n, TILE[n], marks[n] === 'evicted' ? R.gone : R.value, String(IDLE[n]), { focus: marks[n] !== undefined }),
  );

const lfuKeys = (counters: Partial<Record<Name, number>>, marks: Partial<Record<Name, Mark>> = {}): Block[] =>
  (Object.keys(counters) as Name[]).map((n) =>
    tup(n, TILE[n], marks[n] === 'evicted' ? R.gone : R.value, String(counters[n]), { focus: marks[n] !== undefined }),
  );

/** Pool records, worst candidate first; the last one is the next to evict. */
const pool = (entries: [Name, string][], best = false): Block[] =>
  entries.map(([n, label], i) => ({
    ...tup(`pool-${n}`, i + 1, R.key, label, {
      x0: POOL_X,
      y0: POOL_Y,
      focus: best && i === entries.length - 1,
    }),
    h: 0.12,
  }));

const lruRow = (n: Name, state: InspectorRow['state'], label?: string) =>
  row([`key:${n}`, String(IDLE[n]), '—'], state, label);
const lfuRow = (n: Name, counter: number, state: InspectorRow['state'], label?: string) =>
  row([`key:${n}`, '—', String(counter)], state, label);

const SAMPLE: Name[] = ['a', 'b', 'd', 'f', 'h'];
const POOL_1: [Name, string][] = [
  ['f', '2'],
  ['a', '12'],
  ['h', '33'],
  ['d', '45'],
  ['b', '300'],
];

export const lesson: Lesson = {
  slug: 'approximate-lru',
  module: 'memory',
  title: 'Guessing which key is oldest',
  summary:
    'Watch Redis pick a key to evict without sorting all of them: it samples five keys, keeps the best candidates in a small pool, and evicts the oldest it has seen. Then see LFU count uses with an 8-bit counter. This is approximate LRU and LFU.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['What happens when memory is full'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, numbers: false, label: 'keyspace' },
      { x: POOL_X, y: POOL_Y, cols: 5, rows: 1, numbers: false, label: 'eviction pool' },
    ],
    legend: legend(['value', 'key'], ['key', 'candidate'], ['gone', 'evicted']),
    inspector: {
      title: 'What the policy reads',
      hint: 'from <code>OBJECT IDLETIME</code> and <code>OBJECT FREQ</code>; numbers are examples',
      columns: ['key', 'idle (s)', 'counter'],
    },
    steps: [
      {
        title: 'Every key remembers its last use',
        body: `<p>Each Redis object carries a 24-bit field that records when a command last touched it, in seconds. From that, Redis knows a key's <em>idle time</em>: how long since anyone read or wrote it. Each key on the stage shows its idle seconds.</p>
<p><code>OBJECT IDLETIME</code> prints this number without touching the key. Under <code>allkeys-lru</code> the key to evict is the one with the largest idle time. Here that is <code>key:g</code>, at 610 seconds.</p>`,
        code: `redis-cli OBJECT IDLETIME key:g
# for example (integer) 610
redis-cli OBJECT IDLETIME key:f
# for example (integer) 2`,
        blocks: lruKeys([...NAMES], { g: 'oldest' }),
        rows: NAMES.map((n) => (n === 'g' ? lruRow(n, 'warning', 'oldest') : lruRow(n, 'live', 'kept'))),
      },
      {
        title: 'Exact LRU costs too much',
        body: `<p>LRU, least recently used, means evicting the key unused for the longest time. To always know that key exactly, Redis would have to keep every key in one list ordered by last use, and move a key in that list on every read.</p>
<p>That list needs extra pointers in every key, and a million keys means a million entries to keep in order. Redis chose not to pay that memory. It <em>approximates</em> LRU instead: it guesses well, using only the 24 bits it already has.</p>`,
        code: `redis-cli CONFIG GET maxmemory-policy
# 1) "maxmemory-policy"
# 2) "allkeys-lru"   (set earlier with CONFIG SET)`,
        blocks: lruKeys([...NAMES], { g: 'oldest' }),
        rows: NAMES.map((n) => (n === 'g' ? lruRow(n, 'warning', 'oldest') : lruRow(n, 'live', 'kept'))),
      },
      {
        title: 'Sample five keys',
        body: `<p>Memory is over <code>maxmemory</code> and Redis must evict one key. It does not look at all eight. It picks a handful of keys at random, a <em>sample</em>. How many is <code>maxmemory-samples</code>, 5 by default.</p>
<p>This time the sample is <code>key:a</code>, <code>b</code>, <code>d</code>, <code>f</code> and <code>h</code>. By chance, it misses <code>key:g</code>, the key that is truly the oldest. Reading five idle times costs almost nothing, however many keys the server holds.</p>`,
        code: `redis-cli CONFIG GET maxmemory-samples
# 1) "maxmemory-samples"
# 2) "5"`,
        blocks: lruKeys([...NAMES], Object.fromEntries(SAMPLE.map((n) => [n, 'sampled']))),
        rows: NAMES.map((n) => (SAMPLE.includes(n) ? lruRow(n, 'new', 'sampled') : lruRow(n, 'live', 'skipped'))),
      },
      {
        title: 'Candidates wait in a pool',
        body: `<p>The sampled keys go into the <em>eviction pool</em>, a short list of the best candidates found so far, sorted by idle time. The pool holds 16 entries; the stage draws five places. A sampled key enters only if it is idler than some key already there, or if there is room.</p>
<p>The best candidate sits at the right end: <code>key:b</code>, idle for 300 seconds. Because the pool survives from one eviction to the next, good candidates from earlier samples are not forgotten.</p>`,
        code: `# the pool lives inside the server; no command prints it
# evict.c: EVPOOL_SIZE 16, sorted by idle time`,
        ask: {
          kind: 'pick',
          prompt:
            'The five sampled keys go into the eviction pool. Click the key that becomes the best candidate, the next one to evict.',
          answer: 'b',
          explain:
            'Of the five sampled keys, <code>key:b</code> has been idle longest, 300 seconds; <code>key:g</code> is idler at 610 but was not sampled, so Redis cannot see it.',
        },
        blocks: [...lruKeys([...NAMES], Object.fromEntries(SAMPLE.map((n) => [n, 'pool']))), ...pool(POOL_1, true)],
        rows: NAMES.map((n) => (SAMPLE.includes(n) ? lruRow(n, 'key', 'in pool') : lruRow(n, 'live', 'skipped'))),
      },
      {
        title: 'Evict the best candidate',
        body: `<p>Redis takes the entry at the right end of the pool, checks that the key still exists, and deletes it. <code>key:b</code> is evicted and leaves the pool. If memory is still over the limit, Redis samples again and repeats.</p>
<p>Note what survived: <code>key:g</code>, idle for 610 seconds, is older than <code>key:b</code>. True LRU would have removed it first. The approximation evicted an old key, not the oldest one.</p>`,
        code: `redis-cli INFO stats | grep evicted_keys
# evicted_keys:1
redis-cli EXISTS key:b key:g
# (integer) 1   (only key:g is left)`,
        blocks: [...lruKeys([...NAMES], { b: 'evicted', g: 'oldest' }), ...pool(POOL_1.slice(0, 4))],
        rows: NAMES.map((n) =>
          n === 'b'
            ? lruRow(n, 'dead', 'evicted')
            : n === 'g'
              ? lruRow(n, 'warning', 'survived')
              : SAMPLE.includes(n)
                ? lruRow(n, 'key', 'in pool')
                : lruRow(n, 'live', 'skipped'),
        ),
      },
      {
        title: 'More samples, closer to exact',
        body: `<p>On the next eviction, a new sample happens to include <code>key:g</code>. At 610 seconds it beats every entry, enters the pool at the right end, and is evicted. Over many evictions, old keys rarely escape for long.</p>
<p>A larger <code>maxmemory-samples</code> makes each guess better at the cost of CPU: the Redis docs report that 10 comes very close to true LRU. The maximum is 64. You can change it at runtime and watch your hit rate.</p>`,
        code: `redis-cli CONFIG SET maxmemory-samples 10
redis-cli INFO stats | grep -E 'keyspace_(hits|misses)'
# compare the hit rate before and after`,
        blocks: [
          ...lruKeys(['a', 'c', 'd', 'e', 'f', 'g', 'h'], { g: 'evicted' }),
          ...pool([...POOL_1.slice(0, 4), ['g', '610']], true),
        ],
        rows: [
          lruRow('g', 'dead', 'evicted'),
          ...(['a', 'c', 'd', 'e', 'f', 'h'] as Name[]).map((n) => lruRow(n, 'live', 'kept')),
        ],
      },
      {
        title: 'LFU counts how often instead',
        body: `<p>LRU only knows when a key was last used. A key read once a minute ago looks better than one read a thousand times an hour ago. <em>LFU</em>, least frequently used, counts uses instead. You pick it with <code>allkeys-lfu</code> or <code>volatile-lfu</code>.</p>
<p>Under LFU the same 24 bits hold two things: an 8-bit counter, from 0 to 255, and the minute the key was last used. Each key now shows its counter, which <code>OBJECT FREQ</code> prints.</p>`,
        code: `redis-cli CONFIG SET maxmemory-policy allkeys-lfu
redis-cli OBJECT FREQ key:f
# for example (integer) 142
# after a switch at runtime, counters take a while to mean anything`,
        blocks: lfuKeys({ a: 18, c: 25, d: 6, e: 10, f: 142, h: 9 }, { f: 'sampled' }),
        rows: [
          lfuRow('a', 18, 'live', 'kept'),
          lfuRow('c', 25, 'live', 'kept'),
          lfuRow('d', 6, 'live', 'kept'),
          lfuRow('e', 10, 'live', 'kept'),
          lfuRow('f', 142, 'key', 'used often'),
          lfuRow('h', 9, 'live', 'kept'),
        ],
      },
      {
        title: 'A counter that grows slowly',
        body: `<p>Eight bits cannot count to a million, so each use only <em>may</em> add one. A new key starts at 5. On each access, the chance of an increase is 1 / ((counter − 5) × <code>lfu-log-factor</code> + 1), and the factor is 10 by default.</p>
<p>So the counter climbs fast at first and then slows. In the table from <code>redis.conf</code>, 100 hits give about 10, 1,000 hits about 18, 100,000 hits about 142, and a million reach 255. The new <code>key:b</code> starts at 5.</p>`,
        code: `redis-cli CONFIG GET lfu-log-factor
# 2) "10"
redis-cli SET key:b fresh
redis-cli OBJECT FREQ key:b
# (integer) 5`,
        blocks: lfuKeys({ a: 18, b: 5, c: 25, d: 6, e: 10, f: 142, h: 9 }, { b: 'sampled' }),
        rows: [
          lfuRow('a', 18, 'live', 'kept'),
          lfuRow('b', 5, 'new', 'new key'),
          lfuRow('c', 25, 'live', 'kept'),
          lfuRow('d', 6, 'live', 'kept'),
          lfuRow('e', 10, 'live', 'kept'),
          lfuRow('f', 142, 'live', 'kept'),
          lfuRow('h', 9, 'live', 'kept'),
        ],
      },
      {
        title: 'Counters fade with time',
        body: `<p>A key that was popular yesterday should not stay forever. With <code>lfu-decay-time</code> at 1, the default, a counter loses 1 for every minute without use. Redis applies the loss when it next reads the counter, on an access or in a sample.</p>
<p>Nobody has read <code>key:f</code> for 30 minutes, so 142 became 112. <code>key:d</code>, untouched for 3 minutes, dropped from 6 to 3, the lowest in the sample, and is evicted. LFU uses the same sample and pool as LRU.</p>`,
        code: `redis-cli CONFIG GET lfu-decay-time
# 2) "1"
redis-cli OBJECT FREQ key:f
# for example (integer) 112`,
        ask: {
          kind: 'choose',
          prompt:
            'The counter of <code>key:f</code> is 142. Nobody touches it for 30 minutes, with <code>lfu-decay-time</code> at 1. What does <code>OBJECT FREQ key:f</code> print then?',
          options: ['Still 142', 'Back to 5', '112'],
          answer: 2,
          explain:
            'With <code>lfu-decay-time</code> at 1, a counter loses 1 for every minute without use, so 30 idle minutes take 142 down to 112 when Redis next reads it.',
        },
        blocks: [
          ...lfuKeys({ a: 18, b: 5, c: 25, d: 3, e: 10, f: 112, h: 9 }, { d: 'evicted', f: 'sampled' }),
          ...pool(
            [
              ['a', '18'],
              ['h', '9'],
              ['d', '3'],
            ],
            true,
          ),
        ],
        rows: [
          lfuRow('a', 18, 'key', 'in pool'),
          lfuRow('b', 5, 'live', 'kept'),
          lfuRow('c', 25, 'live', 'kept'),
          lfuRow('d', 3, 'dead', 'evicted'),
          lfuRow('e', 10, 'live', 'kept'),
          lfuRow('f', 112, 'live', 'decayed'),
          lfuRow('h', 9, 'key', 'in pool'),
        ],
      },
    ],
  },
  takeaways: [
    'Every object has a 24-bit field: under LRU the time of last use in seconds, under LFU an 8-bit counter plus the minute of last use.',
    'Redis never sorts all keys. It samples maxmemory-samples keys (5 by default) and keeps the best candidates in a 16-entry pool that lasts between evictions.',
    'The result is close to true LRU, not equal: an old key can survive a round. 10 samples come very close, at more CPU.',
    'The LFU counter starts at 5 and grows logarithmically (lfu-log-factor 10: about 18 after 1,000 hits, 255 after a million).',
    'LFU counters lose 1 per lfu-decay-time minutes without use, so old popularity fades.',
  ],
  further: [
    {
      label: 'Key eviction: approximated LRU and LFU',
      href: 'https://redis.io/docs/latest/develop/reference/eviction/',
    },
    {
      label: 'src/evict.c (eviction pool, LFU counter)',
      href: 'https://github.com/redis/redis/blob/unstable/src/evict.c',
    },
    { label: 'OBJECT FREQ', href: 'https://redis.io/docs/latest/commands/object-freq/' },
    {
      label: 'redis.conf: lfu-log-factor, lfu-decay-time',
      href: 'https://github.com/redis/redis/blob/unstable/redis.conf',
    },
  ],
};
