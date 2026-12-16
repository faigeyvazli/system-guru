import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: two floors for the lock on one table, orders. Back: sessions that hold a lock on it.
 * Front: sessions waiting for one, in arrival order from the left. Sessions are pillars; a session keeps
 * its id when it moves from waiting to holding, so it glides across. Each waiter points at the session
 * it waits for. Pillars stand two tiles apart so their labels stay clear of each other.
 */

const HOLD = { x0: 0, y0: 0 };
const WAIT = { x0: 3, y0: 3 };

type S = 'A' | 'B' | 'M' | 'C' | 'D' | 'E';
const LABEL: Record<S, string> = {
  A: 'A report',
  B: 'B insert',
  M: 'M alter',
  C: 'C select',
  D: 'D select',
  E: 'E insert',
};

/** Slot n is every other tile (1, 3, 5, 7), so upright labels never run into the next pillar. */
const at = (floor: typeof HOLD, n: number) => ({ x: floor.x0 + 2 * (n - 1) + 0.22, y: floor.y0 + 0.22 });
const holds = (s: S, n: number, focus = false): Block => {
  const p = at(HOLD, n);
  return pillar(`s${s}`, p.x, p.y, LABEL[s], { kind: s === 'M' ? 'expiring' : 'txn', h: 1.2, focus });
};
const waits = (s: S, n: number, focus = false): Block => {
  const p = at(WAIT, n);
  return pillar(`s${s}`, p.x, p.y, LABEL[s], { kind: 'new', h: 1.2, focus });
};
const blockedBy = (a: S, b: S): Link => ({ id: `${a}-${b}`, from: `s${a}`, to: `s${b}`, kind: 'points' });

const MODE: Record<S, [string, string]> = {
  A: ['SELECT (long report)', 'AccessShareLock'],
  B: ['INSERT', 'RowExclusiveLock'],
  M: ['ALTER TABLE … ADD COLUMN', 'AccessExclusiveLock'],
  C: ['SELECT', 'AccessShareLock'],
  D: ['SELECT', 'AccessShareLock'],
  E: ['INSERT', 'RowExclusiveLock'],
};
const granted = (s: S): InspectorRow => row([s, ...MODE[s]], 'live', 'granted');
const waiting = (s: S): InspectorRow => row([s, ...MODE[s]], 'warning', 'waiting');

