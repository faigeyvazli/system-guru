import type { Block, InspectorRow } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: two floors. At the back, a 30-day window, one tile per 3 days, each block the SLI for those 3 days. In
 * front, the error budget for that window, 43.2 minutes, as ten tiles of 10% (4.32 minutes each); a tile turns to
 * spent as failures use it up. The users and the API stand behind the window; Prometheus stands to the left of it.
 *
 * What if SLO = 99.99%: the budget is 4.32 minutes, ten tiles of 26 seconds. The same outage spends it five times
 * over and the leak alone spends all of it, so steps 2 to 8 change; the floor label names no number of minutes.
 */

const WIN_Y = 0;
const BUD_Y = 3;
const DAYS = ['d3', 'd6', 'd9', 'd12', 'd15', 'd18', 'd21', 'd24', 'd27', 'd30'];

const users = (focus = false) => pillar('users', 1.2, -1.9, 'users', { kind: O.app, h: 1.3, focus });
const api = (focus = false) => pillar('api', 3.6, -1.9, 'API', { kind: O.app, h: 1.3, focus });
const prom = (focus = false) => pillar('prom', -1.5, WIN_Y + 0.1, 'Prometheus', { kind: O.component, h: 1.2, focus });
const actors = (focus: ('users' | 'api' | 'prom')[] = []) => [
  users(focus.includes('users')),
  api(focus.includes('api')),
  prom(focus.includes('prom')),
];

/**
 * The SLI of each 3-day slice: an outage in slice 4, a slow leak in slice 7. `strict` (a 99.99% SLO) marks the leak's
 * 99.9% slice as below target too.
 */
const window = (opts: { outage?: boolean; leak?: boolean; strict?: boolean; focus?: number[] } = {}): Block[] =>
  DAYS.map((_, i) => {
    const n = i + 1;
    const label = n === 4 && opts.outage ? '99.5' : n === 7 && opts.leak ? '99.9' : '100%';
    const below = (n === 4 && opts.outage) || (n === 7 && opts.leak && opts.strict);
    const kind = below ? O.gone : O.value;
    return tup(`w${n}`, n, kind, label, { y0: WIN_Y, focus: opts.focus?.includes(n) ?? false });
  });

/** Ten tiles of error budget, 4.32 minutes each (26 seconds at 99.99%); the first `spent` are used up. */
const budget = (spent = 0, focus: number[] = [], label = '4.3m'): Block[] =>
  Array.from({ length: 10 }, (_, i) =>
    tup(`b${i + 1}`, i + 1, i < spent ? O.gone : O.bucket, label, { y0: BUD_Y, focus: focus.includes(i + 1) }),
  );
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** The budget under a 99.99% SLO: ten tiles of 0.432 minutes, about 26 seconds. */
const budget4 = (spent = 0, focus: number[] = []) => budget(spent, focus, '26s');

const q = (name: string, value: string, how: string, state: InspectorRow['state'], pill: string) =>
  row([name, value, how], state, pill);
const SLI = (v = '100%') => q('SLI', v, 'good / valid requests', 'live', 'measured');
const SLO = q('SLO', '99.9%', 'over a rolling 30 days', 'key', 'target');
const BUDGET = q('error budget', '43.2 min', '0.1% of 30 days', 'frozen', 'allowed');
const SLO4 = q('SLO', '99.99%', 'over a rolling 30 days', 'key', 'target');
const BUDGET4 = q('error budget', '4.32 min', '0.01% of 30 days', 'frozen', 'allowed');

