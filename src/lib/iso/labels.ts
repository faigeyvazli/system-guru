import type { BlockKind, RowState, Scene } from './types';

/** Default legend words per block kind. A lesson can override them with `Scene.legend`. */
export const KIND_LABEL: Record<BlockKind, string> = {
  live: 'visible',
  new: 'uncommitted',
  expiring: 'being replaced',
  dead: 'dead',
  frozen: 'frozen',
  redirect: 'redirect',
  pointer: 'line pointer',
  header: 'page header',
  chunk: 'TOAST chunk',
  key: 'index entry',
  future: 'the future',
  txn: 'session',
  snapshot: 'snapshot',
  'course-postgres': 'PostgreSQL',
  'course-messaging': 'Messaging',
  'course-redis': 'Redis',
  'course-kubernetes': 'Kubernetes',
  'course-observability': 'Observability',
  neutral: 'other',
};

/** Default words in the inspector's state pill. */
export const STATE_LABEL: Record<RowState, string> = {
  live: 'visible',
  new: 'uncommitted',
  expiring: 'being replaced',
  dead: 'dead',
  frozen: 'frozen',
  redirect: 'redirect',
  unused: 'unused',
  chunk: 'chunk',
  key: 'index',
  neutral: '—',
  warning: 'at risk',
};

/** Legend entries for a scene: explicit, or every kind that appears, in first-seen order. */
export function legendFor(scene: Scene) {
  if (scene.legend) return scene.legend;
  const seen = new Set<BlockKind>();
  for (const step of scene.steps) for (const b of step.blocks) seen.add(b.kind);
  return [...seen].map((kind) => ({ kind, label: KIND_LABEL[kind] }));
}
