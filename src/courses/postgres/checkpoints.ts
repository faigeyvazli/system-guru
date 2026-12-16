import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: three shared buffers, the WAL (one tile per record, oldest on the left) and the
 * same three pages in the data file. The redo point is a flat marker: a position in the WAL, not a
 * change. The checkpoint record is white. After the crash the buffers are gone; recovery reads pages
 * back into buffers and applies the records that come after the redo point. LSNs are examples.
 */

const BUF_Y = 0;
const WAL_Y = 3;
/**
 * The redo point is a flat marker, and the record after it (UPD, a full-height block) is drawn in front of it.
 * Shifting the marker a little left inside its tile keeps the UPD block from covering the end of "REDO".
 */
const REDO_SHIFT = 0.12;
const FILE_X = 6;
const FILE_Y = 6;

type Page = 0 | 1 | 2;
type BufState = 'clean' | 'dirty';
const buffers = (state: Partial<Record<Page, BufState>>, focus: Page[] = []): Block[] =>
  ([0, 1, 2] as Page[]).flatMap((p) =>
    state[p]
      ? [tup(`b-p${p}`, p + 1, state[p] === 'dirty' ? 'new' : 'live', `p${p}`, { y0: BUF_Y, focus: focus.includes(p) })]
      : [],
  );
const file = (focus: Page[] = []): Block[] =>
  ([0, 1, 2] as Page[]).map((p) =>
    tup(`f-p${p}`, p + 1, 'header', `p${p}`, { x0: FILE_X, y0: FILE_Y, focus: focus.includes(p) }),
  );

interface Rec {
  id: string;
  tile: number;
  label: string;
  lsn: string;
  what: string;
  kind: Block['kind'];
}
const W = {
  w1: { id: 'w1', tile: 1, label: 'UPD', lsn: '0/5000100', what: 'UPDATE page 0', kind: 'chunk' },
  w2: { id: 'w2', tile: 2, label: 'CMT', lsn: '0/5000180', what: 'COMMIT xid 880', kind: 'chunk' },
  w3: { id: 'w3', tile: 3, label: 'UPD', lsn: '0/5000220', what: 'UPDATE page 1', kind: 'chunk' },
  w4: { id: 'w4', tile: 4, label: 'CMT', lsn: '0/50002A0', what: 'COMMIT xid 881', kind: 'chunk' },
  redo: { id: 'redo', tile: 5, label: 'REDO', lsn: '0/5000300', what: 'redo point', kind: 'future' },
  w5: { id: 'w5', tile: 6, label: 'UPD', lsn: '0/5000338', what: 'UPDATE page 2', kind: 'chunk' },
  ckpt: { id: 'ckpt', tile: 7, label: 'CKPT', lsn: '0/50003B8', what: 'checkpoint record', kind: 'frozen' },
  w6: { id: 'w6', tile: 8, label: 'CMT', lsn: '0/5000430', what: 'COMMIT xid 882', kind: 'chunk' },
  w7: { id: 'w7', tile: 9, label: 'UPD', lsn: '0/50004B0', what: 'UPDATE page 1, xid 883', kind: 'chunk' },
} satisfies Record<string, Rec>;
type RecId = keyof typeof W;

const wal = (ids: RecId[], focus: RecId[] = []): Block[] =>
  ids.map((id) => {
    const b = tup(id, W[id].tile, W[id].kind, W[id].label, { y0: WAL_Y, focus: focus.includes(id) });
    return id === 'redo' ? { ...b, x: b.x - REDO_SHIFT } : b;
  });

const link = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const walRow = (id: RecId, state: InspectorRow['state'] = 'chunk', label = 'on disk'): InspectorRow =>
  row([W[id].what, W[id].lsn, label === 'on disk' ? 'pg_wal' : '—'], state, label);
const fact = (what: string, value: string, where: string, state: InspectorRow['state'] = 'neutral', label = 'fact') =>
  row([what, value, where], state, label);

const BEFORE: RecId[] = ['w1', 'w2', 'w3', 'w4'];
const AFTER_CKPT: RecId[] = ['redo', 'w5', 'ckpt'];
const ALL_AFTER: RecId[] = [...AFTER_CKPT, 'w6', 'w7'];

