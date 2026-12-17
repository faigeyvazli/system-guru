import type { Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the accounts page after row 1 was updated three times (HOT chain 1 → 4 → 5 → 6).
 * Same ids as the previous lesson's idea: t1 is the version at pointer 1, and so on.
 */

const t2 = tup('t2', 2, 'live', '250');
const t3 = tup('t3', 3, 'live', '75');
const t6 = (focus = false) => tup('t6', 6, 'live', '200', { focus });
const chain: Link[] = [
  { id: 'c1', from: 't1', to: 't4', kind: 'ctid' },
  { id: 'c4', from: 't4', to: 't5', kind: 'ctid' },
  { id: 'c5', from: 't5', to: 't6', kind: 'ctid' },
];
const redirect: Link = { id: 'r1', from: 't1', to: 't6', kind: 'points' };

const cols = (ctid: string, xmin: string, xmax: string, data: string) => [ctid, xmin, xmax, data];
const r2 = row(cols('(0,2)', '740', '0', 'id=2 balance=250'), 'live');
const r3 = row(cols('(0,3)', '740', '0', 'id=3 balance=75'), 'live');
const r6 = row(cols('(0,6)', '743', '0', 'id=1 balance=200'), 'live');
const deadRows = [
  row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'dead'),
  r2,
  r3,
  row(cols('(0,4)', '741', '742', 'id=1 balance=180'), 'dead'),
  row(cols('(0,5)', '742', '743', 'id=1 balance=190'), 'dead'),
  r6,
];
const vacuumedRows = [
  row(cols('(0,1)', '', '', 'redirect → (0,6)'), 'redirect'),
  r2,
  r3,
  row(cols('(0,4)', '', '', ''), 'unused'),
  row(cols('(0,5)', '', '', ''), 'unused'),
  r6,
];

const unused = (ctid: string) => row(cols(ctid, '', '', ''), 'unused');

/** Step 6 says the same under both values; only the page differs. */
const autovacuum = {
  title: 'Autovacuum runs this for you',
  body: `<p>You rarely type VACUUM. Background workers called <em>autovacuum</em> vacuum a table once its dead versions pass a threshold: 50 rows plus 20% of the table, by default (PostgreSQL 18 also caps it at 100 million).</p>
<p>On a 100-million-row table that is 20 million dead rows before anyone cleans up. Big, busy tables usually get a lower setting of their own, so cleanup runs earlier and in smaller pieces.</p>`,
  code: `SELECT relname, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 5;

ALTER TABLE accounts SET (autovacuum_vacuum_scale_factor = 0.01);`,
};

