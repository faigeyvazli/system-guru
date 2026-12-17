import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: the series of one counter, http_requests_total in a shop's app, as a 6 × 4 floor. Columns are status codes
 * (each twice, GET then POST), rows are paths. With no labels one block covers the whole floor; each label added
 * splits the blocks: by code (three blocks), by method (six), by path (24 tiles, one series each). A user_id label
 * then turns every tile into about 1,000 series (red, same ids, so they recolour in place); a sample_limit fails the
 * scrape (the series go stale); labeldrop and then a fix in the app bring the 24 back. The shop app and Prometheus
 * stand behind as pillars. Lab commands run against the lab Prometheus, whose own counter has code and handler labels.
 */

const CODES = ['200', '404', '500'];
const METHODS = ['GET', 'POST'];
const PATHS = ['/', '/cart', '/pay', '/item'];

const app = (focus = false): Block => pillar('app', 1.2, -1.9, 'shop app', { kind: O.app, h: 1.3, focus });
const prom = (focus = false): Block => pillar('prom', 4.2, -1.9, 'Prometheus', { kind: O.component, h: 1.3, focus });
const actors = (focusApp = false, focusProm = false) => [app(focusApp), prom(focusProm)];

const H = 0.35;

/** A flat block covering columns [col, col + cols) and every row. */
const strip = (id: string, col: number, cols: number, label: string, focus: boolean): Block => ({
  id,
  x: col - 1 + 0.14,
  y: 0.14,
  w: cols - 0.28,
  d: PATHS.length - 0.28,
  h: H,
  kind: O.series,
  label,
  focus,
});

const all = (focus = false): Block[] => [strip('all', 1, 6, 'all requests', focus)];
const byCode = (focus = false): Block[] => CODES.map((c, i) => strip(`code-${c}`, i * 2 + 1, 2, c, focus));
const byMethod = (focus = false): Block[] =>
  CODES.flatMap((c, i) => METHODS.map((m, j) => strip(`m-${c}-${m}`, i * 2 + j + 1, 1, m, focus)));

type TileState = 'ok' | 'users' | 'stale';
const TILE_KIND = { ok: O.series, users: O.gone, stale: O.ending } as const;

/** One tile per (code, method, path): 24 series. With user_id each tile stands for about 1,000. */
const tiles = (state: TileState = 'ok', focus = false): Block[] =>
  PATHS.flatMap((_, r) =>
    CODES.flatMap((c, i) =>
      METHODS.map((m, j) => ({
        ...tup(`t-${r}-${c}-${m}`, i * 2 + j + 1, TILE_KIND[state], state === 'ok' ? m : '×1k', { y0: r, focus }),
        h: H,
      })),
    ),
  );

type Label = 'code' | 'method' | 'path' | 'user';
const LABEL_ROW: Record<Label, string[]> = {
  code: ['code', '3', '3'],
  method: ['method', '2', '6'],
  path: ['path', '4', '24'],
  user: ['user_id', '1,000', '24,000'],
};
const labelRows = (shown: Label[], latest?: Label): InspectorRow[] =>
  shown.map((l) =>
    l === 'user'
      ? row(LABEL_ROW[l], 'dead', 'unbounded')
      : row(LABEL_ROW[l], l === latest ? 'new' : 'neutral', l === latest ? 'this step' : 'bounded'),
  );
const BOUNDED: Label[] = ['code', 'method', 'path'];

