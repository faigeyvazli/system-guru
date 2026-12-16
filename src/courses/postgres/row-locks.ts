import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one heap page of accounts as a row of line pointers; sessions stand behind it as pillars.
 * A row version that carries a lock in its xmax is drawn as "expiring" (dashed outline), relabelled
 * "locked" in the legend. A waiting session points at the session it waits for, not at the row:
 * that is the point of the lesson. xids: A 741, B 742, C 743, D 744, E 745.
 */

type S = 'A' | 'B' | 'C' | 'D' | 'E';
const SESSION: Record<S, { x: number; xid: number }> = {
  A: { x: 0.2, xid: 741 },
  B: { x: 1.6, xid: 742 },
  C: { x: 3.0, xid: 743 },
  D: { x: 4.4, xid: 744 },
  E: { x: 5.8, xid: 745 },
};
const session = (s: S, opts: { focus?: boolean; waiting?: boolean } = {}): Block =>
  pillar(`s${s}`, SESSION[s].x, -1.8, `${s} · ${SESSION[s].xid}`, {
    kind: opts.waiting ? 'new' : 'txn',
    h: 1.3,
    focus: opts.focus,
  });

const waitsFor = (a: S, b: S): Link => ({ id: `w${a}${b}`, from: `s${a}`, to: `s${b}`, kind: 'points' });
const chain: Link = { id: 'c14', from: 't1', to: 't4', kind: 'ctid' };

const t = (n: number, kind: Block['kind'], label: string, focus = false) => tup(`t${n}`, n, kind, label, { focus });
const BASE = { t1: t(1, 'live', '100'), t2: t(2, 'live', '250'), t3: t(3, 'live', '75') };

const r = (ctid: string, xmin: string, xmax: string, lock: string, state: InspectorRow['state'], label?: string) =>
  row([ctid, xmin, xmax, lock], state, label);
const plain = {
  r1: r('(0,1)', '740', '0', '—', 'live'),
  r2: r('(0,2)', '740', '0', '—', 'live'),
  r3: r('(0,3)', '740', '0', '—', 'live'),
};
const lockedBy = (ctid: string, xmax: string, mode: string) => r(ctid, '740', xmax, mode, 'expiring', 'locked');

