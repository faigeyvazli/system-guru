import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: what Prometheus knows about two targets of the job "api", and the alert rules that watch them. The back
 * floor is the `up` series, one tile per scrape (15 s apart), one row per target. The front floor holds three alert
 * rules as wide blocks: grey while inactive, amber while pending, red while firing. Prometheus and Alertmanager
 * stand on the left; a second Prometheus behind, and an outside heartbeat service on the right, arrive later.
 */

const UP_Y = 0;
const RULE_Y = 3.5;

const prom = (focus = false) => pillar('prom', -1.6, UP_Y + 0.7, 'prometheus', { kind: O.component, h: 1.3, focus });
const am = (focus = false) => pillar('am', -1.6, RULE_Y + 0.6, 'alertmanager', { kind: O.component, h: 1.1, focus });
const prom2 = (focus = false) => pillar('prom2', 2.6, -1.9, 'second', { kind: O.component, h: 1.3, focus });
const outside = (focus = false) => pillar('ext', -3.1, RULE_Y + 3, 'heartbeat', { kind: O.backend, h: 1.1, focus });

const watches: Link = { id: 'watches', from: 'prom2', to: 'prom', kind: 'points' };
const beats: Link = { id: 'beats', from: 'am', to: 'ext', kind: 'points' };

/** One target's `up` samples: '1', '0', 's' (the stale marker after the target vanished) or '' (no sample). */
type Up = '1' | '0' | 's' | '';
const UP_KIND = { '1': O.value, '0': O.gone, s: O.ending } as const;
const upRow = (target: 1 | 2, samples: Up[], focus: number[] = []): Block[] =>
  samples.flatMap((v, i) =>
    v === ''
      ? []
      : [
          tup(`u${target}-${i + 1}`, i + 1, UP_KIND[v], v === 's' ? '' : v, {
            y0: UP_Y + target - 1,
            focus: focus.includes(i + 1),
          }),
        ],
  );

type RuleState = 'inactive' | 'pending' | 'firing';
const RULE_KIND = { inactive: O.other, pending: O.pending, firing: O.gone } as const;
type RuleId = 'down' | 'absent' | 'watchdog';
const RULE_AT: Record<RuleId, number> = { down: 0, absent: 2, watchdog: 4 };
const rule = (id: RuleId, state: RuleState, focus = false): Block => ({
  id: `rule-${id}`,
  x: RULE_AT[id] + 0.14,
  y: RULE_Y + 0.14,
  w: 1.72,
  d: 0.72,
  h: 0.5,
  kind: RULE_KIND[state],
  label: id,
  focus,
});

const PILL: Record<RuleState, [InspectorRow['state'], string]> = {
  inactive: ['neutral', 'inactive'],
  pending: ['warning', 'pending'],
  firing: ['dead', 'firing'],
};
const ruleRow = (name: string, expr: string, returns: string, state: RuleState) =>
  row([name, expr, returns], ...PILL[state]);

const DOWN = 'up{job="api"} == 0';
const ABSENT = 'absent(up{job="api"})';

