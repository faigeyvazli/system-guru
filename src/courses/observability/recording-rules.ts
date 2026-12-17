import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: at the back (y 0), the raw series a dashboard query reads: six request counters, one tile each (three
 * instances × two status codes). In front (y 3), the series a recording rule writes, one tile per evaluation, 15 s
 * apart. The rule engine stands right of its series, a dashboard behind the raw series. Block ids: c1..c6 raw series,
 * r1..r6 recorded samples, next the next evaluation, skip a skipped one.
 */

const RAW_Y = 0;
const REC_Y = 3;
const RATES = ['2.1', '2.3', '2.2', '2.4', '2.4', '2.3'];

const rules = (focus = false) => pillar('rules', 6.6, 3.2, 'rule engine', { kind: O.component, h: 1.3, focus });
const dash = (focus = false) => pillar('dash', 2.6, -1.9, 'dashboard', { kind: O.app, h: 1.3, focus });

const raw = (focus = false): Block[] =>
  Array.from({ length: 6 }, (_, i) => tup(`c${i + 1}`, i + 1, O.series, `#${i + 1}`, { y0: RAW_Y, focus }));

/** Recorded samples on tiles 1..n, except those in `skip`. */
const recorded = (n: number, focus: number[] = [], skip: number[] = []): Block[] =>
  RATES.slice(0, n).flatMap((v, i) =>
    skip.includes(i + 1) ? [] : [tup(`r${i + 1}`, i + 1, O.value, v, { y0: REC_Y, focus: focus.includes(i + 1) })],
  );
const next = (n: number, focus = false) => tup('next', n, O.later, 'next', { y0: REC_Y, focus });

const reads = (to: string, id = `reads-${to}`): Link => ({ id, from: 'dash', to, kind: 'points' });
const evaluates = (to: string): Link => ({ id: `eval-${to}`, from: 'rules', to, kind: 'points' });

const NAME = 'job:prometheus_http_requests:rate5m';
const cost = (what: string, amount: string, per: string, state: InspectorRow['state'], label: string) =>
  row([what, amount, per], state, label);

const Q = `curl -s localhost:9090/api/v1/query --data-urlencode`;

