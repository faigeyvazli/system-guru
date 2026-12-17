import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: two primaries of a cluster, node C (port 7002, at the back) and the new node D (port 7003, in front); A and
 * B keep their slots and are left out. Tiles 1–2 hold a node's slot range, tiles 4–6 the three keys of slot 10923,
 * tile 7 slot 10923 itself while it moves (flat, in front of the keys so none hides it). A key keeps its id when
 * MIGRATE moves it, so it glides from C's floor to D's. The keys are real: CRC16-XMODEM of user:13642, user:16130 and
 * user:20681 mod 16384 is 10923, the first slot of C. redis-cli takes the lowest-numbered slots of the source, so
 * moving 1,000 slots from C to D moves 10923–11922. Pillars: redis-cli (the operator's tool) and the app.
 */

type Node = 'C' | 'D';
const Y: Record<Node, number> = { C: 0, D: 3 };
const KEYS = [
  { id: 'k13642', label: '13642', name: 'user:13642', tile: 4 },
  { id: 'k16130', label: '16130', name: 'user:16130', tile: 5 },
  { id: 'k20681', label: '20681', name: 'user:20681', tile: 6 },
] as const;
type KeyId = (typeof KEYS)[number]['id'];

const range = (n: Node, label: string, focus = false): Block => ({
  id: `r${n}`,
  x: 0.14,
  y: Y[n] + 0.14,
  w: 1.85,
  d: 0.72,
  kind: R.slot,
  label,
  focus,
});
/** Slot 10923 while it moves: migrating on C, importing on D. */
const moving = (n: Node, focus = false): Block => ({
  ...tup(`m${n}`, 7, R.pending, '10923', { y0: Y[n], focus }),
  w: 0.86,
  h: 0.08,
});
/** The three keys of slot 10923; those in `onD` have moved to D. */
const keys = (onD: KeyId[] = [], focus: KeyId[] = []): Block[] =>
  KEYS.map((k) => ({
    ...tup(k.id, k.tile, R.key, k.label, { y0: Y[onD.includes(k.id) ? 'D' : 'C'], focus: focus.includes(k.id) }),
    w: 0.86,
  }));

const cli = (focus = false) => pillar('cli', 4.6, -1.9, 'redis-cli', { kind: R.helper, h: 1.3, focus });
const app = (focus = false) => pillar('app', 2.0, -1.9, 'app', { kind: R.client, h: 1.3, focus });

const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const fact = (what: string, c: string, d: string, state: InspectorRow['state'], label: string) =>
  row([what, c, d], state, label);
const keyFacts = (onD: KeyId[] = []) =>
  KEYS.map((k) =>
    onD.includes(k.id) ? fact(k.name, '—', 'stored', 'live', 'on D') : fact(k.name, 'stored', '—', 'key', 'on C'),
  );

export const lesson: Lesson = {
  slug: 'resharding',
  module: 'cluster',
  title: 'Moving slots to a new node',
  summary:
    'Add an empty fourth node to a cluster and give it 1,000 slots while clients keep working: watch one slot change state on both nodes, its keys move in batches, a multi-key command bounce, and the slot change owner. Then see how Redis 8.4 moves a whole range at once. This is resharding with MIGRATE, and atomic slot migration.',
  minutes: 12,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: [
    '16,384 slots and a hash of your key',
    'When a client asks the wrong node',
    'Keys that must live together',
  ],
  scene: {
    floors: [
      { x: 0, y: Y.C, cols: 7, rows: 1, numbers: false, label: 'node C · port 7002' },
      { x: 0, y: Y.D, cols: 7, rows: 1, numbers: false, label: 'node D · port 7003 (new)' },
    ],
    legend: legend(
      ['helper', 'redis-cli'],
      ['client', 'app'],
      ['slot', 'slot range'],
      ['pending', 'slot moving'],
      ['key', 'key (user id)'],
    ),
    inspector: {
      title: 'Slot 10923 on both nodes',
      hint: 'states as <code>CLUSTER NODES</code> shows them; keys from <code>CLUSTER GETKEYSINSLOT 10923 10</code>',
      columns: ['what', 'node C :7002', 'node D :7003'],
    },
    steps: [
      {
        title: 'A new node with no slots',
        body: `<p>The cluster from the earlier lessons has three primaries, and C serves slots 10923 to 16383. A fourth server, D, starts on port 7003 with <code>cluster-enabled yes</code>. <code>redis-cli --cluster add-node</code> introduces it to the others, and from then on it hears the cluster bus.</p>
<p>D is now a primary with no slots. It stores no keys and answers every key command with a MOVED to the owner. Slot 10923 holds three keys, all on C.</p>`,
        code: `redis-server --port 7003 --cluster-enabled yes \\
  --cluster-config-file nodes-7003.conf --daemonize yes
redis-cli --cluster add-node 127.0.0.1:7003 127.0.0.1:7000
# [OK] New node added correctly.`,
        blocks: [range('C', '10923–16383'), ...keys(), cli(true)],
        rows: [
          fact('slots', '10923–16383', 'none', 'redirect', 'owner'),
          fact('slot 10923', 'owner', '—', 'redirect', 'stable'),
          ...keyFacts(),
        ],
      },
      {
        title: 'Resharding picks 1,000 slots',
        body: `<p><em>Resharding</em> means moving slots, and with them their keys, from one node to another while the cluster keeps serving. Here <code>redis-cli</code> moves 1,000 slots from C to D. It takes the source's lowest numbers first: 10923 to 11922.</p>
<p>The next steps follow slot 10923 the classic way, one slot at a time, which every version supports. <code>redis-cli</code> 8.10 switches to a newer way when every node runs Redis 8.4 or later; the last step shows it.</p>`,
        code: `C_ID=$(redis-cli -p 7002 CLUSTER MYID)
D_ID=$(redis-cli -p 7003 CLUSTER MYID)
redis-cli --cluster reshard 127.0.0.1:7000 --cluster-from $C_ID \\
  --cluster-to $D_ID --cluster-slots 1000 --cluster-yes`,
        blocks: [range('C', '10923–16383', true), ...keys(), cli(true)],
        links: [link('cli', 'rC')],
        rows: [
          fact('slots to move', '10923–11922', '—', 'new', 'planned'),
          fact('slot 10923', 'owner', '—', 'redirect', 'stable'),
          ...keyFacts(),
        ],
      },
      {
        title: 'Importing on D, migrating on C',
        body: `<p>For each slot, <code>redis-cli</code> first tells D to import it from C, then tells C to migrate it to D. Both commands take a node ID, the 40-character name every node gets when it is created.</p>
<p>C still owns slot 10923 and still serves the keys it has. For a key it does not have, it now answers ASK, so new keys of this slot are created on D. D accepts commands for the slot only after <code>ASKING</code>.</p>`,
        code: `# what redis-cli sends for slot 10923, by hand:
redis-cli -p 7003 CLUSTER SETSLOT 10923 IMPORTING $C_ID
redis-cli -p 7002 CLUSTER SETSLOT 10923 MIGRATING $D_ID
# OK, twice`,
        blocks: [range('C', '10924–16383'), moving('C', true), moving('D', true), ...keys(), cli(true)],
        links: [link('cli', 'mD'), link('cli', 'mC')],
        rows: [fact('slot 10923', 'migrating to D', 'importing from C', 'new', 'moving'), ...keyFacts()],
      },
      {
        title: 'MIGRATE moves a batch',
        body: `<p><code>CLUSTER GETKEYSINSLOT</code> lists up to a given number of keys in the slot. <em><code>MIGRATE</code></em> then sends those keys to D, waits for D to confirm, and deletes them on C. Both nodes block while one batch moves, so each key is always on exactly one of them.</p>
<p><code>redis-cli</code> moves 10 keys per batch by default (<code>--cluster-pipeline</code>). By hand, this batch moves two of the three keys.</p>`,
        code: `redis-cli -p 7002 CLUSTER GETKEYSINSLOT 10923 10
# in some order:
# 1) "user:13642"  2) "user:16130"  3) "user:20681"
redis-cli -p 7002 MIGRATE 127.0.0.1 7003 "" 0 60000 \\
  KEYS user:13642 user:16130
# OK`,
        blocks: [
          range('C', '10924–16383'),
          moving('C'),
          moving('D'),
          ...keys(['k13642', 'k16130'], ['k13642', 'k16130']),
          cli(true),
        ],
        links: [link('cli', 'k16130')],
        rows: [
          fact('slot 10923', 'migrating to D', 'importing from C', 'new', 'moving'),
          ...keyFacts(['k13642', 'k16130']),
        ],
      },
      {
        title: 'Clients follow ASK meanwhile',
        body: `<p>The app keeps working during the move. Its map still sends slot 10923 to C. <code>GET user:20681</code> is served by C, which still has the key. <code>GET user:16130</code> gets ASK, and the client repeats it on D after <code>ASKING</code>.</p>
<p>Every moved key costs one extra round trip until the slot changes owner. With many keys in the slot, that is many redirects, one key at a time.</p>`,
        code: `redis-cli -p 7002 GET user:20681
# "Noa"
redis-cli -p 7002 GET user:16130
# (error) ASK 10923 127.0.0.1:7003`,
        ask: {
          kind: 'pick',
          prompt:
            'The app’s map still sends slot 10923 to C. Click the key whose <code>GET</code> C still answers itself.',
          answer: 'k20681',
          explain:
            '<code>MIGRATE</code> has moved <code>user:13642</code> and <code>user:16130</code> to D, so C still has only <code>user:20681</code>; for the other two it replies ASK.',
        },
        blocks: [
          range('C', '10924–16383'),
          moving('C'),
          moving('D'),
          ...keys(['k13642', 'k16130'], ['k16130', 'k20681']),
          cli(),
          app(true),
        ],
        links: [link('app', 'k20681'), link('app', 'k16130')],
        rows: [
          fact('GET user:20681', 'served', '—', 'live', 'reply'),
          fact('GET user:16130', 'ASK → D', 'served after ASKING', 'warning', 'redirect'),
          ...keyFacts(['k13642', 'k16130']),
        ],
      },
      {
        title: 'Split keys answer TRYAGAIN',
        body: `<p>The app runs <code>MGET user:16130 user:20681</code>. Both keys are in slot 10923, so there is no CROSSSLOT error. But one is on D and one is still on C, and no node can answer for both.</p>
<p>C replies with a <em>TRYAGAIN error</em>: the slot is moving, try later. The command must wait until the slot is whole again. Multi-key commands on keys that sit together on one node keep working.</p>`,
        code: `redis-cli -p 7002 MGET user:16130 user:20681
# (error) TRYAGAIN Multiple keys request during rehashing of slot`,
        ask: {
          kind: 'choose',
          prompt:
            'The app sends <code>MGET user:16130 user:20681</code> to C. One key is on D, the other still on C. What does C reply?',
          options: ['An ASK redirect to D', 'A TRYAGAIN error', 'A CROSSSLOT error'],
          answer: 1,
          explain:
            'Both keys are in slot 10923, so there is no CROSSSLOT, but C holds only one of them and cannot split the command, so it replies TRYAGAIN until the slot is whole.',
        },
        blocks: [
          range('C', '10924–16383'),
          moving('C', true),
          moving('D', true),
          ...keys(['k13642', 'k16130'], ['k16130', 'k20681']),
          cli(),
          app(true),
        ],
        links: [link('app', 'k20681'), link('app', 'k16130')],
        rows: [
          fact('MGET user:16130 user:20681', 'TRYAGAIN', '—', 'warning', 'retry'),
          ...keyFacts(['k13642', 'k16130']),
        ],
      },
      {
        title: 'Last batch, then a new owner',
        body: `<p>The next <code>MIGRATE</code> moves <code>user:20681</code>, and <code>CLUSTER COUNTKEYSINSLOT 10923</code> on C reaches 0. Then <code>CLUSTER SETSLOT 10923 NODE</code> names D as the owner, sent to D first, then to C, then to the other nodes.</p>
<p>The slot is stable again: neither node marks it migrating or importing any more. C answers MOVED for it, clients refresh their maps, and the <code>MGET</code> that got TRYAGAIN now works on D.</p>`,
        code: `redis-cli -p 7002 MIGRATE 127.0.0.1 7003 "" 0 60000 KEYS user:20681
redis-cli -p 7002 CLUSTER COUNTKEYSINSLOT 10923   # (integer) 0
redis-cli -p 7003 CLUSTER SETSLOT 10923 NODE $D_ID
redis-cli -p 7002 CLUSTER SETSLOT 10923 NODE $D_ID`,
        blocks: [
          range('C', '10924–16383'),
          range('D', '10923', true),
          ...keys(['k13642', 'k16130', 'k20681'], ['k20681']),
          cli(true),
          app(),
        ],
        links: [link('cli', 'rD')],
        rows: [
          fact('slot 10923', 'MOVED → D', 'owner', 'redirect', 'stable'),
          ...keyFacts(['k13642', 'k16130', 'k20681']),
        ],
      },
      {
        title: '999 more slots, then check',
        body: `<p><code>redis-cli</code> repeats the same steps for slots 10924 to 11922, printing a line for every slot. D ends with slots 10923 to 11922, and C keeps 11923 to 16383.</p>
<p><code>--cluster check</code> confirms that every slot has one owner and no slot is left open. A slot stuck as migrating or importing, for example after a crash mid-move, shows up here and is fixed with <code>--cluster fix</code>.</p>`,
        code: `redis-cli --cluster check 127.0.0.1:7000
# for example:
# 127.0.0.1:7003 (f093c80d...) -> 1042 keys | 1000 slots | 0 slaves.
# [OK] All 16384 slots covered.`,
        blocks: [
          range('C', '11923–16383', true),
          range('D', '10923–11922', true),
          ...keys(['k13642', 'k16130', 'k20681']),
          cli(true),
          app(),
        ],
        rows: [
          fact('slots', '11923–16383', '10923–11922', 'redirect', 'owner'),
          ...keyFacts(['k13642', 'k16130', 'k20681']),
        ],
      },
      {
        title: 'Redis 8.4 moves a range',
        body: `<p>Redis 8.4 added <em>atomic slot migration</em>. <code>CLUSTER MIGRATION IMPORT</code>, sent to D, copies whole slot ranges: a snapshot of their keys plus a stream of new writes. C keeps serving every key meanwhile, so clients see no ASK and no TRYAGAIN.</p>
<p>At the end C pauses writes briefly, D takes over in one step, and clients get MOVED. From 8.10, <code>redis-cli --cluster reshard</code> uses this when every node runs 8.4 or later.</p>`,
        code: `redis-cli -p 7003 CLUSTER MIGRATION IMPORT 10923 11922
# returns a task id
redis-cli -p 7003 CLUSTER MIGRATION STATUS ALL
# ... "state" "completed" ...`,
        blocks: [
          range('C', '11923–16383'),
          range('D', '10923–11922', true),
          ...keys(['k13642', 'k16130', 'k20681'], ['k13642', 'k16130', 'k20681']),
          cli(),
          app(),
        ],
        links: [link('cli', 'rD')],
        rows: [
          fact('copy', 'snapshot + new writes', 'applies them', 'new', 'one task'),
          fact('handoff', 'brief write pause', 'owner of all 1,000', 'redirect', 'one step'),
          fact('client replies', 'MOVED after', '—', 'live', 'no ASK'),
        ],
      },
    ],
  },
  takeaways: [
    'Resharding moves slots, and with them their keys, between nodes while the cluster keeps serving; adding or removing a node is just resharding.',
    'The classic way moves one slot at a time: SETSLOT IMPORTING on the target, MIGRATING on the source, MIGRATE in batches, then SETSLOT NODE.',
    'While a slot moves, keys already moved cost an ASK redirect, and a multi-key command on keys split between the two nodes gets TRYAGAIN.',
    'redis-cli --cluster reshard takes the lowest-numbered slots of the source; --cluster check confirms every slot has one owner.',
    'Redis 8.4 added atomic slot migration (CLUSTER MIGRATION IMPORT): whole ranges are copied and handed over in one step, with no ASK or TRYAGAIN; redis-cli 8.10 uses it when every node runs 8.4 or later.',
  ],
  further: [
    {
      label: 'Redis Cluster specification: live reconfiguration',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#live-reconfiguration',
    },
    {
      label: 'Scale with Redis Cluster: reshard the cluster',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/',
    },
    { label: 'MIGRATE', href: 'https://redis.io/docs/latest/commands/migrate/' },
    { label: 'CLUSTER MIGRATION', href: 'https://redis.io/docs/latest/commands/cluster-migration/' },
  ],
};
