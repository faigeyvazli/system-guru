import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the memory Redis may use, as one row of six tiles: one tile is one key's share of maxmemory. A seventh
 * tile, apart on the right, holds the write a client is sending. Keys with a TTL are drawn in the TTL colour.
 * When a policy evicts a key it turns to the gone colour; in the next step it is gone and the new key has moved in.
 * A client stands behind the row; in the last step a pillar for the replication and AOF buffers joins it.
 */

const NEW_X = 7;

interface Key {
  id: string;
  label: string;
  name: string;
  ttl: string;
  idle: string;
}

const KEYS = {
  p1: { id: 'p1', label: 'p:1', name: 'page:1', ttl: '-1', idle: '900' },
  p2: { id: 'p2', label: 'p:2', name: 'page:2', ttl: '-1', idle: '40' },
  u7: { id: 'u7', label: 'u:7', name: 'user:7', ttl: '-1', idle: '5' },
  cart: { id: 'cart', label: 'cart', name: 'cart:7', ttl: '-1', idle: '300' },
  s4: { id: 's4', label: 's:4', name: 'session:4', ttl: '1200', idle: '200' },
  s9: { id: 's9', label: 's:9', name: 'session:9', ttl: '30', idle: '20' },
  w1: { id: 'w1', label: 'p:3', name: 'page:3', ttl: '-1', idle: '0' },
  w2: { id: 'w2', label: 's:5', name: 'session:5', ttl: '1800', idle: '0' },
  w3: { id: 'w3', label: 'p:4', name: 'page:4', ttl: '-1', idle: '0' },
} satisfies Record<string, Key>;
type Id = keyof typeof KEYS;

type Slot = [Id, number, 'kept' | 'evicted' | 'focus'];

const keyKind = (id: Id) => (KEYS[id].ttl === '-1' ? R.value : R.ttl);

const memory = (slots: Slot[]): Block[] =>
  slots.map(([id, tile, how]) =>
    tup(id, tile, how === 'evicted' ? R.gone : keyKind(id), KEYS[id].label, { focus: how !== 'kept' }),
  );

/** The write waiting on the separate tile: pending, or refused. */
const incoming = (id: Id, refused = false): Block =>
  tup(id, 1, refused ? R.gone : R.pending, KEYS[id].label, { x0: NEW_X, focus: true });

const client = (focus = false): Block => pillar('client', 5.6, -1.9, 'client', { kind: R.client, h: 1.3, focus });
const buffers = (focus = false): Block => pillar('buf', 1.4, -1.9, 'buffers', { kind: R.other, h: 1.1, focus });

const sends = (id: Id): Link[] => [{ id: `send-${id}`, from: id, to: 'client', kind: 'points' }];

const keyRow = (id: Id, state: InspectorRow['state'], label?: string) =>
  row([KEYS[id].name, KEYS[id].ttl, KEYS[id].idle], state, label);
const kept = (id: Id) =>
  keyRow(id, KEYS[id].ttl === '-1' ? 'live' : 'expiring', KEYS[id].ttl === '-1' ? 'kept' : 'has a TTL');

const FULL: Slot[] = [
  ['p1', 1, 'kept'],
  ['p2', 2, 'kept'],
  ['u7', 3, 'kept'],
  ['cart', 4, 'kept'],
  ['s4', 5, 'kept'],
  ['s9', 6, 'kept'],
];

