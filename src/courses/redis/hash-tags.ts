import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: three primaries, one floor per node (A at the back, C in front), each with its slot range on tiles 1–2 and
 * keys on tiles 4–6. The app stands behind node A. Plain keys of user 1000 are orange; keys with the hash tag
 * {user:1000} are drawn in the value colour. Slots are real CRC16-XMODEM values: user:1000:name → 13514 (C),
 * user:1000:email → 5044 (A), user:1000:profile → 8918 (B), user:1000:cart → 7185 (B), and every key tagged
 * {user:1000} → 1649 (A), because only "user:1000" is hashed.
 */

type Node = 'A' | 'B' | 'C';
const NODES: Node[] = ['A', 'B', 'C'];
const Y: Record<Node, number> = { A: 0, B: 3, C: 6 };
const PORT: Record<Node, string> = { A: ':7000', B: ':7001', C: ':7002' };
const RANGE: Record<Node, string> = { A: '0–5460', B: '5461–10922', C: '10923–16383' };

const ranges = (focus: Node[] = []): Block[] =>
  NODES.map((n) => ({
    id: `r${n}`,
    x: 0.14,
    y: Y[n] + 0.14,
    w: 1.85,
    d: 0.72,
    kind: R.slot,
    label: RANGE[n],
    focus: focus.includes(n),
  }));

const block = (id: string, n: Node, tile: number, label: string, kind: Block['kind'], focus: boolean): Block => ({
  ...tup(id, tile, kind, label, { y0: Y[n], focus }),
  ...(label.length > 4 ? { w: 0.86 } : {}),
});
/** Plain keys of user 1000. */
const name = (focus = false) => block('name', 'C', 4, 'name', R.key, focus);
const email = (focus = false) => block('email', 'A', 4, 'email', R.key, focus);
const profile = (focus = false) => block('profile', 'B', 4, 'prof', R.key, focus);
const cart = (focus = false) => block('cart', 'B', 5, 'cart', R.key, focus);
/** Keys with the hash tag {user:1000}: all in slot 1649 on A. */
const tName = (focus = false) => block('tName', 'A', 4, 'name', R.value, focus);
const tEmail = (focus = false) => block('tEmail', 'A', 5, 'email', R.value, focus);
const tCart = (focus = false) => block('tCart', 'A', 6, 'cart', R.value, focus);
const tagged = (focus = false) => [tName(focus), tEmail(focus)];

const app = (focus = false) => pillar('app', -0.2, -1.9, 'app', { kind: R.client, h: 1.3, focus });
const sends = (...to: string[]): Link[] => to.map((t) => ({ id: `s-${t}`, from: 'app', to: t, kind: 'points' }));

const keyRow = (k: string, hashed: string, slot: string, n: Node, state: InspectorRow['state'], label: string) =>
  row([k, hashed, slot, `${n} ${PORT[n]}`], state, label);
const NAME = (s: InspectorRow['state'] = 'key', l = 'key') => keyRow('user:1000:name', 'whole key', '13514', 'C', s, l);
const EMAIL = (s: InspectorRow['state'] = 'key', l = 'key') =>
  keyRow('user:1000:email', 'whole key', '5044', 'A', s, l);
const T_NAME = (l = 'tagged') => keyRow('{user:1000}:name', 'user:1000', '1649', 'A', 'live', l);
const T_EMAIL = (l = 'tagged') => keyRow('{user:1000}:email', 'user:1000', '1649', 'A', 'live', l);

