import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the logs table as nine tiles, each a run of pages; the processes that run the query stand
 * behind it. A tile takes the colour of the process that read it: lime for the leader (the session's own
 * backend), teal and orange for the two workers, slate for not read yet. Flowing arrows show who is
 * reading what in the step. Numbers are examples for a table of 30 million rows.
 */

type P = 'L' | 'W1' | 'W2';
const PROC: Record<P, { x: number; label: string; kind: Block['kind'] }> = {
  L: { x: 0.8, label: 'leader', kind: 'chunk' },
  W1: { x: 3.6, label: 'worker 1', kind: 'live' },
  W2: { x: 6.4, label: 'worker 2', kind: 'key' },
};
const proc = (p: P, focus = false): Block =>
  pillar(p, PROC[p].x, -1.8, PROC[p].label, { kind: p === 'L' ? 'txn' : 'snapshot', h: p === 'L' ? 1.5 : 1.2, focus });

const N = 9;
/** Who read each tile, in the order a parallel sequential scan hands out pages. */
const SHARED: P[] = ['L', 'W1', 'W2', 'W1', 'L', 'W2', 'W1', 'W2', 'L'];
const TWO: P[] = ['L', 'W1', 'L', 'W1', 'W1', 'L', 'W1', 'L', 'W1'];

const table = (readBy: (P | null)[], focus: number[] = []): Block[] =>
  Array.from({ length: N }, (_, i) => {
    const p = readBy[i];
    return tup(`b${i + 1}`, i + 1, p ? PROC[p].kind : 'header', String(i + 1), { focus: focus.includes(i + 1) });
  });
const reads = (pairs: [P, number][]): Link[] =>
  pairs.map(([p, n]) => ({ id: `${p}-${n}`, from: p, to: `b${n}`, kind: 'sees' }));

const count = (order: P[], p: P) => order.filter((x) => x === p).length;
const procRow = (p: P, order: P[], rows: string): InspectorRow =>
  row(
    [PROC[p].label, `${count(order, p)} of ${N}`, rows],
    p === 'L' ? 'chunk' : p === 'W1' ? 'live' : 'key',
    p === 'L' ? 'leader' : 'worker',
  );

