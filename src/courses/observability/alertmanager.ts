import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, O } from './kinds';

/*
 * Stage: one database outage seen by Alertmanager. At the back, the alerts Alertmanager holds, one tile each:
 * DatabaseDown (tile 1), HighErrorRate for four services (tiles 2–5), and DiskFull on a host under maintenance
 * (tile 6). In front, the notifications: one block under each group, flat while it waits, raised once sent, grey
 * when inhibition mutes it. Prometheus servers stand behind the alerts; Alertmanager stands to the right of its
 * alerts and the pager to the right of the notifications.
 */

const IN_Y = 0;
const OUT_Y = 3;

const promA = (focus = false) => pillar('prom-a', 1.6, -1.9, 'prom-a', { kind: O.component, h: 1.3, focus });
const promB = (focus = false) => pillar('prom-b', -1.7, -0.9, 'prom-b', { kind: O.component, h: 1.3, focus });
const am = (focus = false) => pillar('am', 6.5, IN_Y + 0.1, 'Alertmanager', { kind: O.component, h: 1.2, focus });
const pager = (focus = false) => pillar('pager', 6.5, OUT_Y + 0.1, 'pager', { kind: O.backend, h: 1.2, focus });

type A = 'db' | 'chk' | 'cart' | 'srch' | 'pay' | 'disk';
const TILE: Record<A, number> = { db: 1, chk: 2, cart: 3, srch: 4, pay: 5, disk: 6 };
const LABEL: Record<A, string> = { db: 'DB', chk: 'chk', cart: 'cart', srch: 'srch', pay: 'pay', disk: 'disk' };
const ERRORS: A[] = ['chk', 'cart', 'srch', 'pay'];

/** Alerts held by Alertmanager: firing, muted by an inhibition rule, or silenced. */
const alerts = (shown: A[], opts: { muted?: boolean; focus?: A[] } = {}): Block[] =>
  shown.map((a) => {
    const kind = a === 'disk' ? O.other : opts.muted && ERRORS.includes(a) ? O.other : O.gone;
    return tup(a, TILE[a], kind, LABEL[a], { y0: IN_Y, focus: opts.focus?.includes(a) ?? false });
  });

type N = 'wait' | 'sent' | 'muted';
const NKIND = { wait: O.later, sent: O.value, muted: O.other } as const;
/** A notification block under tiles from..to of its group. */
const note = (id: string, from: number, to: number, label: string, state: N, focus = false): Block => ({
  id,
  x: from - 1 + 0.14,
  y: OUT_Y + 0.14,
  w: to - from + 0.72,
  d: 0.72,
  ...(state === 'wait' ? {} : { h: 0.5 }),
  kind: NKIND[state],
  label,
  focus,
});
const dbNote = (state: N, focus = false) => note('n-db', 1, 1, 'DB', state, focus);
const errNote = (n: number, state: N, focus = false) => note('n-err', 2, 1 + n, `errors ×${n}`, state, focus);

const to = (from: string, target: string): Link => ({ id: `${from}-${target}`, from, to: target, kind: 'points' });

const r = (alert: string, labels: string, group: string, state: InspectorRow['state'], pill: string) =>
  row([alert, labels, group], state, pill);
const dbRow = (pill = 'firing', state: InspectorRow['state'] = 'dead') =>
  r('DatabaseDown', 'cluster=eu', 'DatabaseDown, eu', state, pill);
const errRow = (service: string, pill = 'firing', state: InspectorRow['state'] = 'dead') =>
  r('HighErrorRate', `service=${service}`, 'HighErrorRate, eu', state, pill);
const errRows = (services: string[], pill?: string, state?: InspectorRow['state']) =>
  services.map((s) => errRow(s, pill, state));
const THREE = ['checkout', 'cart', 'search'];
const FOUR = [...THREE, 'payments'];

/* What if group_by: ['...']: every label groups, so each alert is a group and a notification of its own. */
const ownNote = (a: A, state: N, focus = false) => note(`n-${a}`, TILE[a], TILE[a], LABEL[a], state, focus);
const ownNotes = (shown: A[], state: N, focus: A[] = []) => shown.map((a) => ownNote(a, state, focus.includes(a)));
const OWN = 'its own';
const dbOwn = (pill = 'firing', state: InspectorRow['state'] = 'dead') =>
  r('DatabaseDown', 'cluster=eu', OWN, state, pill);
