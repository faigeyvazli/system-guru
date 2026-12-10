/**
 * Data model for isometric lesson scenes.
 *
 * A scene is a fixed floor (cols × rows tiles) plus an ordered list of steps.
 * Each step is a complete snapshot of what is on the stage. The stage diffs
 * consecutive steps by `id`: new ids drop in, missing ids sink out, ids that
 * moved glide, ids that changed `kind` recolour. Lessons never animate by hand.
 */

/** Visual role of a block. Colours live in src/styles/iso.css. */
export type BlockKind =
  | 'live' // committed, visible tuple
  | 'new' // written by an in-progress transaction
  | 'expiring' // xmax set by an in-progress transaction
  | 'dead' // no snapshot can see it any more
  | 'redirect' // HOT-chain redirect line pointer (flat)
  | 'txn' // a transaction / session pillar
  | 'snapshot' // a read-only snapshot pillar
  | 'index' // index entry
  | 'neutral';

export interface Block {
  id: string;
  /** Grid position of the block's back corner. Fractions are fine. */
  x: number;
  y: number;
  z?: number;
  /** Footprint and height in grid units. Defaults: 0.72 × 0.72 × 0.6. */
  w?: number;
  d?: number;
  h?: number;
  kind: BlockKind;
  /** Short upright label drawn above the block (keep under ~8 chars). */
  label?: string;
  /** Pulse an outline to draw the eye. */
  focus?: boolean;
}

export type LinkKind = 'ctid' | 'sees' | 'points';

/** A curved arrow between the top faces of two blocks. */
export interface Link {
  id: string;
  from: string;
  to: string;
  kind: LinkKind;
}

/** One row of the tuple inspector table under the stage. */
export interface TupleRow {
  ctid: string;
  xmin: string;
  xmax: string;
  data: string;
  state: 'live' | 'new' | 'expiring' | 'dead' | 'redirect' | 'unused';
}

export interface Step {
  title: string;
  /** Trusted HTML authored in the lesson file (short paragraphs, <code>, <em>). */
  body: string;
  /** Optional SQL shown with the step. `--` comments are dimmed. */
  sql?: string;
  blocks: Block[];
  links?: Link[];
  tuples?: TupleRow[];
}

export interface Scene {
  /** Floor size in tiles. Tiles are numbered 1..cols*rows, row by row. */
  cols: number;
  rows: number;
  /** Label written on the floor plane, e.g. "heap page 0". */
  floorLabel?: string;
  steps: Step[];
}
