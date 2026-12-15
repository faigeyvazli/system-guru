# Curriculum

Agreed 2026-12-11; extended to 8 modules on 2026-12-15 (Modules 04 and 07 added, later modules renumbered). Advanced topics, plain language. Titles are a plain question or statement first,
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

## Module 02 — Indexes from the inside

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 6 | How an index finds a row in 3 hops | B-tree levels and pages | `btree-levels` | live |
| 7 | Why random UUIDs make indexes slow | page splits, fill factor | `uuid-page-splits` | live |
| 8 | Answering from the index alone | index-only scans, visibility map | `index-only-scans` | live |
| 9 | Searching inside JSON and arrays | GIN | `gin-index` | live |
| 10 | A tiny index for a huge log table | BRIN | `brin-index` | live |

## Module 03 — How the planner decides

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 11 | How PostgreSQL guesses row counts | statistics, histograms | `row-estimates` | live |
| 12 | Three ways to join two tables | nested loop, hash, merge | `join-strategies` | live |
| 13 | Reading EXPLAIN ANALYZE line by line | EXPLAIN (ANALYZE, BUFFERS) | `explain-analyze` | live |
| 14 | When the guess is wrong | correlated columns, extended statistics | `extended-statistics` | live |

## Module 04 — Queries from the inside

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 15 | How a subquery becomes a join | subquery pull-up, semi and anti joins | `subqueries` | live |
| 16 | When a CTE runs once and when it is folded in | CTE inlining, MATERIALIZED | `ctes` | live |
| 17 | Recursive queries, one level at a time | WITH RECURSIVE, CYCLE, SEARCH | `recursive-ctes` | live |
| 18 | How window functions see neighbouring rows | window functions, frames | `window-functions` | live |
| 19 | The same query, planned once | prepared statements, generic plans | `prepared-statements` | live |

## Module 05 — Memory and safety

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 20 | PostgreSQL's own page cache | shared buffers, dirty pages | `shared-buffers` | live |
| 21 | Write the diary first | WAL | `wal` | live |
| 22 | Surviving a crash | checkpoints, recovery | `checkpoints` | live |
| 23 | A copy that follows along | streaming replication | `streaming-replication` | live |

## Module 06 — When sessions collide

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 24 | Row locks live inside the row | row-level locks, xmax | `row-locks` | live |
| 25 | Why one ALTER TABLE froze everything | lock queue | `lock-queue` | live |
| 26 | What each isolation level really promises | isolation levels | `isolation-levels` | live |
| 27 | Deadlocks, step by step | deadlock detection | `deadlocks` | live |

## Module 07 — Objects that act for you

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 28 | A view is a query, a materialized view is a table | views, REFRESH MATERIALIZED VIEW | `materialized-views` | live |
| 29 | What a trigger does to every row | triggers, transition tables | `triggers` | live |
| 30 | Foreign keys are triggers in disguise | referential integrity, FK locks | `foreign-keys` | live |
| 31 | INSERT or UPDATE in one statement | INSERT … ON CONFLICT, MERGE | `upsert` | live |
| 32 | Why your ids have gaps | sequences, identity columns | `sequences` | live |

## Module 08 — Growing big

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 33 | Splitting a table by date | partitioning, pruning | `partitioning` | live |
| 34 | Several workers, one query | parallel query | `parallel-query` | live |
| 35 | Why 1,000 connections hurt | processes, pooling | `connection-pooling` | live |
