import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: a classic histogram as a one-column floor running back to front: seven cumulative buckets, le = 0.05 … 2.5 s
 * and +Inf, one per row (bounds on the right face). A bucket is a block whose height is its count (0.09 per request,
 * so ten stay under 1 unit and every count prints flat on its own top face; upright labels would land on the next
 * bucket). The ten requests from the last lesson stand in a second column to the right, in arrival order. Steps count one request, then all ten, then read quantiles back out.
 */

const REQ_X = 3.5;

/** Durations in ms, in arrival order: the same ten requests as "An average hides the slow requests". */
const MS = [50, 45, 60, 50, 1630, 40, 55, 50, 70, 50];
const LE = [0.05, 0.1, 0.25, 0.5, 1, 2.5, Infinity];
const LE_LABEL = ['.05', '.1', '.25', '.5', '1', '2.5', '+Inf'];

/** Cumulative count of each bucket after the first `n` requests. All ten: 6 9 9 9 9 10 10. */
const counts = (n: number) => LE.map((le) => MS.slice(0, n).filter((ms) => ms / 1000 <= le).length);

const buckets = (n: number, focus: number[] = []): Block[] =>
  counts(n).map((c, i) => ({
    id: `b${i}`,
    x: 0.14,
    y: i + 0.14,
    h: Math.max(0.08, c * 0.09),
    kind: O.bucket,
    label: String(c),
    focus: focus.includes(i),
  }));

/** The ten requests, in arrival order; `focus` lists tiles (1..10) to pulse. */
const requests = (focus: number[] = []): Block[] =>
  MS.map((ms, i) => ({
    id: `r${i + 1}`,
    x: REQ_X + 0.14,
    y: i + 0.14,
    kind: O.value,
    label: ms >= 1000 ? '1630' : String(ms),
    focus: focus.includes(i + 1),
  }));

const bucketRows = (n: number, focus: number[] = []): InspectorRow[] =>
  counts(n).map((c, i) =>
    row(
      ['_bucket', LE_LABEL[i]!.replace(/^\./, '0.'), String(c)],
      focus.includes(i) ? 'new' : 'frozen',
      focus.includes(i) ? 'this step' : 'bucket',
    ),
  );
const totals = (focus = false): InspectorRow[] => [
  row(['_sum', '—', '2.1'], focus ? 'new' : 'neutral', focus ? 'this step' : 'total'),
  row(['_count', '—', '10'], focus ? 'new' : 'neutral', focus ? 'this step' : 'total'),
];

const Q = `histogram_quantile(0.9, sum by (le) (
    rate(prometheus_http_request_duration_seconds_bucket{handler="/metrics"}[5m])))`;

