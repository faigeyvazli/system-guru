import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: a Sort node's memory (back floor, work_mem, four tiles) and its temporary files (front floor).
 * Amber blocks are rows waiting in memory; teal ones are sorted. When memory is full, a sorted batch is
 * written to a temp file as a "run" (lime). The merge at the end reads all runs into the node above.
 */

const MEM_Y = 0;
const DISK_Y = 3;
const DISK_X = 1;

const mem = (n: number, kind: Block['kind'] = 'new', focus = false): Block[] =>
  Array.from({ length: n }, (_, i) =>
    tup(`m${i + 1}`, i + 1, kind, kind === 'new' ? 'rows' : 'srt', { y0: MEM_Y, focus }),
  );
const runs = (n: number, focus: number[] = []): Block[] =>
  Array.from({ length: n }, (_, i) =>
    tup(`run${i + 1}`, i + 1, 'chunk', `run${i + 1}`, { x0: DISK_X, y0: DISK_Y, focus: focus.includes(i + 1) }),
  );
const parent = (label: string, focus = false): Block => pillar('parent', 5.4, -1.6, label, { h: 1.2, focus });
const flow = (from: string[]): Link[] =>
  from.map((f) => ({ id: `${f}-parent`, from: f, to: 'parent', kind: 'points' }));
