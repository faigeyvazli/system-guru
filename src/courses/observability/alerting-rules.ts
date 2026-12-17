import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one alerting rule over two minutes, one tile per evaluation (every 15 s). At the back, the error ratio the
 * rule's expression returns at each evaluation; in front, the alert's state after that evaluation: inactive,
 * pending, firing, then kept firing by keep_firing_for after the errors stop. Prometheus stands to the left of the
 * ratio row; Alertmanager stands to the right of the state row once firing alerts are sent to it.
 */

const RATIO_Y = 0;
const STATE_Y = 3;
const TIMES = ['0s', '15s', '30s', '45s', '60s', '75s', '90s', '105s', '120s'];

/** Error ratio at each evaluation: 0 until a burst of bad queries starts at 30 s, 0 again from 105 s. */
const RATIO = ['0%', '0%', '50%', '50%', '50%', '50%', '50%', '0%', '0%'];

type S = 'ok' | 'pend' | 'fire' | 'kept';
const STATE: S[] = ['ok', 'ok', 'pend', 'pend', 'pend', 'pend', 'fire', 'kept', 'kept'];
const SKIND = { ok: O.other, pend: O.pending, fire: O.gone, kept: O.ending } as const;
const SLABEL = { ok: 'ok', pend: 'pend', fire: 'fire', kept: 'fire' } as const;

const prom = (focus = false) => pillar('prom', -1.5, RATIO_Y + 0.1, 'Prometheus', { kind: O.component, h: 1.2, focus });
const am = (focus = false) => pillar('am', 9.7, STATE_Y + 0.1, 'Alertmanager', { kind: O.component, h: 1.2, focus });

/** The states under the what-if `for: 0s`: firing from the first true evaluation, never pending. */
const NO_FOR: S[] = ['ok', 'ok', 'fire', 'fire', 'fire', 'fire', 'fire', 'kept', 'kept'];

/** Evaluations 1..n: the ratio sample and the state it led to. */
const evals = (n: number, focus: number[] = [], states: S[] = STATE): Block[] =>
  Array.from({ length: n }, (_, i) => {
    const s = states[i];
    return [
      tup(`r${i + 1}`, i + 1, O.value, RATIO[i], { y0: RATIO_Y, focus: focus.includes(i + 1) }),
      tup(`a${i + 1}`, i + 1, SKIND[s], SLABEL[s], { y0: STATE_Y, focus: focus.includes(i + 1) }),
    ];
  }).flat();

const FOR_SO_FAR = ['—', '—', '0s', '15s', '30s', '45s', '60s', '—', '—'];
/** Under for: 0s the alert is pending for no time at all: it fires in the evaluation that starts it. */
const FOR_SO_FAR_0S = ['—', '—', '0s', '—', '—', '—', '—', '—', '—'];
const PILL: Record<S, [InspectorRow['state'], string]> = {
  ok: ['neutral', 'inactive'],
  pend: ['new', 'pending'],
  fire: ['dead', 'firing'],
  kept: ['expiring', 'kept firing'],
};
const rows = (from: number, to: number, states: S[] = STATE, soFar: string[] = FOR_SO_FAR): InspectorRow[] =>
  Array.from({ length: to - from + 1 }, (_, k) => {
    const i = from - 1 + k;
    const [state, label] = PILL[states[i]];
    return row([TIMES[i], RATIO[i], soFar[i]], state, label);
  });

const sent = (n: number): Link => ({ id: `send-a${n}`, from: `a${n}`, to: 'am', kind: 'points' });

