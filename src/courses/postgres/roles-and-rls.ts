import type { Block, InspectorRow, Link } from '@/lib/iso/types';
import { pillar, row, tup } from '../helpers';
import type { Lesson } from '../types';

/*
 * Stage: roles stand behind the invoices table as pillars; invoices sit on the floor labelled with their
 * tenant (t1, t2). Arrows from a role to a row mean "this role can see this row". With row-level security
 * on, rows a role may not see turn grey for that step's role.
 */

const ROWS = ['t1', 't2', 't1', 't2', 't1'];
type Role = 'owner' | 'app' | 'ann' | 'reporting';
const ROLE_X: Record<Role, number> = { owner: 0.2, reporting: 1.8, app: 3.4, ann: 5.0 };
const role = (r: Role, opts: { focus?: boolean; group?: boolean } = {}): Block =>
  pillar(`r-${r}`, ROLE_X[r], -1.8, r, { kind: opts.group ? 'snapshot' : 'txn', h: 1.2, focus: opts.focus });

const invoices = (visibleTo: (tenant: string) => boolean = () => true, focus: number[] = []): Block[] =>
  ROWS.map((t, i) => tup(`i${i + 1}`, i + 1, visibleTo(t) ? 'live' : 'neutral', t, { focus: focus.includes(i + 1) }));
const sees = (r: Role, ns: number[]): Link[] =>
  ns.map((n) => ({ id: `${r}-i${n}`, from: `r-${r}`, to: `i${n}`, kind: 'sees' }));
const member = (a: Role, b: Role): Link => ({ id: `${a}-in-${b}`, from: `r-${a}`, to: `r-${b}`, kind: 'points' });

const r = (what: string, detail: string, state: InspectorRow['state'] = 'neutral', label = 'note') =>
  row([what, detail], state, label);

