import type { Situation } from '../types';

export const deadlocksAtPeak: Situation = {
  slug: 'deadlocks-at-peak',
  title: 'Deadlock errors appear only at peak hours',
  topic: 'Locks',
  level: 'Mid',
  minutes: 5,
  summary: 'Transfers between accounts fail a few times an hour, and never in testing.',
  prompt: `<p>Our transfer service moves money between accounts. At peak hours a few transfers an hour fail with "deadlock detected". We have never seen it in testing.</p><p>What is a deadlock, why does it need peak load, and how do you make it stop?</p>`,
  evidence: [
    {
      label: 'PostgreSQL log',
      text: `ERROR:  deadlock detected
DETAIL:  Process 5120 waits for ShareLock on transaction 9031; blocked by process 5133.
  Process 5133 waits for ShareLock on transaction 9030; blocked by process 5120.
  Process 5120: UPDATE accounts SET balance = balance + 50 WHERE id = 2
  Process 5133: UPDATE accounts SET balance = balance + 20 WHERE id = 1`,
    },
  ],
  hint: 'Each process has already updated one row. Which one, and which row does it want now?',
  covers: [
    'A deadlock is a cycle: each transaction holds a row lock the other one needs',
    'One transfer goes from 1 to 2 while another goes from 2 to 1',
    'PostgreSQL cancels one of them after <code>deadlock_timeout</code>, 1 second by default',
    'Fix: lock both accounts in the same order every time, for example by <code>id</code>',
    'Retry on SQLSTATE 40P01, and keep transactions short',
  ],
  answer: `<p>Two transfers ran in opposite directions. Process 5120 took money from account 1 and now wants account 2. Process 5133 took money from account 2 and now wants account 1. Row locks last until the transaction ends, so neither can finish. That cycle is a <em>deadlock</em>.</p><p>PostgreSQL notices it. A session that has waited for <code>deadlock_timeout</code>, 1 second by default, looks for a cycle. If it finds one, it cancels its own transaction with SQLSTATE 40P01 and the other continues. No data is damaged, but one customer sees an error. It needs peak load because both transfers must overlap within a few milliseconds.</p><p>The fix is a fixed order. Before any update, I lock both rows sorted by <code>id</code>. Then the second transfer waits at its first lock, holding nothing the first one needs, and no cycle can form. I would still retry on 40P01, because another code path, such as a batch job, can break the order later.</p>`,
  proof: {
    intro: 'Lock both rows in id order first, whatever the direction of the transfer.',
    code: `BEGIN;
SELECT id FROM accounts
WHERE id IN (2, 1)
ORDER BY id
FOR UPDATE;

UPDATE accounts SET balance = balance - 50 WHERE id = 2;
UPDATE accounts SET balance = balance + 50 WHERE id = 1;
COMMIT;`,
  },
  weak: {
    says: '"I would raise <code>deadlock_timeout</code>."',
    why: 'It only sets how long a session waits before it looks for a cycle. The cycle is still there, and both customers now wait longer before one of them fails.',
  },
  followUps: [
    {
      q: 'Can a single UPDATE statement take part in a deadlock?',
      a: 'Yes. An <code>UPDATE</code> of many rows locks them in the order the plan reads them. Two such statements with different plans can meet in the middle. Lock the rows first in a subquery with <code>ORDER BY</code> and <code>FOR UPDATE</code>.',
    },
    {
      q: 'What is the difference between a deadlock and a long lock wait?',
      a: 'A long wait ends when the holder commits. A deadlock never ends by itself. <code>log_lock_waits</code> writes a log line for any wait longer than <code>deadlock_timeout</code>.',
    },
  ],
  lessons: ['deadlocks', 'row-locks'],
  sources: [
    { label: 'Deadlocks', href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-DEADLOCKS' },
    { label: 'Lock management settings', href: 'https://www.postgresql.org/docs/current/runtime-config-locks.html' },
  ],
};
