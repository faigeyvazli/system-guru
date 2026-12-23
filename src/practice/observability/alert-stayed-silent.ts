import type { Situation } from '../types';

export const alertStayedSilent: Situation = {
  slug: 'alert-stayed-silent',
  title: 'Payments was down for 50 minutes, and no alert fired',
  topic: 'Alerting',
  level: 'Mid',
  minutes: 6,
  summary: 'There is an alert for exactly this failure, its rule is valid, and it stayed inactive all night.',
  prompt: `<p>Both payments pods crashed at 01:40 and were down until 02:30. A customer told us. We have an alert for exactly this, it has worked before, and <code>promtool check rules</code> finds no error.</p><p>Prometheus and Alertmanager ran all night, and other alerts arrived. It is 09:00 now. Why was this one silent, and how do you make sure it does not happen again?</p>`,
  evidence: [
    {
      label: 'The rule, and queries at 09:00 (one scrape every 15 s)',
      text: `- alert: PaymentsDown
  expr: up{job="payments"} == 0
  for: 2m

up{job="payments"}
  (empty)

min_over_time(up{job="payments"}[24h])
  {instance="10.4.1.12:8080", job="payments"}   1
  {instance="10.4.2.31:8080", job="payments"}   1

count_over_time(up{job="payments"}[24h])
  {instance="10.4.1.12:8080", job="payments"}   3160
  {instance="10.4.2.31:8080", job="payments"}   3160`,
    },
    {
      label: 'How Prometheus finds the pods, and the pods now (names shortened)',
      text: `- job_name: payments
  kubernetes_sd_configs: [{ role: pod }]
  relabel_configs:
    - source_labels: [__meta_kubernetes_pod_label_app]
      regex: payments
      action: keep

$ kubectl get pods -L app
NAME                READY  STATUS   RESTARTS         AGE  APP
payments-api-4kq2n  1/1    Running  14 (6h30m ago)   10h  payments-api
payments-api-x7wzp  1/1    Running  14 (6h30m ago)   10h  payments-api`,
    },
  ],
  hint: 'A full day would be 5,760 samples per pod. When did the samples stop?',
  covers: [
    '<code>up</code> was never 0: it has no samples at all since about 22:10',
    'A deploy changed the pod label from <code>payments</code> to <code>payments-api</code>, so discovery dropped the pods',
    'A comparison only filters series that exist, so with no series the alert has nothing to fire on',
    'Fix the discovery rule, and add an alert with <code>absent()</code>',
    'Better: also alert on failed payments as the caller sees them, whatever happens to the target',
  ],
  answer: `<p>The alert waits for <code>up</code> to be 0, and it never was. <code>up</code> is a series Prometheus writes for each target it scrapes: 1 if the scrape worked, 0 if not. The minimum over the day is 1, and each pod has 3,160 samples instead of 5,760. At one every 15 seconds that is 13 hours and 10 minutes, so they stop at about 22:10, long before the crash.</p><p>The pods are 10 hours old, from a deploy that changed their label to <code>payments-api</code>. The scrape config keeps only <code>payments</code>, so Prometheus stopped looking at them. No target means no <code>up</code>, not an <code>up</code> of 0. The comparison returned nothing, and nothing is what a healthy service looks like too.</p><p>Now I would correct the label in the config and check that both pods are back. Then I would add a rule with <code>absent()</code>, which returns 1 when no such series exists.</p><p>For good, I want an alert on the symptom: the share of failed payments, measured in the service that calls them. It works even when we lose sight of payments. The price is some overlap, two alerts for one crash, which Alertmanager can group.</p>`,
  proof: {
    intro: 'Two rules together: a target that fails, and a target that is gone.',
    code: `cat > payments-rules.yml <<'EOF'
groups:
  - name: payments
    rules:
      - alert: PaymentsDown
        expr: up{job="payments"} == 0
        for: 2m
      - alert: PaymentsNotMonitored
        expr: absent(up{job="payments"})
        for: 5m
EOF
promtool check rules payments-rules.yml`,
  },
  weak: {
    says: '"The <code>for: 2m</code> is too long, I would remove it."',
    why: 'The service was down for 50 minutes, so two minutes changed nothing. The alert never even became pending, because the expression returned no series.',
  },
  followUps: [
    {
      q: 'One of the two pods disappears from discovery. Does absent() notice?',
      a: 'No. It returns something only when no series matches at all. I would compare the number of targets with the number expected, for example <code>count(up{job="payments"}) &lt; 2</code>, or with the replica count from Kubernetes metrics.',
    },
    {
      q: 'And if Prometheus itself had been down?',
      a: "Then no rule runs, so nothing inside it can tell you. A rule that always fires sends a signal through Alertmanager to an outside service, and that service pages when the signal stops. This is called a dead man's switch.",
    },
    {
      q: 'How would you have caught this before the crash?',
      a: 'Test the alert: scale payments to zero in staging after such a change, and see if the page arrives. <code>promtool test rules</code> checks a rule against made-up series, including the case with no series.',
    },
  ],
  lessons: ['watching-the-watcher', 'scraping', 'alerting-rules'],
  sources: [
    {
      label: 'Prometheus: jobs, instances and up',
      href: 'https://prometheus.io/docs/concepts/jobs_instances/',
    },
    {
      label: 'Prometheus: absent()',
      href: 'https://prometheus.io/docs/prometheus/latest/querying/functions/#absent',
    },
    { label: 'Prometheus: alerting practices', href: 'https://prometheus.io/docs/practices/alerting/' },
  ],
};