export const lesson: Lesson = {
  slug: 'parallel-query',
  module: 'scale',
  title: 'Several workers, one query',
  summary:
    'A query normally runs in one process on one CPU core. Watch PostgreSQL start helper processes for a big scan, hand out the table among them, add up their partial results, and decide how many helpers a table deserves. This is parallel query.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Reading EXPLAIN ANALYZE line by line'],
  scene: {
    cols: N,
    rows: 1,
    floorLabel: 'logs · 1 tile = a run of pages',
    legend: [
      { kind: 'header', label: 'not read yet' },
      { kind: 'chunk', label: 'read by the leader' },
      { kind: 'live', label: 'read by worker 1' },
      { kind: 'key', label: 'read by worker 2' },
      { kind: 'txn', label: 'leader process' },
      { kind: 'snapshot', label: 'worker process' },
    ],
    inspector: {
      title: 'Who did the work',
      hint: 'example numbers for 30 million rows',
      columns: ['process', 'tiles read', 'rows counted'],
    },
    steps: [
      {
        title: 'One query, one process',
        body: `<p>Each connection has its own server process, its <em>backend</em>, and normally a query runs entirely inside it. Counting the rows of a 30-million-row <code>logs</code> table means one process reading every page in order, on one CPU core, while the server's other cores may sit idle.</p>
<p>Here parallelism is switched off, and the backend reads all nine tiles of the table by itself.</p>`,
        code: `SET max_parallel_workers_per_gather = 0;  -- parallelism off

EXPLAIN (ANALYZE) SELECT count(*) FROM logs WHERE status = 500;
-- Aggregate
--   -> Seq Scan on logs  (actual ... rows=300000 loops=1)`,
        blocks: [proc('L', true), ...table(Array<P>(N).fill('L'))],
        rows: [row(['backend', `${N} of ${N}`, '30,000,000 checked'], 'chunk', 'alone')],
      },
      {
        title: 'Gather starts helpers',
        body: `<p>With parallelism on, the planner can put a <em>Gather</em> node in the plan. When the query runs, the backend, now called the <em>leader</em>, starts background worker processes to run the part of the plan under Gather alongside it.</p>
<p>How many it may start per Gather node is set by <code>max_parallel_workers_per_gather</code>, 2 by default. So three processes will work on this one query.</p>`,
        code: `RESET max_parallel_workers_per_gather;  -- 2

EXPLAIN SELECT count(*) FROM logs WHERE status = 500;
-- Finalize Aggregate
--   -> Gather
--        Workers Planned: 2
--        -> Partial Aggregate
--             -> Parallel Seq Scan on logs`,
        blocks: [proc('L', true), proc('W1', true), proc('W2', true), ...table(Array(N).fill(null))],
        rows: [
          row(['leader', '—', '—'], 'chunk', 'leader'),
          row(['worker 1', '—', '—'], 'live', 'worker'),
          row(['worker 2', '—', '—'], 'key', 'worker'),
        ],
      },
      {
        title: 'Sharing out the table',
        body: `<p>A <em>Parallel Seq Scan</em> does not split the table into three fixed thirds. Whenever a process finishes its pages, it asks for the next pages nobody has taken yet. Each page is read exactly once, and a process that falls behind simply takes fewer.</p>
<p>The leader joins in too, unless <code>parallel_leader_participation</code> is off, so it also reads tiles while it waits for the workers' results.</p>`,
        code: `-- each process repeatedly asks for the next pages:
-- leader: 1, 5, 9   worker 1: 2, 4, 7   worker 2: 3, 6, 8
SHOW parallel_leader_participation;  -- on`,
        ask: {
          kind: 'choose',
          prompt:
            'Three processes run a <code>Parallel Seq Scan</code> of nine tiles. How is the table divided among them?',
          options: [
            'Into three fixed thirds, one for each process',
            'Each process takes the next unread pages when it needs more',
            'Every process reads the whole table and the results are merged',
          ],
          answer: 1,
          explain:
            'Pages are handed out on request, so each page is read once and a process that falls behind simply takes fewer.',
        },
        blocks: [proc('L'), proc('W1'), proc('W2'), ...table(SHARED, [7, 8, 9])],
        links: reads([
          ['L', 9],
          ['W1', 7],
          ['W2', 8],
        ]),
        rows: [procRow('L', SHARED, '…'), procRow('W1', SHARED, '…'), procRow('W2', SHARED, '…')],
      },
      {
        title: 'Partial results, then one total',
        body: `<p>Each process counts the matching rows on its own pages: that is the <em>Partial Aggregate</em>. Gather collects the three partial counts, and <em>Finalize Aggregate</em> adds them up into one answer.</p>
<p>In <code>EXPLAIN ANALYZE</code>, the nodes under Gather show <code>loops=3</code>, one per process, and their rows are averages per process. Multiply to get the total, as with any loop: about 100,000 × 3.</p>`,
        code: `EXPLAIN (ANALYZE) SELECT count(*) FROM logs WHERE status = 500;
-- Finalize Aggregate (actual ... rows=1 loops=1)
--   -> Gather (actual ... rows=3 loops=1)
--        Workers Launched: 2
--        -> Partial Aggregate (actual ... rows=1 loops=3)
--             -> Parallel Seq Scan on logs (actual ... rows=100000 loops=3)`,
        ask: {
          kind: 'choose',
          prompt: 'Each process has counted its own matching rows. How does the query end up with one total?',
          options: [
            'Each worker sends its partial count to the leader, which adds them up',
            'Each worker adds its count to one total kept in shared memory',
            'The workers pass their counts along in turn, and the last one finishes the total',
          ],
          answer: 0,
          explain: 'Gather hands the partial counts to the leader, and the Finalize Aggregate node adds them up there.',
        },
        blocks: [proc('L', true), proc('W1'), proc('W2'), ...table(SHARED)],
        links: [
          { id: 'W1-L', from: 'W1', to: 'L', kind: 'points' },
          { id: 'W2-L', from: 'W2', to: 'L', kind: 'points' },
        ],
        rows: [
          procRow('L', SHARED, '≈ 100,000 matches'),
          procRow('W1', SHARED, '≈ 100,000 matches'),
          procRow('W2', SHARED, '≈ 100,000 matches'),
        ],
      },
      {
        title: 'How many workers a table gets',
        body: `<p>A table smaller than <code>min_parallel_table_scan_size</code>, 8 MB by default, gets no parallel scan at all. At 8 MB the planner plans one worker, and one more each time the table is three times bigger: 24 MB gives 2, 72 MB gives 3, 216 MB gives 4.</p>
<p>That number is then capped by <code>max_parallel_workers_per_gather</code>. A table can override it with its own <code>parallel_workers</code> setting.</p>`,
        code: `SHOW min_parallel_table_scan_size;  -- 8MB

SELECT pg_size_pretty(pg_relation_size('logs'));  -- about 2 GB: 6, capped at 2

ALTER TABLE logs SET (parallel_workers = 4);
SET max_parallel_workers_per_gather = 4;`,
        blocks: [proc('L'), proc('W1'), proc('W2'), ...table(SHARED)],
        rows: [
          row(['under 8 MB', '0 workers', 'no parallel scan'], 'neutral', 'size'),
          row(['8 MB / 24 MB / 72 MB', '1 / 2 / 3 workers', 'one more per ×3'], 'neutral', 'size'),
          row(['then', 'capped', 'max_parallel_workers_per_gather'], 'neutral', 'cap'),
        ],
      },
      {
        title: 'Starting helpers has a price',
        body: `<p>The planner only picks a parallel plan when it looks cheaper. Starting workers costs <code>parallel_setup_cost</code>, 1000 by default, and every row a worker passes to the leader costs <code>parallel_tuple_cost</code>, 0.1.</p>
<p>So parallelism suits queries that read many rows but return few: counts, sums, selective filters. A query that returns millions of rows gains little, because every row still has to go through the one leader.</p>`,
        code: `SHOW parallel_setup_cost;  -- 1000
SHOW parallel_tuple_cost;  -- 0.1

EXPLAIN SELECT * FROM logs;  -- returns every row: usually not parallel`,
        blocks: [proc('L', true), proc('W1'), proc('W2'), ...table(SHARED)],
        rows: [
          row(['count(*) over 30 M rows', 'returns 1 row', 'parallel pays off'], 'live', 'good'),
          row(['SELECT * over 30 M rows', 'returns 30 M rows', 'leader is the bottleneck'], 'warning', 'poor'),
        ],
      },
      {
        title: 'Workers can run out',
        body: `<p>Workers come from a shared supply: at most <code>max_parallel_workers</code>, 8 by default, across all queries, within <code>max_worker_processes</code>, also 8. If ten parallel queries run at once, some get fewer workers than planned, or none.</p>
<p>The query still runs, with whatever it got; the leader does the rest. <code>Workers Planned: 2</code> next to <code>Workers Launched: 1</code> in <code>EXPLAIN ANALYZE</code> tells you that happened.</p>`,
        code: `-- Gather
--   Workers Planned: 2
--   Workers Launched: 1

SHOW max_parallel_workers;  -- 8
SHOW max_worker_processes;  -- 8 (changing it needs a restart)`,
        blocks: [proc('L', true), proc('W1'), ...table(TWO)],
        rows: [
          procRow('L', TWO, '≈ 133,000 matches'),
          procRow('W1', TWO, '≈ 167,000 matches'),
          row(['worker 2', '—', 'not launched'], 'dead', 'missing'),
        ],
      },
      {
        title: 'What never runs in parallel',
        body: `<p>Some queries never get a parallel plan. Anything that writes or locks rows is one, except the <code>SELECT</code> part of <code>CREATE TABLE … AS</code> and materialized views. Cursors and PL/pgSQL <code>FOR</code> loops over a query are another, because they may pause midway.</p>
<p>The quiet one is functions: your own functions are <code>PARALLEL UNSAFE</code> unless you say otherwise, and one such call in a query rules out a parallel plan. Mark functions <code>PARALLEL SAFE</code> when they are.</p>`,
        code: `CREATE FUNCTION is_error(code int) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS 'SELECT code >= 500';

SELECT proname, proparallel FROM pg_proc WHERE proname = 'is_error';
-- is_error | s   (s safe, r restricted, u unsafe)`,
        blocks: [proc('L', true), ...table(Array<P>(N).fill('L'))],
        rows: [
          row(['INSERT, UPDATE, DELETE, FOR UPDATE', 'writes or locks', 'never parallel'], 'warning', 'no'),
          row(['DECLARE CURSOR, FOR … IN query LOOP', 'may pause', 'never parallel'], 'warning', 'no'),
          row(['user function, default', 'PARALLEL UNSAFE', 'rules out parallel'], 'warning', 'no'),
        ],
      },
    ],
  },
  takeaways: [
    'A Gather node lets the leader backend start background workers that run the plan below it; a parallel sequential scan hands out pages to whichever process asks next.',
    'Each process computes a partial result and the leader combines them. Under Gather, EXPLAIN ANALYZE shows per-process averages: multiply by loops.',
    'Tables from 8 MB get one worker, plus one each time they triple, capped by max_parallel_workers_per_gather (2). Workers come from max_parallel_workers (8) shared by all queries.',
    'Parallel plans suit queries that read much and return little. Writes, cursors and PARALLEL UNSAFE functions, the default for your own functions, prevent them.',
  ],
  further: [
    {
      label: 'Parallel query: how it works',
      href: 'https://www.postgresql.org/docs/current/how-parallel-query-works.html',
    },
    {
      label: 'When can parallel query be used?',
      href: 'https://www.postgresql.org/docs/current/when-can-parallel-query-be-used.html',
    },
    { label: 'Parallel plans', href: 'https://www.postgresql.org/docs/current/parallel-plans.html' },
    { label: 'Parallel safety', href: 'https://www.postgresql.org/docs/current/parallel-safety.html' },
  ],
};
