import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one failed checkout request, seen three ways. Three floors, back to front: log lines (one tile per line),
 * metric samples (one tile per 15 s scrape of an error counter), and the request's trace (spans as wide blocks:
 * the root span on the first row, the payment call under it). The checkout and payments services stand behind as
 * pillars. Steps fill one floor at a time, then join them by trace ID.
 */

const LOGS_Y = 0;
const METRICS_Y = 2.5;
const TRACE_Y = 5;

const services = (focus = false): Block[] => [
  pillar('checkout', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus }),
  pillar('payments', 3.2, -1.9, 'payments', { kind: O.app, h: 1.3 }),
];

const LINES = [
  { id: 'l1', label: 'INFO' },
  { id: 'l2', label: 'INFO' },
  { id: 'l3', label: 'ERR' },
  { id: 'l4', label: 'INFO' },
];
const logs = (focus: string[] = []): Block[] =>
  LINES.map((l, i) =>
    tup(l.id, i + 1, l.label === 'ERR' ? O.gone : O.value, l.label, { y0: LOGS_Y, focus: focus.includes(l.id) }),
  );

/** The error counter at four scrapes, 15 s apart: it goes from 3 to 4 when the failed request is counted. */
const SAMPLES = ['3', '3', '4', '4'];
const metrics = (focus = false): Block[] =>
  SAMPLES.map((v, i) => tup(`s${i + 1}`, i + 1, O.value, v, { y0: METRICS_Y, focus: focus && i === 2 }));

const span = (
  id: string,
  x: number,
  y: number,
  w: number,
  label: string,
  kind: Block['kind'],
  focus = false,
): Block => ({
  id,
  x: x + 0.14,
  y: y + 0.14,
  w,
  d: 0.72,
  h: 0.5,
  kind,
  label,
  focus,
});
const trace = (focus: string[] = []): Block[] => [
  span('root', 0, TRACE_Y, 5.72, 'checkout 2.3 s', O.value, focus.includes('root')),
  span('pay', 0.5, TRACE_Y + 1, 4.6, 'payments 2.1 s', O.gone, focus.includes('pay')),
];

type Signal = 'logs' | 'metrics' | 'traces';
const SIGNAL: Record<Signal, string[]> = {
  logs: ['logs', 'what happened, in words', 'traffic'],
  metrics: ['metrics', 'how many, how fast, over time', 'number of series'],
  traces: ['traces', 'where one request spent its time', 'traffic, unless sampled'],
};
const signals = (shown: Signal[], focus?: Signal): InspectorRow[] =>
  shown.map((s) => row(SIGNAL[s], s === focus ? 'new' : 'neutral', s === focus ? 'this step' : 'seen'));

