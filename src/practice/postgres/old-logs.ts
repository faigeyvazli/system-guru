import type { Situation } from '../types';

export const oldLogs: Situation = {
  slug: 'old-logs',
  title: 'Delete two years of logs without hurting production',
  topic: 'Scaling',
  level: 'Senior',
  minutes: 7,
  summary: 'An events table holds three years, the business needs one, and the site must stay up.',
  prompt: `<p>Our <code>events</code> table is 900 GB: three years of data in one ordinary table. We only need the last 12 months. It takes about 100 inserts a second, day and night.</p><p>Someone tried the statement below on a copy and stopped it after six hours. How would you remove the old data, and how do we avoid being here again next year?</p>`,
  evidence: [
    {
      label: 'What was tried',
      text: `DELETE FROM events WHERE created_at < '2025-12-23';
-- about 6 billion of 9 billion rows, one transaction`,
    },
  ],
  hint: 'There are two questions here: removing rows once, and making old data cheap to remove from now on.',
  covers: [
    'One huge <code>DELETE</code> writes WAL for every row, holds back <code>VACUUM</code> and loses all its work if it fails',
    'Deleted rows leave dead versions; the file does not shrink by itself',
    'Keeping a third of the rows: copying what you keep is cheaper than deleting the rest',
    'From now on: partition by time and drop whole partitions, which removes files instead of rows',
    'If you must delete in place, do it in small batches with pauses',
  ],
  answer: `<p>The single <code>DELETE</code> marks 6 billion rows one by one, and writes WAL for each. While it runs, its open transaction keeps <code>VACUUM</code> from cleaning up elsewhere, and a failure in hour ten undoes everything. In the end the file is still 900 GB, mostly empty.</p><p>We keep only a third, so I would move forward rather than delete. I would create a new table <em>partitioned</em> by month on <code>created_at</code>, write new rows to both tables with a trigger, and copy the last 12 months across in batches. When the counts match, I would swap the names in one short transaction with a <code>lock_timeout</code>, then drop the old table. That frees 900 GB at once. It needs about 300 GB of free disk first, and I would rehearse it on a copy.</p><p>From then on, retention is one statement a month: detach the oldest partition and drop it. It takes about as long for 25 GB as for 25 MB. The price: the primary key must include <code>created_at</code>, and queries should filter on it so PostgreSQL can skip the other partitions.</p>`,
  proof: {
    intro: 'The new table, and what monthly retention looks like afterwards.',
    code: `CREATE TABLE events_new (
  id bigint NOT NULL,
  created_at timestamptz NOT NULL,
  payload jsonb,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_12 PARTITION OF events_new
  FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');

-- a year later, outside a transaction block
ALTER TABLE events DETACH PARTITION events_2026_12 CONCURRENTLY;
DROP TABLE events_2026_12;`,
  },
  weak: {
    says: '"I would delete in batches of 10,000," and nothing more.',
    why: 'It is safe, but 6 billion rows are 600,000 batches. It ends with a bloated table and the same job next year. Batches suit a small share of the rows, not two thirds.',
  },
  followUps: [
    {
      q: 'You have to delete in batches after all. How do you write it?',
      a: 'Pick a few thousand keys through an index, delete them, commit, pause, repeat. Watch replication lag and dead tuples between batches, and let <code>VACUUM</code> keep up.',
    },
    {
      q: 'Why detach the partition before dropping it?',
      a: 'Dropping it directly takes an <code>ACCESS EXCLUSIVE</code> lock on the parent. <code>DETACH ... CONCURRENTLY</code>, from PostgreSQL 14, takes a lighter one that lets queries continue. It is not allowed when the table has a default partition.',
    },
    {
      q: "Nobody created next month's partition. What happens on the 1st?",
      a: 'Inserts fail with "no partition of relation found for row", unless there is a default partition. I would create several months ahead with a scheduled job or <code>pg_partman</code>, and alert when few are left.',
    },
  ],
  lessons: ['partitioning', 'vacuum-cleans-up', 'wal'],
  sources: [
    { label: 'Table partitioning', href: 'https://www.postgresql.org/docs/current/ddl-partitioning.html' },
    {
      label: 'ALTER TABLE: DETACH PARTITION',
      href: 'https://www.postgresql.org/docs/current/sql-altertable.html#SQL-ALTERTABLE-DETACH-PARTITION',
    },
  ],
};
