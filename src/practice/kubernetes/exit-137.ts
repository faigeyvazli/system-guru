import type { Situation } from '../types';

export const exit137: Situation = {
  slug: 'exit-137',
  title: 'A Java service dies twice a day and leaves no error',
  topic: 'Memory',
  level: 'Mid',
  minutes: 6,
  summary: 'The container restarts in the middle of normal work, and its log just stops.',
  prompt: `<p>Our Java pricing service restarts about twice a day. The log stops in the middle of normal work: no exception, no <code>OutOfMemoryError</code>, no shutdown message. The heap graph never reaches its maximum, so the team ruled out memory. The node has 20 GiB free.</p><p>What killed it, and how do you size it properly?</p>`,
  evidence: [
    {
      label: 'kubectl describe pod, shortened',
      text: `    Command:  java -Xmx1024m -jar pricing.jar
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Tue, 22 Dec 2026 23:48:12 +0000
      Finished:     Wed, 23 Dec 2026 09:41:07 +0000
    Restart Count:  12
    Limits:
      memory:  1Gi`,
    },
    {
      label: 'The JVM’s own numbers, one minute before the end',
      text: `heap in use                              780 MiB   (max 1024)
metaspace and compiled code              160 MiB
thread stacks, direct buffers, GC data    80 MiB`,
    },
  ],
  hint: 'Add up the last table, and compare the sum with the limit, not with the heap maximum.',
  covers: [
    '137 is 128 + 9: the kernel killed the process with <code>SIGKILL</code>, so it could log nothing',
    'It used 780 + 160 + 80 = 1020 MiB of a 1024 MiB limit',
    'The container limit counts all memory of the process, and <code>-Xmx</code> caps only the heap',
    'The free memory on the node does not matter; the limit is the container’s own',
    'Fix: leave room between heap and limit, and alert on use against the limit',
  ],
  answer: `<p>It was memory, but not the heap. Exit code 137 is 128 plus 9, and signal 9 is <code>SIGKILL</code>. The reason says <code>OOMKilled</code>: the container reached its memory limit, and the kernel ended it at once. That is why there is no message.</p><p>The heap is only part of a Java process. Heap, class data, compiled code, thread stacks and buffers add up to 780 + 160 + 80, so 1020 MiB, right under the limit of 1024. Java saw a heap with 244 MiB to spare and no reason to collect harder. With <code>-Xmx</code> equal to the limit, this had to happen.</p><p>The 20 GiB free on the node do not help, because the limit belongs to the container.</p><p>I would raise the limit to 1536 MiB, set the request to the same value, and keep the heap maximum. In the worst case that is 1024 plus 240, so 1264 MiB, with some 270 to spare. The cost is half a gibibyte more per pod. If memory is tight, I would shrink the heap instead and watch garbage collection.</p><p>Then I would alert when memory use passes 90% of the limit, and check that the part outside the heap does not keep growing, which would be a leak.</p>`,
  proof: {
    intro: 'Read the end of the last run, compare use with the limit, then make room.',
    code: `kubectl get pod -l app=pricing -o jsonpath=\\
'{.items[0].status.containerStatuses[0].lastState.terminated.reason}'
# OOMKilled

kubectl exec deploy/pricing -- \\
  cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max

# starts a rolling update
kubectl set resources deployment/pricing \\
  --requests=memory=1536Mi --limits=memory=1536Mi`,
  },
  weak: {
    says: '"It ran out of memory, so I would raise <code>-Xmx</code>."',
    why: 'That makes it worse. A larger heap inside the same limit leaves even less for the rest of the process, so the kernel steps in sooner. The limit has to be larger than the heap, by a measured amount.',
  },
  followUps: [
    {
      q: 'What if you set neither <code>-Xmx</code> nor anything else?',
      a: 'A current JVM reads the container limit and, at this size, takes a quarter of it as the maximum heap. That is safe but wasteful. <code>-XX:MaxRAMPercentage</code> changes the share, so the heap follows the limit when you change it.',
    },
    {
      q: 'Does 137 always mean out of memory?',
      a: 'No, only <code>SIGKILL</code>. A container that does not stop within its grace period also ends with 137. The reason tells them apart: <code>OOMKilled</code> or <code>Error</code>.',
    },
    {
      q: 'Would removing the limit solve it?',
      a: 'The container could then grow until the node runs short, and its neighbours would be at risk too. For memory I keep a limit: one pod that restarts is better than a node in trouble.',
    },
  ],
  lessons: ['oom-eviction', 'cgroups', 'requests-limits'],
  sources: [
    {
      label: 'Assign memory resources to containers and pods',
      href: 'https://kubernetes.io/docs/tasks/configure-pod-container/assign-memory-resource/',
    },
    {
      label: 'Resource management for pods and containers',
      href: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
    },
    {
      label: 'The java command: -Xmx and MaxRAMPercentage',
      href: 'https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html',
    },
  ],
};
