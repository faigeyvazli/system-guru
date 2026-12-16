import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: rows written by one transaction on a page (front floor) and the subtransaction cache the backend
 * advertises in shared memory (back floor, one tile per 16 cached subxids, 64 in all). The transaction is
 * the pillar. Rows are labelled with the xid that wrote them: 741 for the top-level transaction, 742 and up
 * for subtransactions. A rolled-back subtransaction's rows are dead.
 */

const CACHE_Y = 0;
const PAGE_Y = 3;

const txn = (label = 'xid 741', focus = false): Block => pillar('tx', -1.6, 0.6, label, { h: 1.4, focus });
const rowsOn = (rs: { id: string; n: number; xid: string; kind?: Block['kind']; focus?: boolean }[]): Block[] =>
  rs.map((r) => tup(r.id, r.n, r.kind ?? 'new', r.xid, { y0: PAGE_Y, focus: r.focus }));
/** Cache fill: number of full 16-slot tiles, plus whether it overflowed. */
const cache = (tiles: number, overflow = false, focus = false): Block[] =>
  Array.from({ length: tiles }, (_, i) =>
    tup(`c${i + 1}`, i + 1, overflow ? 'expiring' : 'key', i === tiles - 1 && overflow ? '65+' : String((i + 1) * 16), {
      y0: CACHE_Y,
      focus,
    }),
  );