const spill = (n: number): Link => ({ id: `spill${n}`, from: 'm1', to: `run${n}`, kind: 'points' });

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'work-mem',
  module: 'planner',
  title: 'When a sort spills to disk',
  summary:
    'Sorting and hashing happen in a fixed amount of memory per operation. Watch a sort that fits finish in memory, one that does not write sorted runs to temporary files and merge them, and learn how to see spills and raise the limit without running out of memory. This is work_mem and temp files.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Reading EXPLAIN ANALYZE line by line', 'Three ways to join two tables'],
  scene: {
    floors: [
      { x: 0, y: MEM_Y, cols: 4, rows: 1, numbers: false, label: 'work_mem · memory' },
      { x: DISK_X, y: DISK_Y, cols: 4, rows: 1, numbers: false, label: 'temp files · base/pgsql_tmp' },
    ],
    legend: [
      { kind: 'new', label: 'rows in memory, unsorted' },
      { kind: 'live', label: 'sorted in memory' },
      { kind: 'chunk', label: 'sorted run in a temp file' },
      { kind: 'txn', label: 'node above the Sort' },
    ],
    inspector: {
      title: 'The Sort node',
      hint: 'example numbers from <code>EXPLAIN (ANALYZE)</code>',
      columns: ['what', 'detail'],
    },
    whatIf: {
      label: 'work_mem',
      options: ['4MB', '2000MB'],
      steps: {
        1: {
          title: 'A budget of 2000 MB per operation',
          body: `<p>Sorting for <code>ORDER BY</code>, <code>DISTINCT</code> or a merge join, and building hash tables for hash joins and hash aggregates, needs memory. Each such operation may use up to <code>work_mem</code> before it starts writing to disk. The default is 4 MB; this session sets 2000 MB.</p>
<p>The limit is still per operation, not per query. A query with three sorts may hold up to 6000 MB in one process, and each parallel worker gets its own. Three such queries at once could ask for more than a 16 GB server has.</p>`,
          code: `SET work_mem = '2000MB';   -- this session only
SHOW hash_mem_multiplier;  -- 2 (hash tables may use 4000MB, since 15)`,
          blocks: [parent('Sort → Merge Join')],
          rows: [
            r('work_mem', '2000 MB per sort or hash operation', 'warning', 'limit'),
            r('hash operations', 'work_mem × hash_mem_multiplier', 'neutral', 'limit'),
          ],
        },
        3: {
          title: 'Memory does not fill up',
          body: `<p>Now sort 10 million rows, about 600 MB. With 2000 MB to spend, the Sort node reads every row into memory and never reaches the limit. It writes no run, and nothing goes to <code>base/pgsql_tmp</code>.</p>
<p>Rows take more room in memory than in a temp file: each one also needs an entry in the sort's list of rows and some bookkeeping from the memory allocator. So these rows need well over 600 MB of <code>work_mem</code>, but they still fit.</p>`,
          code: `EXPLAIN (ANALYZE) SELECT * FROM orders ORDER BY total;
-- reading: all 10 M rows, still under 2000 MB → nothing written`,
          blocks: [...mem(4, 'new', true), parent('next node')],
          rows: [
            r('input', '10 M rows, about 600 MB', 'live', 'fits'),
            r('temp files', 'none written', 'live', 'none'),
          ],
        },
        4: {
          title: 'No runs, no merge: quicksort',
          body: `<p>With every row in memory, there are no runs to merge. After the last row arrives, the Sort node sorts the whole set in memory and passes rows straight to the next node.</p>
<p>The plan says <code>quicksort</code> and <code>Memory</code> where a sort that spills says <code>external merge</code> and <code>Disk</code>. No temp file is written or read back, so the sort costs only CPU time. The memory stays in use while the sorted rows are passed on, and any other query sorting at the same time may take as much.</p>`,
          code: `-- Sort
--   Sort Key: total
--   Sort Method: quicksort  Memory: 1500000kB
--   (example numbers)`,
          blocks: [...mem(4, 'live', true), parent('next node', true)],
          links: flow(['m4']),
          rows: [
            r('runs', 'none: every row in memory', 'live', 'memory'),
            r('method', 'quicksort, in memory', 'live', 'fast'),
          ],
        },
        5: {
          title: 'Hashes fit too',
          body: `<p>Hash operations may use <code>work_mem</code> × <code>hash_mem_multiplier</code>: 4000 MB from PostgreSQL 15, where the multiplier defaults to 2, and 2000 MB in 14, where it defaults to 1. Either is plenty for this <code>GROUP BY</code>.</p>
<p>The HashAggregate keeps every group in one hash table and writes nothing. <code>EXPLAIN ANALYZE</code> shows <code>Batches: 1</code> and no <code>Disk Usage</code> at all. A hash join that fits works the same way: one batch, built in memory.</p>`,
          code: `EXPLAIN (ANALYZE) SELECT customer_id, count(*) FROM orders GROUP BY customer_id;
-- HashAggregate
--   Batches: 1  Memory Usage: 57000kB   (example)`,
          blocks: [...mem(4, 'new', true), parent('HashAggregate', true)],
          rows: [
            r('Hash join', 'Batches: 1, built in memory', 'live', 'fits'),
            r('HashAggregate', 'Batches: 1, no Disk Usage', 'live', 'fits'),
          ],
        },
        6: {
          title: 'Nothing spills; watch memory instead',
          body: `<p>With <code>log_temp_files = 0</code>, which logs every temporary file, these queries log nothing, and the <code>temp_files</code> count in <code>pg_stat_database</code> does not move: nothing spilled. The cost moved to memory, which neither of them shows.</p>
<p>To see what one running backend holds, call <code>pg_log_backend_memory_contexts</code> (PostgreSQL 14 and later; superusers only in 14, grantable from 15). It writes the backend's <em>memory contexts</em>, the named pools its memory comes from, to the server log. A big sort shows up as <code>TupleSort main</code>, its list of rows, and <code>Caller tuples</code>, the rows.</p>`,
          code: `SELECT pg_log_backend_memory_contexts(pid)
FROM pg_stat_activity
WHERE query LIKE '%ORDER BY total%' AND pid <> pg_backend_pid();
-- server log: one line per context, e.g. level: N; Caller tuples: … total in … blocks`,
          blocks: [...mem(4, 'live', true), parent('next node')],
          rows: [
            r('log_temp_files = 0', 'no lines: nothing spilled', 'neutral', 'quiet'),
            r('pg_log_backend_memory_contexts', "one backend's memory, in the log", 'live', 'see'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'A memory budget per operation',
        body: `<p>Sorting for <code>ORDER BY</code>, <code>DISTINCT</code> or a merge join, and building hash tables for hash joins and hash aggregates, needs memory. Each such operation may use up to <code>work_mem</code>, 4 MB by default, before it starts writing to disk.</p>
<p>The limit is per operation, not per query or per connection. A query with three sorts and two hash joins, run by a leader and two parallel workers, can use many times <code>work_mem</code> at once.</p>`,
        code: `SHOW work_mem;             -- 4MB
SHOW hash_mem_multiplier;  -- 2 (hash tables may use work_mem × 2, since 15)`,
        blocks: [parent('Sort → Merge Join')],
        rows: [
          r('work_mem', '4 MB per sort or hash operation', 'neutral', 'limit'),
          r('hash operations', 'work_mem × hash_mem_multiplier', 'neutral', 'limit'),
        ],
      },
      {
        title: 'It fits: quicksort in memory',
        body: `<p>The Sort node reads all its input rows into memory and sorts them there. When the whole input fits within <code>work_mem</code>, that is the end of it: an in-memory quicksort, and rows flow to the next node.</p>
<p><code>EXPLAIN ANALYZE</code> reports the method and the memory used. Here 2,000 rows take 74 kB, far under the limit. In memory, the sort costs only CPU time.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT * FROM orders WHERE customer_id < 50 ORDER BY total;
-- Sort
--   Sort Key: total
--   Sort Method: quicksort  Memory: 74kB`,
        blocks: [...mem(3, 'live', true), parent('next node')],
        links: flow(['m3']),
        rows: [r('input', '2,000 rows, 74 kB', 'live', 'fits'), r('method', 'quicksort, in memory', 'live', 'fast')],
      },
      {
        title: 'Memory fills up',
        body: `<p>Now sort 10 million rows, about 600 MB. The Sort node reads rows until <code>work_mem</code> is full, then sorts what it has and writes that sorted batch to a temporary file. A sorted batch on disk is called a <em>run</em>.</p>
<p>Then it empties memory, reads the next rows, and repeats. Temp files live under <code>base/pgsql_tmp</code> in the data directory, or in <code>temp_tablespaces</code> if set.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT * FROM orders ORDER BY total;
-- reading: memory full after the first 4 MB of rows → sort → write run 1`,
        ask: {
          kind: 'choose',
          prompt:
            'A sort has 10 million rows, about 600 MB, and <code>work_mem</code> is 4 MB. What does the Sort node do when memory is full?',
          options: [
            'It stops the query with an out of memory error',
            'It sorts the rows it holds and writes them to a temporary file',
            'It drops the rows that do not fit',
          ],
          answer: 1,
          explain: 'The sort writes each full batch to disk as a sorted run, empties memory and reads on.',
        },
        blocks: [...mem(4, 'new', true), ...runs(1, [1]), parent('next node')],
        links: [spill(1)],
        rows: [
          r('input', '10 M rows, about 600 MB', 'warning', 'too big'),
          r('run 1', 'first batch, sorted, written to disk', 'chunk', 'run'),
        ],
      },
      {
        title: 'Runs, then a merge',
        body: `<p>Batch after batch becomes a run on disk. When all input is read, PostgreSQL merges the runs: it reads them side by side and always passes on the smallest next row, like merging sorted piles of cards. Many runs are merged in several passes.</p>
<p>The plan now says <code>external merge</code> and how much disk it used. Writing and reading 600 MB of temp files makes this sort many times slower than one in memory.</p>`,
        code: `-- Sort
--   Sort Key: total
--   Sort Method: external merge  Disk: 612000kB
--   (example numbers)`,
        ask: {
          kind: 'choose',
          prompt:
            'All the input is read and sits in sorted runs on disk. How does PostgreSQL return the rows in order?',
          options: [
            'It reads the runs side by side and always passes on the smallest next row',
            'It reads run 1 to the end, then run 2, and so on',
            'It loads every run back into memory and sorts all rows again',
          ],
          answer: 0,
          explain: 'It merges the runs like sorted piles of cards, always taking the smallest next row from any run.',
        },
        blocks: [...runs(4, [1, 2, 3, 4]), parent('next node', true)],
        links: flow(['run1', 'run2', 'run3', 'run4']),
        rows: [
          r('runs', 'sorted batches in temp files', 'chunk', 'disk'),
          r('merge', 'reads all runs, emits rows in order', 'warning', 'slow'),
        ],
      },
      {
        title: 'Hashes spill too',
        body: `<p>Hash operations have the same limit, raised by <code>hash_mem_multiplier</code>. A hash join that does not fit splits into batches, as the joins lesson showed. A hash aggregate for <code>GROUP BY</code> with too many groups writes some groups to temp files and processes them later; that has worked since PostgreSQL 13.</p>
<p>In <code>EXPLAIN ANALYZE</code> look for <code>Batches</code> above 1 on Hash and HashAggregate nodes, and <code>Disk Usage</code>.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT customer_id, count(*) FROM orders GROUP BY customer_id;
-- HashAggregate
--   Batches: 5  Memory Usage: 8241kB  Disk Usage: 48000kB   (example)`,
        blocks: [...mem(4, 'new'), ...runs(2, [1, 2]), parent('HashAggregate', true)],
        links: [spill(2)],
        rows: [
          r('Hash join', 'Batches > 1: spilled', 'warning', 'disk'),
          r('HashAggregate (13+)', 'Batches > 1, Disk Usage', 'warning', 'disk'),
        ],
      },
      {
        title: 'Seeing spills in production',
        body: `<p><code>log_temp_files = 0</code> writes a log line for every temporary file with its size, and the statement that made it; the default, -1, logs nothing. <code>pg_stat_database</code> counts temp files and bytes per database since the statistics were last reset.</p>
<p>A steady stream of temp files usually points at a handful of queries; the next lesson shows how to find them.</p>`,
        code: `ALTER SYSTEM SET log_temp_files = 0;  SELECT pg_reload_conf();
-- LOG: temporary file: path "base/pgsql_tmp/pgsql_tmp4211.0", size 612000000

SELECT datname, temp_files, pg_size_pretty(temp_bytes)
FROM pg_stat_database ORDER BY temp_bytes DESC;`,
        blocks: [...runs(4), parent('next node')],
        rows: [
          r('log_temp_files = 0', 'log every temp file and its size', 'live', 'see'),
          r('pg_stat_database', 'temp_files, temp_bytes', 'neutral', 'count'),
        ],
      },
      {
        title: 'Raise it where it is needed',
        body: `<p>Raising <code>work_mem</code> globally is risky: 200 connections, each running a query with a few sorts, could ask for hundreds of times the setting at once and run the server out of memory.</p>
<p>Raise it for the session or transaction that needs it, such as a nightly report, with <code>SET LOCAL</code>. Size it from the plan: a sort needs more memory than its <code>Disk</code> figure. <code>temp_file_limit</code> caps the temp file space one process may use; the default, -1, means no limit.</p>`,
        code: `BEGIN;
SET LOCAL work_mem = '256MB';
SELECT ... ORDER BY ... ;   -- fewer, longer runs; in memory only if it fits
COMMIT;

ALTER ROLE reporting SET work_mem = '128MB';`,
        blocks: [...mem(4, 'live', true), parent('next node')],
        links: flow(['m4']),
        rows: [
          r('global work_mem', 'multiplied by connections × operations', 'warning', 'risky'),
          r('SET LOCAL / ALTER ROLE', 'more memory where it pays off', 'live', 'targeted'),
        ],
      },
      {
        title: 'The best sort is none',
        body: `<p>An index that returns rows already in the requested order removes the Sort node entirely. <em>Incremental sort</em>, since PostgreSQL 13, uses input sorted by a prefix of the sort key and sorts only within each group.</p>
<p><code>ORDER BY … LIMIT 10</code> gets a <code>top-N heapsort</code> that keeps only the best 10 rows in memory, whatever the input size. Small changes to a query or an index can turn an external merge into one of these.</p>`,
        code: `EXPLAIN SELECT * FROM orders ORDER BY total DESC LIMIT 10;
-- Limit -> Sort  Sort Method: top-N heapsort  Memory: 26kB

CREATE INDEX ON orders (customer_id, total);
EXPLAIN SELECT * FROM orders ORDER BY customer_id, total;  -- no Sort node`,
        blocks: [parent('next node')],
        rows: [
          r('index in the right order', 'no Sort node', 'live', 'none'),
          r('incremental sort (13+)', 'sorts small groups', 'live', 'cheap'),
          r('LIMIT n', 'top-N heapsort: n rows in memory', 'live', 'cheap'),
        ],
      },
    ],
  },
  takeaways: [
    'Each sort or hash operation may use work_mem (4 MB by default; hash operations × hash_mem_multiplier) before spilling to temp files.',
    'A sort that does not fit writes sorted runs to disk and merges them; EXPLAIN ANALYZE shows "external merge  Disk: …" instead of "quicksort  Memory: …".',
    'Hash joins and, since 13, hash aggregates spill in batches. log_temp_files and pg_stat_database show how much spills.',
    'Raise work_mem per session, transaction or role rather than globally; an index in the right order, incremental sort or LIMIT can avoid the big sort.',
  ],
  further: [
    {
      label: 'work_mem, hash_mem_multiplier, temp_file_limit',
      href: 'https://www.postgresql.org/docs/current/runtime-config-resource.html',
    },
    { label: 'log_temp_files', href: 'https://www.postgresql.org/docs/current/runtime-config-logging.html' },
    { label: 'Using EXPLAIN', href: 'https://www.postgresql.org/docs/current/using-explain.html' },
    {
      label: 'pg_log_backend_memory_contexts',
      href: 'https://www.postgresql.org/docs/current/functions-admin.html',
    },
    {
      label: 'tuplesort.c (memory and disk accounting) in the source tree',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/utils/sort/tuplesort.c',
    },
  ],
};
