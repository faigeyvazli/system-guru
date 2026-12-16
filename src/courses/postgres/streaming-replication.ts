import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the primary's WAL (back) and the standby's copy of it (front), one tile per record, with the
 * same record on the same tile in both rows. On the standby, amber is received but not yet replayed,
 * teal is replayed and visible to queries there. Flowing arrows are records in flight. LSNs are examples.
 */

const PRI_Y = 0;
const STB_X = 4;
const STB_Y = 4;

const RECS = [
  { label: 'UPD', lsn: '0/7000100' },
  { label: 'CMT', lsn: '0/7000180' },
  { label: 'UPD', lsn: '0/7000220' },
  { label: 'UPD', lsn: '0/70002B8' },
  { label: 'CMT', lsn: '0/7000340' },
  { label: 'CMT', lsn: '0/70003D0' },
  { label: 'UPD', lsn: '0/7000468' },
  { label: 'CMT', lsn: '0/70004F0' },
  { label: 'PRUN', lsn: '0/7000580' },
];
const lsn = (n: number) => RECS[n - 1].lsn;

const primary = (count: number, focus: number[] = []): Block[] =>
  RECS.slice(0, count).map((r, i) =>
    tup(`p${i + 1}`, i + 1, 'chunk', r.label, { y0: PRI_Y, focus: focus.includes(i + 1) }),
  );

/** Standby copy: records 1..replayed are replayed, replayed+1..received are only received. */
const standby = (received: number, replayed: number, focus: number[] = []): Block[] =>
  RECS.slice(0, received).map((r, i) =>
    tup(`s${i + 1}`, i + 1, i < replayed ? 'live' : 'new', r.label, {
      x0: STB_X,
      y0: STB_Y,
      focus: focus.includes(i + 1),
    }),
  );

const stream = (ns: number[]): Link[] => ns.map((n) => ({ id: `ship${n}`, from: `p${n}`, to: `s${n}`, kind: 'sees' }));

const pos = (
  what: string,
  n: number | null,
  meaning: string,
  state: InspectorRow['state'] = 'neutral',
  label = 'position',
) => row([what, n ? lsn(n) : '—', meaning], state, label);
const fact = (
  what: string,
  value: string,
  meaning: string,
  state: InspectorRow['state'] = 'neutral',
  label = 'setting',
) => row([what, value, meaning], state, label);

