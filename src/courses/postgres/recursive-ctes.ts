import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { row } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: an org chart on a 5 × 3 grid, one row per level below Ana (back row = Ana). Each employee keeps
 * one block. Grey: not reached yet; amber: in the working table this round; teal: already in the result.
 * Arrows run from a manager to the reports the current round finds.
 */

interface Emp {
  id: string;
  name: string;
  x: number;
  y: number;
  manager?: string;
}
const EMP: Emp[] = [
  { id: 'ana', name: 'Ana', x: 2, y: 0 },
  { id: 'ben', name: 'Ben', x: 1, y: 1, manager: 'ana' },
  { id: 'cy', name: 'Cy', x: 3, y: 1, manager: 'ana' },
  { id: 'dee', name: 'Dee', x: 0, y: 2, manager: 'ben' },
  { id: 'eli', name: 'Eli', x: 2, y: 2, manager: 'ben' },
  { id: 'fay', name: 'Fay', x: 4, y: 2, manager: 'cy' },
];
const LEVEL: Record<string, number> = { ana: 0, ben: 1, cy: 1, dee: 2, eli: 2, fay: 2 };

type St = 'todo' | 'work' | 'done';
const chart = (state: (e: Emp) => St, focus: string[] = []): Block[] =>
  EMP.map((e) => {
    const s = state(e);
    return {
      id: e.id,
      x: e.x + 0.14,
      y: e.y + 0.14,
      label: e.name,
      kind: s === 'todo' ? 'header' : s === 'work' ? 'new' : 'live',
      focus: focus.includes(e.id),
    };
  });
const byRound =
  (round: number) =>
  (e: Emp): St =>
    LEVEL[e.id] < round ? 'done' : LEVEL[e.id] === round ? 'work' : 'todo';
const reports = (managers: string[]): Link[] =>
  EMP.filter((e) => e.manager && managers.includes(e.manager)).map((e) => ({
    id: `${e.manager}-${e.id}`,
    from: e.manager!,
    to: e.id,
    kind: 'points',
  }));

const tbl = (what: string, rowsIn: string, state: InspectorRow['state'], label: string) =>
  row([what, rowsIn], state, label);

