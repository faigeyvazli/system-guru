import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one block per normalized statement in pg_stat_statements, height proportional to its total
 * execution time (capped below 1 so labels stay flat). The statements a step is about are focused;
 * ones it rules out are grey. Numbers are an example day on a busy server.
 */

interface Q {
  id: string;
  label: string;
  text: string;
  calls: string;
  mean: string;
  total: number;
}
const QS: Q[] = [
  {
    id: 'q1',
    label: 'q1',
    text: 'SELECT * FROM orders WHERE id = $1',
    calls: '4,000,000',
    mean: '0.05 ms',
    total: 200,
  },
  { id: 'q2', label: 'q2', text: 'nightly revenue report', calls: '24', mean: '9,000 ms', total: 216 },
  {
    id: 'q3',
    label: 'q3',
    text: 'UPDATE sessions SET last_seen = $1 WHERE id = $2',
    calls: '2,000,000',
    mean: '0.3 ms',
    total: 600,
  },
  { id: 'q4', label: 'q4', text: 'SELECT … WHERE name ILIKE $1', calls: '50,000', mean: '40 ms', total: 2000 },
  {
    id: 'q5',
    label: 'q5',
    text: 'INSERT INTO events VALUES ($1, $2, $3)',
    calls: '3,000,000',
    mean: '0.02 ms',
    total: 60,
  },
];
const height = (total: number) => 0.15 + 0.8 * (total / 2000);

const bars = (focus: string[] = [], dim: string[] = []): Block[] =>
  QS.map((q, i) => ({
    ...tup(q.id, i + 1, dim.includes(q.id) ? 'neutral' : 'key', q.label, { focus: focus.includes(q.id) }),
    h: height(q.total),
  }));

const qrow = (id: string, state: InspectorRow['state'] = 'neutral', label = 'stmt') => {
  const q = QS.find((x) => x.id === id)!;
  return row([`${q.label}: ${q.text}`, q.calls, q.mean, `${q.total.toLocaleString('en-US')} s`], state, label);
};
const ALL = QS.map((q) => q.id);

