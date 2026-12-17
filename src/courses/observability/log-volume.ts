import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: at the back, lines per second by level as bars (the floor's columns name the levels) (DEBUG, INFO, WARN, ERROR), heights roughly to scale above
 * 100 lines/s, short flat blocks below that. In front, what reaches the disk: one day and 30 days of logs as wide
 * blocks whose labels shrink as each step cuts volume; then retention tiers (hot, archive, deleted); then Docker's
 * rotated log files. Every number is the lesson's own example: 200 requests/s, 5 lines per request, 300 bytes per
 * line.
 */

const RATE_Y = 0;
const DISK_Y = 3;

const shop = (focus = false) => pillar('shop', 5, -0.6, 'shop', { kind: O.app, h: 1.3, focus });

type Rates = { dbg: number; info: number; warn: number; err: number };
const TILE: Record<keyof Rates, number> = { dbg: 1, info: 2, warn: 3, err: 4 };

/** One bar per level; 0 means the level is not written at all. */
const bars = (r: Rates, focus: (keyof Rates)[] = []): Block[] =>
  (Object.keys(TILE) as (keyof Rates)[])
    .filter((k) => r[k] > 0)
    .map((k) => {
      const v = r[k];
      const h = v >= 100 ? v / 250 : v >= 30 ? 0.4 : 0.3;
      return {
        id: `b-${k}`,
        x: TILE[k] - 1 + 0.14,
        y: RATE_Y + 0.14,
        w: 0.72,
        d: 0.72,
        h,
        kind: k === 'err' ? O.gone : O.value,
        label: `${v}/s`,
        focus: focus.includes(k),
      };
    });

/** A wide block on the disk floor, starting at tile `from`, `span` tiles wide. */
const disk = (id: string, from: number, span: number, label: string, kind: Block['kind'], focus = false): Block => ({
  id,
  x: from - 1 + 0.14,
  y: DISK_Y + 0.14,
  w: span - 0.28,
  d: 0.72,
  h: 0.5,
  kind,
  label,
  focus,
});
const day = (label: string, focus = false) => disk('day', 1, 2, label, O.stored, focus);
const month = (label: string, focus = false) => disk('month', 3, 4, label, O.stored, focus);

const FULL: Rates = { dbg: 600, info: 350, warn: 40, err: 10 };
const NO_DEBUG: Rates = { ...FULL, dbg: 0 };
const SAMPLED: Rates = { ...NO_DEBUG, info: 35 };
const DEDUPED: Rates = { ...SAMPLED, warn: 4 };

/** 300 bytes a line, 86,400 seconds a day: 25.92 MB a day for each line per second. */
const perDay = (lines: number) => {
  const gb = (lines * 300 * 86400) / 1e9;
  return gb >= 10 ? `${gb.toFixed(1)} GB` : gb >= 1 ? `${gb.toFixed(2)} GB` : `${(gb * 1000).toFixed(0)} MB`;
};
const level = (name: string, v: number, state: InspectorRow['state'], label?: string) =>
  v > 0
    ? row([name, `${v} lines/s`, `${perDay(v)} a day`], state, label ?? 'written')
    : row([name, 'not written', '0'], 'unused', 'off');
const levels = (r: Rates, note: Partial<Record<keyof Rates, string>> = {}): InspectorRow[] => {
  const total = r.dbg + r.info + r.warn + r.err;
  return [
    level('DEBUG', r.dbg, 'live', note.dbg),
    level('INFO', r.info, note.info ? 'new' : 'live', note.info),
    level('WARN', r.warn, note.warn ? 'new' : 'live', note.warn),
    level('ERROR', r.err, 'dead', 'kept'),
    row(['total', `${total} lines/s`, `${perDay(total)} a day`], 'key', 'total'),
  ];
};

export const lesson: Lesson = {
  slug: 'log-volume',
  module: 'logs',
  title: 'Logs cost more than you think',
  summary:
    'Work out what one service writes a day from four numbers, then cut it: turn off debug lines, keep 1 in 10 of the rest, collapse repeated lines, and keep old logs in cheaper tiers. This is log volume, sampling and retention.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16, Docker Engine',
  prerequisites: ['A log line a machine can read', 'Finding one line in a billion'],
  scene: {
    floors: [
      {
        x: 0,
        y: RATE_Y,
        cols: 4,
        rows: 1,
        colLabels: ['DBG', 'INFO', 'WARN', 'ERR'],
      },
      { x: 0, y: DISK_Y, cols: 6, rows: 1, numbers: false, label: 'disk' },
    ],
    legend: legend(
      ['app', 'service'],
      ['value', 'lines/s'],
      ['gone', 'errors'],
      ['stored', 'on disk'],
      ['other', 'archive'],
      ['ending', 'deleted next'],
    ),
    inspector: {
      title: 'Log volume',
      hint: 'assumed: 200 requests/s, 5 lines each, 300 bytes a line; example numbers, not prices',
      columns: ['what', 'rate', 'size'],
    },
    steps: [
      {
        title: 'Volume is a multiplication',
        body: `<p>Log volume is four numbers multiplied: requests per second, lines per request, bytes per line, and seconds. Take a service with these assumptions: 200 requests a second, 5 lines per request, 300 bytes per line. That is 1,000 lines and 300 KB every second.</p>
<p>A day has 86,400 seconds, so this service writes about 26 GB of logs a day. Every number here is an example, not a measurement; put your own into the same multiplication.</p>`,
        code: `echo $((200 * 5 * 300 * 86400))
# 25920000000   bytes a day, about 26 GB`,
        blocks: [shop(true), ...bars(FULL), day('26 GB', true)],
        rows: levels(FULL),
      },
      {
        title: 'Bytes per line, measured',
        body: `<p>Of the four numbers, bytes per line is the easiest to guess wrong. Measure it: count the lines and bytes a container wrote, then divide. Field names, quotes and long messages all add up; a line carrying a stack trace can be many times the average.</p>
<p>The same event costs more as JSON than as logfmt, because JSON repeats quotes and braces around every key. Measure again after any change to the log format.</p>`,
        code: `docker logs prom 2>&1 | wc -lc
# 41  8436   lines, then bytes: about 200 bytes a line (for example)`,
        blocks: [shop(), ...bars(FULL), day('26 GB', true)],
        rows: [
          row(['line', 'assumed', '300 B'], 'key', 'example'),
          row(['all lines', '1,000 lines/s', '25.9 GB a day'], 'key', 'total'),
        ],
      },
      {
        title: 'A month on disk',
        body: `<p>Logs are kept for a while, so the bill is the daily volume times the days kept. At 26 GB a day, 30 days is about 778 GB for one service, before the log store adds its index or keeps a second copy for safety.</p>
<p>Look at where it comes from: in this example 600 of the 1,000 lines a second are <code>DEBUG</code>, written for a developer chasing a bug. They make up 60% of the bill and are rarely read.</p>`,
        code: `echo $((25920000000 * 30 / 1000000000))
# 777   GB for 30 days`,
        blocks: [shop(), ...bars(FULL, ['dbg']), day('26 GB'), month('778 GB · 30 d', true)],
        rows: [...levels(FULL).slice(0, 4), row(['30 days', '1,000 lines/s', '778 GB'], 'warning', 'month')],
      },
      {
        title: 'The level is a volume dial',
        body: `<p>The cheapest line is the one never written. A program drops every line below its configured level, so running production at <code>info</code> instead of <code>debug</code> removes the 600 debug lines a second at the source.</p>
<p>That cuts this service to 400 lines a second, about 10.4 GB a day. Prometheus runs at <code>info</code> by default, so it writes no debug lines at all. Turn debug on for one service while you chase a bug, then off again.</p>`,
        code: `docker logs prom 2>&1 | grep -c 'level=DEBUG'
# 0   the default level is info`,
        blocks: [shop(), ...bars(NO_DEBUG), day('10 GB', true), month('311 GB · 30 d')],
        rows: levels(NO_DEBUG),
      },
      {
        title: 'Sampling keeps 1 in 10',
        ask: {
          kind: 'pick',
          prompt:
            "Sampling now keeps 1 in 10 routine lines and every line that may signal trouble. Which level's bar shrinks?",
          answer: 'b-info',
          explain:
            'INFO lines are the routine ones, so they fall from 350 to 35 a second while every WARN and ERROR line is kept.',
        },
        body: `<p><em>Sampling</em> keeps only a share of the lines: here 1 in 10 <code>INFO</code> lines, and every <code>WARN</code> and <code>ERROR</code>. Routine lines repeat the same story thousands of times, so a tenth still shows what normal looks like; the rare bad lines are all kept.</p>
<p>INFO falls from 350 to 35 lines a second, and the service now writes 85 lines a second, about 2.2 GB a day. Remember the share when you count: each kept INFO line stands for 10.</p>`,
        code: `docker logs prom 2>&1 | awk '/level=(WARN|ERROR)/ || NR % 10 == 0'
# every 10th line, plus every warning and error`,
        blocks: [shop(), ...bars(SAMPLED, ['info']), day('2.2 GB', true), month('66 GB · 30 d')],
        rows: levels(SAMPLED, { info: '1 in 10' }),
      },
      {
        title: 'Keep whole requests, not lines',
        body: `<p>Sampling single lines has a flaw: a request keeps line 2 of its 5 and loses the rest, so its story has holes. Decide per request instead: keep or drop every line of a request together, using its trace ID.</p>
<p>A trace ID is random hex, so "keep the requests whose trace ID ends in 0" keeps about 1 in 16, across every service the request touched, with no coordination between them. A later lesson does the same for traces.</p>`,
        code: `printf '%s\\n' '{"trace_id":"4bf92f3577b34da6a3ce929d0e0e4730","msg":"kept"}' \\
  '{"trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","msg":"dropped"}' | jq -c 'select(.trace_id | endswith("0"))'
# {"trace_id":"4bf92f3577b34da6a3ce929d0e0e4730","msg":"kept"}`,
        blocks: [shop(true), ...bars(SAMPLED, ['info']), day('2.2 GB'), month('66 GB · 30 d')],
        rows: levels(SAMPLED, { info: 'by trace' }),
      },
      {
        title: 'Repeated lines, counted once',
        body: `<p>When a dependency goes down, a service can write the same warning on every retry: "connection refused", 40 times a second. <em>Deduplication</em> writes the line once with a count, such as "repeated 400 times in 10 s", instead of 400 copies.</p>
<p>Assume 9 in 10 warnings here are such repeats: WARN falls from 40 to 4 lines a second, and the service writes 49 lines a second, about 1.3 GB a day. Count the repeats in the lab's logs, ignoring the time field.</p>`,
        code: `docker logs prom 2>&1 | cut -d' ' -f2- | sort | uniq -c | sort -rn | head -3
# the most repeated lines, each with its count`,
        blocks: [shop(), ...bars(DEDUPED, ['warn']), day('1.3 GB', true), month('38 GB · 30 d')],
        rows: levels(DEDUPED, { info: '1 in 10', warn: 'deduped' }),
      },
      {
        title: 'Retention in tiers',
        body: `<p><em>Retention</em> is how long logs are kept. Most searches look at the last few days, so keep those in a fast, searchable store and move older logs to cheaper storage that takes longer to read. Delete them when no rule or question needs them.</p>
<p>Here: 7 days searchable, about 8.9 GB; archived until day 90, about 105 GB more; then deleted. Prometheus keeps its metrics 15 days unless told otherwise; logs need a rule of their own.</p>`,
        code: `docker logs prom 2>&1 | grep -m1 retention
# … msg="No time or size retention was set so using the default time retention" duration=15d`,
        blocks: [
          shop(),
          ...bars(DEDUPED),
          disk('hot', 1, 2, 'hot · 7 d', O.stored, true),
          disk('cold', 3, 3, 'archive · 90 d', O.other, true),
          disk('del', 6, 1, 'del', O.ending),
        ],
        rows: [
          row(['days 1–7', 'searchable', '8.9 GB'], 'chunk', 'hot'),
          row(['days 8–90', 'archived', '105 GB'], 'neutral', 'archive'),
          row(['after 90', 'deleted', '0'], 'expiring', 'deleted'),
        ],
      },
      {
        title: "Docker's own log file",
        ask: {
          kind: 'choose',
          prompt:
            "A container uses Docker's default <code>json-file</code> log driver with no log options set. How large can its log file grow?",
          options: ['Until the disk is full', 'To 10 MB, then it rotates', 'To 100 MB, then old lines go'],
          answer: 0,
          explain:
            "The <code>json-file</code> driver's <code>max-size</code> defaults to unlimited, so nothing rotates or deletes the file until you set it.",
        },
        body: `<p>Docker's default log driver, <code>json-file</code>, has no size limit: <code>max-size</code> defaults to unlimited, so a busy container's log file grows until the disk is full. Set <code>max-size</code> and <code>max-file</code> to rotate it: with 10 MB and 3 files, Docker keeps at most about 30 MB and deletes the oldest file.</p>
<p>The <code>local</code> driver rotates by default: 5 files of 20 MB each, compressed. Either way, ship the logs elsewhere if you need them longer.</p>`,
        code: `docker inspect -f '{{.HostConfig.LogConfig}}' prom
# {json-file map[]}   no options: no limit (for example)
docker rm -f prom && docker run -d --name prom -p 9090:9090 \\
  --log-opt max-size=10m --log-opt max-file=3 prom/prometheus`,
        blocks: [
          shop(true),
          ...bars(DEDUPED),
          disk('r1', 1, 1, '10m', O.stored),
          disk('r2', 2, 1, '10m', O.stored),
          disk('r3', 3, 1, '10m', O.stored, true),
          disk('del', 4, 1, 'del', O.ending, true),
        ],
        rows: [
          row(['json-file', 'default', 'no limit'], 'dead', 'grows'),
          row(['json-file', 'max-size=10m, 3 files', '≈ 30 MB'], 'live', 'rotates'),
          row(['local', 'default', '5 × 20 MB'], 'live', 'rotates'),
        ],
      },
    ],
  },
  takeaways: [
    'Log volume is requests per second × lines per request × bytes per line × seconds kept; measure each number instead of guessing.',
    'The level is the cheapest control: lines below it are never written. Debug lines are often most of the volume.',
    'Sample routine lines and keep every error; sample by trace ID so a request keeps all its lines or none.',
    'Collapse repeated lines into one with a count, and keep logs in tiers: a few days searchable, older ones archived, then deleted.',
    "Docker's json-file driver keeps container logs without limit unless max-size and max-file are set; the local driver rotates by default.",
  ],
  further: [
    { label: 'Docker: JSON file logging driver', href: 'https://docs.docker.com/engine/logging/drivers/json-file/' },
    { label: 'Docker: local file logging driver', href: 'https://docs.docker.com/engine/logging/drivers/local/' },
    {
      label: 'Prometheus: storage and retention',
      href: 'https://prometheus.io/docs/prometheus/latest/storage/',
    },
    { label: 'OpenTelemetry: logs data model', href: 'https://opentelemetry.io/docs/specs/otel/logs/data-model/' },
  ],
};
