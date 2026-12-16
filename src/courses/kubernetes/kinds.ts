import type { BlockKind } from '@/lib/iso/types';

/**
 * The Kubernetes course draws with the stage's existing colours under its own words. Use these names in lesson
 * files (`K.pod`, not `'live'`) so every lesson means the same thing by the same colour, and give each scene a
 * legend with `legend(...)`.
 *
 * Two pairs are too close to share a lesson (palette test, ΔE < 15): `layer` with `address`, and `marker` with
 * `client`.
 */
export const K = {
  /** Running and ready: a pod, a container, a process, an endpoint that serves traffic. */
  pod: 'live',
  /** Not ready yet: pending, being created, starting, not passing its readiness probe, waiting to be scheduled. */
  pending: 'new',
  /** On its way out: terminating, draining, being evicted (the running colour with a dashed outline). */
  ending: 'expiring',
  /** Gone or failed: deleted, evicted, OOM-killed, crashed, completed and removed. */
  gone: 'dead',
  /** An API object: a Deployment, a ReplicaSet, a Service, a ConfigMap, a namespace, a Linux namespace. */
  object: 'key',
  /** Stored data: an etcd record, a volume, a Secret's bytes, a file on disk. */
  data: 'chunk',
  /** A read-only layer: an image layer, an immutable copy. Do not use it in a lesson with `address`. */
  layer: 'frozen',
  /** An address or a pointer: an IP, a port, a DNS name, a selector match, a resource version. Draw it flat. */
  address: 'redirect',
  /** A plain marker (a boundary, an empty place). Draw it flat. Do not use it in a lesson with `client`. */
  marker: 'pointer',
  /** A user or a client: kubectl, an app sending requests, a CI job (pillar). */
  client: 'txn',
  /** A control-plane or node component: the API server, etcd, the scheduler, a controller, the kubelet (pillar). */
  control: 'snapshot',
  /** A node or a machine (pillar or block). */
  node: 'header',
  /** Something that will happen later: a deadline, a backoff timer, a scheduled job. Draw it flat. */
  later: 'future',
  /** Anything else. */
  other: 'neutral',
} as const satisfies Record<string, BlockKind>;

export type KubernetesKind = keyof typeof K;

/** Default legend words; a lesson may pass its own words for the kinds it uses. */
export const K_WORD: Record<KubernetesKind, string> = {
  pod: 'running',
  pending: 'pending',
  ending: 'terminating',
  gone: 'gone',
  object: 'object',
  data: 'stored',
  layer: 'layer',
  address: 'address',
  marker: 'marker',
  client: 'client',
  control: 'component',
  node: 'node',
  later: 'later',
  other: 'other',
};

/** A scene legend from Kubernetes names, in the order given: legend('client', ['pod', 'ready']). */
export const legend = (...entries: (KubernetesKind | [KubernetesKind, string])[]) =>
  entries.map((e) => {
    const [name, label] = Array.isArray(e) ? e : [e, K_WORD[e]];
    return { kind: K[name], label };
  });