export const lesson: Lesson = {
  slug: 'slow-queries',
  module: 'planner',
  title: 'Finding the queries that cost the most',
  summary:
    'The query that hurts a server most is rarely the slowest one; it is often a fast one run millions of times. Watch pg_stat_statements group every statement by its shape, rank them by total time, and hand the worst to EXPLAIN, with auto_explain logging plans as they happen.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Reading EXPLAIN ANALYZE line by line'],
  scene: {
    cols: QS.length,
    rows: 1,
    floorLabel: 'statements · height = total time',
    legend: [
      { kind: 'key', label: 'statement (normalized)' },
      { kind: 'neutral', label: 'not the target here' },
    ],
    inspector: {
      title: 'pg_stat_statements',
      hint: 'one day on a busy server; example numbers',
      columns: ['query', 'calls', 'mean', 'total'],
    },
    steps: [
      {
        title: 'The slow log misses most of it',
        body: `<p><code>log_min_duration_statement = 500ms</code> logs every statement slower than half a second. It catches the nightly report, q2, at 9 seconds a run.</p>
<p>It never logs q3, an update that takes 0.3 ms, yet runs 2 million times a day: 600 seconds of server time, nearly three times the report's 216. Finding where the time goes needs totals per statement, not a list of slow ones.</p>`,
        code: `ALTER SYSTEM SET log_min_duration_statement = '500ms';
SELECT pg_reload_conf();
-- LOG: duration: 9012.4 ms  statement: SELECT … (the report)`,
        blocks: bars(['q2'], ['q1', 'q3', 'q4', 'q5']),
        rows: [qrow('q2', 'live', 'logged'), qrow('q3', 'warning', 'missed')],
      },
      {
        title: 'pg_stat_statements counts everything',
        body: `<p>The <code>pg_stat_statements</code> extension, shipped with PostgreSQL, records every statement the server runs: how many times it ran, the total and mean execution time, the rows returned and the buffers it touched.</p>
<p>It must be loaded at server start through <code>shared_preload_libraries</code>, which needs a restart, and then created in a database to get the view. The overhead is small, and many production servers keep it on all the time.</p>`,
        code: `-- postgresql.conf, then restart
shared_preload_libraries = 'pg_stat_statements'

CREATE EXTENSION pg_stat_statements;`,
        blocks: bars(ALL),
        rows: QS.map((q) => qrow(q.id)),
      },
      {
        title: 'Same shape, one entry',
        body: `<p>Statements are grouped by their shape: constants are replaced with placeholders, so <code>WHERE id = 42</code> and <code>WHERE id = 43</code> become one entry, <code>WHERE id = $1</code>, with one <code>queryid</code>. Four million lookups of different orders are one row, q1.</p>
<p>The view keeps up to <code>pg_stat_statements.max</code> entries, 5,000 by default, and drops the least-used ones when it is full.</p>`,
        code: `SELECT queryid, query, calls
FROM pg_stat_statements
WHERE query LIKE 'SELECT * FROM orders WHERE id%';
-- 81537… | SELECT * FROM orders WHERE id = $1 | 4000000`,
        ask: {
          kind: 'choose',
          prompt:
            'The same user runs <code>WHERE id = 42</code> and <code>WHERE id = 43</code> in one database. How many entries does <code>pg_stat_statements</code> keep for them?',
          options: [
            'Two, one for each value',
            'One, with the value replaced by <code>$1</code>',
            'One for each time the statement ran',
          ],
          answer: 1,
          explain: 'It groups statements that differ only in constants, so both runs count toward one entry.',
        },
        blocks: bars(['q1'], ['q2', 'q3', 'q4', 'q5']),
        rows: [qrow('q1', 'live', 'grouped')],
      },
      {
        title: 'Rank by total time',
        body: `<p>Sort by <code>total_exec_time</code> and the top of the list is where the server spends its time. Here q4, a name search with <code>ILIKE</code>, takes 2,000 seconds a day, and q3 comes second with 600.</p>
<p>Speeding up the top two would free more time than everything else combined. Since PostgreSQL 13 the columns are called <code>total_exec_time</code> and <code>mean_exec_time</code>; older articles say <code>total_time</code>.</p>`,
        code: `SELECT left(query, 50) AS query, calls,
       round(mean_exec_time::numeric, 2) AS mean_ms,
       round(total_exec_time::numeric / 1000) AS total_s
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 5;`,
        ask: {
          kind: 'pick',
          prompt: 'Sort the statements by total time. Which one comes first?',
          answer: 'q4',
          explain: 'Its 50,000 calls at 40 ms each add up to 2,000 seconds, more than any other statement.',
        },
        blocks: bars(['q4', 'q3'], ['q1', 'q2', 'q5']),
        rows: [qrow('q4', 'warning', '#1'), qrow('q3', 'warning', '#2'), qrow('q2'), qrow('q1'), qrow('q5')],
      },
      {
        title: 'Mean and calls need different fixes',
        body: `<p>Total time is mean times calls, and the two call for different work. q4 is slow per call, 40 ms: look at its plan, here a sequential scan that a trigram index could replace. q3 is fast per call but runs constantly: fewer calls, such as updating <code>last_seen</code> once a minute instead of on every request, beat any index.</p>
<p>q2, the slow report, runs 24 times a day off-peak; it may be fine as it is.</p>`,
        code: `-- q4: slow per call → look at the plan
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM customers WHERE name ILIKE '%anna%';

-- q3: fast but frequent → call it less
UPDATE sessions SET last_seen = now()
WHERE id = $1 AND last_seen < now() - interval '1 minute';`,
        blocks: bars(['q4', 'q3'], ['q1', 'q2', 'q5']),
        rows: [
          qrow('q4', 'warning', 'per call'),
          qrow('q3', 'warning', 'too often'),
          qrow('q2', 'neutral', 'off-peak'),
        ],
      },
      {
        title: 'Buffers and temp files per statement',
        body: `<p>The same view counts I/O per statement: <code>shared_blks_hit</code> and <code>shared_blks_read</code> for pages found in or read into shared buffers, and <code>temp_blks_written</code> for sorts and hashes that spilled to disk.</p>
<p>A statement with high reads is hitting disk; one with temp blocks needs more <code>work_mem</code> or a different plan. Sorting by these columns finds problems that total time alone hides. Both columns count 8 KB blocks, so multiply by 8 for kilobytes.</p>`,
        code: `SELECT left(query, 50), shared_blks_read, temp_blks_written
FROM pg_stat_statements
ORDER BY shared_blks_read DESC
LIMIT 5;`,
        blocks: bars(['q4'], ['q1', 'q2', 'q3', 'q5']),
        rows: [
          row(['q4: SELECT … ILIKE $1', 'shared_blks_read', 'high', 'full scans'], 'warning', 'I/O'),
          row(['q2: report', 'temp_blks_written', 'high', 'spills'], 'warning', 'temp'),
        ],
      },
      {
        title: 'auto_explain logs the plan',
        body: `<p>pg_stat_statements says which statement is slow, not why. <code>auto_explain</code>, another bundled module, writes the plan of any statement slower than <code>auto_explain.log_min_duration</code> to the server log, with the parameters it actually ran with.</p>
<p>That catches the plan a query got at 3 a.m. with real data. <code>log_analyze</code> adds actual times and rows, at the cost of timing every node of every statement, so sample with <code>sample_rate</code> on busy servers.</p>`,
        code: `-- postgresql.conf
shared_preload_libraries = 'pg_stat_statements,auto_explain'
auto_explain.log_min_duration = '1s'
auto_explain.log_analyze = on
auto_explain.sample_rate = 0.1   -- explain 10% of qualifying statements`,
        blocks: bars(['q2', 'q4'], ['q1', 'q3', 'q5']),
        rows: [
          row(['auto_explain', 'log_min_duration', '1s', 'plans in the log'], 'live', 'plans'),
          row(['log_analyze', 'actual rows and times', 'on', 'overhead'], 'neutral', 'option'),
        ],
      },
      {
        title: 'A routine that works',
        body: `<p>Reset the counters, let a normal day's traffic run, take the top five by total time, and run <code>EXPLAIN (ANALYZE, BUFFERS)</code> on each with realistic parameters. Fix the plan, the index or the number of calls, then compare the next day's numbers.</p>
<p>The counters survive a clean restart and are lost after a crash. Taking a snapshot of the view into a table now and then makes week-to-week comparisons possible.</p>`,
        code: `SELECT pg_stat_statements_reset();

-- next day
CREATE TABLE stmt_snapshot AS
SELECT now() AS taken, queryid, calls, total_exec_time FROM pg_stat_statements;`,
        blocks: bars(),
        rows: [
          row(['1', 'reset, wait a normal day', '', ''], 'neutral', 'step'),
          row(['2', 'top 5 by total_exec_time', '', ''], 'neutral', 'step'),
          row(['3', 'EXPLAIN (ANALYZE, BUFFERS), fix, compare', '', ''], 'live', 'step'),
        ],
      },
    ],
  },
  takeaways: [
    'Slow-query logs miss fast statements that run millions of times; total time per statement shows where the server really spends its time.',
    'pg_stat_statements (loaded via shared_preload_libraries) groups statements by shape and records calls, total and mean time, rows and buffers.',
    'Rank by total_exec_time; fix slow-per-call statements with plans and indexes, and frequent ones by calling them less.',
    'auto_explain logs the actual plan of slow statements; sample it on busy servers.',
  ],
  further: [
    { label: 'pg_stat_statements', href: 'https://www.postgresql.org/docs/current/pgstatstatements.html' },
    { label: 'auto_explain', href: 'https://www.postgresql.org/docs/current/auto-explain.html' },
    {
      label: 'log_min_duration_statement',
      href: 'https://www.postgresql.org/docs/current/runtime-config-logging.html',
    },
  ],
};
