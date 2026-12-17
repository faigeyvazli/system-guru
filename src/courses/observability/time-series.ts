import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: three time series of a local Prometheus that scrapes itself, one floor each, back to front: the request
 * counter for handler="/metrics", the same counter for handler="/api/v1/query", and the `up` series Prometheus
 * writes for its target. On every floor tiles 1–2 hold the series' identity (its name and labels, one wide block),
 * tiles 3–8 hold one sample per scrape, 15 s apart; the front floor's column labels give the scrape times. Prometheus
 * stands behind as a pillar. Sample values are examples.
 */

const METRICS_Y = 0;
const QUERY_Y = 2.5;
const UP_Y = 5;
const TIMES = ['', '', '0s', '15s', '30s', '45s', '60s', '75s'];

type Series = 'met' | 'qry' | 'up';
const FLOOR_Y: Record<Series, number> = { met: METRICS_Y, qry: QUERY_Y, up: UP_Y };
const NAME: Record<Series, string> = { met: 'requests', qry: 'requests', up: 'up' };
const VALUES: Record<Series, string[]> = {
  met: ['8', '9', '10', '11', '12', '13'],
  qry: ['2', '2', '3', '3', '3', '4'],
  up: ['1', '1', '1', '1', '1', '1'],
};

const prom = (focus = false): Block => pillar('prom', 3.6, -1.9, 'Prometheus', { kind: O.component, h: 1.3, focus });

/** The series' identity: its name and label set, across tiles 1–2 of its floor. */
const ident = (s: Series, focus = false): Block => ({
  id: `id-${s}`,
  x: 0.14,
  y: FLOOR_Y[s] + 0.14,
  w: 1.72,
  d: 0.72,
  h: 0.6,
  kind: O.series,
  label: NAME[s],
  focus,
});

/** The first `n` samples of a series, on tiles 3 onwards; `focus` lists sample numbers (1-based). */
const samples = (s: Series, n: number, focus: number[] = []): Block[] =>
  VALUES[s]
    .slice(0, n)
    .map((v, i) => tup(`${s}-${i + 1}`, i + 3, O.value, v, { y0: FLOOR_Y[s], focus: focus.includes(i + 1) }));

const LABELS: Record<Series, string> = {
  met: 'handler="/metrics"',
  qry: 'handler="/api/v1/query"',
  up: 'job="prometheus"',
};
const FULL: Record<Series, string> = { met: '…_requests_total', qry: '…_requests_total', up: 'up' };
const TIME = ['0 s', '15 s', '30 s', '45 s', '60 s', '75 s'];

/** One inspector row: a series with its first `n` samples. */
const seriesRow = (s: Series, n: number, state: InspectorRow['state'], label: string): InspectorRow =>
  row([FULL[s], LABELS[s], n === 0 ? '—' : `${VALUES[s][n - 1]} at ${TIME[n - 1]}`], state, label);

const scrape: Link = { id: 'scrape', from: 'prom', to: 'id-met', kind: 'points' };

