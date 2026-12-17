import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: eight requests to checkout, one trace per tile on the back floor (y 0), labelled with how long they took;
 * trace 5 failed (ERR) and trace 6 was slow (2.4 s). The front floor (y 3) is what Jaeger stores: kept traces glide
 * there from the same column, dropped ones sink. Steps 1–4 are one batch under head sampling (ids h1..h8), steps 5–9
 * a new batch under tail sampling (ids t1..t8), first waiting in the Collector, then decided. Colours: teal kept,
 * amber waiting for a decision, dark with a dashed outline dropped.
 */

const KY = 3;
const LABELS = ['90', '85', '70', '95', 'ERR', '2.4s', '80', '75'];

type D = 'kept' | 'wait' | 'drop' | 'stored' | 'gone';
const KIND = { kept: O.value, wait: O.pending, drop: O.gone, stored: O.value } as const;

/** One batch of eight traces: `p` is the id prefix, `d` the state of each trace in tile order. */
const batch = (p: string, d: D[], focus: number[] = []): Block[] =>
  d.flatMap((s, i) =>
    s === 'gone'
      ? []
      : [
          tup(`${p}${i + 1}`, i + 1, KIND[s], LABELS[i], {
            y0: s === 'stored' ? KY : 0,
            focus: focus.includes(i + 1),
          }),
        ],
  );

const actors = (opts: { payments?: boolean; collector?: boolean; focus?: string[] } = {}): Block[] => {
  const f = (id: string) => opts.focus?.includes(id) ?? false;
  return [
    pillar('checkout', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus: f('checkout') }),
    ...(opts.payments
      ? [pillar('payments', 3.2, -1.9, 'payments', { kind: O.app, h: 1.3, focus: f('payments') })]
      : []),
    ...(opts.collector
      ? [pillar('collector', 5.8, -1.9, 'collector', { kind: O.component, h: 1.3, focus: f('collector') })]
      : []),
    pillar('jaeger', -1.6, KY + 0.1, 'jaeger', { kind: O.component, h: 1.3, focus: f('jaeger') }),
  ];
};

type G = 'normal' | 'slow' | 'error';
const GROUP: Record<G, string[]> = {
  normal: ['6 normal', '70–95 ms', 'Unset'],
  slow: ['1 slow', '2.4 s', 'Unset'],
  error: ['1 failed', '110 ms', 'Error'],
};
/** Inspector rows: how many of each group are kept, and the pill for the group. */
const groups = (kept: Record<G, string>, pill: (g: G) => [InspectorRow['state'], string]): InspectorRow[] =>
  (['normal', 'slow', 'error'] as G[]).map((g) => row([...GROUP[g], kept[g]], ...pill(g)));

const HEAD: D[] = ['drop', 'kept', 'drop', 'drop', 'drop', 'drop', 'kept', 'drop'];
const HEAD_STORED: D[] = ['gone', 'stored', 'gone', 'gone', 'gone', 'gone', 'stored', 'gone'];
const TAIL: D[] = ['drop', 'drop', 'kept', 'drop', 'kept', 'kept', 'drop', 'drop'];
const TAIL_STORED: D[] = ['gone', 'gone', 'stored', 'gone', 'stored', 'stored', 'gone', 'gone'];

const headRows = groups({ normal: '2', slow: '0', error: '0' }, (g) =>
  g === 'normal' ? ['live', 'some kept'] : ['dead', 'dropped'],
);
const tailRows = groups({ normal: '1', slow: '1', error: '1' }, (g) =>
  g === 'normal' ? ['live', 'some kept'] : ['live', 'kept'],
);

const TG = 'ghcr.io/open-telemetry/opentelemetry-collector-contrib/telemetrygen';

