import type { Situation } from '../types';

export const pagesInOneNight: Situation = {
  slug: 'pages-in-one-night',
  title: '201 pages in ten minutes, and one of them mattered',
  topic: 'Alertmanager',
  level: 'Senior',
  minutes: 7,
  summary: 'One database stopped at night, and the person on call found the right alert half an hour later.',
  prompt: `<p>At 02:08 the main database in cluster <code>eu</code> stopped. The person on call got 201 pages in ten minutes, scrolled for a while, and found "DatabaseDown" at 02:40. It was page number 81.</p><p>The manager wants to raise every threshold. The on-call team wants to delete half of the alerts. This is the setup. What do you change, and in which order?</p>`,
  evidence: [
    {
      label: 'alertmanager.yml, the part that matters',
      text: `route:
  receiver: pager
  group_by: ['...']
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h`,
    },
    {
      label: 'What fired that night, all with severity=page and cluster=eu',
      text: `alert            for    fired at   alerts   one per
HighErrorRate    2m     02:10          40   service
HighLatency      2m     02:10          40   service
DatabaseDown     5m     02:13           1   database
PodNotReady      10m    02:18         120   pod`,
    },
  ],
  hint: 'Look up what the three dots mean. Then compare the "fired at" column with who should silence whom.',
  covers: [
    "<code>group_by: ['...']</code> groups by every label, so each alert becomes its own page",
    'Grouping by <code>alertname</code> and <code>cluster</code> turns 201 pages into 4',
    'An inhibition rule mutes the symptoms while <code>DatabaseDown</code> fires in the same cluster',
    'That works only if the cause fires first: its <code>for</code> is 5m, the symptoms need 2m',
    '<code>PodNotReady</code> is not a reason to wake anyone: make it a ticket',
  ],
  answer: `<p>The thresholds were right: things really were broken. The problem is that we send one fault 201 times.</p><p>First, grouping. The three dots mean "group by every label", which switches grouping off. With <code>[alertname, cluster]</code>, all alerts of one kind share one page. That night it would have been four.</p><p>Second, <em>inhibition</em>: a rule that mutes some alerts while another one fires. If the database in a cluster is down, I do not need to hear that its 40 services return errors.</p><p>But look at the times. <code>DatabaseDown</code> waits 5 minutes and the error alerts only 2, so the symptoms page at about 02:10 and the cause arrives at 02:13. Inhibition cannot take back a page. So I would shorten <code>for</code> on <code>DatabaseDown</code> to 1 minute. Then it fires before the others, and one page goes out.</p><p>Third, <code>PodNotReady</code> becomes a ticket.</p><p>The risk is hiding too much. While the database alert fires, a service in <code>eu</code> that fails for another reason stays silent. So I would keep the rule narrow, to services that use that database if we have a label for it. Muted alerts are still visible in Alertmanager.</p>`,
  proof: {
    intro: 'The new grouping and the inhibition rule. Check the file before you load it.',
    code: `cat > alertmanager.yml <<'EOF'
route:
  receiver: pager
  group_by: [alertname, cluster]
  routes:
    - receiver: tickets
      matchers: [severity="ticket"]
inhibit_rules:
  - source_matchers: [alertname="DatabaseDown"]
    target_matchers: [alertname=~"HighErrorRate|HighLatency"]
    equal: [cluster]
receivers:
  - name: pager     # the integrations are left out here
  - name: tickets
EOF
amtool check-config alertmanager.yml
# in the Prometheus rules: DatabaseDown for: 1m,
# and severity: ticket on PodNotReady`,
  },
  weak: {
    says: '"I would raise the thresholds and make every alert wait longer."',
    why: 'With the database down, every service fails completely, so any threshold is passed. You would get the same 201 pages, only later, and small real problems would no longer page at all.',
  },
  followUps: [
    {
      q: 'Why not group by cluster only, and get one page for everything?',
      a: 'Then unrelated problems share a page. If the database is down and a disk fills up, the second problem is one more line in an update. I prefer a few pages with a clear meaning each.',
    },
    {
      q: 'What if the alerts had no cluster label?',
      a: 'Alertmanager treats a missing label like an empty one. If it is missing on both sides, <code>equal</code> counts as fulfilled, and a database in one place mutes errors everywhere. I would check the labels before I trust the rule.',
    },
    {
      q: 'What does group_wait do here?',
      a: 'It holds the first page of a new group for 30 seconds, so that alerts that fire together arrive together. It also gives a cause a short time to arrive and mute its symptoms. A longer wait delays every first page.',
    },
  ],
  lessons: ['alertmanager', 'alerting-rules'],
  sources: [
    {
      label: 'Alertmanager: route settings',
      href: 'https://prometheus.io/docs/alerting/latest/configuration/#route-related-settings',
    },
    {
      label: 'Alertmanager: inhibition settings',
      href: 'https://prometheus.io/docs/alerting/latest/configuration/#inhibition-related-settings',
    },
    { label: 'Prometheus: alerting practices', href: 'https://prometheus.io/docs/practices/alerting/' },
  ],
};
