import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage, back to front: the AFTER trigger queue, the orders table, and the rows an INSERT is about to
 * write. The trigger function stands at the left. A row that a BEFORE trigger changed carries a "+"
 * (updated_at filled in); a skipped row turns grey and never reaches the table. Queued AFTER events are
 * amber until they fire.
 */

const Q = { x0: 1, y0: 0 };
const T = { x0: 0, y0: 3 };
const IN = { x0: 1, y0: 6 };

const incoming = (ids: number[], focus: number[] = [], skipped: number[] = []): Block[] =>
  ids.map((n) =>
    tup(`in${n}`, n, skipped.includes(n) ? 'neutral' : 'live', `r${n}`, { ...IN, focus: focus.includes(n) }),
  );
const table = (ids: number[], focus: number[] = []): Block[] =>
  ids.map((n) => tup(`t${n}`, n, 'live', `r${n}+`, { ...T, focus: focus.includes(n) }));
const queue = (ids: number[], fired = false, focus: number[] = []): Block[] =>
  ids.map((n) => tup(`q${n}`, n, fired ? 'dead' : 'new', `ev${n}`, { ...Q, focus: focus.includes(n) }));
const trigger = (label: string, focus = false): Block => pillar('trg', -2.2, 3.2, label, { h: 1.3, focus });

const via = (from: string, to: string, kind: Link['kind'] = 'points'): Link => ({
  id: `${from}-${to}`,
  from,
  to,
  kind,
});

