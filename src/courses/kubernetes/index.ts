import type { Course } from '../types';
import { lessons } from './lessons';
import { modules } from './modules';

export const kubernetes: Course = {
  id: 'kubernetes',
  number: '04',
  title: 'Containers and Kubernetes',
  short: 'Kubernetes',
  brand: 'kubernetes',
  summary:
    'What a container is, how the control plane turns a manifest into running pods, and how pods restart, scale, find each other and keep their data, checked against Kubernetes.',
  status: 'live',
  codeLang: 'shell',
  docs: [{ label: 'Kubernetes docs', href: 'https://kubernetes.io/docs/home/' }],
  modules,
  lessons,
};
