import type { Situation } from '../types';

export const whatToBuildFirst: Situation = {
  slug: 'what-to-build-first',
  title: 'Two weeks to make a new service observable: what comes first?',
  topic: 'Design',
  level: 'Senior',
  minutes: 8,
  summary: 'A booking service goes live soon, the budget is small, and three people have three different plans.',
  prompt: `<p>A booking service for clinics goes live in three weeks. One developer has two weeks for monitoring, and we may spend 400 euros a month. There are three proposals on the table.</p><p>Which would you choose, or would you do something else? In which order would you build it?</p>`,
  evidence: [
    {
      label: 'What the business needs',
      text: `1. If bookings stop working, we know within 5 minutes.
2. When a patient calls about a failed booking, we can say why.
3. No patient data in the monitoring tools.
4. We may change the monitoring vendor next year.`,
    },
    {
      label: 'What we know',
      text: `Traffic     40 requests/s on average, about 6,000 bookings a day
Calls       clinic calendar, SMS provider, one PostgreSQL database
Price       0.50 euro per GB of logs or traces sent
            Prometheus and Alertmanager already run in the company`,
    },
    {
      label: 'The three proposals',
      text: `A. Log everything   25 debug lines per request, 400 bytes each
B. Trace everything 12 spans per request, 500 bytes each
C. Dashboards first CPU, memory and disk of every machine, with alerts`,
    },
  ],
  hint: 'Work out the monthly price of A and B. Then ask which proposal meets need 1.',
  covers: [
    'None of the three meets need 1: that takes a metric and an alert on failed bookings',
    'A costs about 518 euros a month, over the budget; B about 311, most of it for normal requests',
    'First: request rate, errors and duration, plus a counter of bookings by result',
    'Then: one structured log line per request with a trace id and no patient data',
    'OpenTelemetry for logs and traces, with sampling, keeps the vendor replaceable',
  ],
  answer: `<p>I would start from the needs, not from a tool. Need 1 asks whether bookings work now. None of the three plans answers that.</p><p>First, metrics. Requests, errors and duration for the service, and a counter of bookings by result. They cost almost nothing, because Prometheus already runs. On top, two pages: too many bookings fail, and the monitoring itself is silent. A small test from outside also makes a booking every minute, for quiet nights. That is week one.</p><p>Second, logs for need 2. Not 25 debug lines, which cost 518 euros a month, but one structured line per request: trace id, booking number, result, reason, duration. At 800 bytes that is about 41 euros. Need 3 is a review of the field list: ids, never names.</p><p>Third, traces with OpenTelemetry's automatic instrumentation, since we depend on a calendar and an SMS provider. I would keep 10%, about 31 euros. OpenTelemetry also covers need 4: we change an exporter, not the code.</p><p>Machine dashboards come last, and without pages. A busy CPU is a cause, not something a patient feels.</p><p>What I give up: most requests have no trace, and debug detail must be switched on when needed. Before launch I would break a booking on purpose, and see if the page arrives.</p>`,
  proof: {
    intro: 'The price of each plan for 30 days, and the first alert to write.',
    code: `awk 'BEGIN {
  gb = 40 * 86400 * 30 / 1e9 * 0.5     # euros per byte per request
  printf "A %.0f  B %.0f  one line %.0f  10%% traces %.0f\\n",
    gb * 25 * 400, gb * 12 * 500, gb * 800, gb * 12 * 500 * 0.1 }'
# A 518  B 311  one line 41  10% traces 31

cat > booking-rules.yml <<'EOF'
groups:
  - name: booking
    rules:
      - alert: BookingsFailing
        expr: |
          sum(rate(bookings_total{result="error"}[5m]))
            / sum(rate(bookings_total[5m])) > 0.2
          and sum(increase(bookings_total{result="error"}[5m])) > 3
        for: 1m
        labels: { severity: page }
EOF
promtool check rules booking-rules.yml`,
  },
  weak: {
    says: '"All three pillars from day one: metrics, logs and traces for everything."',
    why: 'It sounds complete, but A and B together cost about 830 euros, twice the budget, and two weeks are not enough. It also says nothing about who gets woken up for what, which is need 1.',
  },
  followUps: [
    {
      q: 'Why the "more than 3" in the alert?',
      a: 'At night there may be two bookings in five minutes. One error would be 50%, and it would page. The rule asks for a share and a minimum number, so a single failure stays a log line. The price: on a quiet night this rule can miss a real outage, and the test from outside has to catch it.',
    },
    {
      q: 'The booking page is broken, and no request reaches the service. Does the alert fire?',
      a: 'This one does not: with no bookings there are no failures. The test from outside does. It opens the page like a patient, books in a test clinic, and pages when it fails twice in a row.',
    },
    {
      q: 'Which objective would you set for the first month?',
      a: 'None that is binding. I would measure for a month, then agree on a number with the clinics, such as 99.5% of bookings succeed. An objective chosen before there is data is usually a guess.',
    },
  ],
  lessons: ['red-use', 'three-signals', 'opentelemetry', 'watching-the-watcher'],
  sources: [
    {
      label: 'Prometheus: instrumentation practices',
      href: 'https://prometheus.io/docs/practices/instrumentation/#online-serving-systems',
    },
    {
      label: 'Google SRE book: the four golden signals',
      href: 'https://sre.google/sre-book/monitoring-distributed-systems/',
    },
    {
      label: 'OpenTelemetry: handling sensitive data',
      href: 'https://opentelemetry.io/docs/security/handling-sensitive-data/',
    },
  ],
};
