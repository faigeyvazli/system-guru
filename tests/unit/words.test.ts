import { describe, expect, it } from 'vitest';
import { andList } from '@/lib/words';

describe('andList', () => {
  it('joins words as in a sentence', () => {
    expect(andList([])).toBe('');
    expect(andList(['PostgreSQL'])).toBe('PostgreSQL');
    expect(andList(['PostgreSQL', 'Messaging'])).toBe('PostgreSQL and Messaging');
    expect(andList(['PostgreSQL', 'Messaging', 'Redis'])).toBe('PostgreSQL, Messaging and Redis');
  });
});
