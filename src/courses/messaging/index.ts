import type { Course } from '../types';
import { lessons } from './lessons';
import { modules } from './modules';

export const messaging: Course = {
  id: 'messaging',
  number: '02',
  title: 'Messages and events',
  short: 'Messaging',
  brand: 'messaging',
  summary:
    'Brokers, queues and logs, pub-sub, delivery guarantees, orchestration and real-time updates, checked against Kafka and RabbitMQ.',
  status: 'live',
  codeLang: 'shell',
  docs: [
    { label: 'Apache Kafka docs', href: 'https://kafka.apache.org/documentation/' },
    { label: 'RabbitMQ docs', href: 'https://www.rabbitmq.com/docs' },
  ],
  modules,
  lessons,
};
