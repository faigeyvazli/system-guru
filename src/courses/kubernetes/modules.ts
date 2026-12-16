import type { Module } from '../types';

/** The 8 modules from docs/curricula/kubernetes.md, in reading order, with the lessons not written yet. */
export const modules: Module[] = [
  {
    id: 'containers',
    number: '01',
    title: 'What a container is',
    blurb: 'Namespaces, cgroups and image layers: what a container is to Linux, and what a pod adds.',
    planned: [
      'A container is a process with walls',
      'Limits the kernel enforces',
      'An image is a stack of layers',
      'What a pod adds to a container',
    ],
  },
  {
    id: 'control-plane',
    number: '02',
    title: 'The control plane',
    blurb: 'The API server, controllers, the scheduler and the kubelet: how a manifest becomes running pods.',
    planned: [
      'Every change goes through the API server',
      'Controllers keep fixing the difference',
      'How a pod gets a node',
      'What runs on every node',
      'Watching instead of asking again',
    ],
  },
  {
    id: 'workloads',
    number: '03',
    title: 'Running workloads',
    blurb: 'Deployments, rolling updates, StatefulSets, DaemonSets and Jobs, and what each keeps true.',
    planned: [
      'A Deployment is a stack of ReplicaSets',
      'Replacing pods without downtime',
      'Pods that keep their names',
      'One pod per node, and work that finishes',
    ],
  },
  {
    id: 'health',
    number: '04',
    title: 'Health and restarts',
    blurb: 'Probes, restarts and shutdown: how Kubernetes decides a pod is healthy and how it stops one.',
    planned: ['Ready is not the same as alive', 'Why a pod keeps restarting', 'Leaving without dropping requests'],
  },
  {
    id: 'resources',
    number: '05',
    title: 'CPU and memory',
    blurb: 'Requests, limits, OOM kills, CPU throttling and autoscaling.',
    planned: [
      'Requests reserve, limits cap',
      'When a node runs out of memory',
      'A CPU limit slows you, it does not kill you',
      'Adding pods when load grows',
    ],
  },
  {
    id: 'networking',
    number: '06',
    title: 'Networking',
    blurb: 'Pod IPs, Services, cluster DNS, traffic from outside, and network policies.',
    planned: [
      'Every pod gets its own IP',
      'A stable address for pods that move',
      'Finding a service by name',
      'Traffic from outside the cluster',
      'Who may talk to whom',
    ],
  },
  {
    id: 'config',
    number: '07',
    title: 'Configuration, storage and access',
    blurb: 'ConfigMaps and Secrets, volumes that outlive a pod, and who may change what.',
    planned: ['Settings and secrets as objects', 'Disks that outlive a pod', 'Who is allowed to do what'],
  },
  {
    id: 'operations',
    number: '08',
    title: 'Operating a cluster',
    blurb: 'Draining nodes, placing pods, reading what went wrong, and keeping etcd safe.',
    planned: [
      'Taking a node out for repair',
      'Keeping pods apart or together',
      'Reading what went wrong',
      'Lose etcd and you lose the cluster',
    ],
  },
];
