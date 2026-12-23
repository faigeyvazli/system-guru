import type { CourseId } from '@/courses/types';
import { kubernetes } from './kubernetes';
import { messaging } from './messaging';
import { observability } from './observability';
import { postgres } from './postgres';
import { redis } from './redis';
import type { PracticeSet } from './types';

/** Every course that has interview situations. Adding a set here creates its pages. */
export const practiceSets: PracticeSet[] = [postgres, messaging, redis, kubernetes, observability];

export const practiceByCourse = new Map<CourseId, PracticeSet>(practiceSets.map((s) => [s.course, s]));
