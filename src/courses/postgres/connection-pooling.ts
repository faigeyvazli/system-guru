import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: client connections on the front floor, server backends (one process each) on the back floor,
 * and, once it appears, a pooler standing between the two floors. A backend's colour is its state in
 * pg_stat_activity: teal active, slate idle, amber idle in transaction. Eight clients stand in for
 * hundreds; an arrow joins a client to the backend or pooler it talks to.
 */

/** The server floor sits straight behind the client floor on screen (equal x − y). */
const SRV_X = -4;
const SRV_Y = 0;
const CLI_Y = 4;
const N = 8;

type State = 'active' | 'idle' | 'idletx';
const KIND: Record<State, Block['kind']> = { active: 'live', idle: 'neutral', idletx: 'new' };

const backends = (states: State[], focus: number[] = []): Block[] =>
  states.map((s, i) =>
    tup(`be${i + 1}`, i + 1, KIND[s], `pid${i + 1}`.slice(0, 4), {
      x0: SRV_X,
      y0: SRV_Y,
      focus: focus.includes(i + 1),
    }),
  );
const clients = (count: number, focus: number[] = []): Block[] =>
  Array.from({ length: count }, (_, i) =>
    tup(`cl${i + 1}`, i + 1, 'snapshot', `c${i + 1}`, { y0: CLI_Y, focus: focus.includes(i + 1) }),
  );
const pooler = (focus = false): Block => pillar('pooler', 1.7, 1.9, 'PgBouncer', { kind: 'txn', h: 1.2, focus });
const postmaster = (focus = false): Block =>
  pillar('postmaster', SRV_X - 1.6, -1.8, 'postmaster', { kind: 'header', h: 1.4, focus });

const direct = (pairs: number[]): Link[] =>
  pairs.map((i) => ({ id: `c${i}-b${i}`, from: `cl${i}`, to: `be${i}`, kind: 'points' }));
const toPooler = (ns: number[]): Link[] =>
  ns.map((i) => ({ id: `c${i}-pool`, from: `cl${i}`, to: 'pooler', kind: 'points' }));
const poolTo = (ns: number[]): Link[] =>
  ns.map((i) => ({ id: `pool-b${i}`, from: 'pooler', to: `be${i}`, kind: 'sees' }));

const stat = (what: string, value: string, note: string, state: InspectorRow['state'] = 'neutral', label = 'fact') =>
  row([what, value, note], state, label);

const IDLE8: State[] = ['active', 'idle', 'idle', 'active', 'idle', 'idle', 'idle', 'idle'];

