import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one hour of an API with a 99.9% SLO (or 99% under the what-if switch), 14:00 to 15:00, one tile per 5 minutes. At the back, the error ratio
 * in each 5 minutes: 0% until a bad release at 14:20 fails 5% of requests, 0% again after the rollback at 14:50. In
 * front, the windows the alert looks at, as flat bars: the 1-hour window on the first row and the 5-minute window on
 * the second, both ending at "now". Prometheus and the pager stand behind.
 *
 * What if the SLO is 99%: the budget is 1%, so the same 5% is a burn rate of 5. The 1-hour page needs a 14.4% error
 * ratio and never fires; neither do the 6-hour page (6%) or the 3-day ticket (1%). The incident costs 0.35% of the
 * budget instead of 3.5%.
 */

const RATIO_Y = 0;
const WIN_Y = 2;
const MINUTES = [':00', ':05', ':10', ':15', ':20', ':25', ':30', ':35', ':40', ':45', ':50', ':55'];

/** 5% of requests fail from 14:20 to 14:50 (tiles 5–10). */
const failing = (n: number) => n >= 5 && n <= 10;

const prom = (focus = false) => pillar('prom', 4.6, -1.9, 'Prometheus', { kind: O.component, h: 1.3, focus });
const pager = (firing: boolean, focus = false) =>
  pillar('pager', 1.0, -1.9, 'pager', { kind: firing ? O.gone : O.other, h: 1.3, focus });

/** The error ratio of each 5 minutes up to tile `now`. */
const ratios = (now: number, focus: number[] = []): Block[] =>
  Array.from({ length: now }, (_, i) => {
    const n = i + 1;
    return tup(`r${n}`, n, failing(n) ? O.gone : O.value, failing(n) ? '5%' : '0%', {
      y0: RATIO_Y,
      focus: focus.includes(n),
    });
  });

/** A flat bar over tiles from..to on window row `r` (0 = 1 hour, 1 = 5 minutes). */
const bar = (id: string, r: number, from: number, to: number, label: string, focus = false): Block => ({
  id,
  x: from - 1 + 0.14,
  y: WIN_Y + r + 0.14,
  w: to - from + 0.72,
  d: 0.72,
  kind: O.position,
  label,
  focus,
});
const longWin = (now: number, focus = false) => bar('w-long', 0, 1, now, '1 h window', focus);
const shortWin = (now: number, focus = false) => bar('w-short', 1, now, now, '5 m', focus);

const page: Link = { id: 'prom-pager', from: 'prom', to: 'pager', kind: 'points' };

/** Step 8 says the same on both values; only its inspector numbers change. */
const recordingRules = {
  title: 'Recording rules hold the ratios',
  body: `<p>The alerts read five windows: 5 minutes, 30 minutes, 1 hour, 6 hours and 3 days. A 3-day <code>rate()</code> reads every sample of every series in 3 days, at every evaluation.</p>
<p>So each ratio is a recording rule, computed once per evaluation and stored as its own series. The names follow the workbook and the Prometheus naming convention <code>level:metric:operations</code>. In the lab, Prometheus's query API stands in for the service: any answer other than 200 is an error.</p>`,
  code: `cat > slo-rules.yml <<'EOF'
groups:
  - name: slo-ratios
    rules:
      - record: job:slo_errors_per_request:ratio_rate1h
        expr: |
          sum by (job) (rate(prometheus_http_requests_total{handler="/api/v1/query",code!="200"}[1h]))
          / sum by (job) (rate(prometheus_http_requests_total{handler="/api/v1/query"}[1h]))
      # the same for [5m], [30m], [6h] and [3d], named ratio_rate5m … ratio_rate3d
EOF`,
};

