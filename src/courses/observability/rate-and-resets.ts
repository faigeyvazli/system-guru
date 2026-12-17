import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one counter, http_requests_total of the shop app, scraped every 15 s. One floor of 8 tiles, one tile per
 * scrape (the column labels are scrape times), two rows: the samples at the back, the range a query selects in
 * front, drawn as a flat bar from the range's start to the evaluation time. A sample at time t stands at the centre
 * of tile t/15 + 1, so time t sits at x = t/15 + 0.5. The app restarts right after the 45 s scrape and counts from 0
 * again: s5 reads 30. Block ids: s1..s8 samples, rng the range bar, app the shop app.
 */

const VALUES = ['100', '130', '160', '190', '30', '60', '90', '120'];
const RESET = 5;

const app = (focus = false, restarted = false) =>
  pillar('app', 1.6, -1.9, restarted ? 'restarted' : 'shop app', { kind: O.app, h: 1.3, focus });

/** Samples 1..n; those in `focus` pulse. */
const samples = (n: number, focus: number[] = []): Block[] =>
  VALUES.slice(0, n).map((v, i) =>
    tup(`s${i + 1}`, i + 1, i + 1 === RESET ? O.gone : O.value, v, { focus: focus.includes(i + 1) }),
  );

/** The range a query selects: from (end − len) to end, in seconds, as a flat bar on the front row. */
const range = (end: number, len: number, label: string, focus = false): Block => {
  const x0 = (end - len) / 15 + 0.5;
  return { id: 'rng', x: x0 + 0.04, y: 1.14, w: len / 15 - 0.08, d: 0.72, h: 0.08, kind: O.position, label, focus };
};

const calc = (part: string, math: string, result: string, state: InspectorRow['state'] = 'neutral', label = 'step') =>
  row([part, math, result], state, label);

const Q = `curl -s localhost:9090/api/v1/query --data-urlencode`;