export const lesson: Lesson = {
  slug: 'checkpoints',
  module: 'memory',
  title: 'Surviving a crash',
  summary:
    'When the power goes, everything in shared buffers is lost, and PostgreSQL rebuilds it from the WAL on the next start. Watch a checkpoint mark how far back that replay has to go, then follow the replay itself. These are checkpoints and crash recovery.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ["PostgreSQL's own page cache", 'Write the diary first'],
  scene: {
    floors: [
      { x: 0, y: BUF_Y, cols: 3, rows: 1, numbers: false, label: 'shared buffers' },
      { x: 0, y: WAL_Y, cols: 9, rows: 1, numbers: false, label: 'WAL · oldest on the left' },
      { x: FILE_X, y: FILE_Y, cols: 3, rows: 1, numbers: false, label: 'data file' },
    ],
    legend: [
      { kind: 'new', label: 'dirty buffer' },
      { kind: 'live', label: 'clean buffer' },
      { kind: 'chunk', label: 'WAL record' },
      { kind: 'future', label: 'redo point' },
      { kind: 'frozen', label: 'checkpoint record' },
      { kind: 'header', label: 'page in the data file' },
    ],
    inspector: {
      title: 'WAL and control file',
      hint: 'LSNs are examples; see <code>pg_control_checkpoint()</code>',
      columns: ['what', 'LSN', 'where'],
    },
    steps: [
      {
        title: 'The diary keeps growing',
        body: `<p>After a busy hour, pages 0 and 1 are dirty in shared buffers, and the WAL holds every change since the server started. The data file still has old versions of both pages. Nothing is lost: each change is in the WAL.</p>
<p>But if the server crashed now, where would replaying the WAL have to start? Without a marker, at the very beginning, and the <code>pg_wal</code> directory would also grow until the disk is full.</p>`,
        code: `SELECT pg_current_wal_lsn();

SELECT count(*) AS wal_files FROM pg_ls_waldir();`,
        blocks: [...buffers({ 0: 'dirty', 1: 'dirty', 2: 'clean' }, [0, 1]), ...wal(BEFORE), ...file()],
        rows: BEFORE.map((id) => walRow(id)),
      },
      {
        title: 'A checkpoint writes dirty pages',
        body: `<p>A <em>checkpoint</em> starts by noting the current end of the WAL, the <em>redo point</em>. Then the checkpointer process writes every buffer that was dirty to the data files. It spreads those writes over 90% of the time until the next checkpoint (<code>checkpoint_completion_target</code> 0.9), so the disks are not flooded.</p>
<p>Work goes on meanwhile. An <code>UPDATE</code> on page 2 lands after the redo point, so this checkpoint does not have to include it.</p>`,
        code: `CHECKPOINT;  -- or wait for the next scheduled one

SHOW checkpoint_completion_target;  -- 0.9`,
        blocks: [
          ...buffers({ 0: 'clean', 1: 'clean', 2: 'dirty' }, [0, 1]),
          ...wal([...BEFORE, 'redo', 'w5'], ['redo']),
          ...file([0, 1]),
        ],
        links: [link('b-p0', 'f-p0'), link('b-p1', 'f-p1')],
        rows: [walRow('w4'), fact('redo point', W.redo.lsn, 'checkpoint start', 'neutral', 'marker'), walRow('w5')],
      },
      {
        title: 'Old WAL can go',
        body: `<p>When the writes are done and synced to disk, the checkpointer appends a checkpoint record to the WAL and stores its location in <code>pg_control</code>, a small file PostgreSQL reads first at startup.</p>
<p>Every change before the redo point is now in the data files, so crash recovery will never need those records. PostgreSQL recycles their 16 MB WAL files for new WAL or removes them, unless a replica or the WAL archive still needs them.</p>`,
        code: `SELECT checkpoint_lsn, redo_lsn, checkpoint_time
FROM pg_control_checkpoint();
-- 0/50003B8 | 0/5000300 | 2026-12-13 10:05:00+00`,
        blocks: [...buffers({ 0: 'clean', 1: 'clean', 2: 'dirty' }), ...wal(AFTER_CKPT, ['ckpt']), ...file()],
        rows: [
          fact('redo point', W.redo.lsn, 'pg_control', 'neutral', 'marker'),
          walRow('w5'),
          fact('checkpoint record', W.ckpt.lsn, 'pg_control', 'frozen', 'latest'),
          fact('records before the redo point', '—', 'recycled', 'dead', 'not needed'),
        ],
      },
      {
        title: 'When checkpoints happen',
        body: `<p>A checkpoint starts every <code>checkpoint_timeout</code>, 5 minutes by default, or sooner once about <code>max_wal_size</code>, 1 GB by default, of WAL has been written since the last one. <code>CHECKPOINT</code> and a clean shutdown start one too.</p>
<p>Since PostgreSQL 15, <code>log_checkpoints</code> is on by default, so the server log shows each one with how many buffers it wrote. If they come closer together than 30 seconds because of WAL volume, the log warns you.</p>`,
        code: `SHOW checkpoint_timeout;  -- 5min
SHOW max_wal_size;        -- 1GB

-- PostgreSQL 17 and later
SELECT num_timed, num_requested, buffers_written FROM pg_stat_checkpointer;`,
        blocks: [...buffers({ 0: 'clean', 1: 'clean', 2: 'dirty' }), ...wal(AFTER_CKPT, ['ckpt']), ...file()],
        rows: [
          fact('checkpoint_timeout', '5min', 'scheduled'),
          fact('max_wal_size', '1GB', 'WAL volume'),
          fact('checkpoint_warning', '30s', 'too frequent → log warning'),
        ],
      },
      {
        title: 'More work, then the power fails',
        body: `<p>The transaction that changed page 2 commits. Another transaction, 883, changes page 1 but has not committed yet. Its WAL record reaches disk too, because the WAL is flushed often, not only at commits.</p>
<p>Then the power fails. Shared buffers are memory, so they are simply gone, dirty pages included. What survives is on disk: the data files, as of the checkpoint plus whatever was written since, and the WAL.</p>`,
        code: `-- session A
UPDATE orders SET total = 0 WHERE ctid = '(1,1)';  -- xid 883, no COMMIT

-- the machine loses power`,
        blocks: [...wal(ALL_AFTER, ['w6', 'w7']), ...file([1, 2])],
        rows: [walRow('w5'), walRow('ckpt', 'frozen'), walRow('w6'), walRow('w7')],
      },
      {
        title: 'Recovery replays from the redo point',
        body: `<p>On the next start, the startup process reads <code>pg_control</code>, finds the latest checkpoint record and its redo point, and replays every WAL record after it, in order: it reads the page into a buffer and applies the change. Records before the redo point are never read.</p>
<p>Each record is compared with the page's LSN. If the page already carries this change or a later one, because it was written before the crash, the record is skipped. That makes replaying safe to repeat.</p>`,
        code: `-- server log during startup
-- database system was interrupted; last known up at ...
-- database system was not properly shut down; automatic recovery in progress
-- redo starts at 0/5000300
-- redo done at 0/50004B0`,
        ask: {
          kind: 'choose',
          prompt: 'The server restarts after the crash. Where in the WAL does crash recovery start replaying?',
          options: [
            'At the first record in <code>pg_wal</code>',
            'At the redo point of the latest checkpoint',
            'At the last commit record',
          ],
          answer: 1,
          explain:
            'Every change before the redo point is already in the data files, so recovery starts at the redo point and never reads older records.',
        },
        blocks: [
          ...buffers({ 1: 'dirty', 2: 'dirty' }, [1, 2]),
          ...wal(ALL_AFTER, ['redo', 'w5', 'w7']),
          ...file([1, 2]),
        ],
        links: [link('w5', 'b-p2', 'sees'), link('w7', 'b-p1', 'sees'), link('f-p2', 'b-p2'), link('f-p1', 'b-p1')],
        rows: [
          fact('start', W.redo.lsn, 'from pg_control', 'neutral', 'redo'),
          walRow('w5', 'warning', 'replay'),
          walRow('w6', 'warning', 'replay'),
          walRow('w7', 'warning', 'replay'),
        ],
      },
      {
        title: 'No commit record, no commit',
        body: `<p>Transaction 883 has a WAL record for its change but no commit record. After a crash, PostgreSQL treats every such transaction as aborted. Its new row version on page 1 is replayed but stays invisible to everyone, because its <code>xmin</code> never committed, and <code>VACUUM</code> removes it later.</p>
<p>Transaction 882 had its commit record flushed before the crash, so its change is there. Recovery ends and the server accepts connections, in the same state as at the crash, minus the unfinished transaction.</p>`,
        code: `SELECT xmin, total FROM orders WHERE ctid = '(1,1)';
-- the committed version; the row version of xid 883 is invisible

SELECT pg_xact_status('883');  -- aborted`,
        ask: {
          kind: 'choose',
          prompt:
            'Transaction 883 has a WAL record for its change but no commit record. How does recovery treat it after the crash?',
          options: [
            'As committed, because its change is in the WAL',
            'As aborted, because it has no commit record',
            'As still running, until its client connects again',
          ],
          answer: 1,
          explain:
            'After a crash, every transaction without a commit record in the WAL counts as aborted, so its new row version stays invisible.',
        },
        blocks: [...buffers({ 1: 'dirty', 2: 'dirty' }, [1]), ...wal(ALL_AFTER, ['w6', 'w7']), ...file()],
        rows: [
          row(['xid 882', W.w6.lsn, 'commit record found'], 'live', 'committed'),
          row(['xid 883', W.w7.lsn, 'no commit record'], 'dead', 'aborted'),
        ],
      },
      {
        title: 'The trade-off: writes or wait',
        body: `<p>Checkpoints far apart mean fewer writes: a page changed 50 times between two checkpoints is written once, and fewer full page images go into the WAL. But more WAL piles up after the redo point, so recovery after a crash takes longer.</p>
<p>Checkpoints close together make recovery quick but write more. Many busy servers raise <code>max_wal_size</code> so checkpoints come from <code>checkpoint_timeout</code>, on a steady schedule, rather than from bursts of WAL.</p>`,
        code: `ALTER SYSTEM SET max_wal_size = '8GB';
ALTER SYSTEM SET checkpoint_timeout = '15min';
SELECT pg_reload_conf();`,
        blocks: [...buffers({ 1: 'clean', 2: 'clean' }), ...wal(['redo', 'w5', 'ckpt', 'w6', 'w7']), ...file()],
        rows: [
          fact('checkpoints far apart', 'fewer writes', 'longer recovery', 'neutral', 'trade'),
          fact('checkpoints close together', 'more writes', 'shorter recovery', 'neutral', 'trade'),
        ],
      },
    ],
  },
  takeaways: [
    'A checkpoint notes a redo point, writes every dirty buffer to the data files, then records its location in pg_control. WAL before the redo point is no longer needed for crash recovery.',
    'Checkpoints start every checkpoint_timeout (5 min) or after about max_wal_size (1 GB) of WAL, and spread their writes over checkpoint_completion_target (0.9) of the interval.',
    'Crash recovery replays every WAL record after the redo point, skipping changes a page already has, by comparing LSNs.',
    'A transaction without a commit record in the WAL counts as aborted after a crash. Far-apart checkpoints mean fewer writes but longer recovery.',
  ],
  further: [
    {
      label: 'WAL configuration and checkpoints',
      href: 'https://www.postgresql.org/docs/current/wal-configuration.html',
    },
    {
      label: 'Checkpoint settings',
      href: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#RUNTIME-CONFIG-WAL-CHECKPOINTS',
    },
    {
      label: 'pg_control_checkpoint() and other control data functions',
      href: 'https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-INFO-CONTROLDATA',
    },
    {
      label: 'Transaction and recovery README (source tree)',
      href: 'https://github.com/postgres/postgres/blob/master/src/backend/access/transam/README',
    },
  ],
};
