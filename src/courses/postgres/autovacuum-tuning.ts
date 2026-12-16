import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: four tables side by side, each a bar of dead row versions (height = dead rows as a share of the
 * point where autovacuum starts, capped just above 1). Amber bars are over their threshold and waiting
 * for a worker; teal bars are under it.
 */

interface T {
  id: string;
  label: string;
  name: string;
  rows: string;
}
const TABLES: T[] = [
  { id: 'cfg', label: 'cfg', name: 'settings', rows: '1,000' },
  { id: 'usr', label: 'usr', name: 'users', rows: '2,000,000' },
  { id: 'ord', label: 'ord', name: 'orders', rows: '500,000,000' },
  { id: 'evt', label: 'evt', name: 'events (insert-only)', rows: '300,000,000' },
];

/** fill: dead rows / threshold for each table (0..1+). */
const bars = (fill: Record<string, number>, focus: string[] = []): Block[] =>
  TABLES.map((t, i) => {
    const f = fill[t.id] ?? 0;
    return {
      ...tup(t.id, 2 * i + 1, f >= 1 ? 'new' : 'live', t.label, { focus: focus.includes(t.id) }),
      h: 0.15 + Math.min(f, 1.05) * 0.75,
    };
  });

const tr = (t: string, threshold: string, dead: string, state: InspectorRow['state'] = 'neutral', label = 'table') =>
  row([t, threshold, dead], state, label);

