import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: the old cluster's data directory (back floor) and the new cluster's (front floor). Tile 1 is the
 * system catalog, the part whose format changes between major versions; tiles 2–4 are table and index
 * files, whose format does not. pg_upgrade rebuilds the catalog from a schema dump and copies or links
 * the data files across.
 */

const OLD_Y = 0;
const NEW_Y = 3;
const NEW_X = 1;
const FILES = ['f1', 'f2', 'f3'];

const old = (opts: { focus?: string[]; dim?: boolean } = {}): Block[] => [
  tup('ocat', 1, opts.dim ? 'neutral' : 'header', 'cat', { y0: OLD_Y, focus: opts.focus?.includes('cat') }),
  ...FILES.map((f, i) =>
    tup(`o${f}`, i + 2, opts.dim ? 'neutral' : 'live', f, { y0: OLD_Y, focus: opts.focus?.includes(f) }),
  ),
];
type Mode = 'copy' | 'link' | 'none';
const fresh = (opts: { cat?: boolean; files?: Mode; focus?: string[] } = {}): Block[] => [
  ...(opts.cat ? [tup('ncat', 1, 'frozen', 'cat', { x0: NEW_X, y0: NEW_Y, focus: opts.focus?.includes('cat') })] : []),
  ...(opts.files && opts.files !== 'none'
    ? FILES.map((f, i) =>
        tup(`n${f}`, i + 2, opts.files === 'link' ? 'chunk' : 'live', f, {
          x0: NEW_X,
          y0: NEW_Y,
          focus: opts.focus?.includes(f),
        }),
      )
    : []),
];
const across = (kind: Link['kind']): Link[] => FILES.map((f) => ({ id: `${f}-x`, from: `o${f}`, to: `n${f}`, kind }));

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'major-upgrades',
  module: 'ops',
  title: 'Moving to a new major version',
  summary:
    'A minor release is a restart; a major one changes how the system catalog is stored, so the data directory cannot simply be reused. Watch pg_upgrade rebuild the catalog and carry the data files across by copying or hard-linking them in minutes, and what to do before and after. This is pg_upgrade.',
  minutes: 8,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Copying changes, not pages', 'How PostgreSQL guesses row counts'],
  scene: {
    floors: [
      { x: 0, y: OLD_Y, cols: 4, rows: 1, numbers: false, label: 'old cluster · version 17' },
      { x: NEW_X, y: NEW_Y, cols: 4, rows: 1, numbers: false, label: 'new cluster · version 18' },
    ],
    legend: [
      { kind: 'header', label: 'old system catalog' },
      { kind: 'frozen', label: 'new system catalog' },
      { kind: 'live', label: 'data file (copied)' },
      { kind: 'chunk', label: 'data file (hard link, shared)' },
      { kind: 'neutral', label: 'old cluster, no longer used' },
    ],
    inspector: {
      title: 'Upgrade steps',
      hint: 'example: 17 to 18, 2 TB of data',
      columns: ['step', 'detail'],
    },
    steps: [
      {
        title: 'Minor and major releases',
        body: `<p>A minor release, such as 18.1 to 18.2, only fixes bugs. The data directory stays as it is: install the new binaries and restart, a minute of downtime.</p>
<p>A major release, such as 17 to 18, can change how the system catalog, the tables that describe your tables, is stored. The new server will not start on an old data directory. There are three ways across: dump and restore, <code>pg_upgrade</code>, or logical replication.</p>`,
        code: `SELECT version();
-- PostgreSQL 17.6 ...

SHOW server_version_num;  -- 170006`,
        blocks: [...old({ focus: ['cat'] })],
        rows: [
          r('minor (18.1 → 18.2)', 'new binaries, restart', 'live', 'easy'),
          r('major (17 → 18)', 'catalog format changes', 'warning', 'migrate'),
        ],
      },
      {
        title: 'Dump and restore: simple, slow',
        body: `<p><code>pg_dumpall</code> into a new 18 cluster always works, and the result is a freshly built database without bloat. But it writes every row out and in again and rebuilds every index.</p>
<p>For 2 TB that can take many hours, and the application is down, or read-only, for all of it. It is the right choice for small databases and the fallback when nothing else fits.</p>`,
        code: `pg_dumpall -h old -f all.sql
psql -h new -f all.sql        # hours for large databases`,
        blocks: [...old(), ...fresh({ cat: true, files: 'copy' })],
        rows: [
          r('dump and restore', 'every row rewritten, every index rebuilt', 'warning', 'slow'),
          r('downtime', 'the whole run', 'warning', 'long'),
        ],
      },
      {
        title: 'pg_upgrade: rebuild only the catalog',
        body: `<p>Table and index files keep the same format between major versions; the catalog is what changes. <code>pg_upgrade</code> uses that. It dumps only the schema from the old cluster, creates it in a new, empty cluster made with <code>initdb</code>, and then moves the data files across unchanged.</p>
<p>Run it with <code>--check</code> first: it reports incompatibilities, such as missing extensions, without changing anything.</p>`,
        code: `/usr/lib/postgresql/18/bin/initdb -D /data/18
pg_upgrade --check \\
  -b /usr/lib/postgresql/17/bin -B /usr/lib/postgresql/18/bin \\
  -d /data/17 -D /data/18`,
        blocks: [...old({ focus: ['cat'] }), ...fresh({ cat: true, focus: ['cat'] })],
        rows: [
          r('schema', 'dumped and recreated in the new catalog', 'frozen', 'rebuilt'),
          r('data files', 'carried across unchanged', 'live', 'reused'),
        ],
      },
      {
        title: 'Copy or link',
        ask: {
          kind: 'choose',
          prompt:
            'You run <code>pg_upgrade --link</code>, start the new cluster and let the application write to it. Can you still start the old cluster?',
          options: [
            'Yes, it is unchanged because the upgrade only read from it',
            'Yes, but only until the first checkpoint on the new cluster',
            'No, the two clusters share data files that the new one has written to',
          ],
          answer: 2,
          explain:
            'Hard links make both clusters point at the same files, so once the new server writes to them the old cluster is unsafe to use.',
        },
        body: `<p>By default <code>pg_upgrade</code> copies the data files, which needs twice the disk space and takes as long as copying 2 TB. With <code>--link</code> it creates hard links instead: both clusters point at the same files, and the upgrade takes minutes.</p>
<p>The catch: once the new server starts and writes to those files, the old cluster can no longer be used. Take a backup first. <code>--clone</code> uses file cloning where the file system supports it, as fast as links without sharing writes.</p>`,
        code: `pg_upgrade --link \\
  -b /usr/lib/postgresql/17/bin -B /usr/lib/postgresql/18/bin \\
  -d /data/17 -D /data/18
# minutes, regardless of data size`,
        blocks: [...old(), ...fresh({ cat: true, files: 'link', focus: ['f1', 'f2', 'f3'] })],
        links: across('points'),
        rows: [
          r('--copy (default)', 'twice the disk, hours for 2 TB', 'neutral', 'safe'),
          r('--link', 'minutes; old cluster unusable after start', 'warning', 'fast'),
          r('--clone', 'fast where the file system supports it', 'neutral', 'option'),
        ],
      },
      {
        title: 'Statistics after the upgrade',
        ask: {
          kind: 'choose',
          prompt:
            'You upgrade from PostgreSQL 16 to 17 with <code>pg_upgrade</code>. What planner statistics does the new cluster start with?',
          options: [
            'None: it needs <code>ANALYZE</code> before plans are reliable',
            'All of them, copied from the old cluster',
            'Only the statistics of tables with a primary key',
          ],
          answer: 0,
          explain:
            'Before PostgreSQL 18, <code>pg_upgrade</code> does not carry statistics across, so the planner has nothing until <code>ANALYZE</code> runs.',
        },
        body: `<p>Before PostgreSQL 18, <code>pg_upgrade</code> did not carry planner statistics across. The new server started with none, and plans could be terrible until <code>ANALYZE</code> had run on every table.</p>
<p>Upgrading to 18 or later keeps most statistics, though not all, extended statistics among them. The documented step is to run <code>vacuumdb</code> afterwards, and from 18 it can fill in only what is missing.</p>`,
        code: `# upgrading to 14–17: analyze everything, quickest first pass first
vacuumdb --all --analyze-in-stages

# upgrading to 18 or later: only what pg_upgrade did not carry over
vacuumdb --all --analyze-in-stages --missing-stats-only`,
        blocks: [...old({ dim: true }), ...fresh({ cat: true, files: 'link', focus: ['cat'] })],
        rows: [
          r('to 14–17', 'no statistics: run ANALYZE everywhere', 'warning', 'needed'),
          r('to 18+', 'most statistics kept', 'live', 'kept'),
        ],
      },
      {
        title: 'Extensions and replicas',
        body: `<p>Every extension used in the old cluster must be installed for the new version first, as packages; pg_upgrade recreates the extension objects itself, so do not run <code>CREATE EXTENSION</code> beforehand. Afterwards, <code>ALTER EXTENSION … UPDATE</code> brings each to its newest version.</p>
<p>Streaming standbys cannot follow a major version change by themselves. They must be upgraded with the documented rsync procedure, or rebuilt from a new base backup.</p>`,
        code: `-- after the upgrade, in each database
SELECT extname, extversion FROM pg_extension;
ALTER EXTENSION pg_stat_statements UPDATE;`,
        blocks: [...old({ dim: true }), ...fresh({ cat: true, files: 'link' })],
        rows: [
          r('extensions', 'install packages first; ALTER EXTENSION … UPDATE after', 'neutral', 'prep'),
          r('standbys', 'rsync procedure or new base backup', 'warning', 'rebuild'),
        ],
      },
      {
        title: 'Almost no downtime: logical replication',
        body: `<p>For the shortest switch, build the new cluster beside the old one and fill it with logical replication from the previous lesson. When it has caught up, stop writes briefly, let the last changes arrive, move sequences ahead, and point the application at the new server.</p>
<p>Downtime is seconds, not the length of a copy. Since PostgreSQL 17, <code>pg_upgrade</code> also keeps logical slots and subscriptions, so existing logical replication survives an upgrade.</p>`,
        code: `-- old (17): publish everything
CREATE PUBLICATION upgrade_pub FOR ALL TABLES;
-- new (18), after restoring the schema with pg_dump --schema-only:
CREATE SUBSCRIPTION upgrade_sub CONNECTION 'host=old dbname=shop'
  PUBLICATION upgrade_pub;`,
        blocks: [...old(), ...fresh({ cat: true, files: 'copy' })],
        links: across('sees'),
        rows: [
          r('logical replication', 'new cluster catches up while old serves traffic', 'live', 'online'),
          r('switchover', 'seconds of read-only', 'live', 'short'),
        ],
      },
    ],
  },
  takeaways: [
    'Minor releases only need new binaries and a restart; a major release changes the catalog format, so the data directory must be migrated.',
    'pg_upgrade rebuilds the catalog from a schema dump and reuses the data files; --link makes it take minutes, but the old cluster cannot be used once the new one starts.',
    'Run pg_upgrade --check first, install extension packages for the new version, and run vacuumdb --analyze-in-stages after (statistics are carried over only from 18 on).',
    'Logical replication into a new cluster gives a switchover of seconds; standbys need the rsync procedure or a rebuild.',
  ],
  further: [
    { label: 'pg_upgrade', href: 'https://www.postgresql.org/docs/current/pgupgrade.html' },
    { label: 'Upgrading a PostgreSQL cluster', href: 'https://www.postgresql.org/docs/current/upgrading.html' },
    {
      label: 'Logical replication: upgrade',
      href: 'https://www.postgresql.org/docs/current/logical-replication-upgrade.html',
    },
  ],
};
