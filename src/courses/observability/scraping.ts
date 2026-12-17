import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: the shop app's /metrics page at the back (y 0): one tile per line of the text format, HELP, TYPE and the
 * sample line of its request counter. In front (y 3), what Prometheus has stored: one tile per scrape, 15 s apart (columns are scrape times),
 * on two rows, the counter (`reqs`) and the `up` series Prometheus writes for the target. Pillars: the shop app
 * behind its page, Prometheus left of its storage, and in the last step a second copy of the app found by
 * discovery. Block ids: h, t, v are the page's lines; r1..r5 counter samples; u1..u6 up samples.
 */

const PAGE_Y = 0;
const DB_Y = 3;
const TIMES = ['0s', '15s', '30s', '45s', '60s', '75s'];
const REQS = ['41', '44', '46', '49'];

const app = (focus = false, down = false) =>
  pillar('app', 1.2, -1.9, down ? 'shop · down' : 'shop app', { kind: down ? O.gone : O.app, h: 1.3, focus });
const app2 = (focus = false) => pillar('app2', 3.4, -1.9, 'shop 2', { kind: O.app, h: 1.3, focus });
const prom = (focus = false) => pillar('prom', -1.6, DB_Y + 0.6, 'Prometheus', { kind: O.component, h: 1.3, focus });

/** The /metrics page as it reads now: HELP, TYPE and one sample line holding the counter's current value. */
const page = (value: string, focus: string[] = []): Block[] => [
  tup('h', 1, O.other, 'HELP', { y0: PAGE_Y, focus: focus.includes('h') }),
  tup('t', 2, O.other, 'TYPE', { y0: PAGE_Y, focus: focus.includes('t') }),
  tup('v', 3, O.value, value, { y0: PAGE_Y, focus: focus.includes('v') }),
];

/** Counter samples stored for the first n scrapes. */
const reqs = (n: number, focus = 0): Block[] =>
  REQS.slice(0, n).map((v, i) => tup(`r${i + 1}`, i + 1, O.value, v, { y0: DB_Y, focus: focus === i + 1 }));

/** `up` samples for the first n scrapes, all 1. */
const ups = (n: number, focus = false): Block[] =>
  Array.from({ length: n }, (_, i) => tup(`u${i + 1}`, i + 1, O.value, '1', { y0: DB_Y + 1, focus }));

const scrape: Link = { id: 'scrape', from: 'prom', to: 'app', kind: 'points' };

const INST = 'shop:8080';
const reqRow = (value: string, state: InspectorRow['state'] = 'live', label = 'sample') =>
  row(['http_requests_total', INST, value], state, label);
const upRow = (value: string, state: InspectorRow['state'] = 'live', label = 'sample') =>
  row(['up', INST, value], state, label);

