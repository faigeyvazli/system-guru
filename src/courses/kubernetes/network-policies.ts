import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: the back floor is the namespace `shop` with three pods, web (tile 1), api (3) and db (5). Right of it stands
 * `box`, a pod in the namespace `test`; behind it CoreDNS in kube-system. The front floor holds the NetworkPolicies in
 * `shop`, one per tile in the order they are applied, with kindnet, which enforces them, to its left. An arrow is a
 * connection that is allowed in that step; a blocked one has no arrow and a "blocked" row in the table.
 */

const PY = 0;
const LY = 3;
type PodId = 'web' | 'api' | 'db';
const TILE: Record<PodId, number> = { web: 1, api: 3, db: 5 };
const pods = (focus: PodId[] = []): Block[] =>
  (['web', 'api', 'db'] as const).map((p) => tup(p, TILE[p], K.pod, p, { y0: PY, focus: focus.includes(p) }));

const box = (focus = false) => pillar('box', 6.6, PY + 0.1, 'box · test', { kind: K.client, h: 1.2, focus });
const dns = (focus = false) => pillar('dns', 2.6, -1.9, 'CoreDNS', { kind: K.control, h: 1.2, focus });
const kn = (focus = false) => pillar('kn', -1.5, LY + 0.1, 'kindnet', { kind: K.control, h: 1.3, focus });

type Pol = 'deny' | 'api' | 'db' | 'egr' | 'dns' | 'out';
const POL: Record<Pol, number> = { deny: 1, api: 2, db: 3, egr: 4, dns: 5, out: 6 };
const POL_LABEL: Record<Pol, string> = { deny: 'deny', api: '→api', db: '→db', egr: 'egr', dns: 'dns', out: 'out' };
const policies = (shown: Pol[], focus: Pol[] = []): Block[] =>
  shown.map((p) => tup(`pol-${p}`, POL[p], K.object, POL_LABEL[p], { y0: LY, focus: focus.includes(p) }));

const go = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const WEB_API = go('web', 'api');
const API_DB = go('api', 'db');
const BOX_DB = go('box', 'db');
const API_DNS = go('api', 'dns');

const ok = (conn: string, by: string): InspectorRow => row([conn, by, 'connects'], 'live', 'allowed');
const no = (conn: string, why: string): InspectorRow => row([conn, why, 'times out'], 'warning', 'blocked');

const base = (focus: PodId[] = [], boxFocus = false) => [...pods(focus), box(boxFocus), dns(), kn()];

