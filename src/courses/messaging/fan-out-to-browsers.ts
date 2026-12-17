import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: three rows, back to front. The topic room-42 (one partition), one tile per offset, e1040…e1046.
 * Two gateway servers (gw1 on tiles 1–3, gw2 on tiles 4–6), each a wide block. Six browsers, one tile each:
 * ana, bo and cy are connected to gw-1, dee, eli and fay to gw-2. Real gateways hold thousands of connections;
 * three each stand for them.
 */

const GW_Y = 3;
const BR_Y = 6;
const OFFSETS = ['1040', '1041', '1042', '1043', '1044', '1045', '1046', '1047'];

/** Events on the topic, offsets 1040 up to `last`. */
const log = (last: number, focus: number[] = []): Block[] =>
  OFFSETS.slice(0, last - 1040 + 1).map((o, i) =>
    tup(`e${o}`, i + 1, M.message, 'msg', { focus: focus.includes(Number(o)) }),
  );

const gw = (n: 1 | 2, kind: Block['kind'] = M.consumer, focus = false): Block => ({
  id: `gw${n}`,
  x: 1 + (n - 1) * 3 + 0.14,
  y: GW_Y + 0.14,
  w: 2.72,
  kind,
  label: `gw-${n}`,
  focus,
});

const NAMES = ['ana', 'bo', 'cy', 'dee', 'eli', 'fay'];
const browser = (name: string, kind: Block['kind'] = M.other, focus = false) =>
  tup(name, NAMES.indexOf(name) + 1, kind, name, { y0: BR_Y, x0: 1, focus });
const browsers = (kinds: Partial<Record<string, Block['kind']>> = {}, focus: string[] = []) =>
  NAMES.map((n) => browser(n, kinds[n] ?? M.other, focus.includes(n)));

const push = (from: string, to: string): Link => ({ id: `${from}-${to}`, from, to, kind: 'points' });
const read = (event: number, n: 1 | 2): Link => ({
  id: `e${event}-gw${n}`,
  from: `e${event}`,
  to: `gw${n}`,
  kind: 'sees',
});
const ON_GW1 = ['ana', 'bo', 'cy'];
const ON_GW2 = ['dee', 'eli', 'fay'];
const connections = (gw1: string[], gw2: string[]) => [
  ...gw1.map((b) => push('gw1', b)),
  ...gw2.map((b) => push('gw2', b)),
];

const fact = (name: string, value: string, note: string, state: InspectorRow['state'], label: string) =>
  row([name, value, note], state, label);

