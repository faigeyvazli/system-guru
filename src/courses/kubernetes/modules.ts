import type { Module } from '../types';

/** The 8 modules from docs/curricula/kubernetes.md, in reading order. */
export const modules: Module[] = [
  {
    id: 'containers',
    number: '01',
    title: 'What a container is',
    blurb: 'Namespaces, cgroups and image layers: what a container is to Linux, and what a pod adds.',
  },
  {
    id: 'control-plane',
    number: '02',
    title: 'The control plane',
    blurb: 'The API server, controllers, the scheduler and the kubelet: how a manifest becomes running pods.',
  },
  {
    id: 'workloads',
    number: '03',
    title: 'Running workloads',
    blurb: 'Deployments, rolling updates, StatefulSets, DaemonSets and Jobs, and what each keeps true.',
  },
  {
    id: 'health',
    number: '04',
    title: 'Health and restarts',
    blurb: 'Probes, restarts and shutdown: how Kubernetes decides a pod is healthy and how it stops one.',
  },
  {
    id: 'resources',
    number: '05',
    title: 'CPU and memory',
    blurb: 'Requests, limits, OOM kills, CPU throttling and autoscaling.',
  },
  {
    id: 'networking',
    number: '06',
    title: 'Networking',
    blurb: 'Pod IPs, Services, cluster DNS, traffic from outside, and network policies.',
  },
  {
    id: 'config',
    number: '07',
    title: 'Configuration, storage and access',
    blurb: 'ConfigMaps and Secrets, volumes that outlive a pod, and who may change what.',
  },
  {
    id: 'operations',
    number: '08',
    title: 'Operating a cluster',
    blurb: 'Draining nodes, placing pods, reading what went wrong, and keeping etcd safe.',
  },
];
