import type { Module } from '../types';

/**
 * The planned modules from docs/curricula/messaging.md, in reading order, with the titles of their planned
 * lessons. When a lesson is published, take its title out of `planned` and add the lesson to the course.
 */
export const modules: Module[] = [
  {
    id: 'why',
    number: '01',
    title: 'Why send a message',
    blurb: 'Calling a service versus leaving it a message, queues versus logs, and what a delivery promise means.',
    planned: [
      'Calling a service vs leaving it a message',
      'A queue forgets, a log remembers',
      'What "at least once" really promises',
    ],
  },
  {
    id: 'queue',
    number: '02',
    title: 'Inside a queue',
    blurb: 'RabbitMQ from the inside: exchanges, bindings, acknowledgements, dead letters and replicated queues.',
    planned: [
      'How a message finds its queue',
      'Why a consumer says "done"',
      'Where failed messages go',
      'A queue that survives a lost node',
    ],
  },
  {
    id: 'log',
    number: '03',
    title: 'Inside a log',
    blurb: 'Kafka from the inside: partitions, offsets, consumer groups, keys, retention and replication.',
    planned: [
      'A topic is a set of append-only files',
      'Sharing a topic between consumers',
      'Same key, same order',
      'How long a log keeps messages',
      'When the broker says "written"',
    ],
  },
  {
    id: 'delivery',
    number: '04',
    title: 'Delivery guarantees',
    blurb: 'Duplicates, retries and exactly-once: what the broker promises and what your code must add.',
    planned: [
      'Sending twice without writing twice',
      'Exactly once, inside Kafka',
      'Making the consumer safe to repeat',
      'Retrying without a storm',
      'One bad message stops the line',
    ],
  },
  {
    id: 'events',
    number: '05',
    title: 'Events between services',
    blurb: 'Pub-sub fan-out, the outbox, change data capture and event schemas that can change.',
    planned: [
      'One event, many listeners',
      'Saving and publishing in one step',
      'Reading events from the database log',
      'Changing an event without breaking readers',
    ],
  },
  {
    id: 'coordination',
    number: '06',
    title: 'Coordinating work',
    blurb: 'Choreography and orchestration, sagas that undo work, and an orchestrator that remembers.',
    planned: [
      'Who decides what happens next',
      'Undoing half a business transaction',
      'An orchestrator that survives a crash',
    ],
  },
  {
    id: 'realtime',
    number: '07',
    title: 'Real-time to the browser',
    blurb: 'Polling, server-sent events and WebSockets, and fanning one topic out to many open connections.',
    planned: [
      'Asking again and again',
      'A response that never ends',
      'Both directions on one connection',
      'One topic, ten thousand browsers',
    ],
  },
  {
    id: 'running',
    number: '08',
    title: 'Running it',
    blurb: 'Consumer lag, backpressure, adding partitions and what to watch.',
    planned: [
      'How far behind is the consumer',
      'When consumers cannot keep up',
      'Adding partitions to a busy topic',
      'What to watch on a broker',
    ],
  },
];
