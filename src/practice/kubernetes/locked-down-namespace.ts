import type { Situation } from '../types';

export const lockedDownNamespace: Situation = {
  slug: 'locked-down-namespace',
  title: 'We allowed everything on the list, and the shop still stopped',
  topic: 'Network policies',
  level: 'Senior',
  minutes: 6,
  summary: 'A reviewed firewall rule names both services the API calls, yet every call to them fails.',
  prompt: `<p>For an audit we limited what the shop's API pods may connect to. The list is short: the payments service and the database. We wrote one NetworkPolicy, two people reviewed it, and both entries are correct. After it was applied, the API could reach neither.</p><p>We rolled it back. Before we try again: what was wrong, and how do you roll out the next one more safely?</p>`,
  evidence: [
    {
      label: 'The policy in namespace shop',
      text: `kind: NetworkPolicy
metadata: { name: api-egress, namespace: shop }
spec:
  podSelector: { matchLabels: { app: api } }
  policyTypes: [Egress]
  egress:
  - to: [{ podSelector: { matchLabels: { app: payments } } }]
    ports: [{ protocol: TCP, port: 8080 }]
  - to: [{ podSelector: { matchLabels: { app: db } } }]
    ports: [{ protocol: TCP, port: 5432 }]`,
    },
    {
      label: 'From an API pod while it was active',
      text: `log:  Error: getaddrinfo EAI_AGAIN payments
log:  Error: getaddrinfo EAI_AGAIN db

$ curl -s -m 2 -o /dev/null -w '%{http_code}\\n' http://10.244.3.17:8080/health
200        # 10.244.3.17 is a payments pod`,
    },
  ],
  hint: 'One call uses a name and the other an address. What happens before the first packet to payments?',
  covers: [
    'The call by IP works, so the two rules do what they say',
    'The names fail: <code>EAI_AGAIN</code> means that the DNS lookup got no answer',
    'A pod selected by an egress policy may only make the connections some policy allows',
    'DNS is a connection too: to CoreDNS in <code>kube-system</code>, port 53, UDP and TCP',
    'Fix: allow DNS in a second policy for the same pods, then test by name',
  ],
  answer: `<p>The list was complete for the people who wrote it, but not for the pod. Before the API connects to <code>payments</code>, it has to turn that name into an address. It asks <em>CoreDNS</em>, the cluster's DNS server, which runs in another namespace, <code>kube-system</code>.</p><p>As soon as one policy selects a pod for outgoing traffic, everything that no policy allows is blocked. Nobody allowed port 53, so every lookup got no answer. The evidence separates the two: by IP address payments answers 200, by name we get <code>EAI_AGAIN</code>, a failed lookup.</p><p>Policies add up, so I leave this one as it is and add a second one. It lets the API pods reach the CoreDNS pods on port 53, over UDP and TCP, because large answers use TCP.</p><p>For the rollout, I would apply both to a staging namespace with the same policies and run a test that calls each service by name. In production I start with one Deployment. I also list what the pods really connect to beforehand, from the network plugin's flow logs if it has them. People forget DNS, metrics and login services.</p><p>The cost of a strict list is upkeep: every new dependency needs a rule. For an API that handles payments, that is worth it.</p>`,
  proof: {
    intro: 'Allow DNS for the API pods, then test with a name.',
    code: `kubectl apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: api-dns, namespace: shop }
spec:
  # only the API: an empty selector would lock down every pod in shop
  podSelector: { matchLabels: { app: api } }
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector:
        matchLabels: { kubernetes.io/metadata.name: kube-system }
      podSelector:
        matchLabels: { k8s-app: kube-dns }
    ports: [{ protocol: UDP, port: 53 }, { protocol: TCP, port: 53 }]
EOF

kubectl -n shop exec deploy/api -- getent hosts payments`,
  },
  weak: {
    says: '"The policy blocks payments, so I would open all ports to it."',
    why: 'The call by IP address shows that the path to payments is open. A wider rule makes the policy weaker, and the lookup still fails, because it never goes to payments.',
  },
  followUps: [
    {
      q: 'In <code>api-dns</code>, what changes if the <code>podSelector</code> under <code>to</code> gets its own dash?',
      a: 'It becomes a second entry, and entries are alternatives. The rule would then allow any pod in <code>kube-system</code>, or pods labelled <code>kube-dns</code> in <code>shop</code>. Together in one entry, both must match.',
    },
    {
      q: 'DNS is allowed exactly like this, and lookups still fail in one cluster. What could differ?',
      a: 'The pods may not ask CoreDNS directly. With NodeLocal DNSCache they can ask a cache on their own node, at a link-local address such as 169.254.20.10. I would read <code>/etc/resolv.conf</code> in a pod and allow the address it names.',
    },
    {
      q: 'You apply a deny policy and nothing changes at all. Why?',
      a: 'The API server only stores policies; the network plugin enforces them. With a plugin that does not support them, the policy is accepted and does nothing. So I always test that something that should fail does fail.',
    },
  ],
  lessons: ['network-policies', 'cluster-dns'],
  sources: [
    {
      label: 'Network policies',
      href: 'https://kubernetes.io/docs/concepts/services-networking/network-policies/',
    },
    {
      label: 'Debugging DNS resolution',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/',
    },
    { label: 'NodeLocal DNSCache', href: 'https://kubernetes.io/docs/tasks/administer-cluster/nodelocaldns/' },
  ],
};
