import type { Course } from '../types';
import { lessons } from './lessons';
import { modules } from './modules';

export const observability: Course = {
  id: 'observability',
  number: '05',
  title: 'Metrics, logs and traces',
  short: 'Observability',
  brand: 'observability',
  summary:
    'How Prometheus stores and queries metrics, why an average hides slow requests, how a trace follows one request, and how to alert without noise, checked against Prometheus and OpenTelemetry.',
  status: 'live',
  codeLang: 'shell',
  docs: [
    { label: 'Prometheus docs', href: 'https://prometheus.io/docs/' },
    { label: 'OpenTelemetry docs', href: 'https://opentelemetry.io/docs/' },
  ],
  modules,
  lessons,
};
