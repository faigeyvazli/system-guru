import type { Module } from '../types';

/** The 8 modules from docs/curricula/observability.md, in reading order. */
export const modules: Module[] = [
  {
    id: 'signals',
    number: '01',
    title: 'What to measure',
    blurb: 'Logs, metrics and traces, what a time series is, counters and gauges, and label cardinality.',
  },
  {
    id: 'prometheus',
    number: '02',
    title: 'Inside Prometheus',
    blurb: 'Scraping, how Prometheus stores samples, what rate() computes, and recording rules.',
  },
  {
    id: 'latency',
    number: '03',
    title: 'Latency',
    blurb: 'Percentiles, histograms, native histograms, and why percentiles do not add up.',
  },
  {
    id: 'logs',
    number: '04',
    title: 'Logs',
    blurb: 'Structured logs, how log stores find a line, and what log volume costs.',
  },
  {
    id: 'traces',
    number: '05',
    title: 'Traces',
    blurb: 'Spans, passing the trace id between services, sampling, and exemplars.',
  },
  {
    id: 'opentelemetry',
    number: '06',
    title: 'OpenTelemetry',
    blurb: 'The OpenTelemetry API and SDK, the Collector, and semantic conventions.',
  },
  {
    id: 'alerts',
    number: '07',
    title: 'Alerts',
    blurb: 'Alerting rules, Alertmanager, SLOs, error budgets and burn-rate alerts.',
  },
  {
    id: 'together',
    number: '08',
    title: 'Putting it together',
    blurb: 'RED and USE, continuous profiling, and noticing when monitoring stops.',
  },
];