export const lesson: Lesson = {
  slug: 'eviction-policies',
  module: 'memory',
  title: 'What happens when memory is full',
  summary:
    'Watch a Redis server reach its memory limit, refuse writes under the default policy, then make room by removing keys under other policies, each choosing a different key. These are maxmemory and eviction policies.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'A key with a deadline'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, numbers: false, label: 'memory · maxmemory' },
      { x: NEW_X, y: 0, cols: 1, rows: 1, numbers: false, label: 'new' },
    ],
    legend: legend(['value', 'key'], ['ttl', 'has a TTL'], ['pending', 'new write'], ['gone', 'evicted'], 'client', [
      'other',
      'buffers',
    ]),
    inspector: {
      title: 'Keys in memory',
      hint: 'from <code>TTL</code> and <code>OBJECT IDLETIME</code>; seconds are examples',
      columns: ['key', 'TTL (s)', 'idle (s)'],
    },
    steps: [
      {
        title: 'No limit by default',
        body: `<p>A Redis server keeps every key in RAM, and by default it has no limit. <code>maxmemory</code> is <code>0</code> on 64-bit systems, which means "use as much as you like". Four keys sit in memory and Redis is far from trouble.</p>
<p>Without a limit, a cache that only grows keeps taking RAM until the machine runs out. Then the operating system starts swapping pages to disk, which makes every command slow, or stops the process.</p>`,
        code: `redis-cli CONFIG GET maxmemory
# 1) "maxmemory"
# 2) "0"
redis-cli INFO memory | grep used_memory_human
# for example used_memory_human:1.02M`,
        blocks: [
          ...memory([
            ['p1', 1, 'kept'],
            ['p2', 2, 'kept'],
            ['u7', 3, 'kept'],
            ['cart', 4, 'kept'],
          ]),
          client(),
        ],
        rows: [kept('p1'), kept('p2'), kept('u7'), kept('cart')],
      },
      {
        title: 'maxmemory sets a ceiling',
        body: `<p><code>maxmemory</code> is the most memory, in bytes, that Redis may use for data. You can set it in <code>redis.conf</code> or at runtime. The row of six tiles is that limit; each key here takes one tile.</p>
<p>Two session keys with a TTL fill the last tiles. Redis compares <code>used_memory</code>, the bytes it has allocated, with the limit before it runs each command. Here <code>used_memory</code> is already just over the limit, so the next write has no room.</p>`,
        code: `redis-cli CONFIG SET maxmemory 100mb
redis-cli INFO memory | grep -E '^(used_memory|maxmemory):'
# for example used_memory:104858200
#             maxmemory:104857600`,
        blocks: [
          ...memory([
            ['p1', 1, 'kept'],
            ['p2', 2, 'kept'],
            ['u7', 3, 'kept'],
            ['cart', 4, 'kept'],
            ['s4', 5, 'focus'],
            ['s9', 6, 'focus'],
          ]),
          client(),
        ],
        rows: [kept('p1'), kept('p2'), kept('u7'), kept('cart'), kept('s4'), kept('s9')],
      },
      {
        title: 'noeviction refuses the write',
        body: `<p>What Redis does at the limit is the <em>eviction policy</em>, set with <code>maxmemory-policy</code>. The default is <code>noeviction</code>: remove nothing, and refuse any command that could use more memory.</p>
<p>The client sends <code>SET page:3</code> and gets an <code>OOM</code> error. Reads such as <code>GET</code> still work, and so does <code>DEL</code>. For a cache that is usually wrong, but for data you cannot lose it is the safe choice.</p>`,
        code: `redis-cli CONFIG GET maxmemory-policy
# 2) "noeviction"
redis-cli SET page:3 "<html>…"
# (error) OOM command not allowed when used memory > 'maxmemory'.`,
        ask: {
          kind: 'choose',
          prompt:
            'Used memory is over <code>maxmemory</code>, and the eviction policy is still the default. A client sends <code>SET page:3</code>. What happens?',
          options: [
            'Redis evicts the idlest key, then runs the SET',
            'Redis refuses the SET with an OOM error',
            'Redis evicts a random key, then runs the SET',
          ],
          answer: 1,
          explain:
            'The default policy, <code>noeviction</code>, never removes keys, so Redis refuses commands that could use more memory and keeps serving reads.',
        },
        blocks: [...memory(FULL), incoming('w1', true), client(true)],
        links: sends('w1'),
        rows: [...FULL.map(([id]) => kept(id)), row(['page:3', '—', '—'], 'dead', 'refused')],
      },
      {
        title: 'allkeys-lru removes the idlest key',
        body: `<p>Switch the policy to <code>allkeys-lru</code> and send the same <code>SET</code>. Before running it, Redis now frees memory by deleting keys until it is under the limit again. Deleting a key to make room is called <em>eviction</em>.</p>
<p>LRU means least recently used. Among all keys, Redis looks for one that no client has touched for the longest time: <code>page:1</code>, idle for 900 seconds. How it finds that key without checking every one is the next lesson.</p>`,
        code: `redis-cli CONFIG SET maxmemory-policy allkeys-lru
redis-cli OBJECT IDLETIME page:1
# for example (integer) 900
redis-cli SET page:3 "<html>…"`,
        blocks: [...memory([['p1', 1, 'evicted'], ...FULL.slice(1)]), incoming('w1'), client(true)],
        links: sends('w1'),
        rows: [
          keyRow('p1', 'dead', 'evicted'),
          ...FULL.slice(1).map(([id]) => kept(id)),
          row(['page:3', '—', '—'], 'new', 'waiting'),
        ],
      },
      {
        title: 'Then the command runs',
        body: `<p>With <code>page:1</code> gone, memory is under the limit, so <code>SET page:3</code> runs and replies <code>OK</code>. The client never learns that a key was evicted. <code>evicted_keys</code> in <code>INFO stats</code> counts every one.</p>
<p>The check happens before a command, not during it. One command that adds a lot at once, such as a large <code>SUNIONSTORE</code>, can push memory well past the limit, and Redis evicts afterwards, before the next command.</p>`,
        code: `redis-cli SET page:3 "<html>…"
# OK
redis-cli INFO stats | grep evicted_keys
# evicted_keys:1`,
        blocks: [...memory([['w1', 1, 'focus'], ...FULL.slice(1)]), client()],
        rows: [keyRow('w1', 'live', 'new key'), ...FULL.slice(1).map(([id]) => kept(id))],
      },
      {
        title: 'volatile-lru spares keys without TTL',
        body: `<p>The <code>volatile-</code> policies only evict keys that have a TTL. Keys without one are never touched, which suits a server that holds a cache and a few permanent keys.</p>
<p>With <code>volatile-lru</code>, a new <code>session:5</code> makes Redis look only at <code>session:4</code> and <code>session:9</code>. <code>session:4</code> has been idle longest, so it goes, even though <code>cart:7</code> is idler. If no key had a TTL, a volatile policy would act like <code>noeviction</code>.</p>`,
        code: `redis-cli CONFIG SET maxmemory-policy volatile-lru
redis-cli SET session:5 "dave" EX 1800`,
        ask: {
          kind: 'choose',
          prompt:
            'The policy becomes <code>volatile-lru</code>, which evicts only keys that have a TTL. If no key in memory had a TTL, what would happen to a new write?',
          options: [
            'Redis refuses it with an OOM error',
            'Redis evicts the idlest key anyway',
            'Redis evicts a random key instead',
          ],
          answer: 0,
          explain:
            'A <code>volatile-</code> policy chooses only among keys with a TTL, so with none it frees nothing and refuses the write, just like <code>noeviction</code>.',
        },
        blocks: [
          ...memory([
            ['w1', 1, 'kept'],
            ['p2', 2, 'kept'],
            ['u7', 3, 'kept'],
            ['cart', 4, 'focus'],
            ['s4', 5, 'evicted'],
            ['s9', 6, 'focus'],
          ]),
          incoming('w2'),
          client(true),
        ],
        links: sends('w2'),
        rows: [
          kept('w1'),
          kept('p2'),
          kept('u7'),
          row([KEYS.cart.name, '-1', '300'], 'live', 'no TTL, safe'),
          keyRow('s4', 'dead', 'evicted'),
          kept('s9'),
          row(['session:5', '1800', '—'], 'new', 'waiting'),
        ],
      },
      {
        title: 'Other ways to choose a key',
        body: `<p><code>volatile-ttl</code> evicts the key with a TTL whose deadline is nearest. For the next write that is <code>session:9</code>, 30 seconds from expiring anyway. The <code>random</code> policies pick any key, or any key with a TTL. The <code>lfu</code> policies evict keys used least often.</p>
<p>That makes eight policies: <code>noeviction</code>, and LRU, LFU and random each for all keys or volatile keys only, plus <code>volatile-ttl</code>. Redis 8.6 added two more, <code>allkeys-lrm</code> and <code>volatile-lrm</code>, which count only writes as use.</p>`,
        code: `redis-cli CONFIG SET maxmemory-policy volatile-ttl
redis-cli TTL session:9
# for example (integer) 30
redis-cli SET page:4 "<html>…"`,
        blocks: [
          ...memory([
            ['w1', 1, 'kept'],
            ['p2', 2, 'kept'],
            ['u7', 3, 'kept'],
            ['cart', 4, 'kept'],
            ['w2', 5, 'kept'],
            ['s9', 6, 'evicted'],
          ]),
          incoming('w3'),
          client(true),
        ],
        links: sends('w3'),
        rows: [
          kept('w1'),
          kept('p2'),
          kept('u7'),
          kept('cart'),
          kept('w2'),
          keyRow('s9', 'dead', 'evicted'),
          row(['page:4', '—', '—'], 'new', 'waiting'),
        ],
      },
      {
        title: 'Leave room for buffers',
        body: `<p>Redis also holds data that is not keys: the output buffers that feed replicas and the buffer of the append-only file. These are left out when Redis compares memory with <code>maxmemory</code>. Otherwise every eviction, which itself adds a <code>DEL</code> to those buffers, could trigger another one.</p>
<p>So the process can use more than <code>maxmemory</code>. Set the limit below the RAM you have, and check <code>mem_not_counted_for_evict</code> to see how much room these buffers need.</p>`,
        code: `redis-cli INFO memory | grep mem_not_counted_for_evict
# for example mem_not_counted_for_evict:0
# with replicas attached or the AOF on, this grows`,
        blocks: [
          ...memory([
            ['w1', 1, 'kept'],
            ['p2', 2, 'kept'],
            ['u7', 3, 'kept'],
            ['cart', 4, 'kept'],
            ['w2', 5, 'kept'],
            ['w3', 6, 'focus'],
          ]),
          client(),
          buffers(true),
        ],
        rows: [
          kept('w1'),
          kept('p2'),
          kept('u7'),
          kept('cart'),
          kept('w2'),
          keyRow('w3', 'live', 'new key'),
          row(['replica and AOF buffers', '—', '—'], 'neutral', 'not counted'),
        ],
      },
    ],
  },
  takeaways: [
    'maxmemory is 0 by default on 64-bit systems: no limit. Set it so a growing cache cannot exhaust the machine.',
    'maxmemory-policy decides what happens at the limit; the default, noeviction, refuses writes with an OOM error and still serves reads.',
    'Before each command, Redis evicts keys until it is under the limit; one large command can overshoot it, and evicted_keys counts the evictions.',
    'allkeys- policies may evict any key; volatile- policies only keys with a TTL, and act like noeviction when there are none.',
    'Replication and AOF buffers are not counted against maxmemory, so leave RAM free for them.',
  ],
  further: [
    { label: 'Key eviction', href: 'https://redis.io/docs/latest/develop/reference/eviction/' },
    { label: 'redis.conf: MEMORY MANAGEMENT', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
    { label: 'src/evict.c', href: 'https://github.com/redis/redis/blob/unstable/src/evict.c' },
  ],
};
