import type { Course } from '../types';
import { lessons } from './lessons';
import { modules } from './modules';

export const redis: Course = {
  id: 'redis',
  number: '03',
  title: 'Redis inside',
  short: 'Redis',
  brand: 'redis',
  summary:
    'How Redis keeps keys in memory, expires and evicts them, survives a restart, copies data and splits it across nodes, checked against Redis Open Source.',
  status: 'live',
  codeLang: 'shell',
  docs: [{ label: 'Redis docs', href: 'https://redis.io/docs/latest/' }],
  modules,
  lessons,
};
