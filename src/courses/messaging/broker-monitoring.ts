import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: a Kafka cluster of three brokers in the back, one floor each, one tile per partition of the topic
 * `orders` (replication factor 2). A block is a replica: r1b3 = partition 1's replica on broker 3, labelled L
 * (leader) or F (follower). In front, a RabbitMQ queue `tasks` (t0…t6): ready messages and, at the head,
 * delivered ones not yet acknowledged; the pillar `node` is the RabbitMQ node. Values are examples.
 */

const BX = [0, 4, 8];
const QY = 4;
const PARTS = ['p0', 'p1', 'p2'];

type RState = 'lead' | 'sync' | 'behind' | 'down';
const KIND: Record<RState, Block['kind']> = {
  lead: M.message,
  sync: M.replica,
  behind: M.inflight,
  down: M.gone,
};

/** Replica placement: partition → [leader broker, follower broker], brokers 1…3. */
const HOME: Record<number, [number, number]> = { 0: [1, 2], 1: [2, 3], 2: [3, 1] };

/** Every replica, healthy unless `over` says otherwise (key: replica id, e.g. r1b3). */
const cluster = (over: Record<string, RState> = {}, focus: string[] = []): Block[] =>
  Object.entries(HOME).flatMap(([p, brokers]) =>
    brokers.map((b, i) => {
      const id = `r${p}b${b}`;
      const state = over[id] ?? (i === 0 ? 'lead' : 'sync');
      const label = state === 'lead' ? 'L' : state === 'down' ? '' : 'F';
      return tup(id, Number(p) + 1, KIND[state], label, { x0: BX[b - 1], focus: focus.includes(id) });
    }),
  );

/** RabbitMQ queue: `unacked` delivered messages at the head, then `ready` ones. */
const queue = (unacked: number, ready: number, focus = false): Block[] =>
  Array.from({ length: unacked + ready }, (_, i) =>
    tup(`t${i}`, i + 1, i < unacked ? M.inflight : M.message, '', { y0: QY, focus }),
  );

const producer = (focus = false) => pillar('prod', 1.0, -2.2, 'producer', { kind: M.producer, h: 1.3, focus });
const node = (focus = false) => pillar('node', 9.4, QY - 0.2, 'node', { kind: M.broker, h: 1.4, focus });

const link = (id: string, from: string, to: string, kind: Link['kind'] = 'points'): Link => ({ id, from, to, kind });

const metric = (name: string, now: string, normal: string, ok = true, label = ok ? 'normal' : 'alert') =>
  row([name, now, normal], ok ? 'live' : 'warning', label);
const info = (name: string, now: string, normal: string, state: InspectorRow['state'] = 'neutral', label = 'info') =>
  row([name, now, normal], state, label);

