# Curriculum

Agreed 2026-12-11. Advanced topics, plain language. Titles are a plain question or statement first,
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

## Module 04 — Memory and safety

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 15 | PostgreSQL's own page cache | shared buffers, dirty pages | `shared-buffers` | live |
| 16 | Write the diary first | WAL | `wal` | live |
| 17 | Surviving a crash | checkpoints, recovery | `checkpoints` | live |
| 18 | A copy that follows along | streaming replication | `streaming-replication` | live |

## Module 05 — When sessions collide

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 19 | Row locks live inside the row | row-level locks, xmax | `row-locks` | live |
| 20 | Why one ALTER TABLE froze everything | lock queue | `lock-queue` | live |
| 21 | What each isolation level really promises | isolation levels | `isolation-levels` | live |
| 22 | Deadlocks, step by step | deadlock detection | `deadlocks` | live |

## Module 06 — Growing big

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 23 | Splitting a table by date | partitioning, pruning | `partitioning` | live |
| 24 | Several workers, one query | parallel query | `parallel-query` | live |
| 25 | Why 1,000 connections hurt | processes, pooling | `connection-pooling` | live |
