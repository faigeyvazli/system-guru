import type { Lesson } from './types';
import { lesson as tablePages } from './table-pages';
import { lesson as updateWritesNewRow } from './update-writes-new-row';
import { lesson as vacuumCleansUp } from './vacuum-cleans-up';
import { lesson as xidWraparound } from './xid-wraparound';
import { lesson as toast } from './toast';

/**
 * Every published lesson, in reading order. The plan lives in docs/curriculum.md.
 * Add a lesson: create src/lessons/<slug>.ts (see the new-lesson skill), import it here.
 */
export const lessons: Lesson[] = [tablePages, updateWritesNewRow, vacuumCleansUp, xidWraparound, toast];
