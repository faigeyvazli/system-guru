import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: three primaries, one floor per node (A at the back, C in front). Tiles 1–2 hold the node's slot range,
 * tiles 4–5 keys, tile 6 a slot that is moving and tile 7 the redirect a node replies with (flat blocks stand in
 * front of the keys so no key hides them). The app
 * stands behind node A. Slot numbers are real CRC16-XMODEM values: hello → 866, foo → 12182, and user:13642 and
 * user:16130 both → 10923, the first slot of C. From step 5 slot 10923 moves from C to B, which keeps both ranges
 * contiguous: B ends with 5461–10923, C with 10924–16383.
 */

type Node = 'A' | 'B' | 'C';
const NODES: Node[] = ['A', 'B', 'C'];
const Y: Record<Node, number> = { A: 0, B: 3, C: 6 };
const START: Record<Node, string> = { A: '0–5460', B: '5461–10922', C: '10923–16383' };
const MOVING: Record<Node, string> = { A: '0–5460', B: '5461–10922', C: '10924–16383' };
const AFTER: Record<Node, string> = { A: '0–5460', B: '5461–10923', C: '10924–16383' };

const ranges = (labels: Record<Node, string>, focus: Node[] = []): Block[] =>
  NODES.map((n) => ({
    id: `r${n}`,
    x: 0.14,
    y: Y[n] + 0.14,
    w: 1.85,
    d: 0.72,
    kind: R.slot,
    label: labels[n],
    focus: focus.includes(n),
  }));

/** Slot 10923 while it moves: marked migrating on C, importing on B. Drawn flat, in the "moving" colour. */
const moving = (n: 'B' | 'C', focus = false): Block => ({
  ...tup(`m${n}`, 6, R.pending, '10923', { y0: Y[n], focus }),
  w: 0.86,
  h: 0.08,
});

const key = (id: string, n: Node, tile: number, label: string, focus = false): Block => ({
  ...tup(id, tile, R.key, label, { y0: Y[n], focus }),
  ...(label.length > 4 ? { w: 0.86 } : {}),
});
const hello = (focus = false) => key('hello', 'A', 4, 'hello', focus);
const foo = (focus = false) => key('foo', 'C', 4, 'foo', focus);
/** user:16130 and user:13642, both in slot 10923. */
const u16130 = (focus = false) => key('u16130', 'B', 4, '16130', focus);
const u13642 = (n: 'B' | 'C', focus = false) => key('u13642', n, 5, '13642', focus);

/** A redirect reply: flat, labelled MOVED or ASK, on the floor of the node that sent it. */
const reply = (n: Node, tile: number, label: 'MOVED' | 'ASK'): Block => ({
  ...tup(`reply${n}`, tile, R.later, label, { y0: Y[n], focus: true }),
  ...(label.length > 4 ? { w: 0.86 } : {}),
});

const app = (focus = false) => pillar('app', 3.0, -1.9, 'app', { kind: R.client, h: 1.3, focus });

const asks = (to: string): Link => ({ id: `ask-${to}`, from: 'app', to, kind: 'points' });
const redirect = (from: string, to: string): Link => ({ id: `re-${from}`, from, to, kind: 'sees' });

type Entry = [slots: string, map: string, owner: string];
const MAP_EMPTY: Entry[] = [
  ['0–5460', '—', ':7000'],
  ['5461–10922', '—', ':7001'],
  ['10923–16383', '—', ':7002'],
];
const MAP: Entry[] = [
  ['0–5460', ':7000', ':7000'],
  ['5461–10922', ':7001', ':7001'],
  ['10923–16383', ':7002', ':7002'],
];
const mapRows = (entries: Entry[]): InspectorRow[] =>
  entries.map(([slots, map, owner]) =>
    map === '—'
      ? row([slots, map, owner], 'neutral', 'no map')
      : map === owner
        ? row([slots, map, owner], 'live', 'right')
        : row([slots, map, owner], 'warning', 'stale'),
  );
const DURING: InspectorRow[] = [
  ...mapRows([MAP[0], MAP[1], ['10924–16383', ':7002', ':7002']]),
  row(['10923', ':7002', ':7002 → :7001'], 'new', 'moving'),
];

