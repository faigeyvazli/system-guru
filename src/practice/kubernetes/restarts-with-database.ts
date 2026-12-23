import type { Situation } from '../types';

export const restartsWithDatabase: Situation = {
  slug: 'restarts-with-database',
  title: 'The database was slow for 12 minutes, and the whole site was gone',
  topic: 'Probes',
  level: 'Mid',
  minutes: 6,
  summary: 'A slowdown in one place took down every pod, and the site came back later than the database.',
  prompt: `<p>From 10:00 to 10:12 our database answered slowly, about 3 seconds per query instead of 5 milliseconds. We expected slow pages. Instead all 8 web pods went down, including pages that never use the database, and the last pods came back only at 10:14.</p><p>Here is the state at 10:12. Why did a slow database become a full outage?</p>`,
  evidence: [
    {
      label: 'At 10:12',
      text: `$ kubectl get pods -l app=web          # all 8 look like this
NAME                   READY   STATUS             RESTARTS        AGE
web-84c5f7d9b6-2nq8x   0/1     CrashLoopBackOff   6 (3m20s ago)   5d

$ kubectl events --for pod/web-84c5f7d9b6-2nq8x
Warning  Unhealthy  Liveness probe failed: Get "http://10.244.1.18:8080/health":
                    context deadline exceeded
Normal   Killing    Container web failed liveness probe, will be restarted
Warning  BackOff    Back-off restarting failed container web in pod ...`,
    },
    {
      label: 'The probe, and what /health does',
      text: `livenessProbe:
  httpGet: { path: /health, port: 8080 }
  periodSeconds: 10
  timeoutSeconds: 1
  failureThreshold: 3

GET /health  ->  runs "SELECT 1" on the database, then answers 200`,
    },
  ],
  hint: 'The pods did not crash. Who stopped them, and what question had they failed to answer?',
  covers: [
    'The liveness probe asks the database: 3 seconds per query against a 1-second timeout',
    'Three failures, 10 seconds apart, and the kubelet restarts the container, in all 8 pods at once',
    'A restart cannot repair the database, and it takes away pages that do not need it',
    'The wait between restarts doubles, so the site came back after the database did',
    'Fix: liveness checks only the process itself',
  ],
  answer: `<p>We did this to ourselves. A <em>liveness probe</em> asks "is this process still working?", and when it fails, the kubelet, the agent on each node, restarts the container. Our endpoint asked a different question: "is the database fast?" A query took 3 seconds, the probe waits 1, so after three failures in a row every pod was restarted. All 8 share one database, so they all went together.</p><p>The restarts could not help. The new containers failed the same check about 30 seconds later. Each time Kubernetes waits longer before it starts them again: 10 seconds, 20, 40, up to 5 minutes. That is <code>CrashLoopBackOff</code>, and it is why the pods were still waiting when the database was healthy.</p><p>During the incident I would remove the liveness probe from the Deployment. The rollout brings new pods without the old waiting time.</p><p>For good, <code>/health</code> answers without touching anything outside the process. I would set a short timeout on database calls, so that pages fail quickly instead of hanging, and alert on the database itself.</p><p>The trade-off is that nothing restarts a pod with a broken connection pool. The app has to reconnect by itself, and it should.</p>`,
  proof: {
    intro: 'Stop the restarts first, then give liveness an endpoint of its own.',
    code: `# during the incident: removes the probe and starts a rollout
kubectl patch deployment web --type=json -p '[{"op":"remove",
  "path":"/spec/template/spec/containers/0/livenessProbe"}]'

# afterwards: /livez answers 200 from memory, with no query
kubectl patch deployment web -p '{"spec":{"template":{"spec":{
  "containers":[{"name":"web","livenessProbe":{
    "httpGet":{"path":"/livez","port":8080},
    "periodSeconds":10,"timeoutSeconds":3,"failureThreshold":3}}]}}}}'`,
  },
  weak: {
    says: '"I would raise the probe timeout to 10 seconds."',
    why: 'It would have survived this slowdown and fails in the next one, when the database is down and not just slow. The probe still asks about something a restart cannot repair.',
  },
  followUps: [
    {
      q: 'Should the readiness probe check the database then?',
      a: 'With care. Readiness never restarts anything; it only takes the pod out of the Service. But all pods share the database, so all of them would leave at once and even static pages would fail. I prefer to stay ready and return clear errors.',
    },
    {
      q: 'Do you need a liveness probe at all?',
      a: 'Often not. A process that crashes is restarted without one. A probe helps against a process that hangs, such as a deadlock. If the app cannot get into that state, no probe is safer than a wrong one.',
    },
    {
      q: 'The app needs 2 minutes to start. How do you avoid killing it early?',
      a: 'With a startup probe. Until it has passed once, liveness and readiness checks do not run. With a 10-second period and a threshold of 30, the app gets 300 seconds.',
    },
  ],
  lessons: ['probes', 'crashloop'],
  sources: [
    { label: 'Probes', href: 'https://kubernetes.io/docs/concepts/workloads/pods/probes/' },
    {
      label: 'Configure liveness, readiness and startup probes',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/',
    },
    {
      label: 'Pod lifecycle: container restarts',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#restart-policy',
    },
  ],
};
