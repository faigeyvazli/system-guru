import type { Situation } from '../types';

export const fasterButSameP99: Situation = {
  slug: 'faster-but-same-p99',
  title: 'We made it faster, and the p99 did not move',
  topic: 'Histograms',
  level: 'Mid',
  minutes: 6,
  summary: 'After a big improvement to report exports, the latency graph is the same flat line as before.',
  prompt: `<p>Our report export was slow, so a developer spent two weeks on it. Customers say it is much better. But the p99 graph shows exactly 10 seconds before the release and exactly 10 seconds after it.</p><p>The manager asks if the two weeks were wasted. What do you answer, and what do you change?</p>`,
  evidence: [
    {
      label: 'One hour of exports before and after, at the same traffic',
      text: `le          before     after
0.5            200       240
1              420       480
2.5            700       760
5              820       890
10             900       970
+Inf         1,000     1,000

_sum       6,100 s   2,800 s`,
    },
    {
      label: 'The panel, and what it shows',
      text: `histogram_quantile(0.99, sum by (le) (
  rate(export_duration_seconds_bucket[1h])))

before   10
after    10`,
    },
  ],
  hint: 'Work out which request is the 99th in a hundred, and which row it falls in.',
  covers: [
    'p99 is request 990 of 1,000, and both times it lies above the last finite bound, 10 s',
    '<code>histogram_quantile</code> cannot guess inside <code>+Inf</code>, so it returns 10, the highest bound it knows',
    'So the graph means "10 seconds or more", not "10 seconds"',
    'The release did help: exports over 10 s fell from 100 to 30, and the mean from 6.1 s to 2.8 s',
    'Fix: bucket bounds that cover the real range, or a native histogram',
  ],
  answer: `<p>The work was not wasted. The graph cannot show it.</p><p>A histogram counts requests in <em>buckets</em>, each with an upper bound. Our highest bound is 10 seconds, and everything slower lands in the last bucket, <code>+Inf</code>. The p99 of 1,000 exports is number 990. Before the release 900 were under 10 seconds, afterwards 970, so both times number 990 is in that last bucket. It has no upper end to estimate from, so Prometheus returns the highest bound it has: 10. The line really means "10 seconds or more".</p><p>The other numbers do show the change. Exports over 10 seconds fell from 100 to 30, and the average from 6.1 to 2.8 seconds.</p><p>I would add bounds where exports really are, such as 20, 30, 60 and 120 seconds, and one exactly at our target. These bounds are probably the default of the client library, made for web requests, not for reports. Each new bound is one more series per label set, which is cheap here.</p><p>The old data stays as it is, so we cannot compute the true p99 of last month. For the manager I would show the share of exports over 10 seconds: 10% before, 3% now.</p>`,
  proof: {
    intro: 'The share above the last bound shows the improvement, and warns you when a p99 cannot be trusted.',
    code: `promtool query instant http://localhost:9090 '
  1 - sum(rate(export_duration_seconds_bucket{le="10"}[1h]))
    / sum(rate(export_duration_seconds_count[1h]))'
# 0.1 before, 0.03 after
# above 0.01, the p99 on the dashboard is only a lower limit`,
  },
  weak: {
    says: '"The p99 is 10 seconds, so there must be a 10-second timeout somewhere."',
    why: 'It is a good thought, because a flat line often is a limit. But with such a timeout the sum before the release could be at most about 3,400 seconds, and it is 6,100. Some exports ran far longer; the limit is in the measurement.',
  },
  followUps: [
    {
      q: 'What happens while old and new versions run together, with different buckets?',
      a: 'The sum per bound mixes them. A new bound counts only the new instances, so the counts can fall as the bound grows, and percentiles are wrong for a while. I would roll out quickly and mark the moment on the graph.',
    },
    {
      q: 'What would a native histogram change?',
      a: 'It chooses its buckets itself, so there is no last bound to run into, and it is one series instead of one per bucket. It is stable since Prometheus 3.8, but scraping it must be switched on and the client library must support it.',
    },
    {
      q: 'How do you choose bounds for a new service?',
      a: 'Put one bound exactly at the target, a few around it, and the highest above the longest time a caller waits. Then check after a week that almost nothing is in the last bucket.',
    },
  ],
  lessons: ['histograms', 'native-histograms', 'averages-hide'],
  sources: [
    {
      label: 'Prometheus: histogram_quantile()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile',
    },
    {
      label: 'Prometheus: errors of quantile estimation',
      href: 'https://prometheus.io/docs/practices/histograms/#errors-of-quantile-estimation',
    },
    { label: 'Prometheus: native histograms', href: 'https://prometheus.io/docs/specs/native_histograms/' },
  ],
};