export const lesson: Lesson = {
  slug: 'roles-and-rls',
  module: 'ops',
  title: 'Who may see which rows',
  summary:
    'Users and groups in PostgreSQL are both roles, privileges are granted per object, and row-level security filters rows per role inside every query. Watch a reporting group pass its rights to a user, future tables get grants automatically, and one shared table show each tenant only its own invoices. These are roles, privileges and row-level security.',
  minutes: 9,
  versions: 'PostgreSQL 14 to 19',
  prerequisites: ['A view is a query, a materialized view is a table'],
  scene: {
    cols: ROWS.length,
    rows: 1,
    floorLabel: 'invoices · label = tenant',
    legend: [
      { kind: 'txn', label: 'role that can log in' },
      { kind: 'snapshot', label: 'group role' },
      { kind: 'live', label: 'row visible to the role in focus' },
      { kind: 'neutral', label: 'row filtered out' },
    ],
    inspector: {
      title: 'Access',
      hint: 'roles: owner, app (tenant t1), ann, reporting (group)',
      columns: ['who', 'can do'],
    },
    steps: [
      {
        title: 'Users and groups are all roles',
        body: `<p>PostgreSQL has one kind of account: the <em>role</em>. A role with the <code>LOGIN</code> attribute can connect, so it acts as a user; a role without it is typically used as a group. Roles can be members of other roles.</p>
<p>Whoever creates a table owns it, and the owner can do anything with it. Every other role starts with no access to it at all, apart from what was granted to <code>PUBLIC</code>, which means every role.</p>`,
        code: `CREATE ROLE reporting NOLOGIN;            -- a group
CREATE ROLE ann LOGIN PASSWORD '...';      -- a user
CREATE ROLE app LOGIN PASSWORD '...';

SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname IN ('ann', 'reporting');`,
        blocks: [
          role('owner', { focus: true }),
          role('reporting', { group: true }),
          role('app'),
          role('ann'),
          ...invoices(),
        ],
        links: sees('owner', [1, 2, 3, 4, 5]),
        rows: [
          r('owner', 'everything on invoices', 'live', 'owner'),
          r('ann, app, reporting', 'nothing yet', 'neutral', 'none'),
        ],
      },
      {
        title: 'Privileges per object',
        body: `<p><code>GRANT</code> gives a privilege on one object: <code>SELECT</code>, <code>INSERT</code>, <code>UPDATE</code>, <code>DELETE</code> on a table, <code>USAGE</code> on a schema, <code>EXECUTE</code> on a function. A role also needs <code>USAGE</code> on the schema to reach a table in it.</p>
<p>Here the group <code>reporting</code> may read <code>invoices</code>. Grant to groups rather than to individual users, so access changes when membership does.</p>`,
        code: `GRANT USAGE ON SCHEMA billing TO reporting;
GRANT SELECT ON billing.invoices TO reporting;

SELECT grantee, privilege_type FROM information_schema.role_table_grants
WHERE table_name = 'invoices';`,
        blocks: [
          role('owner'),
          role('reporting', { group: true, focus: true }),
          role('app'),
          role('ann'),
          ...invoices(),
        ],
        links: sees('reporting', [1, 2, 3, 4, 5]),
        rows: [r('reporting', 'SELECT on invoices', 'live', 'granted')],
      },
      {
        title: 'Members inherit',
        ask: {
          kind: 'choose',
          prompt:
            'With default settings, ann is made a member of <code>reporting</code>, which can read <code>invoices</code>. She runs <code>SELECT</code> on it. What happens?',
          options: [
            'It fails until she runs <code>SET ROLE reporting</code>',
            `It works: she uses the group's privileges directly`,
            'It fails until <code>SELECT</code> is also granted to ann herself',
          ],
          answer: 1,
          explain: `A member inherits the group's privileges by default, so ann needs no <code>SET ROLE</code> and no grant of her own.`,
        },
        body: `<p><code>GRANT reporting TO ann</code> makes ann a member. With the default <code>INHERIT</code> option she uses the group's privileges directly, so she can read invoices; without it she would have to <code>SET ROLE reporting</code> first.</p>
<p>Revoke the membership and her access is gone, with no per-table cleanup. PostgreSQL 16 made the inherit choice a property of each membership grant rather than only of the role.</p>`,
        code: `GRANT reporting TO ann;

-- as ann
SELECT count(*) FROM billing.invoices;   -- allowed through reporting`,
        blocks: [
          role('owner'),
          role('reporting', { group: true }),
          role('app'),
          role('ann', { focus: true }),
          ...invoices(),
        ],
        links: [member('ann', 'reporting'), ...sees('ann', [1, 2, 3, 4, 5])],
        rows: [r('ann', 'member of reporting: SELECT on invoices', 'live', 'inherited')],
      },
      {
        title: 'Future tables need default privileges',
        body: `<p>A grant covers the objects that exist now. A table created next month starts with no grants, and the reporting group cannot read it. <code>ALTER DEFAULT PRIVILEGES</code> sets the grants that new objects created by a given role receive.</p>
<p>Also note: since PostgreSQL 15, ordinary roles can no longer create tables in the <code>public</code> schema of a new database by default; give each application its own schema.</p>`,
        code: `ALTER DEFAULT PRIVILEGES FOR ROLE owner IN SCHEMA billing
  GRANT SELECT ON TABLES TO reporting;

-- PostgreSQL 15+: no CREATE on schema public for PUBLIC in new databases`,
        blocks: [
          role('owner', { focus: true }),
          role('reporting', { group: true, focus: true }),
          role('app'),
          role('ann'),
          ...invoices(),
        ],
        rows: [
          r('existing tables', 'need explicit GRANT', 'neutral', 'now'),
          r('new tables', 'get default privileges', 'live', 'future'),
        ],
      },
      {
        title: 'Row-level security',
        body: `<p>Many SaaS applications keep every tenant's invoices in one table. Granting <code>SELECT</code> on it gives a role every tenant's rows. <em>Row-level security</em> adds a per-row filter: once enabled on a table, a policy's condition is added to every query that roles run against it.</p>
<p>The application connects as <code>app</code> and sets the current tenant; the policy compares each row's <code>tenant_id</code> with it. For tenant t1, the t2 rows simply do not exist.</p>`,
        code: `ALTER TABLE billing.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON billing.invoices
  USING (tenant_id = current_setting('app.tenant'));

-- as app
SET app.tenant = 't1';
SELECT count(*) FROM billing.invoices;   -- t1 rows only`,
        blocks: [
          role('owner'),
          role('reporting', { group: true }),
          role('app', { focus: true }),
          role('ann'),
          ...invoices((t) => t === 't1'),
        ],
        links: sees('app', [1, 3, 5]),
        rows: [
          r('app as t1', 'rows 1, 3, 5', 'live', 'visible'),
          r('t2 rows', 'filtered by the policy', 'neutral', 'hidden'),
        ],
      },
      {
        title: 'USING reads, WITH CHECK writes',
        ask: {
          kind: 'choose',
          prompt:
            'Row security is on and the policy has only a <code>USING</code> clause. The app, tenant t1, inserts a row for tenant t2. What happens?',
          options: [
            'The insert fails with a row-level security error',
            'The row is stored but hidden from app',
            'The row is stored with its tenant changed to t1',
          ],
          answer: 0,
          explain:
            'With no <code>WITH CHECK</code>, the <code>USING</code> condition also tests new rows, so a row for another tenant is rejected.',
        },
        body: `<p>A policy's <code>USING</code> clause filters the rows a query can see, update or delete. <code>WITH CHECK</code> tests rows being written, so a tenant cannot insert a row for another tenant; when it is omitted, the <code>USING</code> condition is used for both.</p>
<p>With row security enabled and no policy at all, the default is to deny: no rows are visible to anyone it applies to.</p>`,
        code: `-- as app, tenant t1
INSERT INTO billing.invoices (tenant_id, total) VALUES ('t2', 100);
-- ERROR: new row violates row-level security policy for table "invoices"`,
        blocks: [
          role('owner'),
          role('reporting', { group: true }),
          role('app', { focus: true }),
          role('ann'),
          ...invoices((t) => t === 't1'),
        ],
        rows: [
          r('USING', 'which existing rows are visible', 'neutral', 'read'),
          r('WITH CHECK', 'which new rows may be written', 'neutral', 'write'),
          r('no policy', 'deny everything', 'warning', 'default'),
        ],
      },
      {
        title: 'Who bypasses it',
        body: `<p>Row security does not apply to superusers, to roles with the <code>BYPASSRLS</code> attribute, or to the table's owner, unless the table also has <code>FORCE ROW LEVEL SECURITY</code>. Tests run as the owner therefore see everything and prove nothing.</p>
<p>Run the application as a separate, ordinary role, and force row security on the table if the owner also runs queries.</p>`,
        code: `ALTER TABLE billing.invoices FORCE ROW LEVEL SECURITY;  -- owner filtered too

SELECT rolname, rolsuper, rolbypassrls FROM pg_roles
WHERE rolsuper OR rolbypassrls;`,
        blocks: [
          role('owner', { focus: true }),
          role('reporting', { group: true }),
          role('app'),
          role('ann'),
          ...invoices(),
        ],
        links: sees('owner', [1, 2, 3, 4, 5]),
        rows: [
          r('superuser, BYPASSRLS', 'not filtered', 'warning', 'bypass'),
          r('table owner', 'not filtered unless FORCE', 'warning', 'bypass'),
          r('app (ordinary role)', 'filtered', 'live', 'filtered'),
        ],
      },
      {
        title: 'Policies are part of every query',
        body: `<p>The planner adds the policy condition to every query on the table, like a <code>WHERE</code> clause you cannot remove. Index <code>tenant_id</code>, usually as the first column of the main indexes, or every query pays for it.</p>
<p>Functions in policies should be fast and marked <code>STABLE</code> or <code>IMMUTABLE</code> where true. <code>EXPLAIN</code> shows the policy's condition in the plan, which is how to check it is used.</p>`,
        code: `CREATE INDEX ON billing.invoices (tenant_id, created_at);

EXPLAIN SELECT * FROM billing.invoices WHERE created_at > now() - interval '7 days';
-- Index Cond: ((tenant_id = current_setting('app.tenant')) AND (created_at > ...))`,
        blocks: [
          role('owner'),
          role('reporting', { group: true }),
          role('app', { focus: true }),
          role('ann'),
          ...invoices((t) => t === 't1', [1, 3, 5]),
        ],
        links: sees('app', [1, 3, 5]),
        rows: [
          r('policy condition', 'added to every query', 'neutral', 'always'),
          r('index on tenant_id', 'keeps that cheap', 'live', 'do'),
        ],
      },
    ],
  },
  takeaways: [
    "Users and groups are roles; LOGIN makes a role a user. Members inherit a group's privileges by default.",
    'Privileges are granted per object, and only for objects that exist; ALTER DEFAULT PRIVILEGES covers future ones. Since 15, new databases no longer let everyone create tables in public.',
    'Row-level security adds a policy condition to every query: USING filters what is visible, WITH CHECK what may be written; with no policy, everything is denied.',
    'Superusers, BYPASSRLS roles and table owners (unless FORCE) bypass row security; index the columns policies filter on.',
  ],
  further: [
    { label: 'Privileges', href: 'https://www.postgresql.org/docs/current/ddl-priv.html' },
    { label: 'Role membership', href: 'https://www.postgresql.org/docs/current/role-membership.html' },
    { label: 'Row security policies', href: 'https://www.postgresql.org/docs/current/ddl-rowsecurity.html' },
  ],
};
