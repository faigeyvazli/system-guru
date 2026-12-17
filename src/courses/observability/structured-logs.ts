import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: two floors. At the back, one log line taken apart: first a single free-text block, then one tile per
 * field (time, level, msg, order, then trace and span IDs), renamed at the end to OpenTelemetry's log record names.
 * In front, a stream of six lines by level: INFO, WARN and ERROR are written, the DEBUG line is not (below the
 * configured level). The checkout and payments services stand behind as pillars; jq stands to the left of the
 * lines and points at the lines a filter keeps.
 */

const LINE_Y = 0;
const LINES_Y = 2.5;

const checkout = (focus = false) => pillar('checkout', 0.6, -1.9, 'checkout', { kind: O.app, h: 1.3, focus });
const payments = (focus = false) => pillar('payments', 3.2, -1.9, 'payments', { kind: O.app, h: 1.3, focus });
const jq = (focus = false) => pillar('jq', -1.5, LINES_Y + 0.1, 'jq', { kind: O.component, h: 1.1, focus });

/** The free-text line: one block across four tiles, nothing a program can pick out. */
const text = (focus = false): Block => ({
  id: 'text',
  x: 0.14,
  y: LINE_Y + 0.14,
  w: 3.72,
  d: 0.72,
  h: 0.5,
  kind: O.value,
  label: 'free text',
  focus,
});

type F = 'time' | 'lvl' | 'msg' | 'ord' | 'trc' | 'span';
const ORDER: F[] = ['time', 'lvl', 'msg', 'ord', 'trc', 'span'];
/** OpenTelemetry log record names for the same fields (shortened to fit a tile). */
const OTEL: Record<F, string> = { time: 'ts', lvl: 'sev', msg: 'body', ord: 'attr', trc: 'trc', span: 'span' };

/** The structured line: one block per field, on tiles 1..n. */
const fields = (shown: F[], focus: F[] = [], otel = false): Block[] =>
  shown.map((f) =>
    tup(`f-${f}`, ORDER.indexOf(f) + 1, O.series, otel ? OTEL[f] : f, { y0: LINE_Y, focus: focus.includes(f) }),
  );

const LEVELS = [
  { id: 'l1', label: 'INFO' },
  { id: 'l2', label: 'INFO' },
  { id: 'l3', label: 'WARN' },
  { id: 'l4', label: 'ERR' },
  { id: 'l5', label: 'INFO' },
  { id: 'l6', label: 'DBG' },
];
/** The stream of lines by level. The DEBUG line is drawn as not written: below Prometheus's default level. */
const lines = (focus: string[] = []): Block[] =>
  LEVELS.map((l, i) =>
    tup(l.id, i + 1, l.label === 'ERR' ? O.gone : l.label === 'DBG' ? O.ending : O.value, l.label, {
      y0: LINES_Y,
      focus: focus.includes(l.id),
    }),
  );

const keeps = (...ids: string[]): Link[] => ids.map((id) => ({ id: `jq-${id}`, from: 'jq', to: id, kind: 'points' }));

const field = (name: string, example: string, note: string, state: InspectorRow['state'] = 'key') =>
  row([name, example, note], state, 'field');

