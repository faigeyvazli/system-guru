import type { Block } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the 32-bit transaction id space drawn as a ring of 16 tiles around a 5 × 5 floor.
 * Each tile covers 2^32 / 16 = 268,435,456 ids. The tile the counter is on carries a flat
 * "now" marker; the 8 tiles ahead of it (2^31 ids) carry "future" markers. Rows stand on the
 * tile of their xmin. Marker ids are per tile, so only the markers that change animate.
 */

const RING: [number, number][] = [
  [0, 0],
  [1, 0],
  [2, 0],
  [3, 0],
  [4, 0],
  [4, 1],
  [4, 2],
  [4, 3],
  [4, 4],
  [3, 4],
  [2, 4],
  [1, 4],
  [0, 4],
  [0, 3],
  [0, 2],
  [0, 1],
];
const TILE = 268_435_456;
const xidAt = (p: number) => 100 + p * TILE;
const fmt = (n: number) => n.toLocaleString('en-US');

const flat = (id: string, p: number, kind: Block['kind'], label = ''): Block => {
  const [x, y] = RING[p % 16];
  return { id, x: x + 0.05, y: y + 0.05, w: 0.9, d: 0.9, h: 0.06, kind, label };
};

/** The counter at ring position p, plus the half of the ring that counts as the future. */
const clock = (p: number): Block[] => {
  const blocks = [flat('now', p, 'txn', 'now')];
  for (let k = 1; k <= 8; k++) blocks.push(flat(`f${(p + k) % 16}`, p + k, 'future'));
  return blocks;
};

const rowOn = (id: string, p: number, kind: Block['kind'], label: string, focus = false): Block => {
  const [x, y] = RING[p % 16];
  return { id, x: x + 0.22, y: y + 0.22, z: 0.06, w: 0.56, d: 0.56, h: 0.5, kind, label, focus };
};

const A = 100;
const B = 1_073_742_000;