export const lesson: Lesson = {
  slug: 'recursive-ctes',
  module: 'queries',
  title: 'Recursive queries, one level at a time',
  summary:
    'An org chart, a category tree or a graph of flights cannot be walked with a fixed number of joins. Watch WITH RECURSIVE start from one row and add one level per round until a round finds nothing new, and see how UNION, CYCLE and SEARCH keep it finite and ordered.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19 (SEARCH and CYCLE since 14)',
  prerequisites: ['When a CTE runs once and when it is folded in'],
  scene: {
    cols: 5,
    rows: 3,
    floorLabel: 'employees under Ana · row = level',
    legend: [
      { kind: 'header', label: 'not reached yet' },
      { kind: 'new', label: 'in the working table' },
      { kind: 'live', label: 'in the result' },
    ],
    inspector: {
      title: 'Tables during evaluation',
      hint: 'the working table holds only the rows found in the last round',
      columns: ['table', 'rows'],
    },
    steps: [
      {
        title: 'A table that points at itself',
        body: `<p>An <code>employees</code> table stores each person's manager in <code>manager_id</code>, a reference to another row of the same table. "Everyone under Ana" needs one join for her direct reports, two for theirs, and so on. The number of levels is not known in advance.</p>
<p><code>WITH RECURSIVE</code> handles any depth. It has two parts joined by <code>UNION ALL</code>: a starting query and a query that refers to the CTE itself.</p>`,
        code: `WITH RECURSIVE under_ana AS (
  SELECT id, name, 0 AS depth FROM employees WHERE name = 'Ana'
  UNION ALL
  SELECT e.id, e.name, u.depth + 1
  FROM employees e JOIN under_ana u ON e.manager_id = u.id
)
SELECT * FROM under_ana;`,
        blocks: chart(() => 'todo'),
        rows: [tbl('employees', '6 people under Ana, 3 levels', 'neutral', 'table')],
      },
      {
        title: 'Round 0: the starting query',
        body: `<p>PostgreSQL runs the first part, the <em>non-recursive term</em>, once. It finds Ana. Her row goes into the result, and also into a <em>working table</em>, which holds only the rows found in the latest round.</p>
<p>The recursive part never sees the whole result, only the working table. That is what makes each round cheap. The working table is internal: you never name it in SQL.</p>`,
        code: `-- non-recursive term, run once
SELECT id, name, 0 AS depth FROM employees WHERE name = 'Ana';
-- working table: Ana`,
        blocks: chart(byRound(0), ['ana']),
        rows: [tbl('result', 'Ana', 'live', 'result'), tbl('working table', 'Ana', 'new', 'working')],
      },
      {
        title: 'Round 1: join to the working table',
        ask: {
          kind: 'choose',
          prompt: 'Round 1 finds Ben and Cy. Which rows does the working table hold when round 2 starts?',
          options: ['Ana, Ben and Cy', 'Only Ben and Cy', 'Only Ana'],
          answer: 1,
          explain:
            'Each round replaces the working table with the rows it just found, so Ana leaves and Ben and Cy take her place.',
        },
        body: `<p>Now the <em>recursive term</em> runs, with <code>under_ana</code> standing for the working table: it joins <code>employees</code> to Ana's row and finds her two reports, Ben and Cy, at depth 1.</p>
<p>They are appended to the result. Then they replace the working table: Ana leaves it, because her reports have been found. The new rows go into an intermediate table first, which then becomes the working table.</p>`,
        code: `-- recursive term, under_ana = working table (Ana)
SELECT e.id, e.name, u.depth + 1
FROM employees e JOIN under_ana u ON e.manager_id = u.id;
-- Ben (1), Cy (1)`,
        blocks: chart(byRound(1), ['ben', 'cy']),
        links: reports(['ana']),
        rows: [tbl('result', 'Ana, Ben, Cy', 'live', 'result'), tbl('working table', 'Ben, Cy', 'new', 'working')],
      },
      {
        title: 'Round 2: the next level',
        body: `<p>The recursive term runs again, now against Ben and Cy. It finds Dee and Eli under Ben, and Fay under Cy, at depth 2. They join the result and become the working table.</p>
<p>Each round costs one join between <code>employees</code> and a small working table. An index on <code>manager_id</code> makes that join a few index lookups. Three people found this round, so three people to explore in the next.</p>`,
        code: `-- recursive term, working table = Ben, Cy
-- Dee (2), Eli (2), Fay (2)

CREATE INDEX ON employees (manager_id);`,
        blocks: chart(byRound(2), ['dee', 'eli', 'fay']),
        links: reports(['ben', 'cy']),
        rows: [
          tbl('result', 'Ana, Ben, Cy, Dee, Eli, Fay', 'live', 'result'),
          tbl('working table', 'Dee, Eli, Fay', 'new', 'working'),
        ],
      },
      {
        title: 'An empty round ends it',
        ask: {
          kind: 'choose',
          prompt: 'Round 3 joins <code>employees</code> to Dee, Eli and Fay. Nobody reports to them. What happens?',
          options: [
            'The query fails because nothing was found',
            'The working table is empty, so the query ends',
            'The query repeats round 2 until it is cancelled',
          ],
          answer: 1,
          explain: 'The loop repeats while the working table has rows, so a round with no new rows ends it.',
        },
        body: `<p>Round 3 joins against Dee, Eli and Fay. Nobody reports to them, so the round produces no rows. The working table becomes empty, and that is the only thing that stops the loop.</p>
<p>The result holds all six people with their depth. Nothing in the query says "three levels": the data decided. With ten levels of managers, the same query would run ten rounds and stop at the eleventh.</p>`,
        code: `-- round 3: no employee has manager_id in (Dee, Eli, Fay)
-- working table empty → stop

--  name | depth
--  Ana  | 0
--  Ben  | 1  ...  Fay | 2`,
        blocks: chart(() => 'done'),
        rows: [tbl('result', '6 rows', 'live', 'done'), tbl('working table', 'empty', 'neutral', 'stop')],
      },
      {
        title: 'UNION ALL keeps, UNION discards',
        body: `<p>With <code>UNION ALL</code>, every row a round produces is kept. With <code>UNION</code>, PostgreSQL discards rows that duplicate a row already in the result, and only new rows go into the working table.</p>
<p>That matters for graphs, where one node can be reached along several paths: <code>UNION</code> stops it from being visited again, as long as the rows are identical. A <code>depth</code> or path column makes every row different, so it no longer helps.</p>`,
        code: `-- reachable airports: each airport once
WITH RECURSIVE reach AS (
  SELECT 'LIS'::text AS code
  UNION
  SELECT f.dest FROM flights f JOIN reach r ON f.origin = r.code
)
SELECT * FROM reach;`,
        blocks: chart(() => 'done'),
        rows: [
          tbl('UNION ALL', 'keeps every row, fastest', 'live', 'keep'),
          tbl('UNION', 'drops rows already in the result', 'key', 'dedupe'),
        ],
      },
      {
        title: 'Cycles and the CYCLE clause',
        body: `<p>If bad data makes Ana report to Fay, the chart becomes a loop, and a <code>UNION ALL</code> query never gets an empty round: it runs until it is cancelled or runs out of space.</p>
<p>Since PostgreSQL 14, the <code>CYCLE</code> clause tracks the path each row took. When a row would repeat a node already on its path, it is marked with <code>is_cycle</code> and not followed further, so the query ends. Before 14, you build the path array yourself.</p>`,
        code: `WITH RECURSIVE under_ana AS (
  SELECT id, name, manager_id FROM employees WHERE name = 'Ana'
  UNION ALL
  SELECT e.id, e.name, e.manager_id
  FROM employees e JOIN under_ana u ON e.manager_id = u.id
) CYCLE id SET is_cycle USING path
SELECT * FROM under_ana WHERE NOT is_cycle;`,
        blocks: chart(() => 'done', ['fay', 'ana']),
        links: [{ id: 'fay-ana', from: 'fay', to: 'ana', kind: 'ctid' }],
        rows: [
          tbl('Ana → … → Fay → Ana', 'repeats a node on its path', 'warning', 'cycle'),
          tbl('CYCLE id', 'marks is_cycle, stops that branch', 'live', 'finite'),
        ],
      },
      {
        title: 'Ordering a tree: SEARCH',
        body: `<p>Rounds produce rows level by level, which is breadth-first order. To print a tree with each manager followed by their whole team, you need depth-first order.</p>
<p>Since PostgreSQL 14, <code>SEARCH DEPTH FIRST BY</code> or <code>SEARCH BREADTH FIRST BY</code> adds a column you can sort on. Without an <code>ORDER BY</code>, the output order is not guaranteed at all, recursive or not.</p>`,
        code: `WITH RECURSIVE under_ana AS (
  SELECT id, name FROM employees WHERE name = 'Ana'
  UNION ALL
  SELECT e.id, e.name FROM employees e JOIN under_ana u ON e.manager_id = u.id
) SEARCH DEPTH FIRST BY name SET ord
SELECT name FROM under_ana ORDER BY ord;
-- Ana, Ben, Dee, Eli, Cy, Fay`,
        blocks: chart(() => 'done', ['ana', 'ben', 'dee', 'eli', 'cy', 'fay']),
        links: reports(['ana', 'ben', 'cy']),
        rows: [
          tbl('BREADTH FIRST', 'Ana, Ben, Cy, Dee, Eli, Fay', 'neutral', 'order'),
          tbl('DEPTH FIRST', 'Ana, Ben, Dee, Eli, Cy, Fay', 'live', 'order'),
        ],
      },
    ],
  },
  takeaways: [
    "WITH RECURSIVE runs the non-recursive term once, then repeats the recursive term against a working table that holds only the previous round's rows.",
    'The loop ends when a round produces no rows; the data decides the depth.',
    'UNION discards rows already in the result, UNION ALL keeps them. A cycle in the data needs UNION on identical rows, the CYCLE clause (14+) or a path check.',
    'Recursion produces breadth-first order at best and guarantees none; use SEARCH (14+) with ORDER BY for tree order.',
  ],
  further: [
    {
      label: 'WITH queries: recursive queries',
      href: 'https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-RECURSIVE',
    },
    {
      label: 'Search order and cycle detection',
      href: 'https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-SEARCH',
    },
  ],
};
