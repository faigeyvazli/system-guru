import type { Situation } from '../types';

export const trafficSpikeAtDeploy: Situation = {
  slug: 'traffic-spike-at-deploy',
  title: 'Every deploy shows 30,000 requests a second that never happened',
  topic: 'PromQL',
  level: 'Senior',
  minutes: 7,
  summary: 'The traffic graph jumps to 160 times the normal value at each release, and the load balancer sees nothing.',
  prompt: `<p>Our API gets a steady 200 requests a second. At every deploy the traffic graph jumps to more than 30,000, falls back, jumps again a little lower, and so on. The load balancer shows 200 the whole time.</p><p>One colleague suspects retries from clients, another a bug in Prometheus. A deploy restarts the four servers one after the other, ten minutes apart. What is going on?</p>`,
  evidence: [
    {
      label: 'The rule behind the graph, and the query',
      text: `- record: job:http_requests:sum
  expr: sum by (job) (http_requests_total)

# dashboard panel
rate(job:http_requests:sum[5m])`,
    },
    {
      label: 'Counters around the first restart, scraped every 15 s',
      text: `time       app-1       app-2       app-3       app-4   recorded sum
14:00:00   3,000,000   3,000,000   3,000,000   3,000,000   12,000,000
14:00:15         500   3,000,750   3,000,750   3,000,750    9,002,750
14:00:30       1,250   3,001,500   3,001,500   3,001,500    9,005,750`,
    },
    {
      label: 'Peaks on the dashboard',
      text: `14:01  31,800        14:11  21,600
14:21  11,300        14:31     830`,
    },
  ],
  hint: 'What does rate() do when a value goes down? Apply it to the last column.',
  covers: [
    '<code>rate()</code> treats any drop as a restart from zero, and adds back the value before the drop',
    'That is right for one counter, and wrong for a sum: only app-1 restarted, not all four',
    '12,000,000 is added back, so about 9 million requests appear that never happened',
    'The peaks shrink because the sum is smaller at each restart',
    'Fix: take the rate of each counter first, then sum the rates',
  ],
  answer: `<p>No client sent those requests. The query creates them, because it sums before it takes the rate.</p><p>A <em>counter</em> only goes up, and starts again at zero when its process restarts. So <code>rate()</code> reads every drop as a restart, and adds the value from before the drop. For app-1 alone that is right: 3 million, then 500.</p><p>But our rule stores the sum of four counters. When app-1 restarts, the sum falls from 12 million to 9 million. <code>rate()</code> sees a drop, assumes everything restarted at zero, and counts the remaining 9 million as new requests. Over five minutes that is about 30,000 a second. At the next restart only 6 million remain, so the peak is lower, and at the fourth almost nothing is left. That matches the four peaks.</p><p>The fix is the order: <code>sum(rate(...))</code>, never <code>rate(sum(...))</code>. I would record that under a new name, so that old and new data do not mix, move the dashboards and alerts to it, and delete the old rule. The old history stays wrong.</p><p>Then I would search all our rules for the same mistake, because an autoscaler or an alert that uses such a number acts on traffic that does not exist.</p>`,
  proof: {
    intro: 'Record the rate, not the sum, and find other rules that store a raw sum of counters.',
    code: `cat > traffic-rules.yml <<'EOF'
groups:
  - name: traffic
    rules:
      - record: job:http_requests:rate5m
        expr: sum by (job) (rate(http_requests_total[5m]))
EOF
promtool check rules traffic-rules.yml

# other recording rules that sum a counter without a rate
curl -s 'localhost:9090/api/v1/rules?type=record' |
  jq -r '.data.groups[].rules[] | "\\(.name)  \\(.query)"' |
  grep '_total' | grep -vE 'rate\\(|increase\\('`,
  },
  weak: {
    says: '"I would use a longer range, such as 30 minutes, to smooth it."',
    why: 'The false requests are still counted, only spread out. The first restart alone would show about 5,000 a second for half an hour, instead of 30,000 for five minutes, and the next ones add to it. It looks calmer and is wrong for longer.',
  },
  followUps: [
    {
      q: 'Could the same graph jump on a day without a deploy?',
      a: 'Yes. If one scrape of one server fails, its counter is missing from the sum for a moment. The sum drops by 3 million and comes back, and <code>rate()</code> counts both the drop and the return.',
    },
    {
      q: 'Can you repair the old history?',
      a: 'For as long as the raw counters are still stored. <code>promtool tsdb create-blocks-from rules</code> evaluates a rule over past data and writes the result as blocks. I would do it only if someone needs the old graphs.',
    },
    {
      q: 'What can rate() still not see, even when you use it correctly?',
      a: 'Requests counted after the last scrape before a restart are lost with the process. And if a new process passes the old value before the next scrape, there is no drop to see. Both errors are usually small.',
    },
  ],
  lessons: ['rate-and-resets', 'recording-rules', 'counters-gauges'],
  sources: [
    { label: 'Prometheus: rate()', href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#rate' },
    { label: 'Prometheus: recording rule practices', href: 'https://prometheus.io/docs/practices/rules/' },
    {
      label: 'Prometheus: backfilling for recording rules',
      href: 'https://prometheus.io/docs/prometheus/latest/storage/#backfilling-for-recording-rules',
    },
  ],
};
