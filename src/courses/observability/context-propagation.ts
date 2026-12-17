import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: the traceparent header on the wire at the back (y 0): version on tile 1, the trace ID across tiles 2–5, the
 * parent ID across tiles 6–7, the flags on tile 8. The spans of one order in front (y 3), one tile each, labelled
 * with the first 4 hex characters of their span ID: checkout's root and client spans, payments' server and producer
 * spans, and the ledger worker's consumer span. `points` links run from each span to its parent, and from the
 * header's parent ID to the span it names. The services and the Kafka broker stand behind as pillars.
 */

const SY = 3;
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

const services = (focus: string[] = []): Block[] => [
  pillar('checkout', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus: focus.includes('checkout') }),
  pillar('payments', 2.9, -1.9, 'payments', { kind: O.app, h: 1.3, focus: focus.includes('payments') }),
  pillar('kafka', 5.2, -1.9, 'kafka', { kind: O.backend, h: 1.1, focus: focus.includes('kafka') }),
  pillar('ledger', 7.4, -1.9, 'ledger', { kind: O.app, h: 1.3, focus: focus.includes('ledger') }),
];

/** A header field spanning tiles from..to on the header floor. */
const field = (id: string, from: number, to: number, label: string, kind: Block['kind'], focus = false): Block => ({
  id,
  x: from - 1 + 0.14,
  y: 0.14,
  w: to - from + 1 - 0.28,
  d: 0.72,
  h: 0.4,
  kind,
  label,
  focus,
});

type F = 'ver' | 'tid' | 'pid' | 'flg';
/** The header as it travels: the parent ID it carries, the flags, and which fields to highlight. */
const header = (parent: string, focus: F[] = [], flags = '01'): Block[] => [
  field('ver', 1, 1, '00', O.other, focus.includes('ver')),
  field('tid', 2, 5, '4bf92f35…', O.series, focus.includes('tid')),
  field('pid', 6, 7, `${parent}…`, O.position, focus.includes('pid')),
  field('flg', 8, 8, flags, flags === '01' ? O.value : O.ending, focus.includes('flg')),
];

type S = 'root' | 'cli' | 'srv' | 'pro' | 'con';
const SPAN: Record<S, { tile: number; label: string; parent?: S }> = {
  root: { tile: 3, label: '00f0' },
  cli: { tile: 4, label: '5399', parent: 'root' },
  srv: { tile: 5, label: '5fb3', parent: 'cli' },
  pro: { tile: 6, label: 'b7ad', parent: 'srv' },
  con: { tile: 8, label: 'f1e0', parent: 'pro' },
};
const spans = (shown: S[], focus: S[] = [], broken: S[] = []): Block[] =>
  shown.map((s) =>
    tup(s, SPAN[s].tile, broken.includes(s) ? O.gone : O.value, SPAN[s].label, {
      y0: SY,
      focus: focus.includes(s),
    }),
  );
const parents = (shown: S[], cut: S[] = []): Link[] =>
  shown.flatMap((s) => {
    const p = SPAN[s].parent;
    return p && shown.includes(p) && !cut.includes(s)
      ? [{ id: `p-${s}`, from: s, to: p, kind: 'points' as const }]
      : [];
  });
const names = (to: S): Link => ({ id: 'names', from: 'pid', to, kind: 'points' });

type Hop = 'http' | 'msg';
const HOP: Record<Hop, string[]> = {
  http: ['checkout → payments', '4bf9…', '5399…', '01'],
  msg: ['payments → ledger', '4bf9…', 'b7ad…', '01'],
};
const hops = (shown: Hop[], current?: Hop): InspectorRow[] =>
  shown.map((h) => (h === current ? row(HOP[h], 'new', 'this hop') : row(HOP[h], 'live', 'sent')));

const ALL: S[] = ['root', 'cli', 'srv', 'pro', 'con'];

