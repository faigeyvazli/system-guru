import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the keyspace of database 0 as two hash tables. Back: the old table, 4 buckets (columns 0 to 3). Front: the
 * new table, 8 buckets (columns 0 to 7). The back row of each floor holds the first key in a bucket; the row in front
 * of it holds the second key of a chain, with an arrow from the first to the second. A forked child stands behind the old table.
 * Each key keeps its id (its name) as it moves from the old table to the new one. Bucket numbers are examples: the hash seed is random at every start.
 * A key in old bucket b lands in new bucket b or b + 4, because the new table reads one more bit of the same hash.
 */

const Y = { old: 0, new: 5 } as const;
type Table = keyof typeof Y;
type Place = [name: string, table: Table, bucket: number, second?: boolean];

const keyBlock = ([name, table, bucket, second]: Place, focus: string[]): Block =>
  tup(name, bucket + 1, R.key, name, { y0: Y[table] + (second ? 1 : 0), focus: focus.includes(name) });

const chain = (from: string, to: string): Link => ({ id: `c-${to}`, from, to, kind: 'points' });

const child = (focus = false): Block => pillar('child', 2.2, -1.9, 'child', { kind: R.helper, h: 1.2, focus });

const rows = (places: Place[], rehashing: boolean, notes: Record<string, string> = {}): InspectorRow[] =>
  places.map(([name, table, bucket, second]) => {
    const cells = [name, table, String(bucket), notes[name] ?? (second ? 'second in its chain' : '—')];
    if (!rehashing) return row(cells, 'key', 'in table');
    return table === 'old' ? row(cells, 'expiring', 'not moved') : row(cells, 'live', 'moved');
  });

const scene = (places: Place[], focus: string[] = [], links: Link[] = []) => ({
  blocks: places.map((p) => keyBlock(p, focus)),
  links,
});

const S1: Place[] = [
  ['ant', 'old', 0],
  ['bee', 'old', 2],
  ['cat', 'old', 3],
];
const S2: Place[] = [
  ['dog', 'old', 0],
  ['ant', 'old', 0, true],
  ['bee', 'old', 2],
  ['cat', 'old', 3],
];
const S3: Place[] = [...S2, ['elk', 'new', 1]];
const S4: Place[] = [
  ['dog', 'old', 0],
  ['ant', 'old', 0, true],
  ['cat', 'old', 3],
  ['elk', 'new', 1],
  ['bee', 'new', 6],
];
const S5: Place[] = [
  ['cat', 'old', 3],
  ['dog', 'new', 0],
  ['elk', 'new', 1],
  ['ant', 'new', 4],
  ['bee', 'new', 6],
];
const S6: Place[] = [
  ['dog', 'new', 0],
  ['elk', 'new', 1],
  ['ant', 'new', 4],
  ['bee', 'new', 6],
  ['cat', 'new', 7],
];
const S7: Place[] = [
  ['owl', 'new', 0],
  ['dog', 'new', 0, true],
  ['elk', 'new', 1],
  ['fox', 'new', 2],
  ['gnu', 'new', 3],
  ['ant', 'new', 4],
  ['hen', 'new', 5],
  ['bee', 'new', 6],
  ['cat', 'new', 7],
];

