# Curriculum: PostgreSQL internals

Agreed 2026-12-11; extended to 8 modules on 2026-12-15 (Modules 04 and 07 added, later modules renumbered); on 2026-12-15 also 12 lessons added at module ends and Module 09. Advanced topics, plain language. Titles are a plain question or statement first,
the technical term second. Only published lessons appear on the site; this file is the plan.

Status: `live` = published in `src/lessons/`, blank = not written yet.

## Module 01 — How data sits on disk

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 1 | What a table really is | heap pages, line pointers, ctid | `table-pages` | live |
| 2 | Why UPDATE writes a new row | MVCC, xmin / xmax | `update-writes-new-row` | live |
| 3 | Who cleans up old rows | VACUUM, HOT, bloat | `vacuum-cleans-up` | live |
| 4 | The 4-billion counter | xid wraparound, freezing | `xid-wraparound` | live |
| 5 | Where big values go | TOAST | `toast` | live |
| 6 | Column order changes row size | alignment, null bitmap | `row-layout` | live |

## Module 02 — Indexes from the inside

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 7 | How an index finds a row in 3 hops | B-tree levels and pages | `btree-levels` | live |
| 8 | Why random UUIDs make indexes slow | page splits, fill factor | `uuid-page-splits` | live |
| 9 | Answering from the index alone | index-only scans, visibility map | `index-only-scans` | live |
| 10 | Searching inside JSON and arrays | GIN | `gin-index` | live |
| 11 | A tiny index for a huge log table | BRIN | `brin-index` | live |
| 12 | Ranges that must not overlap | GiST, exclusion constraints | `gist-exclusion` | live |
| 13 | One index, many queries | multicolumn, partial, expression, INCLUDE | `index-design` | live |

## Module 03 — How the planner decides

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 14 | How PostgreSQL guesses row counts | statistics, histograms | `row-estimates` | live |
| 15 | Three ways to join two tables | nested loop, hash, merge | `join-strategies` | live |
| 16 | Reading EXPLAIN ANALYZE line by line | EXPLAIN (ANALYZE, BUFFERS) | `explain-analyze` | live |
| 17 | When the guess is wrong | correlated columns, extended statistics | `extended-statistics` | live |
| 18 | When a sort spills to disk | work_mem, temp files | `work-mem` | live |
| 19 | Finding the queries that cost the most | pg_stat_statements, auto_explain | `slow-queries` | live |

## Module 04 — Queries from the inside

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 20 | How a subquery becomes a join | subquery pull-up, semi and anti joins | `subqueries` | live |
| 21 | When a CTE runs once and when it is folded in | CTE inlining, MATERIALIZED | `ctes` | live |
| 22 | Recursive queries, one level at a time | WITH RECURSIVE, CYCLE, SEARCH | `recursive-ctes` | live |
| 23 | How window functions see neighbouring rows | window functions, frames | `window-functions` | live |
| 24 | The same query, planned once | prepared statements, generic plans | `prepared-statements` | live |

## Module 05 — Memory and safety

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 25 | PostgreSQL's own page cache | shared buffers, dirty pages | `shared-buffers` | live |
| 26 | Write the diary first | WAL | `wal` | live |
| 27 | Surviving a crash | checkpoints, recovery | `checkpoints` | live |
| 28 | A copy that follows along | streaming replication | `streaming-replication` | live |

## Module 06 — When sessions collide

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 29 | Row locks live inside the row | row-level locks, xmax | `row-locks` | live |
| 30 | Why one ALTER TABLE froze everything | lock queue | `lock-queue` | live |
| 31 | What each isolation level really promises | isolation levels | `isolation-levels` | live |
| 32 | Deadlocks, step by step | deadlock detection | `deadlocks` | live |
| 33 | Savepoints are small transactions | subtransactions | `savepoints` | live |

## Module 07 — Objects that act for you

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 34 | A view is a query, a materialized view is a table | views, REFRESH MATERIALIZED VIEW | `materialized-views` | live |
| 35 | What a trigger does to every row | triggers, transition tables | `triggers` | live |
| 36 | Foreign keys are triggers in disguise | referential integrity, FK locks | `foreign-keys` | live |
| 37 | INSERT or UPDATE in one statement | INSERT … ON CONFLICT, MERGE | `upsert` | live |
| 38 | Why your ids have gaps | sequences, identity columns | `sequences` | live |

## Module 08 — Growing big

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 39 | Splitting a table by date | partitioning, pruning | `partitioning` | live |
| 40 | Several workers, one query | parallel query | `parallel-query` | live |
| 41 | Why 1,000 connections hurt | processes, pooling | `connection-pooling` | live |

## Module 09 — Running it in production

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 42 | Restore to any second | base backups, WAL archiving, PITR | `backups-pitr` | live |
| 43 | Copying changes, not pages | logical replication | `logical-replication` | live |
| 44 | Keeping autovacuum ahead on big tables | autovacuum tuning | `autovacuum-tuning` | live |
| 45 | Moving to a new major version | pg_upgrade | `major-upgrades` | live |
| 46 | Who may see which rows | roles, privileges, row-level security | `roles-and-rls` | live |
| 47 | The views that say what is wrong | cumulative statistics views | `monitoring` | live |
