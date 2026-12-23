import type { Situation } from '../types';

export const alterTableOutage: Situation = {
  slug: 'alter-table-outage',
  title: 'A one-line ALTER TABLE took the site down',
  topic: 'Locks',
  level: 'Senior',
  minutes: 7,
  summary: 'Adding a nullable column should be instant, yet every request hung for four minutes.',
  prompt: `<p>At noon we ran a migration that adds one nullable column to <code>orders</code>. It should take milliseconds. Instead, every request that touches <code>orders</code> hung for four minutes, even plain reads. Then everything recovered by itself.</p><p>This is what we saw during the incident. Explain it, and tell me how you would run the migration next time.</p>`,
  evidence: [
    {
      label: 'pg_stat_activity with pg_blocking_pids()',
      text: ` pid  | blocked_by | state               | xact_age | query
------+------------+---------------------+----------+------------------------------------
 4101 | {}         | idle in transaction | 00:09:12 | SELECT * FROM orders WHERE ...
 4377 | {4101}     | active              | 00:03:40 | ALTER TABLE orders ADD COLUMN note
 4380 | {4377}     | active              | 00:03:39 | SELECT * FROM orders WHERE id = 71
 4381 | {4377}     | active              | 00:03:39 | SELECT * FROM orders WHERE id = 12
 4382 | {4377}     | active              | 00:03:38 | INSERT INTO orders ...`,
    },
  ],
  hint: 'Follow the blocked_by column to the session that waits for nobody. What is it doing?',
  covers: [
    '<code>ALTER TABLE</code> needs an <code>ACCESS EXCLUSIVE</code> lock, which conflicts even with <code>SELECT</code>',
    'It was waiting, not working: session 4101 held a lock from an open, idle transaction',
    'Lock requests queue, so every later query waited behind the waiting <code>ALTER</code>',
    'Next time: a short <code>lock_timeout</code>, and retry',
    'Limit forgotten transactions with <code>idle_in_transaction_session_timeout</code>',
  ],
  answer: `<p>The <code>ALTER</code> was not slow; it never started. Adding a nullable column does not rewrite the table, but it needs an <code>ACCESS EXCLUSIVE</code> lock for a moment, and that lock conflicts with every other one.</p><p>Session 4101 had read <code>orders</code> and left its transaction open. A <code>SELECT</code> takes a light lock and keeps it until the transaction ends, so the <code>ALTER</code> had to wait. Lock requests wait in a queue. Each new query conflicts with the waiting <code>ALTER</code>, so it lined up behind it, reads included. When 4101 ended its transaction, the <code>ALTER</code> ran in milliseconds and the queue emptied.</p><p>During the incident I would cancel the <code>ALTER</code>, which frees everyone at once, and then deal with 4101. Next time the migration sets <code>lock_timeout</code> to a second or two. If it cannot get the lock it fails, the queue clears, and it tries again later. I would also set <code>idle_in_transaction_session_timeout</code>, and find the code that holds a transaction open.</p>`,
  proof: {
    intro: 'Find the head of the queue, then run the migration so that it gives up quickly.',
    code: `SELECT pid, pg_blocking_pids(pid) AS blocked_by, state,
       now() - xact_start AS xact_age, query
FROM pg_stat_activity
WHERE datname = current_database()
ORDER BY xact_start;

-- the migration, retried by the deploy script when it times out
SET lock_timeout = '2s';
ALTER TABLE orders ADD COLUMN note text;`,
  },
  weak: {
    says: '"<code>ALTER TABLE</code> rewrites the table, so we should do it at night."',
    why: 'This form does not rewrite anything. At night one forgotten transaction or a long backup causes the same queue, with nobody watching.',
  },
  followUps: [
    {
      q: 'Which ALTER TABLE changes do rewrite the table?',
      a: 'Most column type changes, such as <code>int</code> to <code>bigint</code>, and adding a column with a volatile default such as <code>clock_timestamp()</code>. A constant default has not needed a rewrite since PostgreSQL 11.',
    },
    {
      q: 'How do you add a foreign key to a large, busy table?',
      a: 'In two steps. <code>ADD CONSTRAINT ... NOT VALID</code> checks new rows only and takes its lock briefly. <code>VALIDATE CONSTRAINT</code> then checks old rows under a lock that lets reads and writes continue.',
    },
    {
      q: 'Why not just kill session 4101 first?',
      a: 'It works if nothing else holds a lock, but there may be a second long transaction behind it. Cancelling the <code>ALTER</code> clears the queue whatever is at its head.',
    },
  ],
  lessons: ['lock-queue', 'connection-pooling'],
  sources: [
    { label: 'ALTER TABLE', href: 'https://www.postgresql.org/docs/current/sql-altertable.html' },
    {
      label: 'Table-level locks',
      href: 'https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-TABLES',
    },
    {
      label: 'Statement behaviour: timeouts',
      href: 'https://www.postgresql.org/docs/current/runtime-config-client.html#RUNTIME-CONFIG-CLIENT-STATEMENT',
    },
  ],
};
