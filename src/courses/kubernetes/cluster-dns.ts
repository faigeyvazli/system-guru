import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: pillars behind the floors are the dnsutils pod, CoreDNS and the API server; at the end an upstream DNS
 * server stands right of the back floor. The back floor holds the queries one lookup sends, in order: each block is
 * one name the resolver tried, labelled by the search domain it appended (ns = default.svc.cluster.local, svc =
 * svc.cluster.local, cl = cluster.local, abs = the name as typed). An answered query is an address block, a
 * NXDOMAIN is a gone block. The front floor holds the records CoreDNS serves: the default `kubernetes` and
 * `kube-dns` Services, `web` from the last lesson, and the three pod addresses of the headless Service `web-pods`. Records are flat.
 * Addresses are examples.
 */

const RY = 3;
const tool = (focus = false) => pillar('tool', -0.4, -1.9, 'dnsutils', { kind: K.client, h: 1.3, focus });
const dns = (focus = false) => pillar('dns', 2.2, -1.9, 'CoreDNS', { kind: K.control, h: 1.3, focus });
const api = (focus = false) => pillar('api', 4.8, -1.9, 'API server', { kind: K.control, h: 1.3, focus });
const up = (focus = false) => pillar('up', 6.8, 1.5, 'upstream', { kind: K.other, h: 1.1, focus });
const actors = (focus: ('tool' | 'dns' | 'api')[] = []) => [
  tool(focus.includes('tool')),
  dns(focus.includes('dns')),
  api(focus.includes('api')),
];

type Rec = 'kube' | 'dns' | 'web' | 'p1' | 'p2' | 'p3';
const REC: Record<Rec, [number, string]> = {
  kube: [1, 'kube'],
  dns: [2, 'dns'],
  web: [3, 'web'],
  p1: [4, '1.2'],
  p2: [5, '1.3'],
  p3: [6, '2.3'],
};
const records = (shown: Rec[], focus: Rec[] = []): Block[] =>
  shown
    .map((r) =>
      tup(`r-${r}`, REC[r][0], r.startsWith('p') ? K.pod : K.address, REC[r][1], {
        y0: RY,
        focus: focus.includes(r),
      }),
    )
    .map((b) => ({ ...b, h: 0.08 }));
const BASE: Rec[] = ['kube', 'dns'];

type Q = 'ns' | 'svc' | 'cl' | 'abs';
/** One query sent by the resolver: on tile n, answered (address) or NXDOMAIN (gone). */
const query = (id: string, n: number, label: Q, answered: boolean, focus = false): Block => ({
  ...tup(id, n, answered ? K.address : K.gone, label, { focus }),
  h: 0.08,
});

const ask: Link = { id: 'ask', from: 'tool', to: 'dns', kind: 'points' };
const watch: Link = { id: 'watch', from: 'dns', to: 'api', kind: 'points' };

const recRow = (name: string, answer: string, note: string, state: InspectorRow['state'] = 'redirect') =>
  row([name, answer, note], state, 'record');
const qRow = (name: string, answer: string, ok: boolean) =>
  row([name, answer, ok ? 'answered' : 'no such name'], ok ? 'live' : 'dead', ok ? 'NOERROR' : 'NXDOMAIN');
const confRow = (line: string, note: string) => row([line, '—', note], 'neutral', 'resolv.conf');

const KUBE = recRow('kubernetes.default.svc.cluster.local', '10.96.0.1', 'the API server’s Service');
const KDNS = recRow('kube-dns.kube-system.svc.cluster.local', '10.96.0.10', 'CoreDNS’s own Service');
const WEB = recRow('web.default.svc.cluster.local', '10.96.143.20', 'Service web, its cluster IP');

