import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: a base backup (back floor) and the WAL archive (front floor), one tile per archived WAL segment,
 * labelled with the hour it ends at. A restore copies the base backup back and replays archived segments
 * in order (focused) until the recovery target, a flat marker; segments after it are not replayed (grey).
 */

const BASE_Y = 0;
const ARCH_Y = 3;
const HOURS = ['04', '06', '08', '10', '12', '14'];

const base = (focus = false): Block => tup('base', 1, 'frozen', 'base', { y0: BASE_Y, focus });
const dump = (focus = false): Block => tup('dump', 3, 'chunk', 'dump', { y0: BASE_Y, focus });
const archive = (count: number, opts: { replay?: number; skip?: number[]; focus?: number[] } = {}): Block[] =>
  HOURS.slice(0, count).map((h, i) => {
    const n = i + 1;
    const kind: Block['kind'] = opts.skip?.includes(n) ? 'neutral' : opts.replay && n <= opts.replay ? 'live' : 'key';
    return tup(`w${n}`, n, kind, h, { y0: ARCH_Y, focus: opts.focus?.includes(n) });
  });
/** Flat marker in the middle of the 10–12 segment: 10:14 lies inside it. */
const target = (): Block => ({
  ...tup('target', 5, 'future', 'stop', { y0: ARCH_Y }),
  x: 4.32,
  y: ARCH_Y + 0.9,
  w: 0.66,
  d: 0.3,
});
const server = (label: string, focus = false): Block => pillar('srv', 5.2, -1.6, label, { h: 1.3, focus });
const replay = (ns: number[]): Link[] => ns.map((n) => ({ id: `rp${n}`, from: `w${n}`, to: 'srv', kind: 'sees' }));

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'backups-pitr',
  module: 'ops',
  title: 'Restore to any second',
  summary:
    'A nightly dump can only take you back to last night. Watch a base backup plus a continuous archive of WAL files let you rebuild the database as it was at 10:14:00, just before someone ran the wrong DELETE. These are base backups, WAL archiving and point-in-time recovery.',
  minutes: 10,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Write the diary first', 'Surviving a crash'],
  scene: {
    floors: [
      { x: 0, y: BASE_Y, cols: 3, rows: 1, numbers: false, label: 'backups' },
      { x: 0, y: ARCH_Y, cols: 6, rows: 1, numbers: false, label: 'WAL archive · segment ends at hour' },
    ],
    legend: [
      { kind: 'frozen', label: 'base backup (Sunday 02:00)' },
      { kind: 'chunk', label: 'pg_dump file' },
      { kind: 'key', label: 'archived WAL segment' },
      { kind: 'live', label: 'replayed' },
      { kind: 'future', label: 'recovery target' },
      { kind: 'neutral', label: 'not replayed' },
    ],
    inspector: {
      title: 'Backup and recovery',
      hint: 'times are examples; one segment shown per two hours',
      columns: ['piece', 'detail'],
    },
    steps: [
      {
        title: 'Three ways to back up',
        body: `<p>The docs list three approaches. An SQL dump with <code>pg_dump</code> writes out the database as SQL or an archive file. A file-system copy of the data directory works only while the server is stopped. <em>Continuous archiving</em> combines a copy of the data files taken while the server runs, a <em>base backup</em>, with every WAL file written since.</p>
<p>Only the third can restore to an arbitrary moment. The others restore to the moment the copy was taken.</p>`,
        code: `pg_dump -Fc -f shop.dump shop        # logical, one database
pg_basebackup -D /backup/base -Ft -z  # physical, whole cluster`,
        blocks: [base(), dump()],
        rows: [
          r('pg_dump', 'one database, as of the start of the dump', 'chunk', 'logical'),
          r('base backup + WAL', 'whole cluster, any moment after the backup', 'frozen', 'physical'),
        ],
      },
      {
        title: 'pg_dump: a snapshot, nothing after',
        body: `<p><code>pg_dump</code> reads the database through one snapshot, so the dump is consistent as of the moment it started, and it does not block normal reads and writes while it runs. It is the right tool for small databases, for copying one database elsewhere, and for moving data between major versions.</p>
<p>Its limits: a restore replays every row and rebuilds every index, which takes hours for hundreds of gigabytes, and any change after the dump started is lost.</p>`,
        code: `pg_dump -Fc -f shop.dump shop
pg_restore -d shop_restored -j 8 shop.dump   # parallel restore`,
        blocks: [base(), dump(true)],
        rows: [
          r('consistent as of', 'the start of the dump', 'chunk', 'snapshot'),
          r('changes after the start', 'not in the dump', 'warning', 'lost'),
        ],
      },
      {
        title: 'A base backup copies files while running',
        body: `<p><code>pg_basebackup</code> copies the whole data directory over a replication connection while the server keeps working. Pages change during the copy, so the files on their own are not consistent.</p>
<p>That is fine, for the same reason a crash is fine: replaying the WAL written from the start to the end of the copy brings every page to one consistent state. A base backup is useless without at least that WAL.</p>`,
        code: `pg_basebackup -h db1 -U replicator -D /backup/2026-12-13 -Ft -z -X stream
# -X stream: include the WAL written during the backup`,
        blocks: [base(true), dump()],
        rows: [
          r('base backup', 'files copied while running, Sunday 02:00', 'frozen', 'copy'),
          r('WAL during the copy', 'needed to make it consistent', 'neutral', 'required'),
        ],
      },
      {
        title: 'Archive every WAL segment',
        body: `<p>With <code>archive_mode = on</code>, the server hands each finished 16 MB WAL segment to <code>archive_command</code>, or since PostgreSQL 15 to an <code>archive_library</code>, which copies it to safe storage elsewhere. The command must return success only when the copy is really safe: the server then recycles its own copy.</p>
<p>Together, Sunday's base backup and every segment since describe every change up to a few seconds ago.</p>`,
        code: `-- postgresql.conf
archive_mode = on
archive_command = 'test ! -f /archive/%f && cp %p /archive/%f'

SELECT archived_count, last_archived_wal, failed_count FROM pg_stat_archiver;`,
        blocks: [base(), dump(), ...archive(6, { focus: [1, 2, 3, 4, 5, 6] })],
        rows: [
          r('archive_command', '%p = segment path, %f = file name', 'key', 'archive'),
          r('pg_stat_archiver', 'failed_count must stay 0', 'warning', 'watch'),
        ],
      },
      {
        title: '10:15: the wrong DELETE',
        body: `<p>At 10:15 a migration runs <code>DELETE FROM orders</code> without its <code>WHERE</code> clause and commits. Replicas replay it within milliseconds, so they cannot help. Last night's dump would lose a whole morning of orders.</p>
<p>The archive still has everything: the base backup from Sunday and every WAL segment since, including the one with the bad delete. The goal is the database as it was at 10:14:00.</p>`,
        code: `-- 10:15:02
DELETE FROM orders;   -- forgot the WHERE
COMMIT;

SELECT now();  -- note the time: the target is just before this`,
        blocks: [base(), ...archive(6, { focus: [5] })],
        rows: [
          r('10:15', 'DELETE FROM orders committed', 'dead', 'mistake'),
          r('target', '2026-12-15 10:14:00', 'neutral', 'goal'),
        ],
      },
      {
        title: 'Point-in-time recovery',
        ask: {
          kind: 'choose',
          prompt:
            'The restore server replays archived WAL toward the target of 10:14:00. The bad <code>DELETE</code> committed at 10:15. What happens to it?',
          options: [
            'Recovery applies it, then rolls it back at the end',
            'Recovery stops before it, so it is never applied',
            'Recovery applies it and skips only the rows it deleted',
          ],
          answer: 1,
          explain:
            'Recovery replays WAL in order and stops at the first transaction that committed after the target, so the delete never happens on the restored server.',
        },
        body: `<p>On a separate server, restore the base backup, set <code>restore_command</code> to fetch segments from the archive and <code>recovery_target_time</code> to 10:14:00, and create an empty <code>recovery.signal</code> file. Then start PostgreSQL.</p>
<p>It replays the archived WAL in order, exactly as in crash recovery, and stops at the first transaction that committed after the target. The bad delete is never applied. This is <em>point-in-time recovery</em>.</p>`,
        code: `-- postgresql.conf on the restore server
restore_command = 'cp /archive/%f %p'
recovery_target_time = '2026-12-15 10:14:00'

touch $PGDATA/recovery.signal   # then start the server`,
        blocks: [base(true), ...archive(6, { replay: 5, skip: [6] }), target(), server('restoring', true)],
        links: replay([1, 2, 3, 4, 5]),
        rows: [
          r('replayed', 'segments up to 10:14:00, part of the 10–12 one', 'live', 'replay'),
          r('the DELETE', 'after the target: not applied', 'neutral', 'skipped'),
        ],
      },
      {
        title: 'Pause, check, promote',
        ask: {
          kind: 'choose',
          prompt: 'With default settings, what does the restore server do when recovery reaches the target time?',
          options: [
            'It pauses, so you can connect read-only and check the data',
            'It promotes itself and starts accepting writes',
            'It shuts down until you restart it',
          ],
          answer: 0,
          explain:
            'The default <code>recovery_target_action</code> is <code>pause</code>, which leaves the server up for read-only checks before you decide to promote.',
        },
        body: `<p>When it reaches the target, recovery pauses by default (<code>recovery_target_action = 'pause'</code>), so you can connect read-only and check that the orders are back. If you need a later target, set it and restart; an earlier one means starting again from the base backup.</p>
<p>Then promote the server. It starts a new timeline, so its WAL never mixes with the old server's, and the orders can be copied back to production or the restored server can take over.</p>`,
        code: `SELECT count(*) FROM orders;    -- the orders are back

SELECT pg_promote();            -- end recovery, new timeline
SELECT timeline_id FROM pg_control_checkpoint();`,
        blocks: [base(), ...archive(6, { replay: 5, skip: [6] }), target(), server('promoted', true)],
        rows: [
          r('recovery_target_action', 'pause (default): check first', 'neutral', 'pause'),
          r('pg_promote()', 'read-write, new timeline', 'live', 'done'),
        ],
      },
      {
        title: 'Incremental backups, and testing',
        body: `<p>Restoring from a week-old base backup means replaying a week of WAL. Since PostgreSQL 17, <code>pg_basebackup --incremental</code> copies only blocks changed since an earlier backup, using WAL summaries from <code>summarize_wal = on</code>, and <code>pg_combinebackup</code> merges them into a full backup.</p>
<p>Whatever the setup, a backup you have never restored is a hope, not a backup. Restore one on a schedule and measure how long it takes.</p>`,
        code: `-- PostgreSQL 17 and later
ALTER SYSTEM SET summarize_wal = on;
pg_basebackup -D /backup/mon --incremental=/backup/sun/backup_manifest
pg_combinebackup /backup/sun /backup/mon -o /restore/full`,
        blocks: [base(), dump(), ...archive(6)],
        rows: [
          r('incremental backup (17+)', 'changed blocks only', 'frozen', 'faster'),
          r('restore test', 'scheduled, timed', 'warning', 'essential'),
        ],
      },
    ],
  },
  takeaways: [
    'pg_dump gives a consistent logical copy of one database as of its start; it cannot restore to any later moment.',
    'A base backup copies the data files while the server runs; WAL replay makes it consistent.',
    'With every WAL segment archived, a base backup can be restored and replayed to any moment after it: set restore_command, recovery_target_time and recovery.signal.',
    'Recovery pauses at the target by default; promote to continue on a new timeline. Test restores regularly; PostgreSQL 17 adds incremental backups.',
  ],
  further: [
    { label: 'Backup and restore', href: 'https://www.postgresql.org/docs/current/backup.html' },
    {
      label: 'Continuous archiving and point-in-time recovery',
      href: 'https://www.postgresql.org/docs/current/continuous-archiving.html',
    },
    {
      label: 'Recovery target settings',
      href: 'https://www.postgresql.org/docs/current/runtime-config-wal.html#RUNTIME-CONFIG-WAL-RECOVERY-TARGET',
    },
    { label: 'pg_basebackup', href: 'https://www.postgresql.org/docs/current/app-pgbasebackup.html' },
  ],
};