export const lesson: Lesson = {
  slug: 'broker-monitoring',
  module: 'running',
  title: 'What to watch on a broker',
  summary:
    'Break a three-broker Kafka cluster one step at a time and a RabbitMQ node under load, and see which number moves for each fault: under-replicated and offline partitions, ISR changes, request time, queue depth, alarms and file descriptors. These are the metrics, alarms and health checks to monitor.',
  minutes: 12,
  versions: 'Kafka 4.2 to 4.4, RabbitMQ 4.3 and 4.4',
  prerequisites: ['When the broker says "written"', 'How far behind is the consumer', 'When consumers cannot keep up'],
  scene: {
    floors: [
      { x: BX[0], y: 0, cols: 3, rows: 1, label: 'broker 1', colLabels: PARTS },
      { x: BX[1], y: 0, cols: 3, rows: 1, label: 'broker 2', colLabels: PARTS },
      { x: BX[2], y: 0, cols: 3, rows: 1, label: 'broker 3', colLabels: PARTS },
      { x: 0, y: QY, cols: 8, rows: 1, label: 'rabbitmq · queue tasks', numbers: false },
    ],
    legend: legend(
      ['message', 'leader · ready'],
      ['replica', 'follower in sync'],
      ['inflight', 'behind · unacked'],
      ['gone', 'broker down'],
      ['producer', 'producer'],
      ['broker', 'RabbitMQ node'],
    ),
    inspector: {
      title: 'Signals',
      hint: 'MBean names and normal values from the Kafka monitoring docs; RabbitMQ fields from its monitoring guide; values are examples',
      columns: ['metric', 'now', 'normal'],
    },
    steps: [
      {
        title: 'A number with a normal value',
        body: `<p>Brokers publish a <em>metric</em> for almost everything they do: a number, updated all the time, that a monitoring system reads every 15 to 60 seconds. Kafka exposes its metrics over JMX, Java's standard way to read values from a running process; remote JMX is off until you set <code>JMX_PORT</code>.</p>
<p>The Kafka docs list a normal value for the important ones, and for most of the signals in this lesson it is 0. Here every partition has a leader and an in-sync follower.</p>`,
        code: `JMX_PORT=9999 bin/kafka-server-start.sh config/server.properties`,
        blocks: [...cluster(), producer(), ...queue(0, 2), node()],
        rows: [
          metric('UnderReplicatedPartitions', '0', '0'),
          metric('OfflinePartitionsCount', '0', '0'),
          metric('IsrShrinksPerSec', '0', '0'),
        ],
      },
      {
        title: 'A follower falls behind',
        body: `<p>Broker 3 gets slow, and its copy of partition 1 stops keeping up. The leader on broker 2 removes it from the ISR, the in-sync replicas that an <code>acks=all</code> write waits for. Partition 1 is now <em>under-replicated</em>: it has fewer in-sync replicas than replicas.</p>
<p>Broker 2 reports this in its <code>UnderReplicatedPartitions</code> metric, now 1. Any value above 0 that lasts means data has fewer safe copies than you planned.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --under-replicated-partitions
# Topic: orders  Partition: 1  Leader: 2  Replicas: 2,3  Isr: 2 ...
# MBean: kafka.server:type=ReplicaManager,name=UnderReplicatedPartitions`,
        blocks: [...cluster({ r1b3: 'behind' }, ['r1b3']), producer(), ...queue(0, 2), node()],
        links: [link('fetch', 'r1b2', 'r1b3', 'sees')],
        rows: [
          metric('UnderReplicatedPartitions', '1 on broker 2', '0', false),
          metric('OfflinePartitionsCount', '0', '0'),
        ],
      },
      {
        title: 'The ISR shrinks and grows back',
        body: `<p>When the follower dropped out, <code>IsrShrinksPerSec</code> on broker 2 counted one shrink. Broker 3 catches up, rejoins, and <code>IsrExpandsPerSec</code> counts one expansion. Both are <em>rates</em>, events per second, and the docs expect both to be 0 apart from a broker going down and coming back.</p>
<p>A replica that keeps leaving and rejoining keeps both rates above zero. That usually points at a slow disk or network on one broker, before anything fails outright.</p>`,
        code: `kafka-jmx.sh \\
  --jmx-url service:jmx:rmi:///jndi/rmi://localhost:9999/jmxrmi \\
  --object-name kafka.server:type=ReplicaManager,name=IsrExpandsPerSec \\
  --attributes Count,OneMinuteRate --one-time true`,
        blocks: [...cluster({}, ['r1b3']), producer(), ...queue(0, 2), node()],
        rows: [
          metric('IsrShrinksPerSec', '1 event', '0', false, 'changed'),
          metric('IsrExpandsPerSec', '1 event', '0', false, 'changed'),
          metric('UnderReplicatedPartitions', '0', '0'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Broker 3 stops. It leads partition 2, whose follower on broker 1 is in sync. What happens to partition 2?',
          options: [
            'It stays offline until broker 3 returns',
            'The controller first copies it to broker 2',
            'The follower on broker 1 becomes leader',
          ],
          answer: 2,
          explain:
            'Any replica in the ISR can be elected leader, so the controller moves leadership to broker 1 and clients keep working on partition 2.',
        },
        title: 'A broker goes down',
        body: `<p>Broker 3 stops. It led partition 2, so the controller makes the in-sync follower on broker 1 the new leader. That is a <em>leader election</em>, counted by <code>LeaderElectionRateAndTimeMs</code>, which the docs expect to be non-zero when brokers fail.</p>
<p>Partition 1 lost its follower and partition 2 its second copy. Both are under-replicated now, reported by their leaders on brokers 2 and 1. Clients keep working; the cluster is one failure away from trouble.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --under-replicated-partitions
# Topic: orders  Partition: 1  Leader: 2  Replicas: 2,3  Isr: 2 ...
# Topic: orders  Partition: 2  Leader: 1  Replicas: 3,1  Isr: 1 ...`,
        blocks: [
          ...cluster({ r1b3: 'down', r2b3: 'down', r2b1: 'lead' }, ['r2b1']),
          producer(),
          ...queue(0, 2),
          node(),
        ],
        rows: [
          metric('UnderReplicatedPartitions', '1 on b1, 1 on b2', '0', false),
          metric('LeaderElectionRateAndTimeMs', '1 election', 'non-zero on failure', false, 'election'),
          metric('OfflinePartitionsCount', '0', '0'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'Broker 2 fails too. Which of its replicas can the cluster lose without a partition going offline?',
          answer: 'r0b2',
          explain:
            'Partition 0 keeps its leader on broker 1, so losing its follower on broker 2 only leaves it under-replicated, while partition 1 loses its only live copy and goes offline.',
        },
        title: 'A partition with no leader',
        body: `<p>Broker 2 fails too. Partition 0 still has its leader on broker 1. Partition 1 has no live replica left, so it has no leader: it is an <em>offline partition</em>. Producers cannot write to it and consumers cannot read it.</p>
<p>The active controller counts these in its <code>OfflinePartitionsCount</code> metric. Its normal value is 0, and anything else deserves an alert that wakes someone up.</p>`,
        code: `kafka-topics.sh --bootstrap-server localhost:9092 \\
  --describe --unavailable-partitions
# Topic: orders  Partition: 1  Leader: none  Replicas: 2,3 ...
# MBean: kafka.controller:type=KafkaController,name=OfflinePartitionsCount`,
        blocks: [
          ...cluster({ r0b2: 'down', r1b2: 'down', r1b3: 'down', r2b3: 'down', r2b1: 'lead' }, ['r1b2', 'r1b3']),
          producer(),
          ...queue(0, 2),
          node(),
        ],
        rows: [
          metric('OfflinePartitionsCount', '1', '0', false, 'page'),
          metric('UnderReplicatedPartitions', '2 on b1', '0', false),
        ],
      },
      {
        title: 'Requests that take longer',
        body: `<p>Brokers 2 and 3 are back. Health is also about speed: <code>TotalTimeMs</code> for <code>request=Produce</code> is the time a produce request spends in the broker, its <em>request latency</em>. The docs split it into time in the queue, at the leader, waiting for followers, and sending the reply.</p>
<p>Waiting for followers is non-zero only with <code>acks=all</code>. If <code>RequestHandlerAvgIdlePercent</code> drops below 0.3, the request threads are busy most of the time.</p>`,
        code: `kafka-jmx.sh \\
  --jmx-url service:jmx:rmi:///jndi/rmi://localhost:9999/jmxrmi \\
  --object-name 'kafka.network:type=RequestMetrics,name=TotalTimeMs,request=Produce' \\
  --one-time true`,
        blocks: [...cluster({}, ['r0b1']), producer(true), ...queue(0, 2), node()],
        links: [link('produce', 'prod', 'r0b1'), link('replicate', 'r0b1', 'r0b2', 'sees')],
        rows: [
          info('TotalTimeMs (Produce)', '12 ms', 'your own baseline'),
          info('RemoteTimeMs (Produce)', '7 ms', 'non-zero with acks=all'),
          metric('RequestHandlerAvgIdlePercent', '0.62', 'above 0.3'),
        ],
      },
      {
        title: 'Queue depth and two rates',
        body: `<p>On RabbitMQ the first signals are per queue: <code>messages_ready</code> and <code>messages_unacknowledged</code>, whose sum is the depth. Next to them sit two <em>message rates</em>: publishes per second and deliveries per second. If publishing stays above delivering, the depth grows.</p>
<p>Here 120 messages a second come in and 80 go out. The Kafka equivalent is consumer lag, and the consumer, not the broker, publishes it as <code>records-lag-max</code>.</p>`,
        code: `rabbitmqctl list_queues name messages_ready \\
  messages_unacknowledged
# name   messages_ready  messages_unacknowledged
# tasks  5               2`,
        blocks: [...cluster(), producer(), ...queue(2, 5, true), node(true)],
        rows: [
          info('messages_ready', '5', 'small and steady', 'live', 'ready'),
          info('messages_unacknowledged', '2', 'capped by prefetch', 'new', 'unacked'),
          metric('publish vs deliver rate', '120/s vs 80/s', 'about equal', false, 'growing'),
        ],
      },
      {
        title: 'Alarms and file descriptors',
        body: `<p>Each RabbitMQ node reports <code>mem_alarm</code> and <code>disk_free_alarm</code>. Either one blocks every publishing connection in the cluster, so both belong on a dashboard. So does <code>fd_used</code> against <code>fd_total</code>: a <em>file descriptor</em> is the operating system's handle for an open file or network connection.</p>
<p>A node close to its limit refuses new client connections. The production checklist asks for at least 50,000 descriptors.</p>`,
        code: `rabbitmq-diagnostics -q check_local_alarms
echo $?
# 0: no alarm on this node; non-zero: an alarm is in effect`,
        blocks: [...cluster(), producer(), ...queue(2, 5), node(true)],
        rows: [
          metric('mem_alarm', 'false', 'false'),
          metric('disk_free_alarm', 'false', 'false'),
          info('fd_used / fd_total', '310 / 65536', 'far below the limit', 'live', 'normal'),
        ],
      },
      {
        title: 'Health checks and Prometheus',
        body: `<p>A <em>health check</em> is a command that exits with a non-zero code when something is wrong, so a load balancer or orchestrator can act on it. <code>check_running</code> and <code>check_local_alarms</code> are the usual pair.</p>
<p>For graphs, RabbitMQ ships the <code>rabbitmq_prometheus</code> plugin, which serves metrics on port 15692 for Prometheus to scrape every 15 to 30 seconds. Kafka ships no Prometheus endpoint; its metrics leave through JMX or a pluggable metrics reporter.</p>`,
        code: `rabbitmq-diagnostics -q check_running && \\
  rabbitmq-diagnostics -q check_local_alarms

rabbitmq-plugins enable rabbitmq_prometheus
curl -s localhost:15692/metrics | head -n 3`,
        blocks: [...cluster(), producer(), ...queue(2, 5), node(true)],
        rows: [
          info('check_running', 'exit 0', 'node is up', 'live', 'pass'),
          info('check_local_alarms', 'exit 0', 'no alarm', 'live', 'pass'),
          info('Prometheus endpoint', ':15692/metrics', 'scrape 15–30 s'),
        ],
      },
    ],
  },
  takeaways: [
    'Alert on Kafka partitions first: UnderReplicatedPartitions and OfflinePartitionsCount should be 0, and an offline partition can be neither written nor read.',
    'IsrShrinksPerSec and IsrExpandsPerSec should be 0 outside broker restarts; a replica that keeps leaving and rejoining the ISR is a warning before a failure.',
    'Request time (TotalTimeMs) and handler idle time (RequestHandlerAvgIdlePercent above 0.3) show a broker that is slow before it is down.',
    'On RabbitMQ watch queue depth, publish against deliver rates, memory and disk alarms and file descriptors; consumer lag is the Kafka counterpart of depth.',
    'rabbitmq-diagnostics checks exit non-zero on trouble; the rabbitmq_prometheus plugin serves metrics on port 15692.',
  ],
  further: [
    { label: 'Kafka monitoring: common metrics', href: 'https://kafka.apache.org/44/operations/monitoring/' },
    { label: 'RabbitMQ monitoring and health checks', href: 'https://www.rabbitmq.com/docs/monitoring' },
    { label: 'RabbitMQ with Prometheus', href: 'https://www.rabbitmq.com/docs/prometheus' },
    { label: 'RabbitMQ production checklist', href: 'https://www.rabbitmq.com/docs/production-checklist' },
  ],
};
