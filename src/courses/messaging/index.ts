import type { Course } from '../types';
import { modules } from './modules';

/** Planned: the course page shows the modules and their planned lessons until the first lesson is published. */
export const messaging: Course = {
  id: 'messaging',
  number: '02',
  title: 'Messages and events',
  short: 'Messaging',
  summary:
    'Brokers, queues and logs, pub-sub, delivery guarantees, orchestration and real-time updates, checked against Kafka and RabbitMQ.',
  status: 'planned',
  codeLang: 'shell',
  docs: [
    { label: 'Apache Kafka docs', href: 'https://kafka.apache.org/documentation/' },
    { label: 'RabbitMQ docs', href: 'https://www.rabbitmq.com/docs' },
  ],
  modules,
  lessons: [],
};
