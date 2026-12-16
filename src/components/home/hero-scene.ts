import type { Block, Link, Scene } from '@/lib/iso/types';

/**
 * The looping visual on the home page: one short story from each course on one stage. A teaser of what the stage
 * does, not a lesson: no inspector rows, no code.
 *
 * Two floors: a Kafka partition at the back (tiles are offsets 0–5, the producer and consumer stand behind it) and a
 * PostgreSQL heap page in front (tiles are line pointers 1–6). Steps 1–4 change the heap page, steps 5–8 the
 * partition; the heap page keeps its last state while the partition runs, and the loop goes back to the first state.
 */

const PART_Y = 0;
const HEAP_Y = 3;

const block = (id: string, slot: number, y0: number, kind: Block['kind'], label: string, focus = false): Block => ({
  id,
  x: slot - 1 + 0.14,
  y: y0 + 0.14,
  kind,
  label,
  focus,
});
const heap = (id: string, slot: number, kind: Block['kind'], label: string, focus = false) =>
  block(id, slot, HEAP_Y, kind, label, focus);
const msg = (offset: number, kind: Block['kind'] = 'live', focus = false) =>
  block(`m${offset}`, offset + 1, PART_Y, kind, `m${offset}`, focus);
const pillar = (id: string, x: number, label: string, kind: Block['kind'], focus = false): Block => ({
  id,
  x,
  y: PART_Y - 1.8,
  w: 0.56,
  d: 0.56,
  h: 1.3,
  kind,
  label,
  focus,
});

const a = heap('a', 2, 'live', '250');
const b = heap('b', 3, 'live', '75');
const t4 = heap('t4', 4, 'live', '180');
const chain: Link = { id: 'c', from: 't1', to: 't4', kind: 'ctid' };
const producer = (focus = false) => pillar('prod', 0.3, 'producer', 'txn', focus);
const consumer = (focus = false) => pillar('cons', 4.4, 'consumer', 'snapshot', focus);

export const heroScene: Scene = {
  floors: [
    { x: 0, y: PART_Y, cols: 6, rows: 1, label: 'orders · p0', colLabels: ['0', '1', '2', '3', '4', '5'] },
    { x: 0, y: HEAP_Y, cols: 6, rows: 1, label: 'heap page 0' },
  ],
  steps: [
    {
      title: 'A PostgreSQL page holds row versions',
      body: '',
      blocks: [heap('t1', 1, 'live', '100'), a, b, msg(0), msg(1)],
    },
    {
      title: 'An UPDATE writes a new version',
      body: '',
      blocks: [heap('t1', 1, 'expiring', '100'), a, b, heap('t4', 4, 'new', '180', true), msg(0), msg(1)],
      links: [chain],
    },
    {
      title: 'After COMMIT the old one is dead',
      body: '',
      blocks: [heap('t1', 1, 'dead', '100', true), a, b, t4, msg(0), msg(1)],
      links: [chain],
    },
    { title: 'VACUUM clears the space', body: '', blocks: [a, b, t4, msg(0), msg(1)] },
    {
      title: 'A Kafka partition is an append-only log',
      body: '',
      blocks: [a, b, t4, msg(0), msg(1), producer()],
    },
    {
      title: 'A new message takes the next offset',
      body: '',
      blocks: [a, b, t4, msg(0), msg(1), msg(2, 'new', true), producer(true)],
      links: [{ id: 'w', from: 'prod', to: 'm2', kind: 'points' }],
    },
    {
      title: 'A consumer reads from its offset',
      body: '',
      blocks: [a, b, t4, msg(0, 'live', true), msg(1), msg(2), producer(), consumer(true)],
      links: [{ id: 'r', from: 'cons', to: 'm0', kind: 'sees' }],
    },
    {
      title: 'Reading moves the offset, not the data',
      body: '',
      blocks: [a, b, t4, msg(0), msg(1), msg(2, 'live', true), producer(), consumer()],
      links: [{ id: 'r', from: 'cons', to: 'm2', kind: 'sees' }],
    },
  ],
};
