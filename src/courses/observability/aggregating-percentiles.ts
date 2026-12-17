import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: two instances of one service, A and B, as pillars behind three one-column floors: A's numbers, B's numbers
 * and the whole service (A+B). Each floor runs back to front: four rows of a classic histogram's cumulative buckets,
 * le = 0.1, 1, 2.5 and +Inf, height = count (0.0045 per request, so 200 stays under 1 unit and prints flat), then a
 * p99 row at the front, where no bucket can stand in front of its label. A served 100 requests, 95 at 100 ms and 5
 * at 2 s; B served 100, all at 100 ms.
 * The A+B p99 block keeps one id while it goes from the wrong average (1.05) to the true value (2 s) to the
 * histogram's estimate (1.9).
 */

type Col = 'a' | 'b' | 'all';
const COL_X: Record<Col, number> = { a: 0, b: 2.2, all: 5.4 };
/** Cumulative bucket counts for le = 0.1, 1, 2.5, +Inf. */
const COUNTS: Record<Col, number[]> = { a: [95, 95, 100, 100], b: [100, 100, 100, 100], all: [195, 195, 200, 200] };

const instances = (focus = false): Block[] => [
  pillar('inst-a', COL_X.a + 0.2, -1.9, 'A', { kind: O.app, h: 1.2, focus }),
  pillar('inst-b', COL_X.b + 0.2, -1.9, 'B', { kind: O.app, h: 1.2, focus }),
];

const p99 = (col: Col, label: string, kind: Block['kind'], focus = false): Block => ({
  id: `q-${col}`,
  x: COL_X[col] + 0.14,
  y: 4.14,
  h: 0.08,
  kind,
  label,
  focus,
});

const buckets = (cols: Col[], focus: Col[] = []): Block[] =>
  cols.flatMap((col) =>
    COUNTS[col].map((c, i) => ({
      id: `b-${col}-${i}`,
      x: COL_X[col] + 0.14,
      y: i + 0.14,
      h: c * 0.0045,
      kind: O.bucket,
      label: String(c),
      focus: focus.includes(col),
    })),
  );

const R = {
  requests: ['requests', '100', '100', '200'],
  slow: ['at 2 s', '5', '0', '5'],
  summary: ['p99, summary', '2 s', '0.1 s', '—'],
  avg: ['avg of p99s', '—', '—', '1.05 s'],
  truth: ['true p99', '2 s', '0.1 s', '2 s'],
  le01: ['le 0.1', '95', '100', '195'],
  le1: ['le 1', '95', '100', '195'],
  le25: ['le 2.5', '100', '100', '200'],
  inf: ['le +Inf', '100', '100', '200'],
  est: ['p99, buckets', '2.2 s', '0.099 s', '1.9 s'],
} as const;
type RowId = keyof typeof R;
const rows = (shown: RowId[], focus: RowId[] = [], wrong: RowId[] = []): InspectorRow[] =>
  shown.map((r) => {
    const cells = [...R[r]];
    if (wrong.includes(r)) return row(cells, 'dead', 'wrong');
    if (focus.includes(r)) return row(cells, 'new', 'this step');
    return row(cells, 'neutral', 'seen');
  });

const LE_ROWS = ['.1', '1', '2.5', '+Inf', 'p99'];

