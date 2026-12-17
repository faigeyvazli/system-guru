import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: two series of the lab Prometheus on a shared time axis, one sample per 15 s scrape (columns). Back floor:
 * the counter prometheus_http_requests_total{handler="/metrics"}, which grows by one per scrape. Front floor: the
 * gauge go_goroutines. A block's height follows its value, so the counter climbs like a staircase and the gauge
 * wanders. In step 5 Prometheus restarts: column 5 has no scrape (a flat marker) and the counter starts again from 0.
 * Ids: c1..c8 counter samples, g1..g8 gauge samples, gap-c / gap-g the missing scrape. Values are examples.
 */

const COUNTER_Y = 0;
const GAUGE_Y = 3;
const TIMES = ['0s', '15s', '30s', '45s', '60s', '75s', '90s', '105s'];

/** Counter values by column; column 5 is the restart, with no sample. */
const COUNTER = ['40', '41', '42', '43', '', '0', '1', '2'];
const GAUGE = ['38', '41', '36', '40', '', '31', '35', '33'];

const prom = (focus = false): Block => pillar('prom', 3.6, -1.9, 'Prometheus', { kind: O.component, h: 1.3, focus });

const sample = (id: string, col: number, y0: number, v: string, h: number, focus: boolean): Block => ({
  ...tup(id, col, O.value, v, { y0, focus }),
  h,
});

/** Counter samples in the given columns (1-based); height grows with the value. */
const counter = (cols: number[], focus: number[] = []): Block[] =>
  cols.map((c) => {
    const v = Number(COUNTER[c - 1]);
    return sample(`c${c}`, c, COUNTER_Y, COUNTER[c - 1], 0.12 + v * 0.018, focus.includes(c));
  });

/** Gauge samples in the given columns; height follows the value between 25 and 45. */
const gauge = (cols: number[], focus: number[] = []): Block[] =>
  cols.map((c) => {
    const v = Number(GAUGE[c - 1]);
    return sample(`g${c}`, c, GAUGE_Y, GAUGE[c - 1], 0.2 + ((v - 25) / 20) * 0.7, focus.includes(c));
  });

/** The scrape that did not happen while Prometheus restarted. */
const gap = (floor: 'c' | 'g', focus = false): Block => {
  const { label: _none, ...flat } = tup(`gap-${floor}`, 5, O.marker, '', {
    y0: floor === 'c' ? COUNTER_Y : GAUGE_Y,
    focus,
  });
  return { ...flat, h: 0.08 };
};

const BEFORE = [1, 2, 3, 4];
const ALL = [1, 2, 3, 4, 6, 7, 8];

const typeRows: InspectorRow[] = [
  row(['# TYPE …requests_total', 'counter', 'only goes up'], 'neutral', 'type'),
  row(['# TYPE go_goroutines', 'gauge', 'up and down'], 'neutral', 'type'),
];
const raw = (value: string, means: string, state: InspectorRow['state'], label: string) =>
  row(['…requests_total', value, means], state, label);

