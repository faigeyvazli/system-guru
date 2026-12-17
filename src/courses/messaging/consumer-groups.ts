import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: the topic `orders` as a grid, one row per partition (p0 at the back) and one tile per offset. Block ids
 * are positions: p1m2 = partition 1, offset 2. Amber messages have been read by a member but its group has not
 * committed past them yet. The row in front is one partition of `__consumer_offsets`; each block there (k0…k5) is
 * one commit, labelled group letter, partition and offset: B1=3 means group billing, partition 1, next offset 3.
 * Pillars are group members: B1–B4 in the group billing, S1 in the group stats.
 */

const COMMITS_Y = 6;

/** The order each offset holds, per partition. */
const P = [
  ['o1', 'o4', 'o7', 'o10', 'o13'],
  ['o2', 'o5', 'o8', 'o11'],
  ['o3', 'o6', 'o9', 'o12', 'o14'],
];

/** Per partition: [committed offset, position of the member reading it]. */
type Progress = [number, number][];

const topic = (progress: Progress, focus: string[] = []): Block[] =>
  P.flatMap((msgs, p) =>
    msgs.map((v, i) => {
      const [committed, position] = progress[p];
      const id = `p${p}m${i}`;
      const kind = i >= committed && i < position ? M.inflight : M.message;
      return tup(id, i + 1, kind, v, { y0: p, focus: focus.includes(id) });
    }),
  );

const X = { B1: 0.2, B2: 1.4, B3: 2.6, B4: 3.8, S1: 5.3 } as const;
type Member = keyof typeof X;
const member = (id: Member, focus = false) => pillar(id, X[id], -1.7, id, { kind: M.consumer, h: 1.3, focus });

/** A member's dashed arrow to the next message it reads in a partition. */
const next = (m: Member, p: number, offset: number): Link => ({
  id: `n-${m}-${p}`,
  from: m,
  to: `p${p}m${offset}`,
  kind: 'sees',
});

const COMMITS = ['B0=2', 'B1=1', 'B2=2', 'B1=3', 'S0=4', 'S1=3'];
const commits = (count: number, focus: number[] = []): Block[] =>
  COMMITS.slice(0, count).map((label, i) =>
    tup(`k${i}`, i + 1, M.record, label, { y0: COMMITS_Y, focus: focus.includes(i) }),
  );

const part = (
  partition: string,
  owner: string,
  committed: string,
  position: string,
  state: InspectorRow['state'] = 'live',
  label = 'reading',
) => row([partition, owner, committed, position], state, label);

const offsets = ['0', '1', '2', '3', '4', '5'];

