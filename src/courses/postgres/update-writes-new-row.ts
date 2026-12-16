import type { Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one heap page as a row of 8 line pointers. Block ids are physical row versions
 * (t1 = pointer 1), so a version that changes state recolours in place.
 * Sessions stand behind the page as pillars.
 */

const sessionA = (focus = false) => pillar('txA', 2.2, -1.7, 'A · 741', { h: 1.6, focus });
const sessionB = (focus = false) => pillar('snapB', 4.6, -1.7, 'B', { kind: 'snapshot', h: 1.1, focus });
const sessionC = (focus = false) => pillar('txC', 5.6, -1.7, 'C · 743', { h: 1.6, focus });

const t2 = tup('t2', 2, 'live', '250');
const chain: Link = { id: 'c1', from: 't1', to: 't4', kind: 'ctid' };

const cols = (ctid: string, xmin: string, xmax: string, data: string) => [ctid, xmin, xmax, data];
const r2 = row(cols('(0,2)', '740', '0', 'id=2 balance=250'), 'live');
const r3 = row(cols('(0,3)', '740', '0', 'id=3 balance=75'), 'live');

export const lesson: Lesson = {
  slug: 'update-writes-new-row',
  module: 'disk',
  title: 'Why UPDATE writes a new row',
  summary:
    'Follow one row through an UPDATE, a read from another session, a COMMIT, a DELETE and a ROLLBACK, and see what each one leaves on the page. This is MVCC.',
  minutes: 10,
  versions: 'PostgreSQL 13 to 18',
  prerequisites: ['What a table really is', 'BEGIN, COMMIT and ROLLBACK'],
  scene: {
    cols: 8,
    rows: 1,
    floorLabel: 'accounts · page 0',
    legend: [
      { kind: 'live', label: 'visible' },
      { kind: 'new', label: 'not committed yet' },
      { kind: 'expiring', label: 'being replaced' },
      { kind: 'dead', label: 'dead' },
      { kind: 'txn', label: 'writing session' },
      { kind: 'snapshot', label: 'reading session' },
    ],
    inspector: {
      title: 'Row versions',
      hint: 'what <code>SELECT ctid, xmin, xmax, *</code> shows',
      columns: ['ctid', 'xmin', 'xmax', 'data'],
    },
    steps: [
      {
        title: 'Every row has two stamps',
        body: `<p>Each row on a page is really a <em>row version</em>. Its header carries two stamps: <code>xmin</code>, the number of the transaction that created it, and <code>xmax</code>, the number of the transaction that deleted it. Zero means nobody has.</p>
<p>All three rows here were inserted by transaction 740 and nobody has touched them since.</p>`,
        code: `SELECT ctid, xmin, xmax, * FROM accounts;`,
        blocks: [tup('t1', 1, 'live', '100'), t2, tup('t3', 3, 'live', '75')],
        rows: [row(cols('(0,1)', '740', '0', 'id=1 balance=100'), 'live'), r2, r3],
      },
      {
        title: 'Writers get a transaction number',
        body: `<p>Session A starts a transaction. PostgreSQL gives every transaction that writes a number, its <em>transaction id</em> or xid, handed out in order. Plain reads never get one.</p>
<p>Here we ask for the number early so we can see it: 741. The stamps on rows are these numbers.</p>`,
        code: `-- session A
BEGIN;
SELECT pg_current_xact_id();  -- 741`,
        blocks: [tup('t1', 1, 'live', '100'), t2, tup('t3', 3, 'live', '75'), sessionA(true)],
        rows: [row(cols('(0,1)', '740', '0', 'id=1 balance=100'), 'live'), r2, r3],
      },
      {
        title: 'UPDATE writes a whole new version',
        body: `<p>PostgreSQL does not change the balance in place. It stamps <code>xmax = 741</code> on the old version and writes a complete new version, with <code>xmin = 741</code>, into free space at pointer 4.</p>
<p>The old version also stores the address of the new one, so anyone who lands on the old version can follow the chain. Notice the row's address changed from <code>(0,1)</code> to <code>(0,4)</code>.</p>`,
        code: `-- session A
UPDATE accounts SET balance = 180 WHERE id = 1;`,
        ask: {
          kind: 'choose',
          prompt:
            'Session A runs <code>UPDATE accounts SET balance = 180 WHERE id = 1</code>. What happens on the page?',
          options: [
            'PostgreSQL overwrites 100 with 180 in the same row version',
            'The old version gets <code>xmax = 741</code> and a new version with 180 is written',
            'The old version is erased and the new one takes its place at pointer 1',
          ],
          answer: 1,
          explain:
            "PostgreSQL never overwrites a row's data in place: it stamps the old version with <code>xmax</code> and writes a complete new version into free space.",
        },
        blocks: [
          tup('t1', 1, 'expiring', '100'),
          t2,
          tup('t3', 3, 'live', '75'),
          tup('t4', 4, 'new', '180', { focus: true }),
          sessionA(),
        ],
        links: [chain],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'expiring'),
          r2,
          r3,
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'new'),
        ],
      },
      {
        title: 'Two sessions, two answers',
        body: `<p>Session B reads the row while 741 is still open. B works from a <em>snapshot</em>: a note, taken when its query started, of which transactions had finished. It says 741 is still running, so B skips the new version and reads the old one: 100.</p>
<p>Session A sees its own change and reads 180. Neither waited for a lock. Readers never block writers, and writers never block readers.</p>`,
        code: `-- session B
SELECT balance FROM accounts WHERE id = 1;  -- 100

-- session A
SELECT balance FROM accounts WHERE id = 1;  -- 180`,
        blocks: [
          tup('t1', 1, 'expiring', '100'),
          t2,
          tup('t3', 3, 'live', '75'),
          tup('t4', 4, 'new', '180'),
          sessionA(),
          sessionB(true),
        ],
        links: [
          chain,
          { id: 'sB', from: 'snapB', to: 't1', kind: 'sees' },
          { id: 'sA', from: 'txA', to: 't4', kind: 'sees' },
        ],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'expiring'),
          r2,
          r3,
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'new'),
        ],
      },
      {
        title: 'COMMIT moves nothing',
        body: `<p>COMMIT writes a commit record to the WAL and marks 741 as committed in the commit log, <code>pg_xact</code>. The row versions on the page are not rewritten. Later readers may only set small hint flags on them to remember the answer.</p>
<p>B's next query takes a fresh snapshot, sees 741 as finished and reads 180. The old version is still on the page, but no one can see it any more. It is now <em>dead</em>.</p>`,
        code: `-- session A
COMMIT;

-- session B, next query
SELECT balance FROM accounts WHERE id = 1;  -- 180`,
        ask: {
          kind: 'pick',
          prompt: 'Session A commits. Which row version can no new snapshot see after that?',
          answer: 't1',
          explain:
            'Once 741 has committed, the version it stamped with <code>xmax</code> is dead, and new snapshots read 180 at pointer 4 instead.',
        },
        blocks: [
          tup('t1', 1, 'dead', '100', { focus: true }),
          t2,
          tup('t3', 3, 'live', '75'),
          tup('t4', 4, 'live', '180'),
          sessionB(),
        ],
        links: [chain, { id: 'sB2', from: 'snapB', to: 't4', kind: 'sees' }],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'dead'),
          r2,
          r3,
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'live'),
        ],
      },
      {
        title: 'DELETE only stamps xmax',
        body: `<p>DELETE does not erase anything either. Transaction 742 stamps <code>xmax = 742</code> on row 3 and commits. From then on, every new snapshot treats row 3 as dead.</p>
<p>The bytes stay exactly where they were. A table where you delete half the rows is, on disk, the same size the moment after.</p>`,
        code: `DELETE FROM accounts WHERE id = 3;  -- xid 742, commits at once`,
        blocks: [
          tup('t1', 1, 'dead', '100'),
          t2,
          tup('t3', 3, 'dead', '75', { focus: true }),
          tup('t4', 4, 'live', '180'),
        ],
        links: [chain],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'dead'),
          r2,
          row(cols('(0,3)', '740', '742', 'id=3 balance=75'), 'dead'),
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'live'),
        ],
      },
      {
        title: 'An insert that is not committed yet',
        body: `<p>Session C starts transaction 743 and inserts a row. A new version with <code>xmin = 743</code> lands at pointer 5.</p>
<p>Until C commits, only C can see it. Every other session's snapshot lists 743 as still running, so they skip the row, exactly as B skipped A's update.</p>`,
        code: `-- session C
BEGIN;
INSERT INTO accounts VALUES (4, 500);  -- xid 743`,
        blocks: [
          tup('t1', 1, 'dead', '100'),
          t2,
          tup('t3', 3, 'dead', '75'),
          tup('t4', 4, 'live', '180'),
          tup('t5', 5, 'new', '500', { focus: true }),
          sessionC(true),
        ],
        links: [chain, { id: 'sC', from: 'txC', to: 't5', kind: 'sees' }],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'dead'),
          r2,
          row(cols('(0,3)', '740', '742', 'id=3 balance=75'), 'dead'),
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'live'),
          row(cols('(0,5)', '743', '0', 'id=4 balance=500'), 'new'),
        ],
      },
      {
        title: 'ROLLBACK leaves a dead row too',
        body: `<p>C changes its mind. ROLLBACK marks 743 as aborted in <code>pg_xact</code>. The row version stays on the page, and everyone now treats it as dead.</p>
<p>The page holds five versions but only two visible rows. UPDATE, DELETE and ROLLBACK all left something behind. The next lesson is about who cleans it up.</p>`,
        code: `-- session C
ROLLBACK;

SELECT count(*) FROM accounts;  -- 2`,
        blocks: [
          tup('t1', 1, 'dead', '100'),
          t2,
          tup('t3', 3, 'dead', '75'),
          tup('t4', 4, 'live', '180'),
          tup('t5', 5, 'dead', '500', { focus: true }),
        ],
        links: [chain],
        rows: [
          row(cols('(0,1)', '740', '741', 'id=1 balance=100'), 'dead'),
          r2,
          row(cols('(0,3)', '740', '742', 'id=3 balance=75'), 'dead'),
          row(cols('(0,4)', '741', '0', 'id=1 balance=180'), 'live'),
          row(cols('(0,5)', '743', '0', 'id=4 balance=500'), 'dead', 'aborted'),
        ],
      },
    ],
  },
  takeaways: [
    'An UPDATE is a delete plus an insert: the old version gets an xmax, the new one an xmin and a new ctid.',
    'Which version you see depends on your snapshot, worked out from xmin, xmax and the commit log. Reading takes no row locks.',
    'COMMIT and ROLLBACK are recorded in the WAL and in pg_xact. The row versions on the page are not rewritten.',
    'UPDATE, DELETE and ROLLBACK all leave dead versions on the page until something removes them.',
  ],
  further: [
    { label: 'Concurrency control (MVCC)', href: 'https://www.postgresql.org/docs/current/mvcc-intro.html' },
    { label: 'Transactions and identifiers', href: 'https://www.postgresql.org/docs/current/transaction-id.html' },
    {
      label: 'System columns (xmin, xmax, ctid)',
      href: 'https://www.postgresql.org/docs/current/ddl-system-columns.html',
    },
    {
      label: 'Database page layout: the tuple header',
      href: 'https://www.postgresql.org/docs/current/storage-page-layout.html',
    },
  ],
};