export const lesson: Lesson = {
  slug: 'connection-pooling',
  module: 'scale',
  title: 'Why 1,000 connections hurt',
  summary:
    'Every connection to PostgreSQL is a whole operating system process, even when it does nothing. Watch connections pile up from many app servers, see what idle and idle-in-transaction sessions cost, and put a pooler in between so a few backends serve many clients. These are backend processes and connection pooling.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19; PgBouncer 1.21 and later',
  prerequisites: ["PostgreSQL's own page cache", 'Row locks live inside the row'],
  scene: {
    floors: [
      { x: SRV_X, y: SRV_Y, cols: N, rows: 1, numbers: false, label: 'server · one backend process each' },
      { x: 0, y: CLI_Y, cols: N, rows: 1, numbers: false, label: 'client connections' },
    ],
    legend: [
      { kind: 'live', label: 'backend: active' },
      { kind: 'neutral', label: 'backend: idle' },
      { kind: 'new', label: 'backend: idle in transaction' },
      { kind: 'snapshot', label: 'client' },
      { kind: 'txn', label: 'pooler' },
    ],
    inspector: {
      title: 'Connections',
      hint: 'states as in <code>pg_stat_activity</code>; counts are examples',
      columns: ['what', 'value', 'note'],
    },
    steps: [
      {
        title: 'One process per connection',
        body: `<p>When a client connects, the main PostgreSQL process, the <em>postmaster</em>, starts a new operating system process for it: a <em>backend</em>. That backend serves this one connection, runs every query sent on it, and exits when the client disconnects. The postmaster itself never runs queries.</p>
<p>Three clients, three backends. You can see each one in <code>pg_stat_activity</code>, and in the operating system's process list.</p>`,
        code: `SELECT pid, usename, application_name, state
FROM pg_stat_activity WHERE backend_type = 'client backend';

-- shell: ps shows one process per connection
-- postgres: app_user shop 10.0.0.7(51234) idle`,
        blocks: [postmaster(true), ...backends(['active', 'idle', 'active']), ...clients(3)],
        links: direct([1, 2, 3]),
        rows: [stat('client backends', '3', 'one per connection', 'live', 'count')],
      },
      {
        title: 'Connecting is not free',
        body: `<p>A new connection means starting a process, authenticating, often a TLS handshake, and then a backend with empty caches that has to load table and function definitions as it goes. That adds up to milliseconds per connection, far longer than a simple query.</p>
<p>So applications keep connections open and reuse them, through a connection pool inside each application process. Every open connection is still a backend on the server.</p>`,
        code: `-- each new connection logs, if log_connections is on:
-- connection received: host=10.0.0.7 port=51234
-- connection authorized: user=app_user database=shop

SHOW log_connections;`,
        blocks: [postmaster(), ...backends(['active', 'idle', 'active', 'idle']), ...clients(4, [4])],
        links: direct([1, 2, 3, 4]),
        rows: [
          stat('new connection', 'process + auth + TLS', 'milliseconds', 'warning', 'cost'),
          stat('client backends', '4', 'kept open by the app pool', 'live', 'count'),
        ],
      },
      {
        title: 'Many app servers, many backends',
        body: `<p>Now scale the application: 20 instances, each with its own pool of 20 connections, makes 400 backends. Most are <em>idle</em> at any moment, waiting for the next request from their client.</p>
<p><code>max_connections</code>, typically 100 by default, caps the total, with 3 slots reserved for superusers. Beyond it, new clients are refused with <code>FATAL: sorry, too many clients already</code>.</p>`,
        code: `SELECT state, count(*) FROM pg_stat_activity
WHERE backend_type = 'client backend' GROUP BY state;
-- idle   | 372
-- active |  28

SHOW max_connections;  -- 100 unless raised`,
        blocks: [postmaster(), ...backends(IDLE8), ...clients(N)],
        links: direct([1, 2, 3, 4, 5, 6, 7, 8]),
        rows: [
          stat('app instances × pool size', '20 × 20', '400 backends'),
          stat('idle', '372', 'waiting for their client', 'neutral', 'idle'),
          stat('active', '28', 'running a query', 'live', 'active'),
        ],
      },
      {
        title: 'What a backend costs',
        body: `<p>An idle backend is not free. Each is a process with its own memory: its caches of table definitions and query plans grow with what it has touched, and each sort or hash in a running query can use up to <code>work_mem</code>. Every new snapshot also has to look at every backend; PostgreSQL 14 made that much cheaper, but not free.</p>
<p>And 400 active queries on 16 CPU cores do not run 25 times faster than 16: they take turns, and fight over the same locks and buffers.</p>`,
        code: `-- memory of one backend, in that session (PostgreSQL 14 and later)
SELECT name, pg_size_pretty(total_bytes)
FROM pg_backend_memory_contexts
ORDER BY total_bytes DESC LIMIT 3;`,
        blocks: [postmaster(), ...backends(IDLE8, [2, 3, 5, 6, 7, 8]), ...clients(N)],
        links: direct([1, 2, 3, 4, 5, 6, 7, 8]),
        rows: [
          stat('memory', 'per process', 'caches grow; work_mem per sort or hash'),
          stat('snapshots', 'scan all backends', 'cheaper since 14'),
          stat('CPU', '400 active on 16 cores', 'queueing, not speed', 'warning', 'limit'),
        ],
      },
      {
        title: 'Idle in transaction is worse',
        body: `<p>A backend that ran <code>BEGIN</code> and a query, then waits for the application without committing, is <em>idle in transaction</em>. It keeps every lock it took, and its snapshot keeps <code>VACUUM</code> from removing any row version that became dead after it started.</p>
<p>One forgotten transaction can block an <code>ALTER TABLE</code> or let a busy table bloat for hours. <code>idle_in_transaction_session_timeout</code> ends such sessions; it is off by default.</p>`,
        code: `SELECT pid, now() - xact_start AS open_for, left(query, 40)
FROM pg_stat_activity WHERE state = 'idle in transaction'
ORDER BY xact_start;

ALTER SYSTEM SET idle_in_transaction_session_timeout = '5min';`,
        ask: {
          kind: 'choose',
          prompt:
            'With the default settings, a session runs <code>BEGIN</code> and an <code>UPDATE</code>, then waits for its application without committing. What happens to the row locks it took?',
          options: [
            'PostgreSQL releases them as soon as the UPDATE finishes',
            'The session keeps them until the transaction ends',
            'PostgreSQL releases them once the session has been idle for a while',
          ],
          answer: 1,
          explain:
            'Locks last until the end of the transaction, so a session that is idle in transaction keeps blocking others.',
        },
        blocks: [
          postmaster(),
          ...backends(['active', 'idle', 'idletx', 'active', 'idle', 'idle', 'idle', 'idle'], [3]),
          ...clients(N, [3]),
        ],
        links: direct([1, 2, 3, 4, 5, 6, 7, 8]),
        rows: [
          stat('idle in transaction', 'holds locks + snapshot', 'blocks DDL, holds back VACUUM', 'warning', 'danger'),
          stat('idle_in_transaction_session_timeout', '0 (off)', 'set one', 'neutral', 'setting'),
        ],
      },
      {
        title: 'A pooler in between',
        body: `<p>A <em>connection pooler</em> such as PgBouncer sits between the applications and PostgreSQL. Clients connect to it, which costs almost nothing, and it keeps a small set of real server connections.</p>
<p>In <em>transaction mode</em>, a client gets a server connection only for the length of one transaction, then gives it back. Because clients spend most of their time between transactions, 8 clients here, or 400 in production, are served by 3 backends.</p>`,
        code: `; pgbouncer.ini
[databases]
shop = host=10.0.0.5 dbname=shop
[pgbouncer]
pool_mode = transaction
default_pool_size = 20
max_client_conn = 1000`,
        ask: {
          kind: 'choose',
          prompt:
            'A pooler lets 3 backends serve 8 mostly idle clients, and each client can still run <code>BEGIN</code> … <code>COMMIT</code>. How long does a client hold a backend?',
          options: [
            'For one transaction at a time',
            'For as long as it stays connected',
            'For one statement at a time',
          ],
          answer: 0,
          explain:
            'In transaction mode the pooler hands the server connection back when the transaction ends, so a few backends can serve many clients.',
        },
        blocks: [postmaster(), pooler(true), ...backends(['active', 'active', 'idle']), ...clients(N)],
        links: [...toPooler([1, 2, 3, 4, 5, 6, 7, 8]), ...poolTo([1, 2])],
        rows: [
          stat('client connections', '8 (400 in production)', 'to the pooler'),
          stat('server backends', '3', 'shared, one transaction at a time', 'live', 'pool'),
        ],
      },
      {
        title: 'What transaction mode breaks',
        body: `<p>In transaction mode, the next transaction of the same client may run on a different backend. Anything that lives in the session rather than the transaction does not follow it: <code>SET</code> outside a transaction, temporary tables, session advisory locks, <code>LISTEN</code>.</p>
<p>Use <code>SET LOCAL</code> inside the transaction instead. Prepared statements work through PgBouncer since version 1.21, once <code>max_prepared_statements</code> is set; older versions need them turned off in the driver.</p>`,
        code: `BEGIN;
SET LOCAL statement_timeout = '5s';  -- lasts for this transaction only
SELECT ...;
COMMIT;

-- pgbouncer.ini (1.21+)
-- max_prepared_statements = 200`,
        blocks: [postmaster(), pooler(), ...backends(['active', 'idle', 'active']), ...clients(N, [5])],
        links: [...toPooler([1, 2, 3, 4, 5, 6, 7, 8]), ...poolTo([1, 3])],
        rows: [
          stat('SET, temp tables, LISTEN', 'session state', 'lost between transactions', 'warning', 'breaks'),
          stat('SET LOCAL', 'transaction state', 'works', 'live', 'ok'),
          stat('prepared statements', 'PgBouncer 1.21+', 'max_prepared_statements', 'live', 'ok'),
        ],
      },
      {
        title: 'Fewer backends, more throughput',
        body: `<p>The goal is enough backends to keep the CPUs and disks busy, and no more. A pool of a few times the number of CPU cores usually does more work per second than hundreds of connections, because queries stop queueing for the same cores and locks.</p>
<p>Measure rather than guess: run <code>pgbench</code> or your own load at different pool sizes, and watch throughput stop rising. Keep <code>max_connections</code> modest and let the pooler absorb the clients.</p>`,
        code: `-- compare throughput at different client counts
pgbench -c 16  -j 4 -T 60 shop
pgbench -c 200 -j 4 -T 60 shop
-- tps stops rising, latency keeps growing`,
        blocks: [postmaster(), pooler(), ...backends(['active', 'active', 'active']), ...clients(N)],
        links: [...toPooler([1, 2, 3, 4, 5, 6, 7, 8]), ...poolTo([1, 2, 3])],
        rows: [
          stat('pool size', 'a few × CPU cores', 'start there, then measure', 'live', 'rule'),
          stat('max_connections', 'modest', 'the pooler absorbs clients', 'neutral', 'rule'),
        ],
      },
    ],
  },
  takeaways: [
    'Every connection is its own backend process, started by the postmaster. Connecting costs milliseconds, so applications keep connections open.',
    'Idle backends still cost memory and some snapshot work; active backends beyond the number of CPU cores mostly wait. max_connections (typically 100) caps the total.',
    'Idle-in-transaction sessions hold locks and hold back VACUUM; set idle_in_transaction_session_timeout.',
    'A pooler like PgBouncer in transaction mode lets many clients share a few backends. Session state (SET, temp tables, LISTEN) does not survive between transactions there.',
  ],
  further: [
    {
      label: 'Connections and authentication settings',
      href: 'https://www.postgresql.org/docs/current/runtime-config-connection.html',
    },
    {
      label: 'pg_stat_activity',
      href: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY-VIEW',
    },
    {
      label: 'idle_in_transaction_session_timeout',
      href: 'https://www.postgresql.org/docs/current/runtime-config-client.html#GUC-IDLE-IN-TRANSACTION-SESSION-TIMEOUT',
    },
    { label: 'PgBouncer configuration', href: 'https://www.pgbouncer.org/config.html' },
  ],
};
