import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: one tile per execution of a single prepared statement, left to right, with the session that
 * prepared it standing behind. Teal: planned again for this execution with its real value (a custom
 * plan). Orange: the cached generic plan, reused. Amber marks an execution the generic plan serves badly.
 * The tickets table is the one from "How PostgreSQL guesses row counts", plus a rare status.
 */

const N = 8;
type Plan = 'custom' | 'generic' | 'bad';
const exec = (plans: Plan[], focus: number[] = []): Block[] =>
  plans.map((p, i) =>
    tup(
      `e${i + 1}`,
      i + 1,
      p === 'custom' ? 'live' : p === 'generic' ? 'key' : 'new',
      p === 'custom' ? 'cust' : 'gen',
      { focus: focus.includes(i + 1) },
    ),
  );
const session = (focus = false): Block => pillar('session', 1.2, -1.8, 'session · by_status', { h: 1.3, focus });
const cache = (focus = false): Block =>
  pillar('plan', 5.2, -1.8, 'cached generic plan', { kind: 'frozen', h: 1.1, focus });
const reuse = (ns: number[]): Link[] =>
  ns.map((n) => ({ id: `plan-e${n}`, from: 'plan', to: `e${n}`, kind: 'points' }));

const VALUES = ['closed', 'open', 'spam', 'closed', 'open', 'closed', 'open', 'disputed'];
const ex = (n: number, plan: string, note: string, state: InspectorRow['state'] = 'live', label = 'custom') =>
  row([`#${n} · '${VALUES[n - 1]}'`, plan, note], state, label);

const FIVE: Plan[] = ['custom', 'custom', 'custom', 'custom', 'custom'];

