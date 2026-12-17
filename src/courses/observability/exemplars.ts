import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: five buckets of a latency histogram on the back floor (y 0), one column each (le 0.1 … +Inf), drawn as
 * pillars whose height grows with their cumulative count. The row in front of them holds each bucket's exemplar: a
 * flat block labelled with the first 4 hex characters of its trace ID. The front floor (y 5) is the trace one
 * exemplar names, once it is opened: checkout's root span and its payments call, labelled in ms. The app stands left
 * of the histogram, Prometheus to its right, Jaeger beside the trace.
 */

const TY = 5;
const LE = ['0.1', '0.25', '0.5', '1', '+Inf'];
const COUNTS = [410, 720, 910, 990, 1000];

/** Bucket n (1-based) as a pillar on the back row; height follows its count. */
const buckets = (focus: number[] = []): Block[] =>
  COUNTS.map((c, i) => ({
    id: `b${i + 1}`,
    x: i + 0.14,
    y: 0.14,
    w: 0.72,
    d: 0.72,
    h: 1 + (c / 1000) * 0.8,
    kind: O.bucket,
    label: String(c),
    focus: focus.includes(i + 1),
  }));

type Ex = { id: string; trace: string; value: string };
const FIRST: Ex[] = [
  { id: 'e1', trace: 'a1c3', value: '0.09' },
  { id: 'e2', trace: '7e20', value: '0.19' },
  { id: 'e3', trace: '5d9b', value: '0.41' },
  { id: 'e4', trace: '9f3a', value: '0.84' },
  { id: 'e5', trace: 'c08e', value: '12' },
];
/** After a newer request lands in the 0.5 bucket, its exemplar replaces the old one. */
const LATER: Ex[] = FIRST.map((e) => (e.id === 'e3' ? { id: 'e3b', trace: '2b6e', value: '0.33' } : e));

/** Each bucket's exemplar on the row in front of it. */
const exemplars = (set: Ex[], focus: string[] = []): Block[] =>
  set.map((e, i) => ({
    id: e.id,
    x: i + 0.14,
    y: 1.14,
    w: 0.72,
    d: 0.72,
    h: 0.3,
    kind: O.series,
    label: e.trace,
    focus: focus.includes(e.id),
  }));

const span = (id: string, from: number, to: number, r: number, label: string, focus = false): Block => ({
  id,
  x: from + 0.14,
  y: TY + r + 0.14,
  w: to - from - 0.28,
  d: 0.72,
  h: 0.5,
  kind: O.value,
  label,
  focus,
});
const trace = (focus = false): Block[] => [span('root', 0, 8, 0, '840', focus), span('pay', 0.4, 7.8, 1, '800', focus)];
const traceLinks: Link[] = [
  { id: 'opens', from: 'e4', to: 'root', kind: 'points' },
  { id: 'parent', from: 'pay', to: 'root', kind: 'points' },
];

const actors = (opts: { prom?: boolean; jaeger?: boolean; focus?: string[] } = {}): Block[] => {
  const f = (id: string) => opts.focus?.includes(id) ?? false;
  return [
    pillar('app', -1.8, 0.6, 'checkout', { kind: O.app, h: 1.3, focus: f('app') }),
    ...(opts.prom ? [pillar('prom', 5.8, -1.2, 'prometheus', { kind: O.component, h: 1.3, focus: f('prom') })] : []),
    ...(opts.jaeger
      ? [pillar('jaeger', -1.6, TY + 0.6, 'jaeger', { kind: O.component, h: 1.3, focus: f('jaeger') })]
      : []),
  ];
};

/** One inspector row per bucket; `set` gives the exemplars, or none yet. */
const rows = (set: Ex[] | null, current: string[] = []): InspectorRow[] =>
  LE.map((le, i) => {
    const e = set?.[i];
    const cells = [`le ${le}`, String(COUNTS[i]), e ? `${e.trace}…` : '—', e ? e.value : '—'];
    if (!e) return row(cells, 'frozen', 'count');
    return current.includes(e.id) ? row(cells, 'new', 'new') : row(cells, 'key', 'example');
  });

const OM = `curl -s -H 'Accept: application/openmetrics-text' localhost:8000/metrics`;

