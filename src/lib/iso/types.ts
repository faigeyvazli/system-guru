/**
 * Data model for isometric lesson scenes.
 *
 * A scene is one or more fixed floors plus an ordered list of steps.
 * Each step is a complete snapshot of what is on the stage. The stage diffs
 * consecutive steps by `id`: new ids drop in, missing ids sink out, ids that
 * moved glide, ids that changed `kind` recolour. Lessons never animate by hand.
 */

/** Visual role of a block. Colours live in src/styles/iso.css, default legend words in ./labels.ts. */
export type BlockKind =
  | 'live' // a committed, visible row version
  | 'new' // written by a transaction that has not committed
  | 'expiring' // still visible, but an open transaction has replaced or deleted it
  | 'dead' // no snapshot can see it any more
  | 'frozen' // marked visible to everyone, its xmin no longer compared
  | 'redirect' // HOT-chain redirect line pointer (draw flat)
  | 'pointer' // a line pointer in the page's pointer array (draw flat)
  | 'header' // a page header
  | 'chunk' // a TOAST chunk
  | 'key' // an index entry or index page
  | 'future' // a marker for "in the future" (draw flat)
  | 'txn' // a transaction / session
  | 'snapshot' // a read-only snapshot
  | 'course-postgres' // a module of a course on the progress map: the course's header cube colours
  | 'course-messaging'
  | 'course-redis'
  | 'course-kubernetes'
  | 'course-observability'
  | 'neutral';

export interface Block {
  id: string;
  /** Grid position of the block's back corner. Fractions are fine. */
  x: number;
  y: number;
  z?: number;
  /** Footprint and height in grid units. Defaults: 0.72 × 0.72 × 0.6 (flat kinds 0.08). */
  w?: number;
  d?: number;
  h?: number;
  kind: BlockKind;
  /**
   * Short label. Blocks under 1 unit tall print it flat on the top face (keep it ≤ 4 chars);
   * taller blocks get it upright above them.
   */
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

export type RowState =
  'live' | 'new' | 'expiring' | 'dead' | 'frozen' | 'redirect' | 'unused' | 'chunk' | 'key' | 'neutral' | 'warning';

/** One row of the inspector table under the stage. `cells` follow `Scene.inspector.columns`. */
export interface InspectorRow {
  cells: string[];
  state: RowState;
  /** Text in the state pill. Defaults to the word for `state` in ./labels.ts. */
  label?: string;
}

/** Language of a step's code panel: SQL dims `--` comments, shell dims `#` comments. */
export type CodeLang = 'sql' | 'shell';

/**
 * A question asked before a step plays, while the previous step is still on stage (`steps[n].ask` is asked with
 * `steps[n - 1]` drawn). Text fields are trusted HTML from the lesson file: plain words and <code> only.
 */
export interface Question {
  /** choose: answer buttons ("predict the next step"). pick: the reader clicks a block on the stage. */
  kind: 'choose' | 'pick';
  prompt: string;
  /** choose only: 2 to 4 answers, no full stop at the end. */
  options?: string[];
  /** choose: index into options. pick: id of a block on the previous step's stage. */
  answer: number | string;
  /** One sentence, at most 40 words, shown after the reader answers, right or wrong. */
  explain: string;
}

export interface Step {
  title: string;
  /** Trusted HTML authored in the lesson file (short paragraphs, <code>, <em>). */
  body: string;
  /** Optional statement or command shown with the step, in the course's language unless `lang` says otherwise. */
  code?: string;
  /** Language of `code` when it differs from the course's (shell commands in a PostgreSQL lesson). */
  lang?: CodeLang;
  blocks: Block[];
  links?: Link[];
  rows?: InspectorRow[];
  /** Asked before this step plays. Never on the first step. */
  ask?: Question;
}

/** A slab with a grid of tiles. Tiles are numbered 1..cols*rows, row by row, when `numbers` is on. */
export interface Floor {
  x: number;
  y: number;
  cols: number;
  rows: number;
  /** Written on the floor plane along its front edge. */
  label?: string;
  /**
   * Print tile numbers on the slab's faces: columns on the front face and, on multi-row floors, rows on the
   * right face. Default true.
   */
  numbers?: boolean;
  /** Column labels on the front face, one per column. Default 1, 2, 3, … */
  colLabels?: string[];
  /** Row labels on the right face (multi-row floors), one per row, back to front. Default 1, 2, 3, … */
  rowLabels?: string[];
}

/**
 * A switch between two values of one setting. The lesson's own steps are the first value; `steps` lists, by 1-based
 * step number, the whole steps that differ under the second. Each keeps the block ids of the step it replaces where
 * the block is the same physical thing, so the stage morphs. Helpers and rules: src/lib/iso/whatif.ts.
 */
export interface WhatIf {
  /** The setting's name, shown in mono: 'fillfactor', 'work_mem'. */
  label: string;
  /** [the lesson's own value, the other value], shown on the two buttons. */
  options: [string, string];
  /** Step number (1-based) → the whole step under the other value. Never has an `ask`. */
  steps: Record<number, Step>;
}

export interface Scene {
  /** Shorthand for a single floor at the origin. Ignored when `floors` is set. */
  cols?: number;
  rows?: number;
  floorLabel?: string;
  floors?: Floor[];
  /** Legend entries. Default: every kind used in the scene, with its default word. */
  legend?: { kind: BlockKind; label: string }[];
  /** The table under the stage. Omit for scenes without one (the home page loop). */
  inspector?: {
    title: string;
    /** Short note on where the numbers come from, e.g. "from heap_page_items()". HTML allowed. */
    hint?: string;
    /** Column headers, not counting the state pill column that is always last. */
    columns: string[];
  };
  /** An optional what-if switch (see WhatIf). */
  whatIf?: WhatIf;
  steps: Step[];
}