export const lesson: Lesson = {
  slug: 'aggregating-percentiles',
  module: 'latency',
  title: 'You cannot average percentiles',
  summary:
    'Two instances each report a p99; average them and get a number no request had. See why a summary cannot be combined, and how adding histogram buckets first gives the p99 of the whole service. This is aggregating quantiles: summaries against histograms.',
  minutes: 9,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['An average hides the slow requests', 'Buckets instead of every request'],
  scene: {
    floors: [
      { x: COL_X.a, y: 0, cols: 1, rows: 5, colLabels: ['A'], rowLabels: LE_ROWS },
      { x: COL_X.b, y: 0, cols: 1, rows: 5, colLabels: ['B'], rowLabels: LE_ROWS },
      { x: COL_X.all, y: 0, cols: 1, rows: 5, colLabels: ['A+B'], rowLabels: LE_ROWS },
    ],
    legend: legend(['app', 'instance'], ['series', 'p99'], ['bucket', 'bucket count'], ['gone', 'wrong']),
    inspector: {
      title: 'Two instances, one service',
      hint: '100 requests each, over the same 5 minutes',
      columns: ['measure', 'A', 'B', 'A+B'],
    },
    steps: [
      {
        title: 'Two instances, one service',
        body: `<p>A service runs as two copies, instances A and B, behind a load balancer. In the same 5 minutes each answers 100 requests. On A, 95 take 100 ms and 5 take 2 seconds, because A shares a host with a noisy neighbour. On B, all 100 take 100 ms.</p>
<p>The question from the last lessons comes back: what is the p99 of the service, for all 200 requests? Each instance only sees its own.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up'
# one series per scraped target, each with its own instance label`,
        blocks: instances(true),
        rows: rows(['requests', 'slow'], ['requests', 'slow']),
      },
      {
        title: 'Each instance reports a p99',
        body: `<p>A <em>summary</em> is a metric that computes quantiles inside the program and exposes the results, one series per quantile, with a <code>quantile</code> label. In the Go client a summary looks back over the last 10 minutes by default.</p>
<p>A's summary says p99 = 2 s: of its 100 requests, the 99th fastest is a slow one. B's says 0.1 s. Prometheus uses a summary for the gaps between its own scrapes.</p>`,
        code: `curl -s localhost:9090/metrics | grep 'interval_length_seconds{interval="15s"'
# quantile="0.01" … quantile="0.99": computed in Prometheus itself`,
        blocks: [...instances(), p99('a', '2 s', O.series, true), p99('b', '0.1', O.series, true)],
        rows: rows(['requests', 'slow', 'summary'], ['summary']),
      },
      {
        title: 'Averaging them gives 1.05 s',
        body: `<p>The tempting query averages the two: (2 + 0.1) ÷ 2 = 1.05 seconds. A dashboard would draw it as "service p99" without a second thought.</p>
<p>No request took 1.05 seconds; 195 took 0.1 and 5 took 2. The number is the midpoint of two answers to two different questions. The Prometheus documentation uses exactly this query as its example of what not to do.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=avg(prometheus_target_interval_length_seconds{quantile="0.99"})'
# runs without error; with more than one instance the result means little`,
        blocks: [
          ...instances(),
          p99('a', '2 s', O.series),
          p99('b', '0.1', O.series),
          p99('all', '1.05', O.gone, true),
        ],
        rows: rows(['requests', 'slow', 'summary', 'avg'], [], ['avg']),
      },
      {
        title: 'The true p99 is 2 s',
        body: `<p>Put all 200 requests in order. The 5 slow ones are the last five, ranks 196 to 200. The p99 is the 198th, a slow one: 2 seconds. The average said about half of that.</p>
<p>It can fail the other way too. Had B answered 900 requests instead of 100, the 990th of 1,000 would be fast, so the true p99 would be 0.1 s. The two summaries would not change, and the average would still say 1.05 s, ten times too high.</p>`,
        code: `{ yes 0.1 | head -195; yes 2 | head -5; } | sort -n | sed -n 198p
# 2`,
        ask: {
          kind: 'choose',
          prompt: 'Put all 200 requests in order: 195 at 0.1 s, then 5 at 2 s. What is the true p99 of the service?',
          options: ['0.1 s', '1.05 s', '2 s'],
          answer: 2,
          explain:
            'The p99 is the 198th of the 200 sorted requests, and ranks 196 to 200 are the five slow ones, so it is 2 seconds.',
        },
        blocks: [
          ...instances(),
          p99('a', '2 s', O.series),
          p99('b', '0.1', O.series),
          p99('all', '2 s', O.series, true),
        ],
        rows: rows(['requests', 'slow', 'summary', 'avg', 'truth'], ['truth'], ['avg']),
      },
      {
        title: 'Summaries cannot be combined',
        body: `<p>A quantile keeps no counts. From "p99 = 2 s" and "p99 = 0.1 s" nobody can tell how many requests each instance served or how the slow ones were spread, and those are exactly what the p99 of the whole depends on. No sum, average or maximum of summaries recovers it.</p>
<p>A summary's quantiles and time window are also fixed in the code. Its strength is a precise quantile for one process.</p>`,
        code: `curl -s localhost:9090/metrics | grep -E 'interval_length_seconds_(sum|count)\\{interval="15s"'
# a summary's _sum and _count do add up across instances; its quantiles do not`,
        blocks: [
          ...instances(true),
          p99('a', '2 s', O.series, true),
          p99('b', '0.1', O.series, true),
          p99('all', '2 s', O.series),
        ],
        rows: rows(['requests', 'slow', 'summary', 'avg', 'truth'], ['summary'], ['avg']),
      },
      {
        title: 'Histogram buckets add up',
        body: `<p>Now let each instance expose a classic histogram with the same bounds instead. Its buckets are plain counters: A has 95 requests at or under 0.1 s, B has 100. Add them and you get 195, the count for the whole service.</p>
<p>Adding bucket by bucket gives the exact histogram of all 200 requests, as if one process had served them. In PromQL that is <code>sum by (le)</code>, which adds the instances while keeping each bound apart.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=sum by (le) (rate(prometheus_http_request_duration_seconds_bucket[5m]))'
# one series per bound, every handler and instance added together
# needs the classic buckets: Prometheus before 3.14, or the lab config from "Buckets instead of every request"`,
        blocks: [...instances(), p99('all', '2 s', O.series), ...buckets(['a', 'b', 'all'], ['all'])],
        rows: rows(['le01', 'le1', 'le25', 'inf'], ['le01', 'le1', 'le25', 'inf']),
      },
      {
        title: 'Add first, then take p99',
        body: `<p><code>histogram_quantile</code> on the summed buckets finds rank 0.99 × 200 = 198 in the bucket from 1 to 2.5 seconds, which holds 5 requests, and interpolates: 1 + 1.5 × 3/5 = 1.9 s. The true value is 2 s, so the estimate is off by one bucket's precision, not by half.</p>
<p>The order matters: <code>sum</code> inside, <code>histogram_quantile</code> outside. Each instance's own estimate, 2.2 s and 0.099 s, would average to the same wrong kind of number.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=histogram_quantile(0.99, sum by (le) (rate(prometheus_http_request_duration_seconds_bucket[5m])))'
# p99 across every handler and instance, in seconds
# needs the classic buckets: Prometheus before 3.14, or the lab config from "Buckets instead of every request"`,
        ask: {
          kind: 'pick',
          prompt:
            '<code>histogram_quantile(0.99, …)</code> on the A+B buckets looks for request 198 of 200. Which bucket is the first to reach it?',
          answer: 'b-all-2',
          explain:
            'The A+B counts read 195, 195, 200 and 200, so <code>le="2.5"</code> is the first to reach 198, and the estimate falls between 1 and 2.5 seconds.',
        },
        blocks: [...instances(), p99('all', '1.9', O.series, true), ...buckets(['a', 'b', 'all'])],
        rows: rows(['le01', 'le1', 'le25', 'inf', 'truth', 'est'], ['est']),
      },
      {
        title: 'Use histograms for fleet percentiles',
        body: `<p>Classic histograms add up only while every instance uses the same bounds; change them on one instance and the sums stop making sense. Native histograms always add up, because Prometheus brings them to a common schema first.</p>
<p>So when you need a percentile across instances, regions or handlers, expose a histogram, native where the client library supports it. Keep summaries for a single process where you need an exact quantile and will never combine it.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=histogram_quantile(0.99, sum(rate(prometheus_http_request_duration_seconds[5m])))'
# the same p99 from native histograms, once scrape_native_histograms is on`,
        blocks: [...instances(), p99('all', '1.9', O.series), ...buckets(['a', 'b', 'all'], ['all'])],
        rows: rows(['requests', 'summary', 'avg', 'truth', 'est'], [], ['avg']),
      },
    ],
  },
  takeaways: [
    'Averaging per-instance p99s gives a number that is not a p99 of anything: here 1.05 s against a true 2 s, and it can just as well be too high.',
    'A summary computes quantiles inside each process; they keep no counts, so no aggregation can combine them.',
    'Histogram buckets are counters, so they add: sum by (le) first, then histogram_quantile.',
    'Classic histograms add only with identical bounds; native histograms always add. Use histograms when you need fleet-wide percentiles.',
  ],
  further: [
    { label: 'Prometheus: histograms and summaries', href: 'https://prometheus.io/docs/practices/histograms/' },
    { label: 'Prometheus: metric types', href: 'https://prometheus.io/docs/concepts/metric_types/' },
    {
      label: 'Prometheus: histogram_quantile()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile',
    },
  ],
};