export const lesson: Lesson = {
  slug: 'watching-the-watcher',
  module: 'together',
  title: 'When the monitoring itself goes quiet',
  summary:
    'A target that vanishes, a metric that was renamed, a Prometheus that stopped: each one silences alerts instead of firing them. Watch absent() turn missing data into an alert, a second Prometheus watch the first, and an alert that always fires prove the path works. This is meta-monitoring.',
  minutes: 11,
  versions: 'Prometheus 3.5 to 3.16, Alertmanager 0.35',
  prerequisites: ['Prometheus asks, the app answers', 'Alert on what users feel', 'One page, not a hundred'],
  scene: {
    floors: [
      {
        x: 0,
        y: UP_Y,
        cols: 6,
        rows: 2,
        label: 'up · every 15 s',
        colLabels: ['0s', '15s', '30s', '45s', '60s', '75s'],
        rowLabels: ['api-1', 'api-2'],
      },
      { x: 0, y: RULE_Y, cols: 6, rows: 1, numbers: false, label: 'alert rules' },
    ],
    legend: legend(
      ['component', 'monitoring'],
      ['backend', 'outside'],
      ['value', 'up = 1'],
      ['ending', 'stale'],
      ['gone', '0 / firing'],
      ['other', 'inactive'],
    ),
    inspector: {
      title: 'Alert rules',
      hint: 'what each rule expression returns now; values are examples',
      columns: ['rule', 'expression', 'returns'],
    },
    steps: [
      {
        title: 'Silence looks like good news',
        body: `<p>Prometheus scrapes two <code>api</code> targets every 15 seconds and evaluates alert rules over the samples; Alertmanager sends the pages. Every alert you rely on needs all of that to keep working.</p>
<p>When any part stops, nothing pages. A quiet night looks the same as a broken pipeline. <em>Meta-monitoring</em> is monitoring the monitoring: checks that Prometheus, Alertmanager and the path between them still work, so that silence means healthy.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
# the default config scrapes only Prometheus itself, as job "prometheus"`,
        blocks: [
          prom(true),
          am(true),
          ...upRow(1, ['1', '1', '1']),
          ...upRow(2, ['1', '1', '1']),
          rule('down', 'inactive'),
        ],
        rows: [ruleRow('ApiDown', DOWN, 'nothing', 'inactive')],
      },
      {
        title: 'up records every scrape',
        body: `<p>For every target, after every scrape, Prometheus writes a sample into a series it makes itself: <code>up</code>, with the target's <code>job</code> and <code>instance</code> labels. The value is 1 when the scrape worked and 0 when it failed.</p>
<p>The target does not report <code>up</code>; Prometheus does. So it is there even when the target is dead or unreachable, which makes it the first thing to alert on. The lab has one target, Prometheus itself.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up'
# one series per target: job="prometheus", instance="localhost:9090", value "1"`,
        blocks: [
          prom(),
          am(),
          ...upRow(1, ['1', '1', '1', '1'], [4]),
          ...upRow(2, ['1', '1', '1', '1'], [4]),
          rule('down', 'inactive'),
        ],
        rows: [ruleRow('ApiDown', DOWN, 'nothing', 'inactive')],
      },
      {
        title: 'up == 0 finds dead targets',
        body: `<p>The <code>api-2</code> process crashes. Its next scrapes fail, and Prometheus writes 0. The rule <code>up{job="api"} == 0</code> now returns one series, for <code>api-2</code>, and after its <code>for</code> time the alert fires.</p>
<p>A comparison in PromQL is a filter: it keeps the series that pass and drops the rest. When every target is up, the expression returns nothing at all, and nothing is exactly what an inactive alert looks like.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up == 0'
# "result":[]   every target is up, so the filter keeps nothing`,
        blocks: [
          prom(),
          am(),
          ...upRow(1, ['1', '1', '1', '1', '1']),
          ...upRow(2, ['1', '1', '1', '0', '0'], [4, 5]),
          rule('down', 'firing', true),
        ],
        rows: [ruleRow('ApiDown', DOWN, 'api-2 → 0', 'firing')],
      },
      {
        title: 'A target that disappears',
        ask: {
          kind: 'choose',
          prompt:
            'A deploy changes a label, and service discovery finds no <code>api</code> target any more. What does <code>up{job="api"} == 0</code> return?',
          options: ['Two series, one per target', 'Nothing at all', 'One series with the value 0'],
          answer: 1,
          explain:
            'Once discovery drops the targets, Prometheus stops writing <code>up</code> for them, so the filter has no series to keep and returns nothing, which looks the same as healthy.',
        },
        body: `<p>Now a different failure. A deploy changes a label, and service discovery no longer finds any <code>api</code> target. Prometheus stops scraping them, writes a stale marker into each old series, and from then on writes nothing.</p>
<p>No sample means no <code>up</code> series, not an <code>up</code> of 0. So <code>up{job="api"} == 0</code> returns nothing, and the alert stays inactive while both targets are gone. The same thing happens when Prometheus itself stops.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=up{job="api"}'
# "result":[]   no such series: not 0, nothing`,
        blocks: [
          prom(),
          am(),
          ...upRow(1, ['1', '1', 's'], [3]),
          ...upRow(2, ['1', '1', 's'], [3]),
          rule('down', 'inactive', true),
        ],
        rows: [ruleRow('ApiDown', DOWN, 'nothing', 'inactive')],
      },
      {
        title: 'absent() turns nothing into 1',
        body: `<p><code>absent()</code> does the opposite of a filter. Given a selector with no matching series, it returns one series with the value 1. Given any series, it returns nothing. It copies the labels it can from the selector, so the answer names the job.</p>
<p>A second rule, <code>absent(up{job="api"})</code>, fires while the job has no targets at all. In the lab no job is called <code>api</code>, so it returns 1 right away.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=absent(up{job="api"})'
# "metric":{"job":"api"} … "1"`,
        blocks: [
          prom(),
          am(),
          ...upRow(1, ['1', '1', 's']),
          ...upRow(2, ['1', '1', 's']),
          rule('down', 'inactive'),
          rule('absent', 'firing', true),
        ],
        rows: [
          ruleRow('ApiDown', DOWN, 'nothing', 'inactive'),
          ruleRow('ApiAbsent', ABSENT, '{job="api"} 1', 'firing'),
        ],
      },
      {
        title: 'Rules that can never fire',
        body: `<p>The same trap hides in every rule. An upgrade renames <code>http_errors_total</code>, and <code>rate(http_errors_total[5m]) &gt; 1</code> returns nothing from then on. The rule shows no error. It just never fires.</p>
<p>So pair the rules that matter with an absence check on their input. <code>absent_over_time()</code> takes a range and returns 1 only if the range holds no sample at all, which suits metrics that arrive rarely, such as a batch job's last run, and ignores short gaps.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=absent_over_time(up{job="api"}[10m])'
# 1: no sample of up{job="api"} in the last 10 minutes`,
        blocks: [
          prom(),
          am(),
          ...upRow(1, ['1', '1', 's']),
          ...upRow(2, ['1', '1', 's']),
          rule('down', 'inactive'),
          rule('absent', 'firing', true),
        ],
        rows: [
          ruleRow('ApiDown', DOWN, 'nothing', 'inactive'),
          ruleRow('ApiAbsent', ABSENT, '{job="api"} 1', 'firing'),
          ruleRow('ErrorsGone', 'absent_over_time(…[1h])', '1 if gone', 'pending'),
        ],
      },
      {
        title: 'Prometheus reports on itself',
        body: `<p>Prometheus also exposes metrics about its own work. <code>prometheus_rule_evaluation_failures_total</code> counts rule evaluations that failed, per rule group. <code>prometheus_notifications_dropped_total</code> counts alerts it could not send to an Alertmanager. <code>prometheus_tsdb_head_series</code> is the number of series in memory.</p>
<p>One gauge catches a quiet mistake: the number of Alertmanagers Prometheus has found. At 0, rules fire and nobody hears them. The lab's default config names no Alertmanager, so here it reads 0. Alert on all four.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_notifications_alertmanagers_discovered'
# value "0": alerts here go nowhere`,
        blocks: [
          prom(true),
          am(),
          ...upRow(1, ['1', '1', 's']),
          ...upRow(2, ['1', '1', 's']),
          rule('down', 'inactive'),
          rule('absent', 'firing'),
        ],
        rows: [
          row(['eval failures', 'rate(…failures_total[5m]) > 0', 'nothing'], 'neutral', 'inactive'),
          row(['dropped', 'rate(…dropped_total[5m]) > 0', 'nothing'], 'neutral', 'inactive'),
          row(['no AM', '…alertmanagers_discovered < 1', '0'], 'dead', 'firing'),
        ],
      },
      {
        title: 'A second Prometheus watches',
        body: `<p>A Prometheus cannot page about its own death: the rules that would notice run inside it. So a second Prometheus scrapes the first and alerts when <code>up</code> for it drops to 0 or goes absent. Often the two scrape each other.</p>
<p>Run it on another machine, ideally in another zone, and send its alerts by a different path where you can. A watcher that fails with the thing it watches tells you nothing.</p>`,
        code: `printf 'scrape_configs:\\n  - job_name: prom-main\\n    static_configs:\\n      - targets: ["host.docker.internal:9090"]\\n' > prom2.yml
docker run -d --name prom2 -p 9091:9090 --add-host=host.docker.internal:host-gateway \\
  -v "$PWD/prom2.yml:/etc/prometheus/prometheus.yml" prom/prometheus
curl -s localhost:9091/api/v1/query --data-urlencode 'query=up{job="prom-main"}'`,
        blocks: [
          prom(),
          am(),
          prom2(true),
          ...upRow(1, ['1', '1', 's']),
          ...upRow(2, ['1', '1', 's']),
          rule('down', 'inactive'),
          rule('absent', 'firing'),
        ],
        links: [watches],
        rows: [
          ruleRow('ApiAbsent', ABSENT, '{job="api"} 1', 'firing'),
          ruleRow('MainDown', 'absent(up{job="prom-main"} == 1)', 'nothing', 'inactive'),
        ],
      },
      {
        title: 'An alert that always fires',
        ask: {
          kind: 'pick',
          prompt:
            'A rule that always fires should reach a heartbeat service outside. Which block on the stage hands it to that service?',
          answer: 'am',
          explain:
            'Prometheus evaluates the rule and passes the firing alert to Alertmanager, which sends notifications to receivers such as an outside heartbeat service.',
        },
        body: `<p>The last check covers the whole path. A rule with the expression <code>vector(1)</code> always returns one series, so its alert, often called <code>Watchdog</code>, fires all the time. Alertmanager sends it, with a short <code>repeat_interval</code>, to an outside heartbeat service.</p>
<p>That service pages you when the heartbeat stops. This is a <em>dead man's switch</em>: it catches a dead Prometheus, a broken Alertmanager or a cut network, because any of them stops the heartbeat.</p>`,
        code: `printf 'groups:\\n  - name: meta\\n    rules:\\n      - alert: Watchdog\\n        expr: vector(1)\\n' > meta.yml
docker run --rm -v "$PWD:/w" --entrypoint promtool prom/prometheus check rules /w/meta.yml
# SUCCESS: 1 rules found`,
        blocks: [
          prom(),
          am(true),
          prom2(),
          outside(true),
          ...upRow(1, ['1', '1', 's']),
          ...upRow(2, ['1', '1', 's']),
          rule('down', 'inactive'),
          rule('absent', 'firing'),
          rule('watchdog', 'firing', true),
        ],
        links: [watches, beats],
        rows: [
          ruleRow('ApiAbsent', ABSENT, '{job="api"} 1', 'firing'),
          ruleRow('Watchdog', 'vector(1)', '{} 1', 'firing'),
        ],
      },
    ],
  },
  takeaways: [
    'Missing data does not fire an alert: a rule over series that no longer exist returns nothing, which looks the same as healthy.',
    'up is written by Prometheus for every scrape, 1 or 0; a target that vanishes from discovery leaves no up series at all.',
    'absent() and absent_over_time() return 1 when a selector matches nothing, so they turn missing data into an alert.',
    'Watch Prometheus from outside: a second Prometheus on other hardware, and an always-firing Watchdog alert whose heartbeat an outside service expects.',
  ],
  further: [
    { label: 'Prometheus: alerting practices, metamonitoring', href: 'https://prometheus.io/docs/practices/alerting/' },
    { label: 'Prometheus: jobs, instances and up', href: 'https://prometheus.io/docs/concepts/jobs_instances/' },
    {
      label: 'Prometheus: absent() and absent_over_time()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/',
    },
    { label: 'Prometheus: staleness', href: 'https://prometheus.io/docs/prometheus/latest/querying/basics/#staleness' },
  ],
};
