import type { Situation } from '../types';

export const publishersBlocked: Situation = {
  slug: 'publishers-blocked',
  title: 'Checkout hangs, although its queue is empty',
  topic: 'Backpressure',
  level: 'Senior',
  minutes: 6,
  summary: 'Publishing to RabbitMQ waits for ever, with no error and no backlog in the order queue.',
  prompt: `<p>Checkout publishes orders to RabbitMQ. Since 16:20 every publish hangs. There is no error in checkout, the broker is up, and the <code>orders</code> queue is empty with 8 healthy consumers.</p><p>These are the first commands you run. What is happening, and how do you get checkout back?</p>`,
  evidence: [
    {
      label: 'On a RabbitMQ node',
      text: `$ rabbitmqctl list_queues name messages_ready consumers
orders      0          8
invoices    3          4
audit       41250000   0

$ rabbitmq-diagnostics alarms
Free disk space alarm on node rabbit@mq-2

$ rabbitmqctl list_connections name state
checkout-1   blocked
checkout-2   blocked
orders-app   running`,
    },
  ],
  hint: 'Checkout is a victim. Look for a queue that nobody reads.',
  covers: [
    'A disk alarm is active, and RabbitMQ blocks every connection that publishes',
    'The alarm covers the whole cluster, whichever queue used the space',
    'The cause is <code>audit</code>: 41 million messages and no consumer',
    'Now: free space by consuming, moving or purging <code>audit</code>, after asking who owns it',
    'For good: a length or age limit on such queues, and alerts on depth, consumers and free disk',
  ],
  answer: `<p>RabbitMQ protects itself. When free disk falls below its limit, or memory use goes above it, the node raises an alarm, and the whole cluster stops reading from connections that publish. They are <em>blocked</em>: no error, just silence. Consumers on their own connections go on, which is why <code>orders</code> is empty.</p><p>Checkout did nothing wrong. The space went to <code>audit</code>, which has 41 million messages and no consumer. Someone probably removed a service and left its queue bound.</p><p>First I would ask who owns <code>audit</code>. If the data is worthless, I purge the queue. If it matters, I start a consumer that moves it to storage, or add disk. When enough space is free, the alarm clears and checkout continues by itself. I would also remove the binding, or the queue fills again.</p><p>Then I would put a limit on every queue that can live without its oldest messages, and alert on queue depth, on queues without consumers, and on free disk long before the alarm. In checkout I would set a timeout on publisher confirms, so it fails clearly instead of hanging.</p>`,
  proof: {
    intro: 'Free the space, then set a limit so that this queue can never do it again.',
    code: `# only after its owner agrees: this deletes every ready message
rabbitmqctl purge_queue audit

# keep at most about 5 GB, and drop the oldest first
rabbitmqctl set_policy audit-limit "^audit$" \\
  '{"max-length-bytes": 5000000000, "overflow": "drop-head"}' \\
  --apply-to queues

rabbitmq-diagnostics check_alarms   # exits non-zero while one is active`,
  },
  weak: {
    says: '"I would restart RabbitMQ," or "I would lower the disk limit."',
    why: 'The messages are on disk, so they are still there after a restart, and the alarm returns. A lower limit gains minutes, and then the disk is really full, which is worse for a broker.',
  },
  followUps: [
    {
      q: 'Why should publishing and consuming use separate connections?',
      a: 'An alarm blocks the whole connection that publishes. If consumers share it, their acknowledgements are not read either, so the queue cannot shrink just when it has to.',
    },
    {
      q: 'Can checkout find out that it is blocked?',
      a: 'Yes. RabbitMQ sends <code>connection.blocked</code> to clients that support it, and <code>connection.unblocked</code> when all alarms clear. Checkout can then stop accepting work or save orders elsewhere.',
    },
    {
      q: 'What would Kafka have done with a topic nobody reads?',
      a: 'It deletes old data by age or size, read or not, 7 days by default. A forgotten topic does not grow for ever, but a slow consumer can lose messages it has not read.',
    },
  ],
  lessons: ['backpressure', 'broker-monitoring', 'queue-vs-log'],
  sources: [
    { label: 'RabbitMQ: memory and disk alarms', href: 'https://www.rabbitmq.com/docs/alarms' },
    { label: 'RabbitMQ: blocked connection notifications', href: 'https://www.rabbitmq.com/docs/connection-blocked' },
    { label: 'RabbitMQ: queue length limit', href: 'https://www.rabbitmq.com/docs/maxlength' },
  ],
};
