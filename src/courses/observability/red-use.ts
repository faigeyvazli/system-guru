import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one service and the host it runs on, read with two checklists. Three floors, back to front: the requests
 * the service answered in the last second (one tile per request, red for a failure), the four golden signals of
 * the service (wide blocks, one per signal), and the host's resources read the USE way (rows cpu and mem, columns
 * util, sat, err). The service and the host stand beside their floors as pillars.
 */

const REQ_Y = 0;
const SIG_Y = 2.5;
const HOST_Y = 5;

const api = (focus = false) => pillar('api', -1.5, REQ_Y + 0.1, 'api', { kind: O.app, h: 1.2, focus });
const host = (focus = false) => pillar('host', -1.5, HOST_Y + 0.6, 'host', { kind: O.backend, h: 1.2, focus });

/** Requests answered in the last second: 'ok', 'err' (a 500) or 'wait' (queued, not answered yet). */
type Req = 'ok' | 'err' | 'wait';
const REQ_KIND = { ok: O.value, err: O.gone, wait: O.pending } as const;
const REQ_LABEL = { ok: '200', err: '500', wait: '…' } as const;
const requests = (states: Req[], focus: Req | null = null): Block[] =>
  states.map((s, i) => tup(`r${i + 1}`, i + 1, REQ_KIND[s], REQ_LABEL[s], { y0: REQ_Y, focus: s === focus }));

const ALL_OK: Req[] = ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'];
const ONE_ERR: Req[] = ['ok', 'ok', 'ok', 'err', 'ok', 'ok', 'ok', 'ok'];
const QUEUED: Req[] = ['ok', 'ok', 'ok', 'err', 'ok', 'ok', 'wait', 'wait'];

type Sig = 'traffic' | 'errors' | 'latency' | 'saturation';
const SIG_ORDER: Sig[] = ['traffic', 'errors', 'latency', 'saturation'];
const SIG_LABEL: Record<Sig, string> = {
  traffic: 'traffic',
  errors: 'errors',
  latency: 'latency',
  saturation: 'saturation',
};
/** The four golden signals as wide blocks, two tiles each; `hot` ones turn amber (near a limit). */
const signals = (shown: Sig[], focus: Sig[] = [], hot: Sig[] = []): Block[] =>
  SIG_ORDER.flatMap((s, i) =>
    shown.includes(s)
      ? [
          {
            id: `sig-${s}`,
            x: i * 2 + 0.14,
            y: SIG_Y + 0.14,
            w: 1.72,
            d: 0.72,
            h: 0.5,
            kind: hot.includes(s) ? O.pending : O.series,
            label: SIG_LABEL[s],
            focus: focus.includes(s),
          } satisfies Block,
        ]
      : [],
  );

/** The host read the USE way: rows cpu (back) and mem (front), columns util, sat, err. */
type Use = { id: string; col: number; row: 0 | 1; label: string; hot?: boolean };
const USE: Use[] = [
  { id: 'cpu-u', col: 1, row: 0, label: '85%' },
  { id: 'cpu-s', col: 2, row: 0, label: '6.2', hot: true },
  { id: 'cpu-e', col: 3, row: 0, label: '0' },
  { id: 'mem-u', col: 1, row: 1, label: '60%' },
  { id: 'mem-s', col: 2, row: 1, label: '0' },
  { id: 'mem-e', col: 3, row: 1, label: '0' },
];
const use = (focus: string[] = []): Block[] =>
  USE.map((u) =>
    tup(u.id, u.col, u.hot ? O.pending : O.value, u.label, { y0: HOST_Y + u.row, focus: focus.includes(u.id) }),
  );

