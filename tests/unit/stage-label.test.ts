import { describe, expect, it } from 'vitest';
import { FLAT_LABEL_MAX, flatLabelSize, solid } from '@/lib/iso/stage';

describe('flatLabelSize', () => {
  it('keeps short labels at full size', () => {
    expect(flatLabelSize(0.72, 3)).toBe(FLAT_LABEL_MAX);
    expect(flatLabelSize(9.72, 10)).toBe(FLAT_LABEL_MAX);
  });

  it('shrinks a label that would overflow the top face', () => {
    expect(flatLabelSize(0.72, 4)).toBe(11);
    expect(flatLabelSize(0.72, 5)).toBe(8.8);
    expect(flatLabelSize(0.86, 5)).toBe(10.5);
  });

  it('handles an empty label', () => {
    expect(flatLabelSize(0.72, 0)).toBe(FLAT_LABEL_MAX);
  });
});

describe('solid', () => {
  it('fills in default sizes', () => {
    expect(solid({ id: 'a', x: 0, y: 0, kind: 'live' })).toMatchObject({ w: 0.72, d: 0.72, h: 0.6, z: 0 });
    expect(solid({ id: 'p', x: 0, y: 0, kind: 'pointer' }).h).toBe(0.08);
  });
});