export const lesson: Lesson = {
  slug: 'prepared-statements',
  module: 'queries',
  title: 'The same query, planned once',
  summary:
    'Planning a short query can cost as much as running it. Watch a prepared statement get planned afresh for its first five runs, switch to one cached plan for every value after that, and go wrong for a rare value. These are prepared statements and generic plans.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['How PostgreSQL guesses row counts', 'Reading EXPLAIN ANALYZE line by line'],
  scene: {
    cols: N,
    rows: 1,
    floorLabel: 'executions of by_status, in order',
    legend: [
      { kind: 'live', label: 'custom plan: planned with the value' },
      { kind: 'key', label: 'generic plan: reused' },
      { kind: 'new', label: 'generic plan, poor fit' },
      { kind: 'txn', label: 'session' },
      { kind: 'frozen', label: 'plan cache' },
    ],
    inspector: {
      title: 'Executions',
      hint: 'tickets: closed 70%, open 20%, spam 10%, disputed 0.01%',
      columns: ['execution', 'plan', 'note'],
    },
    steps: [
      {
        title: 'Every statement is planned',
        body: `<p>Each SQL statement goes through the same stages: it is parsed, analysed against the catalog, rewritten (views expanded), planned, and finally executed. For a big report, planning is a tiny part. For a lookup that returns one row in 0.05 ms, planning can take just as long.</p>
<p>Applications send the same statements thousands of times with different values. Doing all those stages every time is wasted work.</p>`,
        code: `EXPLAIN (ANALYZE, SUMMARY) SELECT * FROM tickets WHERE id = 42;
-- Planning Time: 0.080 ms
-- Execution Time: 0.030 ms   (example: planning costs more)`,
        blocks: [session(true)],
        rows: [
          row(['each statement', 'parse → analyse → rewrite → plan → execute', 'every time'], 'neutral', 'stages'),
        ],
      },
      {
        title: 'PREPARE once, EXECUTE many',
        body: `<p>A <em>prepared statement</em> is parsed and analysed once and stored in the session under a name, with placeholders such as <code>$1</code> for the values. Each <code>EXECUTE</code> supplies the values and runs it.</p>
<p>Most drivers do this for you through the protocol: they send the statement once, then only the parameters. Either way, a prepared statement belongs to one session and disappears when it disconnects.</p>`,
        code: `PREPARE by_status(text) AS
  SELECT * FROM tickets WHERE status = $1;

EXECUTE by_status('closed');

SELECT name, statement FROM pg_prepared_statements;`,
        blocks: [session(true), ...exec(['custom'])],
        rows: [ex(1, 'custom', 'parsed at PREPARE, planned now')],
      },
      {
        title: 'Five runs with custom plans',
        body: `<p>For its first five executions, PostgreSQL plans the statement again each time with the actual value: a <em>custom plan</em>. For <code>'closed'</code>, 70% of the table, that is a sequential scan; for a rare value it would be an index scan.</p>
<p>Planning with real values gives the best plan for each run, at the price of planning every time. Meanwhile PostgreSQL records the estimated cost of each custom plan.</p>`,
        code: `EXECUTE by_status('open');
EXECUTE by_status('spam');
EXECUTE by_status('closed');
EXECUTE by_status('open');
-- each one planned with its value`,
        blocks: [session(), ...exec(FIVE, [1, 2, 3, 4, 5])],
        rows: [
          ex(1, 'custom: Seq Scan', '70% of rows'),
          ex(3, 'custom: Seq Scan', '10% of rows'),
          ex(5, 'custom: Seq Scan', 'average cost recorded'),
        ],
      },
      {
        title: 'Then one generic plan',
        body: `<p>Before the sixth run, PostgreSQL builds a <em>generic plan</em>: planned once without knowing <code>$1</code>, using an average estimate for "status equals some value". The docs give the rule: after five custom plans, the generic plan is used if its cost is not so much higher than the average custom plan's.</p>
<p>Here both are sequential scans of similar cost, so from now on every execution reuses the cached plan and skips planning entirely.</p>`,
        code: `EXECUTE by_status('closed');  -- 6th: generic plan

EXPLAIN EXECUTE by_status('closed');
-- Seq Scan on tickets
--   Filter: (status = $1)    ← $1, not the value: generic`,
        blocks: [session(), cache(true), ...exec([...FIVE, 'generic'], [6])],
        links: reuse([6]),
        rows: [ex(5, 'custom', 'last custom plan'), ex(6, 'generic: Seq Scan', 'no planning', 'key', 'generic')],
      },
      {
        title: 'A rare value, the wrong plan',
        ask: {
          kind: 'choose',
          prompt: "The eighth run asks for <code>'disputed'</code>, 100 tickets out of a million. Which plan runs?",
          options: [
            'The cached generic plan, which scans the whole table',
            'A new custom plan that uses the index on <code>status</code>',
            'The cached plan is dropped and the run fails',
          ],
          answer: 0,
          explain: 'Once PostgreSQL has chosen the generic plan, it reuses it for every value, including a rare one.',
        },
        body: `<p>Now the eighth run asks for <code>'disputed'</code>, 100 tickets out of a million. A custom plan would use the index on <code>status</code> and read about 100 rows. The generic plan does not look at the value: it scans all million rows to find them.</p>
<p>This is the typical complaint: "the query is fast in psql and slow from the application". psql planned it with the value; the application's prepared statement had switched to a generic plan.</p>`,
        code: `EXECUTE by_status('open');
EXECUTE by_status('disputed');   -- generic: Seq Scan over 1,000,000 rows

-- the same value as a plain query
EXPLAIN SELECT * FROM tickets WHERE status = 'disputed';
-- Index Scan using tickets_status_idx on tickets`,
        blocks: [session(), cache(), ...exec([...FIVE, 'generic', 'generic', 'bad'], [8])],
        links: reuse([6, 7, 8]),
        rows: [
          ex(7, 'generic', 'fine for common values', 'key', 'generic'),
          ex(8, 'generic: Seq Scan', 'custom would use the index', 'warning', 'poor'),
        ],
      },
      {
        title: 'Choosing per statement: plan_cache_mode',
        ask: {
          kind: 'choose',
          prompt:
            "You set <code>plan_cache_mode = force_custom_plan</code> and run the <code>'disputed'</code> query again. What does PostgreSQL do?",
          options: [
            'Reuses the cached generic plan, which scans the whole table',
            'Plans it again with the value and uses the index on <code>status</code>',
            'Plans it with the value but still scans the whole table',
          ],
          answer: 1,
          explain:
            'With <code>force_custom_plan</code>, every execution is planned with its own values, so the rare value gets the index scan.',
        },
        body: `<p><code>plan_cache_mode</code>, since PostgreSQL 12, overrides the choice: <code>auto</code> is the default described above, <code>force_custom_plan</code> plans every execution with its values, and <code>force_generic_plan</code> skips the five custom runs.</p>
<p>Set it for the sessions or functions that query skewed columns; as an ordinary setting it can also be attached to one application's role with <code>ALTER ROLE</code>. Since PostgreSQL 14, <code>pg_prepared_statements</code> counts how often each kind of plan was chosen.</p>`,
        code: `SET plan_cache_mode = force_custom_plan;

SELECT name, generic_plans, custom_plans
FROM pg_prepared_statements;
-- by_status | 2 | 6`,
        blocks: [session(true), cache(), ...exec([...FIVE, 'generic', 'generic', 'custom'], [8])],
        links: reuse([6, 7]),
        rows: [
          ex(8, 'custom: Index Scan', 'force_custom_plan', 'live', 'custom'),
          row(['pg_prepared_statements', 'generic_plans 2, custom_plans 6', 'since 14'], 'neutral', 'counts'),
        ],
      },
      {
        title: 'Functions cache plans too',
        body: `<p>PL/pgSQL turns each SQL statement inside a function into a prepared statement the first time it runs in a session, with the function's variables as parameters. The same five-runs rule applies.</p>
<p>So a function called with mostly common values and then a rare one can show the same slowdown. <code>SET plan_cache_mode</code> works as a function setting too, and <code>EXECUTE format(...)</code> in PL/pgSQL plans its query fresh each time.</p>`,
        code: `CREATE FUNCTION tickets_by(p text) RETURNS SETOF tickets
LANGUAGE plpgsql
SET plan_cache_mode = force_custom_plan
AS $$ BEGIN
  RETURN QUERY SELECT * FROM tickets WHERE status = p;
END $$;`,
        blocks: [session(), cache(), ...exec([...FIVE, 'generic', 'generic', 'custom'])],
        links: reuse([6, 7]),
        rows: [
          row(['SQL in PL/pgSQL', 'prepared on first use per session', 'same rule'], 'neutral', 'cache'),
          row(['EXECUTE format(...)', 'planned every time', 'no cache'], 'live', 'dynamic'),
        ],
      },
      {
        title: 'One session, one cache',
        body: `<p>Prepared statements and their plans live in one backend process. A new connection starts with none, and <code>DEALLOCATE</code> or <code>DISCARD ALL</code> removes them.</p>
<p>That clashes with a pooler in transaction mode, where the next transaction may run on another backend: the statement is not there. PgBouncer 1.21 and later can track protocol-level prepared statements across backends when <code>max_prepared_statements</code> is set.</p>`,
        code: `DEALLOCATE by_status;
DISCARD ALL;   -- what poolers run between clients in session mode

-- pgbouncer.ini (1.21+)
-- max_prepared_statements = 200`,
        blocks: [session(true), ...exec([...FIVE, 'generic', 'generic', 'custom'])],
        rows: [
          row(['scope', 'one session (backend)', 'gone at disconnect'], 'neutral', 'scope'),
          row(['pooler, transaction mode', 'needs PgBouncer 1.21+', 'max_prepared_statements'], 'warning', 'pooling'),
        ],
      },
    ],
  },
  takeaways: [
    'A prepared statement is parsed once per session and executed many times with different parameters; drivers usually prepare through the protocol.',
    'The first five executions get custom plans built with the real values; after that a generic plan is used if its cost is not much higher than the average custom plan.',
    'A generic plan ignores the value, so it can be poor for rare values in skewed columns; plan_cache_mode (12+) forces custom or generic plans.',
    'PL/pgSQL caches plans the same way. Prepared statements belong to one backend, which matters behind a transaction-mode pooler.',
  ],
  further: [
    { label: 'PREPARE', href: 'https://www.postgresql.org/docs/current/sql-prepare.html' },
    {
      label: 'plan_cache_mode',
      href: 'https://www.postgresql.org/docs/current/runtime-config-query.html#GUC-PLAN-CACHE-MODE',
    },
    {
      label: 'PL/pgSQL plan caching',
      href: 'https://www.postgresql.org/docs/current/plpgsql-implementation.html#PLPGSQL-PLAN-CACHING',
    },
    {
      label: 'pg_prepared_statements',
      href: 'https://www.postgresql.org/docs/current/view-pg-prepared-statements.html',
    },
  ],
};
