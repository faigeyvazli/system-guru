import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: a dashboard of statistics views on a 4 × 2 grid, one block per view. The view a step reads is
 * focused; one that shows a problem in that step is amber. Labels are short names for the views.
 */

interface V {
  id: string;
  label: string;
  x: number;
  y: number;
}
const VIEWS: V[] = [
  { id: 'act', label: 'act', x: 0, y: 0 },
  { id: 'lck', label: 'lock', x: 1, y: 0 },
  { id: 'tbl', label: 'tbl', x: 2, y: 0 },
  { id: 'idx', label: 'idx', x: 3, y: 0 },
  { id: 'db', label: 'db', x: 0, y: 1 },
  { id: 'io', label: 'io', x: 1, y: 1 },
  { id: 'rep', label: 'repl', x: 2, y: 1 },
  { id: 'stm', label: 'stmt', x: 3, y: 1 },
];
const board = (focus: string[] = [], alert: string[] = []): Block[] =>
  VIEWS.map((v) => ({
    id: v.id,
    x: v.x + 0.14,
    y: v.y + 0.14,
    kind: alert.includes(v.id) ? 'new' : 'key',
    label: v.label,
    focus: focus.includes(v.id) || alert.includes(v.id),
  }));

const r = (view: string, look: string, state: InspectorRow['state'] = 'neutral', label = 'view') =>
  row([view, look], state, label);

