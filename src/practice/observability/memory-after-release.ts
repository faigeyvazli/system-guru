import type { Situation } from '../types';

export const memoryAfterRelease: Situation = {
  slug: 'memory-after-release',
  title: 'Prometheus is killed for memory every few hours',
  topic: 'Cardinality',
  level: 'Mid',
  minutes: 5,
  summary: 'Since a release of the checkout service, Prometheus runs out of memory, and a bigger machine did not last.',
  prompt: `<p>Our Prometheus ran for a year on 8 GB. Checkout shipped a release on Tuesday, and since then the kernel kills Prometheus every few hours. We moved it to 32 GB, and that lasted one day. Traffic is the same as last week.</p><p>The checkout team says they "only improved the metrics a little". This is the TSDB status page. What do you see, and what do you do today?</p>`,
  evidence: [
    {
      label: 'Prometheus web UI, TSDB status, top rows only',
      text: `TSDB Head Status
Number of Series   2,308,412        (last Monday: 291,870)

Top 10 series count by metric names
checkout_request_duration_seconds_bucket   1,728,000
checkout_request_duration_seconds_count      144,000
checkout_request_duration_seconds_sum        144,000
http_requests_total                            3,120

Top 10 label names with value count
customer_id      48,000
__name__          1,104
instance            212
le                   58`,
    },
  ],
  hint: 'Read the second list for the metric that grew, then the third list for the reason.',
  covers: [
    'Memory follows the number of series, not the number of requests',
    'The new <code>customer_id</code> label has 48,000 values, and each one creates its own series',
    'The metric is a histogram, so every combination costs 14 series: 12 buckets, the sum and the count',
    'Now: roll back, or drop that metric at scrape time with <code>metric_relabel_configs</code>',
    'For good: no unbounded labels, a <code>sample_limit</code> per job, and an alert on the series count',
  ],
  answer: `<p>Prometheus holds every active series in memory, and a <em>series</em> is one metric with one set of label values. We went from 292,000 series to 2.3 million, about eight times more, with the same traffic.</p><p>Almost all new ones belong to one checkout metric, and the label list says why: <code>customer_id</code> has 48,000 values. The number of series behind a metric is its <em>cardinality</em>. Here 144,000 combinations of customer and other labels exist, and each costs 14 series, because a histogram keeps 12 buckets, a sum and a count. That is the 2 million. Every new customer adds more, so no machine is big enough for long.</p><p>Today I would ask checkout to roll back. If that takes hours, I would drop this metric with a relabel rule. We lose checkout latency for a while, but we get monitoring back for everyone else.</p><p>For good, the customer id moves to a log line or a span, where the detail of one request belongs. I would set a <code>sample_limit</code> on every job. It is blunt: above the limit the whole scrape fails, but only for the team that caused it. And I would alert when the series count jumps.</p>`,
  proof: {
    intro: 'Stop storing the metric now, then watch who brings the most series.',
    code: `# prometheus.yml, in the checkout job:
#   sample_limit: 20000
#   metric_relabel_configs:
#     - source_labels: [__name__]
#       regex: checkout_request_duration_seconds_.*
#       action: drop
promtool check config prometheus.yml

# series per job: run it before and after every release
promtool query instant http://localhost:9090 \\
  'topk(5, count by (job) ({__name__=~".+"}))'`,
  },
  weak: {
    says: '"I would give it more memory," or "I would shorten the retention."',
    why: 'More memory was tried and lasted a day, because the number of customers keeps growing. Retention decides how long blocks stay on disk; the newest hours are in memory whatever it is set to.',
  },
  followUps: [
    {
      q: 'Why not remove only the label, with labeldrop?',
      a: 'Then thousands of lines in one scrape would share the same name, labels and time. Prometheus does not add them up; it keeps one value, so the metric is wrong. For a counter or histogram split this way, drop the metric or fix the app.',
    },
    {
      q: 'You dropped the metric, but memory stays high. Why?',
      a: 'The old series are still in the head, the in-memory part that covers the newest hours. They leave as Prometheus writes its two-hour blocks. A restart does not clear them, because it replays the write-ahead log and loads them again.',
    },
    {
      q: 'Would a native histogram solve this?',
      a: 'It would shrink it, not solve it. A native histogram is one series per combination instead of 14, so 144,000 instead of 2 million. The label would still grow with every new customer.',
    },
  ],
  lessons: ['cardinality', 'prometheus-tsdb', 'histograms'],
  sources: [
    {
      label: 'Prometheus: do not overuse labels',
      href: 'https://prometheus.io/docs/practices/instrumentation/#do-not-overuse-labels',
    },
    { label: 'Prometheus: storage', href: 'https://prometheus.io/docs/prometheus/latest/storage/' },
    {
      label: 'Prometheus: scrape_config',
      href: 'https://prometheus.io/docs/prometheus/latest/configuration/configuration/#scrape_config',
    },
  ],
};
