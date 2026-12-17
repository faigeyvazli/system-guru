import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: an index at the back (y 0), log lines in front (y 2.5). Six lines from two services, shop and pay; line 4
 * is pay's error ("fail"). First design: the index holds one entry per word, each pointing at its lines. Second
 * design: the lines regroup into two streams (shop on tiles 1–3, pay on 4–6), packed into compressed chunks, and the
 * index holds only the two label sets. Then a request ID as a label turns every line into its own stream. A query
 * pillar stands left of the index.
 */

const LINES_Y = 2.5;
const INDEX_Y = 0;

const services = (focus = false): Block[] => [
  pillar('shop', 0.6, -1.9, 'shop', { kind: O.app, h: 1.3, focus }),
  pillar('pay', 3.2, -1.9, 'pay', { kind: O.app, h: 1.3, focus }),
];
const query = (focus = false) => pillar('query', -1.5, INDEX_Y + 0.1, 'query', { kind: O.component, h: 1.1, focus });

const LINES = [
  { id: 'l1', app: 'shop', stream: 1 },
  { id: 'l2', app: 'pay', stream: 4 },
  { id: 'l3', app: 'shop', stream: 2 },
  { id: 'l4', app: 'pay', stream: 5 },
  { id: 'l5', app: 'shop', stream: 3 },
  { id: 'l6', app: 'pay', stream: 6 },
];

/**
 * The six lines. `arrival`: in the order written, as plain lines. `streams`: regrouped by label set and packed into
 * compressed chunks. Line 4 is the error line in both.
 */
const lines = (layout: 'arrival' | 'streams', focus: string[] = []): Block[] =>
  LINES.map((l, i) =>
    tup(
      l.id,
      layout === 'arrival' ? i + 1 : l.stream,
      l.id === 'l4' ? O.gone : layout === 'arrival' ? O.value : O.stored,
      l.app,
      { y0: LINES_Y, focus: focus.includes(l.id) },
    ),
  );

/** First design: one index entry per distinct word. */
const WORDS = ['GET', 'ok', 'cart', 'fail', 'paid', '1042'];
const words = (focus: string[] = []): Block[] =>
  WORDS.map((w, i) => tup(`w-${w}`, i + 1, O.series, w, { y0: INDEX_Y, focus: focus.includes(w) }));

/** Second design: one index entry per label set, across the tiles of its stream. */
const labelEntry = (id: string, tile: number, label: string, focus = false): Block => ({
  id,
  x: tile - 1 + 0.14,
  y: INDEX_Y + 0.14,
  w: 2.72,
  d: 0.72,
  h: 0.5,
  kind: O.series,
  label,
  focus,
});
const labels = (focus: string[] = []): Block[] => [
  labelEntry('app-shop', 1, 'app=shop', focus.includes('shop')),
  labelEntry('app-pay', 4, 'app=pay', focus.includes('pay')),
];

/** A request ID as a label: one index entry, and one stream, per line. */
const perRequest = (): Block[] =>
  LINES.map((l, i) => tup(`r-${l.id}`, i + 1, O.series, `req${i + 1}`, { y0: INDEX_Y, focus: true }));

const link = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });

const idx = (index: string, holds: string, reads: string, state: InspectorRow['state'], label: string) =>
  row([index, holds, reads], state, label);

