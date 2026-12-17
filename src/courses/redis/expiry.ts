import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: two single-row floors. Back: the keyspace of db 0, one key per tile (page, s:1, s:2, s:3, cnt).
 * Front (y = 2): the expires table, one flat deadline in the same column as the key it belongs to.
 * Behind the keyspace stand a client, the server's timer (cron) and, at the end, a replica.
 * A key with a deadline is drawn in the TTL colour; once removed it turns to the gone colour and then sinks out.
 */

const EXP_Y = 2;

type KeyState = 'plain' | 'ttl' | 'gone';
const KEY_KIND = { plain: R.value, ttl: R.ttl, gone: R.gone } as const;

const LABEL = { page: 'page', s1: 's:1', s2: 's:2', s3: 's:3', cnt: 'cnt' } as const;
const TILE = { page: 1, s1: 2, s2: 3, s3: 4, cnt: 5 } as const;
type Name = keyof typeof LABEL;

interface K {
  name: Name;
  state: KeyState;
  /** Label of the deadline in the expires table; omit for no deadline. */
  deadline?: string;
  deadlineGone?: boolean;
  focus?: boolean;
}

const k = (name: Name, state: KeyState, deadline?: string, focus = false, deadlineGone = false): K => ({
  name,
  state,
  deadline,
  focus,
  deadlineGone,
});

const keyBlocks = (keys: K[]): Block[] =>
  keys.flatMap((key) => {
    const blocks: Block[] = [tup(key.name, TILE[key.name], KEY_KIND[key.state], LABEL[key.name], { focus: key.focus })];
    if (key.deadline)
      blocks.push({
        ...tup(`d-${key.name}`, TILE[key.name], key.deadlineGone ? R.gone : R.later, key.deadline, {
          y0: EXP_Y,
          focus: key.focus,
        }),
        h: 0.12,
      });
    return blocks;
  });

const client = (focus = false): Block => pillar('client', 0.4, -1.9, 'client', { kind: R.client, h: 1.3, focus });
const cron = (focus = false): Block => pillar('cron', 2.6, -1.9, 'cron', { kind: R.helper, h: 1.1, focus });
const replica = (focus = false): Block => pillar('replica', 4.8, -1.9, 'replica', { kind: R.replica, h: 1.1, focus });

const r = (key: string, ttl: string, note: string, state: InspectorRow['state'], label?: string) =>
  row([key, ttl, note], state, label);

