import type { Course } from '../types';
import { lessons } from './lessons';
import { modules } from './modules';

export const postgres: Course = {
  id: 'postgres',
  number: '01',
  title: 'PostgreSQL internals',
  short: 'PostgreSQL',
  brand: 'postgres',
  summary:
    'Pages, row versions, indexes, the planner, the WAL, locks and replicas: what the server writes for your query, one block at a time.',
  status: 'live',
  codeLang: 'sql',
  docs: [{ label: 'PostgreSQL docs', href: 'https://www.postgresql.org/docs/current/' }],
  modules,
  lessons,
};