export const lesson: Lesson = {
  slug: 'scraping',
  module: 'prometheus',
  title: 'Prometheus asks, the app answers',
  summary:
    'Watch Prometheus fetch a page of numbers from an app every 15 seconds, store each line as a sample, record whether the fetch worked, and mark series stale when it did not. This is scraping and the exposition format.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['What a metric really is', 'A counter only goes up'],
  scene: {
    floors: [
      { x: 0, y: PAGE_Y, cols: 3, rows: 1, numbers: false, label: '/metrics' },
      {
        x: 0,
        y: DB_Y,
        cols: 6,
        rows: 2,
        label: 'stored samples',
        colLabels: TIMES,
        rowLabels: ['reqs', 'up'],
      },
    ],
    legend: legend(
      ['app', 'app'],
      ['component', 'Prometheus'],
      ['other', 'comment line'],
      ['value', 'sample'],
      ['ending', 'stale marker'],
      ['gone', 'failed'],
    ),
    inspector: {
      title: 'What Prometheus holds',
      hint: 'the newest sample of each series; values are examples',
      columns: ['series', 'instance', 'value'],
    },
    steps: [
      {
        title: 'Prometheus asks for the numbers',
        body: `<p>Many monitoring tools wait for the app to send data. Prometheus works the other way: it <em>scrapes</em>, which means it sends an HTTP GET to each app on a timer and stores what comes back. The app only keeps its numbers in memory and answers when asked.</p>
<p>The address it asks is usually a page called <code>/metrics</code>. Prometheus serves one of its own, so the lab container can scrape itself. Start it and read its page.</p>`,
        code: `docker run -d --name prom -p 9090:9090 prom/prometheus
curl -s localhost:9090/metrics | head -5
# comment lines starting with # and lines of: name{labels} value`,
        blocks: [app(true), prom(true)],
        links: [scrape],
        rows: [],
      },
      {
        title: 'The page is plain text',
        body: `<p>The answer is in the <em>exposition format</em>, text with one sample per line: a metric name, labels in braces and a number. A <code># HELP</code> line describes the metric, and a <code># TYPE</code> line says whether it is a counter, a gauge, a histogram or a summary.</p>
<p>The shop app's page holds three lines for its request counter. The value, 41, is the count since the process started. A line may carry its own timestamp, but most leave it out, and Prometheus uses the time of the scrape.</p>`,
        code: `curl -s localhost:9090/metrics | grep -A2 '^# HELP prometheus_http_requests_total'
# # HELP prometheus_http_requests_total Counter of HTTP requests.
# # TYPE prometheus_http_requests_total counter
# prometheus_http_requests_total{code="200",handler="/"} 0   (for example)`,
        blocks: [app(), prom(), ...page('41', ['h', 't', 'v'])],
        rows: [
          row(['# HELP', '—', 'a description'], 'neutral', 'comment'),
          row(['# TYPE', '—', 'counter'], 'neutral', 'comment'),
          row(['http_requests_total', 'on the page', '41'], 'new', 'line'),
        ],
      },
      {
        title: 'A job lists what to scrape',
        body: `<p>Prometheus learns where to ask from <code>scrape_configs</code> in its configuration file. Each entry is a <em>job</em>: a name and a list of targets, the <code>host:port</code> addresses to scrape. <code>scrape_interval</code> sets how often; it defaults to 1 minute, and the file shipped in the image sets 15 seconds.</p>
<p>A scrape that takes longer than <code>scrape_timeout</code>, 10 seconds by default, fails. The timeout may not be longer than the interval, so the next scrape never starts before the last one gave up.</p>`,
        code: `docker exec prom grep -E 'scrape_interval|job_name' /etc/prometheus/prometheus.yml
#   scrape_interval: 15s # Set the scrape interval to every 15 seconds. Default is every 1 minute.
#   - job_name: "prometheus"`,
        blocks: [app(), prom(true), ...page('41'), tup('next', 1, O.later, 'next', { y0: DB_Y, focus: true })],
        rows: [row(['http_requests_total', 'on the page', '41'], 'neutral', 'not stored')],
      },
      {
        title: 'Each scrape stores samples',
        ask: {
          kind: 'choose',
          prompt:
            'The next scrape stores the counter. Which two labels does Prometheus add to every series it stores from this target?',
          options: [
            '<code>job</code> and <code>instance</code>',
            '<code>host</code> and <code>port</code>',
            '<code>target</code> and <code>interval</code>',
          ],
          answer: 0,
          explain:
            'Prometheus adds <code>job</code>, the name of the job, and <code>instance</code>, the <code>host:port</code> address of the target, so every series says where it came from.',
        },
        body: `<p>Every 15 seconds Prometheus fetches the page, parses each line and stores one <em>sample</em> per line: the value and the time of the scrape. It adds two labels to every series it stores: <code>job</code>, the job's name, and <code>instance</code>, the target's address.</p>
<p>Three scrapes in, the counter's row holds 41, 44 and 46. The page only ever shows the current value; the history exists only in Prometheus. The comment lines are not stored as samples.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_http_requests_total{handler="/metrics"}'
# "metric":{…,"instance":"localhost:9090","job":"prometheus"},"value":[…,"12"]   (for example)`,
        blocks: [app(), prom(), ...page('46', ['v']), ...reqs(3, 3)],
        links: [scrape],
        rows: [reqRow('46')],
      },
      {
        title: 'Prometheus records each scrape',
        body: `<p>Besides the app's own lines, every scrape writes a few series about the scrape itself. <code>up</code> is 1 when the scrape worked and 0 when it failed. <code>scrape_duration_seconds</code> says how long it took, and <code>scrape_samples_scraped</code> how many samples the page held.</p>
<p>These series exist for every target, even one that has never answered. When a graph goes blank, <code>up</code> for that target is the first thing to check: it tells a quiet app from one Prometheus cannot reach.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query={__name__=~"up|scrape_duration_seconds|scrape_samples_scraped"}'
# three series for instance localhost:9090: up 1, a duration, a sample count`,
        blocks: [app(), prom(), ...page('49'), ...reqs(4), ...ups(4, true)],
        links: [scrape],
        rows: [
          reqRow('49'),
          upRow('1'),
          row(['scrape_duration_seconds', INST, '0.004'], 'live', 'sample'),
          row(['scrape_samples_scraped', INST, '1'], 'live', 'sample'),
        ],
      },
      {
        title: 'A failed scrape writes up 0',
        body: `<p>The shop app crashes. At the next scrape the connection is refused, so Prometheus stores <code>up</code> = 0 for that moment and shows the error on its Targets page, <code>/targets</code>. An answer that arrives after the timeout counts as a failure too.</p>
<p>To see one in the lab, add a second job whose target has nothing listening, then make Prometheus reload its configuration with the <code>HUP</code> signal. After the next scrape, <code>up</code> for that job reads 0.</p>`,
        code: `docker exec prom sh -c 'printf "  - job_name: node\\n    static_configs:\\n      - targets:\\n          - localhost:9100\\n" >> /etc/prometheus/prometheus.yml'
docker kill -s HUP prom
curl -s localhost:9090/api/v1/query --data-urlencode 'query=up{job="node"}'
# …"value":[…,"0"]`,
        blocks: [
          app(true, true),
          prom(),
          ...reqs(4),
          ...ups(4),
          tup('u5', 5, O.gone, '0', { y0: DB_Y + 1, focus: true }),
        ],
        links: [scrape],
        rows: [reqRow('49'), upRow('0', 'dead', 'failed')],
      },
      {
        title: 'Stale markers end a series',
        ask: {
          kind: 'pick',
          prompt:
            'The shop app stays down, and no new counter sample arrives. If Prometheus did nothing more, which stored sample would a query for the counter keep returning?',
          answer: 'r4',
          explain:
            'A query looks back up to 5 minutes for the newest sample, so it would keep returning 49; the stale marker written next stops that.',
        },
        body: `<p>A failed scrape counts as an empty one. Every series the target had on its last page gets a <em>stale marker</em>, a special NaN value meaning "this series stopped here". Queries return nothing for it from then on, and graphs end at the last real sample.</p>
<p>Without the marker, a query would keep returning 49 for up to 5 minutes, the default lookback. When a target is removed from the configuration, Prometheus waits just over two scrape intervals, then writes the markers.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=scrape_samples_scraped{job="node"}'
# …"value":[…,"0"]   an empty scrape: no samples, so nothing left to show`,
        blocks: [
          app(false, true),
          prom(),
          ...reqs(4),
          tup('r5', 5, O.ending, 'NaN', { y0: DB_Y, focus: true }),
          ...ups(4),
          tup('u5', 5, O.gone, '0', { y0: DB_Y + 1 }),
        ],
        rows: [reqRow('stale', 'expiring', 'stale'), upRow('0', 'dead', 'failed')],
      },
      {
        title: 'The format is agreed per scrape',
        body: `<p>A scrape is an ordinary HTTP request, so the format is agreed in headers. Prometheus sends an <code>Accept</code> header listing the formats it reads, best first: by default OpenMetrics, then the classic text format. With native histograms switched on, it asks first for protobuf, a binary format; the image's file does that from 3.14.</p>
<p>The app answers in one of them and names it in <code>Content-Type</code>. Since Prometheus 3, a missing or unknown <code>Content-Type</code> fails the scrape unless the job sets <code>fallback_scrape_protocol</code>.</p>`,
        code: `curl -s -o /dev/null -w '%{content_type}\\n' \\
  -H 'Accept: application/openmetrics-text;version=1.0.0' localhost:9090/metrics
# prints the Content-Type of the format the app chose to answer in`,
        blocks: [
          app(false, true),
          prom(true),
          ...reqs(4),
          tup('r5', 5, O.ending, 'NaN', { y0: DB_Y }),
          ...ups(4),
          tup('u5', 5, O.gone, '0', { y0: DB_Y + 1 }),
        ],
        rows: [reqRow('stale', 'expiring', 'stale'), upRow('0', 'dead', 'failed')],
      },
      {
        title: 'Discovery keeps the list current',
        body: `<p>A fixed list of targets works in a lab. In production, <em>service discovery</em> keeps it current: Prometheus asks Kubernetes, Consul, a cloud API or a file for the targets, and starts or stops scraping as they come and go. A second copy of the shop app is scraped without a config change.</p>
<p>Pull has one gap: a batch job that ends between two scrapes is never seen. Such a job pushes its numbers to a Pushgateway, and Prometheus scrapes the gateway like any other target.</p>`,
        code: `curl -s localhost:9090/api/v1/targets | grep -o '"health":"[a-z]*"'
# "health":"up"
# "health":"down"   the node job from step 6`,
        blocks: [
          app(),
          app2(true),
          prom(),
          ...reqs(4),
          tup('r5', 5, O.ending, 'NaN', { y0: DB_Y }),
          ...ups(4),
          tup('u5', 5, O.gone, '0', { y0: DB_Y + 1 }),
          tup('u6', 6, O.value, '1', { y0: DB_Y + 1, focus: true }),
        ],
        links: [{ id: 'scrape2', from: 'prom', to: 'app2', kind: 'points' }],
        rows: [upRow('1'), row(['up', 'shop-2:8080', '1'], 'new', 'new target')],
      },
    ],
  },
  takeaways: [
    'Prometheus pulls: every scrape_interval it fetches each target’s /metrics page and stores one sample per line, stamped with the scrape time and labelled with job and instance.',
    'The global defaults are a 1-minute interval and a 10-second timeout; the configuration file in the Docker image sets 15 seconds.',
    'Every scrape also writes up, scrape_duration_seconds and scrape_samples_scraped; up is 0 when the scrape failed.',
    'A failed scrape counts as empty: the target’s series get stale markers, so queries stop returning them at once instead of after the 5-minute lookback.',
    'Since Prometheus 3 the answer’s Content-Type must name a known format, or the job must set fallback_scrape_protocol.',
  ],
  further: [
    {
      label: 'Prometheus: scrape_config',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/configuration/#scrape_config',
    },
    { label: 'Prometheus: jobs and instances', href: 'https://prometheus.io/docs/concepts/jobs_instances/' },
    { label: 'Prometheus: exposition formats', href: 'https://prometheus.io/docs/instrumenting/exposition_formats/' },
    { label: 'Prometheus: staleness', href: 'https://prometheus.io/docs/prometheus/latest/querying/basics/#staleness' },
  ],
};