const parentOf = (from: string): Link => ({ id: `${from}-tx`, from, to: 'tx', kind: 'points' });

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'savepoints',
  module: 'locks',
  title: 'Savepoints are small transactions',
  summary:
    'ROLLBACK TO SAVEPOINT undoes part of a transaction by giving that part its own transaction id. Watch subtransactions get ids, roll back alone and commit only with their parent, and see why a 65th one in a single transaction slows down every session on the server. These are subtransactions.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Why UPDATE writes a new row', 'Row locks live inside the row'],
  scene: {
    floors: [
      { x: 0, y: CACHE_Y, cols: 4, rows: 1, numbers: false, label: 'subxid cache · 16 per tile' },
      { x: 0, y: PAGE_Y, cols: 5, rows: 1, numbers: false, label: 'rows written · label = xmin' },
    ],
    legend: [
      { kind: 'new', label: 'row, transaction still open' },
      { kind: 'dead', label: 'row from a rolled-back subtransaction' },
      { kind: 'key', label: 'cached subxids' },
      { kind: 'expiring', label: 'cache overflowed' },
      { kind: 'txn', label: 'top-level transaction' },
    ],
    inspector: {
      title: 'Transaction tree',
      hint: 'xids are examples',
      columns: ['part', 'detail'],
    },
    steps: [
      {
        title: 'Undo part of a transaction',
        body: `<p><code>SAVEPOINT</code> marks a point inside a transaction; <code>ROLLBACK TO SAVEPOINT</code> undoes everything after it and lets the transaction carry on. Here row a is inserted, a savepoint taken, row b inserted and rolled back, then row c inserted. <code>COMMIT</code> keeps a and c.</p>
<p>This is how applications recover from one failed statement without throwing away the whole transaction. The savepoint stays defined after <code>ROLLBACK TO</code>, so c is written inside a fresh subtransaction, the subject of the next step.</p>`,
        code: `BEGIN;
INSERT INTO t VALUES ('a');
SAVEPOINT s1;
INSERT INTO t VALUES ('b');
ROLLBACK TO SAVEPOINT s1;   -- b is undone
INSERT INTO t VALUES ('c');
COMMIT;                      -- a and c remain`,
        blocks: [
          txn('xid 741', true),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rb', n: 2, xid: '742', kind: 'dead' },
            { id: 'rc', n: 3, xid: '743' },
          ]),
        ],
        rows: [
          r('a', 'kept', 'live', 'kept'),
          r('b', 'rolled back to s1', 'dead', 'undone'),
          r('c', 'kept (written after ROLLBACK TO, xid 743)', 'live', 'kept'),
        ],
      },
      {
        title: 'A savepoint starts a subtransaction',
        body: `<p>Underneath, <code>SAVEPOINT</code> starts a <em>subtransaction</em>. When it first writes, it gets its own transaction id, a <em>subxid</em>, always higher than its parent's. Row b's <code>xmin</code> is 742, not 741.</p>
<p>That is what makes the rollback cheap: PostgreSQL marks 742 as aborted, and every row stamped with it becomes invisible at once. No row has to be found and removed.</p>`,
        code: `BEGIN;
SELECT pg_current_xact_id();     -- 741
SAVEPOINT s1;
INSERT INTO t VALUES ('b');
SELECT xmin FROM t WHERE v = 'b';  -- 742: the subtransaction's id`,
        blocks: [
          txn('xid 741'),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rb', n: 2, xid: '742', focus: true },
          ]),
          ...cache(1),
        ],
        links: [parentOf('rb')],
        rows: [
          r('top level', 'xid 741', 'neutral', 'parent'),
          r('SAVEPOINT s1', 'subxid 742 (parent 741)', 'new', 'child'),
        ],
      },
      {
        title: 'Committed only with its parent',
        body: `<p><code>RELEASE SAVEPOINT</code>, or simply carrying on, ends a subtransaction successfully, but its rows are not committed yet. They become visible to others only when the top-level transaction commits, and vanish if it rolls back.</p>
<p>So other sessions must know which transaction each subxid belongs to. PostgreSQL records every subxid's parent in <code>pg_subtrans</code>, a small on-disk map with an in-memory cache.</p>`,
        code: `SAVEPOINT s2;
INSERT INTO t VALUES ('d');   -- subxid 744
RELEASE SAVEPOINT s2;          -- d is "subcommitted", not yet visible to others
COMMIT;                        -- 741 and all its subxids commit together`,
        ask: {
          kind: 'choose',
          prompt:
            'A subtransaction inserts row d, then runs <code>RELEASE SAVEPOINT s2</code>. Can other sessions see d now?',
          options: [
            'Yes, releasing the savepoint commits d',
            'No, only after the top-level transaction commits',
            'Yes, but only after the next statement',
          ],
          answer: 1,
          explain:
            'A released subtransaction is only subcommitted: its rows become visible to others when the top-level transaction commits, and vanish if it rolls back.',
        },
        blocks: [
          txn('xid 741', true),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rb', n: 2, xid: '742', kind: 'dead' },
            { id: 'rc', n: 3, xid: '743' },
            { id: 'rd', n: 4, xid: '744', focus: true },
          ]),
          ...cache(1),
        ],
        links: [parentOf('rd')],
        rows: [
          r('subxid 744', 'parent 741, recorded in pg_subtrans', 'new', 'child'),
          r('visible to others', 'only after 741 commits', 'neutral', 'rule'),
        ],
      },
      {
        title: 'Hidden subtransactions',
        body: `<p>You do not need to write <code>SAVEPOINT</code> to get subtransactions. Every PL/pgSQL block with an <code>EXCEPTION</code> clause starts one each time it is entered, so a loop over 10,000 rows that calls such a block creates 10,000 subtransactions in one transaction.</p>
<p>Some drivers and ORMs also wrap each statement in a savepoint, to recover from errors automatically. Each one that writes gets a subxid.</p>`,
        code: `DO $$ BEGIN
  FOR i IN 1..10000 LOOP
    BEGIN
      INSERT INTO t VALUES (i::text);
    EXCEPTION WHEN unique_violation THEN NULL;  -- a subtransaction per pass
    END;
  END LOOP;
END $$;`,
        blocks: [
          txn('xid 741'),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rc', n: 3, xid: '743' },
            { id: 'rd', n: 4, xid: '744' },
            { id: 're', n: 5, xid: '745+', focus: true },
          ]),
          ...cache(3, false, true),
        ],
        rows: [
          r('EXCEPTION block', 'one subtransaction per entry', 'warning', 'hidden'),
          r('driver autosave', 'one savepoint per statement', 'warning', 'hidden'),
        ],
      },
      {
        title: '64 subxids in shared memory',
        body: `<p>For snapshots, every session must be able to tell whether an xid is still running. Each backend advertises its own xid and up to 64 of its subxids in shared memory, so that check is a quick look at memory.</p>
<p>The 64 slots fill as subtransactions write, and a subtransaction that commits keeps its slot until the whole transaction ends. On the stage, each tile stands for 16 slots; four tiles are full.</p>`,
        code: `-- source: src/include/storage/proc.h
-- #define PGPROC_MAX_CACHED_SUBXIDS 64`,
        blocks: [
          txn('xid 741'),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rc', n: 3, xid: '743' },
            { id: 'rd', n: 4, xid: '744' },
            { id: 're', n: 5, xid: '745+' },
          ]),
          ...cache(4, false, true),
        ],
        rows: [
          r('cached subxids', '64 of 64', 'key', 'full'),
          r('other sessions', 'check running xids in memory: fast', 'live', 'fast'),
        ],
      },
      {
        title: 'The 65th overflows the cache',
        body: `<p>When a transaction gets its 65th subxid, its cache is marked <em>overflowed</em>. From then on, other sessions checking whether some xid belongs to this still-running transaction must look it up in <code>pg_subtrans</code> instead of memory.</p>
<p>The docs put it plainly: past 64, the I/O overhead increases significantly. One long transaction with many subtransactions can slow snapshot checks for every session, and replicas are hit especially hard.</p>`,
        code: `-- PostgreSQL 13 and later: SLRU activity, including pg_subtrans
SELECT name, blks_hit, blks_read
FROM pg_stat_slru
WHERE name ILIKE 'subtrans%';`,
        ask: {
          kind: 'choose',
          prompt:
            'One transaction gets its 65th subxid, and the 64-slot cache is full. What changes for other sessions?',
          options: [
            'The 65th subtransaction fails with an error',
            'They look up its subxids in <code>pg_subtrans</code> instead of memory',
            'Nothing: the cache grows to hold it',
          ],
          answer: 1,
          explain:
            'Past 64 cached subxids, other sessions must look up subxids in <code>pg_subtrans</code> on disk, and the extra I/O slows them down.',
        },
        blocks: [
          txn('xid 741', true),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rc', n: 3, xid: '743' },
            { id: 'rd', n: 4, xid: '744' },
            { id: 're', n: 5, xid: '745+' },
          ]),
          ...cache(4, true, true),
        ],
        rows: [
          r('subxid 65', 'cache marked overflowed', 'warning', 'overflow'),
          r('other sessions', 'look up pg_subtrans: slower, server-wide', 'warning', 'slow'),
        ],
      },
      {
        title: 'Rolled-back subtransactions free their slot',
        body: `<p>A subtransaction that rolls back is removed from the cache, because its xid is finished for everyone. A committed one stays, because it is still in progress from other sessions' point of view until the top-level transaction ends.</p>
<p>So the risky pattern is many successful subtransactions in one long transaction: the exception-block loop that rarely hits an exception is exactly that.</p>`,
        code: `-- 10,000 passes, almost none failing:
-- 10,000 subxids that each stay cached until COMMIT → overflow after 64`,
        blocks: [
          txn('xid 741'),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rb', n: 2, xid: '742', kind: 'dead' },
            { id: 'rc', n: 3, xid: '743' },
            { id: 'rd', n: 4, xid: '744' },
            { id: 're', n: 5, xid: '745+' },
          ]),
          ...cache(4, true),
        ],
        rows: [
          r('subtransaction rolled back', 'leaves the cache', 'dead', 'freed'),
          r('subtransaction committed', 'stays until the top-level COMMIT', 'warning', 'kept'),
        ],
      },
      {
        title: 'Use them sparingly',
        body: `<p>Savepoints are fine for occasional recovery from errors. Avoid them per row: in PL/pgSQL, check for conflicts with <code>INSERT … ON CONFLICT</code> instead of catching <code>unique_violation</code> in a loop, and move the <code>EXCEPTION</code> block outside the loop when one failure may undo the batch.</p>
<p>Check driver settings that add a savepoint to every statement, and keep big batch jobs to short transactions.</p>`,
        code: `-- instead of an EXCEPTION block per row
INSERT INTO t SELECT i::text FROM generate_series(1, 10000) i
ON CONFLICT DO NOTHING;   -- one statement, no subtransactions`,
        blocks: [
          txn('xid 741', true),
          ...rowsOn([
            { id: 'ra', n: 1, xid: '741' },
            { id: 'rc', n: 3, xid: '743' },
          ]),
        ],
        rows: [
          r('per-row EXCEPTION block', 'replace with ON CONFLICT', 'warning', 'avoid'),
          r('occasional SAVEPOINT', 'fine', 'live', 'ok'),
        ],
      },
    ],
  },
  takeaways: [
    'SAVEPOINT and every entry into a PL/pgSQL EXCEPTION block start a subtransaction; one that writes gets its own xid (a subxid), recorded with its parent in pg_subtrans.',
    'Rolling back to a savepoint marks that subxid aborted; its rows commit only if the top-level transaction commits.',
    'Each backend caches up to 64 subxids in shared memory; past that the cache overflows and other sessions must consult pg_subtrans, which slows the whole server.',
    'Avoid subtransactions per row: use ON CONFLICT instead of exception loops, and watch driver autosave settings.',
  ],
  further: [
    { label: 'Subtransactions', href: 'https://www.postgresql.org/docs/current/subxacts.html' },
    { label: 'SAVEPOINT', href: 'https://www.postgresql.org/docs/current/sql-savepoint.html' },
    {
      label: 'PL/pgSQL: trapping errors',
      href: 'https://www.postgresql.org/docs/current/plpgsql-control-structures.html#PLPGSQL-ERROR-TRAPPING',
    },
  ],
};