export const lesson: Lesson = {
  slug: 'network-policies',
  module: 'networking',
  title: 'Who may talk to whom',
  summary:
    'Start with three pods that anyone in the cluster can reach, shut every door with one policy, then open only the paths the app needs, including the one to DNS that is easy to forget. This is NetworkPolicy, enforced by the network plugin.',
  minutes: 11,
  versions: 'Kubernetes 1.33 to 1.37, kind 0.24 and later',
  prerequisites: ['Every pod gets its own IP', 'Finding a service by name'],
  scene: {
    floors: [
      { x: 0, y: PY, cols: 6, rows: 1, numbers: false, label: 'namespace shop · pods' },
      { x: 0, y: LY, cols: 6, rows: 1, label: 'NetworkPolicies in shop' },
    ],
    legend: legend(['pod', 'pod in shop'], ['client', 'pod in test'], ['object', 'NetworkPolicy'], 'control'),
    inspector: {
      title: 'Connections',
      hint: 'tried with <code>wget</code> or <code>curl</code> from the calling pod',
      columns: ['connection', 'decided by', 'result'],
    },
    steps: [
      {
        title: 'Every pod accepts every caller',
        body: `<p>Three pods run in the namespace <code>shop</code>: <code>web</code> calls <code>api</code>, and <code>api</code> calls the database pod <code>db</code>. Each has a Service with its own name. By default a pod is <em>non-isolated</em>: it accepts connections from anyone and may connect anywhere.</p>
<p>So <code>box</code>, a pod in another namespace, <code>test</code>, reaches <code>db</code> directly, and so could any compromised pod in the cluster. The pod network connects everything to everything and checks no one.</p>`,
        code: `kubectl create namespace shop
kubectl -n shop run web --image=nginx --labels=app=web --expose --port=80
kubectl -n shop run api --image=nginx --labels=app=api --expose --port=80
kubectl -n shop run db  --image=nginx --labels=app=db  --expose --port=80
kubectl create namespace test
kubectl -n test run box --image=busybox -- sleep 3600
kubectl -n test exec box -- wget -qO- -T 2 db.shop | grep title
# <title>Welcome to nginx!</title>`,
        blocks: base([], true),
        links: [WEB_API, API_DB, BOX_DB],
        rows: [
          ok('web → api', 'no policy: open'),
          ok('api → db', 'no policy: open'),
          ok('box (test) → db', 'no policy: open'),
        ],
      },
      {
        title: 'A policy needs an enforcer',
        body: `<p>A <em>NetworkPolicy</em> is an object that selects pods by label and lists the traffic they may receive or send. The API server stores it, but the network plugin enforces it. With a plugin that does not, the policy is accepted and changes nothing.</p>
<p>Calico and Cilium enforce policies. kind's own plugin, kindnet, does too since kind 0.24, through the <code>kube-network-policies</code> project. Each kindnet pod watches the policies and filters its node's traffic.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'The API server stores any NetworkPolicy you create. Which block on stage will enforce it in this kind cluster?',
          answer: 'kn',
          explain:
            'kindnet, kind’s network plugin, enforces NetworkPolicies since kind 0.24 through kube-network-policies; the API server only stores them and CoreDNS only answers names.',
        },
        code: `kubectl -n kube-system get daemonset kindnet
# NAME      DESIRED   CURRENT   READY   ...
# kindnet   3         3         3       ...   (one per node)
kubectl api-resources | grep networkpolicies
# networkpolicies   netpol   networking.k8s.io/v1   true   NetworkPolicy`,
        blocks: [...pods(), box(), dns(), kn(true)],
        links: [WEB_API, API_DB, BOX_DB],
        rows: [
          ok('web → api', 'no policy: open'),
          ok('api → db', 'no policy: open'),
          ok('box (test) → db', 'no policy: open'),
        ],
      },
      {
        title: 'Default deny for ingress',
        body: `<p>This policy selects every pod in <code>shop</code> (an empty <code>podSelector</code>), lists <code>Ingress</code> in <code>policyTypes</code> and allows nothing. A pod that any policy selects for a direction becomes <em>isolated</em> for it: only connections some policy allows get in.</p>
<p>Now nobody reaches the three pods, not even <code>web</code> reaching <code>api</code>. Two exceptions stay: traffic from the pod's own node, so kubelet probes still work, and replies to connections the pod opened itself.</p>`,
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny-ingress}
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
kubectl -n test exec box -- wget -qO- -T 2 db.shop
# wget: download timed out`,
        blocks: [...base(['web', 'api', 'db']), ...policies(['deny'], ['deny'])],
        rows: [
          no('web → api', 'api isolated, nothing allowed'),
          no('api → db', 'db isolated, nothing allowed'),
          no('box (test) → db', 'db isolated, nothing allowed'),
        ],
      },
      {
        title: 'Allow web to reach api',
        body: `<p>A second policy selects the pods labelled <code>app=api</code> and allows ingress from pods labelled <code>app=web</code> in the same namespace, on TCP port 80. Every rule in a policy is an allow rule; there is no way to write "deny".</p>
<p><code>web</code> can call <code>api</code> again. The answers flow back on the same connection without a rule of their own, because the plugin tracks connections, not single packets.</p>`,
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: api-from-web}
spec:
  podSelector: {matchLabels: {app: api}}
  ingress:
  - from: [{podSelector: {matchLabels: {app: web}}}]
    ports: [{protocol: TCP, port: 80}]
EOF
kubectl -n shop exec web -- curl -s -m 2 api | grep title
# <title>Welcome to nginx!</title>`,
        blocks: [...base(['web', 'api']), ...policies(['deny', 'api'], ['api'])],
        links: [WEB_API],
        rows: [
          ok('web → api', 'api-from-web'),
          no('api → db', 'db isolated, nothing allowed'),
          no('box (test) → db', 'db isolated, nothing allowed'),
        ],
      },
      {
        title: 'Policies add up',
        body: `<p>A third policy lets <code>app=api</code> pods into <code>db</code>. Policies never conflict: for each pod and direction, what is allowed is the union of every policy that selects it. Order does not matter, and once a pod is isolated for a direction, another policy for it can only open more.</p>
<p><code>box</code> is still shut out of <code>db</code>, because no policy names it. To let it in, a rule would need a <code>namespaceSelector</code> for <code>test</code>, since a plain <code>podSelector</code> only matches pods in the policy's own namespace.</p>`,
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: db-from-api}
spec:
  podSelector: {matchLabels: {app: db}}
  ingress:
  - from: [{podSelector: {matchLabels: {app: api}}}]
    ports: [{protocol: TCP, port: 80}]
EOF
kubectl -n shop get networkpolicy
# api-from-web, db-from-api, default-deny-ingress`,
        blocks: [...base(['db'], true), ...policies(['deny', 'api', 'db'], ['db'])],
        links: [WEB_API, API_DB],
        rows: [
          ok('web → api', 'api-from-web'),
          ok('api → db', 'db-from-api'),
          no('box (test) → db', 'no policy allows it'),
        ],
      },
      {
        title: 'Both ends must agree',
        body: `<p>Now shut the other direction: a policy with an empty <code>podSelector</code> and <code>Egress</code> in <code>policyTypes</code> isolates every pod in <code>shop</code> for outgoing traffic. A connection needs two yeses: egress allowed at the caller and ingress allowed at the receiver.</p>
<p><code>api</code> still lets <code>web</code> in, but <code>web</code> may no longer send. Worse, every name lookup fails as well: a lookup is egress traffic to CoreDNS on port 53, and nothing allows it.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'A new policy selects every pod in <code>shop</code> for egress and lists no egress rules. Can <code>web</code> still call <code>api</code>?',
          options: [
            'No: <code>web</code> may no longer send',
            'Yes: <code>api-from-web</code> still lets it in',
            'Yes: replies are allowed on their own',
          ],
          answer: 0,
          explain:
            'A connection needs egress allowed at the caller and ingress allowed at the receiver; <code>api</code> still accepts <code>web</code>, but nothing allows <code>web</code> to send.',
        },
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny-egress}
spec:
  podSelector: {}
  policyTypes: [Egress]
EOF
kubectl -n shop exec web -- curl -s -m 2 api
# fails: curl cannot even resolve the name "api" in time`,
        blocks: [...base(['web', 'api', 'db']), ...policies(['deny', 'api', 'db', 'egr'], ['egr'])],
        rows: [
          no('web → api', 'web may not send'),
          no('api → db', 'api may not send'),
          no('any pod → CoreDNS', 'DNS is egress too'),
          no('box (test) → db', 'no policy allows it'),
        ],
      },
      {
        title: 'Let DNS out first',
        body: `<p>Allow egress from every pod in <code>shop</code> to the CoreDNS pods on port 53, over both UDP and TCP. One <code>to</code> entry holds a <code>namespaceSelector</code> and a <code>podSelector</code> together, which means both must match: pods labelled <code>k8s-app=kube-dns</code> in the namespace <code>kube-system</code>.</p>
<p>Written as two separate entries, they would mean either one: any pod in <code>kube-system</code>, or any <code>kube-dns</code> pod in <code>shop</code>. One dash changes the meaning.</p>`,
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: allow-dns}
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: kube-system}}
      podSelector: {matchLabels: {k8s-app: kube-dns}}
    ports: [{protocol: UDP, port: 53}, {protocol: TCP, port: 53}]