export const lesson: Lesson = {
  slug: 'keyspace-rehash',
  module: 'core',
  title: 'Every key lives in one hash table',
  summary:
    'Watch five keys go into a table of 4 buckets, two of them share a bucket, and the table grow to 8 buckets one bucket at a time while commands keep running. This is the keyspace and its incremental rehashing.',
  minutes: 10,
  versions: 'Redis 7.4 to 8.10',
  prerequisites: ['Why one thread is fast enough'],
  scene: {
    floors: [
      {
        x: 0,
        y: Y.old,
        cols: 4,
        rows: 2,
        label: 'old · 4 buckets',
        colLabels: ['0', '1', '2', '3'],
        rowLabels: ['1st', '2nd'],
      },
      {
        x: 0,
        y: Y.new,
        cols: 8,
        rows: 2,
        label: 'new · 8 buckets',
        colLabels: ['0', '1', '2', '3', '4', '5', '6', '7'],
        rowLabels: ['1st', '2nd'],
      },
    ],
    legend: legend(['key', 'key'], ['helper', 'forked child']),
    inspector: {
      title: 'Keys in database 0',
      hint: 'bucket numbers are examples: Redis seeds its hash function at random on every start',
      columns: ['key', 'table', 'bucket', 'note'],
    },
    steps: [
      {
        title: 'The keyspace is a hash table',
        body: `<p>Every key in a Redis database sits in one <em>hash table</em>: an array of buckets plus a rule for picking a bucket. Redis runs the key's name through a hash function, SipHash, and keeps only the lowest bits of the result as the bucket number.</p>
<p>A new table has 4 buckets, so 2 bits decide: <code>ant</code> lands in bucket 0, <code>bee</code> in 2, <code>cat</code> in 3. Finding a key later costs the same single hash, however many keys there are. The front floor stays empty for now.</p>`,
        code: `redis-cli SET ant 1
redis-cli SET bee 2
redis-cli SET cat 3
redis-cli DBSIZE
# (integer) 3`,
        ...scene(S1, ['ant', 'bee', 'cat']),
        rows: rows(S1, false),
      },
      {
        title: 'Two keys share a bucket',
        body: `<p><code>dog</code> hashes to bucket 0, where <code>ant</code> already is. Redis does not look for another bucket. It links the keys into a <em>chain</em>, a short linked list, and puts the newest key at its head, so <code>dog</code> comes first and points to <code>ant</code>.</p>
<p>A lookup of <code>ant</code> now hashes to bucket 0, compares the name with <code>dog</code>, follows the link and finds <code>ant</code>. One extra comparison is cheap. Long chains would not be, so Redis keeps them short by growing the table.</p>`,
        code: `redis-cli SET dog 4
redis-cli GET ant
# "1"`,
        ...scene(S2, ['dog', 'ant'], [chain('dog', 'ant')]),
        rows: rows(S2, false, { dog: 'head of the chain', ant: 'second, after dog' }),
      },
      {
        title: 'A fifth key grows the table',
        body: `<p>4 keys now fill 4 buckets, one key per bucket on average. When <code>SET elk</code> arrives, Redis sees that ratio and allocates a second bucket array of 8 buckets, the next power of two above 5 keys.</p>
<p>It does not copy the 4 old keys now: on a table of millions that would stop every client for a long time. Instead it starts <em>incremental rehashing</em>, moving the keys over a little at a time. <code>elk</code>, the new key, goes straight into the new table, in bucket 1.</p>`,
        code: `redis-cli SET elk 5
redis-cli INFO keyspace
# db0:keys=5,expires=0,...`,
        ...scene(S3, ['elk'], [chain('dog', 'ant')]),
        rows: rows(S3, true, { elk: 'added during the move' }),
      },
      {
        title: 'Each command moves one bucket',
        body: `<p>While the move runs, every command that touches the table also moves one bucket of the old table. <code>GET bee</code> hashes to old bucket 2, which has not moved yet, so Redis moves that bucket first, then answers.</p>
<p>The new table reads 3 bits of the same hash instead of 2. So a key from old bucket 2 lands in new bucket 2 or 6, never anywhere else; <code>bee</code> goes to 6. Each command pays for a tiny part of the move.</p>`,
        code: `redis-cli GET bee
# "2"`,
        ...scene(S4, ['bee'], [chain('dog', 'ant')]),
        rows: rows(S4, true),
      },
      {
        title: 'A lookup checks both tables',
        body: `<p><code>GET elk</code> hashes to old bucket 1. That bucket is empty, so Redis moves the next bucket in line instead, bucket 0: <code>dog</code> goes to new bucket 0 and <code>ant</code> to new bucket 4, and their chain splits.</p>
<p>Then it searches: first old bucket 1, then new bucket 1, where it finds <code>elk</code>. Until the move ends, a key can be in either table, so a lookup may need two buckets instead of one. New keys go only into the new table, so the old one only ever empties.</p>`,
        code: `redis-cli GET elk
# "5"`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>GET elk</code> hashes to old bucket 1, which is empty. What does Redis move to the new table before it answers?',
          options: [
            'Nothing, since bucket 1 is empty',
            'Old bucket 0, with <code>dog</code> and <code>ant</code>',
            'Old bucket 3, with <code>cat</code>',
          ],
          answer: 1,
          explain:
            'Every command moves one bucket while the move runs; when its own old bucket is empty, Redis moves the first old bucket that still holds keys, here bucket 0.',
        },
        ...scene(S5, ['dog', 'ant', 'elk']),
        rows: rows(S5, true),
      },
      {
        title: 'An idle server finishes the move',
        body: `<p>If no commands arrive, the move would never end. So a timer helps: with <code>activerehashing yes</code>, the default, Redis spends up to 1 millisecond out of every 100 moving buckets. The last bucket, 3, moves: <code>cat</code> goes to new bucket 7.</p>
<p>When the old table is empty, Redis frees its bucket array and the new table becomes the only one. Until then both arrays use memory: growing from 1,048,576 to 2,097,152 buckets adds a 16 MB array, 8 bytes per bucket, while the old 8 MB one is still in use.</p>`,
        code: `redis-cli CONFIG GET activerehashing
# 1) "activerehashing"
# 2) "yes"
redis-cli MEMORY STATS | grep -A1 'rehashing'
# overhead.db.hashtable.rehashing
# 0
# db.dict.rehashing.count
# 0`,
        ...scene(S6, ['cat']),
        rows: rows(S6, false),
      },
      {
        title: 'A forked child holds growth back',
        body: `<p><code>BGSAVE</code> forks a <em>child process</em> that writes a snapshot of memory to disk. The child shares memory pages with Redis until one of them changes a page, so moving keys now would cost extra copies of pages.</p>
<p>While a child runs, Redis therefore avoids growing the table. It allows growth only once there are 4 keys per bucket. If 4 more keys arrive during the save, 9 keys share 8 buckets: <code>owl</code> chains in front of <code>dog</code>, and the table stays at 8 buckets.</p>`,
        code: `redis-cli BGSAVE
# Background saving started
redis-cli MSET fox 6 gnu 7 hen 8 owl 9
redis-cli DBSIZE
# (integer) 9`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>BGSAVE</code> starts a child process, and 4 more keys arrive while it runs: 9 keys in 8 buckets. What does the table do?',
          options: [
            'Stays at 8 buckets, and some keys share one',
            'Grows to 16 buckets, as it did at 5 keys',
            'Holds the new keys back until the save ends',
          ],
          answer: 0,
          explain:
            'While a child runs, Redis grows the table only once there are 4 keys per bucket, 32 keys here, so it does not copy memory pages it shares with the child.',
        },
        blocks: [...scene(S7, ['owl', 'dog']).blocks, child(true)],
        links: [chain('owl', 'dog')],
        rows: rows(S7, false, { owl: 'head of the chain', dog: 'second, after owl' }),
      },
    ],
  },
  takeaways: [
    'Each Redis database keeps every key in one hash table: SipHash of the key name, lowest bits as the bucket number, and a short chain when two keys share a bucket.',
    'When keys reach one per bucket, Redis allocates a table twice the size and moves keys over gradually: one bucket per command that touches the table, plus up to 1 ms in every 100 ms with activerehashing yes.',
    'During the move, new keys go only into the new table and a lookup may check both tables; both bucket arrays use memory until the old one is empty.',
    'While a child process runs (BGSAVE, an AOF rewrite), Redis avoids resizing until there are 4 keys per bucket, so it does not copy memory pages it shares with the child.',
  ],
  further: [
    { label: 'dict.c in redis/redis (8.10.0)', href: 'https://github.com/redis/redis/blob/8.10.0/src/dict.c' },
    { label: 'MEMORY STATS', href: 'https://redis.io/docs/latest/commands/memory-stats/' },
    {
      label: 'redis.conf: activerehashing',
      href: 'https://github.com/redis/redis/blob/8.10.0/redis.conf',
    },
  ],
};
