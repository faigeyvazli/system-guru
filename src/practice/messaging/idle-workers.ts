import type { Situation } from '../types';

export const idleWorkers: Situation = {
  slug: 'idle-workers',
  title: 'One worker is drowning and four have nothing to do',
  topic: 'Consumers',
  level: 'Mid',
  minutes: 5,
  summary: 'A backlog of slow jobs built up, and the workers added to help stay idle.',
  prompt: `<p>We resize images from a RabbitMQ queue. Each job takes about 2 seconds. This morning 10,000 jobs were waiting and one worker was running, so we started four more. They connected without errors, and they do nothing. The first one is still working through its jobs.</p><p>Why do the new workers get no work?</p>`,
  evidence: [
    {
      label: 'Ten minutes after starting the four workers',
      text: `$ rabbitmqctl list_queues name type messages_ready \\
    messages_unacknowledged consumers
resize   classic   0   9700   5

$ rabbitmqctl list_channels name messages_unacknowledged prefetch_count
worker-1   9700   0
worker-2   0      0
worker-3   0      0
worker-4   0      0
worker-5   0      0`,
    },
  ],
  hint: 'No message is ready, and 9,700 are not acknowledged. Where are those messages right now?',
  covers: [
    'All 9,700 messages have already been delivered to worker-1 and wait in its memory',
    'Prefetch is 0, which means no limit, so the queue pushed everything to the only consumer',
    'New consumers get only messages that are still ready, and there are none',
    'Fix: a small prefetch; for jobs of 2 seconds, 1 or 2',
    'Now: restart worker-1, so its messages return to the queue and are shared',
  ],
  answer: `<p>The jobs are no longer waiting in the queue. RabbitMQ pushes messages to consumers, and <em>prefetch</em> limits how many a consumer may hold without acknowledging them. Here it is 0, which means no limit. When worker-1 was alone, the queue sent it everything. The other four came later, and nothing was left to give them.</p><p>To fix it now, I would stop worker-1. When its connection closes, everything it has not acknowledged goes back to the queue, and the restarted workers share it. The job it is working on may run twice, so resizing must be safe to repeat.</p><p>Before the restart I would set a prefetch. With jobs of 2 seconds, fetching one more over the network costs nothing by comparison, so 1 or 2 is right: a free worker takes the next job. For very short jobs I would go higher, perhaps 100 to 300, so a worker does not wait for the network between messages.</p><p>With five workers, 9,700 jobs take about 65 minutes instead of more than five hours.</p>`,
  proof: {
    intro: 'Set the limit on the channel before consuming, then watch the messages spread out.',
    code: `# in the worker, before it starts to consume (Python, pika)
#   channel.basic_qos(prefetch_count=1)

rabbitmqctl list_channels name messages_unacknowledged prefetch_count
# worker-1   1   1
# worker-2   1   1   ...

rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged consumers`,
  },
  weak: {
    says: '"The queue should share messages fairly; I would add more workers."',
    why: 'RabbitMQ does take turns between the consumers that can accept a message, but only when it delivers one. It does not take delivered messages back while the consumer is connected.',
  },
  followUps: [
    {
      q: 'What does automatic acknowledgement do to this picture?',
      a: "It makes it worse. RabbitMQ counts a message as done when it is sent, so prefetch does not apply, and everything in a crashed worker's memory is lost.",
    },
    {
      q: 'Would a quorum queue behave the same way?',
      a: 'Nearly. It caps prefetch at 2,000 messages, so worker-1 would hold 2,000 and the rest would be shared. For jobs of 2 seconds that is still far too many.',
    },
    {
      q: 'Some jobs take 1 second and some take 10 minutes. What changes?',
      a: 'Even a prefetch of 2 can leave a short job stuck behind a long one. I would use 1, or give long jobs a queue and workers of their own.',
    },
  ],
  lessons: ['acks-prefetch', 'at-least-once', 'backpressure'],
  sources: [
    { label: 'RabbitMQ: consumer prefetch', href: 'https://www.rabbitmq.com/docs/consumer-prefetch' },
    { label: 'RabbitMQ: acknowledgements and prefetch', href: 'https://www.rabbitmq.com/docs/confirms' },
  ],
};
