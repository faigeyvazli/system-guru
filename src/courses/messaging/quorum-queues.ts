import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, M } from './kinds';

/*
 * Stage: one quorum queue, `orders`, on a three-node cluster. Each node is a floor, a row of tiles holding
 * that node's copy of the queue's log, one tile per message (message n on tile n). The node itself is a
 * pillar left of its floor, labelled with its Raft role. Ids: `<node>-m<n>` is node's copy of message n
 * (teal on the leader, a replica colour on followers, amber while it is on its way); `n1`..`n3` are the nodes;
 * `prod` is the producer; `wait-m5` is message 5 waiting at the producer for a confirm.
 */

type Node = 'n1' | 'n2' | 'n3';
type Role = 'leader' | 'follower' | 'down' | 'alone';
const NODES: Node[] = ['n1', 'n2', 'n3'];
const NAME: Record<Node, string> = { n1: 'rabbit-1', n2: 'rabbit-2', n3: 'rabbit-3' };
const FLOOR: Record<Node, { x: number; y: number }> = {
  n1: { x: 0, y: 0 },
  n2: { x: 0, y: 3 },
  n3: { x: 0, y: 6 },
};

interface NodeState {
  role: Role;
  /** Messages 1..has are stored on this node. */
  has: number;
  /** A message on its way to this node, not written yet. */
  incoming?: number;
  /** Raft term the node knows. */
  term: number;
}
type Cluster = Record<Node, NodeState>;

const ROLE_KIND = { leader: M.broker, follower: M.broker, alone: M.broker, down: M.gone } as const;

const nodePillar = (n: Node, s: NodeState, focus: boolean): Block =>
  pillar(n, FLOOR[n].x - 1.5, FLOOR[n].y + 0.1, s.role === 'alone' ? 'no quorum' : s.role, {
    kind: ROLE_KIND[s.role],
    h: 1.3,
    focus,
  });

const copies = (n: Node, s: NodeState, fresh: number[]): Block[] => {
  if (s.role === 'down') return [];
  const kind = s.role === 'leader' ? M.message : M.replica;
  const out: Block[] = [];
  for (let m = 1; m <= s.has; m++)
    out.push(tup(`${n}-m${m}`, m, kind, `m${m}`, { x0: FLOOR[n].x, y0: FLOOR[n].y, focus: fresh.includes(m) }));
  if (s.incoming)
    out.push(tup(`${n}-m${s.incoming}`, s.incoming, M.inflight, `m${s.incoming}`, { x0: FLOOR[n].x, y0: FLOOR[n].y }));
  return out;
};

const producer = (focus = false): Block => pillar('prod', 2.4, -2.0, 'producer', { kind: M.producer, h: 1.3, focus });

const rows = (c: Cluster): InspectorRow[] =>
  NODES.map((n) => {
    const s = c[n];
    const has = s.role === 'down' ? '—' : s.has === 0 ? 'none' : `m1–m${s.has}`;
    const cells = [NAME[n], s.role === 'down' ? '—' : s.role === 'alone' ? '?' : s.role, has, String(s.term)];
    if (s.role === 'leader') return row(cells, 'live', 'leader');
    if (s.role === 'down') return row(cells, 'dead', 'down');
    if (s.role === 'alone') return row(cells, 'warning', 'no quorum');
    return s.incoming ? row(cells, 'new', 'catching up') : row(cells, 'frozen', 'follower');
  });

interface StepOpts {
  focusNodes?: Node[];
  fresh?: number[];
  /** Arrows: producer to a block, and leader copy to follower copies. */
  links?: Link[];
  producerFocus?: boolean;
  extra?: Block[];
}
const stage = (c: Cluster, o: StepOpts = {}) => ({
  blocks: [
    producer(o.producerFocus),
    ...NODES.map((n) => nodePillar(n, c[n], (o.focusNodes ?? []).includes(n))),
    ...NODES.flatMap((n) => copies(n, c[n], o.fresh ?? [])),
    ...(o.extra ?? []),
  ],
  links: o.links ?? [],
  rows: rows(c),
});

