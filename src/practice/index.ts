import type { CourseId } from '@/courses/types';
import { messaging } from './messaging';
import { postgres } from './postgres';
import type { PracticeSet } from './types';

/** Every course that has interview situations. Adding a set here creates its pages. */
export const practiceSets: PracticeSet[] = [postgres, messaging];

export const practiceByCourse = new Map<CourseId, PracticeSet>(practiceSets.map((s) => [s.course, s]));