export const lesson: Lesson = {
  slug: 'autovacuum-tuning',
  module: 'ops',
  title: 'Keeping autovacuum ahead on big tables',
  summary:
    'Autovacuum starts on a table once enough of it has changed, by default a fifth. On a 500-million-row table that is 100 million dead rows before it even begins. Watch the trigger formula, lower it per table, speed up the workers, and find what stops vacuum from cleaning at all. This is autovacuum tuning.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Who cleans up old rows', 'The 4-billion counter'],
  scene: {
    cols: 7,
    rows: 1,
    floorLabel: 'tables · bar = dead rows vs trigger point',
    legend: [
      { kind: 'live', label: 'under its trigger point' },
      { kind: 'new', label: 'over: waiting for autovacuum' },
    ],
    inspector: {
      title: 'Autovacuum thresholds',
      hint: 'defaults unless a step changes them',
      columns: ['table', 'vacuum starts at', 'dead rows now'],
    },
    steps: [
      {
        title: 'When autovacuum visits a table',
        body: `<p>Autovacuum looks at each database about once a minute (<code>autovacuum_naptime</code>). It vacuums a table when its dead row versions exceed a threshold: <code>autovacuum_vacuum_threshold</code>, 50 rows, plus <code>autovacuum_vacuum_scale_factor</code>, 0.2, times the table's row count.</p>
<p>For the 1,000-row settings table that is 250 dead rows. For two million users it is 400,050. The rule scales with the table, which is sensible for small tables.</p>`,
        code: `SHOW autovacuum_vacuum_threshold;     -- 50
SHOW autovacuum_vacuum_scale_factor;  -- 0.2

-- starts when n_dead_tup > 50 + 0.2 × reltuples`,
        blocks: bars({ cfg: 0.4, usr: 0.6, ord: 0.3, evt: 0 }, ['cfg', 'usr']),
        rows: [tr('settings (1,000 rows)', '250', '100'), tr('users (2 M rows)', '400,050', '240,000')],
      },
      {
        title: 'A fifth of a huge table',
        body: `<p>For <code>orders</code>, 500 million rows, a fifth is 100 million dead row versions before autovacuum even starts. By then the table and its indexes have grown with all that dead space, queries read through it, and the vacuum itself takes hours.</p>
<p>PostgreSQL 18 caps the trigger with <code>autovacuum_vacuum_max_threshold</code>, 100 million rows by default. That limits the worst case, but for a busy large table it is still far too late.</p>`,
        code: `SELECT relname, n_live_tup, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables
WHERE relname = 'orders';
-- orders | 500000000 | 92000000 | 2026-12-09 ...`,
        blocks: bars({ cfg: 0.4, usr: 0.6, ord: 0.92, evt: 0 }, ['ord']),
        rows: [
          tr('orders (500 M rows)', '100,000,050', '92,000,000', 'warning', 'too late'),
          tr('PostgreSQL 18+', 'capped at 100,000,000', '—'),
        ],
      },
      {
        title: 'Lower the trigger per table',
        body: `<p>Every autovacuum setting can be overridden for one table as a storage parameter. With <code>autovacuum_vacuum_scale_factor = 0.01</code>, <code>orders</code> is vacuumed after 5 million dead rows instead of 100 million: smaller, more frequent runs that keep the table from bloating.</p>
<p>A fixed <code>autovacuum_vacuum_threshold</code> with scale factor 0 works too, for tables whose size you know. The setting takes effect at once, without a restart.</p>`,
        code: `ALTER TABLE orders SET (autovacuum_vacuum_scale_factor = 0.01);
-- trigger: 50 + 0.01 × 500 M = 5,000,050 dead rows

SELECT reloptions FROM pg_class WHERE relname = 'orders';`,
        blocks: bars({ cfg: 0.4, usr: 0.6, ord: 1.04, evt: 0 }, ['ord']),
        rows: [tr('orders', '5,000,050 (scale factor 0.01)', '92,000,000', 'new', 'over: vacuum now')],
      },
      {
        title: 'Insert-only tables need vacuum too',
        ask: {
          kind: 'choose',
          prompt:
            'The <code>events</code> table only ever gets inserts, so it never has dead rows. Does autovacuum ever start on it because of those inserts?',
          options: [
            'No, only dead rows start autovacuum, apart from wraparound protection',
            'Yes, once enough rows have been inserted since the last vacuum',
            'Yes, but only when someone runs <code>ANALYZE</code> on the table',
          ],
          answer: 1,
          explain:
            'An insert threshold, 1,000 plus a fraction of the row count, starts autovacuum so it can set the visibility map and freeze old rows.',
        },
        body: `<p>An append-only <code>events</code> table never makes dead rows, so the dead-row rule never fires. But vacuum also sets the visibility map, which index-only scans rely on, and freezes old rows before wraparound forces it.</p>
<p>Since PostgreSQL 13, inserts count too: <code>autovacuum_vacuum_insert_threshold</code>, 1,000, plus <code>autovacuum_vacuum_insert_scale_factor</code>, 0.2, times the row count. Lower it the same way for big append-only tables.</p>`,
        code: `ALTER TABLE events SET (autovacuum_vacuum_insert_scale_factor = 0.01);

SELECT relname, n_ins_since_vacuum FROM pg_stat_user_tables
WHERE relname = 'events';`,
        blocks: bars({ cfg: 0.4, usr: 0.6, ord: 0.2, evt: 1.02 }, ['evt']),
        rows: [tr('events (insert-only)', '1,000 + 0.01 × rows inserted', 'inserts since last vacuum', 'new', 'over')],
      },
      {
        title: 'Vacuum is throttled on purpose',
        body: `<p>Autovacuum adds up a cost for every page it touches and sleeps when the total reaches <code>vacuum_cost_limit</code>, 200 by default, for <code>autovacuum_vacuum_cost_delay</code>, 2 ms since PostgreSQL 12. That keeps it from swamping the disks, and on modern SSDs it is often too gentle.</p>
<p>Raising the cost limit lets workers do more between naps. Set it per table for the big ones, or globally if vacuum keeps falling behind everywhere.</p>`,
        code: `SHOW autovacuum_vacuum_cost_delay;   -- 2ms
SHOW vacuum_cost_limit;              -- 200

ALTER SYSTEM SET autovacuum_vacuum_cost_limit = 2000;
SELECT pg_reload_conf();`,
        blocks: bars({ cfg: 0.4, usr: 0.6, ord: 0.4, evt: 0.3 }, ['ord', 'evt']),
        rows: [
          tr('cost limit 200, delay 2 ms', 'default pace', '—', 'warning', 'slow'),
          tr('cost limit 2000', 'ten times the work per nap', '—', 'live', 'faster'),
        ],
      },
      {
        title: 'Three workers by default',
        body: `<p><code>autovacuum_max_workers</code>, 3 by default, limits how many tables are vacuumed at once. Two huge tables can keep two workers busy for hours while small, busy tables wait their turn.</p>
<p>The cost limit is shared among running workers, so adding workers alone does not make vacuum faster. Before PostgreSQL 18, changing the worker count needs a restart; 18 allows raising it with a reload, up to <code>autovacuum_worker_slots</code>.</p>`,
        code: `SELECT pid, relid::regclass, phase, heap_blks_scanned, heap_blks_total
FROM pg_stat_progress_vacuum;
-- what each autovacuum worker is doing right now`,
        blocks: bars({ cfg: 1.02, usr: 1.01, ord: 1.04, evt: 1.02 }, ['cfg', 'usr']),
        rows: [
          tr('workers busy', 'orders, events', 'hours each', 'warning', 'busy'),
          tr('waiting', 'settings, users', 'over threshold', 'new', 'queued'),
        ],
      },
      {
        title: 'When vacuum runs but cannot clean',
        ask: {
          kind: 'choose',
          prompt:
            'A transaction has been open for six hours. Autovacuum runs. What does it do with a row version that died after that transaction began?',
          options: [
            'It removes it, because the row is already dead',
            'It removes it after taking a brief lock on the table',
            'It keeps it, since the old transaction may still see it',
          ],
          answer: 2,
          explain:
            'Vacuum may only remove versions that no running transaction could still see, so the oldest open snapshot holds every newer dead row in place.',
        },
        body: `<p>Vacuum may only remove row versions that no running transaction could still see. One session left <code>idle in transaction</code> for six hours, a replication slot nobody reads, a forgotten prepared transaction, or a standby with <code>hot_standby_feedback</code> holds that line back.</p>
<p>Autovacuum then runs on schedule and removes almost nothing. <code>log_autovacuum_min_duration</code> logs each run with the number of rows it removed and the ones it had to keep.</p>`,
        code: `-- the oldest snapshots holding vacuum back
SELECT pid, state, now() - xact_start AS open_for, backend_xmin
FROM pg_stat_activity WHERE backend_xmin IS NOT NULL
ORDER BY age(backend_xmin) DESC LIMIT 5;

SELECT slot_name, active, xmin FROM pg_replication_slots;`,
        blocks: bars({ cfg: 0.4, usr: 0.9, ord: 1.04, evt: 0.5 }, ['ord']),
        rows: [
          tr('idle in transaction, 6 h', 'holds the oldest snapshot', 'rows kept', 'warning', 'blocker'),
          tr('inactive slot / prepared xact', 'same effect', '—', 'warning', 'blocker'),
        ],
      },
      {
        title: 'A short checklist',
        body: `<p>Lower <code>autovacuum_vacuum_scale_factor</code> and the insert scale factor for tables above a few million rows. Raise the cost limit if vacuum cannot keep up. Watch <code>n_dead_tup</code> and <code>last_autovacuum</code>, and long-running transactions.</p>
<p>Avoid turning autovacuum off for a table: it also prevents transaction id wraparound, and when that protection is needed PostgreSQL vacuums anyway, at the worst moment. Most busy servers need only these few changes to keep up.</p>`,
        code: `SELECT relname, n_dead_tup, last_autovacuum, autovacuum_count
FROM pg_stat_user_tables
ORDER BY n_dead_tup DESC
LIMIT 10;`,
        blocks: bars({ cfg: 0.3, usr: 0.4, ord: 0.5, evt: 0.4 }),
        rows: [
          tr('big tables', 'scale factor 0.01 to 0.05', 'smaller, frequent runs', 'live', 'do'),
          tr('fast disks', 'raise cost limit', '—', 'live', 'do'),
          tr('autovacuum off', 'wraparound risk', '—', 'warning', "don't"),
        ],
      },
    ],
  },
  takeaways: [
    'Autovacuum vacuums a table when dead rows exceed 50 + 0.2 × its row count; on large tables that is far too late, so lower the scale factor per table.',
    'Since PostgreSQL 13, insert-only tables are vacuumed after inserts too (1,000 + 0.2 × rows); lower that factor for big append-only tables.',
    'Vacuum is throttled by vacuum_cost_limit (200) and a 2 ms delay; raise the limit on fast disks. Three workers by default share it.',
    'Long transactions, unused replication slots and prepared transactions stop vacuum from removing rows; check backend_xmin and slots.',
  ],
  further: [
    {
      label: 'The autovacuum daemon',
      href: 'https://www.postgresql.org/docs/current/routine-vacuuming.html#AUTOVACUUM',
    },
    { label: 'Autovacuum settings', href: 'https://www.postgresql.org/docs/current/runtime-config-vacuum.html' },
    {
      label: 'Per-table storage parameters',
      href: 'https://www.postgresql.org/docs/current/sql-createtable.html#SQL-CREATETABLE-STORAGE-PARAMETERS',
    },
  ],
};
