import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: ten requests from one second of traffic, one block each on the back floor, in arrival order. A block's
 * height is its duration in seconds, so nine short slabs (40 to 70 ms) stand beside one tall block (1,630 ms). The
 * requests then glide into sorted order, slowest at the back (tile 1) so the tall block never stands in front of
 * another. The front floor holds the statistics as flat wide blocks: mean, p50, p90 and
 * max, each appearing in the step that defines it. A page pillar stands behind for the fan-out step.
 */

const REQ_Y = 0;
const STAT_Y = 2.5;

/** Durations in ms, in arrival order. Slowest first: 1630 70 60 55 50 50 50 50 45 40. Sum 2,100, mean 210. */
const MS = [1630, 50, 45, 60, 50, 40, 55, 50, 70, 50];
/** Tile of each request once sorted, slowest first (stable for equal values, by arrival). */
const SORTED_TILE = (() => {
  const order = MS.map((ms, i) => ({ ms, i })).sort((a, b) => b.ms - a.ms || a.i - b.i);
  const tile: number[] = [];
  order.forEach((o, rank) => (tile[o.i] = rank + 1));
  return tile;
})();

const request = (i: number, sorted: boolean, focus: boolean): Block => {
  const ms = MS[i]!;
  const tile = sorted ? SORTED_TILE[i]! : i + 1;
  return {
    id: `r${i + 1}`,
    x: tile - 1 + 0.14,
    y: REQ_Y + 0.14,
    h: ms / 1000,
    kind: O.value,
    label: ms >= 1000 ? `${ms} ms` : String(ms),
    focus,
  };
};

/** Requests; `focus` lists sorted tiles (1..10) to pulse once sorted, or arrival indexes before. */
const requests = (sorted: boolean, focus: number[] = []): Block[] =>
  MS.map((_, i) => request(i, sorted, focus.includes(sorted ? SORTED_TILE[i]! : i + 1)));

type Stat = 'mean' | 'p50' | 'p90' | 'max';
const STAT: Record<Stat, { x: number; label: string }> = {
  mean: { x: 0, label: 'avg 210' },
  p50: { x: 2, label: 'p50 50' },
  p90: { x: 4, label: 'p90 70' },
  max: { x: 6, label: 'max 1630' },
};
const stats = (shown: Stat[], focus?: Stat): Block[] =>
  shown.map((s) => ({
    id: `st-${s}`,
    x: STAT[s].x + 0.14,
    y: STAT_Y + 0.14,
    w: 1.72,
    d: 0.72,
    kind: O.position,
    label: STAT[s].label,
    focus: s === focus,
  }));

const page = (focus = false): Block => pillar('page', 5, -1.9, 'page', { kind: O.app, h: 1.3, focus });

type RowId = 'count' | Stat | 'fanout';
const ROW: Record<RowId, string[]> = {
  count: ['count', '10', 'requests'],
  mean: ['mean', '210 ms', '2,100 ÷ 10'],
  p50: ['median, p50', '50 ms', '5th and 6th'],
  p90: ['p90', '70 ms', '2nd slowest'],
  max: ['p99, max', '1,630 ms', 'slowest'],
  fanout: ['page, 10 calls', '65 %', '1 − 0.9¹⁰'],
};
const rows = (shown: RowId[], focus?: RowId): InspectorRow[] =>
  shown.map((r) => row(ROW[r], r === focus ? 'new' : 'neutral', r === focus ? 'this step' : 'seen'));

const ECHO = 'echo 1630 50 45 60 50 40 55 50 70 50';

