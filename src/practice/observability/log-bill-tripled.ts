import type { Situation } from '../types';

export const logBillTripled: Situation = {
  slug: 'log-bill-tripled',
  title: 'The log bill almost tripled in a month',
  topic: 'Log volume',
  level: 'Mid',
  minutes: 6,
  summary: 'Traffic grew by 6%, the bill by 190%, and someone proposes to keep logs for a shorter time.',
  prompt: `<p>Our log provider charges for each GB we send. In December we send almost three times as much as in November, and traffic grew by only 6%.</p><p>The CTO suggests cutting retention, the time we keep logs, from 30 days to 10. Before you answer, you measure. What do you find, and what do you propose?</p>`,
  evidence: [
    {
      label: 'Volume per service and level',
      text: `service    level   Nov GB/day   Dec GB/day   lines/s   bytes/line
checkout   INFO            38           40       926          500
payments   INFO            30           32       741          500
payments   DEBUG            0          170       984        2,000
search     INFO            51           54     1,250          500
stock      WARN             1           52     3,010          200
total                     120          348`,
    },
    {
      label: 'One line from each of the two new rows',
      text: `level=DEBUG service=payments msg="provider response"
  body="{\\"card_holder\\":\\"…\\",\\"address\\":\\"…\\", …}"

level=WARN service=stock msg="cache connection refused, retrying"`,
    },
  ],
  hint: 'Subtract November from December for each row. Then read the two example lines as a security person would.',
  covers: [
    'Two rows explain 221 of the 228 extra GB: payments <code>DEBUG</code> and stock <code>WARN</code>',
    'Payments runs with debug logging in production: switch it back to <code>info</code>',
    'Stock repeats one warning 3,000 times a second: fix the connection, and log repeats once with a count',
    'The provider charges per GB sent, so shorter retention does not lower that part of the bill',
    'The debug lines hold personal data, so this is also a privacy incident',
  ],
  answer: `<p>I would not cut retention. We pay for what we send, so the bill would stay, and we would lose 20 days of history.</p><p>The table shows where it comes from. We send 228 GB a day more, and two rows make up 221 of that. Payments writes 170 GB of <code>DEBUG</code> lines, which did not exist in November. Someone probably switched debug on during an incident and forgot it. Stock writes the same warning about 3,000 times a second, because its cache connection is refused and it retries without a pause. The rest is normal growth.</p><p>So today I set payments back to <code>info</code>, and find out why stock cannot reach its cache. That warning is a real fault that nobody noticed in the noise. We are then back near 127 GB a day.</p><p>One thing is more urgent than money. The debug lines contain names and addresses from the payment provider. I would tell the security team now, and have those lines deleted at the provider.</p><p>For good: a debug level that expires by itself, retries that wait longer each time, repeated lines written once with a count, and an alert on daily volume per service.</p>`,
  proof: {
    intro: 'Volume per service and level, here for a store that speaks LogQL, such as Grafana Loki.',
    code: `# lines per second x bytes per line x seconds in a day
echo $((984 * 2000 * 86400)) $((3010 * 200 * 86400))
# 170035200000 52012800000

curl -sG http://localhost:3100/loki/api/v1/query \\
  --data-urlencode 'query=topk(5, sum by (service, level) (
    bytes_over_time({env="prod"}[1d])))' | jq '.data.result'`,
  },
  weak: {
    says: '"I would sample the logs: keep one line in three."',
    why: 'The bill goes back to normal, but you lose two of every three useful lines to pay for noise. Two causes make up almost all of the growth, and both should not be written at all.',
  },
  followUps: [
    {
      q: 'Finance now wants half of the November volume. What next?',
      a: 'What is left is INFO. I would keep every warning and error, and half of the normal requests or fewer. The choice goes by trace id, so that a request keeps all its lines or none. Counts must come from metrics then, not from logs.',
    },
    {
      q: 'How do you turn debug on safely during an incident?',
      a: 'For one service or one instance, with an end time, through a setting that needs no deploy. Bodies and personal fields are masked in the code, so that no level can print them.',
    },
    {
      q: 'When does shorter retention save money?',
      a: 'When you pay for storage, for example with your own disks. Then keep a few days in the fast store and move older logs to cheap storage, if a rule says you must keep them.',
    },
  ],
  lessons: ['log-volume', 'structured-logs', 'log-indexing'],
  sources: [
    { label: 'Grafana Loki: metric queries', href: 'https://grafana.com/docs/loki/latest/query/metric_queries/' },
    {
      label: 'Grafana Loki: label best practices',
      href: 'https://grafana.com/docs/loki/latest/get-started/labels/bp-labels/',
    },
    {
      label: 'OpenTelemetry: handling sensitive data',
      href: 'https://opentelemetry.io/docs/security/handling-sensitive-data/',
    },
  ],
};