export const lesson: Lesson = {
  slug: 'recording-rules',
  module: 'prometheus',
  title: 'Saving a query ahead of time',
  summary:
    'Take a query a dashboard runs on every refresh and let Prometheus run it once every 15 seconds instead, storing the answer as a new series that is cheap to read. This is a recording rule.',
  minutes: 9,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['What rate() does when a process restarts', 'Where the samples are stored'],
  scene: {
    floors: [
      { x: 0, y: RAW_Y, cols: 6, rows: 1, numbers: false, label: 'raw series' },
      {
        x: 0,
        y: REC_Y,
        cols: 6,
        rows: 1,
        label: 'recorded series',
        colLabels: ['0s', '15s', '30s', '45s', '60s', '75s'],
      },
    ],
    legend: legend(
      ['component', 'rule engine'],
      ['app', 'dashboard'],
      ['series', 'raw series'],
      ['value', 'recorded sample'],
      ['later', 'next run'],
    ),
    inspector: {
      title: 'What a refresh costs',
      hint: 'one dashboard panel; series counts and values are examples',
      columns: ['query', 'reads', 'when'],
    },
    steps: [
      {
        title: 'A dashboard repeats one query',
        body: `<p>A dashboard panel shows requests per second for each job: the sum, per job, of <code>rate()</code> over every request counter, shown in the command below. To answer it, Prometheus reads five minutes of samples from every matching series, here six, and adds up their rates.</p>
<p>It does that on every refresh, for every person who has the dashboard open. With six series it is quick. With 50,000 series behind the same panel, every refresh reads millions of samples, and the dashboard slows down.</p>`,
        code: `${Q} 'query=sum by (job) (rate(prometheus_http_requests_total[5m]))'
# one number per job, computed from every matching series`,
        blocks: [dash(true), rules(), ...raw(true)],
        links: [reads('c6')],
        rows: [cost('sum(rate(…))', '6 series × 5 min', 'every refresh', 'warning', 'repeated')],
      },
      {
        title: 'A rule saves the query',
        body: `<p>A <em>recording rule</em> tells Prometheus to run a query on a timer and store the answer as a new series. It has two parts: <code>record</code>, the name of the series to write, and <code>expr</code>, the query.</p>
<p>Rules live in YAML files. Each file holds groups, and each group has a name and a list of rules. Write one group with one rule into <code>rules.yml</code> in an empty folder.</p>`,
        code: `cat > rules.yml <<'EOF'
groups:
  - name: http
    rules:
      - record: job:prometheus_http_requests:rate5m
        expr: sum by (job) (rate(prometheus_http_requests_total[5m]))
EOF`,
        blocks: [dash(), rules(true), ...raw()],
        rows: [cost('sum(rate(…))', '6 series × 5 min', 'every refresh', 'warning', 'repeated')],
      },
      {
        title: 'The name says what it holds',
        body: `<p>The Prometheus docs name recording rules <code>level:metric:operations</code>. The <em>level</em> is the labels left after aggregation, here <code>job</code>. The metric is the source name, with <code>_total</code> dropped once a rate is taken. The operations come last, newest first: <code>rate5m</code>.</p>
<p>So <code>job:prometheus_http_requests:rate5m</code> reads as "per job, requests, rate over 5 minutes". <code>promtool</code>, shipped in the same image, checks a rule file without a server.</p>`,
        code: `docker run --rm -v "$PWD":/w --entrypoint promtool prom/prometheus check rules /w/rules.yml
# Checking /w/rules.yml
#   SUCCESS: 1 rules found`,
        blocks: [dash(), rules(true), ...raw()],
        rows: [row([NAME, '—', 'not loaded'], 'neutral', 'checked')],
      },
      {
        title: 'rule_files loads the file',
        body: `<p>Prometheus reads rule files listed under <code>rule_files</code> in its configuration; paths are relative to the configuration file. <code>evaluation_interval</code> sets how often rules run. Its default is 1 minute; the file shipped in the image sets 15 seconds, and so does this one.</p>
<p>Restart the lab container with both files mounted. A running server also reloads rule files on a <code>HUP</code> signal, and keeps the old rules if a new file is invalid.</p>`,
        code: `printf 'global:\\n  scrape_interval: 15s\\n  evaluation_interval: 15s\\nrule_files:\\n  - rules.yml\\nscrape_configs:\\n  - job_name: prometheus\\n    static_configs:\\n      - targets: ["localhost:9090"]\\n' > prometheus.yml
docker rm -f prom; docker run -d --name prom -p 9090:9090 -v "$PWD":/etc/prometheus prom/prometheus`,
        blocks: [dash(), rules(true), ...raw(), next(1, true)],
        rows: [row([NAME, 'loaded', 'every 15 s'], 'new', 'waiting')],
      },
      {
        title: 'Every evaluation writes a sample',
        ask: {
          kind: 'choose',
          prompt:
            'The rule <code>sum by (job) (rate(…))</code> runs over the six raw series, all of one job. How many series does each evaluation write?',
          options: ['One, for the one job', 'Six, one per raw series', 'Three, one per instance'],
          answer: 0,
          explain:
            'The query keeps only the <code>job</code> label, so it returns one series per job, and the rule writes one sample per output series.',
        },
        body: `<p>Every 15 seconds the rule engine runs the query at that moment and writes the result: one sample per output series, stamped with the evaluation time. With one job, that is one series.</p>
<p>The samples go into the head and the WAL like scraped ones; the storage does not care where they came from. The new series carries only the labels the query kept, here <code>job</code>, plus any <code>labels</code> the rule adds.</p>`,
        code: `${Q} 'query=job:prometheus_http_requests:rate5m'
# "metric":{"__name__":"job:prometheus_http_requests:rate5m","job":"prometheus"},"value":[…]`,
        blocks: [dash(), rules(true), ...raw(), ...recorded(3, [3]), next(4)],
        links: [evaluates('r3')],
        rows: [row([NAME, '1 series', 'every 15 s'], 'live', 'recorded')],
      },
      {
        title: 'The dashboard reads one series',
        body: `<p>Point the panel at <code>job:prometheus_http_requests:rate5m</code> instead. A refresh now reads one sample per point from one series, whatever the number of raw series behind it. The work happens once per evaluation, not once per viewer.</p>
<p>The answer is only as fresh as the last evaluation, at most 15 seconds old here. Use the rule for graphs and alerts over many series; ad hoc questions still go to the raw data.</p>`,
        code: `${Q} 'query=job:prometheus_http_requests:rate5m[1m]'
# four recorded samples, 15 s apart`,
        blocks: [dash(true), rules(), ...raw(), ...recorded(4, [4]), next(5)],
        rows: [
          cost('sum(rate(…))', '6 series × 5 min', 'every refresh', 'neutral', 'before'),
          cost(NAME, '1 series', 'every refresh', 'live', 'now'),
        ],
      },
      {
        title: 'A group runs in order',
        body: `<p>The rules of one group run one after another, all with the same evaluation time, so a later rule can read what an earlier one has just written. The docs' examples use that: a rate per instance first, then a sum of it per job.</p>
<p>Each group runs on its own timer. A group can set its own <code>interval</code>; without one it uses <code>evaluation_interval</code>. The rules API lists each group with its interval and last evaluation.</p>`,
        code: `curl -s localhost:9090/api/v1/rules | grep -o '"interval":[0-9]*'
# "interval":15   seconds, for the group http`,
        blocks: [dash(), rules(true), ...raw(), ...recorded(4), next(5, true)],
        links: [evaluates('next')],
        rows: [row(['group http', '1 rule', 'every 15 s'], 'new', 'next run')],
      },
      {
        title: 'A slow group skips a turn',
        ask: {
          kind: 'choose',
          prompt:
            'The evaluation that started at 45 s runs until 80 s, past both the 60 s and the 75 s turns. What happens to the 60 s turn?',
          options: ['Skipped, leaving a gap', 'Run late, at 80 s', 'Run at 60 s, beside the slow one'],
          answer: 0,
          explain:
            'A group runs one evaluation at a time; when the slow one ends, Prometheus runs only the latest turn due, 75 s, and skips the 60 s one as missed.',
        },
        body: `<p>A group runs one evaluation at a time. When a slow one ends, Prometheus runs only the latest turn that came due meanwhile, late but stamped with its own time, and skips any earlier ones instead of queueing them. Here the 45 s run lasted past 75 s: the 60 s turn is skipped, the series has a gap, and a counter of missed evaluations for that group goes up.</p>
<p>A rule over too many series can cause this. Check how long each group takes, and split a slow group, or give it a longer <code>interval</code>.</p>`,
        code: `${Q} 'query=prometheus_rule_group_iterations_missed_total'
# missed evaluations per group; prometheus_rule_group_last_duration_seconds says how long each took`,
        blocks: [
          dash(),
          rules(true),
          ...raw(),
          ...recorded(6, [6], [5]),
          tup('skip', 5, O.gone, 'skip', { y0: REC_Y, focus: true }),
        ],
        rows: [
          row(['60 s', 'still running', 'skipped'], 'dead', 'missed'),
          row(['75 s', 'late, at 80 s', 'written'], 'live', 'recorded'),
        ],
      },
      {
        title: 'History starts at the first run',
        body: `<p>A recording rule only writes from the moment it is loaded. Ask for last week of <code>job:prometheus_http_requests:rate5m</code> and the graph starts today, even though the raw series go back further.</p>
<p>To fill the past, <code>promtool tsdb create-blocks-from rules</code> runs the rules over a time range against a Prometheus server and writes blocks, which you then move into the data directory. Changing a rule's query does not rewrite what it already recorded.</p>`,
        code: `docker exec prom promtool tsdb create-blocks-from rules --help
# --start is required; --end defaults to 3 hours ago`,
        blocks: [dash(), rules(), ...raw(), ...recorded(6, [1], [5]), tup('skip', 5, O.gone, 'skip', { y0: REC_Y })],
        rows: [
          row([NAME, 'from first run', 'on'], 'live', 'recorded'),
          row([NAME, 'before it', 'none'], 'neutral', 'no data'),
        ],
      },
    ],
  },
  takeaways: [
    'A recording rule runs a query on a timer and stores the answer as a new series; dashboards and alerts read that series instead of the raw ones.',
    'Rules live in groups in YAML files listed under rule_files; evaluation_interval defaults to 1 minute, and the image’s file sets 15 seconds.',
    'Name rules level:metric:operations, for example job:prometheus_http_requests:rate5m; check files with promtool check rules.',
    'Rules in a group run in order at the same timestamp; when a slow evaluation ends, only the latest turn that came due runs, late, and earlier ones are skipped, leaving gaps.',
    'Recorded data starts when the rule is loaded; promtool tsdb create-blocks-from rules can backfill it.',
  ],
  further: [
    {
      label: 'Prometheus: recording rules',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/recording_rules/',
    },
    { label: 'Prometheus: naming rules (best practices)', href: 'https://prometheus.io/docs/practices/rules/' },
    {
      label: 'Prometheus: backfilling recording rules',
      href: 'https://prometheus.io/docs/prometheus/latest/storage/#backfilling-for-recording-rules',
    },
  ],
};