export const lesson: Lesson = {
  slug: 'fan-out-to-browsers',
  module: 'realtime',
  title: 'One topic, ten thousand browsers',
  summary:
    'Thousands of open connections are spread over several gateway servers, and every event must reach the right ones. Watch each gateway subscribe for itself, push to its own browsers, track who is online and survive losing a gateway. This is fan-out to connections, with presence.',
  minutes: 12,
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.x with rabbitmqadmin 2, WHATWG HTML (checked 2026-12)',
  prerequisites: [
    'One event, many listeners',
    'Sharing a topic between consumers',
    'A response that never ends',
    'Both directions on one connection',
  ],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, label: 'room-42 · p0', colLabels: OFFSETS },
      { x: 1, y: GW_Y, cols: 6, rows: 1, label: 'gateways', numbers: false },
      { x: 1, y: BR_Y, cols: 6, rows: 1, label: 'open browsers', numbers: false },
    ],
    legend: legend(
      ['message', 'event in the topic'],
      ['consumer', 'gateway'],
      ['other', 'browser, connected'],
      ['inflight', 'browser, reconnecting'],
      ['gone', 'gateway down'],
    ),
    inspector: {
      title: 'Subscriptions and presence',
      hint: 'connection counts and TTLs are examples',
      columns: ['name', 'value', 'note'],
    },
    steps: [
      {
        title: 'Gateways hold the connections',
        body: `<p>One server cannot hold every open browser, so the work is split. A <em>gateway</em> is a server whose job is to keep server-sent event streams or WebSockets open and write events into them. A load balancer spreads new connections over several gateways.</p>
<p>Here gw-1 and gw-2 each hold about 2,500 connections; three browsers stand for each. Chat events for room 42 land in a Kafka topic, <code>room-42</code>, from 1040 on.</p>`,
        code: `# on gw-1 (Linux): open connections on port 443
ss -Htn state established '( sport = :443 )' | wc -l
# 2481`,
        blocks: [...log(1042), gw(1, M.consumer, true), gw(2, M.consumer, true), ...browsers()],
        links: connections(ON_GW1, ON_GW2),
        rows: [
          fact('gw-1', 'about 2,500 connections', 'ana, bo, cy …', 'live', 'up'),
          fact('gw-2', 'about 2,500 connections', 'dee, eli, fay …', 'live', 'up'),
        ],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'Both gateways join one consumer group, <code>gateways</code>, and <code>room-42</code> has one partition. What does each gateway read?',
          options: [
            'One reads every event, the other nothing',
            'Both read every event, one copy each',
            'They split the events, about half each',
          ],
          answer: 0,
          explain:
            'Kafka assigns each partition to exactly one member of a group, so with one partition only one gateway reads and the other sits idle.',
        },
        title: 'One shared group reaches half',
        body: `<p>Suppose both gateways join one consumer group, <code>gateways</code>. Kafka then hands each partition to exactly one member of the group. <code>room-42</code> has one partition, so gw-1 gets it and gw-2 gets nothing.</p>
<p>Event 1043 reaches gw-1 and its browsers. Dee, eli and fay are in the same room but sit on gw-2, and they never see it. Sharing work is the wrong goal here: every gateway needs every event.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group gateways
# one row: room-42, partition 0, owned by gw-1's consumer
# gw-2 owns no partition, so it reads nothing`,
        blocks: [...log(1043, [1043]), gw(1), gw(2, M.consumer, true), ...browsers()],
        links: [read(1043, 1), ...connections(ON_GW1, ON_GW2)],
        rows: [
          fact('group gateways', 'gw-1: room-42 p0', 'gets every event', 'live', 'reading'),
          fact('group gateways', 'gw-2: no partition', 'misses every event', 'warning', 'idle'),
        ],
      },
      {
        title: 'One group per gateway',
        body: `<p>The fix: each gateway uses its own group id, such as <code>gateway-gw-1</code> and <code>gateway-gw-2</code>. The Kafka consumer docs describe exactly this: to get publish-subscribe, give each process its own group, and each one receives every record.</p>
<p>Now event 1043 reaches both gateways. Each group keeps its own committed offset, so a slow gateway falls behind on its own without holding back the other.</p>`,
        code: `# what gw-2 runs, in effect
kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic room-42 --group gateway-gw-2`,
        blocks: [...log(1043, [1043]), gw(1), gw(2, M.consumer, true), ...browsers()],
        links: [read(1043, 1), read(1043, 2), ...connections(ON_GW1, ON_GW2)],
        rows: [
          fact('group gateway-gw-1', 'room-42 p0', 'next offset 1044', 'live', 'reading'),
          fact('group gateway-gw-2', 'room-42 p0', 'next offset 1044', 'live', 'reading'),
        ],
      },
      {
        title: 'The same with RabbitMQ',
        body: `<p>With RabbitMQ the shape is the same. Events go to a <em>fanout exchange</em>, which copies each message to every queue bound to it and ignores the routing key. Each gateway declares its own queue and binds it there.</p>
<p>A gateway can make that queue exclusive: it belongs to its connection and is deleted when that connection closes, so a gateway that dies leaves no queue filling up. Event 1044 reaches both, either way.</p>`,
        code: `rabbitmqadmin exchanges declare --name room-42 \\
  --type fanout --durable true
rabbitmqadmin bindings list
# room-42 → gw-1's queue, room-42 → gw-2's queue`,
        blocks: [...log(1044, [1044]), gw(1), gw(2), ...browsers()],
        links: [read(1044, 1), read(1044, 2), ...connections(ON_GW1, ON_GW2)],
        rows: [
          fact('exchange room-42', 'type fanout', 'one copy per bound queue', 'key', 'fanout'),
          fact('queue of gw-1', 'exclusive', 'gone when gw-1 disconnects', 'live', 'bound'),
          fact('queue of gw-2', 'exclusive', 'gone when gw-2 disconnects', 'live', 'bound'),
        ],
      },
      {
        title: 'Push only to the right sockets',
        body: `<p>Each gateway keeps a map from room to its local connections and writes each event only to those. Bo switched to room 7, so event 1045 skips him. This step is <em>fan-out to connections</em>: one event in, many writes out.</p>
<p>The broker's share stays small. With 4 gateways and 10,000 browsers, it delivers each event 4 times, once per gateway; the gateways do the 10,000 writes.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group gateway-gw-1
# room-42  0  CURRENT-OFFSET 1046  LOG-END-OFFSET 1046  LAG 0`,
        blocks: [...log(1045, [1045]), gw(1), gw(2), ...browsers({}, ['bo'])],
        links: [read(1045, 1), read(1045, 2), ...connections(['ana', 'cy'], ON_GW2)],
        rows: [
          fact('event 1045', 'room 42', 'written to ana, cy, dee, eli, fay', 'live', 'pushed'),
          fact('bo', 'room 7', 'not written', 'neutral', 'skipped'),
          fact('broker copies', '1 per gateway', 'not 1 per browser', 'neutral', 'cost'),
        ],
      },
      {
        title: 'Who is online: presence',
        body: `<p>The app also wants to show who is online. <em>Presence</em> is that list, and it is usually kept as one short-lived record per user, here a Redis key with a 30-second expiry.</p>
<p>The gateway holding the connection rewrites the key every 10 seconds, its heartbeat. Closing a tab, or a gateway crashing, needs no cleanup: the heartbeats stop and the key expires on its own within 30 seconds.</p>`,
        code: `redis-cli SET presence:ana gw-1 EX 30
# OK
redis-cli TTL presence:ana
# (integer) 30`,
        blocks: [...log(1045), gw(1), gw(2), ...browsers({}, ['ana', 'dee'])],
        links: connections(ON_GW1, ON_GW2),
        rows: [
          fact('presence:ana', 'gw-1', 'TTL 30 s, refreshed every 10 s', 'live', 'online'),
          fact('presence:dee', 'gw-2', 'TTL 30 s, refreshed every 10 s', 'live', 'online'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt:
            'gw-2 crashes next. The gateways use each Kafka offset as the event id. Which event is the last one dee received, the bookmark her browser keeps?',
          answer: 'e1045',
          explain:
            'Event 1045 was the last one gw-2 wrote to dee before it crashed, so her browser keeps 1045 and sends it as <code>Last-Event-ID</code> when it reconnects.',
        },
        title: 'A gateway goes down',
        body: `<p>gw-2 crashes. Its 2,500 connections break at once, and its exclusive queue, if it had one, disappears with it. Event 1046 reaches gw-1 only.</p>
<p>The browsers on gw-2 start reconnecting: an <code>EventSource</code> does it by itself, a WebSocket page has to do it in its own code. Nobody updates presence for dee, eli and fay any more, so their keys count down and expire.</p>`,
        code: `redis-cli TTL presence:dee
# (integer) 12
# ... 12 seconds later
redis-cli TTL presence:dee
# (integer) -2      the key no longer exists`,
        blocks: [
          ...log(1046, [1046]),
          gw(1),
          gw(2, M.gone, true),
          ...browsers({ dee: M.inflight, eli: M.inflight, fay: M.inflight }, ['dee', 'eli', 'fay']),
        ],
        links: [read(1046, 1), ...connections(['ana', 'cy'], [])],
        rows: [
          fact('gw-2', 'down', 'connections lost', 'dead', 'down'),
          fact('presence:dee', 'gw-2', 'TTL 12 s, no refresh', 'expiring', 'expiring'),
          fact('dee', 'last event id 1045', 'missed 1046', 'warning', 'reconnecting'),
        ],
      },
      {
        title: 'Resume on another gateway',
        body: `<p>The load balancer sends dee, eli and fay to gw-1. Dee's <code>EventSource</code> sends <code>Last-Event-ID: 1045</code>; the event id is the Kafka offset, which works here because the room has one partition.</p>
<p>gw-1 reads from offset 1046 for her, sends what she missed, then adds her to the live flow, and writes a new presence key. This only works while the topic still keeps those offsets; after retention deletes them, the page must reload the room's state instead.</p>`,
        code: `# what gw-1 does for dee, in effect
kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic room-42 --partition 0 --offset 1046`,
        blocks: [...log(1046, [1046]), gw(1, M.consumer, true), ...browsers({}, ['dee', 'eli', 'fay'])],
        links: [push('gw1', 'ana'), push('gw1', 'cy'), push('gw1', 'dee'), push('gw1', 'eli'), push('gw1', 'fay')],
        rows: [
          fact('dee', 'Last-Event-ID: 1045', 'gw-1 replays from 1046', 'live', 'resumed'),
          fact('presence:dee', 'gw-1', 'TTL 30 s, refreshed again', 'live', 'online'),
          fact('gw-1', 'about 5,000 connections', 'until gw-2 is back', 'warning', 'busy'),
        ],
      },
    ],
  },
  takeaways: [
    'Gateways hold the open browser connections; each one must receive every event, so each subscribes on its own.',
    'In Kafka that means one consumer group per gateway; in RabbitMQ one queue per gateway, bound to a fanout exchange.',
    'The broker delivers once per gateway; the gateway fans each event out to its local connections for that room.',
    'Presence is a short-lived record refreshed by heartbeats, so a crash cleans itself up when the record expires.',
    'A browser that reconnects to another gateway sends its last event id, and that gateway replays from the log.',
  ],
  further: [
    {
      label: 'KafkaConsumer: consumer groups and topic subscriptions',
      href: 'https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html',
    },
    {
      label: 'RabbitMQ: AMQP concepts (fanout exchanges, exclusive queues)',
      href: 'https://www.rabbitmq.com/tutorials/amqp-concepts',
    },
    {
      label: 'WHATWG HTML: server-sent events (Last-Event-ID)',
      href: 'https://html.spec.whatwg.org/multipage/server-sent-events.html',
    },
    { label: 'Redis: SET with EX', href: 'https://redis.io/docs/latest/commands/set/' },
  ],
};
