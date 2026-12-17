import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: versions of account 1 (back floor, one tile per version, oldest left) and of the two doctors'
 * on-call rows (front floor). Sessions A and B stand behind the back floor; their label names their
 * isolation level. A dashed flowing arrow shows which version a session's snapshot sees.
 */

const ACC_Y = 0;
const DOC_Y = 3;

type Level = 'RC' | 'RR' | 'SER';
const session = (s: 'A' | 'B', level: Level, opts: { focus?: boolean; failed?: boolean } = {}): Block =>
  pillar(`s${s}`, s === 'A' ? 0.6 : 3.2, -1.8, `${s} · ${level}`, {
    kind: opts.failed ? 'dead' : 'txn',
    h: 1.3,
    focus: opts.focus,
  });

const acc = (n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(`a${n}`, n, kind, label, { y0: ACC_Y, focus });
const doc = (n: number, kind: Block['kind'], label: string, focus = false) =>
  tup(`d${n}`, n, kind, label, { y0: DOC_Y, focus });

const sees = (s: 'A' | 'B', target: string): Link => ({
  id: `${s}-sees-${target}`,
  from: `s${s}`,
  to: target,
  kind: 'sees',
});

const line = (s: string, stmt: string, result: string, state: InspectorRow['state'] = 'neutral', label = 'ran') =>
  row([s, stmt, result], state, label);

export const lesson: Lesson = {
  slug: 'isolation-levels',
  module: 'locks',
  title: 'What each isolation level really promises',
  summary:
    'Two transactions run side by side, and what each one sees depends on when its snapshot was taken. Watch the same reads give different answers under READ COMMITTED and REPEATABLE READ, lose a deposit, break an on-call rule, and see SERIALIZABLE refuse to let that happen. These are transaction isolation levels.',
  minutes: 11,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Why UPDATE writes a new row', 'Row locks live inside the row'],
  scene: {
    floors: [
      { x: 0, y: ACC_Y, cols: 6, rows: 1, numbers: false, label: 'accounts · versions of id 1' },
      { x: 0, y: DOC_Y, cols: 6, rows: 1, numbers: false, label: 'doctors · on-call rows' },
    ],
    legend: [
      { kind: 'live', label: 'committed version' },
      { kind: 'new', label: 'not committed yet' },
      { kind: 'dead', label: 'replaced' },
      { kind: 'txn', label: 'session (its level)' },
    ],
    inspector: {
      title: 'What each session sees',
      hint: 'RC = READ COMMITTED, RR = REPEATABLE READ, SER = SERIALIZABLE',
      columns: ['session', 'statement', 'sees / result'],
    },
    // Steps 4 and 5 swap levels: step 4 at READ COMMITTED, step 5 at REPEATABLE READ. The other steps already show
    // both levels in turn, or (write skew) end the same at either level.
    whatIf: {
      label: 'isolation',
      options: ['RR, then RC', 'RC, then RR'],
      steps: {
        4: {
          title: 'READ COMMITTED writes on the newest version',
          body: `<p>Now replay step 3 with a plain <code>BEGIN</code>, so A is READ COMMITTED. Each statement takes a fresh snapshot, and B committed 200 before A's <code>UPDATE</code> started. The <code>UPDATE</code> finds version 3, adds 10 and writes 210. No error, and B's change is kept. Had B not committed yet, A would wait for it, then add 10 to B's version.</p>
<p>The catch: had A's code added 10 to its first read and written 160, B's 200 would vanish with no error. That is a <em>lost update</em>.</p>`,
          code: `-- session A, READ COMMITTED this time
BEGIN;
SELECT balance FROM accounts WHERE id = 1;  -- 150
-- session B sets 200 and commits
UPDATE accounts SET balance = balance + 10 WHERE id = 1;  -- UPDATE 1
SELECT balance FROM accounts WHERE id = 1;  -- 210, A's own write
ROLLBACK;  -- undo, so the next step starts at 200`,
          blocks: [
            acc(1, 'dead', '100'),
            acc(2, 'dead', '150'),
            acc(3, 'live', '200'),
            acc(4, 'new', '210', true),
            session('A', 'RC', { focus: true }),
            session('B', 'RC'),
          ],
          links: [sees('A', 'a3')],
          rows: [
            line('A', 'UPDATE … + 10, new snapshot', 'sees version 3: 200'),
            line('A', 'result', '210, no error', 'new', 'written'),
          ],
        },
        5: {
          title: 'REPEATABLE READ turns a lost update into a retry',
          body: `<p>Now both sessions run app code in REPEATABLE READ: read the balance, 200, add 10 in the app, and write 210. A writes first, and B's <code>UPDATE</code> waits for A's row lock. When A commits, the row holds a version committed after B's snapshot. Writing 210 over it would lose A's deposit, so PostgreSQL stops B with a <em>serialization failure</em>, SQLSTATE 40001.</p>
<p>B rolls back and runs again from the start. Its new snapshot sees 210, so it writes 220 and both deposits count. Had A rolled back instead, B's update would go ahead.</p>`,
          code: `-- A and B, each:
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT balance FROM accounts WHERE id = 1;      -- 200 (both)
UPDATE accounts SET balance = 210 WHERE id = 1; -- app computed 200 + 10; B waits
-- A: COMMIT;  B's waiting UPDATE then fails:
-- ERROR:  could not serialize access due to concurrent update
-- B: ROLLBACK; retry from BEGIN: reads 210, writes 220`,
          blocks: [
            acc(3, 'dead', '200'),
            acc(4, 'live', '210', true),
            session('A', 'RR'),
            session('B', 'RR', { failed: true, focus: true }),
          ],
          links: [sees('B', 'a3')],
          rows: [
            line('A', 'read 200, write 210', 'committed', 'live', 'ok'),
            line('B', 'read 200, write 210', 'ERROR 40001 after A commits', 'warning', 'failed'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'A snapshot decides what you see',
        body: `<p>From the MVCC lesson: a query reads through a <em>snapshot</em>, a record of which transactions had committed at one moment. Versions written by anyone else are invisible to it.</p>
<p>The <em>isolation level</em> decides when a transaction takes its snapshot, and what happens when it tries to change a row someone else changed. PostgreSQL has three levels in practice: READ COMMITTED, the default, REPEATABLE READ and SERIALIZABLE. Account 1 starts at 100.</p>`,
        code: `SHOW default_transaction_isolation;  -- read committed

BEGIN ISOLATION LEVEL REPEATABLE READ;  -- per transaction
-- READ UNCOMMITTED is accepted but behaves as READ COMMITTED`,
        blocks: [acc(1, 'live', '100', true)],
        rows: [line('—', 'account 1', 'balance 100', 'live', 'committed')],
      },
      {
        title: 'READ COMMITTED: a snapshot per statement',
        body: `<p>Under READ COMMITTED, each statement takes a fresh snapshot when it starts. Session A begins a transaction and reads account 1: 100.</p>
<p>Session B changes it to 150 and commits. When A reads again, inside the same transaction, its new snapshot includes B's commit and it gets 150. Two identical reads, two answers: a <em>non-repeatable read</em>. Rows inserted and committed by others also appear between statements.</p>`,
        code: `-- session A
BEGIN;
SELECT balance FROM accounts WHERE id = 1;  -- 100
-- session B
UPDATE accounts SET balance = 150 WHERE id = 1;  -- autocommit
-- session A
SELECT balance FROM accounts WHERE id = 1;  -- 150`,
        blocks: [
          acc(1, 'dead', '100'),
          acc(2, 'live', '150', true),
          session('A', 'RC', { focus: true }),
          session('B', 'RC'),
        ],
        links: [sees('A', 'a2')],
        rows: [
          line('A', '1st SELECT', '100'),
          line('B', 'UPDATE … COMMIT', 'balance 150', 'live', 'committed'),
          line('A', '2nd SELECT, new snapshot', '150', 'warning', 'changed'),
        ],
      },
      {
        title: 'REPEATABLE READ: one snapshot',
        body: `<p>Under REPEATABLE READ, the snapshot is taken at the first statement of the transaction and kept until the end. A reads 150. B changes it to 200 and commits. A reads again and still gets 150: version 2 is the one its snapshot sees.</p>
<p>The whole transaction sees the database as of one moment, which is what a report that runs several queries needs. In PostgreSQL this level also hides rows others insert later, which the SQL standard does not require.</p>`,
        code: `-- session A
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT balance FROM accounts WHERE id = 1;  -- 150
-- session B
UPDATE accounts SET balance = 200 WHERE id = 1;
-- session A
SELECT balance FROM accounts WHERE id = 1;  -- still 150`,
        ask: {
          kind: 'choose',
          prompt:
            'Session A begins a REPEATABLE READ transaction and reads the balance: 150. Session B then sets it to 200 and commits. A reads the balance again. What does A get?',
          options: ['150, the same as before', '200, the new committed value', 'An error, because the row changed'],
          answer: 0,
          explain:
            'A REPEATABLE READ transaction keeps the snapshot from its first statement, so a repeated read gives the same answer even after B commits.',
        },
        blocks: [
          acc(1, 'dead', '100'),
          acc(2, 'dead', '150', true),
          acc(3, 'live', '200'),
          session('A', 'RR', { focus: true }),
          session('B', 'RC'),
        ],
        links: [sees('A', 'a2')],
        rows: [
          line('A', '1st SELECT', '150'),
          line('B', 'UPDATE … COMMIT', 'balance 200', 'live', 'committed'),
          line('A', '2nd SELECT, same snapshot', '150', 'live', 'stable'),
        ],
      },
      {
        title: 'REPEATABLE READ refuses stale writes',
        body: `<p>Now A tries to add 10 to account 1. The version its snapshot sees, 150, has been replaced by a transaction that committed after A's snapshot was taken. Writing 160 would silently undo B's change.</p>
<p>So PostgreSQL stops A with a <em>serialization failure</em>, SQLSTATE 40001. The transaction can only roll back. The application is expected to run it again from the start, when it will see 200.</p>`,
        code: `-- session A (still in the REPEATABLE READ transaction)
UPDATE accounts SET balance = balance + 10 WHERE id = 1;
-- ERROR: could not serialize access due to concurrent update
ROLLBACK;  -- then retry the whole transaction`,
        blocks: [
          acc(1, 'dead', '100'),
          acc(2, 'dead', '150'),
          acc(3, 'live', '200', true),
          session('A', 'RR', { failed: true, focus: true }),
          session('B', 'RC'),
        ],
        links: [sees('A', 'a2')],
        rows: [
          line('A', 'UPDATE … + 10', 'version 2 was replaced after the snapshot'),
          line('A', 'result', 'ERROR 40001: retry', 'warning', 'failed'),
        ],
      },
      {
        title: 'READ COMMITTED can lose an update',
        body: `<p>Back in READ COMMITTED, both sessions run app code that reads the balance, 200, adds 10, and writes the result. A writes 210. B's <code>UPDATE</code> waits for A's row lock, then writes 210 on top. Two deposits, one counted: a <em>lost update</em>, and no error.</p>
<p><code>SET balance = balance + 10</code> in SQL would be safe: after waiting, READ COMMITTED re-reads the newest version and adds to that. Compute in SQL, lock with <code>FOR UPDATE</code> first, or use REPEATABLE READ and retry.</p>`,
        code: `-- A and B, each:
BEGIN;
SELECT balance FROM accounts WHERE id = 1;     -- 200 (both)
UPDATE accounts SET balance = 210 WHERE id = 1; -- app computed 200 + 10
COMMIT;
-- result: 210, not 220

UPDATE accounts SET balance = balance + 10 WHERE id = 1;  -- safe`,
        blocks: [
          acc(3, 'dead', '200'),
          acc(4, 'dead', '210'),
          acc(5, 'live', '210', true),
          session('A', 'RC'),
          session('B', 'RC', { focus: true }),
        ],
        links: [sees('B', 'a5')],
        rows: [
          line('A', 'read 200, write 210', 'committed', 'live', 'ok'),
          line('B', 'read 200, write 210', 'overwrote A', 'warning', 'lost'),
        ],
      },
      {
        title: 'Write skew: both rules pass, the rule breaks',
        body: `<p>A hospital rule says at least one doctor must be on call. Alice and Bob both are, and both want to leave. Each session, in REPEATABLE READ, counts the doctors on call, sees 2, and takes one doctor off: A takes Alice off, B takes Bob off.</p>
<p>They change different rows, so there is no conflict to detect, and both commit. Nobody is on call. Each transaction was correct on its own snapshot; together they broke the rule. This is <em>write skew</em>.</p>`,
        code: `-- A (Alice)                           -- B (Bob)
BEGIN ISOLATION LEVEL REPEATABLE READ;  BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT count(*) FROM doctors            SELECT count(*) FROM doctors
WHERE on_call;  -- 2                    WHERE on_call;  -- 2
UPDATE doctors SET on_call = false      UPDATE doctors SET on_call = false
WHERE name = 'alice';                   WHERE name = 'bob';
COMMIT;                                 COMMIT;  -- both succeed`,
        blocks: [
          doc(1, 'dead', 'on'),
          doc(2, 'dead', 'on'),
          doc(3, 'live', 'off', true),
          doc(4, 'live', 'off', true),
          session('A', 'RR', { focus: true }),
          session('B', 'RR', { focus: true }),
        ],
        rows: [
          line('A', 'count on call → 2, Alice off', 'committed', 'live', 'ok'),
          line('B', 'count on call → 2, Bob off', 'committed', 'live', 'ok'),
          line('result', 'doctors on call', '0', 'warning', 'broken'),
        ],
      },
      {
        title: 'SERIALIZABLE catches it',
        body: `<p>Run both transactions as SERIALIZABLE and one of them fails, here at B's <code>COMMIT</code>. PostgreSQL records what each serializable transaction read, here "all doctors on call", and notices that each one changed rows the other had read. No order of running them one at a time could give this result.</p>
<p>The failure is again SQLSTATE 40001, and the retry sees one doctor on call and stops. The price: every transaction needs retry code, and now and then one fails that was actually fine.</p>`,
        code: `-- same two transactions, BEGIN ISOLATION LEVEL SERIALIZABLE
-- session B
COMMIT;
-- ERROR: could not serialize access due to read/write
--        dependencies among transactions

SELECT mode, count(*) FROM pg_locks WHERE mode = 'SIReadLock' GROUP BY 1;`,
        ask: {
          kind: 'choose',
          prompt:
            'Alice and Bob each count the doctors on call and take themselves off, in two SERIALIZABLE transactions. What happens?',
          options: [
            'Both commit, as at REPEATABLE READ',
            'One commits and the other fails with a serialization failure',
            'The second one waits for the first to commit, then both succeed',
          ],
          answer: 1,
          explain:
            'SERIALIZABLE finds that no one-at-a-time order gives this result, so it rolls one transaction back with SQLSTATE 40001 and the application retries it.',
        },
        blocks: [
          doc(1, 'dead', 'on'),
          doc(2, 'live', 'on', true),
          doc(3, 'live', 'off'),
          session('A', 'SER'),
          session('B', 'SER', { failed: true, focus: true }),
        ],
        rows: [
          line('A', 'Alice off', 'committed', 'live', 'ok'),
          line('B', 'Bob off', 'ERROR 40001 at COMMIT: retry', 'warning', 'failed'),
          line('result', 'doctors on call', '1 (Bob)', 'live', 'rule holds'),
        ],
      },
      {
        title: 'Choosing a level',
        body: `<p>READ COMMITTED never raises serialization failures, and most applications run on it. Do read-modify-write in a single SQL statement or with <code>FOR UPDATE</code>, and it is safe.</p>
<p>Use REPEATABLE READ for reports and exports that must see one consistent moment. Use SERIALIZABLE when correctness depends on rules spanning several rows, like the on-call rule, and the application retries on SQLSTATE 40001. Long read-only reports can use <code>SERIALIZABLE READ ONLY DEFERRABLE</code>, which never fails.</p>`,
        code: `BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY DEFERRABLE;
-- waits for a safe snapshot, then can never get a serialization failure
SELECT ... ;
COMMIT;`,
        blocks: [doc(2, 'live', 'on'), doc(3, 'live', 'off')],
        rows: [
          line('READ COMMITTED', 'snapshot per statement', 'no retries; mind read-modify-write', 'neutral', 'level'),
          line('REPEATABLE READ', 'one snapshot', 'retry on 40001', 'neutral', 'level'),
          line('SERIALIZABLE', 'one snapshot + read tracking', 'retry on 40001; no anomalies', 'neutral', 'level'),
        ],
      },
    ],
  },
  takeaways: [
    'READ COMMITTED, the default, takes a new snapshot for each statement, so repeated reads in one transaction can differ.',
    'REPEATABLE READ keeps one snapshot for the whole transaction and fails with SQLSTATE 40001 instead of overwriting a row changed after its snapshot.',
    'Read-modify-write in application code can lose updates under READ COMMITTED; write it as one SQL statement or lock with FOR UPDATE.',
    'Only SERIALIZABLE prevents write skew, by tracking what each transaction read. Every transaction at REPEATABLE READ or SERIALIZABLE needs retry logic for 40001.',
  ],
  further: [
    { label: 'Transaction isolation', href: 'https://www.postgresql.org/docs/current/transaction-iso.html' },
    { label: 'SET TRANSACTION', href: 'https://www.postgresql.org/docs/current/sql-set-transaction.html' },
    {
      label: 'Serialization failure handling',
      href: 'https://www.postgresql.org/docs/current/mvcc-serialization-failure-handling.html',
    },
  ],
};