export const lesson: Lesson = {
  slug: 'monitoring',
  module: 'ops',
  title: 'The views that say what is wrong',
  summary:
    'PostgreSQL counts almost everything it does and shows it through pg_stat_* views. Walk through the handful worth checking first: who is connected and what they wait for, which tables are scanned and bloated, how well the cache works, and how far replicas lag. These are the cumulative statistics views.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Finding the queries that cost the most', 'Keeping autovacuum ahead on big tables'],
  scene: {
    cols: 4,
    rows: 2,
    floorLabel: 'statistics views',
    legend: [
      { kind: 'key', label: 'statistics view' },
      { kind: 'new', label: 'shows a problem' },
    ],
    inspector: {
      title: 'What to look at',
      hint: 'act = pg_stat_activity, tbl = pg_stat_user_tables, db = pg_stat_database, io = pg_stat_io',
      columns: ['view', 'what it answers'],
    },
    steps: [
      {
        title: 'Counters kept in shared memory',
        body: `<p>PostgreSQL's <em>cumulative statistics system</em> counts reads, writes, scans, rows, vacuums, waits and more, per database, table, index and process. Since PostgreSQL 15 the counters live in shared memory; they are saved at a clean shutdown and reset after a crash.</p>
<p>They are read through views whose names start with <code>pg_stat_</code>. Most counters only grow, so the useful number is usually the change between two readings.</p>`,
        code: `SELECT viewname FROM pg_views
WHERE viewname LIKE 'pg_stat%' ORDER BY 1;

SELECT stats_reset FROM pg_stat_database WHERE datname = current_database();`,
        blocks: board(VIEWS.map((v) => v.id)),
        rows: [
          r('pg_stat_*', 'cumulative counters since the last reset'),
          r('reading', 'compare two snapshots for rates', 'live', 'tip'),
        ],
      },
      {
        title: 'Who is connected, doing what',
        body: `<p><code>pg_stat_activity</code> has one row per server process: the user, the client address, the current query, its <code>state</code> (active, idle, idle in transaction) and when the transaction and query started.</p>
<p>The first things to look for: many active sessions at once, and old <code>xact_start</code> times, especially in state <code>idle in transaction</code>, which hold locks and keep vacuum from cleaning up.</p>`,
        code: `SELECT pid, usename, state, now() - xact_start AS xact_age, left(query, 40)
FROM pg_stat_activity
WHERE backend_type = 'client backend'
ORDER BY xact_start NULLS LAST
LIMIT 10;`,
        blocks: board(['act']),
        rows: [
          r('pg_stat_activity', 'sessions, state, current query, transaction age', 'live', 'first'),
          r('idle in transaction, hours old', 'locks held, vacuum blocked', 'warning', 'alarm'),
        ],
      },
      {
        title: 'What sessions are waiting for',
        ask: {
          kind: 'choose',
          prompt:
            'A query is slow but the CPU is idle. Which columns of <code>pg_stat_activity</code> say what its session is waiting for?',
          options: [
            '<code>state</code> and <code>backend_type</code>',
            '<code>wait_event_type</code> and <code>wait_event</code>',
            '<code>xact_start</code> and <code>query_start</code>',
          ],
          answer: 1,
          explain:
            '<code>wait_event_type</code> and <code>wait_event</code> name the lock, disk read or client the session is waiting on.',
        },
        body: `<p>When a query is slow but the CPU is idle, sessions are waiting. <code>wait_event_type</code> and <code>wait_event</code> in <code>pg_stat_activity</code> say for what: <code>Lock</code> for a heavyweight lock, <code>LWLock</code> for an internal lock, <code>IO</code> for disk, <code>Client</code> for the application to send or read data.</p>
<p>Many sessions waiting on <code>Lock</code> means a lock queue, as in the ALTER TABLE lesson; <code>pg_blocking_pids()</code> finds its head.</p>`,
        code: `SELECT wait_event_type, wait_event, count(*)
FROM pg_stat_activity
WHERE state = 'active'
GROUP BY 1, 2 ORDER BY 3 DESC;
-- Lock | relation | 37   ← a lock queue`,
        blocks: board(['act'], ['lck']),
        rows: [
          r('wait_event_type = Lock', 'blocked on a lock: pg_blocking_pids()', 'warning', 'locks'),
          r('IO', 'waiting on disk reads or writes', 'neutral', 'io'),
          r('Client', 'waiting for the application', 'neutral', 'client'),
        ],
      },
      {
        title: 'Tables: scans and dead rows',
        ask: {
          kind: 'choose',
          prompt:
            'Many queries read one large table in full, row after row, and its index scans stay near zero. What is the most likely cause?',
          options: [
            'No index fits the common queries',
            'Autovacuum has fallen behind on that table',
            'The statistics were reset a moment ago',
          ],
          answer: 0,
          explain:
            'A large table scanned in full again and again, with few index scans, usually means the queries lack an index.',
        },
        body: `<p><code>pg_stat_user_tables</code> counts, per table, sequential scans and the rows they read, index scans, live and dead row versions, and when vacuum and analyze last ran.</p>
<p>A large table with many <code>seq_scan</code> and a high <code>seq_tup_read</code> is probably missing an index. A high <code>n_dead_tup</code> with an old <code>last_autovacuum</code> means vacuum is falling behind. Both views reset with the other statistics, so judge them over a normal week.</p>`,
        code: `SELECT relname, seq_scan, seq_tup_read, idx_scan, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables
ORDER BY seq_tup_read DESC
LIMIT 10;`,
        blocks: board(['tbl'], ['tbl']),
        rows: [
          r('seq_scan, seq_tup_read', 'big tables read in full: missing index?', 'warning', 'scans'),
          r('n_dead_tup, last_autovacuum', 'vacuum keeping up?', 'neutral', 'vacuum'),
        ],
      },
      {
        title: 'Indexes nobody uses',
        body: `<p><code>pg_stat_user_indexes</code> counts scans per index. An index with zero scans since the statistics were reset costs every write and helps no read: a candidate to drop, after checking it does not enforce a constraint and is not used by rare monthly jobs.</p>
<p>Check on the primary and every replica, because each server keeps its own counters. An index that exists only to enforce uniqueness may show few scans yet still be needed.</p>`,
        code: `SELECT relname, indexrelname, idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;`,
        blocks: board(['idx']),
        rows: [
          r('idx_scan = 0', 'unused since reset: candidate to drop', 'neutral', 'cleanup'),
          r('replicas', 'separate counters: check each', 'warning', 'caveat'),
        ],
      },
      {
        title: 'The database as a whole',
        body: `<p><code>pg_stat_database</code> sums up each database: committed and rolled-back transactions, blocks found in shared buffers versus read from the operating system, temp files, deadlocks.</p>
<p>The share of blocks found in the cache is a rough health number: busy OLTP databases often sit above 99%. A rising rollback count or any deadlocks deserve a look in the server log. Watch the trend rather than the absolute value.</p>`,
        code: `SELECT datname,
       round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 2) AS cache_hit_pct,
       xact_rollback, deadlocks, temp_files
FROM pg_stat_database
WHERE datname = current_database();`,
        blocks: board(['db']),
        rows: [
          r('blks_hit / (blks_hit + blks_read)', 'cache hit share', 'live', 'health'),
          r('deadlocks, temp_files, xact_rollback', 'should stay low', 'neutral', 'counts'),
        ],
      },
      {
        title: 'I/O by process type',
        body: `<p><code>pg_stat_io</code>, since PostgreSQL 16, breaks reads, writes and fsyncs down by process type and by what they were for. It answers questions the older views could not, such as whether ordinary backends are writing dirty pages themselves because the background writer cannot keep up.</p>
<p><code>pg_stat_checkpointer</code>, since 17, shows how many checkpoints were timed versus forced by WAL volume.</p>`,
        code: `-- PostgreSQL 16 and later
SELECT backend_type, context, reads, writes, fsyncs
FROM pg_stat_io
WHERE writes > 0 ORDER BY writes DESC;

-- PostgreSQL 17 and later
SELECT num_timed, num_requested FROM pg_stat_checkpointer;`,
        blocks: board(['io'], ['io']),
        rows: [
          r('client backend writes', 'backends evicting dirty pages themselves', 'warning', 'pressure'),
          r('num_requested vs num_timed', 'checkpoints forced by WAL volume', 'neutral', 'checkpoints'),
        ],
      },
      {
        title: 'Replicas, slots and statements',
        body: `<p>On the primary, <code>pg_stat_replication</code> shows each standby's lag, and <code>pg_replication_slots</code> how much WAL each slot holds back; an inactive slot with growing retained WAL fills the disk. <code>pg_stat_statements</code>, from the slow-queries lesson, ranks the work itself.</p>
<p>Put these few queries into whatever monitoring you use and alert on trends, not single readings. A single slow reading can be noise; a rising line is a problem.</p>`,
        code: `SELECT application_name, replay_lag FROM pg_stat_replication;

SELECT slot_name, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained
FROM pg_replication_slots;`,
        blocks: board(['rep', 'stm'], ['rep']),
        rows: [
          r('pg_stat_replication', 'replay_lag per standby', 'neutral', 'lag'),
          r('pg_replication_slots', 'retained WAL per slot', 'warning', 'disk'),
          r('pg_stat_statements', 'where the time goes', 'live', 'work'),
        ],
      },
    ],
  },
  takeaways: [
    'Cumulative statistics live in shared memory (since 15), survive clean restarts and reset after a crash; compare two readings to get rates.',
    'pg_stat_activity shows sessions, their state, transaction age and wait events; long idle-in-transaction sessions and Lock waits are the first alarms.',
    'pg_stat_user_tables and pg_stat_user_indexes show missing indexes, unused indexes and vacuum lag; pg_stat_database gives cache hit share, deadlocks and temp files.',
    'pg_stat_io (16+), pg_stat_checkpointer (17+), pg_stat_replication and pg_replication_slots cover I/O, checkpoints, lag and retained WAL.',
  ],
  further: [
    {
      label: 'The cumulative statistics system',
      href: 'https://www.postgresql.org/docs/current/monitoring-stats.html',
    },
    { label: 'Wait events', href: 'https://www.postgresql.org/docs/current/monitoring-stats.html#WAIT-EVENT-TABLE' },
    { label: 'Monitoring disk usage', href: 'https://www.postgresql.org/docs/current/diskusage.html' },
  ],
};
