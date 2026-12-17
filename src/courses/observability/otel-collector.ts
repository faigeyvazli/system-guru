import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one Collector as a floor of 4 columns × 2 rows. Columns are the stations data passes: the otlp receiver, the
 * memory_limiter processor, the exporter's sending queue, and the send. Rows are pipelines: traces at the back, logs
 * in front. Blocks are batches of data (the label is a count): t1 is 10 spans from checkout, t2 a refused burst of
 * 900, t3 5 spans from telemetrygen, l1 log records from payments. The two services stand behind, Jaeger and the
 * debug exporter's output beside the rows they end at, the Collector process on the left.
 */

const app = (id: string, x: number, label: string, focus = false) =>
  pillar(id, x, -3.4, label, { kind: O.app, h: 1.3, focus });
const services = (focus = false): Block[] => [
  app('checkout', 0.4, 'checkout', focus),
  app('payments', 4.4, 'payments'),
];
const agents = (focus = false): Block[] => [
  pillar('agent1', -1.16, -2.41, 'agent', { kind: O.component, h: 1, focus }),
  pillar('agent2', 2.85, -2.4, 'agent', { kind: O.component, h: 1, focus }),
];
const collector = (focus = false, label = 'otelcol') =>
  pillar('otelcol', -1.6, 0.7, label, { kind: O.component, h: 1.3, focus });
const jaeger = (focus = false) => pillar('jaeger', 5.0, -0.6, 'Jaeger', { kind: O.backend, h: 1.2, focus });
const stdout = (focus = false) => pillar('stdout', 6.2, 1.1, 'debug', { kind: O.other, h: 1, focus });
const prom = (focus = false) => pillar('prom', -3.75, -1.45, 'Prometheus', { kind: O.backend, h: 1.2, focus });

/** A batch on column `col` (1 otlp … 4 send) of a pipeline row (0 traces, 1 logs). */
const batch = (
  id: string,
  col: number,
  pipe: 0 | 1,
  label: string,
  kind: Block['kind'] = O.value,
  focus = false,
): Block => ({ id, x: col - 1 + 0.14, y: pipe + 0.14, kind, label, focus });

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

type Part = 'receiver' | 'limiter' | 'otlp' | 'debug' | 'pipelines' | 'queue' | 'health';
const PART: Record<Part, string[]> = {
  receiver: ['receivers', 'otlp', 'takes OTLP on 4317, 4318'],
  limiter: ['processors', 'memory_limiter', 'refuses data over 320 MiB'],
  otlp: ['exporters', 'otlp_grpc', 'sends to jaeger:4317'],
  debug: ['exporters', 'debug', 'prints to its own log'],
  pipelines: ['service', 'traces, logs', 'pipelines join the parts'],
  queue: ['exporters', 'sending_queue', 'batches 8,192 or 200 ms'],
  health: ['extensions', 'health_check', 'answers on 13133'],
};
const ORDER: Part[] = ['receiver', 'limiter', 'otlp', 'debug', 'pipelines', 'queue', 'health'];
const config = (upTo: Part, focus: Part[] = []): InspectorRow[] =>
  ORDER.slice(0, ORDER.indexOf(upTo) + 1).map((p) =>
    row(PART[p], focus.includes(p) ? 'new' : 'neutral', focus.includes(p) ? 'this step' : 'set'),
  );

/** The steady flow from step 5 on: t1 sent to Jaeger, l1 printed by debug, t3 arriving. */
const flowing = (t3: Block): Block[] => [batch('t1', 4, 0, '10'), batch('l1', 4, 1, 'log'), t3];
const flowLinks: Link[] = [to('t1', 'jaeger'), to('l1', 'stdout')];

const TG = 'ghcr.io/open-telemetry/opentelemetry-collector-contrib/telemetrygen:latest';

