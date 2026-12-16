import type { BlockKind } from '@/lib/iso/types';

/**
 * The messaging course draws with the stage's existing colours under its own words. Use these names in lesson
 * files (`M.message`, not `'live'`) so every lesson means the same thing by the same colour, and give each scene
 * a legend with `legend(...)`.
 *
 * Two pairs are too close to share a lesson (palette test, ΔE < 15): `offset` with `replica`, and `marker` with
 * `producer`.
 */
export const M = {
  /** A message stored and ready to read (in a queue, or in a log below the high watermark). */
  message: 'live',
  /** A message on its way: sent but not confirmed, delivered but not acknowledged, written but not committed. */
  inflight: 'new',
  /** A message that is gone: acknowledged and deleted, expired, compacted away, rolled back. */
  gone: 'dead',
  /** A message parked for later: dead-lettered, waiting for a retry, delayed. */
  parked: 'future',
  /** A copy kept safe on another broker (a follower replica, a quorum member). */
  replica: 'frozen',
  /** A position: a consumer's offset, a committed offset, the high watermark, a cursor. Draw it flat. */
  offset: 'redirect',
  /** A key, a routing key, a binding or a partition choice. */
  key: 'key',
  /** Something the broker keeps about messages: a schema, an outbox row, an idempotency record, a metadata entry. */
  record: 'chunk',
  /** A plain marker (a segment boundary, a slot). Do not use it in a lesson with a producer pillar. */
  marker: 'pointer',
  /** A producer, or any service that sends (pillar). */
  producer: 'txn',
  /** A consumer, or any service that receives (pillar). */
  consumer: 'snapshot',
  /** A broker, an exchange, a coordinator, an orchestrator (pillar or block). */
  broker: 'header',
  /** Anything else: a browser, a database, a client connection. */
  other: 'neutral',
} as const satisfies Record<string, BlockKind>;

export type MessagingKind = keyof typeof M;

/** Default legend words; a lesson may pass its own words for the kinds it uses. */
export const M_WORD: Record<MessagingKind, string> = {
  message: 'message',
  inflight: 'in flight',
  gone: 'gone',
  parked: 'parked',
  replica: 'replica',
  offset: 'offset',
  key: 'key',
  record: 'record',
  marker: 'marker',
  producer: 'producer',
  consumer: 'consumer',
  broker: 'broker',
  other: 'other',
};

/** A scene legend from messaging names, in the order given: legend('producer', ['message', 'stored']). */
export const legend = (...entries: (MessagingKind | [MessagingKind, string])[]) =>
  entries.map((e) => {
    const [name, label] = Array.isArray(e) ? e : [e, M_WORD[e]];
    return { kind: M[name], label };
  });