export const lesson: Lesson = {
  slug: 'histograms',
  module: 'latency',
  title: 'Buckets instead of every request',
  summary:
    'Count ten requests into seven buckets, see why each bucket holds everything below it, and read a percentile back out with histogram_quantile, guess included. This is the classic Prometheus histogram.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['An average hides the slow requests', 'What rate() does when a process restarts'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 1, rows: 7, colLabels: ['le'], rowLabels: LE_LABEL },
      { x: REQ_X, y: 0, cols: 1, rows: 10, numbers: false, label: 'ms' },
    ],
    legend: legend(['value', 'request'], ['bucket', 'bucket count']),
    inspector: {
      title: 'One histogram',
      hint: 'the series a classic histogram exposes',
      columns: ['series', 'le', 'value'],
    },
    steps: [
      {
        title: 'Every request is too much',
        body: `<p>The last lesson worked out percentiles from every duration. A busy service cannot keep that: at 1,000 requests a second it would store 86.4 million durations a day, for one endpoint.</p>
<p>A <em>histogram</em> keeps a handful of counters instead, one per range of durations, and adds 1 to the right ones as each request ends. Prometheus times its own HTTP requests with a histogram, so a local Prometheus has one to read. From 3.14 the Docker image stores that metric only in the newer native form, so restart it with this config, which keeps the classic buckets as well.</p>`,
        code: `cat > prom.yml <<'EOF'
global:
  scrape_interval: 15s
scrape_configs:
  - job_name: prometheus
    scrape_native_histograms: true
    always_scrape_classic_histograms: true
    static_configs:
      - targets: ['localhost:9090']
EOF
docker rm -f prom; docker run -d --name prom -p 9090:9090 \\
  -v "$PWD/prom.yml:/etc/prometheus/prometheus.yml" prom/prometheus
# stores both forms; before 3.14 the image kept the classic buckets anyway`,
        blocks: requests(),
        rows: [],
      },
      {
        title: 'A bucket counts up to le',
        body: `<p>Each counter is a <em>bucket</em> with an upper bound written in the label <code>le</code>, short for "less than or equal". The bucket <code>le="0.1"</code> counts requests that took 0.1 seconds or less.</p>
<p>The first request takes 50 ms. That is at or under every bound on the floor, 0.05 included, so every bucket goes from 0 to 1. A request that takes exactly the bound counts in that bucket.</p>`,
        code: `curl -s localhost:9090/metrics | grep 'request_duration_seconds_bucket{handler="/metrics",le="0.1"}'
# requests to /metrics that took 0.1 s or less, since Prometheus started`,
        blocks: [...buckets(1, [0, 1, 2, 3, 4, 5, 6]), ...requests([1])],
        rows: bucketRows(1, [0, 1, 2, 3, 4, 5, 6]),
      },
      {
        title: 'Buckets are cumulative',
        body: `<p>Prometheus buckets are <em>cumulative</em>: each one counts every request at or under its bound, not only those since the bound before it. After all ten requests the counts read 6, 9, 9, 9, 9, 10, 10.</p>
<p>To find how many requests took between 0.05 and 0.1 s, subtract: 9 − 6 = 3. Nothing landed between 0.1 and 1 s, so those four buckets hold the same 9. The slow request at 1,630 ms first appears at <code>le="2.5"</code>.</p>`,
        code: `curl -s localhost:9090/metrics | grep 'request_duration_seconds_bucket{handler="/metrics"' | head -3
# the counts never fall as le grows`,
        ask: {
          kind: 'choose',
          prompt: 'All ten requests are counted. What does the bucket <code>le="0.1"</code> read?',
          options: ['3', '9', '10'],
          answer: 1,
          explain:
            'Buckets are cumulative: <code>le="0.1"</code> counts every request at or under 0.1 s, the six at 50 ms or less and the three between 50 and 100 ms.',
        },
        blocks: [...buckets(10, [1, 5]), ...requests([5])],
        rows: bucketRows(10, [1, 5]),
      },
      {
        title: '+Inf equals _count',
        body: `<p>The last bucket, <code>le="+Inf"</code>, has no upper bound, so it counts every request: 10. A histogram also exposes that number again as <code>_count</code>, and the total of all durations as <code>_sum</code>: 2.1 seconds.</p>
<p>So a histogram with six bounds is nine series per set of labels: seven buckets, the sum and the count. <code>_sum</code> divided by <code>_count</code> still gives the mean from the last lesson; the buckets give what the mean could not.</p>`,
        code: `curl -s localhost:9090/metrics | grep -E 'request_duration_seconds_(count|sum)\\{handler="/metrics"'
# _sum: seconds spent in total; _count: the same number as le="+Inf"`,
        blocks: [...buckets(10, [6]), ...requests()],
        rows: [...bucketRows(10, [6]), ...totals(true)],
      },
      {
        title: 'Someone chooses the bounds',
        body: `<p>The bounds are fixed in the program's code. The Go client library offers 11 by default: 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5 and 10 seconds. With <code>+Inf</code>, the sum and the count that is 14 series for every combination of labels, so 20 endpoints cost 280.</p>
<p>Prometheus chose its own nine for its HTTP handlers, from 0.1 to 120 seconds, because a slow query can take minutes.</p>`,
        code: `curl -s localhost:9090/metrics | grep -c 'request_duration_seconds_bucket{handler="/metrics"'
# 10: the bounds 0.1 0.2 0.4 1 3 8 20 60 120, and +Inf`,
        blocks: [...buckets(10), ...requests()],
        rows: [...bucketRows(10), ...totals()],
      },
      {
        title: 'histogram_quantile finds the bucket',
        body: `<p><code>histogram_quantile(0.9, …)</code> estimates p90 from the buckets. It takes 90% of the total, 0.9 × 10 = 9, and finds the first bucket whose count reaches 9: <code>le="0.1"</code>. The answer lies somewhere in that bucket, between 0.05 and 0.1 s.</p>
<p>On real data it runs on per-second rates of the buckets, and <code>sum by (le)</code> adds the buckets of every handler while keeping each bound apart.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=${Q}'
# 0.09 if every /metrics request in 5 minutes took under 0.1 s:
#   90% of the way through the first bucket, not a measured time`,
        blocks: [...buckets(10, [1]), ...requests()],
        rows: [
          row(['p90 rank', '—', '0.9 × 10 = 9'], 'neutral', 'step 1'),
          row(['_bucket', '0.1', '9'], 'new', 'reaches 9'),
        ],
      },
      {
        title: 'Inside a bucket, it guesses',
        body: `<p>The buckets do not say where in its range each request fell, so the function assumes they are spread evenly, called <em>linear interpolation</em>. Bucket 0.05 to 0.1 holds 3 requests, and the 9th is the last of them, so p90 comes out at 0.1 s. The true p90 was 70 ms.</p>
<p>For p99 the rank is 9.9, inside the bucket from 1 to 2.5 s with one request: 1 + 1.5 × 0.9 = 2.35 s. The real request took 1.63 s.</p>`,
        code: `awk 'BEGIN { print 0.05 + 0.05 * 3 / 3, 1 + 1.5 * 0.9 / 1 }'
# 0.1 2.35   (p90 and p99 as histogram_quantile estimates them)`,
        ask: {
          kind: 'choose',
          prompt:
            'p90 lies in the bucket from 0.05 to 0.1 s, which holds 3 requests, and the 9th request is the last of them. What does <code>histogram_quantile</code> return?',
          options: ['70 ms, the true p90', '75 ms, the middle of the bucket', '0.1 s, the top of the bucket'],
          answer: 2,
          explain:
            'It assumes the 3 requests are spread evenly across the bucket, so the last of them, the 9th request, sits at the top bound: 0.05 + 0.05 × 3/3 = 0.1 s.',
        },
        blocks: [...buckets(10, [1, 5]), ...requests([5, 9])],
        rows: [
          row(['p90', '0.05–0.1', 'est. 0.1 s'], 'warning', 'true 70 ms'),
          row(['p99', '1–2.5', 'est. 2.35 s'], 'warning', 'true 1.63 s'),
        ],
      },
      {
        title: 'Put a bound at your target',
        body: `<p>A percentile from a histogram is only as precise as its buckets. If the goal is "requests answered within 250 ms", put a bound at exactly 0.25. Then <code>le="0.25"</code> divided by <code>_count</code> is the share that met the goal, with no guessing.</p>
<p>Choose bounds before you need them: changing them later splits old data from new and breaks sums across versions. The next lesson shows histograms that choose their own buckets.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=sum(rate(prometheus_http_request_duration_seconds_bucket{le="0.1"}[5m]))
         / sum(rate(prometheus_http_request_duration_seconds_count[5m]))'
# the share of requests answered within 0.1 s, between 0 and 1`,
        blocks: [...buckets(10, [2]), ...requests()],
        rows: [...bucketRows(10, [2]), ...totals()],
      },
    ],
  },
  takeaways: [
    'A classic histogram is a set of counters: one _bucket per upper bound le, plus _sum and _count.',
    'Buckets are cumulative: each counts every request at or under its bound, and le="+Inf" equals _count.',
    'histogram_quantile(φ, sum by (le) (rate(x_bucket[5m]))) finds the bucket that holds the rank and interpolates linearly inside it.',
    'The answer is only as precise as the buckets; put a bound exactly at the latency you promise.',
  ],
  further: [
    { label: 'Prometheus: histograms and summaries', href: 'https://prometheus.io/docs/practices/histograms/' },
    {
      label: 'Prometheus: histogram_quantile()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile',
    },
    { label: 'Prometheus: metric types', href: 'https://prometheus.io/docs/concepts/metric_types/' },
  ],
};
