# Curriculum: Metrics, logs and traces

Drafted 2026-12-16 as the plan for course 05; no lessons written yet. Same rules as the other courses: advanced
topics, plain language, a plain question or statement first and the technical term second. Every claim is checked
against the Prometheus documentation or source (`github.com/prometheus/prometheus`), the OpenTelemetry
specification and documentation, and the W3C Trace Context recommendation where a lesson needs it. Each lesson
states the versions it was checked against. Prometheus 3.x is current when this plan was drafted; native histograms
are stable from Prometheus 3.8, and scraping them still has to be switched on (`scrape_native_histograms`).

The reader has dashboards and alerts at work, set up by someone else, and has never asked what a sample is or how
`rate()` gets its number.

The code panel shows shell commands (`curl localhost:9090/api/v1/query …`, `curl localhost:8080/metrics`,
`promtool …`) unless a step sets its own language. PromQL queries run against a local Prometheus with default
settings.

The course is registered as planned in `src/courses/observability/` (`index.ts`, and `modules.ts` with every title
below in `Module.planned`). Lessons will be files in `src/courses/observability/<slug>.ts`; a `lessons.ts` will list
the reading order, and stage colours will come from a `kinds.ts`. When a lesson goes live, mark it here and remove its
title from `Module.planned`; when the first one does, set the course's `status` to `live`.

Status: `live` = published in `src/courses/observability/`, blank = not written yet.

## Module 01 — What to measure

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 1 | Logs, metrics and traces answer different questions | the three signals | `three-signals` | |
| 2 | What a metric really is | time series, labels, samples | `time-series` | |
| 3 | A counter only goes up | counters, gauges | `counters-gauges` | |
| 4 | Too many labels sink the database | cardinality | `cardinality` | |

## Module 02 — Inside Prometheus

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 5 | Prometheus asks, the app answers | scraping, the exposition format | `scraping` | |
| 6 | Where the samples are stored | TSDB head block, WAL, compaction | `prometheus-tsdb` | |
| 7 | What rate() does when a process restarts | `rate()`, counter resets, extrapolation | `rate-and-resets` | |
| 8 | Saving a query ahead of time | recording rules | `recording-rules` | |

## Module 03 — Latency

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 9 | An average hides the slow requests | percentiles, tail latency | `averages-hide` | |
| 10 | Buckets instead of every request | histograms, `histogram_quantile` | `histograms` | |
| 11 | Histograms that choose their own buckets | native histograms | `native-histograms` | |
| 12 | You cannot average percentiles | aggregating quantiles, summaries vs histograms | `aggregating-percentiles` | |

## Module 04 — Logs

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 13 | A log line a machine can read | structured logs | `structured-logs` | |
| 14 | Finding one line in a billion | indexing labels vs indexing every word | `log-indexing` | |
| 15 | Logs cost more than you think | log volume, sampling, retention | `log-volume` | |

## Module 05 — Traces

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 16 | One request, many services | traces, spans | `spans` | |
| 17 | Passing the trace id along | context propagation, `traceparent` | `context-propagation` | |
| 18 | Keeping one trace in a hundred | head sampling vs tail sampling | `trace-sampling` | |
| 19 | From a slow point on a chart to its trace | exemplars | `exemplars` | |

## Module 06 — OpenTelemetry

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 20 | One API, many backends | OpenTelemetry API, SDK, exporters | `opentelemetry` | |
| 21 | A pipeline between the app and storage | OpenTelemetry Collector | `otel-collector` | |
| 22 | The same names everywhere | semantic conventions, resource attributes | `semantic-conventions` | |

## Module 07 — Alerts

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 23 | Alert on what users feel | alerting rules, `for` | `alerting-rules` | |
| 24 | One page, not a hundred | Alertmanager grouping, inhibition, silences | `alertmanager` | |
| 25 | How much failure is allowed | SLIs, SLOs, error budgets | `slos` | |
| 26 | Spending the budget too fast | burn-rate alerts | `burn-rate-alerts` | |

## Module 08 — Putting it together

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 27 | Four numbers for every service | RED and USE methods | `red-use` | |
| 28 | Where the CPU time went | continuous profiling, flame graphs | `profiling` | |
| 29 | When the monitoring itself goes quiet | meta-monitoring, `up`, `absent()` | `watching-the-watcher` | |

## What the stage draws

- **sample**: a value at a time, as a flat block on a time-axis floor; a series is a row of them.
- **series**: a row labelled with its label set; new label values add rows (the cardinality lesson grows the floor).
- **bucket**: histogram buckets as pillars whose height is the count.
- **span**: a span as a long flat block on a per-service floor, nested spans in front; `points` links show the parent.
- **block** and **wal**: the TSDB head, WAL segments and compacted blocks, for lesson 6.

## Links to the other courses

- Lesson 6 (TSDB) points to PostgreSQL's `wal` lesson: the same write-ahead idea.
- Lesson 17 (context propagation) points to the messaging course: a trace id rides in message headers too.
- The messaging course's `consumer-lag` and `broker-monitoring` lessons point here.

## Open questions

- **Course id and URL.** This plan assumes `observability`, so lessons live at `/observability/<slug>/`.
- **Log backend.** Lesson 14 compares a label-indexed store with a full-text index; it names no product unless a
  claim needs one, and then checks it against that product's docs.