export const lesson: Lesson = {
  slug: 'slos',
  module: 'alerts',
  title: 'How much failure is allowed',
  summary:
    'Count good requests against all requests, set a target such as 99.9% over 30 days, and turn the 0.1% that is left into 43.2 minutes you may spend. Then watch an outage and a slow leak spend it. These are SLIs, SLOs and error budgets.',
  minutes: 10,
  versions: 'Prometheus 3.5 to 3.16, Google SRE workbook',
  prerequisites: ['Alert on what users feel', 'A counter only goes up', 'Saving a query ahead of time'],
  scene: {
    floors: [
      { x: 0, y: WIN_Y, cols: 10, rows: 1, label: 'SLI · rolling 30 days', colLabels: DAYS },
      { x: 0, y: BUD_Y, cols: 10, rows: 1, numbers: false, label: 'error budget · 30 days' },
    ],
    legend: legend(
      ['app', 'users, API'],
      ['component', 'Prometheus'],
      ['value', 'SLI met'],
      ['bucket', 'budget left'],
      ['gone', 'failed, spent'],
    ),
    inspector: {
      title: 'Service level',
      hint: 'one API, request-based; the outage and leak are examples',
      columns: ['quantity', 'value', 'how'],
    },
    whatIf: {
      label: 'SLO',
      options: ['99.9%', '99.99%'],
      steps: {
        2: {
          title: 'The SLO is a target',
          body: `<p>A <em>service level objective</em>, or SLO, is a target for the SLI over a window of time: here 99.99% of requests are good, over the last 30 days. That is four nines, one more than the common 99.9%. The window is rolling, so every day the oldest day drops out and today comes in.</p>
<p>Google's SRE workbook calls a four-week rolling window a good general-purpose choice; a calendar month lines up with business plans, but its budget resets on the 1st whatever happened the day before. Because the SLI comes from counters, no request between two scrapes is missed.</p>`,
          code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  sum(increase(prometheus_http_requests_total{handler="/api/v1/query",code="200"}[30d]))
  / sum(increase(prometheus_http_requests_total{handler="/api/v1/query"}[30d]))'`,
          blocks: [...actors(['prom']), ...window()],
          rows: [SLI(), SLO4],
        },
        3: {
          title: 'What is left is the budget',
          body: `<p>A 99.99% target is also a permission: 0.01% of requests may fail. That share is the <em>error budget</em>, 1 minus the SLO. With 1,000,000 requests in the window, 100 of them may fail before the SLO is missed.</p>
<p>Each extra nine cuts the budget to a tenth: at 99.9% the same million requests would allow 1,000 failures. A risky release, a database migration and an unlucky outage all draw from the same 0.01%.</p>`,
          code: `awk 'BEGIN { slo = 0.9999; requests = 1000000; print requests * (1 - slo) }'
# 100`,
          blocks: [...actors(), ...window(), ...budget4()],
          rows: [SLI(), SLO4, q('error budget', '100 requests', '0.01% of 1,000,000', 'frozen', 'allowed')],
        },
        4: {
          title: '0.01% of 30 days',
          body: `<p>In time, the budget is 30 days × 24 hours × 60 minutes = 43,200 minutes, and 0.01% of that is 4.32 minutes. A 99.99% SLO allows about 4 minutes of complete outage in 30 days: under 9 seconds a day.</p>
<p>That holds when traffic is even. A request-based SLI counts requests, not minutes, so 4 minutes down at the busiest hour spends more than 4 minutes at night. On this stage each budget tile is 10%: 0.432 minutes, about 26 seconds, of complete outage.</p>`,
          code: `awk 'BEGIN { print 30 * 24 * 60 * (1 - 0.9999) }'
# 4.32`,
          blocks: [...actors(), ...window(), ...budget4(0, ALL)],
          rows: [SLI(), SLO4, BUDGET4],
        },
        5: {
          title: 'A full outage spends it five times',
          body: `<p>On day 11 a bad configuration takes the API down completely for 21.6 minutes, at average traffic. Every request in that time fails, and the 3-day slice containing it drops to 99.5%.</p>
<p>Against a 4.32-minute budget that is 21.6 / 4.32 = 5 budgets, in one afternoon. Over 30 days the SLI is 1 − 21.6 / 43,200 = 99.95%, below the 99.99% target: the SLO is missed. It stays missed until day 11 leaves the rolling window, 30 days later.</p>`,
          code: `awk 'BEGIN { spent = 21.6; budget = 4.32; print spent / budget }'
# 5`,
          blocks: [...actors(['api']), ...window({ outage: true, focus: [4] }), ...budget4(10, ALL)],
          rows: [
            SLI('99.95%'),
            SLO4,
            q('budget spent', '21.6 min', 'outage on day 11', 'dead', '500%'),
            q('budget left', '−17.3 min', '4.32 − 21.6', 'dead', '−400%'),
          ],
        },
        6: {
          title: 'A slow leak spends a whole budget',
          body: `<p>On day 20 a new release fails 1 request in 100 for 7.2 hours before anyone notices. No one is paged, and the 3-day slice reads 99.9%, below the 99.99% target.</p>
<p>1% of 432 minutes is 4.32 minutes of failure: on its own, the whole budget. Small, steady failures add up the same way as outages. Over 30 days the SLI is now 99.94%, and the failures come to 25.92 minutes, six budgets: 21.6 minutes more than allowed.</p>`,
          code: `awk 'BEGIN { leak = 0.01 * 7.2 * 60; print leak, leak / 4.32 }'
# 4.32 1   minutes of failure, budgets`,
          blocks: [...actors(), ...window({ outage: true, leak: true, strict: true, focus: [7] }), ...budget4(10, ALL)],
          rows: [
            SLI('99.94%'),
            SLO4,
            q('budget spent', '25.9 min', 'outage + leak', 'dead', '600%'),
            q('budget left', '−21.6 min', '4.32 − 25.9', 'dead', '−500%'),
          ],
        },
        7: {
          title: 'Measure the budget left',
          body: `<p>Prometheus can compute the remaining budget from the same two counters: the share of requests that failed over 30 days, divided by the share allowed, 0.01%. 1 means untouched, 0 means spent, below 0 means the SLO is missed. Here 0.06% failed, so the answer is 1 − 6 = −5.</p>
<p>A 30-day range reads every sample of every series in it, so this query gets slower as traffic grows. Teams record the short-window ratios with recording rules and build the 30-day number from those.</p>`,
          code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  1 - (
    sum(increase(prometheus_http_requests_total{handler="/api/v1/query",code!="200"}[30d]))
    / sum(increase(prometheus_http_requests_total{handler="/api/v1/query"}[30d]))
  ) / (1 - 0.9999)'
# empty until a query has failed; then, for example, -5`,
          blocks: [...actors(['prom']), ...window({ outage: true, leak: true, strict: true }), ...budget4(10)],
          rows: [SLI('99.94%'), SLO4, q('budget left', '−5', 'from PromQL', 'dead', '−500%')],
        },
        8: {
          title: 'The budget decides what ships',
          body: `<p>Many teams write an <em>error budget policy</em>: while budget is left, releases go out as usual; when it is spent, releases stop except for urgent fixes until the window recovers. At 99.99% this window is spent, and recovery is slow: when the outage leaves on day 41, the leak still uses the whole budget until it leaves too, on day 50.</p>
<p>So a tighter target is not free. Pick 99.99% only if users would notice the gain over 99.9%; past some point they cannot. The SRE book's example: on a phone that works 99% of the time, a user cannot tell 99.99% from 99.999%.</p>`,
          code: `awk 'BEGIN { left = -5; print (left > 0) ? "ship as usual" : "fixes only" }'
# fixes only`,
          blocks: [...actors(['users']), ...window({ outage: true, leak: true, strict: true }), ...budget4(10)],
          rows: [SLI('99.94%'), SLO4, q('budget left', '−21.6 min', 'fixes only', 'dead', '−500%')],
        },
      },
    },
    steps: [
      {
        title: 'Users decide what good means',
        body: `<p>Before asking how reliable a service should be, decide what a good request is, from the user's side. For an API, a common choice: it answered without a server error. Requests the service should not count, such as health checks, are left out.</p>
<p>A <em>service level indicator</em>, or SLI, is then a ratio: good requests divided by valid requests. It is a number between 0 and 1, read as a percentage. In the lab, Prometheus's own query API stands in: a query that answers 200 is good.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  sum(rate(prometheus_http_requests_total{handler="/api/v1/query",code="200"}[5m]))
  / sum(rate(prometheus_http_requests_total{handler="/api/v1/query"}[5m]))'
# one number, for example 1 when every query in the last 5 minutes succeeded`,
        blocks: [...actors(['users', 'api'])],
        rows: [SLI()],
      },
      {
        title: 'The SLO is a target',
        body: `<p>A <em>service level objective</em>, or SLO, is a target for the SLI over a window of time: here 99.9% of requests are good, over the last 30 days. The window is rolling, so every day the oldest day drops out and today comes in.</p>
<p>Google's SRE workbook calls a four-week rolling window a good general-purpose choice; a calendar month lines up with business plans, but its budget resets on the 1st whatever happened the day before. Because the SLI comes from counters, no request between two scrapes is missed.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  sum(increase(prometheus_http_requests_total{handler="/api/v1/query",code="200"}[30d]))
  / sum(increase(prometheus_http_requests_total{handler="/api/v1/query"}[30d]))'`,
        blocks: [...actors(['prom']), ...window()],
        rows: [SLI(), SLO],
      },
      {
        title: 'What is left is the budget',
        body: `<p>A 99.9% target is also a permission: 0.1% of requests may fail. That share is the <em>error budget</em>, 1 minus the SLO. With 1,000,000 requests in the window, 1,000 of them may fail before the SLO is missed.</p>
<p>The budget turns reliability into something a team can spend. A risky release, a database migration and an unlucky outage all draw from the same 0.1%.</p>`,
        code: `awk 'BEGIN { slo = 0.999; requests = 1000000; print requests * (1 - slo) }'
# 1000`,
        blocks: [...actors(), ...window(), ...budget()],
        rows: [SLI(), SLO, q('error budget', '1,000 requests', '0.1% of 1,000,000', 'frozen', 'allowed')],
      },
      {
        title: '0.1% of 30 days',
        body: `<p>In time, the budget is 30 days × 24 hours × 60 minutes = 43,200 minutes, and 0.1% of that is 43.2 minutes. A 99.9% SLO allows about 43 minutes of complete outage in 30 days.</p>
<p>That holds when traffic is even. A request-based SLI counts requests, not minutes, so 43 minutes down at the busiest hour spends more than 43 minutes at night. On this stage each budget tile is 10%: 4.32 minutes of complete outage.</p>`,
        code: `awk 'BEGIN { print 30 * 24 * 60 * (1 - 0.999) }'
# 43.2`,
        blocks: [...actors(), ...window(), ...budget(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
        rows: [SLI(), SLO, BUDGET],
      },
      {
        title: 'A full outage on day 11',
        body: `<p>On day 11 a bad configuration takes the API down completely for 21.6 minutes, at average traffic. Every request in that time fails.</p>
<p>That spends 21.6 of the 43.2 minutes: half the budget, in one afternoon. The 3-day slice containing it drops to 99.5%, below target, but the SLO is about the whole 30 days, and over 30 days the SLI is still 99.95%. The service is within its SLO with half its budget left.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'On day 11 the API is down completely for 21.6 minutes, at average traffic. Is the 99.9% SLO still met?',
          options: [
            'Yes: half the budget is left',
            'No: that 3-day slice falls to 99.5%',
            'No: any full outage misses it',
          ],
          answer: 0,
          explain:
            'The SLO covers the whole 30 days, so 21.6 minutes spends half of the 43.2-minute budget and the 30-day SLI is still 99.95%.',
        },
        code: `awk 'BEGIN { spent = 21.6; budget = 43.2; print spent / budget }'
# 0.5`,
        blocks: [...actors(['api']), ...window({ outage: true, focus: [4] }), ...budget(5, [1, 2, 3, 4, 5])],
        rows: [
          SLI('99.95%'),
          SLO,
          q('budget spent', '21.6 min', 'outage on day 11', 'dead', '50%'),
          q('budget left', '21.6 min', '43.2 − 21.6', 'frozen', '50%'),
        ],
      },
      {
        title: 'A slow leak spends it too',
        body: `<p>On day 20 a new release fails 1 request in 100 for 7.2 hours before anyone notices. No one is paged and the 3-day slice still reads 99.9%, right at the target.</p>
<p>Yet 1% of 432 minutes is 4.32 minutes of failure, another 10% of the budget. Small, steady failures add up the same way as outages. Over 30 days the SLI is now 99.94%, with 40% of the budget, 17.3 minutes, left.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'On day 20 a release fails 1 request in 100 for 7.2 hours. How much of the 43.2-minute budget does that spend?',
          options: ['Almost none', 'About 10%', 'About half'],
          answer: 1,
          explain:
            '1% of 432 minutes is 4.32 minutes of failure, one tenth of the budget, the same as 4.32 minutes of complete outage.',
        },
        code: `awk 'BEGIN { print 0.01 * 7.2 * 60 }'
# 4.32   minutes of failure`,
        blocks: [...actors(), ...window({ outage: true, leak: true, focus: [7] }), ...budget(6, [6])],
        rows: [
          SLI('99.94%'),
          SLO,
          q('budget spent', '25.9 min', 'outage + leak', 'dead', '60%'),
          q('budget left', '17.3 min', '43.2 − 25.9', 'frozen', '40%'),
        ],
      },
      {
        title: 'Measure the budget left',
        body: `<p>Prometheus can compute the remaining budget from the same two counters: the share of requests that failed over 30 days, divided by the share allowed. 1 means untouched, 0 means spent, below 0 means the SLO is missed.</p>
<p>A 30-day range reads every sample of every series in it, so this query gets slower as traffic grows. Teams record the short-window ratios with recording rules and build the 30-day number from those.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  1 - (
    sum(increase(prometheus_http_requests_total{handler="/api/v1/query",code!="200"}[30d]))
    / sum(increase(prometheus_http_requests_total{handler="/api/v1/query"}[30d]))
  ) / (1 - 0.999)'
# empty until a query has failed; then, for example, 0.4`,
        blocks: [...actors(['prom']), ...window({ outage: true, leak: true }), ...budget(6)],
        rows: [SLI('99.94%'), SLO, q('budget left', '0.4', 'from PromQL', 'frozen', '40%')],
      },
      {
        title: 'The budget decides what ships',
        body: `<p>The point of a budget is to make decisions before an argument starts. Many teams write an <em>error budget policy</em>: while budget is left, releases go out as usual; when it is spent, releases stop except for urgent fixes until the window recovers.</p>
<p>So 100% is the wrong target: it leaves no room for any change. Past some point users cannot see the difference either. The SRE book's example: a user on a phone that works 99% of the time cannot tell 99.99% from 99.999%.</p>`,
        code: `awk 'BEGIN { left = 0.4; print (left > 0) ? "ship as usual" : "fixes only" }'
# ship as usual`,
        blocks: [...actors(['users']), ...window({ outage: true, leak: true }), ...budget(6)],
        rows: [SLI('99.94%'), SLO, q('budget left', '17.3 min', 'releases continue', 'frozen', '40%')],
      },
    ],
  },
  takeaways: [
    'An SLI is good requests divided by valid requests, defined from what users see.',
    'An SLO is a target for the SLI over a window, such as 99.9% over a rolling 30 days.',
    'The error budget is 1 minus the SLO: 0.1% of requests, about 43.2 minutes of complete outage in 30 days at even traffic.',
    'Outages and slow leaks spend the same budget; a policy says what happens when it runs out.',
  ],
  further: [
    { label: 'Google SRE workbook: Implementing SLOs', href: 'https://sre.google/workbook/implementing-slos/' },
    {
      label: 'Google SRE book: Embracing Risk',
      href: 'https://sre.google/sre-book/embracing-risk/',
    },
    {
      label: 'Prometheus: increase()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#increase',
    },
  ],
};