export const lesson: Lesson = {
  slug: 'moved-ask',
  module: 'cluster',
  title: 'When a client asks the wrong node',
  summary:
    'Send commands to a three-node cluster from a client that knows nothing, then from one that keeps a map, and watch the nodes answer with two kinds of redirect while a slot moves between them. These are the MOVED and ASK redirects and the client slot map.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['16,384 slots and a hash of your key'],
  scene: {
    floors: [
      { x: 0, y: Y.A, cols: 7, rows: 1, numbers: false, label: 'node A · port 7000' },
      { x: 0, y: Y.B, cols: 7, rows: 1, numbers: false, label: 'node B · port 7001' },
      { x: 0, y: Y.C, cols: 7, rows: 1, numbers: false, label: 'node C · port 7002' },
    ],
    legend: legend(
      ['client', 'app'],
      ['slot', 'slot range'],
      ['pending', 'slot on the move'],
      ['key', 'key (label: name)'],
      ['later', 'redirect reply'],
    ),
    inspector: {
      title: 'The app’s slot map',
      hint: 'what the client has cached next to what the cluster says, from <code>CLUSTER SHARDS</code>',
      columns: ['slots', 'app sends to', 'owner'],
    },
    steps: [
      {
        title: 'A client that knows nothing',
        body: `<p>The app connects to node A on port 7000 and knows nothing about slots yet. That is allowed: a client may send any command to any node. Every node knows which node owns each of the 16,384 slots, from the messages on the cluster bus.</p>
<p>The app sends <code>GET hello</code>. A computes the slot, 866, sees that it owns it and answers at once, as a single server would.</p>`,
        code: `redis-cli -p 7000 GET hello
# "world"`,
        blocks: [...ranges(START), app(true), hello(true), foo()],
        links: [asks('hello')],
        rows: mapRows(MAP_EMPTY),
      },
      {
        title: 'The wrong node answers MOVED',
        body: `<p>Next the app sends <code>GET foo</code> to A. Slot 12182 belongs to C, so A does not run the command and does not pass it on either. It replies with a <em>MOVED redirect</em>: an error that names the slot and the address of the node that owns it.</p>
<p>A Redis node never forwards a command to another node. Finding the right node is the client's job, and the reply tells it where to go.</p>`,
        code: `redis-cli -p 7000 GET foo
# (error) MOVED 12182 127.0.0.1:7002`,
        ask: {
          kind: 'choose',
          prompt:
            'The app sends <code>GET foo</code> to A. <code>foo</code> is in slot 12182, which C owns. What does A do?',
          options: [
            'Replies with an error that names C',
            'Fetches foo from C and returns it',
            'Replies nil, as A has no foo',
          ],
          answer: 0,
          explain:
            'Nodes never pass commands on: A replies <code>MOVED 12182 127.0.0.1:7002</code>, and the client must send the command to C itself.',
        },
        blocks: [...ranges(START, ['C']), app(), hello(), foo(true), reply('A', 7, 'MOVED')],
        links: [asks('rA'), redirect('replyA', 'rC')],
        rows: mapRows(MAP_EMPTY),
      },
      {
        title: 'Follow it, then fetch the map',
        body: `<p>The app sends <code>GET foo</code> again, this time to C, and gets <code>"bar"</code>. A cluster client then keeps a <em>slot map</em>: a table from every slot range to the node that serves it. It fetches the whole map with <code>CLUSTER SHARDS</code>, which any node answers.</p>
<p>The specification advises fetching the full map after a MOVED, not fixing one slot, because slots usually change owner in groups, for example all of a node's slots after a failover.</p>`,
        code: `redis-cli -p 7000 CLUSTER SHARDS
# for each shard: "slots" with its ranges, then "nodes"
# 1) 1) "slots"
#    2) 1) (integer) 10923
#       2) (integer) 16383
#    3) "nodes" ... "port" 7002 ... "role" "master"`,
        blocks: [...ranges(START, ['A', 'B', 'C']), app(true), hello(), foo(true)],
        links: [asks('foo')],
        rows: mapRows(MAP),
      },
      {
        title: 'One hop with a map',
        body: `<p>With the map cached, the app computes the slot of each key itself, with the same CRC16 the server uses, and sends the command straight to the owner. Every command now costs one round trip, and redirects become rare.</p>
<p><code>redis-cli -c</code> follows redirects for you but keeps no map, so it hops on every command. It prints each hop, which makes it a good tool for watching redirects.</p>`,
        code: `redis-cli -c -p 7000
127.0.0.1:7000> GET foo
-> Redirected to slot [12182] located at 127.0.0.1:7002
"bar"`,
        blocks: [...ranges(START), app(), hello(), foo(true)],
        links: [asks('foo')],
        rows: mapRows(MAP),
      },
      {
        title: 'A slot starts to move',
        body: `<p>An operator now moves slot 10923, the first slot of C, to B. C marks the slot <em>migrating</em>: it still owns it, but its keys are leaving one batch at a time. B marks it importing. <code>user:16130</code> has already been copied to B; <code>user:13642</code> is still on C.</p>
<p>The app's map still says C for slot 10923, and that is right: C owns it until the move ends. How the keys move is the last lesson of this module.</p>`,
        code: `redis-cli -p 7002 CLUSTER NODES | grep myself
# for example:
# 292f8b… 127.0.0.1:7002@17002 myself,master - 0 0 3 connected
#   10923-16383 [10923->-67ed2d…]`,
        blocks: [
          ...ranges(MOVING),
          moving('B', true),
          moving('C', true),
          app(),
          hello(),
          foo(),
          u16130(true),
          u13642('C', true),
        ],
        rows: DURING,
      },
      {
        title: 'Key not here: ASK',
        body: `<p>The app sends <code>GET user:16130</code> to C, as its map says. C owns slot 10923 but no longer has that key, and the slot is migrating. So C replies with an <em>ASK redirect</em>: try B, but only for this one command.</p>
<p>Why not MOVED? The next key of the same slot may still be on C, like <code>user:13642</code>. So the client must keep sending slot 10923 to C and must not change its map.</p>`,
        code: `redis-cli -p 7002 GET user:16130
# (error) ASK 10923 127.0.0.1:7001`,
        blocks: [
          ...ranges(MOVING),
          moving('B'),
          moving('C'),
          app(),
          hello(),
          foo(),
          u16130(true),
          u13642('C'),
          reply('C', 7, 'ASK'),
        ],
        links: [asks('mC'), redirect('replyC', 'mB')],
        rows: DURING,
      },
      {
        title: 'ASKING opens B once',
        body: `<p>B does not own slot 10923 yet, so a plain <code>GET</code> there gets MOVED back to C. The client first sends <em><code>ASKING</code></em>, which sets a one-time flag on its connection. B then serves the next command on an importing slot and clears the flag.</p>
<p>The flag is what forces the order: C first, then B. A client that skipped C and wrote straight to B would bounce, so a key never exists on both nodes at once.</p>`,
        code: `redis-cli -p 7001
127.0.0.1:7001> GET user:16130
(error) MOVED 10923 127.0.0.1:7002
127.0.0.1:7001> ASKING
OK
127.0.0.1:7001> GET user:16130
"Mia"`,
        ask: {
          kind: 'pick',
          prompt:
            'B holds <code>user:16130</code> but does not own slot 10923 yet. The app sends B a plain <code>GET user:16130</code>. Which node does B send it to? Click that node’s 10923 block.',
          answer: 'mC',
          explain:
            'B only marks slot 10923 as importing and C still owns it, so B replies <code>MOVED 10923 127.0.0.1:7002</code> unless the command comes right after <code>ASKING</code>.',
        },
        blocks: [...ranges(MOVING), moving('B', true), moving('C'), app(), hello(), foo(), u16130(true), u13642('C')],
        links: [asks('u16130')],
        rows: DURING,
      },
      {
        title: 'The move ends with MOVED',
        body: `<p>The last key, <code>user:13642</code>, reaches B, and the operator makes B the owner of slot 10923. B's range now ends at 10923 and C's starts at 10924.</p>
<p>The app's map still says C. When it sends <code>GET user:13642</code> there, C replies MOVED, because the change is now permanent. That MOVED is the signal to retry on B and to fetch the whole map again.</p>`,
        code: `redis-cli -p 7002 GET user:13642
# (error) MOVED 10923 127.0.0.1:7001`,
        blocks: [
          ...ranges(AFTER, ['B', 'C']),
          app(),
          hello(),
          foo(),
          u16130(),
          u13642('B', true),
          reply('C', 7, 'MOVED'),
        ],
        links: [asks('rC'), redirect('replyC', 'rB')],
        rows: [
          ...mapRows([MAP[0], MAP[1], ['10924–16383', ':7002', ':7002']]),
          row(['10923', ':7002', ':7001'], 'warning', 'stale'),
        ],
      },
      {
        title: 'Only MOVED updates the map',
        body: `<p>After a fresh <code>CLUSTER SHARDS</code>, the app sends slot 10923 to B directly, and redirects stop again. Both replies carry a slot and an address; they differ in what the client keeps.</p>
<p>MOVED means the slot has a new owner for good: retry there and refresh the map. ASK means one command, during a move: send <code>ASKING</code> plus that command to the named node, and keep the map as it is.</p>`,
        code: `redis-cli -c -p 7002
127.0.0.1:7002> GET user:13642
-> Redirected to slot [10923] located at 127.0.0.1:7001
"Leo"`,
        blocks: [...ranges(AFTER), app(true), hello(), foo(), u16130(), u13642('B', true)],
        links: [asks('u13642')],
        rows: mapRows([MAP[0], ['5461–10923', ':7001', ':7001'], ['10924–16383', ':7002', ':7002']]),
      },
    ],
  },
  takeaways: [
    'Any node accepts any command, but a node only runs commands for slots it owns; it never forwards a command to another node.',
    'MOVED <slot> <host:port> means the slot has a new owner for good: retry there and refresh the whole slot map with CLUSTER SHARDS.',
    'A cluster client caches a slot map and computes CRC16 itself, so most commands reach the right node in one round trip.',
    'ASK <slot> <host:port> appears only while a slot migrates: send ASKING and that one command to the named node, and keep the map unchanged.',
    'redis-cli -c follows MOVED and ASK for you but keeps no map, so it shows every redirect.',
  ],
  further: [
    {
      label: 'Redis Cluster specification: MOVED and ASK redirection',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#redirection-and-resharding',
    },
    { label: 'CLUSTER SHARDS', href: 'https://redis.io/docs/latest/commands/cluster-shards/' },
    { label: 'ASKING', href: 'https://redis.io/docs/latest/commands/asking/' },
    { label: 'CLUSTER NODES', href: 'https://redis.io/docs/latest/commands/cluster-nodes/' },
  ],
};
