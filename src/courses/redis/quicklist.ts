import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the list q on a grid. Each row is one node of the quicklist: tile 1 holds the node (its prev/next
 * pointers and count), tiles 2–5 the elements in that node's listpack, in list order. Row 1 stays empty until
 * LPUSH adds a node in front of the head. The lesson sets list-max-listpack-size to 4 (at most 4 elements per
 * node) so a whole list fits on the stage; the default is a size limit of 8 KB per node.
 */

type NodeId = 'n0' | 'n1' | 'n2' | 'n3';
const NODE_ROW: Record<NodeId, number> = { n0: 0, n1: 1, n2: 2, n3: 3 };

interface Layout {
  nodes: Partial<Record<NodeId, string[]>>;
  /** Draw node blocks (false while the list is a plain listpack). */
  quick?: boolean;
  focus?: string[];
}

const stage = ({ nodes, quick = true, focus = [] }: Layout): { blocks: Block[]; links: Link[] } => {
  const blocks: Block[] = [];
  const ids = Object.keys(nodes) as NodeId[];
  for (const n of ids) {
    const y0 = NODE_ROW[n];
    if (quick) blocks.push(tup(n, 1, R.key, n, { y0, focus: focus.includes(n) }));
    nodes[n]!.forEach((e, i) => blocks.push(tup(`e-${e}`, i + 2, R.value, e, { y0, focus: focus.includes(e) })));
  }
  const links: Link[] = quick
    ? ids.slice(1).map((n, i) => ({ id: `next-${ids[i]}`, from: ids[i], to: n, kind: 'points' as const }))
    : [];
  return { blocks, links };
};

const nodeRows = (
  nodes: Partial<Record<NodeId, string[]>>,
  state: Partial<Record<NodeId, InspectorRow['state']>> = {},
  label: Partial<Record<NodeId, string>> = {},
) =>
  (Object.keys(nodes) as NodeId[]).map((n) =>
    row([n, nodes[n]!.join(' '), String(nodes[n]!.length)], state[n] ?? 'key', label[n] ?? 'node'),
  );

const FULL = { n1: ['a', 'b', 'c', 'd'], n2: ['e', 'f', 'g', 'h'], n3: ['i'] };
const WITH_HEAD = { n0: ['z'], ...FULL };

