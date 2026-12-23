import type { Situation } from '../types';

export const budgetGoneQuietly: Situation = {
  slug: 'budget-gone-quietly',
  title: 'The error budget is gone, and nobody was paged',
  topic: 'SLO',
  level: 'Senior',
  minutes: 7,
  summary: 'The monthly report shows a missed reliability goal, although no alert fired and no outage happened.',
  prompt: `<p>Our API promises that 99.9% of requests succeed over 30 days. There was no outage this month, and nobody was paged. Yet this morning, 23 December, the report says that nothing of the allowed failures is left.</p><p>These are our two alerts and the daily numbers. Did the alerts fail? What would you change?</p>`,
  evidence: [
    {
      label: 'The page rules (each also needs its short window)',
      text: `error ratio over 1h > 14.4 * 0.001    # and over 5m
error ratio over 6h > 6 * 0.001       # and over 30m`,
    },
    {
      label: 'Last 30 days, 2,000,000 requests a day',
      text: `days               failed per day   error ratio
23 Nov - 10 Dec                 0         0.00%
11 Dec - 22 Dec             5,000         0.25%

11 Dec 00:00  release 4.12`,
    },
    {
      label: 'Failed requests on 22 December, by route',
      text: `route            requests   failed
POST /refund        8,000    5,000
all others      1,992,000        0`,
    },
  ],
  hint: 'Turn each rule into a percentage, and compare it with 0.25%. Then do the sum for 12 days.',
  covers: [
    'The budget is 0.1% of 60 million requests, so 60,000 failures; 12 days at 5,000 use all of it',
    'The errors burn the budget 2.5 times too fast; the rules page at 14.4 and 6 times',
    'The rules work as designed: the third one, for slow burns, is missing',
    'Add a ticket at burn rate 1 over 3 days: it would have opened on 12 December',
    'For refunds this is an outage, 62.5% fail; the total hides it, so give refunds their own objective',
  ],
  answer: `<p>The alerts did what they were built for. They look for fast failures, and this was a slow one.</p><p>The <em>error budget</em> is the share of requests that may fail, here 0.1%. In 30 days that is 60,000 of our 60 million. Since release 4.12 we lose 5,000 a day, so after 12 days it is gone.</p><p>The <em>burn rate</em> says how fast we spend it: 0.25% divided by 0.1% is 2.5. Our rules page above 14.4 and above 6, so they stay silent. That is right for a page, because nobody must get up at night for this. But someone should hear about it in working hours.</p><p>So I would add the third rule from Google's SRE workbook: a ticket when the 3-day error ratio is above the budget rate, burn rate 1. It would have opened about 29 hours after the release, with 10% of the budget spent.</p><p>The last table worries me more. All failures are refunds, and 62.5% of refunds fail. For those customers it is an outage, hidden behind 2 million other requests. I would roll back or fix refunds today, and give refunds an objective of their own. The price is more rules to maintain, so I would do it only for the few journeys that matter most.</p>`,
  proof: {
    intro: 'The missing rule. It opens a ticket and does not page.',
    code: `cat > slow-burn.yml <<'EOF'
groups:
  - name: slo-slow-burn
    rules:
      - alert: ErrorBudgetSlowBurn
        expr: |   # the ratios come from recording rules
          job:slo_errors_per_request:ratio_rate3d{job="api"} > (1 * 0.001)
          and
          job:slo_errors_per_request:ratio_rate6h{job="api"} > (1 * 0.001)
        labels:
          severity: ticket
EOF
promtool check rules slow-burn.yml

awk 'BEGIN { print 5000 * 12, 0.001 / 0.0025 * 72 }'
# 60000 28.8   failures in 12 days, hours until the ticket`,
  },
  weak: {
    says: '"I would lower the page threshold to 0.2%."',
    why: 'It would catch this case. But two minutes in which 6% of requests fail would also wake someone, for 0.3% of the budget. A slow problem needs a long window and a ticket, not a more sensitive pager.',
  },
  followUps: [
    {
      q: 'The bug is fixed today. When is the budget back?',
      a: 'Slowly. The window covers the last 30 days, and the first bad day, 11 December, starts to leave it only on 10 January. From then on about 8% of the budget returns each day, for 12 days.',
    },
    {
      q: 'Would you stop releases now?',
      a: 'I would follow the policy the team agreed on before. A common one: with no budget left, only fixes go out until the window recovers. If there is no such policy, this is the week to write one.',
    },
    {
      q: 'Refunds are only 8,000 a day. Does burn-rate alerting work there?',
      a: 'Yes, with care. At 99.9% only 8 may fail in a day, so a few errors in a quiet hour would page. I would choose a lower objective such as 99%, or ask for a minimum number of failures in the rule.',
    },
  ],
  lessons: ['burn-rate-alerts', 'slos', 'alerting-rules'],
  sources: [
    { label: 'Google SRE workbook: alerting on SLOs', href: 'https://sre.google/workbook/alerting-on-slos/' },
    { label: 'Google SRE workbook: implementing SLOs', href: 'https://sre.google/workbook/implementing-slos/' },
    { label: 'Prometheus: alerting practices', href: 'https://prometheus.io/docs/practices/alerting/' },
  ],
};
