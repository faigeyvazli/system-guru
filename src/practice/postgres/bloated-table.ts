import type { Situation } from '../types';

export const bloatedTable: Situation = {
  slug: 'bloated-table',
  title: 'The table is ten times bigger than its data',
  topic: 'Storage',
  level: 'Senior',
  minutes: 7,
  summary: 'A small, busy table keeps growing on disk although its row count never changes.',
  prompt: `<p>Our <code>sessions</code> table holds about 200,000 rows and never more. Each row is about 500 bytes, so I expect about 100 MB. On disk it is over 1 GB and growing, and queries on it are getting slower. Autovacuum is on, and it ran a minute ago.</p><p>Where does the space go, and why does autovacuum not help?</p>`,
  evidence: [
    {
      label: 'pg_stat_user_tables',
      text: ` relname  | n_live_tup | n_dead_tup | last_autovacuum
----------+------------+------------+---------------------
 sessions |     200000 |    1910000 | 2026-12-23 10:41:07`,
    },
    {
      label: 'pg_stat_activity, oldest snapshots first',
      text: ` pid  | state  | xact_age | age(backend_xmin) | query
------+--------+----------+-------------------+---------------------------
 2210 | active | 06:12:44 |           2140233 | COPY (SELECT ...) TO STDOUT
 2954 | active | 00:00:01 |               118 | UPDATE sessions SET ...`,
    },
  ],
  hint: 'VACUUM may only remove a row version that nobody could still need. Who might still need the old ones?',
  covers: [
    'Every <code>UPDATE</code> writes a new row version and leaves the old one behind',
    '1.9 million dead versions against 200,000 live ones: this is bloat',
    'The 6-hour export holds an old snapshot, so <code>VACUUM</code> must keep every version that died since',
    'End or move the long transaction first; tuning autovacuum does nothing before that',
    'Plain <code>VACUUM</code> makes space reusable but rarely shrinks the file; that takes a rewrite',
  ],
  answer: `<p>An <code>UPDATE</code> never overwrites a row. It writes a new version and leaves the old one, a <em>dead tuple</em>, for <code>VACUUM</code>. Sessions are updated all day, so here there are almost ten dead versions for each live one.</p><p>Autovacuum runs but cannot remove them. It may only remove versions that no running transaction could still see. Process 2210 has been exporting for six hours on one snapshot. PostgreSQL keeps every version that died after it began, in every table of that database, even ones the export never reads.</p><p>First I would stop the export, or let it finish and move it to a replica. Then <code>VACUUM</code> can free the dead versions. The file stays at 1 GB, but new rows reuse the space, so it stops growing. To shrink it I would rewrite the table: <code>pg_repack</code>, or <code>REPACK (CONCURRENTLY)</code> from PostgreSQL 19, because <code>VACUUM FULL</code> blocks reads and writes while it runs. After that I would alert on the age of the oldest snapshot.</p>`,
  proof: {
    intro: 'Find what holds old versions back, then clean up and see how many were removed.',
    code: `SELECT pid, state, now() - xact_start AS xact_age,
       age(backend_xmin) AS xmin_age, query
FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL
ORDER BY age(backend_xmin) DESC
LIMIT 5;

VACUUM (VERBOSE) sessions;
SELECT pg_size_pretty(pg_table_size('sessions'));`,
  },
  weak: {
    says: '"I would run <code>VACUUM FULL</code> every night."',
    why: 'It locks the table against reads and writes while it runs, and does not remove the cause. With the export still open, it has to copy the versions the export could see as well.',
  },
  followUps: [
    {
      q: 'What else can hold old row versions, if no transaction is that old?',
      a: 'A replication slot whose consumer stopped, a prepared transaction nobody finished, or a standby with <code>hot_standby_feedback</code> on. Check <code>pg_replication_slots</code>, <code>pg_prepared_xacts</code> and <code>pg_stat_replication</code>.',
    },
    {
      q: 'How would you reduce the number of dead versions in the first place?',
      a: 'Aim for HOT updates, which add no index entries and can be cleaned without a full <code>VACUUM</code>. Do not index columns that change all the time, and lower the <code>fillfactor</code> to leave free space on each page.',
    },
    {
      q: 'Does moving the export to a replica solve it completely?',
      a: 'Only with <code>hot_standby_feedback</code> off. Then replay may cancel a long query there, unless you raise <code>max_standby_streaming_delay</code> and accept that the replica falls behind.',
    },
  ],
  lessons: ['vacuum-cleans-up', 'update-writes-new-row', 'autovacuum-tuning'],
  sources: [
    {
      label: 'Recovering disk space',
      href: 'https://www.postgresql.org/docs/current/routine-vacuuming.html#VACUUM-FOR-SPACE-RECOVERY',
    },
    {
      label: 'pg_stat_activity',
      href: 'https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY-VIEW',
    },
    { label: 'PostgreSQL 19 release notes (REPACK)', href: 'https://www.postgresql.org/docs/19/release-19.html' },
  ],
};