export const lesson: Lesson = {
  slug: 'structured-logs',
  module: 'logs',
  title: 'A log line a machine can read',
  summary:
    'Take one error line apart: from a sentence a person can read to named fields a program can filter, first as logfmt, then as JSON, with a level, shared field names and the trace ID. These are structured logs.',
  minutes: 9,
  versions: 'Prometheus 3.5 to 3.16, OpenTelemetry logs data model',
  prerequisites: ['Logs, metrics and traces answer different questions'],
  scene: {
    floors: [
      { x: 0, y: LINE_Y, cols: 6, rows: 1, numbers: false, label: 'one log line' },
      { x: 0, y: LINES_Y, cols: 6, rows: 1, numbers: false, label: 'lines by level' },
    ],
    legend: legend(
      ['app', 'service'],
      ['component', 'jq'],
      ['series', 'field'],
      ['value', 'line'],
      ['gone', 'error'],
      ['ending', 'not written'],
    ),
    inspector: {
      title: 'The error line',
      hint: 'the fields of one line; values are examples',
      columns: ['field', 'example', 'note'],
    },
    steps: [
      {
        title: 'A line written for people',
        body: `<p>A log line in <em>free text</em> is a sentence for a person: <code>2026-12-16 10:04:31 ERROR payment timed out after 2 s for order 1042</code>. A person reads it at once. A program has to guess where the order number is.</p>
<p>The usual tool is a pattern: take the last word, or match "order" followed by digits. The pattern breaks the day someone rewrites the sentence as "order 1042: payment timeout". The line still reads well; the search quietly finds nothing.</p>`,
        code: `echo '2026-12-16 10:04:31 ERROR payment timed out after 2 s for order 1042' | awk '{print $NF}'
# 1042   (works until someone rewrites the sentence)`,
        blocks: [checkout(true), text(true)],
        rows: [row(['line', '10:04:31 ERROR payment…', 'one string'], 'neutral', 'text')],
      },
      {
        title: 'Key and value pairs: logfmt',
        body: `<p>A <em>structured log</em> writes each fact as a named field. The simplest form is logfmt: <code>key=value</code> pairs separated by spaces, with quotes around values that contain spaces. The same event becomes <code>level=ERROR msg="payment timed out" order_id=1042</code>.</p>
<p>Prometheus 3 logs this way by default, through Go's <code>log/slog</code> package, and writes to standard error. Every line starts with <code>time</code>, <code>level</code>, <code>source</code> (the file and line of code) and <code>msg</code>, then the fields of that event.</p>`,
        code: `docker logs prom 2>&1 | head -2
# time=2026-12-16T10:04:31.512Z level=INFO source=main.go:… msg="Starting Prometheus Server" …
#   (for example)`,
        blocks: [checkout(), ...fields(['time', 'lvl', 'msg', 'ord'], ['time', 'lvl', 'msg', 'ord'])],
        rows: [
          field('time', '2026-12-16T10:04:31Z', 'when'),
          field('level', 'ERROR', 'how urgent'),
          field('msg', 'payment timed out', 'fixed text'),
          field('order_id', '1042', 'the details'),
        ],
      },
      {
        title: 'The same fields as JSON',
        ask: {
          kind: 'pick',
          prompt: 'The same line is written as JSON. Which field keeps its value as a number, written without quotes?',
          answer: 'f-ord',
          explain:
            'Only <code>order_id</code> holds a number, <code>1042</code>; the time, the level and the message are text, so JSON puts them in quotes.',
        },
        body: `<p>JSON puts the same fields in braces: <code>{"level":"ERROR","msg":"payment timed out","order_id":1042}</code>. Quotes and braces cost a few bytes per line. In return a number stays a number, values can nest, and every language has a parser.</p>
<p>Prometheus switches with one flag, <code>--log.format=json</code>; the other allowed value is <code>logfmt</code>, the default. Restart the lab with it and pipe the output through <code>jq</code>, a command-line JSON tool that prints each line as a readable object.</p>`,
        code: `docker rm -f prom && docker run -d --name prom -p 9090:9090 prom/prometheus \\
  --config.file=/etc/prometheus/prometheus.yml --log.format=json
docker logs prom 2>&1 | head -1 | jq .
# { "time": "…", "level": "INFO", "source": "main.go:…", "msg": "…" }   (for example)`,
        blocks: [checkout(), jq(true), ...fields(['time', 'lvl', 'msg', 'ord'], ['ord'])],
        rows: [
          field('time', '"2026-12-16T10:04:31Z"', 'string'),
          field('level', '"ERROR"', 'string'),
          field('msg', '"payment timed out"', 'string'),
          field('order_id', '1042', 'number'),
        ],
      },
      {
        title: 'Levels sort lines by urgency',
        body: `<p>A <em>level</em> says how urgent a line is. Prometheus uses four: <code>DEBUG</code>, <code>INFO</code>, <code>WARN</code> and <code>ERROR</code>. A program drops every line below its configured level before writing it. Prometheus's default is <code>info</code>, so its debug lines never reach the log.</p>
<p>Because the level is a field, counting lines per level is one short command instead of a fragile text match. On a quiet lab, expect almost every line to be <code>INFO</code>.</p>`,
        code: `docker logs prom 2>&1 | jq -r .level | sort | uniq -c
#   23 INFO   (for example)`,
        blocks: [checkout(), jq(), ...fields(['time', 'lvl', 'msg', 'ord'], ['lvl']), ...lines(['l6'])],
        rows: [
          row(['level', 'ERROR', 'written'], 'dead', 'error'),
          row(['level', 'WARN', 'written'], 'live', 'line'),
          row(['level', 'INFO', 'written'], 'live', 'line'),
          row(['level', 'DEBUG', 'below info: dropped'], 'expiring', 'not written'),
        ],
      },
      {
        title: 'A query reads fields, not words',
        body: `<p>With fields, a question becomes a filter on a field. Here <code>jq</code> keeps the lines whose <code>level</code> is <code>WARN</code> or <code>ERROR</code> and prints two fields from each. It never needs to know how the message was worded.</p>
<p>The same works for any field: all lines for order 1042, all lines from one source file, the slowest calls by a <code>duration</code> field. Log stores run such filters over billions of lines; the next lesson shows how they avoid reading them all.</p>`,
        code: `docker logs prom 2>&1 | jq -c 'select(.level == "WARN" or .level == "ERROR") | {level, msg}'
# often prints nothing on a healthy lab`,
        blocks: [checkout(), jq(true), ...fields(['time', 'lvl', 'msg', 'ord']), ...lines(['l3', 'l4'])],
        links: keeps('l3', 'l4'),
        rows: [
          row(['filter', 'level is WARN or ERROR', '2 of 5 lines'], 'key', 'query'),
          row(['level', 'WARN', 'kept'], 'live', 'line'),
          row(['level', 'ERROR', 'kept'], 'dead', 'error'),
        ],
      },
      {
        title: 'One name per field',
        ask: {
          kind: 'choose',
          prompt:
            'The payments service writes the order as <code>orderId</code>, checkout as <code>order_id</code>. A search for <code>order_id</code> 1042 runs over both. What comes back?',
          options: ['Only the checkout lines', 'Lines from both services', 'No lines at all'],
          answer: 0,
          explain:
            'The filter tests a field named <code>order_id</code>, and the payments line has no field by that name, so it is missed without any error.',
        },
        body: `<p>Fields help only if every service spells them the same way. Here <code>checkout</code> writes <code>order_id</code> and <code>payments</code> writes <code>orderId</code>. A search for <code>order_id</code> 1042 finds the checkout lines and silently misses the payments line.</p>
<p>Agree on names once and write them down: <code>order_id</code> everywhere, durations in one unit, levels in one case. OpenTelemetry publishes shared names for common fields, called semantic conventions; a later lesson covers them.</p>`,
        code: `printf '%s\\n' '{"service":"checkout","order_id":1042}' '{"service":"payments","orderId":1042}' \\
  | jq -c 'select(.order_id == 1042)'
# {"service":"checkout","order_id":1042}   the payments line is missed`,
        blocks: [checkout(), payments(true), jq(), ...fields(['time', 'lvl', 'msg', 'ord'], ['ord']), ...lines(['l5'])],
        links: keeps('l4'),
        rows: [
          row(['order_id', '1042', 'checkout'], 'live', 'found'),
          row(['orderId', '1042', 'payments'], 'dead', 'missed'),
        ],
      },
      {
        title: 'Trace IDs in every line',
        body: `<p>Add the request's trace ID and span ID to every line, and a log line leads straight to its trace. OpenTelemetry's guidance for JSON logs names the fields <code>trace_id</code> and <code>span_id</code>, in lowercase hex; a trace ID is 32 hex characters, a span ID 16.</p>
<p>Now "every line of the failed request" is one filter across both services, even though they wrote on different machines. A logging library set up with OpenTelemetry can fill both fields from the active span, so nobody types them.</p>`,
        code: `echo '{"msg":"payment timed out","trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","span_id":"00f067aa0ba902b7"}' \\
  | jq -r 'select(.trace_id == "4bf92f3577b34da6a3ce929d0e0e4736") | .msg'
# payment timed out`,
        blocks: [
          checkout(true),
          payments(true),
          jq(),
          ...fields(['time', 'lvl', 'msg', 'ord', 'trc', 'span'], ['trc', 'span']),
          ...lines(),
        ],
        rows: [
          field('level', 'ERROR', 'how urgent'),
          field('order_id', '1042', 'the details'),
          field('trace_id', '4bf92f35…', '32 hex', 'new'),
          field('span_id', '00f067aa…', '16 hex', 'new'),
        ],
      },
      {
        title: "OpenTelemetry's log record",
        body: `<p>OpenTelemetry defines one shape for a log line, the <em>log record</em>, so tools can exchange logs without guessing. Its main fields: <code>Timestamp</code>, <code>SeverityText</code> and <code>SeverityNumber</code>, <code>Body</code> for the message, <code>Attributes</code> for the other fields, and <code>TraceId</code> and <code>SpanId</code>.</p>
<p><code>SeverityNumber</code> runs from 1 to 24 so that levels from different libraries compare: 9 to 12 is INFO, 17 to 20 is ERROR. Map your fields onto these, and any backend that reads OpenTelemetry can read your logs.</p>`,
        code: `echo '{"time":"2026-12-16T10:04:31Z","level":"ERROR","msg":"payment timed out","order_id":1042}' \\
  | jq '{Timestamp: .time, SeverityText: .level, SeverityNumber: 17, Body: .msg, Attributes: {order_id}}'
# the same line under the log record's field names (a sketch, not the wire format)`,
        blocks: [
          checkout(),
          payments(),
          jq(),
          ...fields(['time', 'lvl', 'msg', 'ord', 'trc', 'span'], ['time', 'lvl', 'msg', 'ord'], true),
          ...lines(),
        ],
        rows: [
          field('Timestamp', '2026-12-16T10:04:31Z', 'time'),
          field('Severity', 'ERROR · 17', 'text · number'),
          field('Body', 'payment timed out', 'msg'),
          field('Attributes', 'order_id=1042', 'other fields'),
        ],
      },
    ],
  },
  takeaways: [
    'Free-text lines are for people; a program reading them depends on the exact wording, which breaks without warning.',
    'Structured logs write named fields, as logfmt key=value pairs or JSON; Prometheus 3 writes logfmt by default and JSON with --log.format=json.',
    'A level field sorts lines by urgency, and lines below the configured level are never written.',
    'Use one name per field in every service, and put trace_id and span_id in every line to join logs to traces.',
    "OpenTelemetry's log record gives the fields shared names: Timestamp, SeverityText, SeverityNumber (1 to 24), Body, Attributes, TraceId, SpanId.",
  ],
  further: [
    { label: 'OpenTelemetry: logs data model', href: 'https://opentelemetry.io/docs/specs/otel/logs/data-model/' },
    {
      label: 'OpenTelemetry: trace context in non-OTLP log formats',
      href: 'https://opentelemetry.io/docs/specs/otel/compatibility/logging_trace_context/',
    },
    {
      label: 'Prometheus: command-line flags (--log.format)',
      href: 'https://prometheus.io/docs/prometheus/latest/command-line/prometheus/',
    },
  ],
};
