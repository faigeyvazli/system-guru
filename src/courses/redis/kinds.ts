import type { BlockKind } from '@/lib/iso/types';

/**
 * The Redis course draws with the stage's existing colours under its own words. Use these names in lesson files
 * (`R.key`, not `'key'`) so every lesson means the same thing by the same colour, and give each scene a legend with
 * `legend(...)`.
 *
 * Two pairs are too close to share a lesson (palette test, ΔE < 15): `slot` with `replica`, and `marker` with
 * `client`.
 */
export const R = {
  /** A key in the keyspace, or an entry that points to a value (a hash-table bucket, a dict entry). */
  key: 'key',
  /** Stored data: a value, an element, a field, a member, a score. */
  value: 'live',
  /** A key or field with a deadline (TTL): the value colour with a dashed outline. */
  ttl: 'expiring',
  /** Written but not yet safe: in a buffer, not yet fsynced, not yet on a replica, queued in MULTI. */
  pending: 'new',
  /** Gone: expired, evicted, deleted, freed, rewritten away. */
  gone: 'dead',
  /** A copy on a replica. Do not use it in a lesson with `slot`. */
  replica: 'frozen',
  /** A position: a hash slot or slot range, a replication offset, a cursor. Draw it flat. Not with `replica`. */
  slot: 'redirect',
  /** Something on disk: an RDB file, an AOF record, a manifest. */
  file: 'chunk',
  /** A plain marker (a boundary, an empty place). Draw it flat. Do not use it in a lesson with `client`. */
  marker: 'pointer',
  /** A client connection or application (pillar). */
  client: 'txn',
  /** The Redis server, a node, a primary (pillar or block). */
  server: 'header',
  /** Another process or thread: a forked child, a background thread, Sentinel, an I/O thread (pillar). */
  helper: 'snapshot',
  /** Something that will happen later: a deadline, a scheduled job, a waiting request. Draw it flat. */
  later: 'future',
  /** Anything else. */
  other: 'neutral',
} as const satisfies Record<string, BlockKind>;

export type RedisKind = keyof typeof R;

/** Default legend words; a lesson may pass its own words for the kinds it uses. */
export const R_WORD: Record<RedisKind, string> = {
  key: 'key',
  value: 'value',
  ttl: 'has a TTL',
  pending: 'not yet safe',
  gone: 'gone',
  replica: 'replica copy',
  slot: 'slot',
  file: 'on disk',
  marker: 'marker',
  client: 'client',
  server: 'server',
  helper: 'helper',
  later: 'later',
  other: 'other',
};

/** A scene legend from Redis names, in the order given: legend('client', ['value', 'stored']). */
export const legend = (...entries: (RedisKind | [RedisKind, string])[]) =>
  entries.map((e) => {
    const [name, label] = Array.isArray(e) ? e : [e, R_WORD[e]];
    return { kind: R[name], label };
  });
