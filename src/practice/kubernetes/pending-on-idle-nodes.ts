import type { Situation } from '../types';

export const pendingOnIdleNodes: Situation = {
  slug: 'pending-on-idle-nodes',
  title: 'A new pod finds no room on nodes that do almost nothing',
  topic: 'Scheduling',
  level: 'Mid',
  minutes: 6,
  summary: 'A pod has been Pending for 20 minutes, although the nodes use a tenth of their CPU.',
  prompt: `<p>We deployed a small new service. Its pod requests half a CPU and has been <code>Pending</code> for 20 minutes. Our dashboard says the three nodes are about 10% busy, so a colleague suspects a bug in the scheduler.</p><p>What do these outputs tell you, and what would you change?</p>`,
  evidence: [
    {
      label: 'The event, real use, and what is allocated',
      text: `$ kubectl events --for pod/coupons-5d7c9b6f88-q8r2w
Warning  FailedScheduling  0/3 nodes are available: 3 Insufficient cpu. ...

$ kubectl top nodes            # each node has 3920m allocatable CPU
NAME       CPU(cores)
worker-1   410m
worker-2   380m
worker-3   350m

$ kubectl describe nodes | grep -A5 'Allocated resources'   # CPU lines only
worker-1   cpu   3800m (96%)
worker-2   cpu   3700m (94%)
worker-3   cpu   3600m (91%)`,
    },
    {
      label: 'The services already running',
      text: `21 pods, each with the CPU request from our template: 500m
Highest use of any of them in the last 14 days:      90m`,
    },
  ],
  hint: 'Two of these outputs measure different things. Which one does the scheduler read?',
  covers: [
    'The scheduler adds up requests, never real use',
    'Free to promise: 120m, 220m and 320m; the pod needs 500m on one node',
    'The nodes are full on paper because every service copied a request of 500m and uses 90m at most',
    'Now: lower the request of one or two services, or add a node',
    'For good: set requests from measured use, with some headroom, and review them',
  ],
  answer: `<p>The scheduler is right. It does not look at how busy a node is. It adds up the <em>requests</em>, the amounts that pods reserve, and compares the sum with what the node can give, its <em>allocatable</em> amount.</p><p>On paper the nodes are full: 3920m each, with 3800m, 3700m and 3600m reserved. That leaves 120m, 220m and 320m. Together that is 660m, but a pod runs on one node, and none has 500m left.</p><p>In reality they use about a tenth of it. 21 pods reserve 500m each, because the template says so, and none has used more than 90m in two weeks.</p><p>Right now I would lower the request of one or two of those services to 150m. That replaces their pods, and each one gives back 350m. If I must not touch them today, I would add a node.</p><p>For good, I would replace the template number with measured values: the usual peak plus some headroom. The trade-off is that a request is also a guarantee. If I set it too low, a pod gets too little CPU when its neighbours become busy, so I would check latency after each change.</p>`,
  proof: {
    intro: 'Compare what the pods reserve with what they use, then change one service.',
    code: `kubectl get pods -A -o custom-columns=\\
'NAME:.metadata.name,CPU_REQUEST:.spec.containers[*].resources.requests.cpu'
kubectl top pods -A --sort-by=cpu

# changes the pod template, so it starts a rolling update of this service
kubectl set resources deployment/catalog --requests=cpu=150m`,
  },
  weak: {
    says: '"The cluster is full, so I would add nodes."',
    why: 'It unblocks the pod, and as a first step it is fine. As the only step, you pay for more machines that are 10% busy, and the next 500m template fills them too.',
  },
  followUps: [
    {
      q: 'Could you simply remove the CPU request?',
      a: 'The pod would be scheduled, but it would have the lowest claim on CPU when the node gets busy. An autoscaler that works on CPU percentage also needs a request to compare with.',
    },
    {
      q: 'Is memory the same story?',
      a: 'The scheduler treats it the same way, but mistakes cost more. A pod short of CPU gets slower. When a node runs out of memory, pods that use more than they requested are the first to be removed.',
    },
    {
      q: 'A cluster autoscaler is installed. Would it have helped?',
      a: 'It reacts to pods that cannot be scheduled, so it would have added a node within minutes. It reads requests too, so it would also hide the wrong numbers and send the bill.',
    },
  ],
  lessons: ['scheduler', 'requests-limits', 'debugging-pods'],
  sources: [
    {
      label: 'Resource management for pods and containers',
      href: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#how-pods-with-resource-requests-are-scheduled',
    },
    {
      label: 'Kubernetes scheduler',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/',
    },
    { label: 'Node autoscaling', href: 'https://kubernetes.io/docs/concepts/cluster-administration/node-autoscaling/' },
  ],
};
