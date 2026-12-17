import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: spans on their way from code to a backend, through the parts of OpenTelemetry. Three floors, back to front:
 * the spans the code started through the API, the SDK's export queue, and what the backend received. Three
 * requests make two spans each (the HTTP request and its SQL query): s1/s2, s3/s4, s5/s6. The same span id glides
 * from floor to floor as it moves on. The checkout service stands behind; the SDK and the backend (Jaeger, later a
 * Collector) stand beside their floors.
 */

const API_Y = 0;
const QUEUE_Y = 2.5;
const BACKEND_Y = 5;

const app = (focus = false) => pillar('app', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus });
const sdk = (focus = false) => pillar('sdk', 6.5, QUEUE_Y + 0.1, 'SDK', { kind: O.component, h: 1.2, focus });
const jaeger = (focus = false) => pillar('jaeger', -1.5, BACKEND_Y + 0.1, 'Jaeger', { kind: O.backend, h: 1.2, focus });
const collector = (focus = false) =>
  pillar('otelcol', -1.5, BACKEND_Y + 0.1, 'Collector', { kind: O.component, h: 1.2, focus });

const LABEL: Record<string, string> = {
  s1: 'GET',
  s2: 'SQL',
  s3: 'GET',
  s4: 'SQL',
  s5: 'GET',
  s6: 'SQL',
  r1: 'GET',
  a1: 'GET',
  a2: 'SQL',
};

type Place = 'api' | 'queue' | 'backend';
const FLOOR_Y: Record<Place, number> = { api: API_Y, queue: QUEUE_Y, backend: BACKEND_Y };

/** Span `id` on tile `n` of a floor. */
const span = (id: string, place: Place, n: number, kind: Block['kind'], focus = false): Block =>
  tup(id, n, kind, LABEL[id] ?? id, { y0: FLOOR_Y[place], focus });

const started = (kind: Block['kind'], focus = false): Block[] =>
  ['s1', 's2', 's3', 's4', 's5', 's6'].map((id, i) => span(id, 'api', i + 1, kind, focus));

/** The four kept spans (requests 1 and 3) on a floor, tiles 1–4. */
const KEPT = ['s1', 's2', 's5', 's6'];
const kept = (place: Place, kind: Block['kind'], focus = false): Block[] =>
  KEPT.map((id, i) => span(id, place, i + 1, kind, focus));

type Part = 'api' | 'sdk' | 'sampler' | 'processor' | 'exporter' | 'resource';
const PART: Record<Part, string[]> = {
  api: ['API', 'starts and ends spans', 'code, libraries'],
  sdk: ['SDK', 'records spans', 'app start-up'],
  sampler: ['sampler', 'keeps or drops a trace', 'OTEL_TRACES_SAMPLER'],
  processor: ['batch processor', 'queues ended spans', 'OTEL_BSP_*'],
  exporter: ['exporter', 'sends a batch', 'OTEL_EXPORTER_OTLP_*'],
  resource: ['service name', 'names the sender', 'OTEL_SERVICE_NAME'],
};
const ORDER: Part[] = ['api', 'sdk', 'sampler', 'processor', 'exporter', 'resource'];
const parts = (upTo: Part, focus?: Part): InspectorRow[] =>
  ORDER.slice(0, ORDER.indexOf(upTo) + 1).map((p) =>
    row(PART[p], p === focus ? 'new' : 'neutral', p === focus ? 'this step' : 'seen'),
  );

const RUN = `opentelemetry-instrument python -c 'from opentelemetry import trace
with trace.get_tracer("shop").start_as_current_span("checkout"): pass'`;