export const lesson: Lesson = {
  slug: 'vacuum-cleans-up',
  module: 'disk',
  title: 'Who cleans up old rows',
  summary:
    'Dead row versions pile up until VACUUM removes them. See how HOT updates keep the chain on one page, what can stop cleanup, and why the file does not shrink.',
  minutes: 10,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['Why UPDATE writes a new row'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'accounts · page 0',
    legend: [
      { kind: 'live', label: 'visible' },
      { kind: 'dead', label: 'dead' },
      { kind: 'redirect', label: 'redirect pointer' },
      { kind: 'snapshot', label: 'open transaction' },
      { kind: 'txn', label: 'autovacuum' },
    ],
    inspector: {
      title: 'Row versions',
      hint: 'what <code>SELECT ctid, xmin, xmax, *</code> and pageinspect show',
      columns: ['ctid', 'xmin', 'xmax', 'data'],
    },
    whatIf: {
      label: 'index on balance',
      options: ['no', 'yes'],
      steps: {
        2: {
          title: 'An index on balance rules out HOT',
          body: `<p>Suppose <code>balance</code> had an index before the three updates. Each update changed an indexed column, so none of them could be a <em>HOT update</em> (heap-only tuple). The page still had room, so the new versions still landed on page 0.</p>
<p>The difference is in the indexes. Every version gets its own entry in each index, so the three updates added six entries. The primary-key index now holds four entries for id 1, one per version, and a lookup must check them against the heap to find the live one.</p>`,
          code: `CREATE INDEX ON accounts (balance);  -- before the three updates

SELECT n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables WHERE relname = 'accounts';
--  n_tup_upd | n_tup_hot_upd
--          3 |             0`,
          blocks: [
            tup('t1', 1, 'dead', '100'),
            t2,
            t3,
            tup('t4', 4, 'dead', '180', { focus: true }),
            tup('t5', 5, 'dead', '190', { focus: true }),
            t6(true),
          ],
          links: chain,
          rows: deadRows,
        },
        4: {
          title: 'VACUUM frees every dead pointer',
          body: `<p>Session D finishes, and VACUUM runs again. It removes the three dead versions, then deletes the index entries that point to them, and only then frees pointers 1, 4 and 5.</p>
<p>No redirect is needed this time. The live version at <code>(0,6)</code> has index entries of its own, so the entries that named <code>(0,1)</code> can simply go. The work moved to the indexes: VACUUM reads each index through to find the entries to delete.</p>`,
          code: `-- session D
COMMIT;

VACUUM accounts;
-- lp_flags: 0 unused, 1 normal, 2 redirect, 3 dead
SELECT lp, lp_flags
FROM heap_page_items(get_raw_page('accounts', 0));
--  lp 1, 4, 5 → 0;  lp 2, 3, 6 → 1`,
          blocks: [t2, t3, t6(true)],
          rows: [unused('(0,1)'), r2, r3, unused('(0,4)'), unused('(0,5)'), r6],
        },
        5: {
          title: 'The insert takes pointer 1',
          body: `<p>VACUUM rarely shrinks the file: it can only cut off completely empty pages at the very end. It records the freed bytes in the free space map instead, and the next insert reuses them.</p>
<p>This time pointer 1 is free as well, and PostgreSQL takes the lowest free pointer on the page, so the new row lands at <code>(0,1)</code>. Like every insert, it also adds an entry to each index: one in the primary key, one in the balance index.</p>`,
          code: `INSERT INTO accounts VALUES (4, 500);  -- xid 744
SELECT ctid FROM accounts WHERE id = 4;  -- (0,1)`,
          blocks: [tup('t1b', 1, 'live', '500', { focus: true }), t2, t3, t6()],
          rows: [
            row(cols('(0,1)', '744', '0', 'id=4 balance=500'), 'live'),
            r2,
            r3,
            unused('(0,4)'),
            unused('(0,5)'),
            r6,
          ],
        },
        6: {
          ...autovacuum,
          blocks: [
            tup('t1b', 1, 'live', '500'),
            t2,
            t3,
            t6(),
            pillar('auto', 3.4, -1.7, 'autovacuum', { focus: true }),
          ],
          rows: [
            row(cols('(0,1)', '744', '0', 'id=4 balance=500'), 'live'),
            r2,
            r3,
            unused('(0,4)'),
            unused('(0,5)'),
            r6,
          ],
        },
      },
    },
    steps: [
      {
        title: 'Dead versions still take space',
        body: `<p>Row 1 was updated three times, by transactions 741, 742 and 743. Each update left the old version behind, so the page holds six versions for three rows.</p>
<p>Dead versions are not free. Every sequential scan still reads them, and they fill pages that could hold live rows. Space held by dead versions is called <em>bloat</em>.</p>`,
        code: `SELECT n_live_tup, n_dead_tup
FROM pg_stat_user_tables WHERE relname = 'accounts';
--  n_live_tup | n_dead_tup
--           3 |          3`,
        blocks: [tup('t1', 1, 'dead', '100'), t2, t3, tup('t4', 4, 'dead', '180'), tup('t5', 5, 'dead', '190'), t6()],
        links: chain,
        rows: deadRows,
      },
      {
        title: 'Updates stay on the page when they can',
        body: `<p>All three updates changed only <code>balance</code>, which has no index, and the page had room. So each was a <em>HOT update</em> (heap-only tuple): the new version stays on the same page and no index is touched.</p>
<p>The primary-key index still points at <code>(0,1)</code>. A lookup lands there and follows the chain to the live version at <code>(0,6)</code>. Change a column that is in an index (BRIN indexes aside, from PostgreSQL 16), or run out of room on the page, and the update is no longer HOT: every index gets a new entry.</p>`,
        code: `SELECT n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables WHERE relname = 'accounts';
--  n_tup_upd | n_tup_hot_upd
--          3 |             3`,
        blocks: [
          tup('t1', 1, 'dead', '100', { focus: true }),
          t2,
          t3,
          tup('t4', 4, 'dead', '180'),
          tup('t5', 5, 'dead', '190'),
          t6(true),
        ],
        links: chain,
        rows: deadRows,
      },
      {
        title: 'An open transaction blocks cleanup',
        body: `<p>VACUUM may only remove a version that no running transaction could still need. Session D opened a REPEATABLE READ transaction before these updates and has sat idle ever since. Its snapshot can still see version <code>(0,1)</code>.</p>
<p>So VACUUM runs and removes nothing. PostgreSQL keeps every version deleted after the oldest open snapshot, in every table. One forgotten open transaction can stop cleanup across the whole database.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Session D ran a query in a REPEATABLE READ transaction before the three updates and is still open. <code>VACUUM accounts</code> runs. How many dead versions does it remove?',
          options: [
            'All three',
            'Two: the ones session D cannot see',
            'None: every version deleted after D began must stay',
          ],
          answer: 2,
          explain:
            'VACUUM keeps every version deleted after the oldest open snapshot began, so one idle transaction holds back all three.',
        },
        code: `-- session D, opened earlier and left idle
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT count(*) FROM accounts;

-- elsewhere
SELECT pid, state, backend_xmin FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL AND pid <> pg_backend_pid();
--  4120 | idle in transaction | 741

VACUUM accounts;  -- removes 0 dead versions`,
        blocks: [
          tup('t1', 1, 'dead', '100'),
          t2,
          t3,
          tup('t4', 4, 'dead', '180'),
          tup('t5', 5, 'dead', '190'),
          t6(),
          pillar('snapD', 3.4, -1.7, 'D · idle', { kind: 'snapshot', h: 1.1, focus: true }),
        ],
        links: [...chain, { id: 'sD', from: 'snapD', to: 't1', kind: 'sees' }],
        rows: deadRows,
      },
      {
        title: 'VACUUM removes what no one can see',
        body: `<p>Session D finishes, and VACUUM runs again. The dead versions at pointers 4 and 5 are removed, and those pointers become free to reuse.</p>
<p>Pointer 1 cannot simply vanish, because the index still points to <code>(0,1)</code>. Its row data is removed, and the pointer becomes a <em>redirect</em>: 4 bytes that say "the live version is at (0,6)". The index keeps working without being touched.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'Session D commits and VACUUM runs again. Which pointer cannot be freed, because the primary-key index still points to it?',
          answer: 't1',
          explain:
            'The index entry names <code>(0,1)</code>, so that pointer stays as a redirect to the live version instead of becoming free.',
        },
        code: `-- session D
COMMIT;

VACUUM accounts;
SELECT n_dead_tup FROM pg_stat_user_tables
WHERE relname = 'accounts';  -- 0`,
        blocks: [tup('t1', 1, 'redirect', '→ 6', { focus: true }), t2, t3, t6()],
        links: [redirect],
        rows: vacuumedRows,
      },
      {
        title: 'Freed space is used again',
        body: `<p>VACUUM rarely shrinks the file: it can only cut off completely empty pages at the very end. Instead it records the freed bytes in the free space map, and the next insert takes pointer 4 and the space behind it.</p>
<p>That is the steady state you want: a table whose cleanup keeps up stays the same size, however many updates it gets. When cleanup falls behind, the file grows, and only a full rewrite (<code>VACUUM FULL</code>, which blocks all access while it runs, or a tool such as pg_repack) makes it small again.</p>`,
        code: `INSERT INTO accounts VALUES (4, 500);  -- xid 744
SELECT ctid FROM accounts WHERE id = 4;  -- (0,4)`,
        blocks: [tup('t1', 1, 'redirect', '→ 6'), t2, t3, tup('t4b', 4, 'live', '500', { focus: true }), t6()],
        links: [redirect],
        rows: [
          row(cols('(0,1)', '', '', 'redirect → (0,6)'), 'redirect'),
          r2,
          r3,
          row(cols('(0,4)', '744', '0', 'id=4 balance=500'), 'live'),
          row(cols('(0,5)', '', '', ''), 'unused'),
          r6,
        ],
      },
      {
        ...autovacuum,
        blocks: [
          tup('t1', 1, 'redirect', '→ 6'),
          t2,
          t3,
          tup('t4b', 4, 'live', '500'),
          t6(),
          pillar('auto', 3.4, -1.7, 'autovacuum', { focus: true }),
        ],
        links: [redirect],
        rows: [
          row(cols('(0,1)', '', '', 'redirect → (0,6)'), 'redirect'),
          r2,
          r3,
          row(cols('(0,4)', '744', '0', 'id=4 balance=500'), 'live'),
          row(cols('(0,5)', '', '', ''), 'unused'),
          r6,
        ],
      },
    ],
  },
  takeaways: [
    'Dead versions stay until VACUUM removes them. Until then they cost disk space and scan time: bloat.',
    'A HOT update keeps the new version on the same page and skips every index. It needs room on the page and no change to an indexed column.',
    'VACUUM can only remove versions whose deleting transaction finished before the oldest open snapshot began. Watch for sessions that sit "idle in transaction".',
    'Plain VACUUM makes space reusable inside the table. Apart from trimming empty pages at the end, shrinking the file takes a rewrite.',
    'Autovacuum starts at 50 rows + 20% dead by default (capped at 100 million in PostgreSQL 18). Lower the scale factor on large tables.',
  ],
  further: [
    { label: 'Routine vacuuming', href: 'https://www.postgresql.org/docs/current/routine-vacuuming.html' },
    { label: 'Heap-only tuples (HOT)', href: 'https://www.postgresql.org/docs/current/storage-hot.html' },
    {
      label: 'README.HOT in the source tree',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/access/heap/README.HOT',
    },
    { label: 'pageinspect (heap_page_items)', href: 'https://www.postgresql.org/docs/current/pageinspect.html' },
    { label: 'Autovacuum settings', href: 'https://www.postgresql.org/docs/current/runtime-config-vacuum.html' },
  ],
};
