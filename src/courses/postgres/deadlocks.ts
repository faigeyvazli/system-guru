import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the accounts page with rows 1 and 2, and new versions to their right; sessions A and B behind
 * it. A session points at the session it waits for, so a deadlock is drawn as two arrows forming a
 * loop. Locked versions are "expiring" (dashed outline). A is xid 741, pid 4321; B is xid 742, pid 4322.
 */

type S = 'A' | 'B';
const session = (s: S, opts: { focus?: boolean; waiting?: boolean; failed?: boolean } = {}): Block =>
  pillar(`s${s}`, s === 'A' ? 0.4 : 3.0, -1.8, s === 'A' ? 'A · 741' : 'B · 742', {
    kind: opts.failed ? 'dead' : opts.waiting ? 'new' : 'txn',
    h: 1.3,
    focus: opts.focus,
  });
const waitsFor = (a: S, b: S): Link => ({ id: `w${a}${b}`, from: `s${a}`, to: `s${b}`, kind: 'points' });

const t = (n: number, kind: Block['kind'], label: string, focus = false) => tup(`t${n}`, n, kind, label, { focus });

const r = (what: string, holder: string, waits: string, state: InspectorRow['state'], label: string) =>
  row([what, holder, waits], state, label);

export const lesson: Lesson = {
  slug: 'deadlocks',
  module: 'locks',
  title: 'Deadlocks, step by step',
  summary:
    'Two transfers between the same two accounts, started in opposite order, can wait for each other forever. Watch the circle close, see PostgreSQL find it after one second and cancel one side, and learn the one habit that prevents it. This is deadlock detection.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Row locks live inside the row'],
  scene: {
    cols: 5,
    rows: 1,
    floorLabel: 'accounts · page 0',
    legend: [
      { kind: 'live', label: 'row version' },
      { kind: 'expiring', label: 'locked' },
      { kind: 'new', label: 'new, not committed' },
      { kind: 'dead', label: 'replaced or rolled back' },
      { kind: 'txn', label: 'session' },
    ],
    inspector: {
      title: 'Who holds, who waits',
      hint: 'what <code>pg_locks</code> and the error message show',
      columns: ['what', 'held by', 'waiting'],
    },
    steps: [
      {
        title: 'Two transfers, opposite order',
        body: `<p>Two transfers run at the same time. Session A moves 10 from account 1 to account 2. Session B moves 20 from account 2 to account 1. Each is a transaction with two <code>UPDATE</code>s, and each <code>UPDATE</code> locks the row it changes until the transaction ends.</p>
<p>The only difference is the order: A touches account 1 first, B touches account 2 first. Account 1 holds 100 and account 2 holds 250.</p>`,
        code: `-- session A                         -- session B
BEGIN;                                 BEGIN;
UPDATE accounts SET balance = balance  UPDATE accounts SET balance = balance
  - 10 WHERE id = 1;                     - 20 WHERE id = 2;
UPDATE accounts SET balance = balance  UPDATE accounts SET balance = balance
  + 10 WHERE id = 2;                     + 20 WHERE id = 1;
COMMIT;                                COMMIT;`,
        blocks: [t(1, 'live', '100'), t(2, 'live', '250'), session('A'), session('B')],
        rows: [r('account 1', '—', '—', 'live', 'free'), r('account 2', '—', '—', 'live', 'free')],
      },
      {
        title: 'A locks account 1',
        body: `<p>A runs its first <code>UPDATE</code>. Account 1 gets a new version, balance 90, and the old version carries A's transaction id, 741, in <code>xmax</code>: a row lock that lasts until A commits or rolls back.</p>
<p>Nothing is wrong yet. Row locks are ordinary, and they usually last a few milliseconds. Readers are not affected: a <code>SELECT</code> of account 1 still sees 100 until A commits.</p>`,
        code: `-- session A
BEGIN;
UPDATE accounts SET balance = balance - 10 WHERE id = 1;`,
        blocks: [
          t(1, 'expiring', '100', true),
          t(2, 'live', '250'),
          t(3, 'new', '90'),
          session('A', { focus: true }),
          session('B'),
        ],
        rows: [r('account 1', 'A (741)', '—', 'expiring', 'locked'), r('account 2', '—', '—', 'live', 'free')],
      },
      {
        title: 'B locks account 2',
        body: `<p>At the same moment B runs its first <code>UPDATE</code>, on account 2. That row is free, so B locks it and writes a new version, 230.</p>
<p>Each session now holds one lock, and each is about to ask for the row the other holds. Both are inside their own transaction, so neither lock goes away before its <code>COMMIT</code>, and that is what makes the next two steps dangerous.</p>`,
        code: `-- session B
BEGIN;
UPDATE accounts SET balance = balance - 20 WHERE id = 2;`,
        blocks: [
          t(1, 'expiring', '100'),
          t(2, 'expiring', '250', true),
          t(3, 'new', '90'),
          t(4, 'new', '230'),
          session('A'),
          session('B', { focus: true }),
        ],
        rows: [
          r('account 1', 'A (741)', '—', 'expiring', 'locked'),
          r('account 2', 'B (742)', '—', 'expiring', 'locked'),
        ],
      },
      {
        title: 'A waits for B',
        body: `<p>A runs its second <code>UPDATE</code>, on account 2. It finds B's id in <code>xmax</code> and B still running, so A waits for transaction 742 to end, as in the row lock lesson. A plain wait: when B finishes, A continues.</p>
<p>The arrow on the stage is an edge in the <em>waits-for graph</em>: A waits for B. <code>pg_locks</code> shows it as A's ungranted ShareLock on transaction 742.</p>`,
        code: `-- session A
UPDATE accounts SET balance = balance + 10 WHERE id = 2;  -- hangs`,
        ask: {
          kind: 'pick',
          prompt: 'A runs its second <code>UPDATE</code>, on account 2. Which session does A wait for?',
          answer: 'sB',
          explain: 'A finds the transaction id of B in <code>xmax</code> and waits for transaction 742 to end.',
        },
        blocks: [
          t(1, 'expiring', '100'),
          t(2, 'expiring', '250'),
          t(3, 'new', '90'),
          t(4, 'new', '230'),
          session('A', { waiting: true, focus: true }),
          session('B'),
        ],
        links: [waitsFor('A', 'B')],
        rows: [
          r('account 1', 'A (741)', '—', 'expiring', 'locked'),
          r('account 2', 'B (742)', 'A', 'warning', 'contended'),
        ],
      },
      {
        title: 'B waits for A: the circle closes',
        body: `<p>B runs its second <code>UPDATE</code>, on account 1, and finds A's lock. Now B waits for A while A waits for B. The waits-for graph has a cycle, and a cycle is a <em>deadlock</em>: neither transaction can ever finish, because each one ends only after the other does.</p>
<p>Left alone, both would wait forever and keep their locks, blocking anyone else who needs these two accounts.</p>`,
        code: `-- session B
UPDATE accounts SET balance = balance + 20 WHERE id = 1;  -- hangs`,
        blocks: [
          t(1, 'expiring', '100'),
          t(2, 'expiring', '250'),
          t(3, 'new', '90'),
          t(4, 'new', '230'),
          session('A', { waiting: true }),
          session('B', { waiting: true, focus: true }),
        ],
        links: [waitsFor('A', 'B'), waitsFor('B', 'A')],
        rows: [
          r('account 1', 'A (741)', 'B', 'warning', 'contended'),
          r('account 2', 'B (742)', 'A', 'warning', 'contended'),
        ],
      },
      {
        title: 'After one second, a check',
        body: `<p>Searching for cycles costs time, so PostgreSQL does not do it on every wait. A session that has waited for <code>deadlock_timeout</code>, 1 second by default, runs the check: it follows the waits-for graph outward from itself and looks for a path back.</p>
<p>A started waiting first, so its second passes first. From A, the graph leads to B, and from B straight back to A. Cycle found.</p>`,
        code: `SHOW deadlock_timeout;  -- 1s

SELECT pid, pg_blocking_pids(pid) FROM pg_stat_activity
WHERE wait_event_type = 'Lock';
-- 4321 | {4322}
-- 4322 | {4321}`,
        blocks: [
          t(1, 'expiring', '100'),
          t(2, 'expiring', '250'),
          t(3, 'new', '90'),
          t(4, 'new', '230'),
          session('A', { waiting: true, focus: true }),
          session('B', { waiting: true, focus: true }),
        ],
        links: [waitsFor('A', 'B'), waitsFor('B', 'A')],
        rows: [
          r('A (pid 4321)', 'waits 1 s', 'runs the check', 'warning', 'checking'),
          r('cycle', 'A → B → A', '—', 'warning', 'deadlock'),
        ],
      },
      {
        title: 'One side is cancelled',
        body: `<p>The session that finds the cycle normally cancels its own transaction, here A, with <code>ERROR: deadlock detected</code>, SQLSTATE 40P01. Its changes roll back and its locks are released. The docs warn that which transaction gets cancelled is hard to predict, so do not rely on it.</p>
<p>B was waiting for A, so it wakes up, updates account 1 to 120 and commits. B's transfer is done; A's must be retried.</p>`,
        code: `-- session A
-- ERROR: deadlock detected

-- session B: the UPDATE returns
COMMIT;`,
        ask: {
          kind: 'choose',
          prompt: 'The check finds the cycle between A and B. What does PostgreSQL do?',
          options: [
            'It cancels both transactions',
            'It cancels one transaction and lets the other finish',
            'It keeps both waiting until someone cancels one by hand',
          ],
          answer: 1,
          explain:
            'PostgreSQL aborts one transaction in the cycle, which releases its locks, so the other can go on and finish.',
        },
        blocks: [
          t(1, 'dead', '100'),
          t(2, 'dead', '250'),
          t(3, 'dead', '90'),
          t(4, 'live', '230'),
          t(5, 'live', '120', true),
          session('A', { failed: true, focus: true }),
          session('B'),
        ],
        rows: [
          r('A', 'rolled back', 'ERROR 40P01', 'dead', 'cancelled'),
          r('account 1', '120', 'B committed', 'live', 'free'),
          r('account 2', '230', 'B committed', 'live', 'free'),
        ],
      },
      {
        title: 'Reading the error',
        body: `<p>The error names both sides of the cycle: which process waits for which transaction, and who blocks it. The server log adds the full text of each query, which is usually enough to find the two code paths that lock in opposite order.</p>
<p><code>log_lock_waits</code> also logs any lock wait longer than <code>deadlock_timeout</code>, deadlock or not. It is on by default in PostgreSQL 19 and off in earlier versions.</p>`,
        code: `-- ERROR:  deadlock detected
-- DETAIL: Process 4321 waits for ShareLock on transaction 742;
--         blocked by process 4322.
--         Process 4322 waits for ShareLock on transaction 741;
--         blocked by process 4321.
-- HINT:   See server log for query details.
-- CONTEXT: while updating tuple (0,2) in relation "accounts"`,
        blocks: [t(4, 'live', '230'), t(5, 'live', '120'), session('B')],
        rows: [
          r('process 4321 (A)', 'waits for xid 742', 'blocked by 4322', 'neutral', 'detail'),
          r('process 4322 (B)', 'waits for xid 741', 'blocked by 4321', 'neutral', 'detail'),
        ],
      },
      {
        title: 'Lock in the same order',
        body: `<p>A deadlock needs two transactions that take the same locks in different orders. Make every transfer lock the lower account id first, and the second transfer simply waits for the first to finish. A wait is not a deadlock.</p>
<p>One way: lock both rows up front with <code>ORDER BY id FOR UPDATE</code>. Keep transactions short, and still retry on 40P01, because other code paths may lock in their own order.</p>`,
        code: `BEGIN;
SELECT id FROM accounts WHERE id IN (1, 2)
ORDER BY id FOR UPDATE;            -- always 1, then 2
UPDATE accounts SET balance = balance - 10 WHERE id = 1;
UPDATE accounts SET balance = balance + 10 WHERE id = 2;
COMMIT;`,
        blocks: [
          t(4, 'live', '230'),
          t(5, 'live', '120'),
          session('A', { focus: true }),
          session('B', { waiting: true }),
        ],
        links: [waitsFor('B', 'A')],
        rows: [
          r('A', 'locks 1, then 2', '—', 'live', 'runs'),
          r('B', 'wants 1 first', 'waits for A, no cycle', 'new', 'waits'),
        ],
      },
    ],
  },
  takeaways: [
    'A deadlock is a cycle of transactions each waiting for a lock another one holds; none can ever finish on its own.',
    'A session that has waited deadlock_timeout (1 s) searches the waits-for graph; if it finds a cycle, one transaction is cancelled with SQLSTATE 40P01 and the others continue.',
    'The error names the processes and transactions in the cycle; log_lock_waits (on by default only in 19) logs long waits too.',
    'Take locks in a consistent order, for example ORDER BY id FOR UPDATE, keep transactions short, and retry on 40P01.',
  ],
  further: [
    {
      label: 'Explicit locking: deadlocks',
      href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-DEADLOCKS',
    },
    { label: 'deadlock_timeout', href: 'https://www.postgresql.org/docs/current/runtime-config-locks.html' },
    {
      label: 'log_lock_waits',
      href: 'https://www.postgresql.org/docs/current/runtime-config-logging.html#GUC-LOG-LOCK-WAITS',
    },
    {
      label: 'Lock manager README: deadlock detection',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/storage/lmgr/README',
    },
  ],
};
