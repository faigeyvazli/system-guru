import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: a cluster of three primaries, one floor per node (A at the back, C in front). On each floor, tiles 1–2
 * hold the node's slot range as one wide flat block; tiles 4–5 hold keys. Slot numbers are real:
 * CRC16-XMODEM(key) mod 16384, computed for these keys (foo → 12182, hello → 866, user:1000 → 1649,
 * user:1001 → 5712, user:1002 → 9779). The ranges are what `redis-cli --cluster create` gives three primaries.
 */

type Node = 'A' | 'B' | 'C';
const NODES: Node[] = ['A', 'B', 'C'];
const Y: Record<Node, number> = { A: 0, B: 3, C: 6 };
const PORT: Record<Node, number> = { A: 7000, B: 7001, C: 7002 };
const RANGE: Record<Node, string> = { A: '0–5460', B: '5461–10922', C: '10923–16383' };

const range = (n: Node, focus = false): Block => ({
  id: `r${n}`,
  x: 0.14,
  y: Y[n] + 0.14,
  w: 1.85,
  d: 0.72,
  kind: R.slot,
  label: RANGE[n],
  focus,
});
const ranges = (focus: Node[] = []) => NODES.map((n) => range(n, focus.includes(n)));

/** A key on node `n`, tile `tile`; labels over 4 characters get a wider block. */
const key = (id: string, n: Node, tile: number, label: string, focus = false): Block => ({
  ...tup(id, tile, R.key, label, { y0: Y[n], focus }),
  ...(label.length > 4 ? { w: 0.86 } : {}),
});

const inRange = (k: string, n: Node): Link => ({ id: `in-${k}`, from: k, to: `r${n}`, kind: 'points' });
const bus = (a: Node, b: Node): Link => ({ id: `bus-${a}${b}`, from: `r${a}`, to: `r${b}`, kind: 'sees' });

const nodeRow = (n: Node, owns = true): InspectorRow =>
  owns
    ? row([`node ${n}`, '—', RANGE[n], `:${PORT[n]}`], 'redirect', 'primary')
    : row([`node ${n}`, '—', 'none', `:${PORT[n]}`], 'warning', 'no slots');
const nodeRows = (owns = true) => NODES.map((n) => nodeRow(n, owns));
const keyRow = (name: string, crc: string, slot: string, n: Node, state: InspectorRow['state'] = 'key') =>
  row([name, crc, slot, `${n} :${PORT[n]}`], state, state === 'live' ? 'stored' : 'key');

const FOO = () => key('foo', 'C', 4, 'foo');
const MORE = (focus = false) => [
  key('hello', 'A', 4, 'hello', focus),
  key('u1000', 'A', 5, '1000', focus),
  key('u1001', 'B', 4, '1001', focus),
  key('u1002', 'B', 5, '1002', focus),
];

