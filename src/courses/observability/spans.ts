import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one trace on a timeline. The floor is 800 ms wide, one column per 100 ms; each row holds one level of the
 * tree, back to front: the root span (checkout serving POST /checkout), checkout's client span for the call to
 * payments, payments' server span for the same call, and payments' two INSERT spans (the first fails, the retry
 * works). Spans are wide flat blocks placed at their start time, as wide as they lasted, labelled with their duration in
 * ms (labels stay short so the parent arrows clear them). `points` links run from each
 * child to its parent. The three services stand behind as pillars; Jaeger stands to the left once spans reach it.
 */

const T0 = '1797000000';
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

/** A span on row `r` (0 = back) from `from` to `to`, in units of 100 ms. */
const span = (id: string, from: number, to: number, r: number, label: string, kind: Block['kind'], focus = false) => ({
  id,
  x: from + 0.14,
  y: r + 0.14,
  w: to - from - 0.28,
  d: 0.72,
  h: 0.5,
  kind,
  label,
  focus,
});

type Id = 'root' | 'cli' | 'srv' | 'db1' | 'db2';

const SPANS: Record<Id, { from: number; to: number; r: number; label: string }> = {
  root: { from: 0, to: 8, r: 0, label: '800' },
  cli: { from: 1, to: 7, r: 1, label: '600' },
  srv: { from: 1.5, to: 6.5, r: 2, label: '500' },
  db1: { from: 2, to: 4, r: 3, label: '200' },
  db2: { from: 4, to: 6, r: 3, label: '200' },
};

const spans = (shown: Id[], focus: Id[] = [], failed: Id[] = []): Block[] =>
  shown.map((id) => {
    const s = SPANS[id];
    return span(id, s.from, s.to, s.r, s.label, failed.includes(id) ? O.gone : O.value, focus.includes(id));
  });

const PARENT: Partial<Record<Id, Id>> = { cli: 'root', srv: 'cli', db1: 'srv', db2: 'srv' };
const parents = (shown: Id[]): Link[] =>
  shown.flatMap((id) => {
    const p = PARENT[id];
    return p && shown.includes(p) ? [{ id: `p-${id}`, from: id, to: p, kind: 'points' as const }] : [];
  });

const services = (focus: string[] = []): Block[] => [
  pillar('checkout', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus: focus.includes('checkout') }),
  pillar('payments', 3.4, -1.9, 'payments', { kind: O.app, h: 1.3, focus: focus.includes('payments') }),
  pillar('db', 6.2, -1.9, 'database', { kind: O.backend, h: 1.1, focus: focus.includes('db') }),
];
const jaeger = (focus = false) => pillar('jaeger', -1.6, 1.6, 'jaeger', { kind: O.component, h: 1.3, focus });

const ROW: Record<Id, string[]> = {
  root: ['POST /checkout', 'SERVER', '—', '0–800 ms'],
  cli: ['POST', 'CLIENT', '00f0…', '100–700 ms'],
  srv: ['POST /pay', 'SERVER', '5399…', '150–650 ms'],
  db1: ['INSERT payments', 'CLIENT', '5fb3…', '200–400 ms'],
  db2: ['INSERT payments', 'CLIENT', '5fb3…', '400–600 ms'],
};
const rows = (shown: Id[], current: Id[] = [], status = false): InspectorRow[] =>
  shown.map((id) => {
    if (status) return id === 'db1' ? row(ROW[id], 'dead', 'Error') : row(ROW[id], 'live', 'Unset');
    return current.includes(id) ? row(ROW[id], 'new', 'new') : row(ROW[id], 'live', 'ended');
  });

/** The OTLP/HTTP JSON request for one span, as a reader would paste it. */
const send = (service: string, fields: string) => `curl -s -o /dev/null -w '%{http_code}\\n' localhost:4318/v1/traces \\
  -H 'Content-Type: application/json' -d '{"resourceSpans":[{
  "resource":{"attributes":[{"key":"service.name","value":{"stringValue":"${service}"}}]},
  "scopeSpans":[{"spans":[{"traceId":"${TRACE}",
  ${fields}}]}]}]}'
# 200`;

const ns = (ms: number) => `"${T0}${String(ms * 1_000_000).padStart(9, '0')}"`;
const times = (from: number, to: number) => `"startTimeUnixNano":${ns(from)},"endTimeUnixNano":${ns(to)}`;

const ALL: Id[] = ['root', 'cli', 'srv', 'db1', 'db2'];