export const lesson: Lesson = {
  slug: 'exemplars',
  module: 'traces',
  title: 'From a slow point on a chart to its trace',
  summary:
    'Give each bucket of a latency histogram the trace ID of one request it counted, store those IDs in Prometheus, and follow one from a slow point on a chart to the trace that explains it. These are exemplars.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16, OpenTelemetry specification 1.63',
  prerequisites: ['Buckets instead of every request', 'One request, many services', 'Keeping one trace in a hundred'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 5,
        rows: 2,
        label: 'checkout_seconds',
        colLabels: LE,
        rowLabels: ['count', 'ex.'],
      },
      { x: 0, y: TY, cols: 8, rows: 2, numbers: false, label: 'trace 9f3a… · ms' },
    ],
    legend: legend(
      ['app', 'service'],
      ['component', 'Prometheus, Jaeger'],
      ['bucket', 'bucket count'],
      ['series', 'exemplar'],
      ['value', 'span'],
    ),
    inspector: {
      title: 'Buckets of checkout_seconds',
      hint: 'cumulative counts and exemplars are examples; trace IDs shortened',
      columns: ['bucket', 'count', 'trace ID', 'value'],
    },
    steps: [
      {
        title: 'A slow point on a chart',
        body: `<p>A dashboard shows the 99th percentile of checkout latency jumping to 0.84 s at 14:05. The line comes from a histogram: <code>checkout_seconds</code> counts requests in buckets by duration, and <code>histogram_quantile</code> estimates the percentile from those counts.</p>
<p>You want one real request behind that point, and its trace. To try it, run a small Python app that records a random latency every 100 ms into a histogram with the official Prometheus client. The stage shows 5 of its 15 default buckets.</p>`,
        code: `docker network create lab
docker run -d --name app --network lab -p 8000:8000 python:3.13-slim sh -c '
pip install -q prometheus-client && python -u -c "
import random, secrets, time
from prometheus_client import Histogram, start_http_server
h = Histogram(\\"checkout_seconds\\", \\"Checkout time\\")
start_http_server(8000)
while True:
    h.observe(random.expovariate(5), {\\"trace_id\\": secrets.token_hex(16)})
    time.sleep(0.1)
"'`,
        blocks: [...actors({ focus: ['app'] }), ...buckets()],
        rows: rows(null),
      },
      {
        title: 'A bucket only counts',
        body: `<p>Each bucket is a counter: how many requests took at most its <code>le</code> value. The counts are cumulative, so the 1-second bucket includes everything in the 0.5-second one, and <code>+Inf</code> counts every request.</p>
<p>That is why a histogram is cheap: 1,000 requests or 10 million, it is the same 15 numbers. It is also why it cannot answer the question. A count of 990 remembers no request, no user and no trace.</p>`,
        code: `curl -s localhost:8000/metrics | grep '^checkout_seconds_bucket' | head -3
# checkout_seconds_bucket{le="0.005"} 3.0   (for example)`,
        blocks: [...actors(), ...buckets([4])],
        rows: rows(null),
      },
      {
        title: 'An exemplar is one example',
        body: `<p>An <em>exemplar</em> is a reference to one request that a sample counted: a small label set, usually just <code>trace_id</code>, plus the measured value and, optionally, a time. The OpenMetrics format writes it after the bucket line, behind a <code>#</code>.</p>
<p>The app passes a trace ID with every observation, and the client keeps it on the bucket the value fell into. The 1-second bucket now carries trace <code>9f3a…</code>, a request that took 0.84 s. Plain Prometheus text format has no place for exemplars, so ask for OpenMetrics.</p>`,
        code: `${OM} | grep '_bucket.*#' | head -3
# checkout_seconds_bucket{le="0.005"} 3.0 # {trace_id="…"} 0.0041 …   (for example)`,
        blocks: [...actors(), ...buckets(), ...exemplars(FIRST, ['e4'])],
        rows: rows(FIRST, ['e4']),
      },
      {
        title: 'One per bucket, newest wins',
        body: `<p>OpenMetrics allows at most one exemplar per bucket, and its value must fall inside that bucket. The label set is limited to 128 characters, enough for a trace ID and little else.</p>
<p>So an exemplar is a sample of one, not a record of every request. The Python client keeps the most recent: when a new request lands in the 0.5-second bucket, trace <code>2b6e…</code> replaces <code>5d9b…</code>. Run the command twice and the trace ID changes.</p>`,
        code: `for i in 1 2; do ${OM} | grep 'le="0.5"'; sleep 1; done
# two lines with the same bucket and different trace_id values`,
        ask: {
          kind: 'pick',
          prompt:
            'The Python client records a new request that took 0.33 s, with trace <code>2b6e…</code>. Which exemplar on stage does it replace?',
          answer: 'e3',
          explain:
            '0.33 s falls between 0.25 and 0.5, so the client keeps its exemplar on the 0.5 bucket, where the newest one replaces <code>5d9b…</code>.',
        },
        blocks: [...actors(), ...buckets([3]), ...exemplars(LATER, ['e3b'])],
        rows: rows(LATER, ['e3b']),
      },
      {
        title: 'Prometheus stores them if asked',
        body: `<p>Prometheus ignores exemplars unless started with <code>--enable-feature=exemplar-storage</code>, still an experimental feature in 3.x. It then keeps them in one circular buffer in memory, shared by all series: <code>max_exemplars</code>, 100,000 by default. An exemplar holding only a trace ID takes about 100 bytes.</p>
<p>Exemplars are also written to the write-ahead log, so a restart keeps them for as long as the log does. They are not compacted into long-term blocks; old ones are simply overwritten by new ones.</p>`,
        code: `printf 'global: { scrape_interval: 15s }\\nscrape_configs:\\n  - { job_name: app, static_configs: [{ targets: ["app:8000"] }] }\\n' > prom.yml
docker rm -f prom; docker run -d --name prom --network lab -p 9090:9090 \\
  -v "$PWD/prom.yml:/etc/prometheus/prometheus.yml" prom/prometheus \\
  --config.file=/etc/prometheus/prometheus.yml --enable-feature=exemplar-storage`,
        blocks: [...actors({ prom: true, focus: ['prom'] }), ...buckets(), ...exemplars(LATER)],
        rows: rows(LATER),
      },
      {
        title: 'Query exemplars by series',
        body: `<p>The HTTP API has its own endpoint, <code>/api/v1/query_exemplars</code>, marked experimental. It takes a PromQL selector and a time range and returns, for each series, its labels and the exemplars stored in that range: the trace ID labels, the value and the timestamp.</p>
<p>Ask for the bucket series of <code>checkout_seconds</code>. Each <code>le</code> series comes back with the exemplars Prometheus kept from its scrapes, so the 1-second bucket answers with trace <code>9f3a…</code> among others.</p>`,
        code: `curl -s localhost:9090/api/v1/query_exemplars \\
  --data-urlencode 'query=checkout_seconds_bucket'
# {"status":"success","data":[{"seriesLabels":{…,"le":"1.0"},
#   "exemplars":[{"labels":{"trace_id":"…"},"value":"…","timestamp":…}]}, …]}`,
        blocks: [...actors({ prom: true }), ...buckets([4]), ...exemplars(LATER, ['e4'])],
        rows: rows(LATER, ['e4']),
      },
      {
        title: 'Only sampled traces should count',
        body: `<p>An exemplar is only useful if its trace was kept. OpenTelemetry SDKs handle this by default: their exemplar filter, <code>trace_based</code>, records an exemplar only for a measurement made inside a sampled span. With a Prometheus client library, your code passes the trace ID itself, as the lab app does, so pass it only when the span is sampled.</p>
<p>Tail sampling breaks the guarantee: the SDK saw a sampled span, but the Collector may drop the trace later, and the exemplar then names a trace nobody stored.</p>`,
        code: `export OTEL_METRICS_EXEMPLAR_FILTER=trace_based
# the default; always_on and always_off are the other choices`,
        ask: {
          kind: 'choose',
          prompt:
            "An OpenTelemetry SDK records an exemplar inside a sampled span. Later the Collector's tail sampling drops that trace. What does the exemplar name then?",
          options: ['A trace that nobody stored', 'The nearest trace that was kept', 'Nothing: Prometheus deletes it'],
          answer: 0,
          explain:
            'The SDK only knew the span was sampled; nothing tells Prometheus the Collector dropped the trace later, so the exemplar names a trace nobody stored.',
        },
        blocks: [...actors({ prom: true, focus: ['app'] }), ...buckets(), ...exemplars(LATER, ['e4'])],
        rows: rows(LATER, ['e4']),
      },
      {
        title: 'From the point to the trace',
        body: `<p>Grafana can draw the exemplars of a Prometheus query on a graph as points; hovering one shows its trace ID, and a link opens that trace in a tracing data source such as Jaeger. Without Grafana, take the ID from the API and open it yourself.</p>
<p>Trace <code>9f3a…</code> answers what the chart could not: of its 840 ms, 800 went to the call to <code>payments</code>. The lab's trace IDs are random, so Jaeger holds no traces for them; a real instrumented app sends both.</p>`,
        code: `id=$(curl -s localhost:9090/api/v1/query_exemplars --data-urlencode 'query=checkout_seconds_bucket' |
  grep -o '"trace_id":"[^"]*"' | head -1 | cut -d'"' -f4)
echo "http://localhost:16686/trace/$id"`,
        blocks: [
          ...actors({ prom: true, jaeger: true, focus: ['jaeger'] }),
          ...buckets(),
          ...exemplars(LATER, ['e4']),
          ...trace(true),
        ],
        links: traceLinks,
        rows: rows(LATER, ['e4']),
      },
    ],
  },
  takeaways: [
    'A histogram bucket only counts; it cannot say which request made a point on the chart slow.',
    'An exemplar attaches one trace ID, a value and a time to a bucket sample; OpenMetrics allows one per bucket.',
    'Prometheus stores exemplars only with --enable-feature=exemplar-storage, in a fixed in-memory buffer (100,000 by default) and the WAL.',
    'OpenTelemetry SDKs record exemplars only inside sampled spans by default; tail sampling can still drop the trace an exemplar names.',
  ],
  further: [
    { label: 'Prometheus: exemplar storage', href: 'https://prometheus.io/docs/prometheus/latest/feature_flags/' },
    { label: 'Prometheus: querying exemplars', href: 'https://prometheus.io/docs/prometheus/latest/querying/api/' },
    { label: 'OpenMetrics specification', href: 'https://prometheus.io/docs/specs/om/open_metrics_spec/' },
    { label: 'OpenTelemetry metrics SDK: exemplars', href: 'https://opentelemetry.io/docs/specs/otel/metrics/sdk/' },
  ],
};