export const lesson: Lesson = {
  slug: 'three-signals',
  module: 'signals',
  title: 'Logs, metrics and traces answer different questions',
  summary:
    'Follow one slow, failed checkout request and record it three ways: as log lines, as a counter that goes up, and as a trace of timed steps. See what each one answers, what it costs, and how an ID joins them.',
  minutes: 9,
  versions: 'Prometheus 3.5 to 3.16, W3C Trace Context',
  prerequisites: [],
  scene: {
    floors: [
      { x: 0, y: LOGS_Y, cols: 6, rows: 1, numbers: false, label: 'logs' },
      { x: 0, y: METRICS_Y, cols: 6, rows: 1, numbers: false, label: 'metrics · every 15 s' },
      { x: 0, y: TRACE_Y, cols: 6, rows: 2, numbers: false, label: 'one trace' },
    ],
    legend: legend(['app', 'service'], ['value', 'recorded'], ['gone', 'error']),
    inspector: {
      title: 'Three signals',
      hint: 'what each signal records about the same request',
      columns: ['signal', 'answers', 'cost grows with'],
    },
    steps: [
      {
        title: 'One request goes wrong',
        body: `<p>A shop's <code>checkout</code> service calls <code>payments</code>. One request takes 2.3 seconds and ends with an HTTP 500 error. A user is waiting, and later someone will ask what happened.</p>
<p>There are three common ways to record it, called the three <em>signals</em>: logs, metrics and traces. To try them as you read, start Prometheus in Docker. Its default configuration collects its own numbers every 15 seconds, so it has data at once.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
# then open http://localhost:9090`,
        blocks: services(true),
        rows: [],
      },
      {
        title: 'A log line records one event',
        body: `<p>A <em>log</em> is a line of text that a program writes when something happens: started, saved an order, timed out. Each line carries a time, a level such as <code>INFO</code> or <code>ERROR</code>, a message and any fields the programmer added.</p>
<p>The <code>checkout</code> service writes four lines for this request, one of them an error: "payment timed out after 2 s". Prometheus logs the same way; its lines are in <em>logfmt</em>, <code>key=value</code> pairs.</p>`,
        code: `docker logs prom 2>&1 | grep -m1 retention
# time=… level=INFO source=main.go:… msg="No time or size retention was set
#   so using the default time retention" duration=15d   (for example)`,
        blocks: [...services(), ...logs(['l3'])],
        rows: signals(['logs'], 'logs'),
      },
      {
        title: 'Logs grow with traffic',
        body: `<p>Logs answer "what happened to this request?" in as much detail as the code wrote down. The price is volume: every request writes its own lines, so 1,000 requests a second write thousands of lines a second.</p>
<p>Counting is slow, too. To learn how many checkouts failed in the last hour, a tool must read every line from that hour and match the error text. The count is right only if every programmer wrote the error the same way.</p>`,
        code: `docker logs prom 2>&1 | grep -c 'level=INFO'
# reads every line to count them`,
        blocks: [...services(), ...logs()],
        rows: signals(['logs'], 'logs'),
      },
      {
        title: 'A metric is a number',
        body: `<p>A <em>metric</em> is a number the service keeps in memory and exposes for collection, such as "HTTP requests answered with 500, so far". Prometheus reads it every 15 seconds and stores each reading, called a sample, with its time.</p>
<p>The failed request adds 1 to the counter, so the samples read 3, 3, 4, 4. Prometheus counts its own requests the same way, and you can read the live numbers on its <code>/metrics</code> page.</p>`,
        code: `curl -s localhost:9090/metrics | grep '^prometheus_http_requests_total' | head -3
# prometheus_http_requests_total{code="200",handler="/metrics"} 42   (for example)`,
        blocks: [...services(), ...logs(), ...metrics(true)],
        rows: signals(['logs', 'metrics'], 'metrics'),
      },
      {
        title: 'Metrics count cheaply, lose detail',
        body: `<p>A metric costs one sample per scrape whether the service handled 10 requests or 10,000. So "how many errors per second over the last week?" is a quick query over about 40,000 numbers.</p>
<p>The counter cannot say which request failed, who sent it or why. It only knows that the count went from 3 to 4. Metrics tell you that something is wrong and when it started; they rarely tell you why.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=rate(prometheus_http_requests_total[5m])'
# one number per series: requests per second over 5 minutes`,
        ask: {
          kind: 'choose',
          prompt:
            'Over the next 15 seconds <code>checkout</code> handles 10,000 requests instead of 10. How many samples does the next scrape add to the error counter?',
          options: ['One, as before', 'One per request', 'One per failed request'],
          answer: 0,
          explain:
            'A metric costs one sample per scrape whatever the traffic, so a week of the error counter is about 40,000 numbers, a quick query.',
        },
        blocks: [...services(), ...logs(), ...metrics()],
        rows: signals(['logs', 'metrics'], 'metrics'),
      },
      {
        title: 'A trace follows one request',
        body: `<p>A <em>trace</em> records the path of one request through the services it touched. Each timed piece of work is a span: <code>checkout</code> handling the request is one span, its call to <code>payments</code> is another, nested inside it.</p>
<p>The services know they work on the same request because each call carries a trace ID. The W3C standard puts it in a <code>traceparent</code> header: a version, a 32-character trace ID, the caller's span ID and flags.</p>`,
        code: `curl -H 'traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' \\
  http://checkout.example/api/checkout
# a service instrumented with OpenTelemetry joins this trace`,
        blocks: [...services(true), ...logs(), ...metrics(), ...trace(['root'])],
        rows: signals(['logs', 'metrics', 'traces'], 'traces'),
      },
      {
        title: 'The trace shows where time went',
        body: `<p>Laid out on a timeline, the spans answer the question the other two could not: of the 2.3 seconds, 2.1 went to waiting for <code>payments</code>. The slow part has a name and a duration.</p>
<p>Traces cost per request, like logs, so busy systems keep only some of them, for example 1 in 100. That choice is called sampling, and a later lesson shows how to choose which traces to keep.</p>`,
        code: `echo 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01 | tr - '\\n'
# 00                                 version
# 4bf92f3577b34da6a3ce929d0e0e4736   trace ID
# 00f067aa0ba902b7                   parent span ID
# 01                                 flags: sampled`,
        blocks: [...services(), ...logs(), ...metrics(), ...trace(['pay'])],
        rows: signals(['logs', 'metrics', 'traces'], 'traces'),
      },
      {
        title: 'One ID joins all three',
        body: `<p>The signals work best together. Write the trace ID into every log line, and the error line leads to its trace. Prometheus can also store an <em>exemplar</em> with a sample: the trace ID of one request that sample counted.</p>
<p>A common path: a metric shows errors rising, an exemplar opens one failed trace, the trace names the slow span, and that span's log lines say why. Exemplar storage is off by default in Prometheus.</p>`,
        code: `docker rm -f prom && docker run -d --name prom -p 9090:9090 prom/prometheus \\
  --config.file=/etc/prometheus/prometheus.yml --enable-feature=exemplar-storage
curl -s localhost:9090/api/v1/query_exemplars --data-urlencode 'query=up'
# empty here: Prometheus's own metrics carry no exemplars`,
        ask: {
          kind: 'choose',
          prompt:
            'The error log line and the trace belong to the same request. What lets the line lead straight to its trace?',
          options: [
            'The trace ID written into the line',
            'The time the line was written',
            'The <code>ERROR</code> level on the line',
          ],
          answer: 0,
          explain:
            'Write the trace ID from the <code>traceparent</code> header into every log line, and each line leads to the trace of the request that wrote it.',
        },
        blocks: [...services(), ...logs(['l3']), ...metrics(true), ...trace(['root'])],
        rows: signals(['logs', 'metrics', 'traces']),
      },
    ],
  },
  takeaways: [
    'Logs record events in words; they answer "what happened" and grow with traffic.',
    'Metrics are numbers sampled over time; they cost the same at any traffic and tell you that something changed, not why.',
    'Traces follow one request through every service as timed spans; they show where the time went, and busy systems keep only a sample.',
    'A trace ID passed in the W3C traceparent header joins the signals: in log lines, and in exemplars on metric samples.',
  ],
  further: [
    { label: 'Prometheus: overview', href: 'https://prometheus.io/docs/introduction/overview/' },
    {
      label: 'OpenTelemetry: observability primer',
      href: 'https://opentelemetry.io/docs/concepts/observability-primer/',
    },
    { label: 'W3C Trace Context', href: 'https://www.w3.org/TR/trace-context/' },
    { label: 'Prometheus: exemplar storage', href: 'https://prometheus.io/docs/prometheus/latest/feature_flags/' },
  ],
};
