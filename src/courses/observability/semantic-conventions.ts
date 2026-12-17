import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one HTTP server span from each of two services, checkout's floor at the back and payments' in front. Each
 * floor has a column per attribute (method, status, path, env); the block holds the value. Teal is a name from the
 * current conventions, the dashed "old name" colour a name a query for the current one will not find. Each service
 * stands at the left end of its floor; a query stands behind, and its `points` arrows reach the status blocks
 * it can find. Block ids: c-* on checkout's span, p-* on payments'.
 */

const CHECKOUT_Y = 0;
const PAYMENTS_Y = 3;
const COLS = ['method', 'status', 'path', 'env'];

const svc = (id: string, y: number, label: string, focus = false) =>
  pillar(id, -1.2, y + 0.1, label, { kind: O.app, h: 1.3, focus });
const query = (focus = false) => pillar('query', 1.6, -2.2, 'query', { kind: O.component, h: 1.5, focus });

type Attr = 'method' | 'status' | 'path' | 'env';
const COL: Record<Attr, number> = { method: 1, status: 2, path: 3, env: 4 };

const attr = (prefix: 'c' | 'p', a: Attr, label: string, current: boolean, focus = false): Block =>
  tup(`${prefix}-${a}`, COL[a], current ? O.value : O.ending, label, {
    y0: prefix === 'c' ? CHECKOUT_Y : PAYMENTS_Y,
    focus,
  });

/** checkout writes the current names from the start. */
const checkout = (env: boolean, focus: Attr[] = []): Block[] => [
  svc('checkout', CHECKOUT_Y, 'checkout', false),
  attr('c', 'method', 'GET', true, focus.includes('method')),
  attr('c', 'status', '500', true, focus.includes('status')),
  attr('c', 'path', '/pay', true, focus.includes('path')),
  ...(env ? [attr('c', 'env', 'prod', true, focus.includes('env'))] : []),
];

/** payments starts on older instrumentation: its HTTP names and its environment name are the old ones. */
const payments = (http: boolean, env: boolean | null, focus: Attr[] = []): Block[] => [
  svc('payments', PAYMENTS_Y, 'payments', false),
  attr('p', 'method', 'POST', http, focus.includes('method')),
  attr('p', 'status', '500', http, focus.includes('status')),
  attr('p', 'path', '/chg', http, focus.includes('path')),
  ...(env === null ? [] : [attr('p', 'env', 'prod', env, focus.includes('env'))]),
];

const finds = (...ids: string[]): Link[] => ids.map((id) => ({ id: `q-${id}`, from: 'query', to: id, kind: 'points' }));

type Name = { meaning: string; current: string; old: string };
const NAMES: Record<Attr, Name> = {
  method: { meaning: 'method', current: 'http.request.method', old: 'http.method' },
  status: { meaning: 'status', current: 'http.response.status_code', old: 'http.status_code' },
  path: { meaning: 'path', current: 'url.path', old: 'http.target' },
  env: { meaning: 'environment', current: 'deployment.environment.name', old: 'deployment.environment' },
};
/** One inspector row per attribute: the name each service writes. */
const names = (attrs: Attr[], paymentsHttp: boolean, paymentsEnv: boolean): InspectorRow[] =>
  attrs.map((a) => {
    const n = NAMES[a];
    const pCurrent = a === 'env' ? paymentsEnv : paymentsHttp;
    const p = pCurrent ? n.current : n.old;
    return row([n.meaning, n.current, p], pCurrent ? 'live' : 'warning', pCurrent ? 'same' : 'differs');
  });

const TG = 'ghcr.io/open-telemetry/opentelemetry-collector-contrib/telemetrygen:latest';
const SCHEMA = 'https://opentelemetry.io/schemas/1.46.0';

