import type { Situation } from '../types';

export const errorsOnEveryDeploy: Situation = {
  slug: 'errors-on-every-deploy',
  title: 'Every deploy costs us a few dozen 502 errors',
  topic: 'Shutdown',
  level: 'Mid',
  minutes: 6,
  summary: 'The new version is fine, yet each rolling update brings a short burst of failed requests.',
  prompt: `<p>We deploy the API several times a day with a rolling update. The new version works. Still, every deploy gives a few dozen 502 errors spread over about a minute, and then it stops. With 6 replicas and readiness probes we expected none.</p><p>I picked one of the pods that was replaced. What goes wrong, and how do you get to zero?</p>`,
  evidence: [
    {
      label: 'One old pod, 10.244.2.31, during the deploy',
      text: `14:02:10.1  kubelet   Stopping container api
14:02:10.1  api       SIGTERM received, 4 requests open, exiting
14:02:10.2  api       process ended
14:02:10.3  ingress   4 x upstream prematurely closed connection
14:02:10.6  ingress   connect() failed (111: Connection refused)
                      upstream: "http://10.244.2.31:8080/orders"
14:02:11.4  ingress   connect() failed (111: Connection refused)
                      upstream: "http://10.244.2.31:8080/cart"
14:02:12.0  ingress   endpoints updated, 10.244.2.31 removed`,
    },
    {
      label: 'Parts of the Deployment',
      text: `readinessProbe:                      # present, works
lifecycle:                           # not set
terminationGracePeriodSeconds: 30    # the default
longest normal request: 15 seconds`,
    },
  ],
  hint: 'Compare the time the process ended with the time the ingress stopped using its address.',
  covers: [
    'Stopping the pod and removing its address happen at the same time, with no order between them',
    'The process was gone at 14:02:10.2, but the ingress used its address until 14:02:12.0',
    'Two faults: 4 open requests were cut off, and new ones were refused',
    'Fix: a <code>preStop</code> sleep of a few seconds, then finish open requests before exiting',
    'The grace period must cover both: 5 seconds of sleep plus 15 of work fit in 30',
  ],
  answer: `<p>The app leaves faster than the news of it. When a pod is deleted, two things start together: the kubelet, the agent on the node, stops the container, and the pod's address is taken out of the Service. Nothing makes the first wait for the second.</p><p>Here the process ended at 14:02:10.2, and the ingress dropped the address at 14:02:12.0. For almost two seconds it sent requests to an address where nobody listened. Before that, the app also cut off 4 open requests, because it exits as soon as it gets <code>SIGTERM</code>, the signal to stop.</p><p>So I need two fixes. First, a <code>preStop</code> hook that sleeps 5 seconds. The hook runs before the signal, so the app keeps serving while the routers catch up. Second, on <code>SIGTERM</code> the app stops accepting connections, finishes what it has, and then exits.</p><p>Both share the grace period, after which the process is killed. 5 seconds plus a 15-second request is 20, so the default of 30 is enough.</p><p>The cost is a slower deploy, at least 5 seconds for each old pod. I would take that. The readiness probe does not help here; it protects the start of a pod, not its end.</p>`,
  proof: {
    intro: 'Add the pause, then deploy while requests are running and count the failures.',
    code: `# the built-in sleep is on by default from 1.30; this starts a rollout
kubectl patch deployment api -p '{"spec":{"template":{"spec":{
  "terminationGracePeriodSeconds": 30,
  "containers":[{"name":"api",
    "lifecycle":{"preStop":{"sleep":{"seconds":5}}}}]}}}}'

# in a second terminal, during the next deploy
while true; do
  curl -s -o /dev/null -w '%{http_code}\\n' https://api.example.com/health
done | grep -v 200`,
  },
  weak: {
    says: '"I would set <code>maxUnavailable</code> to 0."',
    why: 'It keeps enough pods ready during the rollout, which is good, but the old pods still end the same way. Each one that stops still drops its open requests and refuses new ones.',
  },
  followUps: [
    {
      q: 'The app handles SIGTERM, but every pod still takes 30 seconds to stop. Why?',
      a: 'It probably never gets the signal. If the image starts it through a shell, the shell is process 1 and does not pass <code>SIGTERM</code> on. After 30 seconds the container is killed, with exit code 137. The exec form of <code>CMD</code>, or <code>exec</code> in the script, fixes it.',
    },
    {
      q: 'How do you choose the length of the sleep?',
      a: 'From how long the slowest router takes to drop the address. Here it was about 2 seconds, so 5 leaves a margin. A cloud load balancer that sends straight to pods can need much longer, so I would measure it.',
    },
    {
      q: 'Can the ingress just retry on another pod?',
      a: 'For a refused connection that is safe, since the request never arrived. For a connection cut in the middle it is not: the order may already be placed. So retries help, but they do not replace a clean shutdown.',
    },
  ],
  lessons: ['graceful-shutdown', 'rolling-updates', 'ingress-gateway'],
  sources: [
    {
      label: 'Pod termination',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/',
    },
    {
      label: 'Container lifecycle hooks',
      href: 'https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/',
    },
  ],
};