export const lesson: Lesson = {
  slug: 'cluster-dns',
  module: 'networking',
  title: 'Finding a service by name',
  summary:
    'Look up a Service from inside a pod and follow the question: the pod’s resolver settings, the search list that turns a short name into a full one, the extra queries ndots:5 causes, and the names that return pods instead of one IP. This is cluster DNS, served by CoreDNS.',
  minutes: 10,
  versions: 'Kubernetes 1.33 to 1.37',
  prerequisites: ['A stable address for pods that move'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 1, label: 'queries sent, in order' },
      { x: 0, y: RY, cols: 6, rows: 1, numbers: false, label: 'CoreDNS records' },
    ],
    legend: legend(
      ['client', 'pod'],
      ['control', 'component'],
      ['address', 'name → IP'],
      ['gone', 'no such name'],
      ['pod', 'pod IP'],
    ),
    inspector: {
      title: 'Names and answers',
      hint: 'from <code>nslookup</code>, <code>dig</code> and <code>/etc/resolv.conf</code> in the pod; addresses are examples',
      columns: ['name', 'answer', 'note'],
    },
    steps: [
      {
        title: 'Every pod asks CoreDNS',
        body: `<p>Pods find Services by name through <em>CoreDNS</em>, a DNS server that runs as a Deployment of two pods in <code>kube-system</code>. A Service named <code>kube-dns</code> gives it a fixed cluster IP, 10.96.0.10 in kind; the name stayed when CoreDNS replaced the older kube-dns server.</p>
<p>Start the <code>dnsutils</code> pod from the Kubernetes docs, which has <code>nslookup</code> and <code>dig</code>. Every lookup it makes goes to 10.96.0.10, and kube-proxy's rules send it on to one of the two CoreDNS pods.</p>`,
        code: `kubectl -n kube-system get deployment,service -l k8s-app=kube-dns
# deployment.apps/coredns   2/2   2   2   1h
# service/kube-dns   ClusterIP   10.96.0.10   <none>   53/UDP,53/TCP,9153/TCP   1h
kubectl apply -f https://k8s.io/examples/admin/dns/dnsutils.yaml`,
        blocks: [...actors(['tool', 'dns']), ...records(BASE)],
        links: [ask],
        rows: [KUBE, KDNS],
      },
      {
        title: 'A name for every Service',
        body: `<p>CoreDNS watches the API server for Services and EndpointSlices and answers from what it has seen; there is no zone file to edit. Every Service gets a name of the form <code>&lt;service&gt;.&lt;namespace&gt;.svc.cluster.local</code>, where <code>cluster.local</code> is the cluster's domain, a setting.</p>
<p>So the Service <code>web</code> from the last lesson now has a name that resolves to its cluster IP. That answer is an <em>A record</em>, DNS's entry for a name and one IPv4 address.</p>`,
        ask: {
          kind: 'pick',
          prompt:
            'CoreDNS has no file of names to edit. Which block on stage does it learn the cluster’s Services from?',
          answer: 'api',
          explain:
            'CoreDNS’s <code>kubernetes</code> plugin watches the API server for Services and EndpointSlices and builds its answers from what it has seen.',
        },
        code: `kubectl exec dnsutils -- nslookup web.default.svc.cluster.local
# Server:    10.96.0.10
# Address:   10.96.0.10#53
#
# Name:   web.default.svc.cluster.local
# Address: 10.96.143.20`,
        blocks: [...actors(['dns', 'api']), ...records([...BASE, 'web'], ['web'])],
        links: [watch],
        rows: [KUBE, KDNS, WEB],
      },
      {
        title: 'The pod’s resolv.conf',
        body: `<p>The kubelet writes <code>/etc/resolv.conf</code> into every pod. <code>nameserver</code> points at CoreDNS. <code>search</code> holds the <em>search list</em>: domains the resolver may append to a name before it asks. They start with the pod's own namespace, then <code>svc.cluster.local</code>, then <code>cluster.local</code>.</p>
<p>The last line, <code>options ndots:5</code>, decides when the list is used. The next two steps show what it does. On kind the node's own search domains may follow the three cluster ones.</p>`,
        code: `kubectl exec dnsutils -- cat /etc/resolv.conf
# nameserver 10.96.0.10
# search default.svc.cluster.local svc.cluster.local cluster.local
# options ndots:5`,
        blocks: [...actors(['tool']), ...records([...BASE, 'web'])],
        rows: [
          confRow('nameserver 10.96.0.10', 'ask CoreDNS'),
          confRow('search default.svc.cluster.local …', 'own namespace first'),
          confRow('options ndots:5', 'when to try the list'),
        ],
      },
      {
        title: 'A short name tries the list',
        body: `<p>Ask for plain <code>web</code>. The resolver appends the first search domain and sends <code>web.default.svc.cluster.local</code>. CoreDNS knows it, so the first query is answered. That is why code in a pod can call <code>http://web</code>.</p>
<p>A name in another namespace needs the namespace: <code>web.prod</code>. Its first try, <code>web.prod.default.svc.cluster.local</code>, does not exist; the second, <code>web.prod.svc.cluster.local</code>, does. The order of the list decides which Service a short name finds.</p>`,
        code: `kubectl exec dnsutils -- nslookup web
# Server:    10.96.0.10
# Address:   10.96.0.10#53
#
# Name:   web.default.svc.cluster.local
# Address: 10.96.143.20`,
        blocks: [...actors(['tool', 'dns']), query('q1', 1, 'ns', true, true), ...records([...BASE, 'web'], ['web'])],
        links: [ask],
        rows: [qRow('web.default.svc.cluster.local', '10.96.143.20', true)],
      },
      {
        title: 'ndots:5 costs extra queries',
        body: `<p><em><code>ndots:5</code></em> means: a name with fewer than five dots is tried with every search domain before it is tried as typed. <code>www.example.com</code> has two dots, so the pod first asks for three names that cannot exist, gets three NXDOMAIN answers, and only then asks for the real one.</p>
<p>Four queries instead of one; eight when the program asks for both IPv4 and IPv6 addresses. A busy app calling outside APIs can multiply the load on CoreDNS this way.</p>`,
        ask: {
          kind: 'choose',
          prompt:
            'With three search domains and <code>ndots:5</code>, the pod looks up <code>www.example.com</code> for an IPv4 address. How many queries go out?',
          options: [
            'Four: each search domain, then as typed',
            'One: the name as typed',
            'Two: the first search domain, then as typed',
          ],
          answer: 0,
          explain:
            '<code>www.example.com</code> has two dots, fewer than five, so the resolver tries all three search domains first, gets NXDOMAIN for each, and then asks for the name as typed.',
        },
        code: `kubectl exec dnsutils -- dig +search +showsearch www.example.com
# prints four results in turn: NXDOMAIN for
#   www.example.com.default.svc.cluster.local
#   www.example.com.svc.cluster.local
#   www.example.com.cluster.local
# then an answer for www.example.com`,
        blocks: [
          ...actors(['tool', 'dns']),
          query('q1', 1, 'ns', false, true),
          query('q2', 2, 'svc', false, true),
          query('q3', 3, 'cl', false, true),
          query('q4', 4, 'abs', true, true),
          ...records([...BASE, 'web']),
        ],
        links: [ask],
        rows: [
          qRow('www.example.com.default.svc.cluster.local', '—', false),
          qRow('www.example.com.svc.cluster.local', '—', false),
          qRow('www.example.com.cluster.local', '—', false),
          qRow('www.example.com', 'its public address', true),
        ],
      },
      {
        title: 'A trailing dot skips the list',
        body: `<p>A name that ends with a dot, <code>www.example.com.</code>, is a <em>fully qualified domain name</em>: it says the name is complete, so the resolver never appends the search list and sends one query.</p>
<p>When you cannot change the names an app uses, lower the threshold for that pod instead: <code>spec.dnsConfig.options</code> with <code>ndots</code> set to <code>"2"</code> makes <code>www.example.com</code> go out as typed first. Short Service names like <code>web</code> still use the list.</p>`,
        code: `kubectl exec dnsutils -- dig +search +showsearch www.example.com.
# one result: the answer for www.example.com, no NXDOMAIN before it`,
        blocks: [...actors(['tool', 'dns']), query('q4', 1, 'abs', true, true), ...records([...BASE, 'web'])],
        links: [ask],
        rows: [qRow('www.example.com.', 'its public address', true)],
      },
      {
        title: 'Headless names return pods',
        body: `<p>A Service with <code>clusterIP: None</code> is <em>headless</em>: it gets no cluster IP, and kube-proxy ignores it. CoreDNS answers its name with one A record per ready pod, straight from its EndpointSlices.</p>
<p>The client then picks a pod itself and connects to it directly. Databases and StatefulSets use this, because a client may need one particular pod, such as the primary. A plain Service hides which pod answers; a headless one lists them.</p>`,
        code: `kubectl expose deployment web --name=web-pods --port=80 --cluster-ip=None
kubectl exec dnsutils -- nslookup web-pods
# Name:   web-pods.default.svc.cluster.local
# Address: 10.244.1.2
# Name:   web-pods.default.svc.cluster.local
# Address: 10.244.1.3
# Name:   web-pods.default.svc.cluster.local
# Address: 10.244.2.3   (pod IPs, for example)`,
        blocks: [...actors(['tool', 'dns']), ...records([...BASE, 'web', 'p1', 'p2', 'p3'], ['p1', 'p2', 'p3'])],
        links: [ask],
        rows: [
          WEB,
          recRow('web-pods.default.svc.cluster.local', '10.244.1.2', 'headless: a pod', 'live'),
          recRow('web-pods.default.svc.cluster.local', '10.244.1.3', 'headless: a pod', 'live'),
          recRow('web-pods.default.svc.cluster.local', '10.244.2.3', 'headless: a pod', 'live'),
        ],
      },
      {
        title: 'Outside names go upstream',
        body: `<p>CoreDNS reads its settings from the <em>Corefile</em> in a ConfigMap, one plugin per line. <code>kubernetes cluster.local</code> answers cluster names from the API. <code>forward . /etc/resolv.conf</code> sends every other name to the DNS servers of the node CoreDNS runs on, which is where <code>www.example.com</code> went.</p>
<p><code>cache 30</code> keeps answers for up to 30 seconds. To change how the whole cluster resolves names, you edit this ConfigMap; the <code>reload</code> plugin picks up the change.</p>`,
        code: `kubectl -n kube-system get configmap coredns -o jsonpath='{.data.Corefile}'
# .:53 {
#     ...
#     kubernetes cluster.local in-addr.arpa ip6.arpa { ... }
#     forward . /etc/resolv.conf { ... }
#     cache 30
#     reload
#     ...`,
        blocks: [
          ...actors(['dns']),
          up(true),
          query('q4', 4, 'abs', true, true),
          ...records([...BASE, 'web', 'p1', 'p2', 'p3']),
        ],
        links: [{ id: 'fwd', from: 'dns', to: 'up', kind: 'points' }],
        rows: [
          row(['cluster.local and reverse zones', 'from the API', 'kubernetes plugin'], 'key', 'plugin'),
          row(['every other name', 'from the node’s DNS', 'forward plugin'], 'key', 'plugin'),
          row(['answers', 'kept up to 30 s', 'cache plugin'], 'key', 'plugin'),
        ],
      },
    ],
  },
  takeaways: [
    'CoreDNS runs in kube-system behind the kube-dns Service and builds its answers from Services and EndpointSlices it watches.',
    'A Service is <name>.<namespace>.svc.cluster.local; the pod’s search list lets code use web or web.prod.',
    'With ndots:5, any name with fewer than five dots tries every search domain first, so one outside lookup can cost four queries or more.',
    'A trailing dot, or a lower ndots in dnsConfig, sends outside names straight out.',
    'A headless Service (clusterIP: None) answers with the IPs of its ready pods instead of one cluster IP.',
  ],
  further: [
    {
      label: 'Kubernetes: DNS for Services and Pods',
      href: 'https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/',
    },
    {
      label: 'Kubernetes: debugging DNS resolution',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/',
    },
    { label: 'resolv.conf(5) — Linux manual page', href: 'https://man7.org/linux/man-pages/man5/resolv.conf.5.html' },
    {
      label: 'kubeadm’s CoreDNS manifests (source)',
      href: 'https://github.com/kubernetes/kubernetes/blob/master/cmd/kubeadm/app/phases/addons/dns/manifests.go',
    },
  ],
};
