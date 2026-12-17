import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';
import { legend, R } from './kinds';

/*
 * Stage: the primary's replication stream as a row of tiles at the back (y 0), the replica's copy of the same stream
 * in front (y 3). One tile is about 512 KB of write commands, so the column labels are replication offsets. Block
 * ids: p1..p7 are the primary's blocks of the stream, r3..r4 the replica's copies, `rdb` the first snapshot (tiles
 * 1–2), in transit and then loaded. On the primary, teal means the replica has it, amber means it does not
 * yet, grey-red means the replica needs it and the backlog no longer holds it. Pillars: the shop app writing, the
 * primary and the replica beside their rows, and the forked child during a full sync.
 */

const RY = 3;
const offsets = ['0', '512K', '1M', '1.5M', '2M', '2.5M', '3M', '3.5M'];

type P = 'on' | 'off' | 'lost';
const PKIND = { on: R.value, off: R.pending, lost: R.gone } as const;

/** The primary's stream: block n on tile n, coloured by where the replica stands. */
const primary = (states: P[], focus: number[] = []): Block[] =>
  states.map((s, i) => tup(`p${i + 1}`, i + 1, PKIND[s], `#${i + 1}`, { focus: focus.includes(i + 1) }));

/** The replica's copy of block n. */
const copy = (n: number, focus = false): Block => tup(`r${n}`, n, R.replica, `#${n}`, { y0: RY, focus });

/** A snapshot on the replica's row, spanning tiles 1..span: in flight (file) or loaded (replica copy). */
const snapshot = (id: string, span: number, loaded: boolean, focus = false): Block => ({
  id,
  x: 0.14,
  y: RY + 0.14,
  w: span - 0.28,
  d: 0.72,
  h: 0.6,
  kind: loaded ? R.replica : R.file,
  label: 'RDB',
  focus,
});

const app = (focus = false) => pillar('app', 0.6, -1.9, 'shop app', { kind: R.client, h: 1.3, focus });
const pri = (focus = false) => pillar('pri', -1.5, 0.1, 'primary', { kind: R.server, h: 1.2, focus });
const rep = (focus = false) => pillar('rep', -1.5, RY + 0.1, 'replica', { kind: R.replica, h: 1.2, focus });
const child = (focus = false) => pillar('child', 4.6, -1.9, 'child', { kind: R.helper, h: 1.1, focus });

const write = (n: number): Link => ({ id: `w-p${n}`, from: 'app', to: `p${n}`, kind: 'points' });
const psync: Link = { id: 'psync', from: 'rep', to: 'pri', kind: 'points' };

const who = (server: string, id: string, offset: string, note: string, state: InspectorRow['state'], label: string) =>
  row([server, id, offset, note], state, label);

const primaryRow = (offset: string, note: string) => who('10.0.0.1', '8c1f…', offset, note, 'live', 'primary');

/** Step 7 on both values: the link is down and block 4 exists on the primary only. */
const linkDown: Block[] = [
  app(true),
  pri(),
  rep(),
  ...primary(['on', 'on', 'on', 'off'], [4]),
  snapshot('rdb', 2, true),
  copy(3),
];

/** The replica's row once it is cut off: the ID it knows and its offset, 1.5 MB. */
const cutOffRow = who('10.0.0.2', '8c1f…', '1.5 MB', 'cut off', 'warning', 'link down');