export const lesson: Lesson = {
  slug: 'spans',
  module: 'traces',
  title: 'One request, many services',
  summary:
    'Build the trace of one checkout request span by span, by hand, and send it to Jaeger: each timed operation, the IDs that tie them into a tree, what kind of work each one was, and which one failed. These are traces and spans.',
  minutes: 10,
  versions: 'OpenTelemetry specification 1.63, Jaeger 2.23',
  prerequisites: ['Logs, metrics and traces answer different questions'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 8,
        rows: 4,
        label: 'trace 4bf9… · ms',
        colLabels: ['0', '100', '200', '300', '400', '500', '600', '700'],
        rowLabels: ['chk', 'chk', 'pay', 'pay'],
      },
    ],
    legend: legend(['app', 'service'], ['component', 'Jaeger'], ['value', 'span'], ['gone', 'failed span']),
    inspector: {
      title: 'Spans of trace 4bf9…',
      hint: 'span IDs shortened to 4 characters; the pill shows the span’s state, later its status',
      columns: ['name', 'kind', 'parent', 'time'],
    },
    steps: [
      {
        title: 'One request, three services',
        body: `<p>A shop's <code>checkout</code> service handles <code>POST /checkout</code>. It calls <code>payments</code>, and <code>payments</code> writes a row to its database. The whole request takes 800 ms, and the user waits for all of it.</p>
<p>A log line in each service would say what that service did, but not which lines belong to this one request. A trace keeps them together. To build one by hand, start Jaeger, a tracing backend: it accepts traces on ports 4317 and 4318 and shows them on port 16686.</p>`,
        code: `docker run -d --name jaeger -p 16686:16686 -p 4317:4317 -p 4318:4318 \\
  jaegertracing/jaeger
# then open http://localhost:16686`,
        blocks: services(['checkout', 'payments', 'db']),
        rows: [],
      },
      {
        title: 'A span times one operation',
        body: `<p>A <em>span</em> records one operation: its name, when it started and when it ended. The first span here is <code>checkout</code> handling <code>POST /checkout</code>, from 0 to 800 ms.</p>
<p>Applications create spans with an OpenTelemetry SDK, which sends them in OTLP, the OpenTelemetry protocol. You can send one by hand: OTLP over HTTP accepts JSON on port 4318 at <code>/v1/traces</code>. In that JSON, times are nanoseconds since 1970 written as strings, and IDs are hex strings. A <code>200</code> means Jaeger accepted it.</p>`,
        code: send('checkout', `"spanId":"00f067aa0ba902b7","name":"POST /checkout","kind":2,\n  ${times(0, 800)}`),
        blocks: [...services(['checkout']), ...spans(['root'], ['root'])],
        rows: rows(['root'], ['root']),
      },
      {
        title: 'Trace ID and span ID',
        body: `<p>Every span carries two IDs. The <em>trace ID</em>, 16 random bytes written as 32 hex characters, names the whole request: every span of this request will share it. The span ID, 8 bytes or 16 hex characters, names this one span.</p>
<p>This span has no parent span, so it is the trace's root: the trace starts and ends with it. Jaeger can already show the trace by its ID, even though it holds a single span.</p>`,
        code: `curl -s localhost:16686/api/v3/traces/${TRACE} | head -c 200
# the trace as OTLP-style JSON; or open
# http://localhost:16686/trace/${TRACE}`,
        blocks: [...services(), ...spans(['root'], ['root'])],
        rows: rows(['root']),
      },
      {
        title: 'A child span names its parent',
        body: `<p>Before calling <code>payments</code>, <code>checkout</code> starts a second span for the outgoing call, from 100 to 700 ms. It gets a new span ID, the same trace ID, and a <em>parent span ID</em>: the ID of the root span, inside which the call happens.</p>
<p>Spans are not nested in the data. The backend builds the tree by matching each parent ID to a span ID; the arrow on the stage is that match. This span is named just <code>POST</code>: OpenTelemetry's HTTP conventions name a client span by its method when no URL template is known.</p>`,
        code: send(
          'checkout',
          `"spanId":"53995c3f42cd8ad8","parentSpanId":"00f067aa0ba902b7",\n  "name":"POST","kind":3,${times(100, 700)}`,
        ),
        blocks: [...services(['checkout']), ...spans(['root', 'cli'], ['cli'])],
        links: parents(['root', 'cli']),
        rows: rows(['root', 'cli'], ['cli']),
      },
      {
        title: 'The kind says which side',
        body: `<p><code>payments</code> receives the call and starts a span for handling it, with its own span ID and the call's span as parent. The two spans describe one call from two sides, and the <em>span kind</em> tells them apart: <code>CLIENT</code> for the caller, <code>SERVER</code> for the side that answers. The 100 ms between them is the network and waiting.</p>
<p>Three more kinds exist: <code>PRODUCER</code> and <code>CONSUMER</code> for a message sent to a queue and read later, and <code>INTERNAL</code>, the default, for work inside one process. In OTLP JSON the kind is a number: 1 internal, 2 server, 3 client, 4 producer, 5 consumer.</p>`,
        code: send(
          'payments',
          `"spanId":"5fb397be34d26b51","parentSpanId":"53995c3f42cd8ad8",\n  "name":"POST /pay","kind":2,${times(150, 650)}`,
        ),
        blocks: [...services(['payments']), ...spans(['root', 'cli', 'srv'], ['srv'])],
        links: parents(['root', 'cli', 'srv']),
        rows: rows(['root', 'cli', 'srv'], ['srv']),
      },
      {
        title: 'Attributes describe the work',
        body: `<p>A span can carry <em>attributes</em>: key–value pairs that describe the work. The database call from <code>payments</code> gets <code>db.system.name</code> = <code>postgresql</code> and <code>db.collection.name</code> = <code>payments</code>. OpenTelemetry's semantic conventions fix these names, so every tool reads them the same way.</p>
<p>Spans can also hold events, timestamped notes such as an exception. In 2026 OpenTelemetry began deprecating the span event API in favour of log records that carry the trace ID. This span also sets a status in its JSON; the next step explains it.</p>`,
        code: send(
          'payments',
          `"spanId":"7a085853722dc6d2","parentSpanId":"5fb397be34d26b51",
  "name":"INSERT payments","kind":3,${times(200, 400)},
  "attributes":[{"key":"db.system.name","value":{"stringValue":"postgresql"}},
    {"key":"db.collection.name","value":{"stringValue":"payments"}}],
  "status":{"code":2,"message":"timeout"}`,
        ),
        blocks: [...services(['db']), ...spans(['root', 'cli', 'srv', 'db1'], ['db1'])],
        links: parents(['root', 'cli', 'srv', 'db1']),
        rows: rows(['root', 'cli', 'srv', 'db1'], ['db1']),
      },
      {
        title: 'Status marks a failure',
        body: `<p>Every span ends with a <em>status</em>. <code>Unset</code>, the default, means it completed without a known error. <code>Error</code> means it failed. <code>Ok</code> means the code explicitly marked it as fine, and is rarely needed. In OTLP JSON they are 0, 2 and 1.</p>
<p>The first <code>INSERT</code> timed out after 200 ms, so its status is <code>Error</code> with the message "timeout". <code>payments</code> retried, and the second <code>INSERT</code> worked. The trace shows what no single log line could: the request succeeded, but 200 of its 800 ms went to a failed attempt.</p>`,
        code: send(
          'payments',
          `"spanId":"e457b5a2e4d86bd1","parentSpanId":"5fb397be34d26b51",\n  "name":"INSERT payments","kind":3,${times(400, 600)}`,
        ),
        ask: {
          kind: 'choose',
          prompt:
            'The first <code>INSERT</code> timed out and the retry worked, so checkout answers the user normally. What status does the root span <code>POST /checkout</code> end with?',
          options: ['<code>Error</code>', '<code>Unset</code>', '<code>Ok</code>'],
          answer: 1,
          explain:
            "A span's status is set only by the code that runs it; a child's <code>Error</code> does not spread to its parent, so the root stays <code>Unset</code>.",
        },
        blocks: [...services(['db']), ...spans(ALL, ['db1', 'db2'], ['db1'])],
        links: parents(ALL),
        rows: rows(ALL, [], true),
      },
      {
        title: 'Spans travel separately',
        body: `<p>No service sends a whole trace. Each SDK exports its own spans after they end, usually in batches, so <code>payments</code> may report its spans before <code>checkout</code> has ended the root. Jaeger collects spans by trace ID and builds the tree from the parent IDs.</p>
<p>If one service on the path is not instrumented, or its spans are lost, the tree has a hole: a span whose parent never arrives, and children that hang from nothing. A trace is only as complete as the least instrumented service the request passed through.</p>`,
        code: `curl -s localhost:16686/api/v3/services
# the service names Jaeger has seen spans from,
# checkout and payments among them`,
        ask: {
          kind: 'pick',
          prompt:
            'Each SDK exports a span only after the span ends. Which span ends last, so it is the last one ready to export?',
          answer: 'root',
          explain:
            'The root span ends at 800 ms, after every span inside it, so payments may have exported its spans before checkout can export the root.',
        },
        blocks: [...services(), jaeger(true), ...spans(ALL, [], ['db1'])],
        links: parents(ALL),
        rows: rows(ALL, [], true),
      },
    ],
  },
  takeaways: [
    'A span is one timed operation: a name, a start, an end, a kind, attributes and a status.',
    'All spans of one request share a 32-hex-character trace ID; each has its own 16-character span ID.',
    'The tree comes only from parent span IDs; the root span has none.',
    'CLIENT and SERVER spans describe the same call from both sides; the gap between them is the network and queueing.',
    'Each service exports its own spans; the backend joins them by trace ID, and an uninstrumented hop leaves a hole.',
  ],
  further: [
    { label: 'OpenTelemetry: traces', href: 'https://opentelemetry.io/docs/concepts/signals/traces/' },
    { label: 'OpenTelemetry Protocol (OTLP) specification', href: 'https://opentelemetry.io/docs/specs/otlp/' },
    { label: 'Semantic conventions: HTTP spans', href: 'https://opentelemetry.io/docs/specs/semconv/http/http-spans/' },
    {
      label: 'Semantic conventions: database spans',
      href: 'https://opentelemetry.io/docs/specs/semconv/database/database-spans/',
    },
  ],
};