export const lesson: Lesson = {
  slug: 'log-indexing',
  module: 'logs',
  title: 'Finding one line in a billion',
  summary:
    'Find one failed payment among millions of log lines two ways: with an index of every word, which answers any search fast and costs on every line written, and with an index of a few labels, which stores cheaply and scans at query time.',
  minutes: 10,
  versions: 'Loki 3.7, Prometheus 3.5 to 3.16',
  prerequisites: ['A log line a machine can read', 'Too many labels sink the database'],
  scene: {
    floors: [
      { x: 0, y: LINES_Y, cols: 6, rows: 1, numbers: false, label: 'log lines' },
      { x: 0, y: INDEX_Y, cols: 6, rows: 1, numbers: false, label: 'index' },
    ],
    legend: legend(
      ['app', 'service'],
      ['component', 'query'],
      ['value', 'line'],
      ['stored', 'in a chunk'],
      ['gone', 'error line'],
      ['series', 'index entry'],
    ),
    inspector: {
      title: 'Index and query',
      hint: 'what the index holds and how much a search for <code>fail</code> reads',
      columns: ['index', 'holds', 'query reads'],
    },
    steps: [
      {
        title: 'One line in a billion',
        body: `<p>The pay service failed one order, and you want its log line. Two services writing 1,000 lines a second fill about 2.6 billion lines in a month. The plain way to find one is to read every line and keep the ones that match, as <code>grep</code> does.</p>
<p>That works for one container. At 1 GB a second, reading 1 TB takes about 17 minutes per question. Log stores avoid it with an <em>index</em>: a lookup table, built in advance, that says where to look.</p>`,
        code: `docker logs prom 2>&1 | grep -n retention
# reads every line, prints the matches with their line numbers`,
        blocks: [...services(true), query(true), ...lines('arrival', ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'])],
        rows: [idx('none', '—', '6 of 6 lines', 'neutral', 'scan')],
      },
      {
        title: 'An index from word to lines',
        body: `<p>One design indexes every word. An <em>inverted index</em> lists each distinct word once, with the lines it appears in: <code>fail</code> is in line 4, <code>ok</code> in lines 1, 3 and 6. It is the index at the back of a book, made for every word.</p>
<p>Elasticsearch and OpenSearch work this way, with an inverted index for each indexed text field. The command builds the start of one by hand: it splits the logs into words and counts how often each appears.</p>`,
        code: `docker logs prom 2>&1 | tr -cs 'A-Za-z0-9_' '\\n' | sort | uniq -c | sort -rn | head -5
# the five commonest words with their counts: level, msg, time …   (for example)`,
        blocks: [...services(), query(), ...lines('arrival'), ...words(['fail'])],
        links: [link('w-fail', 'l4')],
        rows: [idx('words', '6 words, each → its lines', '—', 'key', 'index')],
      },
      {
        title: 'A search jumps to the lines',
        body: `<p>A search for <code>fail</code> now reads one index entry and opens only the lines it lists, here line 4. The work follows the number of matches; the billions of lines that do not contain the word are never touched.</p>
<p>Every word works the same way, so free-form searches are fast: an error code, a user name, a word from the middle of a message. That is what indexing every word buys.</p>`,
        code: `docker logs prom 2>&1 | grep -n -w retention | cut -d: -f1
# the line numbers that an index entry for "retention" would hold`,
        blocks: [...services(), query(true), ...lines('arrival', ['l4']), ...words(['fail'])],
        links: [link('query', 'w-fail'), link('w-fail', 'l4')],
        rows: [idx('words', 'fail → line 4', '1 of 6 lines', 'live', 'found')],
      },
      {
        title: 'Every word costs space and time',
        ask: {
          kind: 'choose',
          prompt: 'Indexing every word makes any search fast. Where does a full-text store pay for that?',
          options: [
            'Work and space for every line written',
            'Slower searches for rare words',
            'A scan of every line per search',
          ],
          answer: 0,
          explain:
            "Each new line is split into words and every word's list is updated and stored, so the cost lands on every write, not on the search.",
        },
        body: `<p>The index has a price. Each new line is split into words, and each word's list updated, before the line can be found. The index is stored beside the logs and keeps an entry for every distinct word: every order number, every user ID, every odd token in a message.</p>
<p>So a full-text store spends more CPU, memory and disk per line than the logs alone. Count the lines and the distinct words in the lab's logs to see how fast the vocabulary grows.</p>`,
        code: `docker logs prom 2>&1 | wc -l
docker logs prom 2>&1 | tr -cs 'A-Za-z0-9_' '\\n' | sort -u | wc -l
# lines, then distinct words: each distinct word is one index entry`,
        blocks: [
          ...services(true),
          query(),
          ...lines('arrival'),
          ...words(['GET', 'ok', 'fail', 'cart', 'paid', '1042']),
        ],
        rows: [
          idx('words', 'every distinct word', '1 of 6 lines', 'key', 'index'),
          idx('cost', 'split and update', 'on every write', 'warning', 'cost'),
        ],
      },
      {
        title: 'Index only a few labels',
        body: `<p>The other design indexes almost nothing. Each line arrives with a few labels, as metrics do, such as <code>app="pay"</code>. Lines with the same labels form one <em>stream</em>. The store indexes only the label sets, and packs each stream's lines into compressed chunks.</p>
<p>Grafana Loki works this way; its docs call its index significantly smaller than other log tools'. Start Loki in the lab and send it one line in the <code>app="pay"</code> stream.</p>`,
        code: `docker run -d --name loki -p 3100:3100 grafana/loki:3.7
# wait about 20 seconds for it to start, then:
curl -s -H 'Content-Type: application/json' -X POST localhost:3100/loki/api/v1/push --data-raw \\
  '{"streams":[{"stream":{"app":"pay"},"values":[["'"$(date +%s)"'000000000","level=ERROR msg=fail order_id=1042"]]}]}'`,
        blocks: [...services(), query(), ...lines('streams'), ...labels(['shop', 'pay'])],
        rows: [
          idx('labels', 'app=shop → 1 stream', '—', 'key', 'index'),
          idx('labels', 'app=pay → 1 stream', '—', 'key', 'index'),
        ],
      },
      {
        title: 'Labels first, then a scan',
        ask: {
          kind: 'choose',
          prompt: 'Loki runs <code>{app="pay"} |= "fail"</code> over the six lines. How many lines does it read?',
          options: ['1: the fail line', '3: every pay line', '6: every line'],
          answer: 1,
          explain:
            'The label index only names streams, so Loki reads every line of the <code>app="pay"</code> stream and scans each one for the text.',
        },
        body: `<p>A query names the streams first, then what to look for in them: <code>{app="pay"} |= "fail"</code>. Loki requires the label part. It finds the matching streams in its small index, reads only their chunks, and scans those lines for the text.</p>
<p>The scan is brute force, but over a fraction of the data. Here it reads 3 of 6 lines; in a real store, a good label narrows billions of lines to the millions worth scanning.</p>`,
        code: `curl -sG localhost:3100/loki/api/v1/query_range \\
  --data-urlencode 'query={app="pay"} |= "fail"' | jq '.data.result[].values'
# [["…", "level=ERROR msg=fail order_id=1042"]]`,
        blocks: [...services(), query(true), ...lines('streams', ['l2', 'l4', 'l6']), ...labels(['pay'])],
        links: [link('app-pay', 'l4')],
        rows: [
          idx('labels', 'app=pay → 1 stream', '3 of 6 lines', 'live', 'found'),
          idx('labels', 'app=shop', 'skipped', 'neutral', 'skipped'),
        ],
      },
      {
        title: 'A label per request breaks it',
        body: `<p>Labels must stay few, for the same reason as in metrics: every distinct label set is a new stream. Put a request ID in a label and each request gets its own stream, its own index entry and chunks of one or two lines. The index grows with traffic, and tiny chunks compress badly.</p>
<p>Loki's docs say to keep IDs such as trace and order IDs out of labels, and to keep a changing label to tens of values. Search for an ID with a line filter instead.</p>`,
        code: `curl -sG localhost:3100/loki/api/v1/series --data-urlencode 'match[]={app=~".+"}' | jq '.data | length'
# 1   one stream so far; a request_id label would add one per request`,
        blocks: [...services(), query(), ...lines('arrival'), ...perRequest()],
        rows: [
          idx('labels', '1 stream per request', 'index grows', 'dead', 'too many'),
          idx('chunks', '1 line each', 'compress badly', 'warning', 'small'),
        ],
      },
      {
        title: 'Fields are read at query time',
        body: `<p>Order numbers, status codes and trace IDs stay in the line, not in labels. A parser in the query reads them while it scans: <code>| logfmt</code> or <code>| json</code> turns the fields of a structured line into values that a filter can test, such as <code>order_id="1042"</code>.</p>
<p>The choice follows the questions you ask. Index every word for fast free-form search and pay on every line written; index a few labels for cheap storage and pay at query time with a scan.</p>`,
        code: `curl -sG localhost:3100/loki/api/v1/query_range \\
  --data-urlencode 'query={app="pay"} | logfmt | order_id="1042"' | jq '.data.result[].values'
# the same line, found by a field parsed during the scan`,
        blocks: [...services(), query(true), ...lines('streams', ['l4']), ...labels(['pay'])],
        links: [link('app-pay', 'l4')],
        rows: [
          idx('words', 'every word', 'only matches', 'key', 'costly write'),
          idx('labels', 'a few label sets', 'scan a stream', 'live', 'cheap write'),
        ],
      },
    ],
  },
  takeaways: [
    'Without an index, finding a line means reading every line; at terabytes that takes minutes per question.',
    'An inverted index maps every word to its lines: any search is fast, but every line written costs index work and space.',
    'A label index (Loki) indexes only label sets per stream and stores lines in compressed chunks; a query picks streams by label, then scans them.',
    'Keep labels few and bounded; IDs belong in the line, found by a line filter or a parser at query time.',
  ],
  further: [
    { label: 'Grafana Loki: overview', href: 'https://grafana.com/docs/loki/latest/get-started/overview/' },
    {
      label: 'Grafana Loki: label best practices',
      href: 'https://grafana.com/docs/loki/latest/get-started/labels/bp-labels/',
    },
    { label: 'Grafana Loki: log queries (LogQL)', href: 'https://grafana.com/docs/loki/latest/query/log_queries/' },
    {
      label: 'Elasticsearch guide: inverted index',
      href: 'https://www.elastic.co/guide/en/elasticsearch/guide/master/inverted-index.html',
    },
  ],
};
