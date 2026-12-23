import type { Situation } from '../types';

export const dashboardSaysFine: Situation = {
  slug: 'dashboard-says-fine',
  title: 'The dashboard is green, and customers say the shop is slow',
  topic: 'Latency',
  level: 'Mid',
  minutes: 6,
  summary: 'Response time is well under its target, while support gets a complaint every few minutes.',
  prompt: `<p>Support says checkout is "terribly slow" for some customers. Our main dashboard has one latency panel, the average response time of the shop. It reads 0.27 seconds, and the target is 0.5.</p><p>The team wants to answer that the problem is on the customer's side. You pull these numbers from the same metric. What do you tell the team?</p>`,
  evidence: [
    {
      label: 'Last 5 minutes: requests that took this long or less',
      text: `le        requests
0.1          9,000
0.25        11,640
0.5         11,640
1           11,640
2.5         11,640
5           11,700
10          12,000
+Inf        12,000

sum of all durations: 3,276 seconds`,
    },
    {
      label: 'The same 5 minutes, by route',
      text: `route       requests   longer than 2.5 s
/cart          7,200                   0
/address       3,600                   0
/pay           1,200                 360`,
    },
  ],
  hint: 'The buckets are cumulative. Subtract neighbours, and see where nothing happened.',
  covers: [
    'The average is correct: 3,276 seconds over 12,000 requests. It describes no real request',
    'There are two groups: 11,640 requests under 0.25 s, and 360 over 2.5 s',
    'Those 360 are 3% of all requests, but 30% of the payments',
    'p99 shows it, at about 8 s; p95 is still 0.24 s and does not',
    'Show percentiles per route, and alert on the route customers wait for',
  ],
  answer: `<p>The customers are right. The average is computed correctly, 3,276 seconds divided by 12,000 requests, but nobody had that experience.</p><p>The buckets show two groups. 11,640 requests finished within 0.25 seconds. Then nothing until 2.5 seconds, and 360 requests took longer than that. 300 of them took between 5 and 10 seconds. That is 3% of the traffic, so the fast ones hide it.</p><p>A <em>percentile</em> shows it better. p99 is the time that 99% of requests stay under, and here it is about 8 seconds. But p95 is 0.24 seconds, so even that would look fine.</p><p>The split by route matters most. All 360 are on <code>/pay</code>, where they are 30% of the requests. Almost one payment in three is slow, on the page that earns the money. I would look there next: a slow payment provider, or a lock. A trace of one slow request should tell us which.</p><p>Then I would change the panel to p50 and p99 per route, and alert on the share of slow payments. The cost is more series, one set of buckets per route, which is fine for a handful of known routes.</p>`,
  proof: {
    intro: 'The p99 per route, and the share of payments slower than 2.5 seconds.',
    code: `promtool query instant http://localhost:9090 '
  histogram_quantile(0.99, sum by (route, le) (
    rate(http_request_duration_seconds_bucket[5m])))'

promtool query instant http://localhost:9090 '
  1 - sum(rate(http_request_duration_seconds_bucket{route="/pay",le="2.5"}[5m]))
    / sum(rate(http_request_duration_seconds_count{route="/pay"}[5m]))'
# about 0.3`,
  },
  weak: {
    says: '"I would replace the average with p95."',
    why: 'Here p95 is 0.24 seconds, so the new panel would be green too. The slow requests are 3% of all traffic. The view by route finds them; the choice of percentile alone may not.',
  },
  followUps: [
    {
      q: 'Three instances each report a p99. Can you average them for the panel?',
      a: 'No. A percentile does not say how many requests are behind it, so the average means nothing. Add the buckets of all instances first, with <code>sum by (le)</code>, and compute the percentile from the sum.',
    },
    {
      q: 'How exact is the 8 seconds?',
      a: 'Not very. The buckets only say that 300 requests took between 5 and 10 seconds, and <code>histogram_quantile</code> assumes they are spread evenly. Bounds closer to the times we care about would make it sharper.',
    },
    {
      q: 'Why alert on a share of slow requests instead of p99?',
      a: 'The share answers a clear question, how many customers waited too long, and it is exact if a bucket bound sits at the target. It also fits an objective such as "99% of payments within 2.5 seconds".',
    },
  ],
  lessons: ['averages-hide', 'histograms', 'aggregating-percentiles'],
  sources: [
    { label: 'Prometheus: histograms and summaries', href: 'https://prometheus.io/docs/practices/histograms/' },
    {
      label: 'Prometheus: histogram_quantile()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile',
    },
    {
      label: 'Google SRE book: monitoring distributed systems',
      href: 'https://sre.google/sre-book/monitoring-distributed-systems/',
    },
  ],
};