export const lesson: Lesson = {
  slug: 'opentelemetry',
  module: 'opentelemetry',
  title: 'One API, many backends',
  summary:
    'Follow spans from the code that starts them to the backend that stores them: an API that does nothing on its own, an SDK that samples and queues, and an exporter that sends OTLP. Then change one setting and send the same spans somewhere else.',
  minutes: 10,
  versions: 'OpenTelemetry specification 1.63, Python SDK 1.46',
  prerequisites: ['Logs, metrics and traces answer different questions', 'One request, many services'],
  scene: {
    floors: [
      { x: 0, y: API_Y, cols: 6, rows: 1, numbers: false, label: 'API · spans started' },
      { x: 0, y: QUEUE_Y, cols: 6, rows: 1, numbers: false, label: 'SDK · export queue' },
      { x: 0, y: BACKEND_Y, cols: 6, rows: 1, numbers: false, label: 'backend · received' },
    ],
    legend: legend(
      ['other', 'no-op'],
      ['value', 'recorded'],
      ['gone', 'dropped'],
      ['pending', 'queued'],
      ['stored', 'received'],
    ),
    inspector: {
      title: 'Parts of OpenTelemetry',
      hint: 'what each part does in the application, and how you set it',
      columns: ['part', 'does', 'set with'],
    },
    steps: [
      {
        title: 'Code calls only the API',
        body: `<p>OpenTelemetry splits tracing into parts. The first is the <em>API</em>: the functions code calls to start and end a span, such as <code>start_span("checkout")</code>. Your code calls it, and so do libraries such as an HTTP server or a database driver.</p>
<p>The API alone records nothing. Until the application installs an SDK, every call returns a no-op span that costs almost nothing and is thrown away. So a library can add tracing without forcing it on every application that uses it.</p>`,
        code: `docker network create lab
docker run -it --rm --network lab python:3.13-slim bash
pip install -q opentelemetry-api
python -c 'from opentelemetry import trace
span = trace.get_tracer("shop").start_span("checkout")
print(type(span).__name__, span.is_recording())'
# NonRecordingSpan False`,
        blocks: [app(true), span('s1', 'api', 1, O.other, true), span('s2', 'api', 2, O.other, true)],
        rows: parts('api', 'api'),
      },
      {
        title: 'An SDK records the spans',
        body: `<p>The <em>SDK</em> does the work behind the API: it gives each span a trace ID and a span ID, times it and keeps its attributes. Only the application installs it, once, at start-up. In Python the <code>opentelemetry-distro</code> package sets it up from environment variables, and <code>opentelemetry-instrument</code> runs a program with it.</p>
<p>Now the same calls return real spans. Three requests arrive, and each makes two spans: the HTTP request and its SQL query.</p>`,
        code: `pip install -q opentelemetry-distro opentelemetry-exporter-otlp
export OTEL_METRICS_EXPORTER=none OTEL_LOGS_EXPORTER=none
OTEL_TRACES_EXPORTER=console ${RUN}
# prints the span as JSON: "name": "checkout", its trace_id, start and end times`,
        blocks: [app(), sdk(true), ...started(O.value, true)],
        rows: parts('sdk', 'sdk'),
      },
      {
        title: 'A sampler picks traces first',
        body: `<p>When a span starts, the SDK asks its <em>sampler</em> whether to record this trace. The default, <code>parentbased_always_on</code>, records every new trace, and follows the caller's decision when a request arrives with one.</p>
<p>Set <code>OTEL_TRACES_SAMPLER=traceidratio</code> and <code>OTEL_TRACES_SAMPLER_ARG=0.25</code>, and the SDK keeps about 1 trace in 4, chosen from the trace ID. Here the second request is dropped, both of its spans together, so no trace is left half recorded. A later lesson compares this with deciding after a trace ends.</p>`,
        code: `export OTEL_TRACES_SAMPLER=traceidratio OTEL_TRACES_SAMPLER_ARG=0.25
OTEL_TRACES_EXPORTER=console opentelemetry-instrument python -c 'from opentelemetry import trace
for i in range(20):
    with trace.get_tracer("shop").start_as_current_span("checkout"): pass' | grep -c '"name": "checkout"'
# about 5 of the 20; the count changes from run to run`,
        blocks: [
          app(),
          sdk(true),
          span('s1', 'api', 1, O.value),
          span('s2', 'api', 2, O.value),
          span('s3', 'api', 3, O.gone, true),
          span('s4', 'api', 4, O.gone, true),
          span('s5', 'api', 5, O.value),
          span('s6', 'api', 6, O.value),
        ],
        rows: parts('sampler', 'sampler'),
      },
      {
        title: 'Ended spans wait in a queue',
        ask: {
          kind: 'choose',
          prompt:
            'The SDK will hold ended spans in a queue in memory, at most 2,048 of them. One more span ends while the queue is full. What happens?',
          options: [
            'A span is dropped',
            'The request waits until there is room',
            'The new span is sent on its own at once',
          ],
          answer: 0,
          explain:
            "When its queue is full, the batch span processor drops a span instead of waiting, so a slow backend does not slow the application; Python's SDK drops the oldest one queued.",
        },
        body: `<p>A recorded span goes to a <em>span processor</em> when it ends. The usual one, the batch span processor, puts ended spans in a queue in memory instead of sending each one at once. By default the queue holds at most 2,048 spans (<code>OTEL_BSP_MAX_QUEUE_SIZE</code>).</p>
<p>The queue lets a request finish without waiting for the network. The price is a limit: when the queue is full, the processor drops spans rather than slow the application down; the Python SDK drops the oldest one waiting. Here the four kept spans wait.</p>`,
        code: `unset OTEL_TRACES_SAMPLER OTEL_TRACES_SAMPLER_ARG
env | grep OTEL_BSP || echo 'no OTEL_BSP_* set, so the defaults apply:'
# OTEL_BSP_MAX_QUEUE_SIZE=2048          OTEL_BSP_SCHEDULE_DELAY=5000 (ms)
# OTEL_BSP_MAX_EXPORT_BATCH_SIZE=512    OTEL_BSP_EXPORT_TIMEOUT=30000 (ms)`,
        blocks: [app(), sdk(true), ...kept('queue', O.pending, true)],
        rows: parts('processor', 'processor'),
      },
      {
        title: 'An exporter sends the batch',
        body: `<p>Every 5 seconds (<code>OTEL_BSP_SCHEDULE_DELAY</code>), or sooner once 512 spans are waiting, the processor hands a batch to the <em>exporter</em>. The exporter encodes the spans and sends them to one backend. The console exporter in step 2 printed them; the OTLP exporter sends them over the network.</p>
<p>Here it sends to Jaeger, a tracing backend that stores spans and shows them in a web page. Open it, and the trace is there under a service called <code>unknown_service:python</code>.</p>`,
        code: `docker run -d --name jaeger --network lab -p 16686:16686 jaegertracing/jaeger   # on the host
OTEL_TRACES_EXPORTER=otlp OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318 \\
  OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf ${RUN}
# then open http://localhost:16686 and pick the service`,
        blocks: [app(), sdk(), jaeger(true), ...kept('backend', O.stored, true)],
        rows: parts('exporter', 'exporter'),
      },
      {
        title: 'OTLP and the service name',
        body: `<p>The exporter speaks <em>OTLP</em>, the OpenTelemetry Protocol: spans, metrics and logs, usually encoded as protobuf, sent over gRPC to port 4317 or over HTTP to port 4318, where traces go to <code>/v1/traces</code>. Jaeger, the Collector and many vendors accept it.</p>
<p><code>unknown_service:python</code> is the fallback the SDK uses when nobody names the service. Set <code>OTEL_SERVICE_NAME=checkout</code>, and every span carries <code>service.name=checkout</code>. These settings are plain environment variables, with the same names in every language's SDK.</p>`,
        code: `export OTEL_SERVICE_NAME=checkout OTEL_TRACES_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318 OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
${RUN}
curl -s localhost:16686/api/services   # on the host
# {"data":["checkout","unknown_service:python"], …}   (for example)`,
        blocks: [app(), sdk(true), jaeger(), ...kept('backend', O.stored), span('r1', 'queue', 1, O.pending, true)],
        rows: parts('resource', 'resource'),
      },
      {
        title: 'Change the backend, not the code',
        body: `<p>Nothing in the code names Jaeger. To send somewhere else, change <code>OTEL_EXPORTER_OTLP_ENDPOINT</code> and run the same program. Here it points at an OpenTelemetry <em>Collector</em>, a program that receives OTLP and forwards it; the next lesson opens it up.</p>
<p>This is the point of the split. Libraries depend on the API only, the application picks the SDK once, and the exporter's settings decide where data goes. Moving from one vendor to another changes configuration, not code.</p>`,
        code: `docker run -d --name otelcol --network lab otel/opentelemetry-collector-contrib   # on the host
OTEL_EXPORTER_OTLP_ENDPOINT=http://otelcol:4318 ${RUN}
docker logs otelcol 2>&1 | grep -m1 'Name *: checkout'   # on the host
#     Name           : checkout`,
        blocks: [app(), sdk(), collector(true), span('r1', 'backend', 1, O.stored, true)],
        rows: parts('resource', 'exporter'),
      },
      {
        title: 'Instrumentation without code changes',
        ask: {
          kind: 'pick',
          prompt:
            'Most spans come from packages that wrap a library such as Flask and call the API for you. Which block are those packages installed into?',
          answer: 'app',
          explain:
            'Instrumentation libraries run inside the application, so <code>opentelemetry-bootstrap</code> installs them into checkout, where they call the API for each request and query.',
        },
        body: `<p>So far the code started its own span. Most spans come from <em>instrumentation libraries</em>: packages that wrap a web framework or a database driver and call the API for you, one span per HTTP request or SQL query. <code>opentelemetry-bootstrap</code> finds the libraries a Python application uses and installs the matching packages; the Java agent does the same job inside the JVM.</p>
<p>Not every signal is equally finished. Traces and metrics are stable in the Python and JavaScript SDKs; their logs support is still in development.</p>`,
        code: `pip install -q flask && opentelemetry-bootstrap -a install
pip list 2>/dev/null | grep instrumentation-flask
# opentelemetry-instrumentation-flask 0.67b1   (for example)`,
        blocks: [
          app(true),
          sdk(),
          collector(),
          span('a1', 'api', 1, O.value, true),
          span('a2', 'api', 2, O.value, true),
          span('r1', 'backend', 1, O.stored),
        ],
        rows: parts('resource', 'api'),
      },
    ],
  },
  takeaways: [
    'Code and libraries call the OpenTelemetry API; without an SDK every call returns a no-op span.',
    'The SDK records spans, asks a sampler which traces to keep, and queues ended spans: by default at most 2,048, sent every 5 seconds or 512 at a time.',
    'An exporter sends each batch as OTLP, over gRPC on port 4317 or HTTP on port 4318.',
    'Environment variables such as OTEL_SERVICE_NAME and OTEL_EXPORTER_OTLP_ENDPOINT name the service and choose the backend, so changing backends changes no code.',
  ],
  further: [
    {
      label: 'OpenTelemetry: SDK environment variables',
      href: 'https://opentelemetry.io/docs/specs/otel/configuration/sdk-environment-variables/',
    },
    {
      label: 'OpenTelemetry: OTLP exporter configuration',
      href: 'https://opentelemetry.io/docs/specs/otel/protocol/exporter/',
    },
    { label: 'OpenTelemetry: status of each language', href: 'https://opentelemetry.io/docs/languages/' },
    {
      label: 'OpenTelemetry: Python zero-code instrumentation',
      href: 'https://opentelemetry.io/docs/zero-code/python/',
    },
  ],
};
