import type { Situation } from '../types';

export const slowSinceYesterday: Situation = {
  slug: 'slow-since-yesterday',
  title: 'A query was fast yesterday and takes 40 seconds today',
  topic: 'Planner',
  level: 'Mid',
  minutes: 6,
  summary: 'Nobody deployed anything, and the same report went from under a second to 40.',
  prompt: `<p>Every night we load a new batch into <code>orders</code> and delete the oldest one. The table keeps 90 days, about 43 million rows. This morning the report on the new batch takes 40 seconds. Yesterday it took less than one. Nobody deployed anything, and it has come and gone like this before.</p><p>Here is the plan. What happened, and what do you do?</p>`,
  evidence: [
    {
      label: 'EXPLAIN ANALYZE, shortened',
      text: `SELECT o.id, c.name
FROM orders o JOIN customers c ON c.id = o.customer_id
WHERE o.batch_day = '2026-12-23';

Nested Loop  (rows=1) (actual time=0.06..40112.40 rows=480000 loops=1)
  ->  Index Scan using orders_batch_day_idx on orders o
        (rows=1) (actual time=0.03..1530.20 rows=480000 loops=1)
        Index Cond: (batch_day = '2026-12-23'::date)
  ->  Index Scan using customers_pkey on customers c
        (rows=1) (actual time=0.08..0.08 rows=1 loops=480000)
        Index Cond: (id = o.customer_id)`,
    },
  ],
  hint: 'Compare the two row counts on the same line of the plan: what the planner expected, and what came back.',
  covers: [
    'The estimate is 1 row and the real count is 480,000',
    'Statistics were collected before the new batch arrived, so the planner has never seen this day',
    'A nested loop is right for 1 row and wrong for 480,000; a hash join would fit',
    'The fix now is <code>ANALYZE orders</code>',
    'The fix for good is <code>ANALYZE</code> as the last step of the load, or a lower analyze threshold on this table',
  ],
  answer: `<p>The plan changed because the planner's guess is wrong. On the <code>orders</code> line it expected 1 row and got 480,000. For 1 row, a nested loop is the cheapest join: one lookup in <code>customers</code>. Here it did 480,000 lookups at 0.08 ms each, which is about 38 of the 40 seconds.</p><p>The guess is wrong because the <em>statistics</em>, the summary of column values that <code>ANALYZE</code> collects, are older than the batch. They list 90 days, and today is not one of them. Autovacuum runs <code>ANALYZE</code> after about 10% of a table has changed. That is 4.3 million rows here, and a night changes about 960,000. So on some mornings fresh statistics are there, and on most they are not.</p><p>I would run <code>ANALYZE orders</code> and check that the estimate is close and the join changed, probably to a hash join. Then I would make <code>ANALYZE</code> the last step of the nightly load, so nobody depends on autovacuum's timing.</p>`,
  proof: {
    intro: 'Check when statistics were last collected, refresh them, and lower the threshold for this one table.',
    code: `SELECT last_analyze, last_autoanalyze, n_mod_since_analyze
FROM pg_stat_user_tables
WHERE relname = 'orders';

ANALYZE orders;

ALTER TABLE orders SET (autovacuum_analyze_scale_factor = 0.005);`,
  },
  weak: {
    says: '"I would add an index."',
    why: 'Both sides already use an index. The indexes are fast; the number of lookups is the problem, and it comes from the estimate.',
  },
  followUps: [
    {
      q: 'You ran ANALYZE and the estimate is still far off. What next?',
      a: 'Look for columns that depend on each other, such as city and postcode: the planner multiplies their selectivities as if they were independent. <code>CREATE STATISTICS</code> records the dependency. For one skewed column, raise its statistics target.',
    },
    {
      q: 'Can you force a hash join?',
      a: 'Core PostgreSQL has no query hints up to version 18. <code>SET enable_nestloop = off</code> in a test session shows whether the other plan is faster. I use that to diagnose, not as the fix.',
    },
    {
      q: 'How would you have found this query without a complaint?',
      a: '<code>pg_stat_statements</code> shows the queries with the most total time, and <code>auto_explain</code> logs the plan of any query slower than a limit you set.',
    },
  ],
  lessons: ['row-estimates', 'join-strategies', 'explain-analyze'],
  sources: [
    { label: 'Statistics used by the planner', href: 'https://www.postgresql.org/docs/current/planner-stats.html' },
    {
      label: 'Updating planner statistics',
      href: 'https://www.postgresql.org/docs/current/routine-vacuuming.html#VACUUM-FOR-STATISTICS',
    },
  ],
};