export const lesson: Lesson = {
  slug: 'alerting-rules',
  module: 'alerts',
  title: 'Alert on what users feel',
  summary:
    'Write one rule that pages when queries fail, load it into Prometheus, and watch it move from inactive to pending to firing as the evaluations tick by. These are alerting rules and their for and keep_firing_for clauses.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['Saving a query ahead of time', 'What rate() does when a process restarts'],
  scene: {
    floors: [
      { x: 0, y: RATIO_Y, cols: 9, rows: 1, numbers: false, label: 'error ratio · each evaluation' },
      { x: 0, y: STATE_Y, cols: 9, rows: 1, label: 'alert state', colLabels: TIMES },
    ],
    legend: legend(
      ['component', 'Prometheus'],
      ['value', 'error ratio'],
      ['other', 'inactive'],
      ['pending', 'pending'],
      ['gone', 'firing'],
      ['ending', 'kept firing'],
    ),
    inspector: {
      title: 'Alert QueryErrors',
      hint: 'from <code>/api/v1/alerts</code>; ratios are examples',
      columns: ['time', 'error ratio', 'for so far'],
    },
    whatIf: {
      label: 'for',
      options: ['1m', '0s'],
      steps: {
        2: {
          title: 'An alerting rule is a query, with no wait',
          body: `<p>An <em>alerting rule</em> is a PromQL expression with a name. Every series the expression returns becomes one alert, carrying that series' labels plus the rule's own. When the expression returns nothing, there is no alert.</p>
<p>In the lab, a query that Prometheus rejects with HTTP 400 stands in for a failed request. The rule asks whether more than 5% of queries failed over the last minute. Its <code>for</code> clause, how long that must stay true before the alert fires, is <code>0s</code>, the default: no wait at all.</p>`,
          code: `cat > rules.yml <<'EOF'
groups:
  - name: lab
    rules:
      - alert: QueryErrors
        expr: |
          sum(rate(prometheus_http_requests_total{handler="/api/v1/query",code=~"4.."}[1m]))
            / sum(rate(prometheus_http_requests_total{handler="/api/v1/query"}[1m])) > 0.05
        for: 0s   # the default; the same as leaving the line out
        keep_firing_for: 1m
        labels:
          severity: page
        annotations:
          summary: '{{ $value | humanizePercentage }} of queries fail'
EOF`,
          blocks: [prom(true)],
          rows: [],
        },
        5: {
          title: 'True fires at once',
          body: `<p>Now send one good and one bad query every second for two minutes. At 30 seconds the expression returns a value, about 50%, so the alert exists. Prometheus records the moment it became active, <code>activeAt</code>.</p>
<p>With <code>for: 0s</code> there is nothing to wait for. In that same evaluation the alert skips <em>pending</em>, the waiting state a <code>for</code> clause adds, and turns <em>firing</em>: active and allowed to notify. One true evaluation is enough.</p>`,
          code: `for i in $(seq 120); do
  curl -s -o /dev/null localhost:9090/api/v1/query --data-urlencode 'query=up'
  curl -s -o /dev/null localhost:9090/api/v1/query --data-urlencode 'query=rate('
  sleep 1
done &
curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*"'
# "state":"firing","activeAt":"…"   (a little later)`,
          blocks: [prom(true), ...evals(3, [3], NO_FOR)],
          rows: rows(1, 3, NO_FOR, FOR_SO_FAR_0S),
        },
        6: {
          title: 'No for, no filter',
          body: `<p>The ratio stays above 5% at 45, 60, 75 and 90 seconds, and the alert simply stays <em>firing</em>. At 90 seconds it has been active for 60 seconds: the moment a rule with <code>for: 1m</code> would only start to fire. This one fired a minute sooner.</p>
<p>The price is noise. Any spike the rule sees at a single evaluation, 15 seconds apart here, fires the alert. With <code>severity: page</code> that wakes someone for a blip that was over before they opened the laptop.</p>`,
          code: `curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*"'
# "state":"firing","activeAt":"…"`,
          blocks: [prom(), ...evals(7, [7], NO_FOR)],
          rows: rows(3, 7, NO_FOR, FOR_SO_FAR_0S),
        },
        7: {
          title: 'Alerts are stored as series, never pending',
          body: `<p>Prometheus writes each pending or firing alert as a series named <code>ALERTS</code>, with the alert's labels and an <code>alertstate</code> label, at value 1. You can query and graph your alert history like any metric. This alert never gets an <code>alertstate="pending"</code> series; it starts at firing.</p>
<p>A second series, <code>ALERTS_FOR_STATE</code>, holds <code>activeAt</code> as a Unix time, so a restart need not reset a <code>for</code> of 10 minutes or more. This rule has no clock to save: after a restart, the first evaluation that returns a result fires it again.</p>`,
          code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=ALERTS'
# one series: ALERTS{alertname="QueryErrors", alertstate="firing", severity="page"} 1
curl -s localhost:9090/api/v1/query --data-urlencode 'query=max_over_time(ALERTS{alertstate="pending"}[5m])'
# "result":[]   no pending series at all`,
          blocks: [prom(true), ...evals(7, [7], NO_FOR)],
          rows: rows(5, 7, NO_FOR, FOR_SO_FAR_0S),
        },
        8: {
          title: 'Firing alerts go to Alertmanager at once',
          body: `<p>Prometheus does not send email or pages. It sends firing alerts to an <em>Alertmanager</em>, listed under <code>alerting.alertmanagers</code> in the configuration, and that program decides who hears about them. With <code>for: 0s</code> this alert is sent right after the 30-second evaluation, the first that returned a result.</p>
<p>While an alert fires, Prometheus sends it again at the first evaluation more than a minute after the last send (<code>--rules.alert.resend-delay</code>, default 1m), so a restarted Alertmanager learns about it again. The lab configures no Alertmanager, so the list below is empty; the next lesson adds one.</p>`,
          code: `curl -s localhost:9090/api/v1/alertmanagers
# {"status":"success","data":{"activeAlertmanagers":[],"droppedAlertmanagers":[]}}`,
          blocks: [prom(), am(true), ...evals(7, [3], NO_FOR)],
          links: [sent(3)],
          rows: rows(5, 7, NO_FOR, FOR_SO_FAR_0S),
        },
        9: {
          title: 'keep_firing_for smooths only the end',
          body: `<p>The query loop ends, and at 105 seconds the ratio is 0 again. Without more clauses the alert would resolve at that first false evaluation. With <code>keep_firing_for: 1m</code> it keeps firing for one more minute, so a gap in the data or a brief dip does not send "resolved" and then a new page.</p>
<p>No clause delays the start, though. Once this alert resolves, the next evaluation that returns a result creates a new alert, and it fires at once, since <code>for: 0s</code> waits for nothing.</p>`,
          code: `curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*","keepFiringSince":"[^"]*"'
# "state":"firing","activeAt":"…","keepFiringSince":"…"`,
          blocks: [prom(), am(), ...evals(9, [8, 9], NO_FOR)],
          links: [sent(9)],
          rows: rows(6, 9, NO_FOR, FOR_SO_FAR_0S),
        },
      },
    },
    steps: [
      {
        title: 'Page on what users feel',
        body: `<p>Google's SRE book chapter on monitoring, written by Rob Ewaschuk, says monitoring answers two questions: what is broken, and why. Page a person for the first one: a <em>symptom</em> users can feel, such as failed or slow requests.</p>
<p>A CPU at 90% is a cause. It may hurt nobody, so a page for it wakes someone for nothing. Causes belong on dashboards, where the on-call person looks once a symptom has paged them. To try this, make a lab folder with a Prometheus configuration that evaluates rules every 15 seconds.</p>`,
        code: `mkdir alert-lab && cd alert-lab
cat > prometheus.yml <<'EOF'
global:
  scrape_interval: 15s
  evaluation_interval: 15s
rule_files: [rules.yml]
scrape_configs:
  - job_name: prometheus
    static_configs:
      - targets: ['localhost:9090']
EOF`,
        blocks: [prom(true)],
        rows: [],
      },
      {
        title: 'An alerting rule is a query',
        body: `<p>An <em>alerting rule</em> is a PromQL expression with a name. Every series the expression returns becomes one alert, carrying that series' labels plus the rule's own. When the expression returns nothing, there is no alert.</p>
<p>In the lab, a query that Prometheus rejects with HTTP 400 stands in for a failed request; at work you would count 5xx answers. The rule compares failed queries with all queries over the last minute and asks for more than 5%. The <code>summary</code> line is a template: <code>$value</code> is the expression's value.</p>`,
        code: `cat > rules.yml <<'EOF'
groups:
  - name: lab
    rules:
      - alert: QueryErrors
        expr: |
          sum(rate(prometheus_http_requests_total{handler="/api/v1/query",code=~"4.."}[1m]))
            / sum(rate(prometheus_http_requests_total{handler="/api/v1/query"}[1m])) > 0.05
        for: 1m
        keep_firing_for: 1m
        labels:
          severity: page
        annotations:
          summary: '{{ $value | humanizePercentage }} of queries fail'
EOF`,
        blocks: [prom(true)],
        rows: [],
      },
      {
        title: 'Check the rule, then load it',
        body: `<p><code>promtool</code>, which ships in the Prometheus image, checks a rule file before Prometheus loads it: the YAML, the PromQL and the templates. A broken file found here does not leave you with no alerts in production.</p>
<p>Then start Prometheus with the lab folder as its configuration directory. It finds <code>rules.yml</code> next to <code>prometheus.yml</code>, because relative paths in the configuration are read from the configuration file's folder. The first evaluation finds no failed queries, so the alert is <em>inactive</em>.</p>`,
        code: `docker run --rm -v "$PWD":/lab --entrypoint promtool prom/prometheus check rules /lab/rules.yml
# Checking /lab/rules.yml
#   SUCCESS: 1 rules found
docker rm -f prom 2>/dev/null
docker run -d --name prom -p 9090:9090 -v "$PWD":/etc/prometheus prom/prometheus`,
        blocks: [prom(true), ...evals(1, [1])],
        rows: rows(1, 1),
      },
      {
        title: 'Each evaluation runs the query',
        body: `<p>Prometheus runs every rule in a group once per <em>evaluation interval</em>: 15 seconds here, 1 minute if the configuration does not say. Each run is a fresh query at that moment, over the samples stored so far.</p>
<p>A rule is never told when the data changes; it notices at its next run. So an alert can start up to one interval late, plus the scrape interval before the sample existed at all. At 0 and 15 seconds the ratio is 0, and the rule stays inactive.</p>`,
        code: `curl -s 'localhost:9090/api/v1/rules?type=alert' | grep -o '"state":"[a-z]*"'
# "state":"inactive"`,
        blocks: [prom(true), ...evals(2, [2])],
        rows: rows(1, 2),
      },
      {
        title: 'True starts the pending clock',
        body: `<p>Now send one good and one bad query every second for two minutes. At 30 seconds the expression returns a value, about 50%, so the alert exists. It is <em>pending</em>: active, but not yet allowed to notify anyone.</p>
<p>Prometheus records the moment it became active, <code>activeAt</code>. A pending alert waits for its <code>for</code> time. Without a <code>for</code> clause, it would fire at this first evaluation.</p>`,
        code: `for i in $(seq 120); do
  curl -s -o /dev/null localhost:9090/api/v1/query --data-urlencode 'query=up'
  curl -s -o /dev/null localhost:9090/api/v1/query --data-urlencode 'query=rate('
  sleep 1
done &
curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*"'
# "state":"pending","activeAt":"…"   (a little later)`,
        blocks: [prom(true), ...evals(3, [3])],
        rows: rows(1, 3),
      },
      {
        title: 'for holds the alert back',
        body: `<p>With <code>for: 1m</code>, the expression must stay true at every evaluation for a full minute. If one evaluation returns nothing, Prometheus drops the pending alert, and the next true result starts the clock again from zero.</p>
<p>Here the ratio stays above 5% at 45, 60 and 75 seconds. At 90 seconds the alert has been active for 60 seconds, so it turns <em>firing</em>. A short spike that ends within the minute never pages anyone; the price is one more minute before a real problem does.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'The ratio stays near 50% at every evaluation. With <code>for: 1m</code>, at which evaluation does the alert first fire?',
          options: ['75s', '90s', '105s'],
          answer: 1,
          explain:
            'The alert became active at 30 seconds, and it fires at the first evaluation where it has been active for the full minute: 90 seconds.',
        },
        code: `curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*"'
# "state":"firing","activeAt":"…"`,
        blocks: [prom(), ...evals(7, [7])],
        rows: rows(3, 7),
      },
      {
        title: 'Alerts are stored as series',
        body: `<p>Prometheus writes each pending or firing alert as a series named <code>ALERTS</code>, with the alert's labels and an <code>alertstate</code> label, at value 1. You can query and graph your alert history like any metric.</p>
<p>A second series, <code>ALERTS_FOR_STATE</code>, holds <code>activeAt</code> as a Unix time. After a restart, Prometheus reads it back so a <code>for</code> of 10 minutes or more (<code>--rules.alert.for-grace-period</code>) does not start over, if it was down for less than an hour. A pending alert with a shorter <code>for</code>, like this one, counts again from zero.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=ALERTS'
# one series: ALERTS{alertname="QueryErrors", alertstate="firing", severity="page"} 1`,
        blocks: [prom(true), ...evals(7, [7])],
        rows: rows(5, 7),
      },
      {
        title: 'Firing alerts go to Alertmanager',
        body: `<p>Prometheus does not send email or pages. It sends firing alerts to an <em>Alertmanager</em>, listed under <code>alerting.alertmanagers</code> in the configuration, and that program decides who hears about them. Pending alerts are never sent.</p>
<p>While an alert fires, Prometheus sends it again at the first evaluation more than a minute after the last send (<code>--rules.alert.resend-delay</code>, default 1m), so a restarted Alertmanager learns about it again. The lab configures no Alertmanager, so the list below is empty; the next lesson adds one.</p>`,
        code: `curl -s localhost:9090/api/v1/alertmanagers
# {"status":"success","data":{"activeAlertmanagers":[],"droppedAlertmanagers":[]}}`,
        blocks: [prom(), am(true), ...evals(7, [7])],
        links: [sent(7)],
        rows: rows(5, 7),
      },
      {
        title: 'The errors stop at 105 seconds',
        body: `<p>The query loop ends, and at 105 seconds the ratio is 0 again. Without more clauses the alert would resolve at that first false evaluation. With <code>keep_firing_for: 1m</code> it keeps firing for one more minute, so a gap in the data or a brief dip does not send "resolved" and then a new page.</p>
<p>Once it resolves, Prometheus still sends the resolved alert to Alertmanager for 15 minutes, so the "resolved" message survives a lost request.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'The query loop ends, and at 105 seconds the ratio is 0 again. What state is the alert in after that evaluation?',
          options: ['Inactive', 'Pending again', 'Still firing'],
          answer: 2,
          explain:
            'The rule has <code>keep_firing_for: 1m</code>, so a firing alert keeps firing for one more minute after its expression stops returning a result.',
        },
        code: `curl -s localhost:9090/api/v1/alerts | grep -o '"state":"[a-z]*","activeAt":"[^"]*","keepFiringSince":"[^"]*"'
# "state":"firing","activeAt":"…","keepFiringSince":"…"`,
        blocks: [prom(), am(), ...evals(9, [8, 9])],
        links: [sent(9)],
        rows: rows(6, 9),
      },
    ],
  },
  takeaways: [
    'Page on symptoms users feel, such as failed and slow requests; keep causes like CPU use on dashboards.',
    'An alerting rule is a PromQL expression run every evaluation interval; every series it returns is one alert.',
    'An alert is pending while for counts; one false evaluation drops it, and after the full for time it fires.',
    'Only firing alerts go to Alertmanager, resent about once a minute; keep_firing_for holds a firing alert through short gaps.',
    'Check rule files with promtool check rules before Prometheus loads them.',
  ],
  further: [
    {
      label: 'Prometheus: alerting rules',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/',
    },
    {
      label: 'Prometheus source: rules/alerting.go',
      href: 'https://github.com/prometheus/prometheus/blob/main/rules/alerting.go',
    },
    {
      label: 'Google SRE book: Monitoring Distributed Systems',
      href: 'https://sre.google/sre-book/monitoring-distributed-systems/',
    },
  ],
};
