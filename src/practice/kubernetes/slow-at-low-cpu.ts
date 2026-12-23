import type { Situation } from '../types';

export const slowAtLowCpu: Situation = {
  slug: 'slow-at-low-cpu',
  title: 'A 25 ms calculation takes 113 ms, at 40% CPU',
  topic: 'CPU limits',
  level: 'Senior',
  minutes: 7,
  summary: 'The same code is four times slower in the cluster, and every CPU graph looks relaxed.',
  prompt: `<p>Our quote service splits each calculation over 8 threads. On a test machine without Kubernetes a request takes 25 ms. In the cluster it takes about 113 ms, even at night. Each pod handles 2 requests a second and uses 40% of its CPU limit. The nodes have 16 cores and are mostly idle.</p><p>The team wants more replicas. What do you think?</p>`,
  evidence: [
    {
      label: 'One pod, 10 minutes after it started',
      text: `resources:
  requests: { cpu: 500m }
  limits:   { cpu: "1" }

$ kubectl top pod quote-7b8d9c5f64-w6xtn
NAME                     CPU(cores)   MEMORY(bytes)
quote-7b8d9c5f64-w6xtn   400m         310Mi

$ cat /sys/fs/cgroup/cpu.max
100000 100000

$ cat /sys/fs/cgroup/cpu.stat          # some lines left out
nr_periods 3600        # counted only while the pod is active
nr_throttled 1200`,
    },
  ],
  hint: 'How much CPU time does one request need in total, and how much may the pod use in 100 ms?',
  covers: [
    'A CPU limit is a budget per 100 ms: here 100 ms of CPU time for all threads together',
    'One request needs 8 x 25 = 200 ms of CPU time, twice the budget of a period',
    '8 threads spend 100 ms in 12.5 ms, then all wait until the next period: 100 + 12.5 = 112.5 ms',
    '1,200 requests and 1,200 throttled periods: every request is paused once',
    'Fix: raise or remove the CPU limit, and keep the request',
  ],
  answer: `<p>The average hides it. A CPU limit is not a speed; it is a budget. The kernel gives the pod 100 ms of CPU time in every period of 100 ms, for all its threads together. When that is spent, all of them stop until the next period. This is <em>throttling</em>.</p><p>One request needs 8 times 25, so 200 ms of CPU time. Eight threads burn the first 100 in 12.5 ms and then wait. At 100 ms the budget is refilled, and they finish 12.5 ms later: 112.5 ms, which is what we measure.</p><p>The counters agree. In 10 minutes the pod served about 1,200 requests and was throttled in 1,200 periods, once per request. The average is still low: 2 requests of 200 ms are 400 ms per second, or 400m.</p><p>More replicas do not help, because each request still hits the limit of its own pod. I would raise the limit to 4, a budget of 400 ms per period, double what one request needs. Or I would drop the CPU limit and keep the request, which guarantees the pod its share when the node is busy.</p><p>Without a limit, one pod can take all idle CPU, so speed depends more on the neighbours. For a service that users wait for, I accept that.</p>`,
  proof: {
    intro: 'Measure the share of throttled periods, raise the limit, and compare latency.',
    code: `# share of periods in which each pod ran out of budget
curl -sG http://prometheus:9090/api/v1/query --data-urlencode 'query=
  rate(container_cpu_cfs_throttled_periods_total{container="quote"}[5m])
/ rate(container_cpu_cfs_periods_total{container="quote"}[5m])'

# starts a rolling update
kubectl set resources deployment/quote --requests=cpu=500m --limits=cpu=4`,
  },
  weak: {
    says: '"CPU is at 40%, so it is not CPU. It must be the network or garbage collection."',
    why: 'CPU graphs average over many seconds, and the budget is counted per 100 ms. A pod can stand still during every request and still show 40%. The throttling counters show it; the usage graph cannot.',
  },
  followUps: [
    {
      q: 'Could you fix it in the code instead?',
      a: 'With fewer threads there is less waiting, but no gain. One thread needs 200 ms for the same work and just stays inside the budget. The work is 200 ms of CPU time, so to answer in 25 ms the pod must be allowed to use 8 cores for a moment.',
    },
    {
      q: 'How would a runtime pick the wrong number of threads by itself?',
      a: 'A limit does not hide the cores of the node, so a program that counts them sees 16. Java has read the container limit since version 10, and Go since 1.25. Others need the number set by hand.',
    },
    {
      q: 'When do you keep CPU limits?',
      a: 'For batch jobs that would fill any core, for clusters shared by teams who pay for their share, and where I need the <code>Guaranteed</code> class, which wants limits equal to requests for CPU and memory.',
    },
  ],
  lessons: ['cpu-throttling', 'requests-limits', 'cgroups'],
  sources: [
    {
      label: 'Resource management for pods and containers',
      href: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
    },
    {
      label: 'Linux: control group v2, CPU interface files',
      href: 'https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu-interface-files',
    },
    { label: 'Linux: CFS bandwidth control', href: 'https://docs.kernel.org/scheduler/sched-bwc.html' },
  ],
};