export const lesson: Lesson = {
  slug: 'row-locks',
  module: 'locks',
  title: 'Row locks live inside the row',
  summary:
    'PostgreSQL can lock a billion rows without a byte of extra memory, because a row lock is written into the row itself. Watch a lock land in xmax, see a second session wait for the first transaction rather than for the row, and meet the four lock strengths, shared locks and SKIP LOCKED. These are row-level locks.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Why UPDATE writes a new row'],
  scene: {
    cols: 6,
    rows: 1,
    floorLabel: 'accounts · page 0',
    legend: [
      { kind: 'live', label: 'row version' },
      { kind: 'expiring', label: 'locked (xmax set)' },
      { kind: 'new', label: 'new, not committed' },
      { kind: 'dead', label: 'replaced' },
      { kind: 'txn', label: 'session' },
    ],
    inspector: {
      title: 'Row versions',
      hint: 'what <code>SELECT ctid, xmin, xmax, *</code> and <code>pgrowlocks</code> show',
      columns: ['ctid', 'xmin', 'xmax', 'lock'],
    },
    steps: [
      {
        title: 'Writes lock the rows they touch',
        body: `<p>Every <code>UPDATE</code> and <code>DELETE</code> locks the rows it changes, so two transactions cannot change the same row at once. The lock lasts until the transaction ends with <code>COMMIT</code> or <code>ROLLBACK</code>, not until the statement ends.</p>
<p>You can also lock rows without changing them, with <code>SELECT … FOR UPDATE</code>: "I am about to change these, nobody else may". The three rows here were written by transaction 740 and nobody holds a lock on them.</p>`,
        code: `CREATE TABLE accounts (id int PRIMARY KEY, balance int);
INSERT INTO accounts VALUES (1, 100), (2, 250), (3, 75);

SELECT ctid, xmin, xmax, * FROM accounts;`,
        blocks: [BASE.t1, BASE.t2, BASE.t3],
        rows: [plain.r1, plain.r2, plain.r3],
      },
      {
        title: 'The lock is a stamp in xmax',
        body: `<p>Session A, transaction 741, locks row 1. PostgreSQL writes no new version. It stamps 741 into the row's <code>xmax</code>, the field that otherwise records who deleted the row, and sets a flag bit in the row header that means <em>lock only</em>: 741 holds the row, it did not delete it.</p>
<p>Anyone reading row 1 still sees balance 100. A row lock only stops other writers and lockers.</p>`,
        code: `-- session A
BEGIN;
SELECT * FROM accounts WHERE id = 1 FOR UPDATE;

SELECT ctid, xmin, xmax FROM accounts WHERE id = 1;
-- (0,1) | 740 | 741`,
        blocks: [t(1, 'expiring', '100', true), BASE.t2, BASE.t3, session('A', { focus: true })],
        rows: [lockedBy('(0,1)', '741', 'FOR UPDATE'), plain.r2, plain.r3],
      },
      {
        title: 'No list of locked rows',
        body: `<p>Table locks live in a shared memory table you can read through <code>pg_locks</code>. Row locks do not. Session A's entries show its own transaction id and a lock on the table, but nothing about row 1: the only record is the stamp in the row.</p>
<p>So there is no limit to how many rows one transaction can lock. The price is a write: locking a row changes its page, which becomes dirty and is logged in the WAL. Locking a million rows writes to every page that holds them.</p>`,
        code: `SELECT locktype, relation::regclass, transactionid, mode, granted
FROM pg_locks WHERE pid = <pid of A>;
-- relation      | accounts |     | RowShareLock  | t
-- transactionid |          | 741 | ExclusiveLock | t
-- (plus a virtualxid entry; nothing for row 1)`,
        blocks: [t(1, 'expiring', '100'), BASE.t2, BASE.t3, session('A', { focus: true })],
        rows: [lockedBy('(0,1)', '741', 'FOR UPDATE'), plain.r2, plain.r3],
      },
      {
        title: 'B waits for A, not for the row',
        body: `<p>Session B, transaction 742, runs <code>UPDATE … WHERE id = 1</code>. It reads the row, finds 741 in <code>xmax</code>, and sees that 741 is still running. So B asks for a share lock on <em>transaction</em> 741 and sleeps until it is granted.</p>
<p>Every transaction holds an exclusive lock on its own id until it ends. B's request is granted at that moment, whichever row it was waiting on. That is why <code>pg_locks</code> shows B waiting on a transaction id.</p>`,
        code: `-- session B
UPDATE accounts SET balance = balance - 30 WHERE id = 1;  -- hangs

SELECT locktype, transactionid, mode, granted FROM pg_locks
WHERE pid = <pid of B> AND NOT granted;
-- transactionid | 741 | ShareLock | f

SELECT pg_blocking_pids(<pid of B>);  -- {<pid of A>}`,
        ask: {
          kind: 'pick',
          prompt:
            'Session B runs an <code>UPDATE</code> on row 1 while A holds the lock, and B hangs. What is B waiting for?',
          answer: 'sA',
          explain:
            'B waits for transaction 741 to end, not for the row itself, so it wakes when A commits or rolls back.',
        },
        blocks: [t(1, 'expiring', '100'), BASE.t2, BASE.t3, session('A'), session('B', { waiting: true, focus: true })],
        links: [waitsFor('B', 'A')],
        rows: [
          lockedBy('(0,1)', '741', 'FOR UPDATE'),
          plain.r2,
          plain.r3,
          r('B waits', '—', '—', 'ShareLock on xid 741', 'warning', 'waiting'),
        ],
      },
      {
        title: 'COMMIT wakes the waiter',
        body: `<p>A commits without changing anything. Its transaction lock is released, B wakes up and reads row 1 again. The 741 stamp is still in <code>xmax</code>, but 741 is no longer running, so the lock means nothing now.</p>
<p>B goes ahead: it stamps its own id, 742, into row 1's <code>xmax</code> and writes the new version, balance 70, at pointer 4. B now holds the lock on row 1 until it commits. Had A updated row 1, B would have re-checked its <code>WHERE</code> against A's new version.</p>`,
        code: `-- session A
COMMIT;

-- session B: the UPDATE returns
-- UPDATE 1`,
        blocks: [t(1, 'expiring', '100'), BASE.t2, BASE.t3, t(4, 'new', '70', true), session('B', { focus: true })],
        links: [chain],
        rows: [
          r('(0,1)', '740', '742', 'replaced by B', 'expiring', 'old'),
          plain.r2,
          plain.r3,
          r('(0,4)', '742', '0', '—', 'new'),
        ],
      },
      {
        title: 'Four strengths of row lock',
        body: `<p>B has committed, so version 4 is the current row 1. Row locks come in four strengths: <code>FOR UPDATE</code>, <code>FOR NO KEY UPDATE</code>, <code>FOR SHARE</code> and <code>FOR KEY SHARE</code>. A plain <code>UPDATE</code> takes <em>FOR NO KEY UPDATE</em>, unless it changes a column with a unique index that a foreign key could point to; <code>DELETE</code> takes <code>FOR UPDATE</code>.</p>
<p>A foreign key check takes the weakest, <code>FOR KEY SHARE</code>. Session C inserts a transfer for account 2, so account 2 gets a key-share lock, and an <code>UPDATE</code> of its balance would not have to wait.</p>`,
        code: `-- session B
COMMIT;

CREATE TABLE transfers (account_id int REFERENCES accounts, amount int);

-- session C
BEGIN;
INSERT INTO transfers VALUES (2, 50);  -- locks account 2 FOR KEY SHARE

-- another session: does not wait
UPDATE accounts SET balance = balance + 1 WHERE id = 2;`,
        ask: {
          kind: 'choose',
          prompt:
            'Session C inserts a <code>transfers</code> row that points at account 2 through a foreign key, and has not committed. Another session runs <code>UPDATE accounts SET balance = balance + 1 WHERE id = 2</code>. What happens?',
          options: ['The UPDATE waits until C commits', 'The UPDATE runs at once', 'The UPDATE fails with an error'],
          answer: 1,
          explain:
            'The foreign key check takes only <code>FOR KEY SHARE</code>, the weakest strength, and a plain <code>UPDATE</code> of a non-key column does not conflict with it.',
        },
        blocks: [
          t(1, 'dead', '100'),
          t(2, 'expiring', '250', true),
          BASE.t3,
          t(4, 'live', '70'),
          session('C', { focus: true }),
        ],
        rows: [
          r('(0,1)', '740', '742', '—', 'dead', 'replaced'),
          lockedBy('(0,2)', '743', 'FOR KEY SHARE'),
          plain.r3,
          r('(0,4)', '742', '0', '—', 'live'),
        ],
      },
      {
        title: 'Two lockers share one stamp',
        body: `<p>C and D both lock row 3 <code>FOR SHARE</code>; shared locks do not conflict. But <code>xmax</code> has room for one id. So PostgreSQL creates a <em>MultiXact</em>, a small group of transaction ids stored in <code>pg_multixact</code>, and puts the group's id in <code>xmax</code> with a flag that says "this is a group".</p>
<p>A writer that finds a MultiXact checks every member. MultiXacts have their own counter and need freezing like xids, which is why autovacuum also watches their age.</p>`,
        code: `-- session C
SELECT * FROM accounts WHERE id = 3 FOR SHARE;
-- session D
BEGIN; SELECT * FROM accounts WHERE id = 3 FOR SHARE;

CREATE EXTENSION pgrowlocks;
SELECT locked_row, locker, multi, xids, modes FROM pgrowlocks('accounts');
-- (0,2) | 743 | f | {743}     | {"For Key Share"}
-- (0,3) |   5 | t | {743,744} | {"For Share","For Share"}`,
        blocks: [
          t(1, 'dead', '100'),
          t(2, 'expiring', '250'),
          t(3, 'expiring', '75', true),
          t(4, 'live', '70'),
          session('C', { focus: true }),
          session('D', { focus: true }),
        ],
        rows: [
          lockedBy('(0,2)', '743', 'FOR KEY SHARE'),
          lockedBy('(0,3)', 'multi 5', '743, 744: FOR SHARE'),
          r('(0,4)', '742', '0', '—', 'live'),
        ],
      },
      {
        title: 'Not waiting: NOWAIT and SKIP LOCKED',
        body: `<p>Waiting is not always what you want. With <code>NOWAIT</code>, a statement that meets a locked row fails at once instead of sleeping. With <code>SKIP LOCKED</code>, it simply leaves locked rows out of its result.</p>
<p>That makes a simple job queue: each worker takes the first row nobody holds. Session E asks for the highest id <code>FOR UPDATE SKIP LOCKED</code>: rows 3 and 2 are locked, so it skips them and gets row 1, at pointer 4.</p>`,
        code: `-- session E
BEGIN;
SELECT * FROM accounts ORDER BY id DESC
FOR UPDATE SKIP LOCKED LIMIT 1;   -- id 1: 3 and 2 are skipped

SELECT * FROM accounts WHERE id = 3 FOR UPDATE NOWAIT;
-- ERROR: could not obtain lock on row in relation "accounts"`,
        blocks: [
          t(1, 'dead', '100'),
          t(2, 'expiring', '250'),
          t(3, 'expiring', '75'),
          t(4, 'expiring', '70', true),
          session('C'),
          session('D'),
          session('E', { focus: true }),
        ],
        rows: [
          lockedBy('(0,2)', '743', 'FOR KEY SHARE'),
          lockedBy('(0,3)', 'multi 5', '743, 744: FOR SHARE'),
          r('(0,4)', '742', '745', 'FOR UPDATE', 'expiring', 'E got it'),
        ],
      },
    ],
  },
  takeaways: [
    "A row lock is written into the row: the locker's xid goes into xmax with a lock-only flag. There is no in-memory list of row locks, so their number is unlimited, but each lock dirties a page.",
    "A session blocked by a row lock waits on the other transaction's id, shown in pg_locks as a ShareLock on a transactionid. It wakes when that transaction ends.",
    'There are four strengths: FOR UPDATE, FOR NO KEY UPDATE, FOR SHARE and FOR KEY SHARE. Plain UPDATEs and foreign key checks use the two that do not conflict with each other.',
    'Several lockers on one row share a MultiXact in xmax. NOWAIT fails instead of waiting; SKIP LOCKED skips locked rows, the basis of queue tables.',
  ],
  further: [
    {
      label: 'Explicit locking: row-level locks',
      href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS',
    },
    {
      label: 'SELECT: the locking clause',
      href: 'https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE',
    },
    { label: 'pgrowlocks', href: 'https://www.postgresql.org/docs/current/pgrowlocks.html' },
    { label: 'pg_locks', href: 'https://www.postgresql.org/docs/current/view-pg-locks.html' },
  ],
};
