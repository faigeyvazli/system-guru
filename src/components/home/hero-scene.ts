import type { Block, Scene } from '@/lib/iso/types';

/**
 * The looping visual on the home page. A teaser of what the stage does, not a lesson:
 * no inspector rows, no SQL, four short states that loop cleanly back to the first.
 */

const tup = (id: string, slot: number, kind: Block['kind'], label: string, focus = false): Block => ({
  id,
  x: slot - 1 + 0.14,
  y: 0.14,
  kind,
  label,
  focus,
});

const a = tup('a', 2, 'live', '250');
const b = tup('b', 3, 'live', '75');

export const heroScene: Scene = {
  cols: 6,
  rows: 1,
  floorLabel: 'heap page 0',
  steps: [
    { title: 'A heap page holds row versions', body: '', blocks: [tup('t1', 1, 'live', '100'), a, b] },
    {
      title: 'An UPDATE writes a new version',
      body: '',
      blocks: [tup('t1', 1, 'expiring', '100'), a, b, tup('t4', 4, 'new', '180', true)],
      links: [{ id: 'c', from: 't1', to: 't4', kind: 'ctid' }],
    },
    {
      title: 'After COMMIT the old one is dead',
      body: '',
      blocks: [tup('t1', 1, 'dead', '100', true), a, b, tup('t4', 4, 'live', '180')],
      links: [{ id: 'c', from: 't1', to: 't4', kind: 'ctid' }],
    },
    { title: 'VACUUM clears the space', body: '', blocks: [a, b, tup('t4', 4, 'live', '180')] },
  ],
};