const publish = (leader: Node, m: number): Link => ({
  id: `pub-m${m}`,
  from: 'prod',
  to: `${leader}-m${m}`,
  kind: 'points',
});
const replicate = (from: Node, to: Node, m: number): Link => ({
  id: `rep-${to}-m${m}`,
  from: `${from}-m${m}`,
  to: `${to}-m${m}`,
  kind: 'points',
});

export const lesson: Lesson = {
  slug: 'quorum-queues',
  module: 'queue',
  title: 'A queue that survives a lost node',
  summary:
    'Run one queue on three RabbitMQ nodes, see a publish confirmed only once a majority has it, then stop the node in charge and watch another take over without losing a confirmed message. This is a quorum queue, built on Raft.',
  minutes: 11,
  versions: 'RabbitMQ 4.0 to 4.4',
  prerequisites: [
    'A queue forgets, a log remembers',
    'What "at least once" really promises',
    'Why a consumer says "done"',
  ],
  scene: {
    floors: NODES.map((n) => ({ ...FLOOR[n], cols: 5, rows: 1, numbers: false, label: `${NAME[n]} · orders` })),
    legend: legend(
      'producer',
      ['broker', 'node'],
      ['message', 'on the leader'],
      ['replica', 'on a follower'],
      ['inflight', 'not written yet'],
      ['gone', 'node down'],
    ),
    inspector: {
      title: 'Members of orders',
      hint: 'from <code>rabbitmq-queues quorum_status orders</code>; terms are examples',
      columns: ['node', 'Raft state', 'messages', 'term'],
    },
    steps: [
      {
        title: 'One queue, three copies',
        body: `<p>A <em>quorum queue</em> is a queue that RabbitMQ keeps on several nodes at once; each copy is called a member. Declare a queue of type <code>quorum</code> in a three-node cluster and RabbitMQ creates three members by default, one on each node.</p>
<p>All three hold the same messages in the same order: messages 1 and 2 are on <code>rabbit-1</code>, <code>rabbit-2</code> and <code>rabbit-3</code>. A quorum queue writes every message to disk, whether it was published as persistent or not.</p>`,
        code: `rabbitmqadmin queues declare --name orders --type quorum --durable true
rabbitmqctl list_queues name type messages
# orders  quorum  2`,
        ...stage(
          {
            n1: { role: 'leader', has: 2, term: 1 },
            n2: { role: 'follower', has: 2, term: 1 },
            n3: { role: 'follower', has: 2, term: 1 },
          },
          { focusNodes: ['n1', 'n2', 'n3'] },
        ),
      },
      {
        title: 'One leader, two followers',
        body: `<p>The members keep their copies identical with <em>Raft</em>, a consensus algorithm: a set of rules by which several machines agree on one ordered log. One member is the leader. It accepts every publish and decides the order of messages. The others are followers that copy the leader's log, entry by entry.</p>
<p>Here the leader is on <code>rabbit-1</code>. <code>quorum_status</code> lists each member with its Raft state: one <code>leader</code> and two <code>follower</code>s.</p>`,
        code: `rabbitmq-queues quorum_status orders
# Node Name        Raft State  ...  Term
# rabbit@rabbit-1  leader           1
# rabbit@rabbit-2  follower         1
# rabbit@rabbit-3  follower         1`,
        ...stage(
          {
            n1: { role: 'leader', has: 2, term: 1 },
            n2: { role: 'follower', has: 2, term: 1 },
            n3: { role: 'follower', has: 2, term: 1 },
          },
          { focusNodes: ['n1'], links: [replicate('n1', 'n2', 2), replicate('n1', 'n3', 2)] },
        ),
      },
      {
        title: 'Confirmed once a majority has it',
        body: `<p>The producer publishes message 3 with publisher confirms on. The leader writes it to disk and sends it to both followers. <code>rabbit-2</code> writes it first. Two of three members make a <em>quorum</em>: a majority, more than half the members. Now RabbitMQ sends the confirm.</p>
<p>The copy for <code>rabbit-3</code> is still on its way, and that is fine. A confirmed message is on a majority of the members, and any majority that survives a failure includes at least one of them.</p>`,
        code: `# the producer's channel is in confirm mode (confirm.select);
# basic.ack for message 3 comes back once 2 of 3 members have it
rabbitmqctl list_channels name confirm messages_unconfirmed
# the producer's channel: confirm true, 0 unconfirmed`,
        ...stage(
          {
            n1: { role: 'leader', has: 3, term: 1 },
            n2: { role: 'follower', has: 3, term: 1 },
            n3: { role: 'follower', has: 2, incoming: 3, term: 1 },
          },
          {
            fresh: [3],
            producerFocus: true,
            links: [publish('n1', 3), replicate('n1', 'n2', 3), replicate('n1', 'n3', 3)],
          },
        ),
      },
      {
        ask: {
          kind: 'choose',
          prompt: '<code>rabbit-1</code>, the node with the leader, stops. What do the two followers do?',
          options: [
            'Elect one of the two as leader',
            'Wait for <code>rabbit-1</code> to come back',
            'Each accept publishes on its own',
          ],
          answer: 0,
          explain:
            'The followers stop hearing from the leader and hold an election, and the member that wins becomes the new leader.',
        },
        title: "The leader's node fails",
        body: `<p><code>rabbit-1</code> stops. The followers stop hearing from their leader and hold an election, and <code>rabbit-2</code> wins the vote of <code>rabbit-3</code>. Each election starts a new <em>term</em>, a number Raft raises by one, so every member can tell the old leader from the new one.</p>
<p>Raft only lets a member win if its log holds every committed entry. That is why message 3, already confirmed, is on the new leader. <code>rabbit-3</code> has caught up with it too.</p>`,
        code: `rabbitmqctl -n rabbit@rabbit-1 stop_app
rabbitmq-queues -n rabbit@rabbit-2 quorum_status orders
# rabbit@rabbit-2 is now leader, in term 2`,
        ...stage(
          {
            n1: { role: 'down', has: 3, term: 1 },
            n2: { role: 'leader', has: 3, term: 2 },
            n3: { role: 'follower', has: 3, term: 2 },
          },
          { focusNodes: ['n1', 'n2'] },
        ),
      },
      {
        title: 'The queue keeps serving',
        body: `<p>Clients that were connected to <code>rabbit-1</code> lost their connection and reconnect to another node. The producer publishes message 4. The new leader on <code>rabbit-2</code> writes it and <code>rabbit-3</code> copies it: two of the three members, still a majority, so the confirm arrives as before.</p>
<p>With three members a quorum queue survives one failed node, and with five it survives two. An even number adds no safety: four members still need three to agree.</p>`,
        code: `rabbitmqctl -n rabbit@rabbit-2 list_queues name type messages
# orders  quorum  4`,
        ...stage(
          {
            n1: { role: 'down', has: 3, term: 1 },
            n2: { role: 'leader', has: 4, term: 2 },
            n3: { role: 'follower', has: 4, term: 2 },
          },
          { fresh: [4], producerFocus: true, links: [publish('n2', 4), replicate('n2', 'n3', 4)] },
        ),
      },
      {
        title: 'Old leader returns as follower',
        body: `<p><code>rabbit-1</code> starts again. It hears from <code>rabbit-2</code> with a higher term, so it accepts it as leader and rejoins as a follower. Its log is missing message 4, and the leader sends it the entries it lacks until the copies match.</p>
<p>The leader stays on <code>rabbit-2</code>. When failures leave many leaders on one node, <code>rabbitmq-queues rebalance</code> spreads them across the cluster again.</p>`,
        code: `rabbitmqctl -n rabbit@rabbit-1 start_app
rabbitmq-queues rebalance quorum`,
        ...stage(
          {
            n1: { role: 'follower', has: 3, incoming: 4, term: 2 },
            n2: { role: 'leader', has: 4, term: 2 },
            n3: { role: 'follower', has: 4, term: 2 },
          },
          { focusNodes: ['n1'], links: [replicate('n2', 'n1', 4)] },
        ),
      },
      {
        ask: {
          kind: 'choose',
          prompt:
            '<code>rabbit-1</code> and <code>rabbit-3</code> both go down, so <code>rabbit-2</code> is alone. The producer publishes message 5. What happens?',
          options: [
            '<code>rabbit-2</code> writes and confirms it alone',
            'No confirm comes back for message 5',
            '<code>rabbit-2</code> confirms it and copies it later',
          ],
          answer: 1,
          explain:
            'A confirm needs a majority of members, and one of three is not a majority, so the queue stops instead of accepting the message.',
        },
        title: 'Without a majority, it stops',
        body: `<p>Now <code>rabbit-1</code> and <code>rabbit-3</code> both go down. <code>rabbit-2</code> is alone, and one of three is not a majority. The producer publishes message 5 and no confirm comes back. The queue cannot serve consumers either.</p>
<p>The same happens on the small side of a network split. Quorum queues choose consistency over availability: they stop rather than let two sides accept different messages. Before stopping a node on purpose, check that no queue would lose its majority.</p>`,
        code: `# before stopping a node: exits non-zero if a quorum queue
# would be left without a majority
rabbitmq-queues check_if_node_is_quorum_critical`,
        ...stage(
          {
            n1: { role: 'down', has: 4, term: 2 },
            n2: { role: 'alone', has: 4, term: 2 },
            n3: { role: 'down', has: 4, term: 2 },
          },
          {
            focusNodes: ['n2'],
            producerFocus: true,
            extra: [{ id: 'wait-m5', x: 3.5, y: -1.6, kind: M.inflight, label: 'm5', focus: true }],
            links: [{ id: 'wait', from: 'prod', to: 'wait-m5', kind: 'points' }],
          },
        ),
      },
      {
        title: 'Mirrored classic queues are gone',
        body: `<p>The two nodes come back, the members elect a leader, and the producer publishes message 5 again. This time a majority writes it and the confirm arrives.</p>
<p>Before RabbitMQ 4.0, classic queues could be copied to other nodes for the same purpose. RabbitMQ 4.0 removed <em>classic queue mirroring</em>, and quorum queues replace it. Use them where losing a message costs more than some speed: every publish waits until a majority of members has it on disk.</p>`,
        code: `rabbitmq-queues check_if_cluster_has_classic_queue_mirroring_policy
# exits non-zero if a policy still asks for mirroring
rabbitmq-queues quorum_status orders`,
        ...stage(
          {
            n1: { role: 'follower', has: 5, term: 3 },
            n2: { role: 'leader', has: 5, term: 3 },
            n3: { role: 'follower', has: 5, term: 3 },
          },
          {
            fresh: [5],
            producerFocus: true,
            links: [publish('n2', 5), replicate('n2', 'n1', 5), replicate('n2', 'n3', 5)],
          },
        ),
      },
    ],
  },
  takeaways: [
    'A quorum queue keeps a copy, a member, on several nodes (three by default) and keeps them identical with Raft: one leader takes publishes, followers copy its log.',
    'A publish is confirmed only once a majority of members has it, so a confirmed message survives the loss of a minority.',
    'When the leader fails, the followers elect a new leader in a new term and the queue keeps serving. Three members survive one failure, five survive two.',
    'Without a majority the queue stops: no confirms, no deliveries. Quorum queues choose consistency over availability.',
    'RabbitMQ 4.0 removed classic queue mirroring; quorum queues are the replicated queue type.',
  ],
  further: [
    { label: 'Quorum queues', href: 'https://www.rabbitmq.com/docs/quorum-queues' },
    { label: 'rabbitmq-queues(8)', href: 'https://www.rabbitmq.com/docs/man/rabbitmq-queues.8' },
    { label: 'Raft: In Search of an Understandable Consensus Algorithm', href: 'https://raft.github.io/raft.pdf' },
  ],
};