export const lesson: Lesson = {
  slug: 'semantic-conventions',
  module: 'opentelemetry',
  title: 'The same names everywhere',
  summary:
    'Two services describe the same failed HTTP request with different attribute names, and one query finds only half. Agree on the OpenTelemetry semantic conventions, attach resource attributes such as service.name, and one query covers every service.',
  minutes: 10,
  versions: 'OpenTelemetry semantic conventions 1.46, Prometheus 3.5 to 3.16',
  prerequisites: ['One API, many backends', 'A pipeline between the app and storage'],
  scene: {
    floors: [
      { x: 0, y: CHECKOUT_Y, cols: 4, rows: 1, label: 'checkout · span', colLabels: COLS },
      { x: 0, y: PAYMENTS_Y, cols: 4, rows: 1, label: 'payments · span', colLabels: COLS },
    ],
    legend: legend(['value', 'current name'], ['ending', 'old name'], ['component', 'query']),
    inspector: {
      title: 'Attribute names',
      hint: 'the name each service writes for the same fact',
      columns: ['meaning', 'checkout', 'payments'],
    },
    steps: [
      {
        title: 'Two services, two spellings',
        body: `<p>Both services answer an HTTP request with status 500. <code>checkout</code> records it on its span as <code>http.response.status_code=500</code>. <code>payments</code> runs older instrumentation and writes <code>http.status_code=500</code>.</p>
<p>A query for errors by the first name finds only the <code>checkout</code> span. Dashboards and alerts built on it miss half the failures, and nothing warns you. To try it, start a Collector with its default file, which prints everything it receives, and send one span from each service with <code>telemetrygen</code>.</p>`,
        code: `docker run -d --name otel-debug --network lab otel/opentelemetry-collector-contrib   # prints all it receives
tg() { docker run --rm --network lab ${TG} "$@" --otlp-insecure --otlp-endpoint otel-debug:4317; }
tg traces --traces 1 --service checkout --telemetry-attributes 'http.response.status_code=500'
tg traces --traces 1 --service payments --telemetry-attributes 'http.status_code=500'
docker logs otel-debug 2>&1 | grep -E -- '-> http\\.(response\\.)?status_code'
# -> http.response.status_code: Int(500)   and   -> http.status_code: Int(500)`,
        blocks: [query(), ...checkout(false, ['status']), ...payments(false, null, ['status'])],
        links: finds('c-status'),
        rows: names(['method', 'status', 'path'], false, false),
      },
      {
        title: 'One agreed name per fact',
        body: `<p>OpenTelemetry's <em>semantic conventions</em> are a shared list of names: which attribute holds which fact, its type, its unit and its allowed values. For an HTTP server span they include <code>http.request.method</code> (<code>GET</code>), <code>http.response.status_code</code> (<code>500</code>), <code>url.path</code> (<code>/pay</code>) and <code>http.route</code>.</p>
<p>Instrumentation libraries follow the list, so a Flask app and a Spring app write the same names. The HTTP conventions were declared stable in version 1.23.0, in 2023.</p>`,
        code: `tg traces --traces 1 --service checkout --telemetry-attributes 'http.request.method="GET"' \\
  --telemetry-attributes 'http.response.status_code=500' --telemetry-attributes 'url.path="/pay"'
docker logs otel-debug 2>&1 | grep -E -- '-> (http|url)\\.' | tail -3
# -> http.request.method: Str(GET)   (for example)`,
        blocks: [query(), ...checkout(false, ['method', 'status', 'path']), ...payments(false, null)],
        links: finds('c-status'),
        rows: names(['method', 'status', 'path'], false, false),
      },
      {
        title: 'Resource attributes describe the sender',
        body: `<p>Some facts belong to the program, not to one span. <em>Resource attributes</em> describe what produced the data, once per process, and travel with every span, metric and log it sends: <code>service.name</code>, <code>service.version</code>, <code>deployment.environment.name</code>.</p>
<p><code>service.name</code> is the one an SDK must always fill in. Without a value it writes <code>unknown_service:</code> and the process name, so services blur together. Set them with <code>OTEL_SERVICE_NAME</code> and <code>OTEL_RESOURCE_ATTRIBUTES</code>. Here both services add their environment, <code>payments</code> under an old name.</p>`,
        code: `# in an app: OTEL_RESOURCE_ATTRIBUTES=service.version=1.4.2,deployment.environment.name=production
tg traces --traces 1 --service checkout --otlp-attributes 'deployment.environment.name="production"'
docker logs otel-debug 2>&1 | grep -m1 -- '-> deployment.environment.name'
# -> deployment.environment.name: Str(production)`,
        blocks: [query(), ...checkout(true, ['env']), ...payments(false, false, ['env'])],
        links: finds('c-status'),
        rows: names(['method', 'status', 'path', 'env'], false, false),
      },
      {
        title: 'Names change until stable',
        ask: {
          kind: 'choose',
          prompt:
            '<code>payments</code> writes the old name <code>deployment.environment</code>. Why could OpenTelemetry rename it in version 1.27.0?',
          options: [
            'It was not yet marked stable',
            'Any name may be renamed in a new version',
            'Resource attributes have no stability level',
          ],
          answer: 0,
          explain:
            'Names not yet marked stable may still change and stable names will not be renamed; <code>deployment.environment.name</code> became stable later, in 1.41.0.',
        },
        body: `<p>Each convention carries a <em>stability level</em>. Names marked development may still change; names marked stable will not be renamed. <code>deployment.environment</code> was renamed <code>deployment.environment.name</code> in version 1.27.0 while it was still in development, and became stable in 1.41.0, with the values <code>production</code>, <code>staging</code>, <code>test</code> and <code>development</code>.</p>
<p>So check the level before you build an alert on a name. Here <code>payments</code> moves to the new environment name, and its environment now matches.</p>`,
        code: `curl -sL ${SCHEMA} | grep 'deployment.environment:'
#               deployment.environment: deployment.environment.name`,
        blocks: [query(), ...checkout(true), ...payments(false, true, ['env'])],
        links: finds('c-status'),
        rows: names(['method', 'status', 'path', 'env'], false, true),
      },
      {
        title: 'The old HTTP names',
        body: `<p>The HTTP names <code>payments</code> writes come from conventions before 1.21.0, when <code>http.method</code> became <code>http.request.method</code> and <code>http.status_code</code> became <code>http.response.status_code</code>. Older libraries still emit them by default.</p>
<p>The move has a switch: <code>OTEL_SEMCONV_STABILITY_OPT_IN=http/dup</code> makes such a library write both the old and the stable names for a while, and <code>http</code> writes only the stable ones. Here <code>payments</code> has moved, and the query finds both 500s.</p>`,
        code: `curl -sL ${SCHEMA} | grep -E '^ +http\\.(method|status_code):'
#               http.method: http.request.method
#               http.status_code: http.response.status_code`,
        blocks: [query(true), ...checkout(true), ...payments(true, true, ['method', 'status', 'path'])],
        links: finds('c-status', 'p-status'),
        rows: names(['method', 'status', 'path', 'env'], true, true),
      },
      {
        title: 'A schema URL names the version',
        body: `<p>Data records which version of the conventions it follows. Each resource can carry a <em>schema URL</em> such as <code>${SCHEMA}</code>. The file at that address lists every rename since the first version, the same lines the last two steps printed.</p>
<p>So a backend or a Collector that receives data in version 1.20 names can translate it to the current ones, instead of you hunting for every old name in your queries. Not every tool does this yet, so the switch in the last step still matters.</p>`,
        code: `docker logs otel-debug 2>&1 | grep -m1 'SchemaURL: https'
# Resource SchemaURL: https://opentelemetry.io/schemas/1.…   (telemetrygen's version)`,
        blocks: [query(), ...checkout(true), ...payments(true, true)],
        links: finds('c-status', 'p-status'),
        rows: names(['method', 'status', 'path', 'env'], true, true),
      },
      {
        title: 'Span names use the route',
        ask: {
          kind: 'pick',
          prompt:
            'On <code>checkout</code>’s span, which attribute should make instrumentation set the span’s own status to Error?',
          answer: 'c-status',
          explain:
            'For a 5xx response an HTTP server span’s status should be set to Error, so the status code 500 decides it; for a 4xx a server span’s status must stay unset.',
        },
        body: `<p>Conventions also fix the span's name. An HTTP server span is named after the method and the <em>route</em>, the path template the framework matched, as in <code>GET /users/:id</code>; the route goes in <code>http.route</code>. Instrumentation must not name it after the raw path, <code>GET /users/42</code>.</p>
<p>One name per route keeps the number of span names small, so a backend can group and graph them. The real path still goes in <code>url.path</code>. Server spans of 5xx responses should get status Error; for a 4xx, the client's mistake, a server span's status must stay unset.</p>`,
        code: `docker logs otel-debug 2>&1 | grep -m2 -E '^ +Name +:'
# telemetrygen picks its own fixed span names; an HTTP server
# instrumentation would write a name such as GET /users/:id`,
        blocks: [query(), ...checkout(true, ['path']), ...payments(true, true, ['path'])],
        links: finds('c-status', 'p-status'),
        rows: names(['method', 'status', 'path', 'env'], true, true),
      },
      {
        title: 'One query covers every service',
        body: `<p>With the same names, one query covers both services. Prometheus can take metrics over OTLP: it turns <code>service.name</code> into the <code>job</code> label and dots into underscores, so <code>http.request.method</code> becomes the label <code>http_request_method</code>.</p>
<p>Send one metric from each service straight to Prometheus and group it by <code>job</code>: both come back from one query. The same names let one Jaeger search, one dashboard and one alert cover every service that follows the conventions.</p>`,
        code: `docker run -d --name promotlp --network lab -p 9091:9090 prom/prometheus \\
  --config.file=/etc/prometheus/prometheus.yml --web.enable-otlp-receiver
for s in checkout payments; do docker run --rm --network lab ${TG} metrics --metrics 1 \\
  --service $s --otlp-http --otlp-insecure --otlp-endpoint promotlp:9090 \\
  --otlp-http-url-path /api/v1/otlp/v1/metrics --telemetry-attributes 'http.request.method="GET"'; done
curl -s localhost:9091/api/v1/query --data-urlencode 'query=count by (job, http_request_method) (gen)'
# two series: job="checkout" and job="payments", each with http_request_method="GET"`,
        blocks: [query(true), ...checkout(true, ['status']), ...payments(true, true, ['status'])],
        links: finds('c-status', 'p-status'),
        rows: names(['method', 'status', 'path', 'env'], true, true),
      },
    ],
  },
  takeaways: [
    'Semantic conventions give every fact one attribute name, so one query, dashboard or alert covers every service.',
    'Resource attributes describe the sender once per process; service.name is required, and without it SDKs write unknown_service.',
    'Names marked development can change: http.method became http.request.method in 1.21.0, deployment.environment became deployment.environment.name in 1.27.0.',
    'A schema URL records which version of the conventions the data follows; during a move, the opt-in value http/dup makes a library write both the old and the stable HTTP names.',
  ],
  further: [
    { label: 'OpenTelemetry: semantic conventions', href: 'https://opentelemetry.io/docs/specs/semconv/' },
    { label: 'OpenTelemetry: HTTP spans', href: 'https://opentelemetry.io/docs/specs/semconv/http/http-spans/' },
    {
      label: 'OpenTelemetry: service attributes',
      href: 'https://opentelemetry.io/docs/specs/semconv/registry/attributes/service/',
    },
    {
      label: 'Prometheus: using Prometheus as an OpenTelemetry backend',
      href: 'https://prometheus.io/docs/guides/opentelemetry/',
    },
  ],
};