export const lesson: Lesson = {
  slug: 'cardinality',
  module: 'signals',
  title: 'Too many labels sink the database',
  summary:
    'Add labels to one request counter and watch its series multiply: by status code, by method, by path, and then by user ID, which has no end. This is cardinality; see how to find it, cap it with a scrape limit, and remove it.',
  minutes: 11,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['What a metric really is', 'A counter only goes up'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 6,
        rows: 4,
        label: 'http_requests_total',
        colLabels: ['200', '200', '404', '404', '500', '500'],
        rowLabels: PATHS,
      },
    ],
    legend: legend(
      ['app', 'shop app'],
      ['component', 'Prometheus'],
      ['series', 'series'],
      ['gone', '×1,000 series'],
      ['ending', 'stale'],
    ),
    inspector: {
      title: 'Labels and series',
      hint: 'series of http_requests_total in a shop app; the counts are upper bounds',
      columns: ['label or setting', 'values', 'series'],
    },
    steps: [
      {
        title: 'One metric, one series',
        body: `<p>A shop's app counts every HTTP request in one counter, <code>http_requests_total</code>, with no labels. That is one series: one sample per scrape, whether the shop served ten requests or ten thousand.</p>
<p>Prometheus keeps every series' labels and its newest samples in memory. So the number of series, not the number of requests, sets what a metric costs. The lab has a real counterpart, Prometheus's own request counter; count its series.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=count(prometheus_http_requests_total)'
# one number: how many series this one metric has`,
        blocks: [...actors(true), ...all(true)],
        rows: [row(['(no labels)', '—', '1'], 'new', 'this step')],
      },
      {
        title: 'A label splits the series',
        body: `<p>Add a <code>code</code> label for the HTTP status, and the counter becomes one series per value seen: <code>200</code>, <code>404</code>, <code>500</code>. Each is its own list of samples and costs as much as the single series did.</p>
<p>The lab's counter has a <code>code</code> label too. Group by it and the answer has one row per status code that Prometheus has answered with so far.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=count by (code) (prometheus_http_requests_total)'
# one result per code value, each with its number of series`,
        blocks: [...actors(), ...byCode(true)],
        rows: labelRows(['code'], 'code'),
      },
      {
        title: 'A second label splits again',
        body: `<p>Add <code>method</code> with two values, GET and POST. Every status code now splits by method: 3 × 2 = 6 series, not 3 + 2.</p>
<p>The number of series a metric has is its <em>cardinality</em>; the word is also used for the number of values one label takes. A metric's cardinality is at most the product of the value counts of its labels. Prometheus's instrumentation guide suggests keeping most metrics below 10.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=count(count by (handler) (prometheus_http_requests_total))'
# how many values the handler label takes`,
        ask: {
          kind: 'choose',
          prompt:
            'Add a <code>method</code> label with two values, GET and POST, to the three status codes. How many series can the counter have now?',
          options: ['3', '5', '6'],
          answer: 2,
          explain: 'Every status code splits by method, so the counter can have 3 × 2 = 6 series, not 3 + 2.',
        },
        blocks: [...actors(), ...byMethod(true)],
        rows: labelRows(['code', 'method'], 'method'),
      },
      {
        title: 'A path label multiplies again',
        body: `<p>Add <code>path</code> with four routes: 3 × 2 × 4 = 24 series, one per tile. A series exists only once its combination has happened: if no POST to <code>/item</code> has ever returned 404, that tile has no series yet.</p>
<p>So 24 is a ceiling, reached as traffic finds the combinations. Labels like these are safe because their values are known in advance. A path label is safe only while it holds route names such as <code>/item</code>, not raw URLs with IDs in them.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=count(prometheus_http_requests_total)'
# at most codes × handlers: only combinations that happened exist`,
        blocks: [...actors(), ...tiles('ok', true)],
        rows: labelRows(BOUNDED, 'path'),
      },
      {
        title: 'A user ID has no limit',
        body: `<p>Now someone adds <code>user_id</code>. With 1,000 active users, each of the 24 tiles becomes up to 1,000 series: 24,000. Next month's new users add more, and the count never stops.</p>
<p>The Prometheus docs say it plainly: do not use labels for values with many possibilities, such as user IDs or email addresses. Each series costs memory, CPU and disk, whether it sees one request a day or a thousand. <code>promtool</code> lists the metrics on a page by their number of series.</p>`,
        code: `curl -s localhost:9090/metrics | docker exec -i prom promtool check metrics --extended 2>/dev/null | head -4
# Metric   Cardinality   Percentage, then the metrics with the most series first`,
        blocks: [...actors(true), ...tiles('users', true)],
        rows: labelRows([...BOUNDED, 'user']),
      },
      {
        title: 'Find the costly label',
        body: `<p>When <code>prometheus_tsdb_head_series</code> climbs, ask Prometheus where the series come from. Its TSDB status endpoint lists the metric names with the most series, <code>seriesCountByMetricName</code>, and the labels with the most distinct values, <code>labelValueCountByLabelName</code>.</p>
<p>A label like <code>user_id</code> with thousands of values stands out near the top of the second list. The web UI shows the same tables on its TSDB status page, under Status.</p>`,
        code: `curl -s 'localhost:9090/api/v1/status/tsdb?limit=3'
# headStats, then the top 3 of seriesCountByMetricName,
# labelValueCountByLabelName, memoryInBytesByLabelName …`,
        blocks: [...actors(false, true), ...tiles('users')],
        rows: [...labelRows(BOUNDED), row(LABEL_ROW.user, 'dead', 'found')],
      },
      {
        title: 'A limit fails the scrape',
        body: `<p><code>sample_limit</code> in a scrape configuration caps the samples one scrape may bring. Above it, Prometheus rejects the entire scrape: none of the page's samples are stored, <code>up</code> becomes 0, and the target's series are marked <em>stale</em>, so queries stop returning them. The default, 0, means no limit.</p>
<p>The limit does not fix the app. It keeps one bad release from filling Prometheus's memory, and the failed scrape makes the problem visible. <code>label_limit</code> caps the labels per sample the same way.</p>`,
        code: `# in a scrape config:   sample_limit: 10000
curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=prometheus_target_scrapes_exceeded_sample_limit_total'
# 0 in the lab: no limit is set`,
        ask: {
          kind: 'choose',
          prompt:
            "The app's page now holds 24,000 samples of this counter, and its scrape config sets <code>sample_limit: 10000</code>. What does Prometheus store from that page?",
          options: ['None of its samples', 'The first 10,000 samples', 'Every sample, with a warning'],
          answer: 0,
          explain:
            "Above <code>sample_limit</code> Prometheus treats the entire scrape as failed: it stores none of the page's samples and sets <code>up</code> to 0.",
        },
        blocks: [...actors(false, true), ...tiles('stale')],
        rows: [
          ...labelRows([...BOUNDED, 'user']),
          row(['sample_limit', '10,000', 'none stored'], 'expiring', 'scrape failed'),
        ],
      },
      {
        title: 'labeldrop removes a label',
        body: `<p><code>metric_relabel_configs</code> rewrite the labels of each scraped sample before it is stored. The action <code>labeldrop</code> with the regex <code>user_id</code> deletes that label, and the count is back to 24.</p>
<p>It is a stopgap. The 1,000 per-user lines of one tile now have the same labels and the same timestamp, and Prometheus does not add them up: a series holds one value per timestamp. The docs warn that series must stay unique after a <code>labeldrop</code>.</p>`,
        code: `# metric_relabel_configs:
#   - action: labeldrop
#     regex: user_id
docker exec prom promtool check config /etc/prometheus/prometheus.yml`,
        blocks: [...actors(), ...tiles('ok', true)],
        rows: [...labelRows(BOUNDED), row(['user_id', 'dropped', '24'], 'warning', 'counts wrong')],
      },
      {
        title: 'Fix the label where it starts',
        body: `<p>The lasting fix is in the app: count requests by code, method and path, and keep the user ID out of the metric. Put it in a log line or a span attribute, where one request's detail belongs, as the first lesson showed.</p>
<p>Then watch the count after each release. The query below lists the three metric names with the most series. In the lab they are Prometheus's own; at work it is the first check when memory climbs.</p>`,
        code: `curl -s localhost:9090/api/v1/query \\
  --data-urlencode 'query=topk(3, count by (__name__) ({__name__=~".+"}))'`,
        blocks: [...actors(true), ...tiles('ok')],
        rows: [...labelRows(BOUNDED), row(['user_id', 'in logs', '—'], 'live', 'removed')],
      },
    ],
  },
  takeaways: [
    'Every distinct label set is its own series, and each series costs memory, CPU and disk whatever its traffic.',
    'Labels multiply: a metric can have as many series as the product of its labels’ value counts.',
    'Keep unbounded values such as user IDs, email addresses and raw URLs out of labels; put them in logs or traces.',
    'Find the cause with /api/v1/status/tsdb; cap the damage with sample_limit; labeldrop is a stopgap that can merge series wrongly.',
  ],
  further: [
    { label: 'Prometheus: metric and label naming', href: 'https://prometheus.io/docs/practices/naming/' },
    {
      label: 'Prometheus: instrumentation, do not overuse labels',
      href: 'https://prometheus.io/docs/practices/instrumentation/#do-not-overuse-labels',
    },
    {
      label: 'Prometheus: TSDB stats API',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/api/#tsdb-stats',
    },
    {
      label: 'Prometheus: scrape config and relabelling',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/configuration/#scrape_config',
    },
  ],
};