export const lesson: Lesson = {
  slug: 'otel-collector',
  module: 'opentelemetry',
  title: 'A pipeline between the app and storage',
  summary:
    'Put an OpenTelemetry Collector between two services and their backends. Build its configuration one section at a time: a receiver, a memory limit, exporters and the pipelines that join them. Then see where Collectors run and how one reports on itself.',
  minutes: 11,
  versions: 'OpenTelemetry Collector 0.144 to 0.167',
  prerequisites: ['One API, many backends'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 4,
        rows: 2,
        label: 'Collector',
        colLabels: ['otlp', 'limit', 'queue', 'send'],
        rowLabels: ['traces', 'logs'],
      },
    ],
    legend: legend(['value', 'passing'], ['pending', 'queued'], ['gone', 'refused']),
    inspector: {
      title: 'Collector configuration',
      hint: 'the sections of <code>otel.yaml</code> in this lesson; <code>health_check</code> is an optional extra',
      columns: ['section', 'id', 'does'],
    },
    steps: [
      {
        title: 'A Collector sits in between',
        body: `<p>In the last lesson the SDK sent spans straight to Jaeger. The <em>OpenTelemetry Collector</em> is a separate program that sits in between: services send it traces, metrics and logs over OTLP, and it checks, batches and forwards them to one or more backends.</p>
<p>Services then know one address, the Collector's. Retries, credentials and the choice of backend move out of every service into one configuration file. Here <code>checkout</code> and <code>payments</code> will send to a Collector, which sends spans on to Jaeger.</p>`,
        code: `docker network create lab   # once; skip if it exists
docker run -d --name jaeger --network lab -p 16686:16686 jaegertracing/jaeger
docker run --rm otel/opentelemetry-collector-contrib --version
# otelcol-contrib version 0.167.0   (or newer)`,
        blocks: [...services(), collector(true), jaeger()],
        rows: [],
      },
      {
        title: 'Receivers take data in',
        body: `<p>A <em>receiver</em> is how data gets into the Collector. The <code>otlp</code> receiver accepts OTLP over gRPC on port 4317 and over HTTP on port 4318, for traces, metrics and logs alike. Other receivers scrape Prometheus targets, read log files or accept Zipkin's format.</p>
<p>A receiver listens on <code>localhost</code> unless told otherwise, which other containers cannot reach. So this file binds it to <code>0.0.0.0</code>. Here <code>checkout</code> sends a batch of 10 spans and <code>payments</code> sends some log records.</p>`,
        code: `cat > otel.yaml <<'EOF'
receivers:
  otlp:
    protocols:
      grpc: { endpoint: 0.0.0.0:4317 }
      http: { endpoint: 0.0.0.0:4318 }
EOF`,
        blocks: [
          ...services(true),
          collector(),
          jaeger(),
          batch('t1', 1, 0, '10', O.value, true),
          batch('l1', 1, 1, 'log', O.value, true),
        ],
        links: [to('checkout', 't1'), to('payments', 'l1')],
        rows: config('receiver', ['receiver']),
      },
      {
        title: 'A memory limit comes first',
        body: `<p>A <em>processor</em> checks or changes data between receiver and exporter, in the order the pipeline lists them. The first should be <code>memory_limiter</code>: every <code>check_interval</code> it measures the Collector's memory, and above a soft limit it refuses new data. The soft limit is <code>limit_mib</code> minus <code>spike_limit_mib</code>, which defaults to 20% of it.</p>
<p>Refusing beats crashing. The receiver returns an error and the sender can retry later. Here the 10 spans pass, and a burst of 900 arrives while memory is high and is refused.</p>`,
        code: `cat >> otel.yaml <<'EOF'
processors:
  memory_limiter: { check_interval: 1s, limit_mib: 400 }
EOF
# soft limit: 400 - 80 (20%) = 320 MiB`,
        blocks: [
          ...services(),
          collector(),
          jaeger(),
          batch('t1', 2, 0, '10'),
          batch('l1', 2, 1, 'log'),
          batch('t2', 1, 0, '900', O.gone, true),
        ],
        rows: config('limiter', ['limiter']),
      },
      {
        title: 'Exporters send it onward',
        ask: {
          kind: 'pick',
          prompt:
            'The receiver takes OTLP on port 4317, and the traces exporter will send OTLP to port 4317 too. Which block listens at the address that exporter sends to?',
          answer: 'jaeger',
          explain:
            'The <code>otlp_grpc</code> exporter sends to <code>jaeger:4317</code>, Jaeger’s OTLP gRPC port; the Collector’s own 4317 is where its receiver takes data in.',
        },
        body: `<p>An <em>exporter</em> sends data out of the Collector. <code>otlp_grpc</code> sends OTLP to another OTLP endpoint, here Jaeger on port 4317. Before Collector 0.144 it was called <code>otlp</code>, a name that still works. <code>debug</code> prints what passes through to the Collector's own log, which helps while you build a configuration.</p>
<p>A pipeline may list several exporters, and each gets its own copy of the data. Swapping Jaeger for a vendor means editing this section, not the services.</p>`,
        code: `cat >> otel.yaml <<'EOF'
exporters:
  otlp_grpc:
    endpoint: jaeger:4317
    tls: { insecure: true }
  debug: {}
EOF`,
        blocks: [
          ...services(),
          collector(),
          jaeger(true),
          stdout(true),
          batch('t1', 4, 0, '10', O.value, true),
          batch('l1', 4, 1, 'log', O.value, true),
        ],
        links: flowLinks,
        rows: config('debug', ['otlp', 'debug']),
      },
      {
        title: 'Nothing runs outside a pipeline',
        ask: {
          kind: 'choose',
          prompt:
            'Suppose the <code>service</code> section lists only a <code>traces</code> pipeline that ends at <code>otlp_grpc</code>. What does the <code>debug</code> exporter do?',
          options: ['Nothing: it is never started', 'It prints the traces too', 'It prints what no pipeline takes'],
          answer: 0,
          explain:
            'A component that no pipeline in the <code>service</code> section names is configured but not enabled, so <code>debug</code> never starts.',
        },
        body: `<p>Defining a component does not switch it on. The <code>service</code> section lists <em>pipelines</em>, one per signal, and each names its receivers, processors and exporters in order. A component that no pipeline names is not started.</p>
<p>Here the <code>traces</code> pipeline ends at Jaeger and the <code>logs</code> pipeline at <code>debug</code>. Both start at the same <code>otlp</code> receiver: one receiver can feed several pipelines. Start the Collector with the file, then send 5 test traces with <code>telemetrygen</code>, a generator from the Collector project.</p>`,
        code: `cat >> otel.yaml <<'EOF'
service:
  pipelines:
    traces: { receivers: [otlp], processors: [memory_limiter], exporters: [otlp_grpc] }
    logs: { receivers: [otlp], processors: [memory_limiter], exporters: [debug] }
EOF
docker run -d --name otelcol --network lab \\
  -v "$PWD/otel.yaml:/etc/otelcol-contrib/config.yaml" otel/opentelemetry-collector-contrib
docker run --rm --network lab ${TG} \\
  traces --otlp-insecure --otlp-endpoint otelcol:4317 --traces 5`,
        blocks: [...services(), collector(true), jaeger(), stdout(), ...flowing(batch('t3', 1, 0, '5', O.value, true))],
        links: flowLinks,
        rows: config('pipelines', ['pipelines']),
      },
      {
        title: 'Batches leave together',
        body: `<p>Sending each small request on its own wastes connections. An exporter can gather data into <em>batches</em> first: give <code>otlp_grpc</code> the setting <code>sending_queue: { batch: {} }</code>, and its queue sends once 8,192 spans are waiting or 200 ms have passed, whichever comes first.</p>
<p>Older files do this with the <code>batch</code> processor, last in the list. Collector 0.167 deprecated it in favour of exporter batching. The order rule stays: memory limit first, sampling and filtering next, batching last, so nothing is batched only to be dropped.</p>`,
        code: `# in otel.yaml, under exporters → otlp_grpc, add the line:
#     sending_queue: { batch: {} }
docker restart otelcol
docker logs otelcol 2>&1 | grep -m1 'Everything is ready'
# … Everything is ready. Begin running and processing data.`,
        blocks: [...services(), collector(), jaeger(), stdout(), ...flowing(batch('t3', 3, 0, '5', O.pending, true))],
        links: flowLinks,
        rows: config('queue', ['queue']),
      },
      {
        title: 'Core, contrib or your own',
        body: `<p>The Collector ships as several builds, called <em>distributions</em>. The core one, <code>otelcol</code>, holds a small set of components maintained with the Collector itself. <code>otelcol-contrib</code> adds hundreds more from the community, such as receivers for Kafka or host metrics and the <code>health_check</code> extension.</p>
<p>Contrib is handy for trying things, but it is large, and every extra component is code you run. For a smaller binary, the OpenTelemetry Collector Builder, <code>ocb</code>, compiles a Collector with only the components you list.</p>`,
        code: `docker run --rm otel/opentelemetry-collector components | grep -c 'name:'
docker run --rm otel/opentelemetry-collector-contrib components | grep -c 'name:'
# the second count is several times the first`,
        blocks: [...services(), collector(true), jaeger(), stdout(), ...flowing(batch('t3', 3, 0, '5', O.pending))],
        links: flowLinks,
        rows: config('queue'),
      },
      {
        title: 'Agent or gateway',
        body: `<p>Where a Collector runs matters. As an <em>agent</em>, it runs beside the application, on the same host or as a sidecar, so the SDK sends to <code>localhost</code> and the agent can add details about the host. As a gateway, one or more Collectors run as a separate service, often one per cluster or region, behind a load balancer.</p>
<p>Many setups use both: an agent on every host forwards to a gateway, which holds the credentials and the sampling rules. The price is one more hop: more latency, more to run.</p>`,
        code: `# on each app host, the SDK sends to the local agent:
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
# and the agent's own file exports to the gateway, for example:
#   exporters: { otlp_grpc: { endpoint: otel-gateway:4317 } }`,
        blocks: [
          ...services(),
          ...agents(true),
          collector(true, 'gateway'),
          jaeger(),
          stdout(),
          ...flowing(batch('t3', 3, 0, '5', O.pending)),
        ],
        links: flowLinks,
        rows: config('queue'),
      },
      {
        title: 'The Collector watches itself',
        body: `<p>A Collector that drops data quietly is worse than none. It reports its own metrics in Prometheus format on port 8888, by default only on <code>127.0.0.1</code> inside its container: data accepted and refused by each receiver, sent and failed by each exporter.</p>
<p>Scrape them with Prometheus and alert when the sent count falls behind the accepted one. The contrib build's <code>health_check</code> <em>extension</em>, a component outside the pipelines, answers plain HTTP checks on port 13133 for a load balancer or Kubernetes.</p>`,
        code: `docker run --rm --network container:otelcol curlimages/curl -s localhost:8888/metrics \\
  | grep -E '^otelcol_(receiver_accepted|exporter_sent)_spans'
# one line per receiver or exporter, with its count so far`,
        blocks: [
          ...services(),
          collector(true),
          prom(true),
          jaeger(),
          stdout(),
          batch('t3', 4, 0, '5', O.value, true),
          batch('l1', 4, 1, 'log'),
        ],
        links: [to('prom', 'otelcol'), to('t3', 'jaeger'), to('l1', 'stdout')],
        rows: config('health', ['health']),
      },
    ],
  },
  takeaways: [
    'The Collector receives telemetry, processes it and exports it; services only need its address.',
    'Receivers, processors and exporters do nothing until a pipeline in the service section names them, one pipeline per signal.',
    'Put memory_limiter first and batching last; since Collector 0.167, batch in the exporter with sending_queue rather than with the batch processor.',
    'Run Collectors as agents beside the apps, as a gateway service, or both, and scrape each one’s own metrics on port 8888.',
  ],
  further: [
    { label: 'OpenTelemetry: Collector configuration', href: 'https://opentelemetry.io/docs/collector/configuration/' },
    {
      label: 'Collector: recommended processors and their order',
      href: 'https://github.com/open-telemetry/opentelemetry-collector/blob/main/processor/README.md',
    },
    { label: 'OpenTelemetry: Collector deployment', href: 'https://opentelemetry.io/docs/collector/deploy/' },
    {
      label: 'OpenTelemetry: Collector internal telemetry',
      href: 'https://opentelemetry.io/docs/collector/internal-telemetry/',
    },
  ],
};