const errOwn = (services: string[], pill = 'firing', state: InspectorRow['state'] = 'dead') =>
  services.map((s) => r('HighErrorRate', `service=${s}`, OWN, state, pill));
const ALL_BY = `cat > alertmanager.yml <<'EOF'
route:
  receiver: pager
  group_by: ['...']`;

export const lesson: Lesson = {
  slug: 'alertmanager',
  module: 'alerts',
  title: 'One page, not a hundred',
  summary:
    'A database in one cluster fails and alert after alert fires. Watch Alertmanager turn them into two notifications, wait before sending, hold back the side effects and mute a host under maintenance. These are grouping, inhibition and silences.',
  minutes: 10,
  versions: 'Alertmanager 0.28 to 0.35, Prometheus 3.5 to 3.16',
  prerequisites: ['Alert on what users feel'],
  scene: {
    floors: [
      { x: 0, y: IN_Y, cols: 6, rows: 1, numbers: false, label: 'alerts in Alertmanager' },
      { x: 0, y: OUT_Y, cols: 6, rows: 1, numbers: false, label: 'notifications' },
    ],
    legend: legend(
      ['component', 'Prometheus, Alertmanager'],
      ['backend', 'pager'],
      ['gone', 'firing'],
      ['later', 'waiting'],
      ['value', 'sent'],
      ['other', 'muted or silenced'],
    ),
    inspector: {
      title: 'Alerts and groups',
      hint: 'from <code>/api/v2/alerts</code> and <code>/api/v2/alerts/groups</code>',
      columns: ['alert', 'labels', 'group'],
    },
    whatIf: {
      label: 'group_by',
      options: ['[alertname, cluster]', "['...']"],
      steps: {
        1: {
          title: 'Prometheus fires, Alertmanager notifies',
          body: `<p>Prometheus decides when an alert fires. <em>Alertmanager</em>, a separate program, decides who hears about it, how and how often. Prometheus finds it through <code>alerting.alertmanagers</code> in its configuration and sends it every firing alert.</p>
<p>Alertmanager reads one file. Its <code>route</code> says which receiver gets an alert; a receiver lists the ways to reach people, such as email, Slack or a pager service. This route also sets <code>group_by: ['...']</code>, which step 3 explains. The lab receiver lists none, so notifications go nowhere, but everything before sending still happens.</p>`,
          code: `mkdir am-lab && cd am-lab
${ALL_BY}
receivers:
  - name: pager
EOF
docker run -d --name am -p 9093:9093 -v "$PWD":/etc/alertmanager prom/alertmanager`,
          blocks: [promA(), am(true), pager()],
          rows: [],
        },
        2: {
          title: 'One outage, many alerts',
          body: `<p>The database in cluster <code>eu</code> stops answering. One rule fires <code>DatabaseDown</code>. Three services that use the database start failing requests, so a second rule fires <code>HighErrorRate</code> three times, once per service, each with its own <code>service</code> label.</p>
<p>That is four alerts for one problem. This route sends each one on its own, so they will be four separate pages, and the person on call has to work out that they share a cause. Add the same alerts by hand with <code>amtool</code>, which ships in the Alertmanager image.</p>`,
          code: `amt() { docker exec am amtool --alertmanager.url=http://localhost:9093 "$@"; }
amt alert add alertname=DatabaseDown cluster=eu severity=page
for s in checkout cart search; do
  amt alert add alertname=HighErrorRate cluster=eu service=$s severity=page
done
# alerts added without an end resolve after resolve_timeout, 5m; run again to refresh`,
          blocks: [promA(), am(), pager(), ...alerts(['db', 'chk', 'cart', 'srch'], { focus: ['db'] })],
          links: [to('prom-a', 'db')],
          rows: [dbOwn(), ...errOwn(THREE)],
        },
        3: {
          title: "group_by ['...'] makes four notifications",
          body: `<p>The route says <code>group_by: ['...']</code>. Alerts with equal values for the <code>group_by</code> labels join one <em>group</em>, and a group becomes one notification that lists all its alerts. The special value <code>...</code> means every label, which the docs say effectively disables grouping.</p>
<p>So two alerts share a group only if all their labels are equal. The three <code>HighErrorRate</code> alerts differ in <code>service</code> and stay apart, and <code>DatabaseDown</code> is alone too. Four alerts become four messages, each listing one alert.</p>`,
          code: `curl -s localhost:9093/api/v2/alerts/groups | grep -o '"receiver":' | wc -l
# 4   (one group per alert)`,
          blocks: [
            promA(),
            am(true),
            pager(),
            ...alerts(['db', 'chk', 'cart', 'srch']),
            ...ownNotes(['db', 'chk', 'cart', 'srch'], 'wait', ['chk', 'cart', 'srch']),
          ],
          rows: [dbOwn('waiting', 'new'), ...errOwn(THREE, 'waiting', 'new')],
        },
        4: {
          title: 'group_wait delays each page',
          body: `<p>A new group does not notify at once. Alertmanager waits <em>group_wait</em>, 30 seconds by default, so alerts that arrive a few seconds apart can go into the first message together. Here each group holds one alert and nothing joins it, so the wait only delays the page. An alert that resolves within the wait still sends nothing.</p>
<p>After 30 seconds four notifications go to the pager receiver: four pages for one database. The file below writes the three timing defaults out; Alertmanager rereads its file on a <code>POST</code> to <code>/-/reload</code>.</p>`,
          code: `${ALL_BY}
  group_wait: 30s       # the defaults, written out
  group_interval: 5m
  repeat_interval: 4h
receivers:
  - name: pager
EOF
curl -X POST localhost:9093/-/reload`,
          blocks: [
            promA(),
            am(),
            pager(true),
            ...alerts(['db', 'chk', 'cart', 'srch']),
            ...ownNotes(['db', 'chk', 'cart', 'srch'], 'sent'),
          ],
          rows: [dbOwn('sent', 'live'), ...errOwn(THREE, 'sent', 'live')],
        },
        5: {
          title: 'A new alert starts a new group',
          body: `<p>A minute later <code>payments</code> starts failing too. No other alert has its labels, so it starts a fifth group, waits <code>group_wait</code>, 30 seconds, and becomes a fifth page. <em>group_interval</em>, 5 minutes by default, is how often Alertmanager rechecks an existing group and sends an update if alerts were added or resolved. With one alert per group, the only change left is that alert resolving.</p>
<p>If nothing changes, each group is sent again after <code>repeat_interval</code>, 4 hours by default: five reminders where two groups would send two.</p>`,
          code: `amt alert add alertname=HighErrorRate cluster=eu service=payments severity=page
# amt is the function from step 2`,
          blocks: [
            promA(),
            am(),
            pager(),
            ...alerts(['db', 'chk', 'cart', 'srch', 'pay'], { focus: ['pay'] }),
            ...ownNotes(['db', 'chk', 'cart', 'srch'], 'sent'),
            ownNote('pay', 'wait', true),
          ],
          rows: [dbOwn('sent', 'live'), ...errOwn(THREE, 'sent', 'live'), ...errOwn(['payments'], 'waiting', 'new')],
        },
        6: {
          title: 'Inhibition stops the reminders',
          body: `<p>The error alerts are real, but they are the database outage seen from four services. An <em>inhibition rule</em> mutes some alerts while another alert fires: here, any <code>HighErrorRate</code> while a <code>DatabaseDown</code> fires with the same <code>cluster</code> value.</p>
<p>It mutes alerts, not groups, so it works the same with <code>...</code>. It cannot recall the error pages already sent, but no reminder goes out for them, and a new error alert in <code>eu</code> is muted before it pages. Muted alerts stay listed and come back once the database alert resolves.</p>`,
          code: `cat >> alertmanager.yml <<'EOF'
inhibit_rules:
  - source_matchers: [alertname="DatabaseDown"]
    target_matchers: [alertname="HighErrorRate"]
    equal: [cluster]
EOF
curl -X POST localhost:9093/-/reload
curl -s localhost:9093/api/v2/alerts | grep -o '"inhibitedBy":\\[[^]]*\\]'
# "inhibitedBy":["…"]   (once per error alert: the DatabaseDown alert's fingerprint)`,
          blocks: [
            promA(),
            am(true),
            pager(),
            ...alerts(['db', 'chk', 'cart', 'srch', 'pay'], { muted: true }),
            ownNote('db', 'sent'),
            ...ownNotes(ERRORS, 'muted', ERRORS),
          ],
          rows: [dbOwn('sent', 'live'), ...errOwn(FOUR, 'muted', 'expiring')],
        },
        7: {
          title: 'A silence mutes on purpose',
          body: `<p>Meanwhile the team rebuilds host <code>db-2</code>, and its disk alerts are expected. A <em>silence</em> mutes every alert that matches its matchers for a fixed time, here 2 hours, with a comment saying why. <code>amtool</code> asks for the comment by default.</p>
<p>The <code>DiskFull</code> alert for <code>db-2</code> still arrives and forms a group of its own, but it is marked as silenced and the group sends nothing. Like inhibition, a silence matches alerts, so grouping does not change it. When the silence ends, matching alerts that still fire notify as usual.</p>`,
          code: `amt silence add host=db-2 --duration=2h --comment='rebuilding db-2'
# prints the new silence's ID
amt alert add alertname=DiskFull cluster=eu host=db-2 severity=page
amt silence query`,
          blocks: [
            promA(),
            am(),
            pager(),
            ...alerts(['db', 'chk', 'cart', 'srch', 'pay', 'disk'], { muted: true, focus: ['disk'] }),
            ownNote('db', 'sent'),
            ...ownNotes(ERRORS, 'muted'),
          ],
          rows: [
            dbOwn('sent', 'live'),
            ...errOwn(['payments'], 'muted', 'expiring'),
            r('DiskFull', 'host=db-2', OWN, 'neutral', 'silenced'),
          ],
        },
        8: {
          title: 'Two Prometheus servers, one page',
          body: `<p>Teams often run two identical Prometheus servers, so alerts survive one failing. Both evaluate the same rules and both send <code>DatabaseDown</code>. The Alertmanager docs say to point every Prometheus at every Alertmanager, without a load balancer between them.</p>
<p>Alertmanager stores alerts by their label set, so two alerts with identical labels become one: <em>deduplication</em>. If each server adds its own external label, such as <code>replica</code>, the copies differ, and with <code>...</code> they even form two groups: two pages. <code>alert_relabel_configs</code> drops that label before sending.</p>`,
          code: `cat > prometheus-alerting.yml <<'EOF'
alerting:
  alert_relabel_configs:
    - action: labeldrop
      regex: replica
  alertmanagers:
    - static_configs:
        - targets: ['am-1:9093', 'am-2:9093']
EOF`,
          blocks: [
            promA(),
            promB(true),
            am(),
            pager(),
            ...alerts(['db', 'chk', 'cart', 'srch', 'pay', 'disk'], { muted: true, focus: ['db'] }),
            ownNote('db', 'sent'),
            ...ownNotes(ERRORS, 'muted'),
          ],
          links: [to('prom-a', 'db'), to('prom-b', 'db')],
          rows: [dbOwn('one alert', 'live'), r('DatabaseDown', 'from prom-b', OWN, 'live', 'merged')],
        },
      },
    },
    steps: [
      {
        title: 'Prometheus fires, Alertmanager notifies',
        body: `<p>Prometheus decides when an alert fires. <em>Alertmanager</em>, a separate program, decides who hears about it, how and how often. Prometheus finds it through <code>alerting.alertmanagers</code> in its configuration and sends it every firing alert.</p>
<p>Alertmanager reads one file. Its <code>route</code> says which receiver gets an alert; a receiver lists the ways to reach people, such as email, Slack or a pager service. The lab receiver lists none, so notifications go nowhere, but everything before sending still happens.</p>`,
        code: `mkdir am-lab && cd am-lab
cat > alertmanager.yml <<'EOF'
route:
  receiver: pager
  group_by: [alertname, cluster]
receivers:
  - name: pager
EOF
docker run -d --name am -p 9093:9093 -v "$PWD":/etc/alertmanager prom/alertmanager`,
        blocks: [promA(), am(true), pager()],
        rows: [],
      },
      {
        title: 'One outage, many alerts',
        body: `<p>The database in cluster <code>eu</code> stops answering. One rule fires <code>DatabaseDown</code>. Three services that use the database start failing requests, so a second rule fires <code>HighErrorRate</code> three times, once per service, each with its own <code>service</code> label.</p>
<p>That is four alerts for one problem. Sent one by one, they would be four pages within seconds, and the person on call would have to work out that they share a cause. Add the same alerts by hand with <code>amtool</code>, which ships in the Alertmanager image.</p>`,
        code: `amt() { docker exec am amtool --alertmanager.url=http://localhost:9093 "$@"; }
amt alert add alertname=DatabaseDown cluster=eu severity=page
for s in checkout cart search; do
  amt alert add alertname=HighErrorRate cluster=eu service=$s severity=page
done
# alerts added without an end resolve after resolve_timeout, 5m; run again to refresh`,
        blocks: [promA(), am(), pager(), ...alerts(['db', 'chk', 'cart', 'srch'], { focus: ['db'] })],
        links: [to('prom-a', 'db')],
        rows: [dbRow(), ...errRows(THREE)],
      },
      {
        title: 'group_by makes one notification',
        body: `<p>The route says <code>group_by: [alertname, cluster]</code>. Alerts with equal values for those labels join one <em>group</em>, and a group becomes one notification that lists all its alerts.</p>
<p>So the three <code>HighErrorRate</code> alerts form one group, because they differ only in <code>service</code>, a label not in <code>group_by</code>. <code>DatabaseDown</code> forms a second group. Four alerts become two messages. Group by too much and every alert stands alone; group by too little and unrelated problems share one message.</p>`,
        code: `curl -s localhost:9093/api/v2/alerts/groups | grep -o '"labels":{"alertname":"[^"]*","cluster":"[^"]*"}'
# "labels":{"alertname":"DatabaseDown","cluster":"eu"}
# "labels":{"alertname":"HighErrorRate","cluster":"eu"}`,
        blocks: [
          promA(),
          am(true),
          pager(),
          ...alerts(['db', 'chk', 'cart', 'srch']),
          dbNote('wait'),
          errNote(3, 'wait', true),
        ],
        rows: [dbRow('waiting', 'new'), ...errRows(THREE, 'waiting', 'new')],
      },
      {
        title: 'group_wait collects the first batch',
        body: `<p>A new group does not notify at once. Alertmanager waits <em>group_wait</em>, 30 seconds by default, so alerts from the same outage that arrive a few seconds apart go into the first message together. An alert that resolves within that wait sends nothing.</p>
<p>After 30 seconds both groups are sent to the pager receiver. The file below writes the three timing settings out with their default values; Alertmanager rereads its file on a <code>POST</code> to <code>/-/reload</code>.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'Both groups exist, and the file sets no timing. When does Alertmanager send their first notifications?',
          options: ['At once', 'After 30 seconds', 'After 5 minutes'],
          answer: 1,
          explain:
            'A new group waits <code>group_wait</code>, 30 seconds by default, so alerts from one outage that arrive a few seconds apart share the first message.',
        },
        code: `cat > alertmanager.yml <<'EOF'
route:
  receiver: pager
  group_by: [alertname, cluster]
  group_wait: 30s       # the defaults, written out
  group_interval: 5m
  repeat_interval: 4h
receivers:
  - name: pager
EOF
curl -X POST localhost:9093/-/reload`,
        blocks: [
          promA(),
          am(),
          pager(true),
          ...alerts(['db', 'chk', 'cart', 'srch']),
          dbNote('sent'),
          errNote(3, 'sent'),
        ],
        rows: [dbRow('sent', 'live'), ...errRows(THREE, 'sent', 'live')],
      },
      {
        title: 'Later changes wait for group_interval',
        body: `<p>A minute later <code>payments</code> starts failing too, and its alert joins the existing <code>HighErrorRate</code> group. Alertmanager does not send at once. It checks each group every <em>group_interval</em>, 5 minutes by default, and sends an update only if alerts were added or resolved since the last one.</p>
<p>If nothing changes, the group is sent again only after <code>repeat_interval</code>, 4 hours by default, as a reminder that the problem is still there.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            "A fourth <code>HighErrorRate</code> alert arrives, for <code>service=payments</code> in cluster <code>eu</code>. Which notification's group will it join?",
          answer: 'n-err',
          explain:
            'It differs from the other error alerts only in <code>service</code>, which is not in <code>group_by</code>, so it joins the existing <code>HighErrorRate</code> group.',
        },
        code: `amt alert add alertname=HighErrorRate cluster=eu service=payments severity=page
# amt is the function from step 2`,
        blocks: [
          promA(),
          am(),
          pager(),
          ...alerts(['db', 'chk', 'cart', 'srch', 'pay'], { focus: ['pay'] }),
          dbNote('sent'),
          errNote(4, 'wait', true),
        ],
        rows: [dbRow('sent', 'live'), ...errRows(THREE, 'sent', 'live'), errRow('payments', 'waiting', 'new')],
      },
      {
        title: 'Inhibition hides the side effects',
        body: `<p>The error alerts are real, but they are the database outage seen from four services. An <em>inhibition rule</em> mutes some alerts while another alert fires: here, any <code>HighErrorRate</code> while a <code>DatabaseDown</code> fires with the same <code>cluster</code> value.</p>
<p>The <code>equal</code> list matters. A database down in <code>us</code> does not mute errors in <code>eu</code>. Muted alerts stay in Alertmanager and show who mutes them; they come back on their own once the database alert resolves.</p>`,
        code: `cat >> alertmanager.yml <<'EOF'
inhibit_rules:
  - source_matchers: [alertname="DatabaseDown"]
    target_matchers: [alertname="HighErrorRate"]
    equal: [cluster]
EOF
curl -X POST localhost:9093/-/reload
curl -s localhost:9093/api/v2/alerts | grep -o '"inhibitedBy":\\[[^]]*\\]'
# "inhibitedBy":["…"]   (once per error alert: the DatabaseDown alert's fingerprint)`,
        blocks: [
          promA(),
          am(true),
          pager(),
          ...alerts(['db', 'chk', 'cart', 'srch', 'pay'], { muted: true }),
          dbNote('sent'),
          errNote(4, 'muted', true),
        ],
        rows: [dbRow('sent', 'live'), ...errRows(FOUR, 'muted', 'expiring')],
      },
      {
        title: 'A silence mutes on purpose',
        body: `<p>Meanwhile the team rebuilds host <code>db-2</code>, and its disk alerts are expected. A <em>silence</em> mutes every alert that matches its matchers for a fixed time, here 2 hours, with a comment saying why. <code>amtool</code> asks for the comment by default.</p>
<p>The <code>DiskFull</code> alert for <code>db-2</code> still arrives and is listed, marked as silenced, but no notification goes out. When the silence ends, matching alerts that still fire notify as usual.</p>`,
        code: `amt silence add host=db-2 --duration=2h --comment='rebuilding db-2'
# prints the new silence's ID
amt alert add alertname=DiskFull cluster=eu host=db-2 severity=page
amt silence query`,
        blocks: [
          promA(),
          am(),
          pager(),
          ...alerts(['db', 'chk', 'cart', 'srch', 'pay', 'disk'], { muted: true, focus: ['disk'] }),
          dbNote('sent'),
          errNote(4, 'muted'),
        ],
        rows: [
          dbRow('sent', 'live'),
          errRow('payments', 'muted', 'expiring'),
          r('DiskFull', 'host=db-2', 'DiskFull, eu', 'neutral', 'silenced'),
        ],
      },
      {
        title: 'Two Prometheus servers, one page',
        body: `<p>Teams often run two identical Prometheus servers, so alerts survive one failing. Both evaluate the same rules and both send <code>DatabaseDown</code>. The Alertmanager docs say to point every Prometheus at every Alertmanager, without a load balancer between them.</p>
<p>Alertmanager stores alerts by their label set, so two alerts with identical labels become one: <em>deduplication</em>. That breaks if each server adds its own external label, such as <code>replica</code>; <code>alert_relabel_configs</code> drops it before sending.</p>`,
        code: `cat > prometheus-alerting.yml <<'EOF'
alerting:
  alert_relabel_configs:
    - action: labeldrop
      regex: replica
  alertmanagers:
    - static_configs:
        - targets: ['am-1:9093', 'am-2:9093']
EOF`,
        blocks: [
          promA(),
          promB(true),
          am(),
          pager(),
          ...alerts(['db', 'chk', 'cart', 'srch', 'pay', 'disk'], { muted: true, focus: ['db'] }),
          dbNote('sent'),
          errNote(4, 'muted'),
        ],
        links: [to('prom-a', 'db'), to('prom-b', 'db')],
        rows: [dbRow('one alert', 'live'), r('DatabaseDown', 'from prom-b', 'DatabaseDown, eu', 'live', 'merged')],
      },
    ],
  },
  takeaways: [
    'Prometheus decides that an alert fires; Alertmanager decides who is told, how and how often.',
    'group_by joins alerts with equal values of those labels into one notification; group_wait (30s), group_interval (5m) and repeat_interval (4h) set when it is sent.',
    'An inhibition rule mutes target alerts while a source alert fires with the same values for the labels in equal.',
    'A silence mutes matching alerts for a set time; the alerts are still received and listed.',
    'Alertmanager merges alerts with identical label sets, so drop per-replica labels before two Prometheus servers send.',
  ],
  further: [
    { label: 'Alertmanager: concepts', href: 'https://prometheus.io/docs/alerting/latest/alertmanager/' },
    { label: 'Alertmanager: configuration', href: 'https://prometheus.io/docs/alerting/latest/configuration/' },
    { label: 'Alertmanager source and amtool', href: 'https://github.com/prometheus/alertmanager' },
  ],
};
