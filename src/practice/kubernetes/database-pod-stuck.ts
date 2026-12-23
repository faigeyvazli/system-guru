import type { Situation } from '../types';

export const databasePodStuck: Situation = {
  slug: 'database-pod-stuck',
  title: 'A node died, and only the database did not come back',
  topic: 'StatefulSets',
  level: 'Senior',
  minutes: 7,
  summary: 'The web pods moved to other nodes in minutes; the database has been down for 50.',
  prompt: `<p>At 02:15 the node <code>worker-3</code> stopped answering. By 02:21 the web pods that ran there had been replaced on other nodes. It is now 03:05, and our PostgreSQL pod <code>db-0</code>, a StatefulSet with one replica and a network disk, still has no replacement.</p><p>You are on call. Why does Kubernetes not move it, and what do you check before you force anything?</p>`,
  evidence: [
    {
      label: 'At 03:05, some rows and columns left out',
      text: `$ kubectl get nodes
NAME       STATUS     AGE    VERSION
worker-1   Ready      212d   v1.35.2
worker-2   Ready      212d   v1.35.2
worker-3   NotReady   212d   v1.35.2

$ kubectl get pods -o wide
NAME                   READY   STATUS        AGE   NODE
db-0                   1/1     Terminating   41d   worker-3
web-5f6b7c8d9-9kx4t    1/1     Terminating   6d    worker-3
web-5f6b7c8d9-c7v2q    1/1     Running       44m   worker-1

$ kubectl get statefulset db
NAME   READY   AGE
db     0/1     41d`,
    },
  ],
  hint: 'The cluster cannot see worker-3. Does that prove that the database there has stopped?',
  covers: [
    'NotReady means no contact; PostgreSQL on worker-3 may still be running and writing',
    'A StatefulSet allows one pod per name, so no new <code>db-0</code> starts while the old one exists',
    'The delete waits for a confirmation from worker-3, which cannot answer',
    'First prove the machine is off, then set the <code>out-of-service</code> taint or force the delete',
    'For good: a replica with failover, since one pod always means an outage here',
  ],
  answer: `<p>Kubernetes is being careful. <code>NotReady</code> only says that the control plane has lost contact with the node. The machine may be dead, or only its network, and then PostgreSQL still runs there.</p><p>After about five minutes the pods on it were marked for deletion. A Deployment starts a replacement without waiting, because web pods are interchangeable. A <em>StatefulSet</em> promises at most one pod with each name. The old <code>db-0</code> stays <code>Terminating</code> until its node confirms that it stopped, and this node cannot. Two databases writing to one disk could destroy the data, so it waits.</p><p>So first I prove that <code>worker-3</code> is off, in the cloud console or by cutting its power. Not by ping. Then I put the <code>out-of-service</code> taint on the node. Kubernetes force-deletes its pods and detaches their disks at once, and <code>db-0</code> starts on another node with the same disk. When the machine is repaired, I remove the taint.</p><p>For good, I would automate that check, or have the cloud replace dead nodes, because deleting the node object frees the pod too. If 50 minutes is too long, one pod is the wrong design: we need a standby with automatic failover, from an operator or a managed database. That costs a second machine and more to operate.</p>`,
  proof: {
    intro: 'Only after the machine is confirmed off.',
    code: `# DANGER: if worker-3 still runs, this can start a second database
# on the same data. Power the machine off first.
kubectl taint nodes worker-3 \\
  node.kubernetes.io/out-of-service=nodeshutdown:NoExecute

kubectl get pod db-0 -o wide -w        # starts on another node

# after the repair: the taint is not removed for you
kubectl taint nodes worker-3 \\
  node.kubernetes.io/out-of-service=nodeshutdown:NoExecute-`,
  },
  weak: {
    says: '"I would run <code>kubectl delete pod db-0 --force</code> right away."',
    why: 'It removes the record, not the process. If only the network failed, the old database keeps running while a new one starts. The command is right only after you know the machine is off, and saying that is the point of the question.',
  },
  followUps: [
    {
      q: 'You force-delete the pod, and the new one hangs in <code>ContainerCreating</code>. Why?',
      a: 'The disk is still attached to the dead node, and a <code>ReadWriteOnce</code> disk belongs to one node at a time. By default Kubernetes waits 6 minutes before it detaches the disk by force. The <code>out-of-service</code> taint skips that wait.',
    },
    {
      q: 'Would 3 replicas in the StatefulSet have been enough?',
      a: 'No. A StatefulSet gives each pod a name and a disk; it does not copy data or choose a new primary. PostgreSQL replication and a tool that promotes a standby do that, often packed in an operator.',
    },
    {
      q: 'Why did the web pods take about six minutes?',
      a: 'The node is marked after about 50 seconds without a report. Every pod then tolerates an unreachable node for 300 seconds by default. For web pods I could shorten that, at the price of needless moves after a short network fault.',
    },
  ],
  lessons: ['statefulsets', 'persistent-volumes', 'controllers'],
  sources: [
    {
      label: 'Force delete StatefulSet pods',
      href: 'https://kubernetes.io/docs/tasks/run-application/force-delete-stateful-set-pod/',
    },
    {
      label: 'Non-graceful node shutdown',
      href: 'https://kubernetes.io/docs/concepts/cluster-administration/node-shutdown/#non-graceful-node-shutdown',
    },
    {
      label: 'Taint-based evictions',
      href: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions',
    },
  ],
};
