import type { Situation } from '../types';

export const indexIgnored: Situation = {
  slug: 'index-ignored',
  title: 'The index exists, but PostgreSQL ignores it',
  topic: 'Indexes',
  level: 'Mid',
  minutes: 5,
  summary: 'A login lookup reads 3 million rows while an index on the same column sits unused.',
  prompt: `<p>Login is slow. We look users up by email, and there is an index on <code>email</code>, but the plan reads the whole table. A colleague says the index must be corrupt.</p><p>What do you think is going on? What other reasons do you know for PostgreSQL not using an index?</p>`,
  evidence: [
    {
      label: 'Index and plan, shortened',
      text: `CREATE INDEX users_email_idx ON users (email);

EXPLAIN ANALYZE
SELECT * FROM users WHERE lower(email) = 'ana@example.com';

Gather  (rows=15000) (actual rows=1 loops=1)
  Workers Launched: 2
  ->  Parallel Seq Scan on users  (rows=6250) (actual rows=0 loops=3)
        Filter: (lower(email) = 'ana@example.com'::text)
        Rows Removed by Filter: 1000000`,
    },
  ],
  hint: 'Read the Filter line, then read the index definition. Are they about the same value?',
  covers: [
    'The index stores <code>email</code>, and the query searches for <code>lower(email)</code>',
    'An index on the expression <code>lower(email)</code> fixes it',
    'The estimate of 15,000 rows is a default guess, because there are no statistics on the expression',
    'An index is also skipped when the query matches a large share of the table, or the table is tiny',
    'A type mismatch, or a filter that leaves out the first column of the index, has the same effect',
  ],
  answer: `<p>The index is fine. It is sorted by <code>email</code>, and the query asks for <code>lower(email)</code>, which is a different value. PostgreSQL does not know how the two orders relate, so it computes <code>lower()</code> for all 3 million rows.</p><p>I would create an <em>expression index</em> on <code>lower(email)</code>. If emails must be unique whatever their case, I would make it a unique index. After <code>ANALYZE</code> it also gives the planner statistics on the expression, so the estimate drops from 15,000 rows to about 1.</p><p>Other common reasons: the query returns a large share of the table, so reading it in order is cheaper; the table is a few pages long; the column is cast to another type in the filter; a <code>LIKE '%x'</code> pattern has no fixed start; or a multicolumn index starts with a column the query does not mention. In each case I read the plan first and compare the filter with the index.</p>`,
  proof: {
    intro: 'Build the index without blocking writes, then collect statistics on the expression.',
    code: `CREATE UNIQUE INDEX CONCURRENTLY users_email_lower_idx
  ON users (lower(email));

ANALYZE users;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM users WHERE lower(email) = 'ana@example.com';`,
  },
  weak: {
    says: '"I would run <code>REINDEX</code>," or "I would set <code>enable_seqscan = off</code>."',
    why: 'A rebuilt index still holds <code>email</code>, not <code>lower(email)</code>. Turning sequential scans off cannot make an index answer a question it does not hold.',
  },
  followUps: [
    {
      q: 'When is a sequential scan the right choice?',
      a: 'When the query needs a large part of the table. Reading every page once, in order, costs less than jumping to most of them through an index.',
    },
    {
      q: 'What can go wrong with CREATE INDEX CONCURRENTLY?',
      a: 'It scans the table twice and waits for older transactions, so it takes longer. It cannot run inside a transaction block. If it fails, it leaves an <code>INVALID</code> index that you must drop.',
    },
    {
      q: 'You have an index on (country, city) and filter by city only. Is it used?',
      a: 'Before PostgreSQL 18 usually not, or the whole index is read. PostgreSQL 18 adds skip scan, which helps when the first column has few distinct values.',
    },
  ],
  lessons: ['index-design', 'btree-levels', 'explain-analyze'],
  sources: [
    { label: 'Indexes on expressions', href: 'https://www.postgresql.org/docs/current/indexes-expressional.html' },
    { label: 'Multicolumn indexes', href: 'https://www.postgresql.org/docs/current/indexes-multicolumn.html' },
    {
      label: 'CREATE INDEX',
      href: 'https://www.postgresql.org/docs/current/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY',
    },
  ],
};
