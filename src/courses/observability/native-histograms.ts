import type { Block, InspectorRow } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: the same ten requests as the last two lessons, in a column on the right, and a native histogram at schema 0
 * on the left: a one-column floor running back to front with one row per bucket, named on the right face by its
 * upper bound (1/16 s … 2 s, each twice the one before). A bucket's height is its own count (not cumulative), 0.09 per
 * request, so counts print flat on their top faces. Empty buckets first show as flat "0" markers, then sink out when
 * the lesson explains that empty buckets are not stored.
 */

const REQ_X = 3.5;

/** Durations in ms, in arrival order: the same ten requests as "An average hides the slow requests". */
const MS = [50, 45, 60, 50, 1630, 40, 55, 50, 70, 50];
/** Schema 0 buckets (lower, upper] in seconds, back to front. */
const UPPER = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2];
const UPPER_LABEL = ['1/16', '1/8', '1/4', '1/2', '1', '2'];
const RANGE = ['31–62 ms', '62–125 ms', '125–250 ms', '250–500 ms', '0.5–1 s', '1–2 s'];

/** Count of each bucket (not cumulative): 8 1 0 0 0 1. */
const COUNTS = UPPER.map((up) => MS.filter((ms) => ms / 1000 > up / 2 && ms / 1000 <= up).length);

const buckets = (opts: { empty?: boolean; focus?: number[] } = {}): Block[] =>
  COUNTS.flatMap((c, i): Block[] => {
    const focus = opts.focus?.includes(i) ?? false;
    if (c === 0) return opts.empty ? [{ id: `b${i}`, x: 0.14, y: i + 0.14, kind: O.marker, label: '0', focus }] : [];
    return [{ id: `b${i}`, x: 0.14, y: i + 0.14, h: c * 0.09, kind: O.bucket, label: String(c), focus }];
  });

/** The ten requests, in arrival order; `focus` lists tiles (1..10) to pulse. */
const requests = (focus: number[] = []): Block[] =>
  MS.map((ms, i) => ({
    id: `r${i + 1}`,
    x: REQ_X + 0.14,
    y: i + 0.14,
    kind: O.value,
    label: String(ms),
    focus: focus.includes(i + 1),
  }));

const bucketRows = (opts: { empty?: boolean; focus?: number[] } = {}): InspectorRow[] =>
  COUNTS.flatMap((c, i) => {
    if (c === 0 && !opts.empty) return [];
    const cells = [`${UPPER_LABEL[i]} s`, RANGE[i]!, String(c)];
    if (opts.focus?.includes(i)) return [row(cells, 'new', 'this step')];
    return [c === 0 ? row(cells, 'unused', 'empty') : row(cells, 'frozen', 'bucket')];
  });

const CONFIG = `cat > prom.yml <<'EOF'
global:
  scrape_interval: 15s
  scrape_native_histograms: true
scrape_configs:
  - job_name: prometheus
    static_configs:
      - targets: ['localhost:9090']
EOF
docker rm -f prom
docker run -d --name prom -p 9090:9090 \\
  -v "$PWD/prom.yml:/etc/prometheus/prometheus.yml" prom/prometheus`;