export const lesson: Lesson = {
  slug: 'streaming-replication',
  module: 'memory',
  title: 'A copy that follows along',
  summary:
    'A second server can stay a few milliseconds behind the first by replaying the same WAL that crash recovery uses, only without ever stopping. Watch records stream across, see how far behind the copy is, what a commit waits for and what happens when the first server dies. This is streaming replication.',
  minutes: 11,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Write the diary first', 'Surviving a crash'],
  scene: {
    floors: [
      { x: 0, y: PRI_Y, cols: 9, rows: 1, numbers: false, label: 'primary · WAL' },
      { x: STB_X, y: STB_Y, cols: 9, rows: 1, numbers: false, label: 'standby · WAL it received' },
    ],
    legend: [
      { kind: 'chunk', label: 'WAL record on the primary' },
      { kind: 'new', label: 'received, not replayed' },
      { kind: 'live', label: 'replayed on the standby' },
    ],
    inspector: {
      title: 'Replication state',
      hint: 'columns of <code>pg_stat_replication</code> on the primary; LSNs are examples',
      columns: ['what', 'LSN or value', 'meaning'],
    },
    steps: [
      {
        title: 'Recovery that never ends',
        body: `<p>Crash recovery rebuilds a server by replaying WAL. A <em>standby</em> is a second server that does the same thing all the time: it starts from a copy of the primary's data files, a base backup, and then replays every WAL record the primary writes.</p>
<p><code>pg_basebackup</code> takes that copy over a replication connection. With <code>-R</code> it also writes the settings that make the new server start as a standby of the primary.</p>`,
        code: `-- on the standby machine, empty data directory
pg_basebackup -h primary.internal -U replicator \\
  -D /var/lib/postgresql/data -R
-- -R: creates standby.signal and sets primary_conninfo`,
        blocks: [...primary(3), ...standby(3, 3, [1, 2, 3])],
        rows: [pos('base backup ends at', 3, 'standby starts replaying here', 'live', 'start')],
      },
      {
        title: 'Records stream across',
        body: `<p>On the primary, a <em>walsender</em> process sends each WAL record soon after it is written. On the standby, a walreceiver process writes the records into its own <code>pg_wal</code>, and the startup process, the same one that runs crash recovery, replays them.</p>
<p>Replay runs just behind receiving. Here record 5 has arrived but is not replayed yet; record 4 already is.</p>`,
        code: `-- on the primary
SELECT pid, application_name, state FROM pg_stat_replication;
-- 4211 | standby1 | streaming

-- on the standby
SELECT pg_is_in_recovery();  -- t`,
        blocks: [...primary(5, [4, 5]), ...standby(5, 4, [4, 5])],
        links: stream([4, 5]),
        rows: [pos('sent_lsn', 5, 'sent by the walsender'), pos('replay_lsn', 4, 'replayed on the standby')],
      },
      {
        title: 'Four positions, three lags',
        body: `<p><code>pg_stat_replication</code> on the primary has one row per standby with four LSNs: how far WAL was <em>sent</em>, written by the standby, flushed to its disk, and <em>replayed</em>. The gaps between them show where a delay is.</p>
<p><code>write_lag</code>, <code>flush_lag</code> and <code>replay_lag</code> turn the gaps into time. On a healthy local network all three are a few milliseconds; a busy standby shows replay falling behind first.</p>`,
        code: `SELECT sent_lsn, write_lsn, flush_lsn, replay_lsn,
       write_lag, flush_lag, replay_lag
FROM pg_stat_replication;

SELECT pg_wal_lsn_diff(sent_lsn, replay_lsn) AS bytes_behind
FROM pg_stat_replication;`,
        blocks: [...primary(5), ...standby(5, 4, [5])],
        rows: [
          pos('sent_lsn', 5, 'sent'),
          pos('write_lsn', 5, 'written by the standby'),
          pos('flush_lsn', 5, 'flushed on the standby'),
          pos('replay_lsn', 4, 'replayed: visible there', 'warning', 'behind'),
        ],
      },
      {
        title: 'Reading from the standby',
        body: `<p>A standby accepts read-only queries while it replays; this is called <em>hot standby</em>, and <code>hot_standby</code> is on by default. A query there sees the data as of the last replayed record, so a row committed on the primary a moment ago may not be visible yet.</p>
<p>Any write fails. That is how a standby takes reporting and read traffic off the primary without ever disagreeing with it.</p>`,
        code: `-- on the standby
SELECT count(*) FROM orders;             -- works

INSERT INTO orders VALUES (1, 2, 3);
-- ERROR: cannot execute INSERT in a read-only transaction`,
        blocks: [...primary(5), ...standby(5, 5, [5])],
        rows: [pos('replay_lsn', 5, 'standby queries see up to here', 'live', 'caught up')],
      },
      {
        title: 'Asynchronous: COMMIT does not wait',
        body: `<p>By default replication is <em>asynchronous</em>: <code>COMMIT</code> on the primary returns once the commit record is flushed on the primary's own disk. It does not wait for any standby.</p>
<p>Here record 6, a commit, is on the primary's disk and the client was told "committed", but it has not reached the standby. If the primary died now and the standby took over, that transaction would be lost. The window is usually well under a second.</p>`,
        code: `-- on the primary
SHOW synchronous_standby_names;  -- '' (empty): asynchronous

COMMIT;  -- returns before the standby has the record`,
        ask: {
          kind: 'choose',
          prompt:
            'Record 6 is a <code>COMMIT</code>. With the default settings, when does the primary tell the client "committed"?',
          options: [
            'After the standby has replayed record 6',
            'After the standby has received record 6',
            'After the primary has flushed record 6 to its own disk',
          ],
          answer: 2,
          explain:
            "By default replication is asynchronous: <code>COMMIT</code> waits only for the primary's own flush, never for a standby.",
        },
        blocks: [...primary(6, [6]), ...standby(5, 5)],
        rows: [
          pos('primary flushed', 6, 'client told: committed', 'live', 'primary'),
          pos('standby flush_lsn', 5, 'record 6 not there yet', 'warning', 'at risk'),
        ],
      },
      {
        title: 'Synchronous: COMMIT waits for a copy',
        body: `<p>Name the standby in <code>synchronous_standby_names</code> and replication becomes <em>synchronous</em>: each <code>COMMIT</code> waits until that standby confirms. With <code>synchronous_commit = on</code> it waits for the standby's flush; <code>remote_write</code> waits less, <code>remote_apply</code> waits for replay, so a read on the standby sees the commit.</p>
<p>Every commit now pays a network round trip. And if the standby stops answering, commits on the primary wait until it is back or the setting changes.</p>`,
        code: `ALTER SYSTEM SET synchronous_standby_names = 'standby1';
SELECT pg_reload_conf();

SELECT application_name, sync_state FROM pg_stat_replication;
-- standby1 | sync`,
        blocks: [...primary(6, [6]), ...standby(6, 5, [6])],
        links: stream([6]),
        rows: [
          fact('synchronous_commit = on', 'standby flush', 'COMMIT returns after this'),
          fact('remote_write', 'standby wrote to the OS', 'faster, small risk'),
          fact('remote_apply', 'standby replayed', 'reads there see it'),
        ],
      },
      {
        title: 'Slots keep the WAL it still needs',
        body: `<p>The standby goes offline for maintenance. Meanwhile the primary would recycle old WAL files after each checkpoint, and the standby could not catch up. A <em>replication slot</em> prevents that: the primary keeps every WAL record the slot's standby has not confirmed.</p>
<p>The danger is the opposite one: a standby that never comes back makes <code>pg_wal</code> grow until the disk is full. Since PostgreSQL 13, <code>max_slot_wal_keep_size</code> can cap that; it is unlimited by default.</p>`,
        code: `SELECT pg_create_physical_replication_slot('standby1');
-- standby: primary_slot_name = 'standby1'

SELECT slot_name, active, restart_lsn, wal_status
FROM pg_replication_slots;
-- standby1 | f | 0/70003D0 | reserved`,
        blocks: [...primary(8, [7, 8]), ...standby(6, 6)],
        rows: [
          pos('slot restart_lsn', 6, 'primary keeps WAL from here', 'warning', 'kept'),
          pos('primary WAL end', 8, 'standby offline'),
          fact('max_slot_wal_keep_size', '-1', 'no limit (default)'),
        ],
      },
      {
        title: 'When replay meets a running query',
        body: `<p>The standby reconnects and catches up. Then <code>VACUUM</code> on the primary removes dead row versions, and its record arrives. But a long report on the standby may still need those rows: replaying the record would pull them from under it, a <em>recovery conflict</em>.</p>
<p>Replay waits up to <code>max_standby_streaming_delay</code>, 30 seconds by default, then cancels the query. <code>hot_standby_feedback = on</code> avoids this by making the primary keep those rows, at the cost of some bloat there.</p>`,
        code: `-- on the standby, a query running for minutes:
-- ERROR: canceling statement due to conflict with recovery
-- DETAIL: User query might have needed to see row versions
--         that must be removed.

ALTER SYSTEM SET hot_standby_feedback = on;  -- on the standby`,
        ask: {
          kind: 'choose',
          prompt:
            'A report has run on the standby for minutes. The <code>VACUUM</code> record arrives and would remove rows the report still needs. What does replay do with the default settings?',
          options: [
            'It applies the record at once, and the report may read wrong rows',
            'It pauses replay for up to 30 seconds, then cancels the query',
            'It cancels the query at once',
          ],
          answer: 1,
          explain:
            'Replay pauses for up to <code>max_standby_streaming_delay</code>, 30 seconds by default, to let the conflicting query finish, then cancels it.',
        },
        blocks: [...primary(9, [9]), ...standby(9, 8, [9])],
        links: stream([9]),
        rows: [
          pos('received', 9, 'VACUUM removes dead rows'),
          pos('replay_lsn', 8, 'waiting for a running query', 'warning', 'paused'),
          fact('max_standby_streaming_delay', '30s', 'then the query is cancelled'),
        ],
      },
      {
        title: 'Promotion: the copy takes over',
        body: `<p>If the primary fails, the standby can be <em>promoted</em>. <code>pg_promote()</code>, available since PostgreSQL 12, tells it to replay whatever WAL it has, stop recovery and start accepting writes. It begins a new timeline, a new numbered branch of WAL history, so its WAL cannot be confused with the old primary's.</p>
<p>Anything committed on the old primary that never reached the standby is not on the new primary. Synchronous replication is what closes that gap.</p>`,
        code: `-- on the standby
SELECT pg_promote();        -- t, after up to 60 s of waiting
SELECT pg_is_in_recovery(); -- f: it is a primary now`,
        blocks: [...standby(9, 9, [1, 2, 3, 4, 5, 6, 7, 8, 9])],
        rows: [
          pos('replayed', 9, 'all received WAL applied', 'live', 'done'),
          fact('pg_is_in_recovery()', 'false', 'accepts writes'),
          fact('timeline', 'new', 'separate WAL history from here'),
        ],
      },
    ],
  },
  takeaways: [
    "A standby starts from a base backup and replays the primary's WAL forever: a walsender ships records, a walreceiver writes them, the startup process replays them.",
    'pg_stat_replication shows sent, write, flush and replay positions per standby, and the lag between them as time.',
    'Replication is asynchronous by default, so a failover can lose the last commits. synchronous_standby_names makes COMMIT wait for a standby, at the cost of a round trip per commit.',
    'Replication slots keep WAL a standby still needs; cap them with max_slot_wal_keep_size. Long standby queries can be cancelled by replay unless hot_standby_feedback is on.',
  ],
  further: [
    { label: 'Log-shipping standby servers', href: 'https://www.postgresql.org/docs/current/warm-standby.html' },
    { label: 'Hot standby and query conflicts', href: 'https://www.postgresql.org/docs/current/hot-standby.html' },
    { label: 'Replication settings', href: 'https://www.postgresql.org/docs/current/runtime-config-replication.html' },
    {
      label: 'pg_stat_replication',
      href: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-REPLICATION-VIEW',
    },
  ],
};
