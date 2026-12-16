import type { Module } from '../types';

/** The 8 modules from docs/curricula/observability.md, in reading order, with the lessons not written yet. */
export const modules: Module[] = [
  {
    id: 'signals',
    number: '01',
    title: 'What to measure',
    blurb: 'Logs, metrics and traces, what a time series is, counters and gauges, and label cardinality.',
    planned: [
      'Logs, metrics and traces answer different questions',
      'What a metric really is',
      'A counter only goes up',
      'Too many labels sink the database',
    ],
  },
  {
    id: 'prometheus',
    number: '02',
    title: 'Inside Prometheus',
    blurb: 'Scraping, how Prometheus stores samples, what rate() computes, and recording rules.',
    planned: [
      'Prometheus asks, the app answers',
      'Where the samples are stored',
      'What rate() does when a process restarts',
      'Saving a query ahead of time',
    ],
  },
  {
    id: 'latency',
    number: '03',
    title: 'Latency',
    blurb: 'Percentiles, histograms, native histograms, and why percentiles do not add up.',
    planned: [
      'An average hides the slow requests',
      'Buckets instead of every request',
      'Histograms that choose their own buckets',
      'You cannot average percentiles',
    ],
  },
  {
    id: 'logs',
    number: '04',
    title: 'Logs',
    blurb: 'Structured logs, how log stores find a line, and what log volume costs.',
    planned: ['A log line a machine can read', 'Finding one line in a billion', 'Logs cost more than you think'],
  },
  {
    id: 'traces',
    number: '05',
    title: 'Traces',
    blurb: 'Spans, passing the trace id between services, sampling, and exemplars.',
    planned: [
      'One request, many services',
      'Passing the trace id along',
      'Keeping one trace in a hundred',
      'From a slow point on a chart to its trace',
    ],
  },
  {
    id: 'opentelemetry',
    number: '06',
    title: 'OpenTelemetry',
    blurb: 'The OpenTelemetry API and SDK, the Collector, and semantic conventions.',
    planned: ['One API, many backends', 'A pipeline between the app and storage', 'The same names everywhere'],
  },
  {
    id: 'alerts',
    number: '07',
    title: 'Alerts',
    blurb: 'Alerting rules, Alertmanager, SLOs, error budgets and burn-rate alerts.',
    planned: [
      'Alert on what users feel',
      'One page, not a hundred',
      'How much failure is allowed',
      'Spending the budget too fast',
    ],
  },
  {
    id: 'together',
    number: '08',
    title: 'Putting it together',
    blurb: 'RED and USE, continuous profiling, and noticing when monitoring stops.',
    planned: ['Four numbers for every service', 'Where the CPU time went', 'When the monitoring itself goes quiet'],
  },
];
