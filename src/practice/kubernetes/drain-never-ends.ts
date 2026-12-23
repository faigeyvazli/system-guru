import type { Situation } from '../types';

export const drainNeverEnds: Situation = {
  slug: 'drain-never-ends',
  title: 'Emptying one node has taken three hours and is not done',
  topic: 'Maintenance',
  level: 'Senior',
  minutes: 6,
  summary: 'A security patch needs every node restarted, and the first one never becomes empty.',
  prompt: `<p>We must restart all 12 nodes today for a kernel patch. The first <code>kubectl drain</code> removed 30 pods in two minutes. Since then it has printed the same message for three hours, about one search pod.</p><p>A colleague suggests deleting that pod by hand. Would you? What is going on?</p>`,
  evidence: [
    {
      label: 'The drain, and the search app',
      text: `$ kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
...
evicting pod search/search-6c8d4f7b9d-x2m7k
error when evicting pods/"search-6c8d4f7b9d-x2m7k" -n "search" (will retry
after 5s): Cannot evict pod as it would violate the pod's disruption budget.

$ kubectl -n search get deployment
NAME     READY   UP-TO-DATE   AVAILABLE   AGE
search   2/2     2            2           94d

$ kubectl -n search get pdb
NAME     MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
search   2               N/A               0                     94d`,
    },
  ],
  hint: 'Compare the number of replicas with the minimum in the budget.',
  covers: [
    'A PodDisruptionBudget says how many pods must stay up during planned work',
    '2 replicas and <code>minAvailable: 2</code> allow 0 disruptions, even when all is healthy',
    'Drain asks before each removal, is refused, and retries every 5 seconds, with no time limit',
    'Now: scale search to 3; when the third pod is ready, the drain continues by itself',
    'For good: <code>maxUnavailable: 1</code>, a check for budgets that allow 0, and a drain timeout',
  ],
  answer: `<p>The drain is waiting for permission it can never get. A <em>PodDisruptionBudget</em> says how many pods of an app must stay up during planned work. This one wants 2, and search has exactly 2. Both are healthy, so the number of allowed disruptions is 0, today and every day. Drain asks to evict the pod, is refused, and asks again every 5 seconds. By default it never gives up.</p><p>I would not delete the pod by hand. A delete skips the budget, and search would run on one pod until the replacement is ready. Someone wrote that they need two, so I would ask them why.</p><p>The clean way is to scale search to 3. The new pod goes to another node, because this one is closed for new pods. When it is ready, the budget allows 1 disruption, and the running drain gets its yes at the next retry. After the last node I scale back.</p><p>For good, I would write <code>maxUnavailable: 1</code> instead. It allows one pod at a time at any replica count. With 2 replicas that means one pod serves alone for a moment. If that is too few, search needs 3. I would also check all budgets before maintenance, and give each drain a timeout, so it fails loudly.</p>`,
  proof: {
    intro: 'Find every budget that allows nothing, then make room for this one.',
    code: `kubectl get pdb -A -o custom-columns=\\
NS:.metadata.namespace,NAME:.metadata.name,ALLOWED:.status.disruptionsAllowed \\
  | awk '$3 == 0'

kubectl -n search scale deployment search --replicas=3
kubectl -n search rollout status deployment search
# the waiting drain now continues

# next time: stop with an error after 10 minutes
kubectl drain worker-2 --ignore-daemonsets --delete-emptydir-data --timeout=10m`,
  },
  weak: {
    says: '"I would run the drain with <code>--disable-eviction</code> or <code>--force</code>."',
    why: '<code>--disable-eviction</code> deletes pods without asking any budget, on all 12 nodes, so it can also take a database below its majority. <code>--force</code> does not help at all: it is for pods without a controller.',
  },
  followUps: [
    {
      q: 'The budget looks right, but the pods it covers are crashing. Can they block a drain?',
      a: 'Yes. By default a running pod that is not ready can be evicted only while the app still has enough healthy pods. Setting <code>unhealthyPodEvictionPolicy: AlwaysAllow</code> lets broken pods go, which is what I want in most cases.',
    },
    {
      q: 'Does a budget protect search when a node loses power?',
      a: 'No. It only answers requests to evict. For that case the two pods must run on different nodes, with anti-affinity or a topology spread constraint. The lost pod still counts, so other evictions are refused meanwhile.',
    },
    {
      q: 'What would you do for an app that can only have one replica?',
      a: 'A budget cannot give it zero downtime. Either I have no budget and accept a short gap, or I set <code>maxUnavailable: 0</code> on purpose, so that whoever drains has to talk to the owner first.',
    },
  ],
  lessons: ['drain-pdb', 'placement'],
  sources: [
    {
      label: 'Specifying a disruption budget',
      href: 'https://kubernetes.io/docs/tasks/run-application/configure-pdb/',
    },
    {
      label: 'Safely drain a node',
      href: 'https://kubernetes.io/docs/tasks/administer-cluster/safely-drain-node/',
    },
    {
      label: 'kubectl drain',
      href: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_drain/',
    },
  ],
};