/** Inspector: one row per golden signal, with the PromQL that reads it from Prometheus's own metrics. */
const SIG_ROW: Record<Sig, string[]> = {
  traffic: ['traffic', 'Rate', 'requests per second', '2.4/s'],
  errors: ['errors', 'Errors', 'share answered 5xx', '0%'],
  latency: ['latency', 'Duration', 'p99 of the histogram', '0.1 s'],
  saturation: ['saturation', '—', 'queries vs limit 20', '1 of 20'],
};
const sigRows = (shown: Sig[], focus?: Sig, hot: Sig[] = []): InspectorRow[] =>
  shown.map((s) =>
    row(
      SIG_ROW[s],
      hot.includes(s) ? 'warning' : s === focus ? 'new' : 'neutral',
      hot.includes(s) ? 'near limit' : s === focus ? 'this step' : 'read',
    ),
  );

const useRows = (focus?: 'cpu' | 'mem'): InspectorRow[] => [
  row(['cpu', 'Utilization', 'busy share', '85%'], focus === 'cpu' ? 'new' : 'neutral', 'resource'),
  row(['cpu', 'Saturation', 'load vs 4 CPUs', '6.2'], 'warning', 'queued'),
  row(['mem', 'Utilization', 'not available', '60%'], focus === 'mem' ? 'new' : 'neutral', 'resource'),
  row(['mem', 'Saturation', 'pages swapped in', '0/s'], focus === 'mem' ? 'new' : 'neutral', 'resource'),
];