export const lesson: Lesson = {
  slug: 'averages-hide',
  module: 'latency',
  title: 'An average hides the slow requests',
  summary:
    'Take ten requests, nine fast and one slow, and work out the mean, the median and the 90th percentile by hand. See which number shows the slow one and why it matters when one page makes ten calls. These are percentiles and tail latency.',
  minutes: 9,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['Logs, metrics and traces answer different questions', 'A counter only goes up'],
  scene: {
    floors: [
      { x: 0, y: REQ_Y, cols: 10, rows: 1, numbers: false, label: 'requests · height = time' },
      { x: 0, y: STAT_Y, cols: 8, rows: 1, numbers: false, label: 'one number for all ten' },
    ],
    legend: legend(['value', 'request'], ['position', 'statistic'], ['app', 'page']),
    inspector: {
      title: 'Ten requests, summed up',
      hint: 'durations in milliseconds, worked out by hand',
      columns: ['measure', 'value', 'from'],
    },
    steps: [
      {
        title: 'Ten requests, one slow',
        body: `<p>A service answers 10 requests in one second. Nine take between 40 and 70 milliseconds. One waits on a busy database and takes 1,630 ms. Each block on the stage is one request, in the order it arrived, and its height is the time it took.</p>
<p>A dashboard cannot draw every request, so it shows one number for many. Which number? Prometheus times every HTTP request it answers itself, so a local Prometheus has real durations to look at.</p>`,
        code: `curl -s localhost:9090/metrics | grep '^prometheus_http_request_duration_seconds_count'
# one line per handler: how many requests Prometheus has timed so far`,
        blocks: requests(false, [1]),
        rows: rows(['count'], 'count'),
      },
      {
        title: 'The mean is 210 ms',
        body: `<p>The <em>mean</em>, the everyday average, adds all durations and divides by the count: 2,100 ms ÷ 10 = 210 ms.</p>
<p>No request took 210 ms. The mean is three to five times slower than the nine fast ones and eight times faster than the slow one. Without the slow request the mean would be 52 ms, so one request out of ten quadrupled it. A dashboard that shows only the mean says "everything is a bit slow" when in fact one request in ten is very slow.</p>`,
        code: `${ECHO} | awk '{ for (i = 1; i <= NF; i++) s += $i; print s / NF }'
# 210`,
        ask: {
          kind: 'choose',
          prompt: 'The ten durations add up to 2,100 ms. Which request took as long as their average?',
          options: ['The 1,630 ms one', 'One of the 50 ms ones', 'None of them'],
          answer: 2,
          explain:
            'The mean is 2,100 ÷ 10 = 210 ms, and no request took 210 ms: it is far slower than the nine fast ones and far faster than the slow one.',
        },
        blocks: [...requests(false), ...stats(['mean'], 'mean')],
        rows: rows(['count', 'mean'], 'mean'),
      },
      {
        title: 'Sort them to find the middle',
        body: `<p>Put the requests in order, slowest first. The <em>median</em> is the value in the middle of that sorted list: half of the requests were faster, half slower. With 10 requests the middle falls between the 5th and the 6th, and both took 50 ms.</p>
<p>The median ignores how slow the slowest request was. Make it 30 seconds instead of 1,630 ms and the median stays at 50 ms. That makes it a good picture of a typical request and a poor alarm for bad ones.</p>`,
        code: `${ECHO} | tr ' ' '\\n' | sort -rn | sed -n '5p;6p'
# 50
# 50`,
        blocks: [...requests(true, [5, 6]), ...stats(['mean', 'p50'], 'p50')],
        rows: rows(['count', 'mean', 'p50'], 'p50'),
      },
      {
        title: 'p90 is the second slowest',
        body: `<p>A <em>percentile</em> names a place in the sorted list. The 90th percentile, p90, is the duration that 90% of requests stay at or under. Of 10 requests, nine must be at or under it and one above: the second slowest, 70 ms. The median is the same idea at 50%, so it is also called p50.</p>
<p>There are several rules for picking a percentile from a few values, and with 10 requests they can disagree. With thousands of requests they land close together.</p>`,
        code: `${ECHO} | tr ' ' '\\n' | sort -rn | sed -n 2p
# 70`,
        blocks: [...requests(true, [2]), ...stats(['mean', 'p50', 'p90'], 'p90')],
        rows: rows(['count', 'mean', 'p50', 'p90'], 'p90'),
      },
      {
        title: 'What "p99 = 800 ms" says',
        body: `<p>On a dashboard, "p99 = 800 ms" means 99 of every 100 requests took 800 ms or less. It says nothing about the last one: it may take 900 ms or 30 seconds. The slowest few percent of requests are the <em>tail</em>, and their durations are called tail latency.</p>
<p>A p99 needs at least 100 requests to mean much. With our 10, p99 and the maximum are the same request: 1,630 ms. Prometheus publishes a real p99 of its own, for the gaps between its scrapes.</p>`,
        code: `curl -s localhost:9090/metrics | grep 'interval_length_seconds{interval="15s",quantile="0.99"}'
# 99% of gaps between scrapes were this many seconds or less: close to 15`,
        blocks: [...requests(true, [1]), ...stats(['mean', 'p50', 'p90', 'max'], 'max')],
        rows: rows(['count', 'mean', 'p50', 'p90', 'max'], 'max'),
      },
      {
        title: 'One page makes ten calls',
        body: `<p>A web page often waits for many backend calls. Say one page load makes 10 calls in parallel, so it is as slow as the slowest of them. If each call is slower than p90 one time in ten, and the calls are independent, all 10 are fast with a chance of 0.9¹⁰, about 35%.</p>
<p>So about 65% of page loads wait for at least one slow call. At p99 the same sum gives 1 − 0.99¹⁰, about 10%. The tail of a service is what its users meet every day.</p>`,
        code: `awk 'BEGIN { printf "%.3f %.3f\\n", 1 - 0.9^10, 1 - 0.99^10 }'
# 0.651 0.096`,
        ask: {
          kind: 'choose',
          prompt:
            'One page load makes 10 independent calls, and each call is slower than p90 one time in ten. How often does a page load wait for at least one slow call?',
          options: ['About 10% of the time', 'About 35% of the time', 'About 65% of the time'],
          answer: 2,
          explain:
            'All 10 calls are fast with a chance of 0.9¹⁰, about 35%, so about 65% of page loads meet at least one call slower than p90.',
        },
        blocks: [page(true), ...requests(true, [1]), ...stats(['mean', 'p50', 'p90', 'max'])],
        rows: rows(['count', 'mean', 'p50', 'p90', 'max', 'fanout'], 'fanout'),
      },
      {
        title: '_sum and _count give the mean',
        body: `<p>Prometheus does not keep every request either. A timed metric keeps two counters: <code>_count</code>, how many requests, and <code>_sum</code>, their total duration in seconds. Divide the rate of one by the rate of the other and you get the mean over the window.</p>
<p>Two counters can only ever give a mean. From 2.1 seconds and 10 requests nobody can tell whether all ten took 210 ms or one took 1,630 ms. For percentiles Prometheus needs more than two numbers.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=rate(prometheus_target_interval_length_seconds_sum[5m])
         / rate(prometheus_target_interval_length_seconds_count[5m])'
# the mean gap between scrapes over the last 5 minutes: close to 15 s`,
        blocks: [...requests(true), ...stats(['mean', 'p50', 'p90', 'max'], 'mean')],
        rows: rows(['count', 'mean', 'p50', 'p90', 'max'], 'mean'),
      },
      {
        title: 'Show percentiles beside the mean',
        body: `<p>A latency panel that tells the truth shows several lines: p50 for the typical request, p90 and p99 for the tail, and the maximum where it is available. An alert on the p99 of the requests users wait for catches the slow one in a hundred that the mean hides.</p>
<p>Prometheus's own scrape-gap metric already carries p50, p90 and p99. The next lesson shows how most services get percentiles instead: by counting requests into buckets.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=prometheus_target_interval_length_seconds{quantile=~"0.5|0.9|0.99"}'
# three series: p50, p90 and p99 of the gaps between scrapes`,
        blocks: [...requests(true, [1, 2, 5, 6]), ...stats(['mean', 'p50', 'p90', 'max'])],
        rows: rows(['count', 'mean', 'p50', 'p90', 'max', 'fanout']),
      },
    ],
  },
  takeaways: [
    'The mean adds everything and divides by the count; one slow request in ten can quadruple it, and it describes no real request.',
    'A percentile names a place in the sorted list: p90 is the duration 90% of requests stay at or under; the median is p50.',
    '"p99 = 800 ms" says 1 request in 100 took longer, not how much longer. The slowest few percent are the tail.',
    'A page that waits for 10 calls meets at least one call slower than p90 about 65% of the time (1 − 0.9¹⁰), so the tail is what users feel.',
    'Prometheus’s _sum and _count give only the mean; percentiles need buckets or a summary.',
  ],
  further: [
    { label: 'Prometheus: histograms and summaries', href: 'https://prometheus.io/docs/practices/histograms/' },
    { label: 'Prometheus: metric types', href: 'https://prometheus.io/docs/concepts/metric_types/' },
    {
      label: 'Google SRE book: service level objectives',
      href: 'https://sre.google/sre-book/service-level-objectives/',
    },
  ],
};
