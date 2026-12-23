import type { Situation } from '../types';

export const deepPagination: Situation = {
  slug: 'deep-pagination',
  title: 'Page 1 is instant, page 5,000 is slow',
  topic: 'Queries',
  level: 'Mid',
  minutes: 5,
  summary: 'The same list query gets slower with every page, although it has the right index.',
  prompt: `<p>Our orders list shows 20 rows per page, newest first. The first pages are instant. A partner who walks through all the pages by API complains that each one is slower than the last.</p><p>There is an index on <code>(created_at, id)</code> and the plan uses it. Why is it slow, and how would you design the endpoint?</p>`,
  evidence: [
    {
      label: 'EXPLAIN ANALYZE for page 5,000, shortened',
      text: `SELECT * FROM orders
ORDER BY created_at DESC, id DESC
LIMIT 20 OFFSET 99980;

Limit  (actual time=182.40..182.44 rows=20 loops=1)
  ->  Index Scan Backward using orders_created_id_idx on orders
        (actual time=0.03..176.90 rows=100000 loops=1)`,
    },
  ],
  hint: 'How many rows did the index scan return, and how many did the client get?',
  covers: [
    '<code>OFFSET</code> reads the skipped rows and throws them away: 100,000 read for 20 returned',
    'The cost of a page grows with its number, so walking all pages reads far more rows than the table has',
    'Keyset pagination: pass the last row seen and ask for the rows after it',
    'The sort key must be unique, so <code>id</code> breaks ties on <code>created_at</code>',
    'The trade-off: next and previous work, jumping to page 5,000 does not',
  ],
  answer: `<p>The index gives the order, but it cannot jump to the row at position 99,981. PostgreSQL walks the index from the newest entry, reads 100,000 rows, throws away 99,980 and returns 20. Page 10,000 costs twice as much.</p><p>I would use <em>keyset pagination</em>. The client sends back the <code>created_at</code> and <code>id</code> of the last row it saw, and the query asks for rows that sort after it. The index goes straight to that place, so every page reads about 20 rows. I include <code>id</code> because two orders can share a timestamp, and without a unique key a row could be skipped or shown twice.</p><p>It also fixes a second problem. With <code>OFFSET</code>, a new order arriving between two requests shifts everything by one, and the partner sees a row twice. The price is that you cannot jump to a page number. For an API I would return an opaque cursor; for people, next and previous links plus filters are usually enough.</p>`,
  proof: {
    intro: 'The row comparison matches the index order, so it becomes an index condition.',
    code: `-- the last row of the previous page: 2026-12-01 09:14:03+00, id 812345
SELECT * FROM orders
WHERE (created_at, id) < ('2026-12-01 09:14:03+00', 812345)
ORDER BY created_at DESC, id DESC
LIMIT 20;`,
  },
  weak: {
    says: '"I would add an index," or "I would cache the pages."',
    why: 'The index is there and in use. A cache only moves the cost to the first reader of each page, and new orders make every cached page wrong.',
  },
  followUps: [
    {
      q: 'Product insists on showing the total number of pages. What do you say?',
      a: 'An exact <code>count(*)</code> has to visit every matching row or index entry. I would offer "more than 1,000 results", or the planner\'s estimate from <code>pg_class.reltuples</code> for an unfiltered list.',
    },
    {
      q: 'What if one column sorts ascending and the other descending?',
      a: 'The row comparison needs one direction for all columns. I would write the condition out with <code>OR</code>, add a plain condition on the first column so the index has a starting point, and create the index with matching directions.',
    },
  ],
  lessons: ['btree-levels', 'index-design', 'explain-analyze'],
  sources: [
    { label: 'LIMIT and OFFSET', href: 'https://www.postgresql.org/docs/current/queries-limit.html' },
    {
      label: 'Row-wise comparison',
      href: 'https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON',
    },
  ],
};