export const lesson: Lesson = {
  slug: 'hash-tags',
  module: 'cluster',
  title: 'Keys that must live together',
  summary:
    'Try to write two keys of one user in one command on a three-node cluster, see the cluster refuse, then put a part of the key name in braces so both land in the same slot. These are hash tags and the CROSSSLOT error.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['16,384 slots and a hash of your key', 'When a client asks the wrong node'],
  scene: {
    floors: [
      { x: 0, y: Y.A, cols: 6, rows: 1, numbers: false, label: 'node A · port 7000' },
      { x: 0, y: Y.B, cols: 6, rows: 1, numbers: false, label: 'node B · port 7001' },
      { x: 0, y: Y.C, cols: 6, rows: 1, numbers: false, label: 'node C · port 7002' },
    ],
    legend: legend(
      ['client', 'app'],
      ['slot', 'slot range'],
      ['key', 'key of user 1000'],
      ['value', 'key tagged {user:1000}'],
    ),
    inspector: {
      title: 'Keys and their slots',
      hint: 'slots from <code>CLUSTER KEYSLOT</code>; "hashed" is the part of the name that goes into CRC16',
      columns: ['key', 'hashed', 'slot', 'node'],
    },
    steps: [
      {
        title: 'One user, two nodes',
        body: `<p>The app stores user 1000 as several keys: <code>user:1000:name</code>, <code>user:1000:email</code> and more. Each name gets its own CRC16, so the name lands in slot 13514 on C and the email in slot 5044 on A.</p>
<p>For commands on one key that does not matter: the client sends each one to the right node. It matters for a <em>multi-key command</em>, one command that reads or writes several keys at once, such as <code>MSET</code> or <code>MGET</code>.</p>`,
        code: `redis-cli -p 7000 CLUSTER KEYSLOT user:1000:name    # (integer) 13514
redis-cli -p 7000 CLUSTER KEYSLOT user:1000:email   # (integer) 5044`,
        blocks: [...ranges(), app(), name(true), email(true)],
        rows: [NAME(), EMAIL()],
      },
      {
        title: 'Two slots: CROSSSLOT',
        body: `<p>The app sends <code>MSET</code> with the name and the email. The node checks the slot of every key in the command before it runs anything. The two slots differ, so it replies with a <em>CROSSSLOT error</em> and writes neither key.</p>
<p>No node runs a command across nodes, and none merges results from two of them. A command either touches one slot or it fails, the same way on every node.</p>`,
        code: `redis-cli -c -p 7000 MSET user:1000:name Ada user:1000:email ada@example.com
# (error) CROSSSLOT Keys in request don't hash to the same slot`,
        blocks: [...ranges(), app(true), name(true), email(true)],
        links: sends('name', 'email'),
        rows: [NAME('warning', 'refused'), EMAIL('warning', 'refused')],
      },
      {
        title: 'Same node is not enough',
        body: `<p><code>user:1000:profile</code> and <code>user:1000:cart</code> both live on B, in slots 8918 and 7185. <code>MGET</code> of the two still fails with CROSSSLOT, even though B holds both keys.</p>
<p>The rule is one slot, not one node. A slot is the unit that moves between nodes, so these two slots could sit on different nodes tomorrow. A command that worked today would then start to fail, so Redis refuses it from the start.</p>`,
        code: `redis-cli -c -p 7001 MGET user:1000:profile user:1000:cart
# (error) CROSSSLOT Keys in request don't hash to the same slot`,
        ask: {
          kind: 'pick',
          prompt:
            '<code>user:1000:profile</code> hashes to slot 8918. Click the slot range of the node that stores it.',
          answer: 'rB',
          explain:
            'Slot 8918 falls between 5461 and 10922, so B owns it, and B also owns slot 7185 of <code>user:1000:cart</code>.',
        },
        blocks: [...ranges(['B']), app(true), name(), email(), profile(true), cart(true)],
        links: sends('profile', 'cart'),
        rows: [
          keyRow('user:1000:profile', 'whole key', '8918', 'B', 'warning', 'refused'),
          keyRow('user:1000:cart', 'whole key', '7185', 'B', 'warning', 'refused'),
        ],
      },
      {
        title: 'Braces choose what is hashed',
        body: `<p>A <em>hash tag</em> is a part of the key name in braces. When a key has one, Redis hashes only the text inside the braces. <code>{user:1000}:name</code> and <code>{user:1000}:email</code> both hash <code>user:1000</code>, whose CRC16 is 18,033, so both land in slot 1649 on A.</p>
<p>Now <code>MSET</code> works: one slot, one node. These are new key names, so the app writes its data under them and deletes the old keys.</p>`,
        code: `redis-cli -c -p 7000 MSET '{user:1000}:name' Ada '{user:1000}:email' ada@example.com
# OK
redis-cli -p 7000 CLUSTER KEYSLOT '{user:1000}:name'   # (integer) 1649`,
        blocks: [...ranges(['A']), app(true), ...tagged(true)],
        links: sends('tName', 'tEmail'),
        rows: [T_NAME('written'), T_EMAIL('written')],
      },
      {
        title: 'The first { and next }',
        body: `<p>Redis takes the first <code>{</code> in the name and the first <code>}</code> after it. If at least one character sits between them, only those characters are hashed; otherwise the whole key is.</p>
<p>So <code>foo{bar}{zap}</code> hashes <code>bar</code> and lands with the key <code>bar</code> in slot 5061. <code>foo{{bar}}zap</code> hashes <code>{bar</code>. <code>foo{}{bar}</code> hashes the whole name: its first pair of braces is empty, and an empty pair is never a tag.</p>`,
        code: `redis-cli -p 7000 CLUSTER KEYSLOT 'foo{bar}{zap}'   # (integer) 5061
redis-cli -p 7000 CLUSTER KEYSLOT bar               # (integer) 5061
redis-cli -p 7000 CLUSTER KEYSLOT 'foo{{bar}}zap'   # (integer) 4015
redis-cli -p 7000 CLUSTER KEYSLOT 'foo{}{bar}'      # (integer) 8363`,
        ask: {
          kind: 'choose',
          prompt:
            'Redis takes the first <code>{</code> in a key name and the first <code>}</code> after it. Which part of <code>foo{}{bar}</code> does it hash?',
          options: ['<code>bar</code>', '<code>{bar}</code>', 'The whole name'],
          answer: 2,
          explain:
            'Redis looks only at the first <code>{</code> and the next <code>}</code>; here they hold nothing, and an empty pair is no tag, so the whole name is hashed.',
        },
        blocks: [...ranges(), app(), ...tagged()],
        rows: [
          row(['foo{bar}{zap}', 'bar', '5061', 'A :7000'], 'live', 'tag'),
          row(['bar', 'whole key', '5061', 'A :7000'], 'key', 'key'),
          row(['foo{{bar}}zap', '{bar', '4015', 'A :7000'], 'live', 'tag'),
          row(['foo{}{bar}', 'whole key', '8363', 'B :7001'], 'key', 'no tag'),
        ],
      },
      {
        title: 'Transactions and scripts too',
        body: `<p>The same rule covers a whole transaction and a whole script. Every key in every command between <code>MULTI</code> and <code>EXEC</code> must be in one slot, or <code>EXEC</code> fails. A Lua script must name its keys in <code>KEYS</code>, and they must share a slot too.</p>
<p>With the tag, a script can read the name and write the email of user 1000 in one atomic step, on node A.</p>`,
        code: `redis-cli -c -p 7000 EVAL "return redis.call('GET', KEYS[1])" 2 \\
  user:1000:name user:1000:email
# (error) CROSSSLOT Keys in request don't hash to the same slot
redis-cli -c -p 7000 EVAL "return redis.call('GET', KEYS[1])" 2 \\
  '{user:1000}:name' '{user:1000}:email'
# "Ada"`,
        blocks: [...ranges(['A']), app(true), ...tagged(true)],
        links: sends('tName', 'tEmail'),
        rows: [T_NAME('in script'), T_EMAIL('in script')],
      },
      {
        title: 'One tag, one node',
        body: `<p>Every key with the same tag lives in one slot, and a slot is never split between nodes. Add <code>{user:1000}:cart</code> and it joins the others on A. For one user that is a few keys and fine.</p>
<p>A tag shared by everything, such as <code>{app}</code>, would put every key on one node: its memory and its single thread carry the whole load, and adding nodes does not help. <code>CLUSTER SLOT-STATS</code>, from Redis 8.2, shows which slots hold the most keys.</p>`,
        code: `redis-cli -p 7000 CLUSTER SLOT-STATS ORDERBY KEY-COUNT LIMIT 1
# the slot with the most keys on A, here:
# 1) 1) (integer) 1649
#    2) 1) "key-count"
#       2) (integer) 3`,
        blocks: [...ranges(['A']), app(), ...tagged(), tCart(true)],
        rows: [T_NAME(), T_EMAIL(), keyRow('{user:1000}:cart', 'user:1000', '1649', 'A', 'live', 'tagged')],
      },
      {
        title: 'One tag per object',
        body: `<p>The usual choice is one tag per object that commands touch together: a user, an order, a cart. Thousands of users then spread over all 16,384 slots, while each user's keys stay in one.</p>
<p>A tag also narrows searches. From Redis 8.0, <code>SCAN</code> with a pattern that starts with a hash tag, such as <code>{user:1000}*</code>, looks in that one slot only, instead of walking every key on the node.</p>`,
        code: `redis-cli -p 7000 SCAN 0 MATCH '{user:1000}*'
# for example:
# 1) "0"
# 2) 1) "{user:1000}:name"
#    2) "{user:1000}:email"
#    3) "{user:1000}:cart"`,
        blocks: [...ranges(['A', 'B', 'C']), app(), ...tagged(true), tCart(true)],
        rows: [T_NAME(), T_EMAIL(), keyRow('{user:1000}:cart', 'user:1000', '1649', 'A', 'live', 'tagged')],
      },
    ],
  },
  takeaways: [
    'A command, a MULTI/EXEC transaction or a script may touch several keys only if they all hash to one slot; otherwise Redis replies CROSSSLOT.',
    'The rule is one slot, not one node: two slots on the same node still give CROSSSLOT, because slots can move apart.',
    'A hash tag is the text between the first { and the next } in a key name; when it is not empty, only that text is hashed.',
    'Every key with the same tag lives in one slot on one node, so tag per object (a user, an order), never one tag for everything.',
    'From Redis 8.0, SCAN with a pattern that starts with a hash tag scans only that tag’s slot.',
  ],
  further: [
    {
      label: 'Redis Cluster specification: hash tags',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#hash-tags',
    },
    {
      label: 'Scale with Redis Cluster',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/',
    },
    { label: 'CLUSTER SLOT-STATS', href: 'https://redis.io/docs/latest/commands/cluster-slot-stats/' },
    {
      label: 'getNodeByQuery in cluster.c (CROSSSLOT, TRYAGAIN)',
      href: 'https://github.com/redis/redis/blob/8.10.0/src/cluster.c',
    },
  ],
};
