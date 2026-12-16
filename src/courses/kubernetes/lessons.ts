import type { Lesson } from '../types';

/**
 * Reading order of the Kubernetes course: every slug in docs/curricula/kubernetes.md, in file order. A lesson is
 * published once src/courses/kubernetes/<slug>.ts exists (it exports `lesson`); the registry below picks the file up
 * and places it here. Set its Status to `live` in the curriculum and take its title out of `planned` in modules.ts.
 */
export const ORDER = [
  // 01 containers
  'namespaces',
  'cgroups',
  'image-layers',
  'pods',
  // 02 control-plane
  'api-server',
  'controllers',
  'scheduler',
  'kubelet',
  'watches',
  // 03 workloads
  'deployments',
  'rolling-updates',
  'statefulsets',
  'daemonsets-jobs',
  // 04 health
  'probes',
  'crashloop',
  'graceful-shutdown',
  // 05 resources
  'requests-limits',
  'oom-eviction',
  'cpu-throttling',
  'autoscaling',
  // 06 networking
  'pod-network',
  'services',
  'cluster-dns',
  'ingress-gateway',
  'network-policies',
  // 07 config
  'configmaps-secrets',
  'persistent-volumes',
  'rbac',
  // 08 operations
  'drain-pdb',
  'placement',
  'debugging-pods',
  'etcd-backups',
];

const files = import.meta.glob<{ lesson: Lesson }>(
  ['./*.ts', '!./index.ts', '!./modules.ts', '!./lessons.ts', '!./kinds.ts'],
  { eager: true },
);
const bySlug = new Map(Object.values(files).map((f) => [f.lesson.slug, f.lesson]));
for (const slug of bySlug.keys())
  if (!ORDER.includes(slug))
    throw new Error(`kubernetes lesson "${slug}" is not in ORDER (src/courses/kubernetes/lessons.ts)`);

/** Published Kubernetes lessons, in reading order. */
export const lessons: Lesson[] = ORDER.flatMap((slug) => bySlug.get(slug) ?? []);