export const lesson: Lesson = {
  slug: 'consumer-groups',
  module: 'log',
  title: 'Sharing a topic between consumers',
  summary:
    'Watch one service split a three-partition topic between its copies, hand partitions over as copies come and go, and save its place in an internal topic, while a second service reads the same data on its own. This is a consumer group.',
  minutes: 11,
  versions: 'Kafka 4.2 to 4.4',
  prerequisites: ['A topic is a set of append-only files', 'What "at least once" really promises'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 6, rows: 3, label: 'orders', colLabels: offsets, rowLabels: ['p0', 'p1', 'p2'] },
      { x: 0, y: COMMITS_Y, cols: 6, rows: 1, label: '__consumer_offsets', numbers: false },
    ],
    legend: legend(
      ['message', 'message'],
      ['inflight', 'read, not committed'],
      ['record', 'committed offset'],
      ['consumer', 'group member'],
    ),
    inspector: {
      title: 'Group billing',
      hint: 'what <code>kafka-consumer-groups.sh --describe</code> reports; order values are examples',
      columns: ['partition', 'member', 'committed', 'position'],
    },
    steps: [
      {
        title: 'One group, one member',
        body: `<p>A billing service starts one consumer with <code>group.id=billing</code>. Consumers that share a <code>group.id</code> form a <em>consumer group</em>: together they read the topic once, and they split its partitions between them.</p>
<p>With a single member, B1 gets all three partitions. It has read two messages from p0, one from p1 and two from p2. They are amber: B1 has read them, but the group has not yet saved how far it got.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group billing`,
        blocks: [
          ...topic([
            [0, 2],
            [0, 1],
            [0, 2],
          ]),
          member('B1', true),
        ],
        links: [next('B1', 0, 2), next('B1', 1, 1), next('B1', 2, 2)],
        rows: [part('p0', 'B1', '—', '2'), part('p1', 'B1', '—', '1'), part('p2', 'B1', '—', '2')],
      },
      {
        title: 'Saving the place: a commit',
        body: `<p>Every 5 seconds by default (<code>auto.commit.interval.ms</code>) the consumer sends the group's <em>committed offset</em> for each partition: the offset of the next message to read. Kafka stores each commit as a small record in an internal topic, <code>__consumer_offsets</code>.</p>
<p>B1 commits 2 for p0, 1 for p1 and 2 for p2. If the group restarts, it starts from these offsets. The describe command shows them next to the end of each log; the difference is the lag.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# orders 0          2               5               3
# orders 1          1               4               3
# orders 2          2               5               3`,
        blocks: [
          ...topic([
            [2, 2],
            [1, 1],
            [2, 2],
          ]),
          member('B1'),
          ...commits(3, [0, 1, 2]),
        ],
        links: [next('B1', 0, 2), next('B1', 1, 1), next('B1', 2, 2)],
        rows: [part('p0', 'B1', '2', '2'), part('p1', 'B1', '1', '1'), part('p2', 'B1', '2', '2')],
      },
      {
        title: 'A second member joins',
        body: `<p>A second copy of the billing service starts, B2, with the same <code>group.id</code>. One broker acts as the group's coordinator. It notices the new member and runs a <em>rebalance</em>: it works out a new split of partitions and hands it out.</p>
<p>Here p1 moves to B2, and B1 keeps p0 and p2. B2 has never read p1, so it starts from the group's committed offset for p1, which is 1.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing --members --verbose
# CONSUMER-ID  HOST  CLIENT-ID  #PARTITIONS  ASSIGNMENT
# (B1)         ...   ...        2            orders(0,2)
# (B2)         ...   ...        1            orders(1)`,
        blocks: [
          ...topic([
            [2, 2],
            [1, 1],
            [2, 2],
          ]),
          member('B1'),
          member('B2', true),
          ...commits(3, [1]),
        ],
        links: [next('B1', 0, 2), next('B2', 1, 1), next('B1', 2, 2)],
        rows: [part('p0', 'B1', '2', '2'), part('p1', 'B2', '1', '1', 'new', 'moved'), part('p2', 'B1', '2', '2')],
      },
      {
        title: 'One partition, one member',
        body: `<p>B3 joins and the coordinator moves p2 to it. Now each member reads exactly one partition. That is the rule: within a group, each partition is read by one member at a time, never two.</p>
<p>The rule keeps the order of each partition, because one reader sees its messages in sequence. It also sets the limit on parallel work: a group can have at most as many busy members as the topic has partitions.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing --state
# COORDINATOR (ID)  ASSIGNMENT-STRATEGY  STATE   #MEMBERS
# localhost:9092 (1) ...                 Stable  3`,
        blocks: [
          ...topic([
            [2, 2],
            [1, 1],
            [2, 2],
          ]),
          member('B1'),
          member('B2'),
          member('B3', true),
          ...commits(3),
        ],
        links: [next('B1', 0, 2), next('B2', 1, 1), next('B3', 2, 2)],
        rows: [part('p0', 'B1', '2', '2'), part('p1', 'B2', '1', '1'), part('p2', 'B3', '2', '2', 'new', 'moved')],
      },
      {
        title: 'More members than partitions',
        body: `<p>B4 joins. There are three partitions and now four members, so one member gets nothing. B4 stays in the group, sends heartbeats and waits.</p>
<p>An idle member is not wasted: it is a spare. If another member leaves, the coordinator can hand its partition to B4. But adding a fifth or sixth copy will not make billing read <code>orders</code> any faster. Only more partitions would.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing --members
# CONSUMER-ID  HOST  CLIENT-ID  #PARTITIONS
# (B1)         ...   ...        1
# (B2)         ...   ...        1
# (B3)         ...   ...        1
# (B4)         ...   ...        0`,
        blocks: [
          ...topic([
            [2, 2],
            [1, 3],
            [2, 2],
          ]),
          member('B1'),
          member('B2'),
          member('B3'),
          member('B4', true),
          ...commits(3),
        ],
        links: [next('B1', 0, 2), next('B2', 1, 3), next('B3', 2, 2)],
        rows: [
          part('p0', 'B1', '2', '2'),
          part('p1', 'B2', '1', '3'),
          part('p2', 'B3', '2', '2'),
          part('—', 'B4', '—', '—', 'unused', 'idle'),
        ],
      },
      {
        ask: {
          kind: 'pick',
          prompt: 'B2 crashes before its next commit, and B4 takes over p1. Which message does B4 read first?',
          answer: 'p1m1',
          explain:
            "A new owner starts from the group's committed offset for p1, which is 1, so B4 reads orders 5 and 8 again although B2 had read them.",
        },
        title: 'A member dies, its partition moves',
        body: `<p>B2 had read offsets 1 and 2 of p1 but crashed before the next commit. It stops sending heartbeats. After the session timeout, 45 seconds by default, the coordinator removes it and gives p1 to the spare, B4.</p>
<p>B4 starts from the committed offset, 1, so orders 5 and 8 are read a second time. This is why a group delivers at least once: anything read after the last commit can come again.</p>`,
        code: `# no heartbeat from B2 for 45 s
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \\
  --describe --group billing
# TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# orders 1          1               4               3`,
        blocks: [
          ...topic(
            [
              [2, 2],
              [1, 3],
              [2, 2],
            ],
            ['p1m1', 'p1m2'],
          ),
          member('B1'),
          member('B3'),
          member('B4', true),
          ...commits(3, [1]),
        ],
        links: [next('B1', 0, 2), next('B4', 1, 1), next('B3', 2, 2)],
        rows: [
          part('p0', 'B1', '2', '2'),
          part('p1', 'B4', '1', '1', 'warning', 'reads 1, 2 again'),
          part('p2', 'B3', '2', '2'),
        ],
      },
      {
        title: 'Two ways to rebalance',
        body: `<p>Kafka has two <em>group protocols</em>. In the older classic one, still the client default in Kafka 4.4, a rebalance is a barrier for the whole group: every member must rejoin before the new split takes effect.</p>
<p>The newer consumer protocol, production-ready since Kafka 4.0, lets the coordinator compute the split itself and move only the partitions that change. A partition is taken from its old owner first, then given to the new one; here B1 and B3 kept reading while p1 moved.</p>`,
        code: `kafka-console-consumer.sh --bootstrap-server localhost:9092 \\
  --topic orders --group billing \\
  --command-property group.protocol=consumer`,
        blocks: [
          ...topic(
            [
              [2, 4],
              [3, 3],
              [2, 4],
            ],
            ['p0m4', 'p2m4'],
          ),
          member('B1', true),
          member('B3', true),
          member('B4'),
          ...commits(4, [3]),
        ],
        links: [next('B1', 0, 4), next('B4', 1, 3), next('B3', 2, 4)],
        rows: [part('p0', 'B1', '2', '4'), part('p1', 'B4', '3', '3'), part('p2', 'B3', '2', '4')],
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            'A stats service starts one consumer, S1, with <code>group.id=stats</code>, while billing holds all three partitions. What can S1 read?',
          options: [
            'Nothing until a billing member leaves',
            'Every partition, from its own offsets',
            'Only offsets billing has committed',
          ],
          answer: 1,
          explain:
            "A different group shares nothing with billing, so its only member gets every partition and keeps its own committed offsets next to billing's in <code>__consumer_offsets</code>.",
        },
        title: 'Another group reads on its own',
        body: `<p>A stats service starts with <code>group.id=stats</code>. It is a different group, so it gets every partition again and keeps its own committed offsets, next to billing's in <code>__consumer_offsets</code>.</p>
<p>S1 has read p0 up to offset 4 and p1 up to 3, and starts p2 at offset 0. Billing is not slowed down and nothing is copied: both groups read the same stored messages. Each group reads every message; each member reads only its own partitions.</p>`,
        code: `kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
# billing
# stats`,
        blocks: [
          ...topic([
            [4, 4],
            [3, 3],
            [4, 4],
          ]),
          member('B1'),
          member('B3'),
          member('B4'),
          member('S1', true),
          ...commits(6, [4, 5]),
        ],
        links: [
          next('B1', 0, 4),
          next('B4', 1, 3),
          next('B3', 2, 4),
          next('S1', 0, 4),
          next('S1', 1, 3),
          next('S1', 2, 0),
        ],
        rows: [
          part('p0', 'B1', '4', '4'),
          part('p1', 'B4', '3', '3'),
          part('p2', 'B3', '4', '4'),
          part('p0 (stats)', 'S1', '4', '4', 'key', 'other group'),
          part('p1 (stats)', 'S1', '3', '3', 'key', 'other group'),
          part('p2 (stats)', 'S1', '—', '0', 'key', 'other group'),
        ],
      },
    ],
  },
  takeaways: [
    'Consumers with the same group.id form a consumer group. The group reads each message once; each partition goes to one member at a time.',
    'A group can have at most as many busy members as the topic has partitions. Extra members wait as spares.',
    'When members join, leave or stop sending heartbeats (45 s session timeout by default), the group coordinator rebalances: it moves partitions to other members.',
    'Committed offsets live in the internal topic __consumer_offsets. A new owner starts from the last commit, so anything read after it can be processed twice.',
    'Another group.id reads the same data independently. Kafka 4.0 made the consumer group protocol (group.protocol=consumer) production-ready: the coordinator assigns partitions and moves only those that change.',
  ],
  further: [
    {
      label: 'Kafka docs: consumer rebalance protocol',
      href: 'https://kafka.apache.org/44/operations/consumer-rebalance-protocol/',
    },
    {
      label: 'Kafka docs: managing consumer groups',
      href: 'https://kafka.apache.org/44/operations/basic-kafka-operations/',
    },
    { label: 'Kafka docs: consumer configs', href: 'https://kafka.apache.org/44/configuration/consumer-configs/' },
    {
      label: 'KIP-848: the next generation of the consumer rebalance protocol',
      href: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol',
    },
  ],
};