export const lesson: Lesson = {
  slug: 'counters-gauges',
  module: 'signals',
  title: 'A counter only goes up',
  summary:
    'Watch two of Prometheus’s own metrics side by side: a request count that only climbs and starts from zero after a restart, and a goroutine count that rises and falls. These are counters and gauges, and each needs its own functions.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['What a metric really is'],
  scene: {
    floors: [
      { x: 0, y: COUNTER_Y, cols: 8, rows: 1, numbers: false, label: 'counter · requests to /metrics' },
      { x: 0, y: GAUGE_Y, cols: 8, rows: 1, label: 'gauge · go_goroutines', colLabels: TIMES },
    ],
    legend: legend(['component', 'Prometheus'], ['value', 'sample'], ['marker', 'no scrape']),
    inspector: {
      title: 'Counter and gauge',
      hint: 'what each line or query returns; values are examples',
      columns: ['metric or query', 'result', 'reads as'],
    },
    steps: [
      {
        title: 'Every metric declares a type',
        body: `<p>On a <code>/metrics</code> page, the <code># TYPE</code> line before a metric names its <em>metric type</em>: <code>counter</code>, <code>gauge</code>, <code>histogram</code>, <code>summary</code> or <code>untyped</code>. Prometheus itself stores counters and gauges alike, as plain numbers over time.</p>
<p>The type tells you how to read the numbers. This lesson follows two metrics of the lab Prometheus: the requests answered on <code>/metrics</code>, a counter, and <code>go_goroutines</code>, a gauge.</p>`,
        code: `curl -s localhost:9090/metrics | grep -E '^# TYPE (go_goroutines|prometheus_http_requests_total) '
# # TYPE go_goroutines gauge
# # TYPE prometheus_http_requests_total counter`,
        blocks: [prom(true)],
        rows: typeRows,
      },
      {
        title: 'A counter counts since start',
        body: `<p>A <em>counter</em> is a number that only goes up, or goes back to zero when the process restarts. It counts things that happened: requests served, bytes sent, errors. Prometheus never sees each event, only the running total at each scrape.</p>
<p>By convention its name ends in <code>_total</code>. Each scrape of <code>/metrics</code> is itself a request, so this counter climbs by one every 15 seconds: 40, 41, 42, 43.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_http_requests_total{handler="/metrics"}'
# "value":[…,"43"]   (for example)`,
        blocks: [prom(), ...counter(BEFORE, [4])],
        rows: [raw('43', 'requests since start', 'live', 'raw')],
      },
      {
        title: 'The raw total says little',
        body: `<p>The value 43 depends on when the process started. Two servers with the same traffic show different totals if one ran longer. What you want is how much the counter grew in a window, and <code>increase()</code> gives that.</p>
<p><code>increase(…[1m])</code> takes the samples of the last minute, here 40 to 43, and extends the growth it sees between the first and last sample to the whole minute. The answer is about 4 requests, and it need not be a whole number.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=increase(prometheus_http_requests_total{handler="/metrics"}[1m])'
# about 4: one request per 15 s scrape`,
        blocks: [prom(), ...counter(BEFORE, BEFORE)],
        rows: [
          raw('43', 'requests since start', 'live', 'raw'),
          row(['increase(…[1m])', 'about 4', 'in the last minute'], 'new', 'query'),
        ],
      },
      {
        title: 'rate() gives a per-second speed',
        body: `<p><code>rate()</code> does the same over a window and divides by its length in seconds. It answers "how fast is this counter growing", which is what most graphs and alerts on counters show.</p>
<p>Four requests a minute is about 0.067 per second. Both functions work only on a range vector, such as <code>[1m]</code> or <code>[5m]</code>, because one sample alone cannot show growth.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=rate(prometheus_http_requests_total{handler="/metrics"}[1m])'
# about 0.067 = 4 requests / 60 seconds`,
        blocks: [prom(), ...counter(BEFORE, BEFORE)],
        rows: [
          raw('43', 'requests since start', 'live', 'raw'),
          row(['increase(…[1m])', 'about 4', 'in the last minute'], 'neutral', 'query'),
          row(['rate(…[1m])', 'about 0.067', 'per second'], 'new', 'query'),
        ],
      },
      {
        title: 'A restart starts from zero',
        body: `<p>A counter lives in the process's memory. Restart Prometheus and the counter starts again from 0. The drop from 43 to 0 is called a <em>counter reset</em>.</p>
<p>While the process is down there is no scrape, so at least one 15-second slot has no sample. The stored history stays on disk; only the live count starts over: 0, 1, 2.</p>`,
        code: `docker restart prom
curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_http_requests_total{handler="/metrics"}'
# a small number again`,
        blocks: [prom(true), ...counter(ALL, [6]), gap('c', true)],
        rows: [raw('2', 'since the restart', 'expiring', 'reset')],
      },
      {
        title: 'rate() across the restart',
        body: `<p><code>rate()</code> and <code>increase()</code> treat any drop in a counter as a reset. They assume the counter restarted from zero, count the value after the drop as new growth, and carry on. So the rate stays positive across the restart.</p>
<p><code>resets()</code> counts those drops in a window. One rule follows: apply <code>rate()</code> first and <code>sum()</code> after. Summing first mixes series together, and a reset in one of them is misread as a reset of the whole sum.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=resets(prometheus_http_requests_total{handler="/metrics"}[5m])'
# 1`,
        ask: {
          kind: 'choose',
          prompt:
            'The counter dropped from 43 to 0 at the restart. What does <code>rate(…[5m])</code> return while that drop is in its window?',
          options: [
            'A positive speed: the drop is read as a reset',
            'A negative speed for the drop',
            'Nothing until the drop leaves the window',
          ],
          answer: 0,
          explain:
            '<code>rate()</code> and <code>increase()</code> read any drop as a counter reset and count the value after it as new growth, so the speed stays positive.',
        },
        blocks: [prom(), ...counter(ALL, [4, 6]), gap('c')],
        rows: [
          raw('2', 'since the restart', 'expiring', 'reset'),
          row(['resets(…[5m])', '1', 'one drop seen'], 'new', 'query'),
          row(['rate(…[5m])', 'above 0', 'reset repaired'], 'live', 'query'),
        ],
      },
      {
        title: 'A gauge goes up and down',
        body: `<p>A <em>gauge</em> is a number that can move both ways: a reading of the present, not a count of the past. Memory in use is a gauge (<code>process_resident_memory_bytes</code>), and so is <code>go_goroutines</code>, the number of goroutines, Go's lightweight threads, that exist right now.</p>
<p>Its raw value already means something: 33 goroutines at this moment. A gauge has no <code>_total</code> suffix and no resets; it simply reads a different number at each scrape.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=go_goroutines'
# "value":[…,"33"]   (for example)`,
        blocks: [prom(), ...counter(ALL), gap('c'), ...gauge(ALL, [8]), gap('g')],
        rows: [
          raw('2', 'since the restart', 'neutral', 'raw'),
          row(['go_goroutines', '33', 'goroutines now'], 'new', 'raw'),
        ],
      },
      {
        title: 'Never rate() a gauge',
        body: `<p><code>rate()</code> would read every fall of a gauge as a counter reset and add the new value as growth. The gauge here falls three times, so the result would be nonsense.</p>
<p>Read a gauge as it is, or summarise a window with the <code>_over_time</code> functions: <code>max_over_time()</code>, <code>avg_over_time()</code>, <code>min_over_time()</code>. For its trend, <code>deriv()</code> fits a line through the samples and returns its slope per second.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=max_over_time(go_goroutines[5m])'
# 41: the highest reading in the window   (for example)`,
        ask: {
          kind: 'pick',
          prompt:
            'Prometheus restarted at 60 s. Which sample does <code>max_over_time(go_goroutines[5m])</code> return at 105 s?',
          answer: 'g2',
          explain:
            "The restart kept the series' labels, so the 5-minute window still holds the samples from before it, and the highest is 41 at 15 s.",
        },
        blocks: [prom(), ...counter(ALL), gap('c'), ...gauge(ALL, [2]), gap('g')],
        rows: [
          row(['go_goroutines', '33', 'goroutines now'], 'live', 'raw'),
          row(['max_over_time(…[5m])', '41', 'highest in 5 min'], 'new', 'query'),
          row(['rate(go_goroutines[5m])', 'meaningless', 'falls read as resets'], 'dead', 'wrong'),
        ],
      },
      {
        title: 'Histograms and summaries come later',
        body: `<p>The other two types are built from counters. A <em>histogram</em> counts observations, such as request durations, into buckets: one counter per bucket, plus a count and a sum. A summary keeps a count and a sum too, and adds quantiles the process works out itself.</p>
<p>Prometheus has one of each on its own page. The latency lessons take them apart; for now, read their counters with <code>rate()</code> like any other.</p>`,
        code: `curl -s localhost:9090/metrics | grep -E '^# TYPE .* (histogram|summary)$' | head -3
# # TYPE go_gc_duration_seconds summary   (for example)`,
        blocks: [prom(true), ...counter(ALL), gap('c'), ...gauge(ALL), gap('g')],
        rows: [
          row(['# TYPE …request_duration_seconds', 'histogram', 'a counter per bucket'], 'neutral', 'type'),
          row(['# TYPE go_gc_duration_seconds', 'summary', 'count, sum, quantiles'], 'neutral', 'type'),
        ],
      },
    ],
  },
  takeaways: [
    'The # TYPE line names a metric type; Prometheus stores counters and gauges alike as floats, so you must know which you are reading.',
    'A counter only goes up and resets to zero on restart; its name ends in _total. Read it with rate() or increase() over a range, never raw.',
    'rate() and increase() treat any drop as a reset and repair it; take rate() first, then sum().',
    'A gauge goes up and down; read it raw or with the _over_time functions and deriv(), never with rate().',
  ],
  further: [
    { label: 'Prometheus: metric types', href: 'https://prometheus.io/docs/concepts/metric_types/' },
    { label: 'Prometheus: query functions', href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/' },
    { label: 'Prometheus: metric and label naming', href: 'https://prometheus.io/docs/practices/naming/' },
  ],
};