export const lesson: Lesson = {
  slug: 'red-use',
  module: 'together',
  title: 'Four numbers for every service',
  summary:
    'Read one service with four numbers: how busy it is, how many requests fail, how long they take, and how full it is. These are the four golden signals; the RED method covers the first three for services, and the USE method checks every resource on the host.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16, node_exporter 1.x',
  prerequisites: ['A counter only goes up', 'Buckets instead of every request', 'Alert on what users feel'],
  scene: {
    floors: [
      { x: 0, y: REQ_Y, cols: 8, rows: 1, numbers: false, label: 'requests · last second' },
      { x: 0, y: SIG_Y, cols: 8, rows: 1, numbers: false, label: 'the service · 4 signals' },
      {
        x: 0,
        y: HOST_Y,
        cols: 3,
        rows: 2,
        colLabels: ['util', 'sat', 'err'],
        rowLabels: ['cpu', 'mem'],
      },
    ],
    legend: legend(
      ['app', 'service'],
      ['backend', 'host'],
      ['value', 'answered'],
      ['gone', 'failed'],
      ['pending', 'queued'],
      ['series', 'signal'],
    ),
    inspector: {
      title: 'Four golden signals',
      hint: 'read from Prometheus as a service and its host; all values are examples',
      columns: ['signal', 'method', 'what to read', 'value'],
    },
    steps: [
      {
        title: 'Four questions about a service',
        body: `<p>A service called <code>api</code> answers HTTP requests on one host. When someone says "the API feels slow", four questions come first: how busy is it, how many requests fail, how long do they take, and how close is it to its limit?</p>
<p>Google's SRE book calls these the four <em>golden signals</em>: traffic, errors, latency and saturation. Prometheus is a service too: it answers HTTP requests for its pages and queries. So the lab reads all four from Prometheus itself.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
# Prometheus scrapes its own /metrics every 15 s`,
        blocks: [api(true), host(), ...requests(ALL_OK)],
        rows: [],
      },
      {
        title: 'Traffic is requests per second',
        body: `<p>Traffic measures demand: for a web service, HTTP requests per second. Prometheus counts every request it answers in the counter <code>prometheus_http_requests_total</code>, with a label per handler and status code.</p>
<p><code>rate()</code> turns that counter into requests per second over the last 5 minutes, and <code>sum</code> adds the handlers together. Traffic alone is neither good nor bad. It gives the other three numbers their meaning: 10 errors a second is a crisis at 20 requests a second and noise at 20,000.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=sum(rate(prometheus_http_requests_total[5m]))'
# one number: requests per second, for example 0.07`,
        blocks: [api(), host(), ...requests(ALL_OK), ...signals(['traffic'], ['traffic'])],
        rows: sigRows(['traffic'], 'traffic'),
      },
      {
        title: 'Errors are a share of traffic',
        ask: {
          kind: 'choose',
          prompt:
            'In the lab, Prometheus has answered no 5xx request yet. What does the error ratio, 5xx requests per second divided by all requests per second, return?',
          options: ['<code>0</code>', 'An empty result', '<code>NaN</code>'],
          answer: 1,
          explain:
            'No series with a 5xx code exists yet, so the top of the division selects nothing, and dividing nothing by something gives an empty result, not 0.',
        },
        body: `<p>Errors count the requests that fail. Divide the failures by all requests and the number reads the same at any traffic: 1% is 1% at night and at noon. The same counter carries the status <code>code</code>, so a regular expression picks the 5xx answers.</p>
<p>In the lab the answer is an empty list, not 0. Prometheus has answered no 5xx yet, so no series with such a code exists, and dividing nothing by something gives nothing. The last lesson of this course comes back to empty answers.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  sum(rate(prometheus_http_requests_total{code=~"5.."}[5m]))
  / sum(rate(prometheus_http_requests_total[5m]))'
# "result":[]   no 5xx series yet`,
        blocks: [api(), host(), ...requests(ONE_ERR, 'err'), ...signals(['traffic', 'errors'], ['errors'])],
        rows: sigRows(['traffic', 'errors'], 'errors'),
      },
      {
        title: 'Latency is a percentile',
        body: `<p>Latency is how long requests take. An average hides the slow ones, so read a percentile from a histogram: the 99th percentile is the time 99% of requests stay under. Prometheus records its own request times in <code>prometheus_http_request_duration_seconds</code>.</p>
<p>The SRE book adds one warning: measure failed requests apart from successful ones. A database outage can make every request fail in 2 ms, and the latency chart then looks better than ever. Prometheus's histogram has no <code>code</code> label, so it cannot split them.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=histogram_quantile(0.99,
  sum(rate(prometheus_http_request_duration_seconds[5m])))'
# from 3.14 the image's config keeps this as a native histogram; before 3.14 use
# sum by (le) (rate(prometheus_http_request_duration_seconds_bucket[5m]))`,
        blocks: [api(), host(), ...requests(ONE_ERR), ...signals(['traffic', 'errors', 'latency'], ['latency'])],
        rows: sigRows(['traffic', 'errors', 'latency'], 'latency'),
      },
      {
        title: 'Saturation is how full it is',
        body: `<p>Saturation measures how close the service is to a limit: a queue, a pool of workers, memory. It matters because services slow down before they reach 100%: requests start to wait for a free worker.</p>
<p>Prometheus runs at most 20 queries at once by default (<code>--query.max-concurrency</code>). The gauge <code>prometheus_engine_queries</code> counts queries running or waiting, and <code>prometheus_engine_queries_concurrent_max</code> holds the limit. Their ratio says how full the query engine is. On the stage, two requests already wait in line.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  prometheus_engine_queries / prometheus_engine_queries_concurrent_max'
# for example 0.05: 1 query of 20`,
        blocks: [api(), host(), ...requests(QUEUED, 'wait'), ...signals(SIG_ORDER, ['saturation'], ['saturation'])],
        rows: sigRows(SIG_ORDER, 'saturation', ['saturation']),
      },
      {
        title: 'RED: the same three everywhere',
        ask: {
          kind: 'choose',
          prompt: 'The RED method gives every service three of the four golden signals. Which one does it leave out?',
          options: ['Traffic', 'Latency', 'Saturation'],
          answer: 2,
          explain:
            'RED is Rate, Errors and Duration: rate is traffic and duration is latency, so saturation is the golden signal it leaves out.',
        },
        body: `<p>Tom Wilkie's <em>RED method</em> picks three of the four for every request-driven service: Rate, Errors and Duration. Rate is traffic, Duration is latency. The golden signals are RED plus saturation.</p>
<p>The point is sameness. Give every service the same three charts, split by the same labels, and people can be on call for code they did not write. Grouped by <code>handler</code>, Prometheus shows which of its pages takes the traffic.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode \\
  'query=sum by (handler) (rate(prometheus_http_requests_total[5m]))'
# one series per handler, for example /metrics at about 0.07 per second`,
        blocks: [api(true), host(), ...requests(QUEUED), ...signals(['traffic', 'errors', 'latency'])],
        rows: sigRows(['traffic', 'errors', 'latency']),
      },
      {
        title: 'USE: three per resource',
        body: `<p>Brendan Gregg's <em>USE method</em> looks at the machine instead: for every resource, such as CPUs, memory, disks or network cards, check Utilization, Saturation and Errors. Utilization is the share of time the resource was busy. Saturation is the extra work it could not serve yet, usually waiting in a queue.</p>
<p>The node exporter reads these numbers from the Linux kernel and serves them as metrics. On Docker Desktop it reports the small Linux machine that runs your containers.</p>`,
        code: `docker run -d --name node -p 9100:9100 prom/node-exporter
curl -s localhost:9100/metrics | grep -c '^node_cpu_seconds_total'
# one counter per CPU and mode (idle, user, system, …)`,
        blocks: [api(), host(true), ...requests(QUEUED), ...signals(SIG_ORDER), ...use()],
        rows: useRows(),
      },
      {
        title: 'CPU and memory, the USE way',
        body: `<p>CPU utilization is 1 minus the idle share: the rate of <code>node_cpu_seconds_total</code> with <code>mode="idle"</code>, averaged over the CPUs. CPU saturation is the run queue. <code>node_load1</code>, the 1-minute load average, counts threads running or waiting to run; on Linux it also counts threads waiting for disk. Well above the number of CPUs, here 6.2 on 4, threads are queueing.</p>
<p>Memory utilization is <code>1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes</code>. Memory saturation shows as swapping: pages read back from swap, <code>node_vmstat_pswpin</code>. Errors are counters such as <code>node_network_receive_errs_total</code>.</p>`,
        code: `curl -s localhost:9100/metrics | grep -E '^node_(load1|memory_MemAvailable_bytes|vmstat_pswpin) '
# node_load1 0.42                          (for example)
# node_memory_MemAvailable_bytes 6.1e+09`,
        blocks: [api(), host(), ...requests(QUEUED), ...signals(SIG_ORDER), ...use(['cpu-u', 'cpu-s'])],
        rows: useRows('cpu'),
      },
      {
        title: 'Saturation joins the two views',
        body: `<p>Read together, the two methods tell one story. The host's CPU is saturated: runnable threads wait for a CPU. So requests to <code>api</code> wait too, latency climbs and, later, timeouts turn into errors. RED shows what users feel; USE shows which resource is the cause.</p>
<p>So the four numbers for every service are traffic, errors, latency and saturation, and every host under it gets USE. Alert on the first three, which users feel, and use saturation to see trouble coming.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=sum(rate(prometheus_http_requests_total[5m]))'
# traffic; errors, latency and saturation as in the steps above`,
        blocks: [
          api(true),
          host(true),
          ...requests(QUEUED, 'wait'),
          ...signals(SIG_ORDER, ['latency', 'saturation'], ['saturation']),
          ...use(['cpu-s']),
        ],
        rows: [...sigRows(SIG_ORDER, 'latency', ['saturation']), useRows()[1]],
      },
    ],
  },
  takeaways: [
    'The four golden signals for a service are traffic, errors, latency and saturation.',
    'RED (Rate, Errors, Duration) gives every request-driven service the same three charts; errors are a share of traffic and latency is a percentile.',
    'USE (Utilization, Saturation, Errors) checks every resource on a host: CPU, memory, disks, network.',
    'Saturation is the early warning: a resource with work waiting in a queue makes requests slow before they fail.',
    'An error ratio over a counter with no 5xx series is an empty result, not 0.',
  ],
  further: [
    {
      label: 'Google SRE book: the four golden signals',
      href: 'https://sre.google/sre-book/monitoring-distributed-systems/',
    },
    { label: 'Brendan Gregg: the USE method', href: 'https://www.brendangregg.com/usemethod.html' },
    {
      label: 'Grafana: the RED method',
      href: 'https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/',
    },
    {
      label: 'Prometheus: monitoring Linux with the node exporter',
      href: 'https://prometheus.io/docs/guides/node-exporter/',
    },
  ],
};
