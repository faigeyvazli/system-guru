import type { Module } from '../types';

/** The eight modules from docs/curricula/messaging.md, in reading order. */
export const modules: Module[] = [
  {
    id: 'why',
    number: '01',
    title: 'Why send a message',
    blurb: 'Calling a service versus leaving it a message, queues versus logs, and what a delivery promise means.',
  },
  {
    id: 'queue',
    number: '02',
    title: 'Inside a queue',
    blurb: 'RabbitMQ from the inside: exchanges, bindings, acknowledgements, dead letters and replicated queues.',
  },
  {
    id: 'log',
    number: '03',
    title: 'Inside a log',
    blurb: 'Kafka from the inside: partitions, offsets, consumer groups, keys, retention and replication.',
  },
  {
    id: 'delivery',
    number: '04',
    title: 'Delivery guarantees',
    blurb: 'Duplicates, retries and exactly-once: what the broker promises and what your code must add.',
  },
  {
    id: 'events',
    number: '05',
    title: 'Events between services',
    blurb: 'Pub-sub fan-out, the outbox, change data capture and event schemas that can change.',
  },
  {
    id: 'coordination',
    number: '06',
    title: 'Coordinating work',
    blurb: 'Choreography and orchestration, sagas that undo work, and an orchestrator that remembers.',
  },
  {
    id: 'realtime',
    number: '07',
    title: 'Real-time to the browser',
    blurb: 'Polling, server-sent events and WebSockets, and fanning one topic out to many open connections.',
  },
  {
    id: 'running',
    number: '08',
    title: 'Running it',
    blurb: 'Consumer lag, backpressure, adding partitions and what to watch.',
  },
];