export const lesson: Lesson = {
  slug: 'lock-queue',
  module: 'locks',
  title: 'Why one ALTER TABLE froze everything',
  summary:
    'Adding a nullable column takes milliseconds, yet it can stop every query on a table for as long as one slow report runs. Watch table locks queue up in arrival order, see why harmless SELECTs end up waiting behind the ALTER, and how lock_timeout prevents it. This is the lock queue.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Row locks live inside the row'],
  scene: {
    floors: [
      { x: HOLD.x0, y: HOLD.y0, cols: 7, rows: 1, numbers: false, label: 'holds a lock on orders' },
      { x: WAIT.x0, y: WAIT.y0, cols: 7, rows: 1, numbers: false, label: 'waiting · in arrival order, left first' },
    ],
    legend: [
      { kind: 'txn', label: 'holds its lock' },
      { kind: 'expiring', label: 'holds ACCESS EXCLUSIVE' },
      { kind: 'new', label: 'waiting' },
    ],
    inspector: {
      title: 'Locks on orders',
      hint: 'from <code>pg_locks</code> and <code>pg_stat_activity</code>',
      columns: ['session', 'statement', 'table lock mode'],
    },
    steps: [
      {
        title: 'Every statement locks the table',
        body: `<p>Besides row locks, every statement takes a lock on each table it uses, held until its transaction ends. A <code>SELECT</code> takes <em>ACCESS SHARE</em>, the weakest mode; an <code>INSERT</code>, <code>UPDATE</code> or <code>DELETE</code> takes ROW EXCLUSIVE. Unlike row locks, these live in shared memory and show up in <code>pg_locks</code>.</p>
<p>Session A runs a report inside a transaction that will last ten minutes. Session B inserts an order. Their two modes do not conflict, so both are granted.</p>`,
        code: `-- session A
BEGIN;
SELECT customer_id, sum(total) FROM orders GROUP BY 1;  -- slow

SELECT pid, mode, granted FROM pg_locks
WHERE relation = 'orders'::regclass;`,
        blocks: [holds('A', 1, true), holds('B', 2, true)],
        rows: [granted('A'), granted('B')],
      },
      {
        title: 'One mode conflicts with all others',
        body: `<p>There are eight table lock modes, and each conflicts with some of the others. <em>ACCESS EXCLUSIVE</em> conflicts with every mode, including the ACCESS SHARE of a plain <code>SELECT</code>: while it is held, nobody can even read the table.</p>
<p>Most forms of <code>ALTER TABLE</code> take it, and so do <code>DROP TABLE</code>, <code>TRUNCATE</code>, <code>VACUUM FULL</code> and <code>CLUSTER</code>. <code>CREATE INDEX</code> takes SHARE, which blocks writes but not reads; <code>CREATE INDEX CONCURRENTLY</code> blocks neither.</p>`,
        code: `-- conflicts of the modes in this lesson
-- AccessShareLock     (SELECT)        ✗ AccessExclusiveLock
-- RowExclusiveLock    (INSERT/UPDATE) ✗ Share, ShareRowExclusive,
--                                       Exclusive, AccessExclusive
-- AccessExclusiveLock (most ALTER)    ✗ every mode`,
        blocks: [holds('A', 1), holds('B', 2)],
        rows: [
          row(['ACCESS SHARE', 'SELECT', 'conflicts only with ACCESS EXCLUSIVE'], 'neutral', 'mode'),
          row(['ROW EXCLUSIVE', 'INSERT, UPDATE, DELETE', 'conflicts with SHARE and stronger'], 'neutral', 'mode'),
          row(['ACCESS EXCLUSIVE', 'most ALTER TABLE, DROP, TRUNCATE', 'conflicts with every mode'], 'warning', 'mode'),
        ],
      },
      {
        title: 'The migration has to wait',
        body: `<p>B commits and leaves. Now a deploy runs a migration, session M: <code>ALTER TABLE orders ADD COLUMN note text</code>. The change itself only edits the catalog and takes milliseconds, but first M needs ACCESS EXCLUSIVE.</p>
<p>A's ACCESS SHARE conflicts with it, so M joins the table's <em>wait queue</em>. It will wait for as long as A's transaction lasts, here about ten more minutes. So far only the migration is slow.</p>`,
        code: `-- session M
ALTER TABLE orders ADD COLUMN note text;  -- hangs`,
        blocks: [holds('A', 1), waits('M', 1, true)],
        links: [blockedBy('M', 'A')],
        rows: [granted('A'), waiting('M')],
      },
      {
        title: 'Then everyone queues behind it',
        body: `<p>Sessions C, D and E arrive with ordinary queries. Their locks do not conflict with A's, so they could run. But PostgreSQL also checks the requests already waiting: a new request that conflicts with an earlier waiter goes to the back of the queue. Otherwise a stream of readers could keep M waiting forever.</p>
<p>All three conflict with M's ACCESS EXCLUSIVE, so they wait behind it. Every query on <code>orders</code> now hangs, and the application's connections fill up.</p>`,
        code: `-- sessions C, D, E
SELECT * FROM orders WHERE id = 42;          -- hangs
SELECT count(*) FROM orders;                 -- hangs
INSERT INTO orders (customer_id) VALUES (7); -- hangs`,
        ask: {
          kind: 'choose',
          prompt:
            'A holds ACCESS SHARE, and the migration M waits for ACCESS EXCLUSIVE. Now sessions C, D and E run ordinary queries. What happens to them?',
          options: [
            'They run at once, because they do not conflict with A',
            'They wait in the queue behind M',
            'They fail with an error because a migration is waiting',
          ],
          answer: 1,
          explain:
            'Ordinary queries conflict with the ACCESS EXCLUSIVE lock M is waiting for, so they queue behind M even though A alone would let them run.',
        },
        blocks: [holds('A', 1), waits('M', 1), waits('C', 2, true), waits('D', 3, true), waits('E', 4, true)],
        links: [blockedBy('M', 'A'), blockedBy('C', 'M'), blockedBy('D', 'M'), blockedBy('E', 'M')],
        rows: [granted('A'), waiting('M'), waiting('C'), waiting('D'), waiting('E')],
      },
      {
        title: 'Finding the blocker',
        body: `<p><code>pg_stat_activity</code> shows waiting sessions with <code>wait_event_type = 'Lock'</code>, and <code>pg_blocking_pids()</code> tells you who blocks each one. It counts two kinds of blocker: a session holding a conflicting lock, and a session ahead in the queue whose request conflicts.</p>
<p>So C, D and E report M as their blocker, and M reports A. The fix starts at the front of the chain: end A's report, or cancel the migration.</p>`,
        code: `SELECT pid, left(query, 40), wait_event_type,
       pg_blocking_pids(pid) AS blocked_by
FROM pg_stat_activity
WHERE wait_event_type = 'Lock';
-- M: blocked_by {A}; C, D, E: blocked_by {M}

SELECT pg_cancel_backend(<pid of M>);  -- one way out`,
        blocks: [holds('A', 1, true), waits('M', 1, true), waits('C', 2), waits('D', 3), waits('E', 4)],
        links: [blockedBy('M', 'A'), blockedBy('C', 'M'), blockedBy('D', 'M'), blockedBy('E', 'M')],
        rows: [
          row(['M', 'blocked_by', 'A (holds AccessShareLock)'], 'warning', 'hard'),
          row(['C, D, E', 'blocked_by', 'M (waits ahead of them)'], 'warning', 'soft'),
        ],
      },
      {
        title: 'The report ends, the ALTER runs',
        body: `<p>Nobody intervenes, and ten minutes later A commits. Its lock is released and the queue is checked from the front: M is first and nothing else is held, so M gets ACCESS EXCLUSIVE.</p>
<p>Adding a nullable column without a default only changes the catalog, so M is done in milliseconds. The cost of this migration was never its own run time. It was ten minutes of an unusable table while it waited.</p>`,
        code: `-- session A
COMMIT;

-- session M
-- ALTER TABLE   (returns almost at once)`,
        ask: {
          kind: 'pick',
          prompt: 'Session A commits and releases its lock. Which session is granted its lock first?',
          answer: 'sM',
          explain:
            'The queue is checked from the front, and M arrived first, so it gets ACCESS EXCLUSIVE before C, D and E, which conflict with it.',
        },
        blocks: [holds('M', 1, true), waits('C', 2), waits('D', 3), waits('E', 4)],
        links: [blockedBy('C', 'M'), blockedBy('D', 'M'), blockedBy('E', 'M')],
        rows: [granted('M'), waiting('C'), waiting('D'), waiting('E')],
      },
      {
        title: 'The queue drains',
        body: `<p>M commits. The queue is checked again: C, D and E want modes that do not conflict with each other, so all three are granted at once and their queries finish.</p>
<p>Waiting sessions are woken in arrival order, but every compatible request in a row gets through together. The application recovers as soon as the head of the queue clears.</p>`,
        code: `-- session M (in a migration tool, usually automatic)
COMMIT;`,
        blocks: [holds('C', 1, true), holds('D', 2, true), holds('E', 3, true)],
        rows: [granted('C'), granted('D'), granted('E')],
      },
      {
        title: 'lock_timeout: give up quickly',
        body: `<p>The safe pattern is to let the migration fail fast. With <code>lock_timeout</code> set, a statement that cannot get its lock within that time is cancelled and leaves the queue, so it never holds up the queries behind it for long. The migration tool retries a little later.</p>
<p>Here a new report holds the table again. M waits two seconds, gives up, and C, D and E never notice. Set it in every migration session.</p>`,
        code: `-- session M
SET lock_timeout = '2s';
ALTER TABLE orders ADD COLUMN note text;
-- ERROR: canceling statement due to lock timeout
-- (retry later)`,
        blocks: [holds('A', 1), holds('C', 2, true), holds('D', 3, true), holds('E', 4, true)],
        rows: [
          granted('A'),
          granted('C'),
          granted('D'),
          granted('E'),
          row(['M', 'ALTER TABLE … ADD COLUMN', 'gave up after 2 s'], 'dead', 'timed out'),
        ],
      },
    ],
  },
  takeaways: [
    'Every statement takes a table lock until its transaction ends: ACCESS SHARE for SELECT, ROW EXCLUSIVE for writes. Most ALTER TABLE forms need ACCESS EXCLUSIVE, which conflicts with all of them.',
    'Lock requests are granted in arrival order: a new request that conflicts with an earlier waiter waits behind it, even if it does not conflict with any granted lock.',
    'So a quick ALTER waiting behind one long transaction blocks every query on the table that arrives after it.',
    'Set lock_timeout in migrations so they fail fast and retry; find the head of a lock chain with pg_blocking_pids().',
  ],
  further: [
    {
      label: 'Explicit locking: table-level locks',
      href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-TABLES',
    },
    {
      label: 'lock_timeout',
      href: 'https://www.postgresql.org/docs/current/runtime-config-client.html#GUC-LOCK-TIMEOUT',
    },
    {
      label: 'pg_blocking_pids()',
      href: 'https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-INFO-SESSION',
    },
    {
      label: 'Lock manager README (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/storage/lmgr/README',
    },
  ],
};