export const lesson: Lesson = {
  slug: 'expiry',
  module: 'memory',
  title: 'A key with a deadline',
  summary:
    'Watch Redis give a key a deadline, keep it in memory after the deadline passes, and remove it when a client reads it or when a timer finds it. This is TTL with lazy and active expiry.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'Every key lives in one hash table'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 5, rows: 1, numbers: false, label: 'keyspace · db0' },
      { x: 0, y: EXP_Y, cols: 5, rows: 1, numbers: false, label: 'expires' },
    ],
    legend: legend(
      ['value', 'no TTL'],
      ['ttl', 'TTL'],
      ['later', 'deadline'],
      ['gone', 'removed'],
      'client',
      ['helper', 'timer'],
      ['replica', 'replica'],
    ),
    inspector: {
      title: 'Keys and their deadlines',
      hint: 'from <code>TTL</code>; seconds are examples',
      columns: ['key', 'TTL', 'note'],
    },
    steps: [
      {
        title: 'Keys live until deleted',
        body: `<p>A new key in Redis has no end date. <code>page:home</code> and <code>counter</code> stay in memory until a client runs <code>DEL</code> on them, however long that takes.</p>
<p>The <code>TTL</code> command asks how many seconds a key has left. It answers <code>-1</code> when the key exists but has no deadline, and <code>-2</code> when the key does not exist at all. Both keys here answer <code>-1</code>.</p>`,
        code: `redis-cli SET page:home "<html>…"
redis-cli TTL page:home
# (integer) -1
redis-cli TTL nosuchkey
# (integer) -2`,
        blocks: [...keyBlocks([k('page', 'plain', undefined, true), k('cnt', 'plain', undefined, true)]), client()],
        rows: [r('page:home', '-1', 'no deadline', 'live'), r('counter', '-1', 'no deadline', 'live')],
      },
      {
        title: 'A deadline in a second table',
        body: `<p>Three users log in, and each session key gets a deadline with <code>EX</code>. The deadline is the key's <em>time to live</em>, or TTL. Redis does not store "60 seconds". It stores the moment the key ends, as a Unix time in milliseconds.</p>
<p>That moment goes into a second table of the database, <code>expires</code>, which lists only keys with a deadline. <code>EXPIRETIME</code> (Redis 7.0 and later) prints the stored moment in seconds.</p>`,
        code: `redis-cli SET session:1 alice EX 60
redis-cli SET session:2 bob EX 30
redis-cli SET session:3 carol EX 300
redis-cli EXPIRETIME session:1
# a Unix time in seconds, for example (integer) 1797436860`,
        ...(() => {
          const keys = [
            k('page', 'plain'),
            k('s1', 'ttl', '60s', true),
            k('s2', 'ttl', '30s', true),
            k('s3', 'ttl', '300s', true),
            k('cnt', 'plain'),
          ];
          return {
            blocks: [...keyBlocks(keys), client()],
            rows: [
              r('page:home', '-1', 'no deadline', 'live'),
              r('session:1', '60', 'deadline stored', 'expiring', 'has a TTL'),
              r('session:2', '30', 'deadline stored', 'expiring', 'has a TTL'),
              r('session:3', '300', 'deadline stored', 'expiring', 'has a TTL'),
              r('counter', '-1', 'no deadline', 'live'),
            ],
          };
        })(),
      },
      {
        title: 'Which writes keep the deadline',
        body: `<p>A deadline stays while commands change the value in place. <code>INCR</code>, <code>LPUSH</code> or <code>HSET</code> leave it alone. Commands that replace the whole value remove it: a plain <code>SET</code>, <code>GETSET</code> or a <code>*STORE</code> command.</p>
<p>So <code>counter</code> below keeps its 90 seconds after <code>INCR</code>. A later <code>SET counter 0</code> would make it permanent again, unless the <code>SET</code> carries <code>KEEPTTL</code>. <code>PERSIST</code> removes a deadline on purpose.</p>`,
        code: `redis-cli EXPIRE counter 90
redis-cli INCR counter
redis-cli TTL counter
# (integer) 90  (or a second less)
redis-cli SET counter 0 KEEPTTL   # keeps the deadline`,
        ask: {
          kind: 'choose',
          prompt:
            'The client runs <code>EXPIRE counter 90</code>, then <code>INCR counter</code>. What happens to the deadline?',
          options: ['It stays as it was', 'INCR removes it', 'INCR restarts it at 90 seconds'],
          answer: 0,
          explain:
            '<code>INCR</code> changes the value in place, so the deadline stays; commands that delete or replace the whole value, such as <code>DEL</code> or <code>SET</code>, clear it, and so does <code>PERSIST</code>.',
        },
        ...(() => {
          const keys = [
            k('page', 'plain'),
            k('s1', 'ttl', '58s'),
            k('s2', 'ttl', '28s'),
            k('s3', 'ttl', '298s'),
            k('cnt', 'ttl', '90s', true),
          ];
          return {
            blocks: [...keyBlocks(keys), client()],
            rows: [
              r('page:home', '-1', 'no deadline', 'live'),
              r('session:1', '58', 'deadline stored', 'expiring', 'has a TTL'),
              r('session:2', '28', 'deadline stored', 'expiring', 'has a TTL'),
              r('session:3', '298', 'deadline stored', 'expiring', 'has a TTL'),
              r('counter', '90', 'INCR kept it', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
      {
        title: 'The deadline passes quietly',
        body: `<p>A minute later the deadlines of <code>session:1</code> and <code>session:2</code> are in the past. Redis keeps no timer per key, so at the deadline nothing happens. Both keys stay in memory, with their values, until something deletes them.</p>
<p>They are now <em>expired</em>: logically gone, not yet removed. One of two mechanisms removes them. In a small database the second one finds them within a fraction of a second; with millions of keys that have a TTL it can take longer.</p>`,
        code: `# 65 seconds after the SET commands
redis-cli INFO stats | grep expired_stale_perc
# Redis's own estimate of the share of keys with a TTL that
# are expired but still in memory, for example 0.00`,
        ...(() => {
          const keys = [
            k('page', 'plain'),
            k('s1', 'ttl', 'past', true),
            k('s2', 'ttl', 'past', true),
            k('s3', 'ttl', '235s'),
            k('cnt', 'ttl', '27s'),
          ];
          return {
            blocks: [...keyBlocks(keys), client()],
            rows: [
              r('page:home', '-1', 'no deadline', 'live'),
              r('session:1', '—', 'expired, still in memory', 'warning', 'expired'),
              r('session:2', '—', 'expired, still in memory', 'warning', 'expired'),
              r('session:3', '235', 'deadline ahead', 'expiring', 'has a TTL'),
              r('counter', '27', 'deadline ahead', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
      {
        title: 'A read deletes it: lazy expiry',
        body: `<p>A client sends <code>GET session:1</code>. Before Redis looks at the value, it compares the key's deadline with the clock. The deadline has passed, so Redis deletes the key and its deadline, then replies as if the key never existed.</p>
<p>This is <em>lazy expiry</em>: an expired key is removed the moment any command touches it. The client never sees stale data. Even <code>TTL</code> on that key would delete it and answer <code>-2</code>.</p>`,
        code: `redis-cli GET session:1
# (nil)
redis-cli EXISTS session:1
# (integer) 0`,
        ask: {
          kind: 'choose',
          prompt:
            'The deadline of <code>session:1</code> has passed, but the key is still in memory. A client sends <code>GET session:1</code>. What does it get?',
          options: [
            '<code>alice</code>, the stored value',
            '<code>alice</code>, until the timer deletes the key',
            '<code>(nil)</code>, no value',
          ],
          answer: 2,
          explain:
            'Before a command uses a key, Redis compares its deadline with the clock and deletes an expired key on the spot, so the client never sees stale data.',
        },
        ...(() => {
          const keys = [
            k('page', 'plain'),
            k('s1', 'gone', 'past', true, true),
            k('s2', 'ttl', 'past'),
            k('s3', 'ttl', '235s'),
            k('cnt', 'ttl', '27s'),
          ];
          return {
            blocks: [...keyBlocks(keys), client(true)],
            links: [{ id: 'read', from: 's1', to: 'client', kind: 'points' as const }],
            rows: [
              r('page:home', '-1', 'no deadline', 'live'),
              r('session:1', '-2', 'deleted by the read', 'dead', 'removed'),
              r('session:2', '—', 'expired, still in memory', 'warning', 'expired'),
              r('session:3', '235', 'deadline ahead', 'expiring', 'has a TTL'),
              r('counter', '27', 'deadline ahead', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
      {
        title: 'A timer finds it: active expiry',
        body: `<p>Nobody reads <code>session:2</code> again, so lazy expiry alone would keep it forever. A second mechanism covers that. Ten times a second by default (<code>hz 10</code>), the main thread runs a timer job between commands.</p>
<p>Part of that job is <em>active expiry</em>. It walks a little further through the <code>expires</code> table each time, about 20 keys per database, and deletes every key it finds past its deadline. Here it reaches <code>session:2</code> and removes it.</p>`,
        code: `redis-cli CONFIG GET hz
# 1) "hz"
# 2) "10"
redis-cli INFO stats | grep expired_keys
# expired_keys:2   (session:1 by the read, session:2 by the timer)`,
        ...(() => {
          const keys = [
            k('page', 'plain'),
            k('s2', 'gone', 'past', true, true),
            k('s3', 'ttl', '235s', true),
            k('cnt', 'ttl', '27s', true),
          ];
          return {
            blocks: [...keyBlocks(keys), client(), cron(true)],
            rows: [
              r('page:home', '-1', 'not in expires', 'live'),
              r('session:2', '-2', 'deleted by the timer', 'dead', 'removed'),
              r('session:3', '235', 'checked, kept', 'expiring', 'has a TTL'),
              r('counter', '27', 'checked, kept', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
      {
        title: 'How hard the timer tries',
        body: `<p>Active expiry checks a sample, not every key. If more than 10% of the keys it just checked had expired, it assumes many more are waiting and checks another batch. It stops when the share drops, or when it has used 25% of the time between two runs: 25 ms of every 100 ms.</p>
<p>So a few expired keys may sit in memory for a while. <code>active-expire-effort</code>, from 1 (default) to 10, makes the timer check more keys and accept fewer stale ones, at a cost in CPU.</p>`,
        code: `redis-cli CONFIG GET active-expire-effort
# 1) "active-expire-effort"
# 2) "1"
redis-cli INFO keyspace
# for example db0:keys=3,expires=2,avg_ttl=…`,
        ...(() => {
          const keys = [k('page', 'plain'), k('s3', 'ttl', '230s'), k('cnt', 'ttl', '22s')];
          return {
            blocks: [...keyBlocks(keys), client(), cron(true)],
            rows: [
              r('page:home', '-1', 'not in expires', 'live'),
              r('session:3', '230', 'none expired in sample', 'expiring', 'has a TTL'),
              r('counter', '22', 'none expired in sample', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
      {
        title: 'Replicas wait for a DEL',
        body: `<p>When the primary expires a key, by a read or by the timer, it also sends a <code>DEL</code> for that key to every replica, and writes it to the append-only file if one is on. A replica does not expire keys on its own. It keeps the deadlines and waits for that <code>DEL</code>.</p>
<p>This keeps every copy the same. Once a replica is promoted to primary, it starts expiring keys itself, using the deadlines it already holds.</p>`,
        code: `# on a replica
redis-cli -p 6380 INFO keyspace
# the same keys and expires counts as the primary
redis-cli -p 6380 TTL session:3
# the same deadline, for example (integer) 230`,
        ...(() => {
          const keys = [k('page', 'plain'), k('s3', 'ttl', '230s'), k('cnt', 'ttl', '22s')];
          return {
            blocks: [...keyBlocks(keys), client(), cron(), replica(true)],
            rows: [
              r('session:1', '—', 'DEL sent to replicas', 'dead', 'removed'),
              r('session:2', '—', 'DEL sent to replicas', 'dead', 'removed'),
              r('session:3', '230', 'deadline copied', 'expiring', 'has a TTL'),
              r('counter', '22', 'deadline copied', 'expiring', 'has a TTL'),
            ],
          };
        })(),
      },
    ],
  },
  takeaways: [
    'A TTL is stored as an absolute deadline in a second table, expires; TTL answers -1 for no deadline and -2 for no key.',
    'Commands that change a value in place keep its deadline; SET, GETSET and *STORE replace the value and drop it, unless SET has KEEPTTL.',
    'At the deadline nothing happens: an expired key stays in memory until a command touches it (lazy expiry) or the timer finds it (active expiry).',
    'Active expiry checks about 20 keys per database per run, repeats while more than 10% of them had expired, and stops at 25% of its time slot; active-expire-effort raises all three.',
    'Only the primary expires keys; it sends a DEL to replicas and the AOF, and replicas wait for it.',
  ],
  further: [
    { label: 'EXPIRE: how Redis expires keys', href: 'https://redis.io/docs/latest/commands/expire/' },
    { label: 'src/expire.c (activeExpireCycle)', href: 'https://github.com/redis/redis/blob/unstable/src/expire.c' },
    {
      label: 'redis.conf: active-expire-effort',
      href: 'https://github.com/redis/redis/blob/unstable/redis.conf',
    },
    { label: 'EXPIRETIME', href: 'https://redis.io/docs/latest/commands/expiretime/' },
  ],
};