export const lesson: Lesson = {
  slug: 'replication',
  module: 'replication',
  title: 'How a replica catches up',
  summary:
    'Watch an empty server become a copy of a primary: a full snapshot first, then a stream of every write, then a broken link that heals by resending only the missing bytes. This is replication with PSYNC and the replication backlog.',
  minutes: 11,
  versions: 'Redis 7.2 to 8.10',
  prerequisites: ['A snapshot taken by a copy of the process'],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 8, rows: 1, label: 'primary · replication stream', colLabels: offsets },
      { x: 0, y: RY, cols: 8, rows: 1, label: 'replica · its copy', colLabels: offsets },
    ],
    legend: legend(
      ['value', 'copied'],
      ['pending', 'not copied yet'],
      ['gone', 'overwritten'],
      ['replica', 'replica copy'],
      ['file', 'snapshot'],
    ),
    inspector: {
      title: 'Replication state',
      hint: 'as <code>INFO replication</code> shows it; offsets rounded to the 512 KB blocks, IDs shortened, all values are examples',
      columns: ['server', 'replication ID', 'offset', 'note'],
    },
    whatIf: {
      label: 'repl-backlog-size',
      options: ['1mb', '2mb'],
      steps: {
        7: {
          title: 'The link breaks: a 2 MB backlog',
          body: `<p>A network fault cuts the replica off. The primary keeps taking writes, so block 4 now exists on the primary only. The replica keeps its data and remembers the ID and its offset, 1.5 MB.</p>
<p>The primary also keeps the newest part of the stream in memory, in the <em>replication backlog</em>: a ring buffer of <code>repl-backlog-size</code> bytes. The default is 1 MB; this primary is set to 2 MB. When it is full, new bytes overwrite the oldest. Block 4, the part the replica lacks, is in it.</p>`,
          code: `redis-cli -h 10.0.0.1 CONFIG GET repl-backlog-size
# 2) "2097152"
redis-cli -h 10.0.0.2 INFO replication | grep master_link_status
# master_link_status:down`,
          blocks: linkDown,
          links: [write(4)],
          rows: [primaryRow('2 MB', 'backlog holds block 4'), cutOffRow],
        },
        9: {
          title: 'A longer outage, still partial',
          body: `<p>Later the replica is cut off for longer, and the primary writes blocks 5, 6 and 7. The 2 MB backlog keeps the newest 2 MB of the stream: blocks 4 to 7. Older bytes were overwritten, but the replica already has them.</p>
<p>The replica asks for the first byte of block 5, and it is still there. So the answer is <code>+CONTINUE</code> again: about 1.5 MB from the backlog, with no child and no snapshot. Size the backlog for the outages you expect: at 2 MB of writes per second, surviving 60 seconds takes 120 MB.</p>`,
          code: `redis-cli -h 10.0.0.1 INFO stats | grep -E '^sync_(full|partial_ok)'
# sync_full:1
# sync_partial_ok:2`,
          blocks: [
            app(),
            pri(),
            rep(true),
            ...primary(['on', 'on', 'on', 'on', 'on', 'on', 'on'], [5]),
            snapshot('rdb', 2, true),
            copy(3),
            copy(4),
            copy(5, true),
            copy(6, true),
            copy(7, true),
          ],
          links: [psync],
          rows: [
            primaryRow('3.5 MB', 'backlog: 1.5 MB to 3.5 MB'),
            who('10.0.0.2', '8c1f…', '3.5 MB', 'got 2 MB to 3.5 MB', 'frozen', 'in sync'),
          ],
        },
      },
    },
    steps: [
      {
        title: 'A replica copies a primary',
        body: `<p>A <em>replica</em> is a Redis server that keeps a copy of another server's data. That other server is its primary. Clients write to the primary, and the replica follows every change. Here the primary at <code>10.0.0.1</code> already holds data, and the shop app keeps writing to it.</p>
<p>An empty server at <code>10.0.0.2</code> becomes a replica with one command, or a <code>replicaof</code> line in redis.conf. Commands and <code>INFO</code> still use the old words: master for primary, slave for replica.</p>`,
        code: `redis-cli -h 10.0.0.2 REPLICAOF 10.0.0.1 6379
# OK
redis-cli -h 10.0.0.2 INFO replication | grep -E '^(role|master_host)'
# role:slave
# master_host:10.0.0.1`,
        blocks: [app(true), pri(), rep(true), ...primary(['off', 'off'])],
        rows: [
          primaryRow('1 MB', 'holds the data'),
          who('10.0.0.2', '—', '—', 'empty, just configured', 'new', 'replica'),
        ],
      },
      {
        title: 'Every write moves the offset',
        body: `<p>The primary records every write command, in the order it ran, as bytes it will send to replicas. Its <em>replication offset</em> counts those bytes. It grows with each write, even while no replica is connected.</p>
<p>On this stage each block is about 512 KB of write commands, and the numbers along the floor are offsets. The shop has written two blocks, so the offset is about 1 MB. <code>INFO replication</code> shows it as <code>master_repl_offset</code>.</p>`,
        code: `redis-cli -h 10.0.0.1 INFO replication | grep master_repl_offset
# master_repl_offset:1048576   (for example)`,
        blocks: [app(true), pri(), rep(), ...primary(['off', 'off'], [2])],
        links: [write(2)],
        rows: [primaryRow('1 MB', 'two blocks written'), who('10.0.0.2', '—', '—', 'empty', 'new', 'replica')],
      },
      {
        title: 'An ID names this history',
        body: `<p>An offset alone is not enough: two unrelated servers can both be at 1 MB. So each primary also has a <em>replication ID</em>, a random 40-character string that names this history of the data. A server gets a new one when it restarts from scratch as a primary, or when a replica is promoted.</p>
<p>The pair, ID and offset, names one exact version of the data. Two servers with the same ID and offset hold the same data. The same ID with a smaller offset means that server is behind.</p>`,
        code: `redis-cli -h 10.0.0.1 INFO replication | grep -E '^master_(replid|repl_offset):'
# master_replid:8c1f…            (40 characters)
# master_repl_offset:1048576`,
        blocks: [app(), pri(true), rep(), ...primary(['off', 'off'])],
        rows: [
          primaryRow('1 MB', 'ID + offset = this exact data'),
          who('10.0.0.2', '—', '—', 'empty', 'new', 'replica'),
        ],
      },
      {
        title: 'The replica asks with PSYNC',
        body: `<p>The replica connects to the primary and sends the <em><code>PSYNC</code></em> command with the replication ID and offset it already has. It asks: send me the stream from this point on.</p>
<p>This replica is new and has no history to offer, so it sends <code>PSYNC ? -1</code>, meaning "I have nothing". The primary cannot send only a missing part when everything is missing. It answers <code>+FULLRESYNC</code> with its own ID and current offset, and the replica stores both.</p>`,
        code: `grep -i resync /var/log/redis/redis-server.log   # on 10.0.0.2; the path is its logfile setting
# Partial resynchronization not possible (no cached master)
# Full resync from master: 8c1f…:1048576`,
        ask: {
          kind: 'choose',
          prompt:
            'The empty replica at <code>10.0.0.2</code> connects to the primary. It has no replication ID or offset of its own. What must the primary send it?',
          options: [
            'Only the writes made from now on',
            'A full copy of all its data',
            'Its writes since it last started',
          ],
          answer: 1,
          explain:
            'Without an ID and offset, the primary cannot tell what the replica already holds, so it answers <code>+FULLRESYNC</code> and sends a snapshot of all its data.',
        },
        blocks: [app(), pri(true), rep(true), ...primary(['off', 'off'])],
        links: [psync],
        rows: [
          primaryRow('1 MB', 'answers +FULLRESYNC'),
          who('10.0.0.2', '?', '-1', 'PSYNC ? -1: has nothing', 'new', 'replica'),
        ],
      },
      {
        title: 'A child sends a full copy',
        body: `<p>A <em>full resynchronization</em> starts like <code>BGSAVE</code>: the primary forks a child process, which writes an RDB snapshot of all the data. Since Redis 7.0, <code>repl-diskless-sync</code> is <code>yes</code> by default, so the child streams the snapshot straight to the replica's socket instead of a file on disk.</p>
<p>The primary keeps serving clients meanwhile. Block 3 arrives during the copy. Redis keeps such writes aside, and the replica applies them after it has loaded the snapshot.</p>`,
        code: `redis-cli -h 10.0.0.1 CONFIG GET repl-diskless-sync
# 1) "repl-diskless-sync"
# 2) "yes"
redis-cli -h 10.0.0.2 INFO replication | grep master_sync_in_progress
# master_sync_in_progress:1`,
        blocks: [
          app(true),
          pri(),
          rep(),
          child(true),
          ...primary(['off', 'off', 'off'], [3]),
          snapshot('rdb', 2, false, true),
        ],
        links: [write(3)],
        rows: [
          primaryRow('1.5 MB', 'block 3 kept aside'),
          who('child', '—', '—', 'snapshot up to 1 MB', 'chunk', 'sending'),
          who('10.0.0.2', '8c1f…', '1 MB', 'receiving the snapshot', 'new', 'syncing'),
        ],
      },
      {
        title: 'Then the stream flows',
        body: `<p>The replica has loaded the snapshot, which holds blocks 1 and 2, and then applied block 3. From now on the primary sends each write command to the replica as it runs, and the replica applies them in the same order. Its offset follows the primary's.</p>
<p>About once a second the replica tells the primary how far it got, with <code>REPLCONF ACK</code> and its offset. By default a replica is read-only: it refuses writes from clients with a <code>READONLY</code> error.</p>`,
        code: `redis-cli -h 10.0.0.2 INFO replication | grep -E '^(master_link_status|slave_repl_offset)'
# master_link_status:up
# slave_repl_offset:1572864
redis-cli -h 10.0.0.2 SET x 1
# (error) READONLY You can't write against a read only replica.`,
        blocks: [app(), pri(), rep(true), ...primary(['on', 'on', 'on']), snapshot('rdb', 2, true), copy(3, true)],
        rows: [
          primaryRow('1.5 MB', 'replica acked 1.5 MB'),
          who('10.0.0.2', '8c1f…', '1.5 MB', 'link up', 'frozen', 'in sync'),
        ],
      },
      {
        title: 'The link breaks: the backlog',
        body: `<p>A network fault cuts the replica off. The primary keeps taking writes, so block 4 now exists on the primary only. The replica keeps its data and remembers the ID and its offset, 1.5 MB.</p>
<p>The primary also keeps the newest part of the stream in memory, in the <em>replication backlog</em>: a ring buffer of <code>repl-backlog-size</code> bytes, 1 MB by default. When it is full, new bytes overwrite the oldest. Right now it holds blocks 3 and 4.</p>`,
        code: `redis-cli -h 10.0.0.1 CONFIG GET repl-backlog-size
# 2) "1048576"
redis-cli -h 10.0.0.2 INFO replication | grep master_link_status
# master_link_status:down`,
        ask: {
          kind: 'pick',
          prompt:
            "The link is about to break while the primary writes block 4. The primary keeps only the newest 1 MB of its stream in memory. Click the oldest block on the primary's row it will still keep.",
          answer: 'p3',
          explain:
            'Each block is about 512 KB, so the newest 1 MB after block 4 is blocks 3 and 4, and block 3 is the oldest the primary can still resend.',
        },
        blocks: linkDown,
        links: [write(4)],
        rows: [primaryRow('2 MB', 'backlog: 1 MB to 2 MB'), cutOffRow],
      },
      {
        title: 'Partial resync sends the gap',
        body: `<p>The network heals. The replica sends <code>PSYNC 8c1f… 1572865</code>: the ID it knows and the first byte it is missing. The primary checks two things: the ID is its own, and that byte is still in the backlog.</p>
<p>Both hold, so it answers <code>+CONTINUE</code> and sends block 4 from the backlog, about 512 KB. This is a <em>partial resynchronization</em>. There is no child process and no snapshot, and the replica keeps all its data.</p>`,
        code: `grep -i partial /var/log/redis/redis-server.log   # on 10.0.0.1
# Partial resynchronization request from 10.0.0.2:6379 accepted.
#   Sending 524288 bytes of backlog starting from offset 1572865.`,
        blocks: [
          app(),
          pri(),
          rep(true),
          ...primary(['on', 'on', 'on', 'on'], [4]),
          snapshot('rdb', 2, true),
          copy(3),
          copy(4, true),
        ],
        links: [psync],
        rows: [
          primaryRow('2 MB', 'answers +CONTINUE'),
          who('10.0.0.2', '8c1f…', '2 MB', 'caught up', 'frozen', 'in sync'),
        ],
      },
      {
        title: 'Too far behind: start over',
        body: `<p>Later the replica is cut off for longer, and the primary writes blocks 5, 6 and 7. The 1 MB backlog now holds only blocks 6 and 7; block 5 was overwritten. The replica asks for the first byte of block 5, and the primary no longer has it.</p>
<p>So the answer is <code>+FULLRESYNC</code>: a new child, a new snapshot of everything, and the replica swaps its copy for it once loaded. Size the backlog for the outages you expect: at 2 MB of writes per second, surviving 60 seconds takes 120 MB.</p>`,
        code: `redis-cli -h 10.0.0.1 INFO stats | grep -E '^sync_(full|partial_ok)'
# sync_full:2
# sync_partial_ok:1
redis-cli -h 10.0.0.1 CONFIG SET repl-backlog-size 128mb`,
        blocks: [
          app(),
          pri(),
          rep(true),
          child(true),
          ...primary(['on', 'on', 'on', 'on', 'lost', 'off', 'off'], [5]),
          snapshot('rdb', 2, true),
          copy(3),
          copy(4),
        ],
        rows: [
          primaryRow('3.5 MB', 'backlog: 2.5 MB to 3.5 MB'),
          who('10.0.0.2', '8c1f…', '2 MB', 'needs 2 MB: out of the backlog', 'warning', 'full sync'),
          who('child', '—', '—', 'new snapshot up to 3.5 MB', 'chunk', 'sending'),
        ],
      },
    ],
  },
  takeaways: [
    'A replication ID names a history of the data and the replication offset counts bytes of its write stream; the same ID and offset mean the same data.',
    'A replica sends PSYNC with the ID and offset it has. If the primary knows the ID and still holds the next byte in its backlog, it answers +CONTINUE and sends only the gap.',
    'Otherwise it answers +FULLRESYNC: a forked child sends an RDB snapshot (straight over the socket by default since Redis 7.0), and the writes made meanwhile follow it.',
    'The backlog is a ring buffer, repl-backlog-size, 1 MB by default. Size it as write rate times the longest outage a replica should survive without a full sync.',
    'Replicas are read-only by default and acknowledge their offset to the primary about once a second.',
  ],
  further: [
    { label: 'Redis replication', href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/replication/' },
    { label: 'PSYNC', href: 'https://redis.io/docs/latest/commands/psync/' },
    { label: 'redis.conf: the REPLICATION section', href: 'https://github.com/redis/redis/blob/unstable/redis.conf' },
    { label: 'src/replication.c', href: 'https://github.com/redis/redis/blob/unstable/src/replication.c' },
  ],
};
