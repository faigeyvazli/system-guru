import type { Block, InspectorRow, RowState } from '@/lib/iso/types';

/** Position of tile `n` (1-based) in a single row of tiles starting at (x0, y0), with the block centred. */
export const slot = (n: number, y0 = 0, x0 = 0) => ({ x: x0 + n - 1 + 0.14, y: y0 + 0.14 });

/** A row version (or any short block) standing on tile `n` of the floor row at y0. */
export const tup = (
  id: string,
  n: number,
  kind: Block['kind'],
  label: string,
  opts: { focus?: boolean; y0?: number; x0?: number } = {},
): Block => ({ id, ...slot(n, opts.y0, opts.x0), kind, label, focus: opts.focus ?? false });

/** A tall pillar for an actor (a session, a snapshot, autovacuum). Stand it off the floor, at negative y. */
export const pillar = (
  id: string,
  x: number,
  y: number,
  label: string,
  opts: { kind?: Block['kind']; h?: number; focus?: boolean } = {},
): Block => ({
  id,
  x,
  y,
  w: 0.56,
  d: 0.56,
  h: opts.h ?? 1.4,
  kind: opts.kind ?? 'txn',
  label,
  focus: opts.focus ?? false,
});

/** One inspector row. */
export const row = (cells: string[], state: RowState, label?: string): InspectorRow =>
  label ? { cells, state, label } : { cells, state };