export const lesson: Lesson = {
  slug: 'context-propagation',
  module: 'traces',
  title: 'Passing the trace id along',
  summary:
    'Follow one order from checkout to payments over HTTP, then through Kafka to a ledger worker, and watch the trace ID stay put while the parent ID changes at every hop. This is context propagation with the W3C traceparent header.',
  minutes: 10,
  versions: 'W3C Trace Context Level 1, OpenTelemetry specification 1.63',
  prerequisites: ['One request, many services'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, numbers: false, label: 'traceparent header' },
      { x: 0, y: SY, cols: 8, rows: 1, numbers: false, label: 'spans of trace 4bf9…' },
    ],
    legend: legend(
      ['app', 'service'],
      ['backend', 'broker'],
      ['series', 'trace ID'],
      ['position', 'parent ID'],
      ['value', 'span'],
      ['gone', 'new trace'],
    ),
    inspector: {
      title: 'traceparent on each hop',
      hint: 'IDs shortened to 4 characters',
      columns: ['hop', 'trace ID', 'parent ID', 'flags'],
    },
    steps: [
      {
        title: 'Context lives inside one process',
        body: `<p>Inside <code>checkout</code>, the SDK keeps the current trace ID and span ID in memory while the code handles the request. This is the <em>context</em>. Every span started while it is active becomes a child of the current span: that is how the client span <code>5399</code> got the root <code>00f0</code> as its parent.</p>
<p>The context stops at the edge of the process. <code>payments</code> runs elsewhere and knows nothing of it. Unless the call itself carries the IDs, <code>payments</code> starts a trace of its own. Start Jaeger again if it is not running.</p>`,
        code: `docker start jaeger 2>/dev/null || docker run -d --name jaeger \\
  -p 16686:16686 -p 4317:4317 -p 4318:4318 jaegertracing/jaeger`,
        blocks: [...services(['checkout']), ...spans(['root', 'cli'], ['cli'])],
        links: parents(['root', 'cli']),
        rows: [],
      },
      {
        title: 'A header carries it across',
        body: `<p>Writing the context into an outgoing request, so the receiver can continue the trace, is <em>propagation</em>. The W3C Trace Context standard, a Recommendation since 2020, defines the HTTP header for it: <code>traceparent</code>.</p>
<p>It has four fields joined by dashes: a 2-character version, <code>00</code> today; the 32-character trace ID; a 16-character parent ID; and 2 characters of flags. All are lowercase hex. A receiver that finds the header malformed must ignore it, so a bad header starts a new trace instead of joining a wrong one.</p>`,
        code: `echo 00-${TRACE}-53995c3f42cd8ad8-01 |
  awk -F- '{print "version  ", $1; print "trace-id ", $2; print "parent-id", $3; print "flags    ", $4}'
# version   00
# trace-id  ${TRACE}
# parent-id 53995c3f42cd8ad8
# flags     01`,
        blocks: [...services(['checkout']), ...header('5399', ['ver', 'tid', 'pid', 'flg']), ...spans(['root', 'cli'])],
        links: parents(['root', 'cli']),
        rows: hops(['http'], 'http'),
      },
      {
        title: 'The trace ID stays the same',
        body: `<p>The trace ID is copied unchanged into every request the trace makes, however many services it passes. That is what lets a backend gather spans from ten machines into one trace.</p>
<p>It is 16 bytes, written as 32 hex characters, and should be random so that two traces never collide. An ID of all zeros is invalid, and so is one with capital letters: a receiver must then ignore the whole header and start a fresh trace.</p>`,
        code: `printf %s ${TRACE} | wc -c
# 32`,
        blocks: [...services(), ...header('5399', ['tid']), ...spans(['root', 'cli'])],
        links: parents(['root', 'cli']),
        rows: hops(['http'], 'http'),
      },
      {
        title: 'The parent ID names the caller',
        body: `<p>The W3C standard calls the third field <em>parent-id</em>: "the ID of this request as known by the caller". <code>checkout</code> puts the ID of its client span, <code>5399</code>, there.</p>
<p><code>payments</code> reads the header and starts its server span with the same trace ID, a new span ID <code>5fb3</code>, and <code>5399</code> as its parent. The span IDs never travel backwards; each service only learns its caller's.</p>`,
        code: `tp=00-${TRACE}-53995c3f42cd8ad8-01
echo "\${tp:36:16}"
# 53995c3f42cd8ad8   the parent of payments' server span`,
        ask: {
          kind: 'pick',
          prompt:
            '<code>payments</code> reads this header and starts its server span. Which span on stage becomes the parent of that span?',
          answer: 'cli',
          explain:
            "The header's parent ID is <code>5399</code>, checkout's client span, so payments makes its server span a child of that span, not of the root <code>00f0</code>.",
        },
        blocks: [...services(['payments']), ...header('5399', ['pid']), ...spans(['root', 'cli', 'srv'], ['srv'])],
        links: [...parents(['root', 'cli', 'srv']), names('cli')],
        rows: hops(['http'], 'http'),
      },
      {
        title: 'Each hop rewrites the parent',
        body: `<p>When <code>payments</code> makes its own call, it sends a new <code>traceparent</code>. The trace ID is copied, and the flags usually are; the parent ID becomes the span ID of the span making the call. Updating the parent ID is the change W3C expects on every hop.</p>
<p>Here <code>payments</code> publishes a message about the order, so the calling span is a <code>PRODUCER</code> span, <code>b7ad</code>. The header now names that span, and <code>5399</code> is gone from the wire.</p>`,
        code: `tp=00-${TRACE}-53995c3f42cd8ad8-01
echo "00-\${tp:3:32}-b7ad6b7169203331-\${tp:53:2}"
# 00-${TRACE}-b7ad6b7169203331-01`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>payments</code> now sends a message onward with its own <code>traceparent</code>. What does it change in the header?',
          options: [
            "The parent ID, to its sending span's ID",
            'The trace ID, to a new one for payments',
            'Nothing: it forwards the header as it came',
          ],
          answer: 0,
          explain:
            'The trace ID is copied unchanged; the parent ID becomes the span ID of the span making the call, here the producer span <code>b7ad</code>.',
        },
        blocks: [
          ...services(['payments']),
          ...header('b7ad', ['pid']),
          ...spans(['root', 'cli', 'srv', 'pro'], ['pro']),
        ],
        links: [...parents(['root', 'cli', 'srv', 'pro']), names('pro')],
        rows: hops(['http', 'msg'], 'msg'),
      },
      {
        title: 'A message carries it too',
        body: `<p>A queue has no HTTP request, but Kafka records and RabbitMQ messages both carry headers, as the messaging course showed. The producer writes <code>traceparent</code> into the message headers; the consumer reads it, maybe hours later.</p>
<p>The ledger worker starts a <code>CONSUMER</code> span, <code>f1e0</code>. OpenTelemetry's messaging conventions, still in development, connect it to the producer with a <em>span link</em>, a reference to another span that need not be the parent, because one consumer span may handle a batch of messages from many traces.</p>`,
        code: `kafka-console-producer.sh --bootstrap-server localhost:9092 \\
  --topic payments --property parse.headers=true
> traceparent:00-${TRACE}-b7ad6b7169203331-01	{"order":42}
# headers, a tab, then the value`,
        blocks: [...services(['kafka', 'ledger']), ...header('b7ad'), ...spans(ALL, ['con'])],
        links: [...parents(ALL), names('pro')],
        rows: hops(['http', 'msg'], 'msg'),
      },
      {
        title: 'The flags carry one decision',
        body: `<p>The last field, <em>trace-flags</em>, is 8 bits, and Trace Context Level 1 defines only the lowest one: sampled. <code>01</code> means the caller may have recorded its part of the trace; <code>00</code> means it did not. The other bits are reserved and must be zero.</p>
<p>Services usually follow the caller's choice, so a trace is either recorded everywhere or nowhere. The next lesson shows who makes that choice and why most traces are not kept.</p>`,
        code: `echo $(( 0x01 & 1 )) $(( 0x00 & 1 ))
# 1 0     sampled, not sampled`,
        blocks: [...services(), ...header('b7ad', ['flg']), ...spans(ALL)],
        links: [...parents(ALL), names('pro')],
        rows: hops(['http', 'msg']),
      },
      {
        title: 'tracestate and baggage ride beside',
        body: `<p>Two more headers can travel with <code>traceparent</code>. <code>tracestate</code> holds vendor data as up to 32 <code>key=value</code> entries, such as a tracing product's own IDs. <em>Baggage</em>, a separate W3C header, holds your own values, such as <code>tenant=acme</code>, for every service downstream to read.</p>
<p>Baggage goes everywhere the request goes, including outside services you call, so never put secrets or personal data in it. OpenTelemetry SDKs send <code>traceparent</code>, <code>tracestate</code> and <code>baggage</code> by default.</p>`,
        code: `export OTEL_PROPAGATORS=tracecontext,baggage
# the default: tracecontext covers traceparent and tracestate`,
        blocks: [...services(), ...header('b7ad'), ...spans(ALL)],
        links: [...parents(ALL), names('pro')],
        rows: hops(['http', 'msg']),
      },
      {
        title: 'Where the trail breaks',
        body: `<p>Propagation fails quietly. A proxy that forwards only the headers it knows, a library that is not instrumented, a producer that does not write message headers, or work handed to another thread without its context: the next span finds no parent and starts a new trace.</p>
<p>Here the ledger worker got the message without the header, so <code>f1e0</code> is the root of a different trace, and the order now shows as two unrelated traces. An echo server shows whether a hop forwards the header.</p>`,
        code: `docker run -d --name echo -p 8080:8080 mccutchen/go-httpbin
curl -s -H 'traceparent: 00-${TRACE}-53995c3f42cd8ad8-01' \\
  localhost:8080/headers | grep -i traceparent
# put your proxy in front of it: no output means the header was dropped`,
        blocks: [...services(['ledger']), ...header('b7ad'), ...spans(ALL, ['con'], ['con'])],
        links: [...parents(ALL, ['con']), names('pro')],
        rows: [...hops(['http']), row(['payments → ledger', '—', '—', '—'], 'dead', 'dropped')],
      },
    ],
  },
  takeaways: [
    'Inside a process the SDK holds the context; between processes it travels in a header.',
    'traceparent is version-traceid-parentid-flags: the trace ID never changes, the parent ID is rewritten on every hop.',
    'Messages carry traceparent in their headers; a consumer span usually links to the producer span.',
    'tracestate carries vendor data and baggage carries your own; baggage reaches every downstream service.',
    'Any hop that drops the header splits one request into separate traces, and nothing reports an error.',
  ],
  further: [
    { label: 'W3C Trace Context', href: 'https://www.w3.org/TR/trace-context/' },
    { label: 'W3C Baggage', href: 'https://www.w3.org/TR/baggage/' },
    {
      label: 'OpenTelemetry: context propagation',
      href: 'https://opentelemetry.io/docs/concepts/context-propagation/',
    },
    {
      label: 'Semantic conventions: messaging spans',
      href: 'https://opentelemetry.io/docs/specs/semconv/messaging/messaging-spans/',
    },
  ],
};