export const lesson: Lesson = {
  slug: 'quicklist',
  module: 'types',
  title: 'A list is a chain of small arrays',
  summary:
    'Watch a list grow from one packed array into a chain of them, push at the head, find an element by its position and shrink back. This is the quicklist: a linked list of listpacks.',
  minutes: 9,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['Small hashes are packed in one row'],
  scene: {
    floors: [{ x: 0, y: 0, cols: 5, rows: 4, numbers: false, label: 'list q' }],
    legend: legend(['key', 'node'], ['value', 'element']),
    inspector: {
      title: 'Nodes of q',
      hint: 'with <code>list-max-listpack-size 4</code>, so each node holds at most 4 elements',
      columns: ['node', 'elements', 'count'],
    },
    steps: [
      {
        title: 'A short list is one listpack',
        body: `<p>A list keeps elements in the order you push them, and you can push and pop at both ends. Push three elements and ask for the encoding: <code>listpack</code>, the same packed run of entries a small hash uses.</p>
<p>The elements sit side by side in one block of memory, with no node and no pointers. Since Redis 7.2 every new list starts this way. Older versions always used the structure this lesson builds next, even for one element.</p>`,
        code: `redis-cli RPUSH q a b c
# (integer) 3
redis-cli OBJECT ENCODING q
# "listpack"`,
        ...stage({ nodes: { n1: ['a', 'b', 'c'] }, quick: false, focus: ['a', 'b', 'c'] }),
        rows: [row(['—', 'a b c', '3'], 'live', 'listpack')],
      },
      {
        title: 'A limit per packed array',
        body: `<p>One listpack must stay small, because inserting in its middle moves every byte after it. The limit is the config <code>list-max-listpack-size</code>. The default, -2, means each listpack may grow to 8 KB; -1 means 4 KB, and so on up to -5 for 64 KB. A positive number means at most that many elements.</p>
<p>To see the whole structure on one screen, this lesson sets it to 4. A quicklist copies the limit when it is created, so the change reaches only lists converted from now on, like <code>q</code>.</p>`,
        code: `redis-cli CONFIG GET list-max-listpack-size
# 1) "list-max-listpack-size"
# 2) "-2"
redis-cli CONFIG SET list-max-listpack-size 4
# OK`,
        ...stage({ nodes: { n1: ['a', 'b', 'c'] }, quick: false }),
        rows: [row(['—', 'a b c', '3'], 'live', 'listpack')],
      },
      {
        title: 'Past the limit, a quicklist',
        body: `<p>Push two more. Five elements no longer fit in one listpack of 4, so Redis turns the list into a <em>quicklist</em>: a linked list whose every node holds its own listpack.</p>
<p>The old listpack becomes the first node. Redis adds <code>d</code> to it, which fills it, then starts a second node for <code>e</code>. Each element is still packed tightly; only the nodes have pointers.</p>`,
        code: `redis-cli RPUSH q d e
# (integer) 5
redis-cli OBJECT ENCODING q
# "quicklist"`,
        ...stage({ nodes: { n1: ['a', 'b', 'c', 'd'], n2: ['e'] }, focus: ['n1', 'n2', 'd', 'e'] }),
        rows: nodeRows({ n1: ['a', 'b', 'c', 'd'], n2: ['e'] }, {}, { n1: 'head, full', n2: 'tail' }),
      },
      {
        title: 'Nodes point both ways',
        body: `<p>Push four more and a third node appears. Each <em>node</em> holds a pointer to the next node and one to the previous, its listpack, and a count of its elements. The arrows show the next pointers.</p>
<p>The quicklist itself keeps pointers to the head and tail nodes and the total count. So <code>RPUSH</code> goes straight to the tail, <code>LPUSH</code> straight to the head, and <code>LLEN</code> reads one number: all three take the same time for 10 elements or 10 million.</p>`,
        code: `redis-cli RPUSH q f g h i
# (integer) 9
redis-cli LLEN q
# (integer) 9`,
        ...stage({ nodes: FULL, focus: ['n1', 'n3'] }),
        rows: nodeRows(FULL, {}, { n1: 'head', n3: 'tail' }),
      },
      {
        title: 'LPUSH starts a new head',
        body: `<p><code>LPUSH q z</code> wants to put <code>z</code> before <code>a</code>. The head node already holds 4 elements, its limit, so Redis creates a new node in front of it, puts <code>z</code> there and makes it the head.</p>
<p>Nothing else moves: the other nodes and their listpacks stay exactly where they were. If the head had room, <code>z</code> would go into its listpack instead, moving only the bytes of that one node, at most 8 KB with the default limit.</p>`,
        code: `redis-cli LPUSH q z
# (integer) 10
redis-cli LRANGE q 0 -1
# z a b c d e f g h i, one per line`,
        ask: {
          kind: 'choose',
          prompt:
            'The head node <code>n1</code> already holds 4 elements, the limit. Where does <code>LPUSH q z</code> put <code>z</code>?',
          options: [
            'Into <code>n1</code>, which splits in two',
            'Into the tail node, which has room',
            'Into a new node before <code>n1</code>',
          ],
          answer: 2,
          explain:
            'A push at the head looks only at the head node; when it is full, Redis creates a new node in front of it and leaves every other node alone.',
        },
        ...stage({ nodes: WITH_HEAD, focus: ['n0', 'z'] }),
        rows: nodeRows(WITH_HEAD, { n0: 'new' }, { n0: 'new head', n3: 'tail' }),
      },
      {
        title: 'A lookup by position skips nodes',
        body: `<p><code>LINDEX q 6</code> asks for the seventh element. Index 6 is past the middle of 10, so Redis starts at the tail. It reads each node's count, not its elements: <code>n3</code> holds 1, so it skips it; <code>n2</code> holds 4, so the element is inside.</p>
<p>Only then does it open one listpack and step to <code>f</code>. The cost grows with the number of nodes passed, which with 8 KB nodes is far fewer than the number of elements.</p>`,
        code: `redis-cli LINDEX q 6
# "f"`,
        ask: {
          kind: 'pick',
          prompt: '<code>LINDEX q 6</code> asks for the seventh of 10 elements. Click the node Redis reads first.',
          answer: 'n3',
          explain:
            'Index 6 lies past the middle of 10, so Redis starts at the tail, <code>n3</code>, and skips whole nodes by their counts.',
        },
        ...stage({ nodes: WITH_HEAD, focus: ['n3', 'n2', 'f'] }),
        rows: nodeRows(WITH_HEAD, { n3: 'neutral', n2: 'live' }, { n3: 'skipped', n2: 'opened' }),
      },
      {
        title: 'Middle nodes can be compressed',
        body: `<p>Long lists are often read only at their ends, like a queue. The config <code>list-compress-depth</code> lets Redis compress the nodes in between with LZF, a fast compression method. The default, 0, compresses nothing; 1 keeps the head and tail nodes plain and compresses all the others.</p>
<p>Redis skips nodes under 48 bytes, so our tiny nodes would stay as they are. Like the size limit, the depth is copied into each quicklist when it is created.</p>`,
        code: `redis-cli CONFIG GET list-compress-depth
# 1) "list-compress-depth"
# 2) "0"`,
        ...stage({ nodes: WITH_HEAD, focus: ['n1', 'n2'] }),
        rows: nodeRows(
          WITH_HEAD,
          { n1: 'neutral', n2: 'neutral' },
          { n0: 'head', n1: 'middle', n2: 'middle', n3: 'tail' },
        ),
      },
      {
        title: 'One small node packs back',
        body: `<p>Pop nine elements from the head. Each node that empties is freed, until only <code>n3</code> with <code>i</code> is left. One node holding at most half the limit, here 2 elements, turns back into a plain listpack.</p>
<p>The half rule keeps a list that hovers near the limit from converting on every push and pop. So the encoding follows the list's size both ways, unlike a hash, which never packs back while the server runs.</p>`,
        code: `redis-cli LPOP q 9
# z a b c d e f g h, one per line
redis-cli OBJECT ENCODING q
# "listpack"`,
        ...stage({ nodes: { n3: ['i'] }, quick: false, focus: ['i'] }),
        rows: [row(['—', 'i', '1'], 'live', 'listpack')],
      },
    ],
  },
  takeaways: [
    'Since Redis 7.2 a small list is one listpack; past list-max-listpack-size it becomes a quicklist, a linked list of listpacks.',
    'list-max-listpack-size defaults to -2: each node’s listpack may grow to 8 KB. A positive value caps the elements per node instead.',
    'Pushing and popping at either end, and LLEN, take the same time at any length; LINDEX skips whole nodes by their counts, starting from the nearer end.',
    'list-compress-depth (default 0, off) can LZF-compress every node except the ends.',
    'A quicklist turns back into a listpack once one node is left holding at most half the limit.',
  ],
  further: [
    { label: 'Lists', href: 'https://redis.io/docs/latest/develop/data-types/lists/' },
    {
      label: 'Memory optimization (special encoding of small aggregates)',
      href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/',
    },
    { label: 'Quicklist (src/quicklist.c)', href: 'https://github.com/redis/redis/blob/unstable/src/quicklist.c' },
    { label: 'List conversions (src/t_list.c)', href: 'https://github.com/redis/redis/blob/unstable/src/t_list.c' },
  ],
};