export const lesson: Lesson = {
  slug: 'xid-wraparound',
  module: 'disk',
  title: 'The 4-billion counter',
  summary:
    'Transaction ids are 32 bits and run in a circle. See why an old row could one day look like it comes from the future, and how freezing makes sure it never does.',
  minutes: 9,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['Why UPDATE writes a new row', 'Who cleans up old rows'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 5, rows: 5, numbers: false, label: 'xid ring · tile ≈ 268 million ids' }],
    legend: [
      { kind: 'txn', label: 'the counter now' },
      { kind: 'future', label: 'counts as the future' },
      { kind: 'live', label: 'row' },
      { kind: 'frozen', label: 'frozen row' },
      { kind: 'dead', label: 'would look new' },
      { kind: 'snapshot', label: 'open transaction' },
    ],
    inspector: {
      title: 'Rows and their age',
      hint: 'xmin as written in the row header; age = how far the counter has moved since',
      columns: ['row', 'xmin', 'age'],
    },
    steps: [
      {
        title: 'Transaction ids are a 32-bit counter',
        body: `<p>Every writing transaction takes the next number from one counter, the transaction id. It is 32 bits wide, so after about 4.2 billion numbers it wraps around to the start, skipping a few reserved ids. Think of it as a ring.</p>
<p>Each tile here covers about 268 million ids. Row A was written by transaction 100, right where the counter is now. Rows store only these 32 bits.</p>`,
        code: `INSERT INTO t VALUES ('A');
SELECT xmin, * FROM t;  -- 100 | A`,
        blocks: [...clock(0), rowOn('A', 0, 'live', 'A', true)],
        rows: [row(['A', fmt(A), '0'], 'live')],
      },
      {
        title: 'Half the ring is the past',
        body: `<p>PostgreSQL compares ids around the ring, not as plain numbers. Seen from the counter, the 2.1 billion ids behind it are the past and the 2.1 billion ahead are the future.</p>
<p>A row whose <code>xmin</code> is in the past was created before you, so you can see it. A billion transactions later, row A is a quarter of the ring behind the counter: still visible. <code>age()</code> tells you how far behind.</p>`,
        code: `SELECT xmin, age(xmin) FROM t;
--  xmin |    age
--   100 | 1073741824`,
        blocks: [...clock(4), rowOn('A', 0, 'live', 'A')],
        rows: [row(['A', fmt(A), fmt(xidAt(4) - A)], 'live')],
      },
      {
        title: 'Go too far and an old row looks new',
        body: `<p>Suppose nothing else happened. Once the counter is more than 2<sup>31</sup> ids, about 2.1 billion, past row A, A's <code>xmin</code> falls into the future half of the ring.</p>
<p>Every query would then believe A was written by a transaction that has not happened yet, and A would disappear from every result. This is <em>transaction id wraparound</em>. PostgreSQL makes sure it never gets this far, as the next steps show.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'The counter keeps moving until it is more than 2.1 billion ids past row A, and nothing freezes A. What do queries see?',
          options: [
            'Row A, as before, because its <code>xmin</code> never changes',
            'Row A is missing, because its <code>xmin</code> now counts as the future',
            'An error on every query that reads row A',
          ],
          answer: 1,
          explain:
            'Ids are compared around the ring, so once A is more than half the ring behind, its <code>xmin</code> lands in the future half.',
        },
        blocks: [...clock(8), rowOn('A', 0, 'dead', 'A', true)],
        rows: [row(['A', fmt(A), `> ${fmt(xidAt(8) - A)}`], 'warning', 'looks new')],
      },
      {
        title: 'Freezing takes a row off the clock',
        body: `<p>Rewind to when the counter was at 1 billion. When VACUUM visits a page, it <em>freezes</em> old rows: it sets a flag in the row header meaning "visible to everyone, forever". After that, the row's <code>xmin</code> is never compared again, so it no longer matters where the counter is.</p>
<p>VACUUM freezes at least the rows older than <code>vacuum_freeze_min_age</code>, 50 million ids by default. Row A, a billion behind, qualifies.</p>`,
        code: `VACUUM t;  -- freezes at least the rows older than 50 million ids

SHOW vacuum_freeze_min_age;  -- 50000000`,
        blocks: [...clock(4), rowOn('A', 0, 'frozen', 'A', true)],
        rows: [row(['A', fmt(A), 'not compared'], 'frozen')],
      },
      {
        title: 'Each table tracks its oldest unfrozen row',
        body: `<p>Right after that VACUUM, transaction 1,073,742,000 inserts row B, and the counter moves on another 268 million. B is not frozen yet.</p>
<p>Each table records the oldest id that might still be unfrozen in it, called <code>relfrozenxid</code>. Its age is how far the counter has moved since. PostgreSQL watches that number for every table.</p>`,
        code: `SELECT relname, age(relfrozenxid)
FROM pg_class WHERE relname = 't';
--  t | 268435456   (PostgreSQL 15+; about 318 million on 13 and 14)`,
        blocks: [...clock(5), rowOn('A', 0, 'frozen', 'A'), rowOn('B', 4, 'live', 'B', true)],
        rows: [row(['A', fmt(A), 'not compared'], 'frozen'), row(['B', fmt(B), fmt(xidAt(5) - B)], 'live')],
      },
      {
        title: 'Autovacuum steps in at 200 million',
        body: `<p>When a table's <code>age(relfrozenxid)</code> passes <code>autovacuum_freeze_max_age</code>, 200 million by default, autovacuum runs a vacuum on it to prevent wraparound. It does this even if autovacuum is turned off.</p>
<p>This table is at 268 million, so that vacuum runs and freezes row B. The table's age drops back down, far from the 2.1 billion limit.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            "The table's <code>age(relfrozenxid)</code> has passed <code>autovacuum_freeze_max_age</code>, so autovacuum starts a freezing vacuum. Which row does it freeze?",
          answer: 'B',
          explain:
            'Row A is already frozen, so B is the only row whose <code>xmin</code> still counts against the table age.',
        },
        code: `SHOW autovacuum_freeze_max_age;  -- 200000000

SELECT relname, last_autovacuum
FROM pg_stat_user_tables WHERE relname = 't';`,
        blocks: [
          ...clock(5),
          rowOn('A', 0, 'frozen', 'A'),
          rowOn('B', 4, 'frozen', 'B', true),
          pillar('auto', 1.7, 2.5, 'autovacuum', { focus: true }),
        ],
        rows: [row(['A', fmt(A), 'not compared'], 'frozen'), row(['B', fmt(B), 'not compared'], 'frozen')],
      },
      {
        title: 'What can block freezing',
        body: `<p>VACUUM can only freeze rows older than the oldest transaction that is still open. A transaction left open for days, an abandoned replication slot or a forgotten prepared transaction all hold it back, and the age keeps climbing.</p>
<p>As the oldest age nears the 2.1 billion limit, PostgreSQL logs warnings. Close to the end, it stops handing out new transaction ids, so no writes can run, until a VACUUM has frozen the old rows. Check the oldest age per database regularly.</p>`,
        code: `SELECT datname, age(datfrozenxid)
FROM pg_database ORDER BY 2 DESC;`,
        blocks: [
          ...clock(7),
          rowOn('A', 0, 'frozen', 'A'),
          rowOn('B', 4, 'frozen', 'B'),
          rowOn('C', 5, 'live', 'C', true),
          pillar('open', 1.7, 2.5, 'idle tx', { kind: 'snapshot', h: 1.1, focus: true }),
        ],
        rows: [
          row(['A', fmt(A), 'not compared'], 'frozen'),
          row(['B', fmt(B), 'not compared'], 'frozen'),
          row(['C', fmt(xidAt(5)), fmt(xidAt(7) - xidAt(5))], 'warning', 'stuck'),
        ],
      },
    ],
  },
  takeaways: [
    'Transaction ids are 32 bits and compared around a ring: 2.1 billion behind is the past, 2.1 billion ahead is the future.',
    'A row left unfrozen for 2.1 billion transactions would look like it came from the future. That is wraparound.',
    'VACUUM freezes old rows, marking them visible to everyone, so their xmin no longer matters.',
    'Autovacuum forces a freezing vacuum on any table older than autovacuum_freeze_max_age (200 million), even with autovacuum off.',
    'Long-open transactions, abandoned replication slots and prepared transactions block freezing. Monitor age(datfrozenxid).',
  ],
  further: [
    {
      label: 'Preventing transaction ID wraparound failures',
      href: 'https://www.postgresql.org/docs/current/routine-vacuuming.html#VACUUM-FOR-WRAPAROUND',
    },
    { label: 'Transactions and identifiers', href: 'https://www.postgresql.org/docs/current/transaction-id.html' },
    {
      label: 'Freezing settings',
      href: 'https://www.postgresql.org/docs/current/runtime-config-vacuum.html#GUC-VACUUM-FREEZE-MIN-AGE',
    },
  ],
};