EOF`,
        blocks: [...pods(), box(), dns(true), kn(), ...policies(['deny', 'api', 'db', 'egr', 'dns'], ['dns'])],
        links: [API_DNS],
        rows: [
          ok('any pod → CoreDNS', 'allow-dns'),
          no('web → api', 'web may not send'),
          no('api → db', 'api may not send'),
          no('box (test) → db', 'no policy allows it'),
        ],
      },
      {
        title: 'Open egress path by path',
        body: `<p>The last policy lets <code>web</code> send to <code>api</code> and <code>api</code> send to <code>db</code>, on port 80 each. Now every path the app needs has a yes at both ends, and nothing else has.</p>
<p>The namespace went from open to a short list of allowed connections. A new pod in <code>shop</code> starts with no access at all until a policy names it. Note that policies match labels, so anyone who may set a pod's labels may also change what it can reach.</p>`,
        code: `kubectl -n shop apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: web-to-api}
spec:
  podSelector: {matchLabels: {app: web}}
  egress:
  - to: [{podSelector: {matchLabels: {app: api}}}]
    ports: [{protocol: TCP, port: 80}]
EOF
# and the same for app=api to app=db, then:
kubectl -n shop exec web -- curl -s -m 2 api | grep title
# <title>Welcome to nginx!</title>`,
        blocks: [
          ...pods(['web', 'api', 'db']),
          box(),
          dns(),
          kn(),
          ...policies(['deny', 'api', 'db', 'egr', 'dns', 'out'], ['out']),
        ],
        links: [WEB_API, API_DB, API_DNS],
        rows: [
          ok('web → api', 'web-to-api + api-from-web'),
          ok('api → db', 'api egress + db-from-api'),
          ok('any pod → CoreDNS', 'allow-dns'),
          no('box (test) → db', 'no policy allows it'),
        ],
      },
    ],
  },
  takeaways: [
    'Without policies every pod accepts and sends any traffic; the pod network checks no one.',
    'A NetworkPolicy does nothing unless the network plugin enforces it (Calico, Cilium, kindnet since kind 0.24).',
    'A pod selected by any policy for a direction is isolated for it; policies are allow-lists and add up, with no deny rules and no order.',
    'A connection needs egress allowed at the caller and ingress allowed at the receiver; replies are allowed on their own.',
    'A default-deny egress policy also blocks DNS: allow port 53 to the CoreDNS pods first.',
  ],
  further: [
    {
      label: 'Kubernetes: network policies',
      href: 'https://kubernetes.io/docs/concepts/services-networking/network-policies/',
    },
    {
      label: 'Kubernetes: declare a network policy',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/declare-network-policy/',
    },
    {
      label: 'kube-network-policies (used by kindnet)',
      href: 'https://github.com/kubernetes-sigs/kube-network-policies',
    },
  ],
};