export const lesson: Lesson = {
  slug: 'trace-sampling',
  module: 'traces',
  title: 'Keeping one trace in a hundred',
  summary:
    'Send eight requests through two kinds of sampler: one that decides at the first span, before anything is known, and one in the Collector that waits for the whole trace and keeps the failed and slow ones. This is head sampling and tail sampling.',
  minutes: 11,
  versions: 'OpenTelemetry specification 1.63, Collector 0.150 to 0.167',
  prerequisites: ['One request, many services', 'Passing the trace id along'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, numbers: false, label: 'traces · one per request' },
      { x: 0, y: KY, cols: 8, rows: 1, numbers: false, label: 'kept in jaeger' },
    ],
    legend: legend(
      ['app', 'service'],
      ['component', 'Collector, Jaeger'],
      ['value', 'kept'],
      ['pending', 'waiting'],
      ['gone', 'dropped'],
    ),
    inspector: {
      title: 'Eight requests',
      hint: 'durations and choices are examples',
      columns: ['traces', 'took', 'status', 'kept'],
    },
    steps: [
      {
        title: 'Every request makes a trace',
        body: `<p>By default an OpenTelemetry SDK keeps every trace: its default sampler, <code>ParentBased(root=AlwaysOn)</code>, records every span. A shop serving 1,000 requests a second, with 20 spans each, sends 20,000 spans a second to be stored, indexed and paid for. Most of them look alike: fast and successful.</p>
<p>Start from that baseline. Put Jaeger on a Docker network and send it 100 traces from <code>telemetrygen</code>, the Collector project's load generator. Each of its traces has 2 spans.</p>`,
        code: `docker network create otel && docker network connect otel jaeger
docker run --rm --network otel ${TG} \\
  traces --otlp-endpoint jaeger:4317 --otlp-insecure --rate 0 --traces 100`,
        blocks: [...actors({ focus: ['checkout'] }), ...batch('h', Array<D>(8).fill('kept'))],
        rows: groups({ normal: '6', slow: '1', error: '1' }, () => ['live', 'kept']),
      },
      {
        title: 'Head sampling decides first',
        body: `<p><em>Head sampling</em> decides whether to keep a trace when its root span starts, before anything has happened. A ratio sampler keeps a fixed share, here 1 in 4. It hashes the trace ID instead of rolling dice, so the same trace ID always gets the same answer.</p>
<p>A dropped trace costs almost nothing: its spans are never recorded or sent. The SDKs call this sampler <code>TraceIdRatioBased</code>. The specification now deprecates it in favour of a newer <code>ProbabilitySampler</code>, still in development.</p>`,
        code: `export OTEL_TRACES_SAMPLER=parentbased_traceidratio
export OTEL_TRACES_SAMPLER_ARG=0.25
# read by OpenTelemetry SDKs at start: keep 1 trace in 4`,
        ask: {
          kind: 'choose',
          prompt:
            '<code>checkout</code> switches to a sampler that keeps 1 trace in 4 and decides when the root span starts. What can it base that choice on?',
          options: ['A hash of the trace ID', 'Whether the request failed', 'How long the request took'],
          answer: 0,
          explain:
            'When the root span starts nothing has happened yet, so a ratio sampler decides from the trace ID alone, and the same ID always gets the same answer.',
        },
        blocks: [...actors({ focus: ['checkout'] }), ...batch('h', HEAD, [2, 7])],
        rows: headRows,
      },
      {
        title: 'The flag carries the decision',
        body: `<p>The root's decision travels in the sampled flag of <code>traceparent</code>: <code>01</code> kept, <code>00</code> dropped. The <code>ParentBased</code> sampler in <code>payments</code> reads that flag and follows it instead of deciding again.</p>
<p>So every service records the same traces, and each kept trace is complete from end to end. If each service decided at random on its own, only 1 in 16 two-service traces would arrive whole. That is why the variable's value starts with <code>parentbased_</code>.</p>`,
        code: `tp=00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00
echo "sampled: $(( 0x\${tp:53:2} & 1 ))"
# sampled: 0      payments records nothing for this request`,
        blocks: [...actors({ payments: true, focus: ['payments'] }), ...batch('h', HEAD, [2, 7])],
        rows: headRows,
      },
      {
        title: 'Head sampling drops errors too',
        body: `<p>The kept traces reach Jaeger; the rest were never recorded. Among the dropped ones are the request that failed and the one that took 2.4 seconds. The sampler chose before either happened, so it kept them at the same 1 in 4 as everything else.</p>
<p>Rare problems suffer most. An error that happened 4 times in an hour has a chance of 0.75 × 0.75 × 0.75 × 0.75, about 32%, of leaving no trace at all.</p>`,
        code: `awk 'BEGIN { print 0.75 ^ 4 }'
# 0.316406`,
        blocks: [...actors({ payments: true, focus: ['jaeger'] }), ...batch('h', HEAD_STORED)],
        rows: headRows,
      },
      {
        title: 'Tail sampling waits for the end',
        body: `<p><em>Tail sampling</em> decides after the trace has finished, so it can look at what happened. Services record and send every span, and the OpenTelemetry Collector's <code>tail_sampling</code> processor holds them in memory, grouped by trace ID.</p>
<p>It waits <code>decision_wait</code>, 30 s by default, from the moment it first sees a trace, so the other spans can arrive too, and holds up to <code>num_traces</code>, 50,000 by default. Then it decides. This lab shortens the wait to 10 s.</p>`,
        code: `cat > tail.yaml <<'EOF'
receivers:
  otlp: { protocols: { grpc: { endpoint: 0.0.0.0:4317 } } }
processors:
  tail_sampling:
    decision_wait: 10s
    policies:
      - { name: errors, type: status_code, status_code: { status_codes: [ERROR] } }
      - { name: slow, type: latency, latency: { threshold_ms: 500 } }
      - { name: some, type: probabilistic, probabilistic: { sampling_percentage: 10 } }
exporters:
  otlp_grpc: { endpoint: jaeger:4317, tls: { insecure: true } }
service:
  pipelines:
    traces: { receivers: [otlp], processors: [tail_sampling], exporters: [otlp_grpc] }
EOF`,
        blocks: [
          ...actors({ payments: true, collector: true, focus: ['collector'] }),
          ...batch('t', Array<D>(8).fill('wait')),
        ],
        rows: groups({ normal: '?', slow: '?', error: '?' }, () => ['new', 'waiting']),
      },
      {
        title: 'Policies choose what to keep',
        body: `<p>The decision comes from <em>policies</em>. This file has three: keep a trace if any span has status <code>ERROR</code>; keep it if it lasted more than 500 ms from its first start to its last end; and keep 10% of everything, picked by a hash of the trace ID.</p>
<p>A trace is kept when any policy votes to keep it, unless a <code>drop</code> policy votes against it. Of the six normal traces, the 10% rule happened to keep one.</p>`,
        code: `docker run -d --name otelcol --network otel \\
  -v "$PWD/tail.yaml:/etc/otelcol-contrib/config.yaml" \\
  otel/opentelemetry-collector-contrib`,
        ask: {
          kind: 'pick',
          prompt:
            'The Collector applies the latency policy, <code>threshold_ms: 500</code>. Which waiting trace does that policy keep?',
          answer: 't6',
          explain:
            'Trace 6 lasted 2.4 s, well over 500 ms; the failed trace took 110 ms and is kept by the error policy instead.',
        },
        blocks: [...actors({ payments: true, collector: true, focus: ['collector'] }), ...batch('t', TAIL, [3, 5, 6])],
        rows: tailRows,
      },
      {
        title: 'Errors and slow traces survive',
        body: `<p>Send traffic through the Collector: 90 normal traces, 5 that fail and 5 whose spans take 600 ms. After the 10 s wait, Jaeger holds all 10 failed and slow traces and roughly 9 of the 90 normal ones.</p>
<p>That is usually what people want from traces: every example of trouble, and a fair sample of normal traffic to compare it with. Head sampling at 25% would have kept about 25 traces, with only 2 or 3 of the 10 problems among them.</p>`,
        code: `tg() { docker run --rm --network otel ${TG} \\
  traces --otlp-endpoint otelcol:4317 --otlp-insecure --rate 0 "$@"; }
tg --traces 90; tg --traces 5 --status-code Error; tg --traces 5 --span-duration 600ms`,
        blocks: [...actors({ payments: true, collector: true, focus: ['jaeger'] }), ...batch('t', TAIL_STORED)],
        rows: tailRows,
      },
      {
        title: 'Waiting costs memory and routing',
        body: `<p>Tail sampling has two costs. Every span of every trace is sent and held for the wait, even the 90% that will be dropped, so the Collector needs memory in proportion to traffic times <code>decision_wait</code>.</p>
<p>And all spans of a trace must reach the same Collector instance, or each instance decides on part of a trace. With several Collectors, the usual design puts a first layer in front that routes spans by trace ID with the <code>loadbalancing</code> exporter.</p>`,
        code: `docker stats --no-stream otelcol
# memory used by the Collector while it holds traces`,
        blocks: [...actors({ payments: true, collector: true, focus: ['collector'] }), ...batch('t', TAIL_STORED)],
        rows: tailRows,
      },
      {
        title: 'Count with metrics, not traces',
        body: `<p>After sampling, traces are examples, not a census. Tail sampling keeps errors on purpose, so counting traces in Jaeger says nothing reliable about the error rate. Even under head sampling the count is only an estimate.</p>
<p>Count requests and errors with metrics, which see every request, and use traces to explain them. Many teams combine both samplers: a head ratio in the SDK to cap volume, and tail policies in the Collector to keep the interesting part of what remains.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=sum(rate(prometheus_http_requests_total[5m]))'
# every request counted, none sampled away`,
        blocks: [...actors({ payments: true, collector: true }), ...batch('t', TAIL_STORED)],
        rows: tailRows,
      },
    ],
  },
  takeaways: [
    'Head sampling decides at the root span, before the outcome is known; it is cheap and drops errors at the same rate as everything else.',
    'The sampled flag in traceparent carries the decision, and ParentBased samplers follow it, so kept traces are complete.',
    'Tail sampling in the Collector waits for the whole trace (decision_wait, 30 s by default) and keeps traces by policy: errors, latency, a percentage.',
    'Tail sampling needs memory for every span during the wait and all spans of a trace on one Collector instance.',
    'Sampled traces are examples; count requests and errors with metrics.',
  ],
  further: [
    { label: 'OpenTelemetry: sampling', href: 'https://opentelemetry.io/docs/concepts/sampling/' },
    {
      label: 'OpenTelemetry trace SDK: samplers',
      href: 'https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling',
    },
    {
      label: 'Collector: tail sampling processor',
      href: 'https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/tailsamplingprocessor',
    },
  ],
};
