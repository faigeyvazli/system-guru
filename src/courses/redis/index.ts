import type { Course } from '../types';
import { modules } from './modules';

export const redis: Course = {
  id: 'redis',
  number: '03',
  title: 'Redis inside',
  short: 'Redis',
  summary:
    'How Redis keeps keys in memory, expires and evicts them, survives a restart, copies data and splits it across nodes, checked against Redis Open Source.',
  status: 'planned',
  codeLang: 'shell',
  docs: [{ label: 'Redis docs', href: 'https://redis.io/docs/latest/' }],
  modules,
  lessons: [],
};
