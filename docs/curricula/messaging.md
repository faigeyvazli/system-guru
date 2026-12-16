# Curriculum: Messages and events

Drafted 2026-12-16 as the plan for course 02; all 32 lessons written and published on 2026-12-16. Same rules as the PostgreSQL course: advanced
topics, plain language, a plain question or statement first and the technical term second. Every claim is checked
against the Apache Kafka or RabbitMQ documentation or source (other sources, such as the WHATWG HTML standard for
server-sent events or RFC 6455 for WebSockets, where a lesson needs them), and each lesson states the versions it
was checked against.

The code panel shows shell commands (`kafka-topics.sh`, `kafka-console-producer.sh`, `rabbitmqadmin`,
`rabbitmq-diagnostics`) unless a step sets its own language.

Lessons are files in `src/courses/messaging/<slug>.ts`; `src/courses/messaging/lessons.ts` lists the reading order
and picks up every file. Stage colours come from `src/courses/messaging/kinds.ts`.

Status: `live` = published in `src/courses/messaging/`, blank = not written yet.

## Module 01 — Why send a message

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 1 | Calling a service vs leaving it a message | synchronous calls, asynchronous messaging, brokers | `call-or-message` | live |
| 2 | A queue forgets, a log remembers | queue vs log, RabbitMQ queues vs Kafka topics | `queue-vs-log` | live |
| 3 | What "at least once" really promises | delivery semantics, acknowledgements, redelivery | `at-least-once` | live |

## Module 02 — Inside a queue

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 4 | How a message finds its queue | exchanges, bindings, routing keys (direct, topic, fanout) | `exchanges-bindings` | live |
| 5 | Why a consumer says "done" | consumer acknowledgements, prefetch | `acks-prefetch` | live |
| 6 | Where failed messages go | dead-letter exchanges, TTL, delivery limits | `dead-letters` | live |
| 7 | A queue that survives a lost node | quorum queues, Raft | `quorum-queues` | live |

## Module 03 — Inside a log

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 8 | A topic is a set of append-only files | partitions, offsets, segments | `partitions-offsets` | live |
| 9 | Sharing a topic between consumers | consumer groups, rebalancing, committed offsets | `consumer-groups` | live |
| 10 | Same key, same order | message keys, partitioners, per-partition order | `keys-ordering` | live |
| 11 | How long a log keeps messages | retention, log compaction | `retention-compaction` | live |
| 12 | When the broker says "written" | replication, in-sync replicas, `acks=all` | `replication-isr` | live |

## Module 04 — Delivery guarantees

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 13 | Sending twice without writing twice | idempotent producers, publisher confirms | `idempotent-producers` | live |
| 14 | Exactly once, inside Kafka | transactions, read_committed | `kafka-transactions` | live |
| 15 | Making the consumer safe to repeat | idempotency keys, deduplication | `idempotent-consumers` | live |
| 16 | Retrying without a storm | retries, backoff, jitter, retry topics | `retries-backoff` | live |
| 17 | One bad message stops the line | poison messages, parking | `poison-messages` | live |

## Module 05 — Events between services

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 18 | One event, many listeners | pub-sub, fan-out | `pub-sub` | live |
| 19 | Saving and publishing in one step | transactional outbox | `outbox` | live |
| 20 | Reading events from the database log | change data capture, logical decoding | `change-data-capture` | live |
| 21 | Changing an event without breaking readers | schemas, compatibility, schema registry | `event-schemas` | live |

## Module 06 — Coordinating work

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 22 | Who decides what happens next | choreography vs orchestration | `choreography-orchestration` | live |
| 23 | Undoing half a business transaction | sagas, compensating actions | `sagas` | live |
| 24 | An orchestrator that survives a crash | durable workflow state, timers, timeouts | `durable-orchestrator` | live |

## Module 07 — Real-time to the browser

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 25 | Asking again and again | polling, long polling | `polling` | live |
| 26 | A response that never ends | server-sent events | `server-sent-events` | live |
| 27 | Both directions on one connection | WebSockets | `websockets` | live |
| 28 | One topic, ten thousand browsers | fan-out to connections, presence | `fan-out-to-browsers` | live |

## Module 08 — Running it

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 29 | How far behind is the consumer | consumer lag | `consumer-lag` | live |
| 30 | When consumers cannot keep up | backpressure, flow control | `backpressure` | live |
| 31 | Adding partitions to a busy topic | repartitioning, key movement | `adding-partitions` | live |
| 32 | What to watch on a broker | metrics, alarms, monitoring | `broker-monitoring` | live |
