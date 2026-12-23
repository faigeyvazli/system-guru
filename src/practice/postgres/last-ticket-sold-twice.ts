import type { Situation } from '../types';

export const lastTicketSoldTwice: Situation = {
  slug: 'last-ticket-sold-twice',
  title: 'Two customers bought the last ticket',
  topic: 'Transactions',
  level: 'Mid',
  minutes: 6,
  summary: 'The code checks stock inside a transaction, and still sells one ticket to two people.',
  prompt: `<p>We sell event tickets. The code checks how many are left, then subtracts one, all inside a transaction. Last night two people bought the last ticket of the same event.</p><p>The developer says, "It is in a transaction, so this cannot happen." Where is the mistake, and how would you fix it?</p>`,
  evidence: [
    {
      label: 'What the application runs (event 7 has 1 ticket left)',
      text: `-- default isolation level
BEGIN;
SELECT tickets_left FROM events WHERE id = 7;     -- the app reads 1
-- the app checks 1 > 0 and computes 1 - 1 = 0
UPDATE events SET tickets_left = 0 WHERE id = 7;
INSERT INTO tickets (event_id, buyer_id) VALUES (7, 501);
COMMIT;`,
    },
  ],
  hint: 'Run two copies side by side. What does the second one know when its UPDATE stops waiting?',
  covers: [
    'Both transactions read 1 before either of them wrote',
    'A plain <code>SELECT</code> takes no row lock, and <code>READ COMMITTED</code> is the default',
    'The second <code>UPDATE</code> waits, then writes a value computed from an old read',
    'Fix: one <code>UPDATE</code> with <code>tickets_left &gt; 0</code> in its <code>WHERE</code>, then check the row count',
    'Alternatives: <code>SELECT ... FOR UPDATE</code>, or a stricter isolation level with retries',
  ],
  answer: `<p>A transaction makes the writes succeed or fail together. It does not stop two transactions from reading the same value. Under <code>READ COMMITTED</code>, the default, both sessions read 1. The first writes 0 and commits. The second waits for the row lock, then also writes 0, because the application computed that number earlier. This is a <em>lost update</em>.</p><p>I would move the check into the write: subtract 1 where <code>tickets_left</code> is above 0. The second session still waits, but when the lock is released PostgreSQL checks its <code>WHERE</code> again on the new version of the row. It finds 0, updates nothing, and the application reports "sold out". The <code>INSERT</code> runs only if one row was updated.</p><p>If the decision needs more logic than one statement can hold, I would read with <code>SELECT ... FOR UPDATE</code>, so the second buyer waits at the read. I would also add a <code>CHECK</code> that the count never goes below 0, as a safety net.</p>`,
  proof: {
    intro: 'One statement checks and subtracts. No row returned means sold out.',
    code: `BEGIN;
UPDATE events
SET tickets_left = tickets_left - 1
WHERE id = 7 AND tickets_left > 0
RETURNING tickets_left;
-- one row: insert the ticket. No row: ROLLBACK and say "sold out".
INSERT INTO tickets (event_id, buyer_id) VALUES (7, 501);
COMMIT;

ALTER TABLE events ADD CONSTRAINT tickets_not_negative
  CHECK (tickets_left >= 0);`,
  },
  weak: {
    says: '"I would lock it in the application," with a mutex or a flag in memory.',
    why: 'It protects one process. The second application server, a background job or a manual fix does not see that lock. The database is the one place every writer goes through.',
  },
  followUps: [
    {
      q: 'What happens to the original code under REPEATABLE READ?',
      a: 'The second <code>UPDATE</code> fails with SQLSTATE 40001, because the row changed after its snapshot. No ticket is sold twice, but the application must retry the whole transaction.',
    },
    {
      q: 'A popular event has thousands of buyers on one row. What now?',
      a: 'They queue on one row lock, so I keep that transaction short and do payment outside it. With one row per seat, <code>FOR UPDATE SKIP LOCKED</code> lets each buyer take a different free seat.',
    },
    {
      q: 'Would the CHECK constraint alone have caught this?',
      a: 'No. Both sessions wrote 0, which is a valid value. It helps only when the subtraction happens in SQL.',
    },
  ],
  lessons: ['isolation-levels', 'row-locks'],
  sources: [
    { label: 'Transaction isolation', href: 'https://www.postgresql.org/docs/current/transaction-iso.html' },
    { label: 'Row-level locks', href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS' },
  ],
};