export const lesson: Lesson = {
  slug: 'native-histograms',
  module: 'latency',
  title: 'Histograms that choose their own buckets',
  summary:
    'Count the same ten requests into buckets whose bounds double each time, keep only the buckets that hold something, and query the whole histogram as one series. These are native histograms, stable since Prometheus 3.8.',
  minutes: 10,
  versions: 'Prometheus 3.8 to 3.16',
  prerequisites: ['Buckets instead of every request', 'An average hides the slow requests'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 1, rows: 6, colLabels: ['s'], rowLabels: UPPER_LABEL },
      { x: REQ_X, y: 0, cols: 1, rows: 10, numbers: false, label: 'ms' },
    ],
    legend: legend(['value', 'request'], ['bucket', 'bucket count'], ['marker', 'empty bucket']),
    inspector: {
      title: 'Native histogram, schema 0',
      hint: 'each bucket ends at a power of two seconds',
      columns: ['bucket', 'range', 'value'],
    },
    steps: [
      {
        title: 'Classic bounds are a guess',
        body: `<p>A classic histogram counts into bounds a programmer chose in advance, and each bound is its own series. Choose 1 and 2.5 seconds, and a request of 1,630 ms can only be placed "somewhere between them". Choose too many bounds, and the series multiply across every label.</p>
<p>Prometheus's own HTTP histogram has nine bounds and +Inf for every handler, so one metric is already dozens of bucket series on a fresh server.</p>`,
        code: `curl -s localhost:9090/metrics | grep -c '^prometheus_http_request_duration_seconds_bucket'
# 10 lines for every handler that has answered a request`,
        blocks: requests([5]),
        rows: [],
      },
      {
        title: 'Bounds that double each time',
        body: `<p>A <em>native histogram</em> takes its bounds from a fixed grid that nobody has to choose. On the coarsest common grid each bound is twice the one before: 1/16, 1/8, 1/4, 1/2, 1 and 2 seconds, and on down toward zero and up without end.</p>
<p>Each request adds 1 to exactly one bucket, the one whose range holds it, so counts are not cumulative. Eight requests fall between 31 and 62 ms, one between 62 and 125 ms, and the slow one between 1 and 2 seconds.</p>`,
        code: `awk 'BEGIN { for (i = -4; i <= 1; i++) printf "%g ", 2^i; print "" }'
# 0.0625 0.125 0.25 0.5 1 2   (upper bounds at schema 0)`,
        ask: {
          kind: 'choose',
          prompt:
            "A native histogram's bounds double each time: 1/16, 1/8, 1/4, 1/2, 1 and 2 seconds. Which buckets does the 1,630 ms request add 1 to?",
          options: [
            'Only the bucket from 1 to 2 s',
            'The 2 s bucket and every one above it',
            'Every bucket from 1/16 s up to 2 s',
          ],
          answer: 0,
          explain:
            'Native histogram buckets are not cumulative: each request adds 1 to the one bucket whose range holds it, here the one from 1 to 2 seconds.',
        },
        blocks: [...buckets({ empty: true, focus: [0, 1, 5] }), ...requests()],
        rows: bucketRows({ empty: true, focus: [0, 1, 5] }),
      },
      {
        title: 'The schema sets the resolution',
        body: `<p>The grid has a number, the <em>schema</em>. At schema n each bound is the one before times 2^(2^−n): schema 0 doubles, schema 1 multiplies by 1.41, schema 3 by 1.09. Valid schemas run from −4, a factor of 65,536, to 8, a factor of about 1.0027.</p>
<p>Prometheus asks its client library for a factor of 1.1, which gives schema 3. There the 1,630 ms request lands in a bucket from 1.54 to 1.68 seconds.</p>`,
        code: `awk 'BEGIN { for (n = 0; n <= 3; n++) printf "schema %d: x%.4f\\n", n, 2^(2^-n) }'
# schema 0: x2.0000
# schema 1: x1.4142
# schema 2: x1.1892
# schema 3: x1.0905`,
        blocks: [...buckets({ empty: true, focus: [5] }), ...requests([5])],
        rows: [
          row(['schema 0', '1–2 s', '×2'], 'frozen', 'stage'),
          row(['schema 3', '1.54–1.68 s', '×1.09'], 'new', 'Prometheus'),
        ],
      },
      {
        title: 'Empty buckets are not stored',
        body: `<p>Between 125 ms and 1 second three buckets are empty, and a native histogram does not keep them. It is <em>sparse</em>: it stores runs of buckets that hold something, each as a starting index and a length, then their counts.</p>
<p>So the grid can reach from microseconds to hours at no cost for the empty parts. Observations at or very close to zero go to a separate zero bucket. A scrape setting, <code>native_histogram_bucket_limit</code>, can cap the number of buckets by lowering the schema.</p>`,
        code: `awk 'BEGIN { i = int(log(1.63) / log(2) * 8) + 1; printf "index %d: %.3f to %.3f s\\n", i, 2^((i-1)/8), 2^(i/8) }'
# index 6: 1.542 to 1.682 s   (the schema 3 bucket that holds 1,630 ms)`,
        blocks: [...buckets(), ...requests()],
        rows: bucketRows(),
      },
      {
        title: 'Scraping is off by default',
        body: `<p>Native histograms are stable since Prometheus 3.8, and still off by default; from 3.14 the Docker image's own config turns them on for its self-scrape. Set <code>scrape_native_histograms: true</code>, and Prometheus asks targets for the protobuf exposition format first, the only stable format that carries them. The text format on <code>/metrics</code> shows only the classic buckets.</p>
<p>Once it is on, Prometheus stores the native version and drops the classic <code>_bucket</code> series of the same metric, unless <code>always_scrape_classic_histograms</code> is also set. Check dashboards before switching.</p>`,
        code: CONFIG,
        blocks: [...buckets(), ...requests()],
        rows: bucketRows(),
      },
      {
        title: 'One series holds everything',
        body: `<p>A native histogram is one series per set of labels. Each sample is a <em>composite sample</em>: the count, the sum, the zero bucket and every non-empty bucket, written together at one timestamp. A classic histogram with the Go client's 11 default bounds is 14 series.</p>
<p>Query it by its plain name, with no <code>_bucket</code>. The answer carries a <code>histogram</code> field with the count, the sum and the bucket list where a plain series has a single value.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=prometheus_http_request_duration_seconds{handler="/metrics"}'
# "histogram": count, sum and buckets, each with its lower and upper bound`,
        ask: {
          kind: 'choose',
          prompt:
            'Prometheus now stores this histogram in its native form. How many series does it take for one set of labels?',
          options: [
            'One, however many buckets it has',
            'One per non-empty bucket, plus sum and count',
            'One per bucket on the grid',
          ],
          answer: 0,
          explain:
            'A native histogram is one series per set of labels: each sample holds the count, the sum, the zero bucket and every non-empty bucket at one timestamp.',
        },
        blocks: [...buckets({ focus: [0, 1, 5] }), ...requests()],
        rows: [...bucketRows(), row(['count, sum', '—', '10, 2.1 s'], 'new', 'same sample')],
      },
      {
        title: 'Quantiles without le',
        body: `<p><code>histogram_quantile</code> works on native histograms directly: no <code>_bucket</code> suffix and no <code>by (le)</code>. Sum across instances with a plain <code>sum</code>; histograms of different schemas are first brought to the coarser one.</p>
<p>Inside a bucket it assumes the values spread exponentially rather than evenly. The estimate can still be off only as far as the bucket is wide: at schema 3, about 9%. Here p99 falls in the 1 to 2 second bucket.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=histogram_quantile(0.99, sum(rate(prometheus_http_request_duration_seconds[5m])))'
# p99 over every handler, in seconds`,
        blocks: [...buckets({ focus: [5] }), ...requests([5])],
        rows: [...bucketRows({ focus: [5] }), row(['p99 rank', '9.9 of 10', 'in 1–2 s'], 'warning', 'estimate')],
      },
      {
        title: 'Count, sum and fractions',
        body: `<p>Functions read the other parts of the sample. <code>histogram_count</code> and <code>histogram_sum</code> return the count and the sum; <code>histogram_avg</code> divides them, the mean. <code>histogram_fraction(0, 0.1, …)</code> estimates the share of requests that took 0.1 s or less.</p>
<p>For our ten requests the fraction under 0.125 s is exact, 9 in 10, because 0.125 is a bucket bound. Apply <code>rate</code> first, then these functions.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=histogram_fraction(0, 0.1, sum(rate(prometheus_http_request_duration_seconds[5m])))'
# the share of requests answered within 0.1 s, between 0 and 1`,
        blocks: [...buckets({ focus: [0, 1] }), ...requests()],
        rows: [...bucketRows({ focus: [0, 1] }), row(['under 1/8 s', '0–125 ms', '9 of 10'], 'new', 'fraction')],
      },
    ],
  },
  takeaways: [
    'A native histogram takes its bounds from a fixed exponential grid: at schema n each bound is 2^(2^−n) times the one before, schemas −4 to 8.',
    'Each request counts in exactly one bucket, and only non-empty buckets are stored, so the range is unlimited at no cost.',
    'The whole histogram is one series of composite samples (count, sum, buckets), not one series per bucket.',
    'Stable since Prometheus 3.8, but scraping is off until scrape_native_histograms: true, and it needs the protobuf format.',
    'histogram_quantile, histogram_count, histogram_sum, histogram_avg and histogram_fraction read native histograms directly, without le.',
  ],
  further: [
    {
      label: 'Prometheus: native histograms specification',
      href: 'https://prometheus.io/docs/specs/native_histograms/',
    },
    { label: 'Prometheus 3.8.0 release notes', href: 'https://github.com/prometheus/prometheus/releases/tag/v3.8.0' },
    {
      label: 'Prometheus: histogram functions',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile',
    },
    {
      label: 'Prometheus: scrape configuration',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/configuration/#scrape_config',
    },
  ],
};
