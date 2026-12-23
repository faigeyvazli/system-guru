import type { Situation } from '../types';

export const tooManyClients: Situation = {
  slug: 'too-many-clients',
  title: 'New application servers, and the database refuses connections',
  topic: 'Connections',
  level: 'Mid',
  minutes: 6,
  summary: 'The team tripled the application servers, and requests fail while the database sits almost idle.',
  prompt: `<p>Traffic grew, so we went from 4 application servers to 12. Each keeps a pool of 20 connections. Now some requests fail with "remaining connection slots are reserved", although the database CPU is almost idle.</p><p>A colleague wants to set <code>max_connections</code> to 2,000. What do you say?</p>`,
  evidence: [
    {
      label: 'Settings and sessions on an 8-core server',
      text: `SHOW max_connections;                  -- 100
SHOW superuser_reserved_connections;   -- 3

SELECT state, count(*) FROM pg_stat_activity
WHERE backend_type = 'client backend' GROUP BY state;

 state               | count
---------------------+-------
 idle                |    85
 idle in transaction |     7
 active              |     5`,
    },
  ],
  hint: 'Multiply servers by pool size. Then look at how many of the open connections do any work.',
  covers: [
    '12 servers with 20 connections each want 240; the limit is 100, 3 of them kept for superusers',
    'Only 5 connections are working, so capacity is not the problem',
    'Every connection is an operating system process with its own memory',
    'Fix: smaller pools, or PgBouncer in transaction mode in front of the database',
    'The 7 sessions idle in a transaction hold locks and old snapshots, and need their own fix',
  ],
  answer: `<p>12 servers with 20 connections each ask for 240, and the limit is 100, with 3 kept back for superusers. All 97 others are taken, but only 5 are running a query. The database is not short of capacity; the connections are parked in pools that do not need them.</p><p>I would not go to 2,000. Each connection is a separate process with its own memory, and <code>work_mem</code> applies to each sort or hash inside each query. If 2,000 of them ever became active on 8 cores, they would mostly wait for each other. The change also needs a restart.</p><p>I would put <em>PgBouncer</em> in front, in transaction mode: a client gets a server connection only for the length of a transaction. A few dozen server connections can then serve all 240 clients. A common starting point for active connections is a small multiple of the core count, tuned by measuring. If one more component is too much today, pools of 6 or 7 fit under the limit: 12 times 7 is 84.</p><p>Separately, 7 sessions are idle inside a transaction. I would find out why, and set <code>idle_in_transaction_session_timeout</code>.</p>`,
  proof: {
    intro: 'See who holds the connections and for how long they have done nothing.',
    code: `SELECT application_name, client_addr, state, count(*),
       max(now() - state_change) AS longest
FROM pg_stat_activity
WHERE backend_type = 'client backend'
GROUP BY 1, 2, 3
ORDER BY 4 DESC;

ALTER SYSTEM SET idle_in_transaction_session_timeout = '60s';
SELECT pg_reload_conf();`,
  },
  weak: {
    says: '"Raise <code>max_connections</code>; memory is cheap."',
    why: 'It hides the arithmetic until the next scale-out, and it removes the limit that protects the server when all those connections become busy at once.',
  },
  followUps: [
    {
      q: 'What breaks when you switch to transaction pooling?',
      a: 'Anything that lives in a session: <code>SET</code>, session advisory locks, <code>LISTEN</code>, temporary tables. Prepared statements work from PgBouncer 1.21 with <code>max_prepared_statements</code> set.',
    },
    {
      q: 'The pool is full and requests wait for a connection. Is a bigger pool the answer?',
      a: 'First check how long each connection is held. A transaction that calls a slow external service holds one the whole time. Shorter transactions free more connections than a bigger pool adds.',
    },
  ],
  lessons: ['connection-pooling', 'work-mem', 'monitoring'],
  sources: [
    { label: 'Connection settings', href: 'https://www.postgresql.org/docs/current/runtime-config-connection.html' },
    { label: 'PgBouncer features', href: 'https://www.pgbouncer.org/features.html' },
  ],
};
