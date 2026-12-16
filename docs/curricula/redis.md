# Curriculum: Redis inside

Drafted 2026-12-16 as the plan for course 03; no lessons written yet. Same rules as the other two courses: advanced
topics, plain language, a plain question or statement first and the technical term second. Every claim is checked
against the Redis Open Source documentation (redis.io/docs) or its source (`github.com/redis/redis`: `server.c`,
`object.c`, `t_zset.c`, `expire.c`, `evict.c`, `rdb.c`, `aof.c`, `replication.c`, `cluster.c`), and each lesson states
the versions it was checked against. The newest GA release when this plan was drafted is Redis 8.10 (July 2026); most
lessons hold from Redis 7.2 on. Where a lesson depends on a newer release (hash field expiry is 7.4+, the
`HSETEX` / `HGETEX` commands 8.0+, compact hashes 8.10+), it says so.

The reader uses Redis every day as a cache or a session store and has never looked at how it keeps a key.

The code panel shows shell commands (`redis-cli …`, `redis-cli --bigkeys`, `redis-benchmark`) unless a step sets its
own language. Every command runs against a default `redis-server` with no modules loaded.

The course is registered as planned in `src/courses/redis/` (`index.ts`, and `modules.ts` with every title below in
`Module.planned`). Lessons will be files in `src/courses/redis/<slug>.ts`; a `lessons.ts` will list the reading
order, and stage colours will come from a `kinds.ts`. When a lesson goes live, mark it here and remove its title
from `Module.planned`; when the first one does, set the course's `status` to `live`.

Status: `live` = published in `src/courses/redis/`, blank = not written yet.

## Module 01 — One thread, one big table

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 1 | Why one thread is fast enough | event loop, single-threaded commands, I/O threads | `event-loop` | |
| 2 | Every key lives in one hash table | keyspace, buckets, incremental rehashing | `keyspace-rehash` | |
| 3 | A string is not always a string | object encodings: `int`, `embstr`, `raw` | `string-encodings` | |
| 4 | What a pipeline saves | round trips, pipelining, RESP | `pipelining` | |

## Module 02 — Data types from the inside

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 5 | Small hashes are packed in one row | listpack, conversion to a hash table | `small-hashes` | |
| 6 | A list is a chain of small arrays | quicklist | `quicklist` | |
| 7 | How a sorted set ranks a million scores | skip list plus hash table | `sorted-sets` | |
| 8 | A set of numbers is stored as numbers | intset, listpack sets | `intsets` | |
| 9 | Counting a billion visitors in 12 KB | HyperLogLog | `hyperloglog` | |
| 10 | One big key blocks everyone | big keys, `UNLINK`, lazy free | `big-keys` | |

## Module 03 — Expiry and memory

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 11 | A key with a deadline | TTL, lazy and active expiry | `expiry` | |
| 12 | What happens when memory is full | `maxmemory`, eviction policies | `eviction-policies` | |
| 13 | Guessing which key is oldest | approximate LRU, sampling, LFU counters | `approximate-lru` | |
| 14 | Expiring one field of a hash | hash field expiration | `hash-field-expiry` | |
| 15 | Where the memory really goes | fragmentation, jemalloc, active defrag | `memory-fragmentation` | |

## Module 04 — Surviving a restart

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 16 | A snapshot taken by a copy of the process | RDB, `fork`, copy-on-write | `rdb-snapshots` | |
| 17 | A diary of every write | AOF, `appendfsync` | `append-only-file` | |
| 18 | Keeping the diary short | AOF rewrite, multi-part AOF | `aof-rewrite` | |
| 19 | What a crash can cost you | RDB vs AOF durability | `what-a-crash-costs` | |

## Module 05 — Several commands as one

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 20 | Many commands, no one in between | `MULTI` / `EXEC`, no rollback | `multi-exec` | |
| 21 | Change it only if nobody else did | `WATCH`, optimistic locking | `watch` | |
| 22 | Running logic next to the data | Lua scripts, functions | `scripts-functions` | |
| 23 | A lock that expires on its own | `SET NX PX`, fencing tokens, Redlock limits | `distributed-locks` | |

## Module 06 — Copies and failover

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 24 | How a replica catches up | replication, `PSYNC`, backlog | `replication` | |
| 25 | A replica can miss the last writes | asynchronous replication, `WAIT` | `replica-lag` | |
| 26 | Who promotes a new primary | Sentinel, quorum, failover | `sentinel-failover` | |

## Module 07 — Splitting data across nodes

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 27 | 16,384 slots and a hash of your key | Redis Cluster, CRC16, hash slots | `hash-slots` | |
| 28 | When a client asks the wrong node | `MOVED`, `ASK`, client slot maps | `moved-ask` | |
| 29 | Keys that must live together | hash tags, cross-slot errors | `hash-tags` | |
| 30 | Moving slots to a new node | resharding, `MIGRATE` | `resharding` | |

## Module 08 — Redis in an app

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 31 | A thousand requests miss the cache at once | cache-aside, cache stampede | `cache-stampede` | |
| 32 | Telling clients their copy is stale | client-side caching, `CLIENT TRACKING` | `client-side-caching` | |
| 33 | Pub/Sub forgets, a stream remembers | Pub/Sub vs Streams, consumer groups | `pubsub-vs-streams` | |
| 34 | Finding the command that stalls Redis | `SLOWLOG`, `LATENCY`, `INFO` | `slow-commands` | |

## What the stage draws

The stage needs these things, each a kind in `kinds.ts` with its own colour (both themes, ΔE ≥ 15 where two share a
lesson):

- **key** and **value**: a slot in the keyspace and what it holds; a value's encoding (listpack, hash table, skip
  list) changes its colour when Redis converts it.
- **bucket**: one entry in the keyspace hash table, for the rehashing lesson (two tables side by side).
- **expiry**: a key with a TTL; expired keys sink out when lazy or active expiry removes them.
- **client** and **command**: a client on its own floor, commands queued in front of the event loop.
- **node**, **replica**, **slot**: a primary, its copies, and the 16,384 slots drawn as ranges, not one block each.
- **snapshot** and **aof**: the RDB file and the AOF entries, on a disk floor behind the memory floor.

The messaging course's kinds (`message`, `producer`, `consumer`) already cover lesson 33; reuse them where the
meaning matches.

## Links to the other courses

- Lesson 17 (AOF) points to PostgreSQL's `wal` lesson: PostgreSQL logs a change before it makes it, Redis runs the
  command first and logs it after.
- Lesson 33 (Streams) points to the messaging course's log lessons (`partitions-offsets`, `consumer-groups`).
- Lesson 21 (`WATCH`) points to PostgreSQL's `update-writes-new-row` lesson, a different way to handle two writers.

## Open questions

- **Valkey.** Valkey forked from Redis 7.2.4 in 2024 and has since changed its hash table and threading. Either
  check every lesson against Valkey too and note where it differs, or state Redis only. This plan assumes Redis only.
- **Course id and URL.** This plan assumes `redis`, so lessons live at `/redis/<slug>/`.
- **Redis Stack types** (JSON, Search, vector sets, the 8.8 array type) are left out: the course covers the core
  server. They could become a later module.