export const lesson: Lesson = {
  slug: 'hash-slots',
  module: 'cluster',
  title: '16,384 slots and a hash of your key',
  summary:
    'Split one keyspace over three Redis servers and follow how each key finds its server: a checksum of its name, the remainder after dividing by 16,384, and a table of who owns which number. This is Redis Cluster with CRC16 and hash slots.',
  minutes: 10,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Why one thread is fast enough', 'Every key lives in one hash table'],
  scene: {
    floors: [
      { x: 0, y: Y.A, cols: 5, rows: 1, numbers: false, label: 'node A · port 7000' },
      { x: 0, y: Y.B, cols: 5, rows: 1, numbers: false, label: 'node B · port 7001' },
      { x: 0, y: Y.C, cols: 5, rows: 1, numbers: false, label: 'node C · port 7002' },
    ],
    legend: legend(['slot', 'slot range a node owns'], ['key', 'key (label: name)']),
    inspector: {
      title: 'Nodes and keys',
      hint: 'slots from <code>CLUSTER KEYSLOT</code>; CRC16 is the XMODEM checksum of the key name',
      columns: ['name', 'CRC16', 'slot', 'node'],
    },
    steps: [
      {
        title: 'Three servers, one keyspace',
        body: `<p>One Redis server keeps every key in its own memory, so one machine's RAM and one main thread set the limit. <em>Redis Cluster</em> spreads the keys over several Redis servers, called nodes, that know about each other. Each key lives on exactly one of them.</p>
<p>Here three nodes, A, B and C, run on ports 7000, 7001 and 7002 with <code>cluster-enabled yes</code>. They have not been joined into a cluster yet, so none of them will store a key.</p>`,
        code: `redis-server --port 7000 --cluster-enabled yes \\
  --cluster-config-file nodes-7000.conf --daemonize yes
# the same for 7001 and 7002
redis-cli -p 7000 SET foo bar
# (error) CLUSTERDOWN Hash slot not served`,
        blocks: [],
        rows: nodeRows(false),
      },
      {
        title: '16,384 hash slots',
        body: `<p>Redis Cluster does not hand out keys to nodes one by one. It divides the keyspace into 16,384 <em>hash slots</em>, numbered 0 to 16383, and gives each node a share of them. Every key belongs to exactly one slot.</p>
<p><code>redis-cli --cluster create</code> splits the slots evenly over the three nodes: A gets 0 to 5460, B 5461 to 10922, and C 10923 to 16383. It then checks that every one of the 16,384 slots has an owner.</p>`,
        code: `redis-cli --cluster create 127.0.0.1:7000 \\
  127.0.0.1:7001 127.0.0.1:7002
# Can I set the above configuration? (type 'yes' to accept): yes
# [OK] All 16384 slots covered.`,
        blocks: ranges(['A', 'B', 'C']),
        rows: nodeRows(),
      },
      {
        title: 'CRC16 picks the slot',
        body: `<p>To find a key's slot, Redis computes <em>CRC16</em> of the key name: a 16-bit checksum, a number from 0 to 65,535 made from the key's bytes. Redis uses the XMODEM variant. It then keeps the remainder after dividing by 16,384.</p>
<p>For <code>foo</code>, CRC16 is 44,950. Take away 2 × 16,384 and 12,182 is left, so <code>foo</code> lives in slot 12182, which belongs to C. <code>CLUSTER KEYSLOT</code> does this sum on any node.</p>`,
        code: `redis-cli -p 7000 CLUSTER KEYSLOT foo
# (integer) 12182`,
        blocks: [...ranges(['C']), { ...FOO(), focus: true }],
        links: [inRange('foo', 'C')],
        rows: [keyRow('foo', '44950', '12182', 'C')],
      },
      {
        title: 'Similar names land far apart',
        body: `<p>Keys whose names differ by one character get unrelated checksums. <code>user:1000</code> lands in slot 1649 on A, while <code>user:1001</code> and <code>user:1002</code> land in 5712 and 9779 on B. <code>hello</code> goes to 866 on A.</p>
<p>So no node holds "users 1000 to 2000". New keys spread over all nodes in about equal numbers, whatever their names. The price: Redis cannot read a range of key names from one node, because neighbouring names live on different nodes.</p>`,
        code: `redis-cli -p 7000 CLUSTER KEYSLOT user:1000   # (integer) 1649
redis-cli -p 7000 CLUSTER KEYSLOT user:1001   # (integer) 5712
redis-cli -p 7000 CLUSTER KEYSLOT user:1002   # (integer) 9779
redis-cli -p 7000 CLUSTER KEYSLOT hello       # (integer) 866`,
        ask: {
          kind: 'pick',
          prompt: 'CRC16 of <code>user:1000</code> is 18,033. Click the slot range that holds its slot.',
          answer: 'rA',
          explain:
            '18,033 is above 16,383, so Redis takes away 16,384 and keeps slot 1649, which falls in A’s range, 0 to 5460.',
        },
        blocks: [...ranges(), FOO(), ...MORE(true)],
        rows: [
          keyRow('hello', '50018', '866', 'A'),
          keyRow('user:1000', '18033', '1649', 'A'),
          keyRow('user:1001', '22096', '5712', 'B'),
          keyRow('user:1002', '26163', '9779', 'B'),
          keyRow('foo', '44950', '12182', 'C'),
        ],
      },
      {
        title: 'A key is stored once',
        body: `<p>Writing <code>foo</code> to C stores it there and nowhere else. The other nodes hold no copy; they only know that slot 12182 is C's. Sending the same <code>SET</code> to A gets an error that names C, which the next lesson follows.</p>
<p><code>CLUSTER COUNTKEYSINSLOT</code> shows it. It counts only the keys of the node you ask, so C answers 1 for slot 12182 and A answers 0.</p>`,
        code: `redis-cli -p 7002 SET foo bar                     # OK
redis-cli -p 7002 CLUSTER COUNTKEYSINSLOT 12182   # (integer) 1
redis-cli -p 7000 CLUSTER COUNTKEYSINSLOT 12182   # (integer) 0`,
        ask: {
          kind: 'choose',
          prompt:
            'You run <code>SET foo bar</code> on C, then ask A for <code>CLUSTER COUNTKEYSINSLOT 12182</code>. What does A answer?',
          options: ['1', '0', 'An error that names C'],
          answer: 1,
          explain:
            'The key is stored only on C, which owns slot 12182, and <code>COUNTKEYSINSLOT</code> counts only the keys of the node you ask, so A answers 0.',
        },
        blocks: [...ranges(['C']), { ...FOO(), focus: true }, ...MORE()],
        links: [inRange('foo', 'C')],
        rows: [keyRow('foo', '44950', '12182', 'C', 'live'), nodeRow('A'), nodeRow('C')],
      },
      {
        title: 'Nodes talk on a second port',
        body: `<p>Every node opens a second TCP port, its client port plus 10,000: 17000 for A. This is the <em>cluster bus</em>, where nodes send each other small binary messages, never client commands. Clients do not connect to it.</p>
<p>The messages say which slots each node serves and which nodes still answer. That is how A knows that slot 12182 is C's without storing a single key of it. Both ports must be open between the nodes.</p>`,
        code: `redis-cli -p 7000 CLUSTER NODES
# one line per node, for example:
# 292f8b… 127.0.0.1:7002@17002 master - 0 1765… 3 connected 10923-16383`,
        blocks: [...ranges(['A', 'B', 'C']), FOO(), ...MORE()],
        links: [bus('A', 'B'), bus('B', 'C')],
        rows: nodeRows(),
      },
      {
        title: 'Why 16,384 and not 65,536',
        body: `<p>Each ping and pong on the bus carries a <em>bitmap</em> of the slots its sender serves: one bit per slot, set if the node owns it. 16,384 bits are 2 KB. With one slot per CRC16 value, 65,536 slots, every message would carry 8 KB.</p>
<p>So Redis keeps only the low 14 of the 16 bits. The specification suggests clusters of up to about 1,000 nodes, which still leaves about 16 slots per node.</p>`,
        code: `redis-cli -p 7000 CLUSTER INFO | grep -E 'slots_assigned|known_nodes|cluster_size'
# cluster_slots_assigned:16384
# cluster_known_nodes:3
# cluster_size:3`,
        blocks: [...ranges(['A', 'B', 'C']), FOO(), ...MORE()],
        links: [bus('A', 'B'), bus('B', 'C')],
        rows: [
          row(['slot bitmap', '—', '16,384 bits', '2 KB per message'], 'redirect', 'used'),
          row(['65,536 slots', '—', '65,536 bits', '8 KB per message'], 'neutral', 'not used'),
        ],
      },
      {
        title: 'One database, number 0',
        body: `<p>A standalone server has 16 numbered databases by default, picked with <code>SELECT</code>. A cluster node has only database 0. <code>SELECT 1</code> fails, and so do <code>MOVE</code> and <code>SWAPDB</code>, which need a second database.</p>
<p>That keeps the rule simple: one key name, one slot, one node. The same rule limits commands that take several keys, such as <code>MSET</code>: their keys must share one slot. A later lesson shows how to arrange that.</p>`,
        code: `redis-cli -p 7000 SELECT 1
# (error) ERR SELECT is not allowed in cluster mode`,
        blocks: [...ranges(), FOO(), ...MORE()],
        rows: [...nodeRows(), row(['database', '—', '0 only', 'every node'], 'warning', 'rule')],
      },
    ],
  },
  takeaways: [
    'Redis Cluster splits the keyspace into 16,384 hash slots, and each primary owns a share of them; a key lives on exactly one node.',
    'A key’s slot is CRC16(key) mod 16384, using the XMODEM variant of CRC16; CLUSTER KEYSLOT computes it on any node.',
    'Similar key names land in unrelated slots, so keys spread evenly but a range of names is never on one node.',
    'Nodes talk over the cluster bus, the client port plus 10,000 by default; each heartbeat carries a 2 KB bitmap of the sender’s slots.',
    'A cluster node has only database 0: SELECT with any other number fails.',
  ],
  further: [
    {
      label: 'Redis Cluster specification',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/',
    },
    {
      label: 'Scale with Redis Cluster',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/',
    },
    { label: 'CLUSTER KEYSLOT', href: 'https://redis.io/docs/latest/commands/cluster-keyslot/' },
    { label: 'CLUSTER SHARDS', href: 'https://redis.io/docs/latest/commands/cluster-shards/' },
  ],
};