export const lesson: Lesson = {
  slug: 'time-series',
  module: 'signals',
  title: 'What a metric really is',
  summary:
    'Read the page of text Prometheus scrapes, see how a name and a set of labels make one time series, and watch each scrape add a sample: a timestamp and a number. Then ask for one sample per series, or a window of them.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['Logs, metrics and traces answer different questions'],
  scene: {
    floors: [
      { x: 0, y: METRICS_Y, cols: 8, rows: 1, numbers: false, label: 'handler="/metrics"' },
      { x: 0, y: QUERY_Y, cols: 8, rows: 1, numbers: false, label: 'handler="/api/v1/query"' },
      { x: 0, y: UP_Y, cols: 8, rows: 1, label: 'job="prometheus"', colLabels: TIMES },
    ],
    legend: legend(['component', 'Prometheus'], ['series', 'name + labels'], ['value', 'sample']),
    inspector: {
      title: 'Time series',
      hint: 'the label that tells each series apart; sample values are examples',
      columns: ['name', 'labels', 'latest sample'],
    },
    steps: [
      {
        title: 'Prometheus scrapes a page',
        body: `<p>Prometheus does not wait for programs to send it numbers. Every few seconds it fetches a plain text page over HTTP, usually at <code>/metrics</code>, from each program it watches. One fetch is called a <em>scrape</em>.</p>
<p>Start the lab from lesson 1: a Prometheus in Docker whose default configuration scrapes Prometheus itself. Its own page is a long list, one number per line, and it is the data for every step below.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
curl -s localhost:9090/metrics | wc -l`,
        blocks: [prom(true)],
        rows: [],
      },
      {
        title: 'One line, one number',
        body: `<p>The page follows the <em>exposition format</em>: each line is a metric name, optional labels in braces, and a value, as in <code>name{key="value"} 42</code>. A label is a key and value pair that says which one of many. A line may end with a timestamp in milliseconds since 1970; Prometheus's own page leaves it out, so the scrape time is used.</p>
<p>Two comment lines come first. <code># HELP</code> describes the metric in a sentence, and <code># TYPE</code> names its kind, such as <code>counter</code> or <code>gauge</code>.</p>`,
        code: `curl -s localhost:9090/metrics | grep -A3 '^# HELP prometheus_http_requests_total'
# # HELP prometheus_http_requests_total Counter of HTTP requests.
# # TYPE prometheus_http_requests_total counter
# prometheus_http_requests_total{code="200",handler="/"} 0   (for example)`,
        blocks: [prom(true), ident('met'), ident('qry')],
        links: [scrape],
        rows: [seriesRow('met', 0, 'new', 'read'), seriesRow('qry', 0, 'new', 'read')],
      },
      {
        title: 'Name and labels make a series',
        body: `<p>Prometheus keeps each distinct combination of a metric name and its labels apart. Each one is a <em>time series</em>: a list of numbers over time with one fixed identity.</p>
<p>The request counter comes with a <code>handler</code> label, so the requests to <code>/metrics</code> and those to <code>/api/v1/query</code> are two series, kept and queried separately. Change any label's value, or add a label, and Prometheus starts a new series.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_http_requests_total{handler=~"/metrics|/api/v1/query"}'
# two series, one per handler, as long as every answer was a 200`,
        blocks: [prom(), ident('met', true), ident('qry', true)],
        rows: [seriesRow('met', 0, 'key', 'series'), seriesRow('qry', 0, 'key', 'series')],
      },
      {
        title: 'The name is a label too',
        body: `<p>Inside Prometheus the metric name is one more label, called <code>__name__</code>. Labels that start with two underscores are reserved for Prometheus itself. So a series is fully described by its set of labels, and the name is just the label everybody writes first.</p>
<p>That is why these two selectors mean the same: <code>up</code> and <code>{__name__="up"}</code>. The second form lets you match names with a regular expression, for example every metric that starts with <code>prometheus_http</code>.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=count({__name__=~"prometheus_http_.*"})'
# one number: how many series have a name starting with prometheus_http_`,
        blocks: [prom(), ident('met', true), ident('qry', true)],
        rows: [seriesRow('met', 0, 'key', 'series'), seriesRow('qry', 0, 'key', 'series')],
      },
      {
        title: 'Every scrape adds a sample',
        body: `<p>At each scrape Prometheus appends one <em>sample</em> to every series on the page: a timestamp in milliseconds and a 64-bit floating-point value. The lab's configuration scrapes every 15 seconds; with no setting at all, the default is one minute.</p>
<p>Six scrapes later each series holds six samples. The <code>/metrics</code> counter climbs by one per scrape, because each scrape is itself a request to <code>/metrics</code>.</p>`,
        code: `docker exec prom grep scrape_interval /etc/prometheus/prometheus.yml
#   scrape_interval: 15s # Set the scrape interval to every 15 seconds. Default is every 1 minute.`,
        ask: {
          kind: 'pick',
          prompt:
            "Prometheus scrapes itself every 15 seconds. Which series' counter climbs by exactly one at every scrape?",
          answer: 'id-met',
          explain:
            'Each scrape is itself an HTTP request to <code>/metrics</code>, so that series counts one more at every scrape.',
        },
        blocks: [prom(), ident('met'), ident('qry'), ...samples('met', 6, [6]), ...samples('qry', 6, [6])],
        links: [scrape],
        rows: [seriesRow('met', 6, 'live', 'stored'), seriesRow('qry', 6, 'live', 'stored')],
      },
      {
        title: 'Prometheus adds up per target',
        body: `<p>A <em>target</em> is one address Prometheus scrapes, here <code>localhost:9090</code>. Prometheus adds the labels <code>job</code> and <code>instance</code> to every series from it, and writes a series of its own: <code>up</code>, 1 when the scrape worked and 0 when it failed.</p>
<p>No program exposes <code>up</code>; Prometheus records it even when the target is down, which is why it is the usual first check. The lab's configuration also adds <code>app="prometheus"</code>.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up'
# "metric":{"__name__":"up","app":"prometheus","instance":"localhost:9090","job":"prometheus"},
# "value":[1765900000.123,"1"]   (time for example)`,
        blocks: [
          prom(),
          ident('met'),
          ident('qry'),
          ident('up', true),
          ...samples('met', 6),
          ...samples('qry', 6),
          ...samples('up', 6, [6]),
        ],
        rows: [
          seriesRow('met', 6, 'live', 'stored'),
          seriesRow('qry', 6, 'live', 'stored'),
          seriesRow('up', 6, 'new', 'added'),
        ],
      },
      {
        title: 'An instant vector: one each',
        body: `<p>A query names series with a selector such as <code>prometheus_http_requests_total</code>. Asked for one moment, Prometheus returns an <em>instant vector</em>: for each matching series, its latest sample at or before that moment, looking back at most 5 minutes by default.</p>
<p>Here that is <code>13</code> for <code>/metrics</code> and <code>4</code> for <code>/api/v1/query</code>. The API names this result type <code>vector</code> and prints times in seconds with a fraction, though Prometheus stores milliseconds.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_http_requests_total{handler="/metrics"}'
# "resultType":"vector" … "value":[<time in seconds>,"13"]   (for example)`,
        blocks: [
          prom(),
          ident('met'),
          ident('qry'),
          ident('up'),
          ...samples('met', 6, [6]),
          ...samples('qry', 6, [6]),
          ...samples('up', 6),
        ],
        rows: [
          seriesRow('met', 6, 'new', 'returned'),
          seriesRow('qry', 6, 'new', 'returned'),
          seriesRow('up', 6, 'live', 'stored'),
        ],
      },
      {
        title: 'A range vector: a window',
        body: `<p>Add a duration in square brackets and the query returns a <em>range vector</em>: every sample of each series inside that window. <code>up[1m]</code> asks for the last minute of <code>up</code>.</p>
<p>With a sample every 15 seconds that is usually four samples. Since Prometheus 3 the window leaves out a sample that falls exactly on its start. The API calls this result type <code>matrix</code>. Functions such as <code>rate()</code> take a range vector and turn each window into one number.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up[1m]'
# "resultType":"matrix" … "values":[[…,"1"],[…,"1"],[…,"1"],[…,"1"]]`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>up[1m]</code> adds a duration in square brackets. What does it return for the <code>up</code> series?',
          options: ['Every sample of the last minute', 'Only the latest sample', 'The average of the last minute'],
          answer: 0,
          explain:
            'A duration in square brackets makes a range vector: every sample of the series inside the window, usually four at one scrape per 15 seconds.',
        },
        blocks: [
          prom(),
          ident('met'),
          ident('qry'),
          ident('up'),
          ...samples('met', 6),
          ...samples('qry', 6),
          ...samples('up', 6, [3, 4, 5, 6]),
        ],
        rows: [
          seriesRow('met', 6, 'live', 'stored'),
          seriesRow('qry', 6, 'live', 'stored'),
          row(['up', LABELS.up, '4 samples'], 'new', 'returned'),
        ],
      },
      {
        title: 'Prometheus counts its series',
        body: `<p>The cost of a metric is set less by its samples than by its series. Each series keeps its identity, its labels and its recent samples in memory. Prometheus reports how many it holds in a gauge of its own, <code>prometheus_tsdb_head_series</code>.</p>
<p>In the lab every series comes from one target, and the count stays steady. Each new label value on a busy metric adds series, and the lesson after next shows how that number gets out of hand.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=prometheus_tsdb_head_series'
# one number: the series Prometheus holds in memory now`,
        blocks: [
          prom(true),
          ident('met', true),
          ident('qry', true),
          ident('up', true),
          ...samples('met', 6),
          ...samples('qry', 6),
          ...samples('up', 6),
        ],
        rows: [
          seriesRow('met', 6, 'key', 'series'),
          seriesRow('qry', 6, 'key', 'series'),
          seriesRow('up', 6, 'key', 'series'),
        ],
      },
    ],
  },
  takeaways: [
    'Prometheus scrapes a text page; each line is a metric name, labels in braces, a value and an optional timestamp in milliseconds.',
    'A time series is one metric name plus one set of labels; the name is itself the label __name__, and any new label value starts a new series.',
    'A sample is a millisecond timestamp and a 64-bit float. The default configuration scrapes every 15 s; with no setting the interval is 1 minute.',
    'Prometheus writes up (1 or 0) for every target; an instant vector holds one sample per series, a range vector such as up[1m] a window of them.',
  ],
  further: [
    { label: 'Prometheus: data model', href: 'https://prometheus.io/docs/concepts/data_model/' },
    { label: 'Prometheus: exposition formats', href: 'https://prometheus.io/docs/instrumenting/exposition_formats/' },
    { label: 'Prometheus: jobs, instances and up', href: 'https://prometheus.io/docs/concepts/jobs_instances/' },
    { label: 'Prometheus: querying basics', href: 'https://prometheus.io/docs/prometheus/latest/querying/basics/' },
  ],
};