/** The page and ticket rules; `budget` is 1 − SLO as PromQL text ('0.001' for 99.9%, '0.01' for 99%). */
const pageRule = (budget: string) => `cat >> slo-rules.yml <<'EOF'
  - name: slo-alerts
    rules:
      - alert: ErrorBudgetBurn
        expr: |
          (job:slo_errors_per_request:ratio_rate1h > (14.4 * ${budget})
            and job:slo_errors_per_request:ratio_rate5m > (14.4 * ${budget}))
          or
          (job:slo_errors_per_request:ratio_rate6h > (6 * ${budget})
            and job:slo_errors_per_request:ratio_rate30m > (6 * ${budget}))
        labels:
          severity: page
EOF
docker run --rm -v "$PWD":/lab --entrypoint promtool prom/prometheus check rules /lab/slo-rules.yml`;

const w = (window: string, ratio: string, burn: string, above: boolean, pill?: string): InspectorRow =>
  row([window, ratio, burn], above ? 'dead' : 'neutral', pill ?? (above ? 'above 14.4' : 'below 14.4'));

export const lesson: Lesson = {
  slug: 'burn-rate-alerts',
  module: 'alerts',
  title: 'Spending the budget too fast',
  summary:
    'A bad release fails 5% of requests. Measure how fast that spends a 30-day error budget, page when an hour of it would cost 2% of the budget, and add a 5-minute window so the page ends minutes after the fix. These are multiwindow, multi-burn-rate alerts.',
  minutes: 11,
  versions: 'Prometheus 3.5 to 3.16, Google SRE workbook',
  prerequisites: ['How much failure is allowed', 'Alert on what users feel', 'Saving a query ahead of time'],
  scene: {
    floors: [
      { x: 0, y: RATIO_Y, cols: 12, rows: 1, numbers: false, label: 'error ratio · 5 min a tile · 14:00 to 15:00' },
      { x: 0, y: WIN_Y, cols: 12, rows: 2, label: 'windows', colLabels: MINUTES, rowLabels: ['1 h', '5 m'] },
    ],
    legend: legend(
      ['component', 'Prometheus'],
      ['other', 'pager quiet'],
      ['value', 'no errors'],
      ['gone', 'errors, paging'],
      ['position', 'window'],
    ),
    inspector: {
      title: 'Burn rate',
      hint: 'error ratio ÷ (1 − SLO); the release and its numbers are an example',
      columns: ['window', 'error ratio', 'burn rate'],
    },
    whatIf: {
      label: 'SLO',
      options: ['99.9%', '99%'],
      steps: {
        1: {
          title: 'Burn rate is spending speed',
          body: `<p>An API has a 99% SLO over 30 days, so its error budget is 1% of requests. The <em>burn rate</em> says how fast the errors right now would spend that budget: the error ratio divided by 1%.</p>
<p>A burn rate of 1 spends the budget in exactly 30 days. At 10, 10% of requests failing, it lasts 3 days. At 100, every request failing, it is gone in 7.2 hours. At 14:20 a release starts failing 5% of requests: a burn rate of 5.</p>`,
          code: `awk 'BEGIN { for (b = 1; b <= 100; b *= 10)
  printf "burn rate %3d  error ratio %5.1f%%  budget lasts %5.1f hours\\n", b, b * 1, 720 / b }'
# burn rate   1  error ratio   1.0%  budget lasts 720.0 hours
# burn rate  10  error ratio  10.0%  budget lasts  72.0 hours
# burn rate 100  error ratio 100.0%  budget lasts   7.2 hours`,
          blocks: [prom(), pager(false), ...ratios(5, [5])],
          rows: [w('5 m', '5%', '5', false, 'now')],
        },
        2: {
          title: 'What one alert window costs',
          body: `<p>The share of the budget an alert lets go before it fires is burn rate × window ÷ 30 days. That number says whether the alert is worth a page.</p>
<p>Alert when the 5-minute error ratio is above 1%, and a blip of 2% errors for 5 minutes pages someone, though it cost 2 × 5 ÷ 43,200 minutes, about 0.02% of the budget. Alert on the 30-day ratio instead, and it fires only once the budget is gone. A page should mean a real share of the budget is at stake.</p>`,
          code: `awk 'BEGIN { burn = 2; window = 5; period = 30 * 24 * 60
  printf "%.3f%% of the budget\\n", burn * window / period * 100 }'
# 0.023% of the budget`,
          blocks: [prom(), pager(false), ...ratios(7)],
          rows: [w('5 m', '5%', '5', false, 'blip?')],
        },
        3: {
          title: '14.4 times over one hour',
          body: `<p>Google's SRE workbook suggests paging when the burn rate over the last hour reaches 14.4. An hour at that speed spends 14.4 × 1 ÷ 720 hours = 2% of the 30-day budget, and the whole budget would last about 2 days.</p>
<p>With a 1% budget, a burn rate of 14.4 is an error ratio of 14.4%. At 14:35 the release has failed 5% of requests for 15 minutes, so the 1-hour ratio is 5% × 15 ÷ 60 = 1.25%. That is a burn rate of 1.25: far below.</p>`,
          code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  job:slo_errors_per_request:ratio_rate1h > (14.4 * 0.01)'
# empty: below the threshold (recorded by the rules in step 8)`,
          blocks: [prom(true), pager(false), ...ratios(7), longWin(7, true)],
          rows: [w('1 h', '1.25%', '1.25', false)],
        },
        4: {
          title: 'No page at all',
          body: `<p>The release fails 5% of requests, a burn rate of 5. Even a full hour of it puts the 1-hour ratio at 5%, never at 14.4%, so this alert cannot fire. At 14:40 the ratio reads 5% × 20 ÷ 60 = 1.67%, a burn rate of 1.67, and the pager stays quiet.</p>
<p>That is the intent: at a burn rate of 5 the budget lasts 6 days, time to fix it in working hours. To page within the hour, more than 14.4% of requests must fail. With every request failing, the 1-hour ratio passes 14.4% after 8.6 minutes.</p>`,
          code: `awk 'BEGIN { printf "burn rate %.0f, %.1f minutes at 100%%\\n", 0.05 / 0.01, 0.144 / 1 * 60 }'
# burn rate 5, 8.6 minutes at 100%`,
          blocks: [prom(), pager(false, true), ...ratios(8, [8]), longWin(8)],
          rows: [w('1 h', '1.67%', '1.67', false)],
        },
        5: {
          title: 'Slower burns need longer windows',
          body: `<p>One rule cannot see everything, so the workbook uses three. Page at a burn rate of 14.4 over 1 hour, 2% of the budget. Page at 6 over 6 hours, 5%. Open a ticket at 1 over 3 days, 10%. Its table is for 99.9%, but a share of the budget does not depend on the SLO. With a 1% budget the error ratios are 14.4%, 6% and 1%.</p>
<p>The release stays under all three. Its burn rate of 5 is below 6 and 14.4, and its 20 minutes add 5% × 20 ÷ 4,320 minutes = 0.023% to the 3-day ratio. No rule pages and no ticket opens.</p>`,
          code: `awk 'BEGIN { b = 1 - 0.99; printf "%.1f%% %.1f%% %.1f%%\\n", 14.4 * b * 100, 6 * b * 100, 1 * b * 100 }'
# 14.4% 6.0% 1.0%   the error ratio each rule fires at`,
          blocks: [prom(), pager(false), ...ratios(8), longWin(8)],
          rows: [
            w('1 h', '14.4%', '14.4', false, 'page · 2%'),
            w('6 h', '6%', '6', false, 'page · 5%'),
            w('3 d', '1%', '1', false, 'ticket · 10%'),
          ],
        },
        6: {
          title: 'The incident costs 0.35%',
          body: `<p>At 14:50 the release is rolled back and errors stop. At 15:00 the 1-hour window holds 30 minutes of 5% errors: a ratio of 2.5%, a burn rate of 2.5. The pager never went off.</p>
<p>Those 30 minutes at a burn rate of 5 spent 5 × 30 ÷ 43,200 minutes = 0.35% of the 30-day budget. With a 99.9% SLO the same failure is a burn rate of 50 and costs 3.5%. The errors are the same; the SLO decides whether they are an emergency.</p>`,
          code: `awk 'BEGIN { printf "%.2f%% of the budget\\n", 5 * 30 / 43200 * 100 }'
# 0.35% of the budget`,
          blocks: [prom(), pager(false), ...ratios(12, [11, 12]), longWin(12, true)],
          rows: [w('1 h', '2.5%', '2.5', false)],
        },
        7: {
          title: 'A short window ends a page',
          body: `<p>When this alert does fire, a second, short window ends it soon after the fix: 1/12 of the long one, as the workbook suggests, so 5 minutes for the 1-hour rule. The alert fires only while both ratios are above 14.4%. This is a <em>multiwindow</em> alert.</p>
<p>Had every request failed from 14:20 to 14:50, the 1-hour ratio would stay above 14.4% until about 15:41, 51 minutes after the fix. The 5-minute ratio drops to 0 by 14:55 and ends the page there.</p>`,
          code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  job:slo_errors_per_request:ratio_rate1h > (14.4 * 0.01)
  and job:slo_errors_per_request:ratio_rate5m > (14.4 * 0.01)'
# empty: both ratios are below 14.4%`,
          blocks: [prom(), pager(false), ...ratios(12), longWin(12), shortWin(12, true)],
          rows: [w('1 h', '2.5%', '2.5', false), w('5 m', '0%', '0', false)],
        },
        8: {
          ...recordingRules,
          blocks: [prom(true), pager(false), ...ratios(12), longWin(12), shortWin(12)],
          rows: [w('1 h', '2.5%', '2.5', false, 'recorded'), w('5 m', '0%', '0', false, 'recorded')],
        },
        9: {
          title: 'The whole page rule',
          body: `<p>The page rule joins the two page conditions with <code>or</code>: 1 hour and 5 minutes above 14.4, or 6 hours and 30 minutes above 6. The ticket rule pairs 3 days with 6 hours at a burn rate of 1. Each threshold is the burn rate × 0.01, the 1% budget.</p>
<p>The result pages within minutes for a fast burn, within hours for a slow one, stays quiet for blips that cost little, and stops soon after the fix. Check the file with <code>promtool</code> before loading it.</p>`,
          code: pageRule('0.01'),
          blocks: [prom(), pager(false), ...ratios(12), longWin(12), shortWin(12)],
          rows: [
            w('1 h + 5 m', '14.4%', '14.4', false, 'page · 2%'),
            w('6 h + 30 m', '6%', '6', false, 'page · 5%'),
            w('3 d + 6 h', '1%', '1', false, 'ticket · 10%'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'Burn rate is spending speed',
        body: `<p>An API has a 99.9% SLO over 30 days, so its error budget is 0.1% of requests. The <em>burn rate</em> says how fast the errors right now would spend that budget: the error ratio divided by 0.1%.</p>
<p>A burn rate of 1 spends the budget in exactly 30 days. At 10, 1% of requests failing, it lasts 3 days. At 1,000, every request failing, it is gone in 43 minutes. At 14:20 a release starts failing 5% of requests: a burn rate of 50.</p>`,
        code: `awk 'BEGIN { for (b = 1; b <= 1000; b *= 10)
  printf "burn rate %4d  error ratio %5.1f%%  budget lasts %5.1f hours\\n", b, b * 0.1, 720 / b }'
# burn rate    1  error ratio   0.1%  budget lasts 720.0 hours
# …
# burn rate 1000  error ratio 100.0%  budget lasts   0.7 hours`,
        blocks: [prom(), pager(false), ...ratios(5, [5])],
        rows: [w('5 m', '5%', '50', true, 'now')],
      },
      {
        title: 'What one alert window costs',
        body: `<p>The share of the budget an alert lets go before it fires is burn rate × window ÷ 30 days. That number says whether the alert is worth a page.</p>
<p>Alert when the 5-minute error ratio is above 0.1%, and a blip of 0.2% errors for 5 minutes pages someone, though it cost 2 × 5 ÷ 43,200 minutes, about 0.02% of the budget. Alert on the 30-day ratio instead, and it fires only once the budget is gone. A page should mean a real share of the budget is at stake.</p>`,
        code: `awk 'BEGIN { burn = 2; window = 5; period = 30 * 24 * 60
  printf "%.3f%% of the budget\\n", burn * window / period * 100 }'
# 0.023% of the budget`,
        blocks: [prom(), pager(false), ...ratios(7)],
        rows: [w('5 m', '5%', '50', true, 'blip?')],
      },
      {
        title: '14.4 times over one hour',
        body: `<p>Google's SRE workbook suggests paging when the burn rate over the last hour reaches 14.4. An hour at that speed spends 14.4 × 1 ÷ 720 hours = 2% of the 30-day budget, and the whole budget would last about 2 days.</p>
<p>A burn rate of 14.4 is an error ratio of 1.44%. At 14:35 the release has failed 5% of requests for 15 minutes, so the 1-hour ratio is 5% × 15 ÷ 60 = 1.25%. That is a burn rate of 12.5: not yet.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  job:slo_errors_per_request:ratio_rate1h > (14.4 * 0.001)'
# empty: below the threshold (recorded by the rules in step 8)`,
        blocks: [prom(true), pager(false), ...ratios(7), longWin(7, true)],
        rows: [w('1 h', '1.25%', '12.5', false)],
      },
      {
        title: 'Past 1.44%, the pager goes off',
        body: `<p>The 1-hour ratio passes 1.44% once 17.3 minutes of 5% errors are inside the window: at about 14:37, plus the scrape and evaluation intervals. At 14:40 it reads 1.67%, a burn rate of 16.7, and the pager goes off.</p>
<p>The bigger the failure, the faster the page. With every request failing, the 1-hour ratio passes 1.44% after 52 seconds. A slow leak below a burn rate of 14.4 never triggers this alert at all.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Errors stay at 5% of requests from 14:20. At about what time does the 1-hour burn rate reach 14.4 and page?',
          options: ['14:37', '14:44', '15:20'],
          answer: 0,
          explain:
            'A 1-hour ratio of 1.44% needs 17.3 minutes of 5% errors inside the window, so the page fires at about 14:37, plus the scrape and evaluation intervals.',
        },
        code: `awk 'BEGIN { printf "%.1f minutes at 5%%, %.0f seconds at 100%%\\n", 0.0144/0.05*60, 0.0144/1*3600 }'
# 17.3 minutes at 5%, 52 seconds at 100%`,
        blocks: [prom(), pager(true, true), ...ratios(8, [8]), longWin(8)],
        links: [page],
        rows: [w('1 h', '1.67%', '16.7', true)],
      },
      {
        title: 'Slower burns need longer windows',
        body: `<p>One rule cannot see everything, so the workbook uses three for a 99.9% SLO. Page at a burn rate of 14.4 over 1 hour, 2% of the budget. Page at 6 over 6 hours, 5%. Open a ticket at 1 over 3 days, 10%: no one needs to wake up for that.</p>
<p>Each rule asks for the same thing in a different way: a real share of the budget is going, at a speed that needs a person within that time.</p>`,
        code: `awk 'BEGIN { print 14.4 * 1 / 720, 6 * 6 / 720, 1 * 72 / 720 }'
# 0.02 0.05 0.1   share of the budget each rule lets go`,
        blocks: [prom(), pager(true), ...ratios(8), longWin(8)],
        links: [page],
        rows: [
          w('1 h', '1.44%', '14.4', true, 'page · 2%'),
          w('6 h', '0.6%', '6', true, 'page · 5%'),
          w('3 d', '0.1%', '1', false, 'ticket · 10%'),
        ],
      },
      {
        title: 'The fix does not end it',
        body: `<p>At 14:50 the release is rolled back and errors stop. But the 1-hour window still holds 30 minutes of 5% errors: at 15:00 its ratio is 2.5%, a burn rate of 25. The page keeps firing.</p>
<p>It stays above 1.44% until the errors start leaving the window, about 15:33, 43 minutes after the fix. The workbook calls this the <em>reset time</em>. A page that outlives its problem teaches people to ignore pages.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'At 14:50 the release is rolled back and errors stop. At about what time does the 1-hour page stop firing?',
          options: ['14:55', '15:33', '15:50'],
          answer: 1,
          explain:
            'The page stops once fewer than 17.3 minutes of 5% errors remain inside the 1-hour window: about 15:33, 43 minutes after the fix.',
        },
        code: `awk 'BEGIN { printf "%.1f%%\\n", 0.05 * 30 / 60 * 100 }'
# 2.5%   the 1-hour ratio at 15:00, 10 minutes after the fix`,
        blocks: [prom(), pager(true), ...ratios(12, [11, 12]), longWin(12, true)],
        links: [page],
        rows: [w('1 h', '2.5%', '25', true)],
      },
      {
        title: 'A short window ends it',
        body: `<p>Add a second, short window, 1/12 of the long one as the workbook suggests: 5 minutes for the 1-hour rule. The alert fires only while both ratios are above 1.44%.</p>
<p>During the failure both were, so the page came at the same moment as before. After the rollback the 5-minute ratio drops to 0 by 14:55, and the page ends there, 5 minutes after the fix instead of 43. This is a <em>multiwindow</em> alert.</p>`,
        code: `curl -s localhost:9090/api/v1/query --data-urlencode 'query=
  job:slo_errors_per_request:ratio_rate1h > (14.4 * 0.001)
  and job:slo_errors_per_request:ratio_rate5m > (14.4 * 0.001)'
# empty once the last 5 minutes are clean`,
        blocks: [prom(), pager(false), ...ratios(12), longWin(12), shortWin(12, true)],
        rows: [w('1 h', '2.5%', '25', true), w('5 m', '0%', '0', false)],
      },
      {
        ...recordingRules,
        blocks: [prom(true), pager(false), ...ratios(12), longWin(12), shortWin(12)],
        rows: [w('1 h', '2.5%', '25', true, 'recorded'), w('5 m', '0%', '0', false, 'recorded')],
      },
      {
        title: 'The whole page rule',
        body: `<p>The page rule joins the two page conditions with <code>or</code>: 1 hour and 5 minutes above 14.4, or 6 hours and 30 minutes above 6. The ticket rule pairs 3 days with 6 hours at a burn rate of 1.</p>
<p>The result pages within minutes for a fast burn, within hours for a slow one, stays quiet for blips that cost little, and stops soon after the fix. Check the file with <code>promtool</code> before loading it.</p>`,
        code: pageRule('0.001'),
        blocks: [prom(), pager(false), ...ratios(12), longWin(12), shortWin(12)],
        rows: [
          w('1 h + 5 m', '1.44%', '14.4', false, 'page · 2%'),
          w('6 h + 30 m', '0.6%', '6', false, 'page · 5%'),
          w('3 d + 6 h', '0.1%', '1', false, 'ticket · 10%'),
        ],
      },
    ],
  },
  takeaways: [
    'Burn rate is the error ratio divided by the budget ratio (1 − SLO); at 1 the budget lasts exactly the SLO window.',
    'Budget spent before an alert fires is burn rate × window ÷ SLO period; page only when that is a real share, such as 2%.',
    'For a 99.9% SLO the SRE workbook pages at 14.4× over 1 hour and 6× over 6 hours, and opens a ticket at 1× over 3 days.',
    'A short window, 1/12 of the long one, must also be above the threshold, so the alert ends minutes after the fix.',
    "Record each window's error ratio with recording rules; the alerts compare those series.",
  ],
  further: [
    { label: 'Google SRE workbook: Alerting on SLOs', href: 'https://sre.google/workbook/alerting-on-slos/' },
    {
      label: 'Prometheus: recording rules',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/recording_rules/',
    },
    { label: 'Prometheus: rule naming', href: 'https://prometheus.io/docs/practices/rules/' },
  ],
};