const ev = (what: string, detail: string, state: InspectorRow['state'], label: string) =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'triggers',
  module: 'objects',
  title: 'What a trigger does to every row',
  summary:
    'A trigger is a function PostgreSQL calls for you whenever a table changes. Watch a BEFORE trigger rewrite and drop rows on their way in, AFTER events pile up in a queue until the statement ends, and a statement trigger handle all rows at once. These are triggers.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['Why UPDATE writes a new row'],
  scene: {
    floors: [
      { x: Q.x0, y: Q.y0, cols: 3, rows: 1, numbers: false, label: 'AFTER trigger queue' },
      { x: T.x0, y: T.y0, cols: 4, rows: 1, numbers: false, label: 'orders' },
      { x: IN.x0, y: IN.y0, cols: 3, rows: 1, numbers: false, label: 'rows of the INSERT' },
    ],
    legend: [
      { kind: 'live', label: 'row' },
      { kind: 'neutral', label: 'skipped by a BEFORE trigger' },
      { kind: 'new', label: 'queued AFTER event' },
      { kind: 'dead', label: 'event fired' },
      { kind: 'txn', label: 'trigger function' },
    ],
    inspector: {
      title: 'Trigger activity',
      hint: '"+" marks a row a BEFORE trigger changed',
      columns: ['event', 'detail'],
    },
    steps: [
      {
        title: 'A function called for you',
        body: `<p>A <em>trigger</em> ties a function to a table and an event: <code>INSERT</code>, <code>UPDATE</code>, <code>DELETE</code> or <code>TRUNCATE</code>. It fires <code>BEFORE</code> or <code>AFTER</code> the change, and either once per row (<code>FOR EACH ROW</code>) or once per statement.</p>
<p>The function is ordinary PL/pgSQL that returns <code>trigger</code>. Here an <code>INSERT</code> of three orders is about to run against a table with one BEFORE row trigger.</p>`,
        code: `CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER orders_touch BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();`,
        blocks: [trigger('set_updated_at()', true), ...incoming([1, 2, 3])],
        rows: [ev('BEFORE INSERT OR UPDATE', 'FOR EACH ROW: set_updated_at()', 'neutral', 'trigger')],
      },
      {
        title: 'BEFORE can change the row',
        body: `<p>A BEFORE row trigger runs just before each row is written. The row about to be stored is in the variable <code>NEW</code>; whatever row the function returns is the row PostgreSQL writes.</p>
<p>So <code>set_updated_at()</code> fills in <code>updated_at</code> on every row, whatever the application sent. Rows 1 and 2 reach the table changed. The cost is one function call per row, inside the statement.</p>`,
        code: `INSERT INTO orders (customer_id, total)
VALUES (7, 20), (8, 35), (9, -5);
-- each row passes through set_updated_at() first`,
        blocks: [trigger('set_updated_at()'), ...incoming([1, 2, 3], [1, 2]), ...table([1, 2], [1, 2])],
        links: [via('in1', 'trg'), via('trg', 't1'), via('trg', 't2')],
        rows: [
          ev('row 1', 'NEW.updated_at := now(), written', 'live', 'changed'),
          ev('row 2', 'NEW.updated_at := now(), written', 'live', 'changed'),
        ],
      },
      {
        title: 'Returning NULL skips the row',
        ask: {
          kind: 'pick',
          prompt:
            'A BEFORE row trigger, <code>skip_negative()</code>, returns <code>NULL</code> for any row with a negative total. Which incoming row of the earlier <code>INSERT</code> does it skip?',
          answer: 'in3',
          explain:
            'Row 3 had a total of -5, so the trigger returned <code>NULL</code> and PostgreSQL skipped it without an error.',
        },
        body: `<p>If a BEFORE row trigger returns <code>NULL</code> instead of a row, PostgreSQL skips that row: it is not written, and no error is raised. A validation trigger that rejects row 3, with a negative total, this way makes the statement report two rows, not three.</p>
<p>That silence is the risk. If the caller must know, raise an error with <code>RAISE EXCEPTION</code> instead, which aborts the whole statement.</p>`,
        code: `CREATE FUNCTION skip_negative() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.total < 0 THEN RETURN NULL; END IF;  -- silently skipped
  RETURN NEW;
END $$;

-- INSERT 0 2`,
        blocks: [trigger('skip_negative()', true), ...incoming([1, 2, 3], [3], [3]), ...table([1, 2])],
        rows: [
          ev('row 3', 'total -5: trigger returned NULL', 'neutral', 'skipped'),
          ev('command tag', 'INSERT 0 2', 'warning', 'silent'),
        ],
      },
      {
        title: 'AFTER triggers wait in a queue',
        body: `<p>An AFTER row trigger does not run as each row is written. PostgreSQL records an <em>event</em> for every affected row in a queue, and fires the queued events when the statement has finished, so each call sees the table with all of the statement's rows in place.</p>
<p>Here an audit trigger queues one event per inserted order. The queue lives in memory until the events fire.</p>`,
        code: `CREATE TRIGGER orders_audit AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION write_audit_row();

INSERT INTO orders (customer_id, total) VALUES (7, 20), (8, 35);
-- 2 events queued, fired after the INSERT completes`,
        blocks: [trigger('write_audit_row()'), ...incoming([1, 2]), ...table([1, 2]), ...queue([1, 2], false, [1, 2])],
        links: [via('t1', 'q1'), via('t2', 'q2')],
        rows: [
          ev('rows written', 'orders 1 and 2', 'live', 'done'),
          ev('queue', '2 AFTER events, not fired yet', 'new', 'queued'),
        ],
      },
      {
        title: 'The statement ends, the events fire',
        body: `<p>Once the <code>INSERT</code> has written all its rows, PostgreSQL fires the queued events in order: <code>write_audit_row()</code> runs twice. Row-level AFTER triggers fire before any statement-level AFTER triggers.</p>
<p>The queue explains a common surprise: an <code>UPDATE</code> of ten million rows with an AFTER row trigger first queues ten million events in memory, then makes ten million calls. Foreign key checks use this same queue.</p>`,
        code: `-- end of statement: queued events fire
-- write_audit_row() for order 1, then order 2

UPDATE orders SET status = 'archived';   -- 10 M rows → 10 M queued events`,
        blocks: [trigger('write_audit_row()', true), ...table([1, 2]), ...queue([1, 2], true)],
        links: [via('q1', 'trg'), via('q2', 'trg')],
        rows: [
          ev('event 1', 'fired: audit row written', 'dead', 'fired'),
          ev('event 2', 'fired: audit row written', 'dead', 'fired'),
        ],
      },
      {
        title: 'One call for all rows',
        ask: {
          kind: 'choose',
          prompt:
            'One <code>INSERT</code> writes 4 orders. A <code>FOR EACH STATEMENT</code> AFTER trigger is on the table. How many times does its function run?',
          options: [
            '4 times, once for each row',
            'Once for the whole statement',
            'Once for each row, but only at commit',
          ],
          answer: 1,
          explain: 'A statement-level trigger fires once per statement, however many rows it touched.',
        },
        body: `<p>A <code>FOR EACH STATEMENT</code> trigger fires once per statement, however many rows it touched. Since PostgreSQL 10, an AFTER trigger can also declare <em>transition tables</em>: <code>REFERENCING NEW TABLE AS …</code> hands it every new row as a table it can query.</p>
<p>That turns a million per-row calls into one set-based query, for example to keep a daily totals table current with a single <code>INSERT … ON CONFLICT</code>.</p>`,
        code: `CREATE TRIGGER orders_totals AFTER INSERT ON orders
  REFERENCING NEW TABLE AS new_orders
  FOR EACH STATEMENT EXECUTE FUNCTION add_to_totals();

-- inside add_to_totals():
-- INSERT INTO daily_totals SELECT day, sum(total) FROM new_orders
--   GROUP BY day ON CONFLICT (day) DO UPDATE SET total = ...`,
        blocks: [trigger('add_to_totals()', true), ...table([1, 2, 3, 4], [1, 2, 3, 4])],
        links: [via('t4', 'trg')],
        rows: [
          ev('FOR EACH ROW', 'one call per row', 'warning', 'per row'),
          ev('FOR EACH STATEMENT + transition table', 'one call, all rows as new_orders', 'live', 'set-based'),
        ],
      },
      {
        title: 'Part of the same transaction',
        body: `<p>Triggers run inside the statement that fired them, in the same transaction. If a trigger raises an error, the statement fails and its changes are rolled back. Whatever a trigger writes is committed or rolled back together with the change itself.</p>
<p>Triggers can fire other triggers, for example an audit table that has its own trigger. <code>pg_trigger_depth()</code> tells a function how deep it is. Every write pays for every trigger on the table, so keep them short.</p>`,
        code: `SELECT tgname, tgenabled FROM pg_trigger
WHERE tgrelid = 'orders'::regclass AND NOT tgisinternal;

-- inside a trigger function
IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;  -- avoid loops`,
        blocks: [trigger('write_audit_row()'), ...table([1, 2, 3, 4])],
        rows: [
          ev('trigger error', 'statement fails, changes rolled back', 'warning', 'atomic'),
          ev('nested triggers', 'pg_trigger_depth() > 1', 'neutral', 'depth'),
        ],
      },
      {
        title: 'Deferred to COMMIT, and on views',
        body: `<p>A <em>constraint trigger</em> declared <code>DEFERRABLE INITIALLY DEFERRED</code> queues its events until <code>COMMIT</code> instead of the end of the statement, so a transaction may pass through states that break a rule as long as it ends in one that does not.</p>
<p><code>INSTEAD OF</code> triggers, allowed only on views, replace the write itself: they make a complex view writable by writing to the tables underneath.</p>`,
        code: `CREATE CONSTRAINT TRIGGER check_balanced
  AFTER INSERT OR UPDATE ON ledger
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_balanced();
-- fires at COMMIT`,
        blocks: [trigger('assert_balanced()', true), ...table([1, 2, 3, 4]), ...queue([1, 2, 3])],
        rows: [
          ev('constraint trigger, deferred', 'events fire at COMMIT', 'new', 'deferred'),
          ev('INSTEAD OF', 'views only; replaces the write', 'neutral', 'views'),
        ],
      },
    ],
  },
  takeaways: [
    'A trigger calls a function BEFORE or AFTER INSERT, UPDATE, DELETE or TRUNCATE, once per row or once per statement.',
    'A BEFORE row trigger can change the row through NEW, or return NULL to skip it silently.',
    'AFTER row events are queued in memory and fire when the statement ends; large statements queue one event per row. Transition tables (10+) let one statement trigger handle all rows.',
    'Triggers run inside the same transaction and add their cost to every write; constraint triggers can be deferred to COMMIT.',
  ],
  further: [
    { label: 'Overview of trigger behavior', href: 'https://www.postgresql.org/docs/current/trigger-definition.html' },
    { label: 'CREATE TRIGGER', href: 'https://www.postgresql.org/docs/current/sql-createtrigger.html' },
    { label: 'PL/pgSQL trigger functions', href: 'https://www.postgresql.org/docs/current/plpgsql-trigger.html' },
  ],
};