export const lesson: Lesson = {
  slug: 'rate-and-resets',
  module: 'prometheus',
  title: 'What rate() does when a process restarts',
  summary:
    'Work out rate() by hand on one counter: pick the samples in the range, subtract the first from the last, stretch the result to the edges of the range, then watch the app restart and the counter drop to zero. This is rate(), counter resets and extrapolation.',
  minutes: 11,
  versions: 'Prometheus 3.5 to 3.16',
  prerequisites: ['A counter only goes up', 'Prometheus asks, the app answers'],
  scene: {
    floors: [
      {
        x: 0,
        y: 0,
        cols: 8,
        rows: 2,
        colLabels: ['0s', '15s', '30s', '45s', '60s', '75s', '90s', '105s'],
        rowLabels: ['smpl', 'rng'],
      },
    ],
    legend: legend(['app', 'shop app'], ['value', 'sample'], ['gone', 'after reset'], ['position', 'range']),
    inspector: {
      title: 'Working out rate()',
      hint: 'for the range on the stage; the shop app numbers are examples',
      columns: ['part', 'math', 'result'],
    },
    steps: [
      {
        title: 'A counter read every 15 s',
        body: `<p>The shop app counts requests in <code>http_requests_total</code>, a counter. Prometheus scrapes it every 15 seconds and has stored 100, 130, 160 and 190. On a graph the raw counter only climbs, which says little.</p>
<p>The useful question is how fast it climbs: requests per second. That is what <code>rate()</code> answers. To see how it gets its number, work it out by hand on these samples. In the lab, Prometheus's own request counter has the same shape.</p>`,
        code: `${Q} 'query=prometheus_http_requests_total{handler="/metrics"}[1m]'
# "values":[[…,"…"],…]   the raw samples: [time, value] pairs`,
        blocks: [app(true), ...samples(4)],
        rows: [calc('samples', '0 s to 45 s', '100 130 160 190', 'live', 'stored')],
      },
      {
        title: 'A range picks the samples',
        body: `<p><code>rate(http_requests_total[1m])</code> starts with a <em>range selector</em>: <code>[1m]</code> picks every sample from the minute before the moment the query is evaluated. Here that moment is 55 s, so the range runs from −5 s to 55 s and holds the four samples.</p>
<p>Since Prometheus 3 the range is open on the left: a sample exactly one minute old is left out. With a regular 15 s scrape, <code>[1m]</code> holds four samples, never five.</p>`,
        code: `${Q} 'query=count_over_time(prometheus_http_requests_total{handler="/metrics"}[1m])'
# "value":[…,"4"]   (for example)`,
        blocks: [app(), ...samples(4, [1, 2, 3, 4]), range(55, 60, '[1m]', true)],
        rows: [calc('range', '−5 s to 55 s', '4 samples', 'new', 'selected')],
      },
      {
        title: 'Last minus first',
        body: `<p><code>rate()</code> takes the last sample in the range and subtracts the first: 190 − 100 = 90 requests. The samples in between only matter for spotting resets, which come later.</p>
<p>Those 90 requests happened in the 45 seconds between the first and the last sample, so the raw speed is 2 per second. But the range is 60 seconds long, and 15 of them lie outside the samples, at the two ends.</p>`,
        code: `${Q} 'query=prometheus_http_requests_total{handler="/metrics"}[1m]'
# subtract the first value from the last: the raw difference over 45 s`,
        blocks: [app(), ...samples(4, [1, 4]), range(55, 60, '[1m]')],
        rows: [calc('last − first', '190 − 100', '90'), calc('between them', '0 s to 45 s', '45 s')],
      },
      {
        title: 'Stretched to the range edges',
        ask: {
          kind: 'choose',
          prompt:
            'The samples show 90 requests in 45 s, and the range is 60 s long. What does <code>increase(http_requests_total[1m])</code> return?',
          options: ['90', '120', '105'],
          answer: 1,
          explain:
            'Both edge gaps are under 16.5 s, so Prometheus stretches the 90 over the whole range: 90 × 60 / 45 = 120.',
        },
        body: `<p>The first sample sits 5 s after the range starts and the last 10 s before it ends. Both gaps are under 1.1 times the average spacing, 16.5 s, so Prometheus assumes the counter kept its pace and <em>extrapolates</em> to both edges: 90 × 60 / 45 = 120 requests in 60 s, 2 per second.</p>
<p>A wider gap means the series probably started or stopped inside the range, and Prometheus stretches by only half a spacing. This is why <code>increase()</code>, rate times the range, returns 120 here, not 90.</p>`,
        code: `${Q} 'query=increase(prometheus_http_requests_total{handler="/metrics"}[1m])'
# often not a whole number: the increase is extrapolated`,
        blocks: [app(), ...samples(4), range(55, 60, '[1m]', true)],
        rows: [
          calc('last − first', '190 − 100', '90'),
          calc('stretch', '90 × 60 / 45', '120'),
          calc('rate', '120 / 60 s', '2 per s', 'live', 'result'),
        ],
      },
      {
        title: 'The process restarts',
        body: `<p>Right after the 45 s scrape, the shop app is deployed again. The counter lived in the old process's memory, so the new process starts it at 0. By the 60 s scrape it has counted 30 requests, and the samples read 190, then 30.</p>
<p>That drop is a <em>counter reset</em>. A counter never goes down on its own, so Prometheus reads any drop as a restart. <code>resets()</code> counts the drops in a range.</p>`,
        code: `${Q} 'query=resets(prometheus_http_requests_total[1h])'
# how many times each counter dropped in the last hour`,
        blocks: [app(true, true), ...samples(7, [5])],
        rows: [
          calc('scrape 45 s', 'before restart', '190', 'live', 'sample'),
          calc('scrape 60 s', 'after restart', '30', 'dead', 'reset'),
        ],
      },
      {
        title: 'rate() repairs the drop',
        ask: {
          kind: 'pick',
          prompt:
            'Evaluate <code>rate()</code> at 100 s, over the minute from 40 s. Last minus first comes out negative, so it adds one stored value back. Which sample?',
          answer: 's4',
          explain:
            'At the drop from 190 to 30, <code>rate()</code> adds the value before the drop: −100 + 190 = 90, what the new process counted.',
        },
        body: `<p>Evaluate at 100 s. The range runs from 40 s to 100 s and holds 190, 30, 60 and 90. Last minus first is 90 − 190 = −100, which would mean requests un-happened.</p>
<p>So <code>rate()</code> walks the samples in order, and at every drop it adds the value before the drop, 190: −100 + 190 = 90. That is what the new process counted from 0. The same stretch as before gives 120 in a minute, 2 per second.</p>`,
        code: `${Q} 'query=rate(prometheus_http_requests_total{handler="/metrics"}[5m])'
# per-second rate, resets already repaired`,
        blocks: [app(false, true), ...samples(7, [4, 5]), range(100, 60, '[1m]', true)],
        rows: [
          calc('last − first', '90 − 190', '−100', 'dead', 'step'),
          calc('add reset', '−100 + 190', '90'),
          calc('stretch', '90 × 60 / 45', '120'),
          calc('rate', '120 / 60 s', '2 per s', 'live', 'result'),
        ],
      },
      {
        title: 'What a reset can hide',
        body: `<p>The repair assumes the new process started at 0 and that nothing was lost. Here the restart came right after a scrape. If it had come 10 seconds later, the 20 requests counted in those seconds would be gone with the old process, and no query can bring them back.</p>
<p>A reset can also go unseen: if the new process counts past 190 before the next scrape, no drop appears, and <code>rate()</code> reads a small increase.</p>`,
        code: `${Q} 'query=process_start_time_seconds{job="prometheus"}'
# when the process started, in Unix seconds: it changes on every restart`,
        blocks: [app(false, true), ...samples(7, [4]), range(100, 60, '[1m]')],
        rows: [calc('lost', 'after 45 s, before restart', '0 here', 'expiring', 'risk')],
      },
      {
        title: 'Take rate first, then sum',
        body: `<p>Dashboards add up many counters, one per instance. The order matters. <code>sum(rate(x[5m]))</code> repairs each instance's resets, then adds the rates.</p>
<p>Adding the raw counters first and then taking a rate, for example through a recording rule that stores the sum, hides the resets: when one of ten instances restarts, the sum dips by that instance's count, and the repair adds back a whole sum that never vanished. The Prometheus docs say to always take <code>rate()</code> first.</p>`,
        code: `${Q} 'query=sum by (code) (rate(prometheus_http_requests_total[5m]))'
# one rate per HTTP status code, summed over handlers`,
        blocks: [app(), ...samples(7), range(100, 60, '[1m]')],
        rows: [
          calc('right', 'sum(rate(x[5m]))', 'resets repaired', 'live', 'use'),
          calc('wrong', 'rate of a sum', 'resets hidden', 'dead', 'avoid'),
        ],
      },
      {
        title: 'A range needs two samples',
        body: `<p><code>rate()</code> needs at least two samples in the range. With a 15 s scrape, <code>[15s]</code> holds one most of the time, so the query returns nothing for that series. One failed scrape can do the same to <code>[30s]</code>.</p>
<p>A common rule of thumb is a range of at least four scrape intervals, <code>[1m]</code> at 15 s, so that one or two missed scrapes still leave enough samples. Longer ranges give smoother lines that react later.</p>`,
        code: `${Q} 'query=rate(prometheus_http_requests_total{handler="/metrics"}[15s])'
# usually empty: one sample is not enough`,
        blocks: [app(), ...samples(7, [7]), range(100, 15, '15s', true)],
        rows: [calc('range', '85 s to 100 s', '1 sample', 'dead', 'no result')],
      },
      {
        title: 'irate() uses the last two',
        body: `<p><code>irate()</code> ignores the rest of the range and uses only the last two samples: (120 − 90) / 15 s = 2 per second. After a drop it counts the new value from 0, and it does not extrapolate.</p>
<p>It reacts at once to a spike that <code>rate()</code> would average away, which also makes it jumpy. The docs advise <code>irate()</code> only for graphs of fast-moving counters, and <code>rate()</code> for alerts and slow-moving counters.</p>`,
        code: `${Q} 'query=irate(prometheus_http_requests_total{handler="/metrics"}[1m])'
# per-second rate between the last two samples in the range`,
        blocks: [app(), ...samples(8, [7, 8]), range(110, 60, '[1m]')],
        rows: [calc('last two', '120 − 90', '30'), calc('irate', '30 / 15 s', '2 per s', 'live', 'result')],
      },
    ],
  },
  takeaways: [
    'rate() takes last minus first over the range, adds back the value before every drop, and divides by the range in seconds.',
    'It extrapolates to the range edges when the gaps there are under 1.1 average spacings, and by half a spacing otherwise, so increase() is often not a whole number.',
    'A restart resets a counter to 0; rate() treats any drop as a reset, but requests counted after the last scrape before the restart are lost.',
    'Take rate() first, then sum; use a range of at least a few scrape intervals, and irate() only for graphs of fast counters.',
    'Since Prometheus 3 a range is open on the left: [1m] at a regular 15 s scrape holds four samples.',
  ],
  further: [
    { label: 'Prometheus: rate()', href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#rate' },
    {
      label: 'Prometheus: range vector selectors',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/basics/#range-vector-selectors',
    },
    {
      label: 'Source: extrapolatedRate in promql/functions.go',
      href: 'https://github.com/prometheus/prometheus/blob/main/promql/functions.go',
    },
    {
      label: 'Prometheus 3 migration: left-open ranges',
      href: 'https://prometheus.io/docs/prometheus/latest/migration/',
    },
  ],
};
