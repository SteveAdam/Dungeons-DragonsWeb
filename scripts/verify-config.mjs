// P7-1: pnpm verify:config — the security configuration of staging and production, side by side.
//
// For each project it reads, through the Management API's SQL endpoint: every table in public with its row level
// security switches, every policy on public and storage tables, the table grants and function EXECUTE grants that anon,
// authenticated and service_role hold, and the applied migrations. It then fails when
//   - a table in public has row level security off (in either project), or
//   - the two projects differ in any of the above, or
//   - either project's Auth settings differ from supabase/auth/settings.json.
// It runs after every deployment (see .github/workflows/ci.yml) and can be run by hand:
//   SUPABASE_ACCESS_TOKEN=… STAGING_PROJECT_REF=… PRODUCTION_PROJECT_REF=… pnpm verify:config
// With --local it reads the local stack twice (through docker and psql), which only checks the script and the RLS rule.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { api, diffAuth, getAuth, sharedSettings } from './auth-config.mjs';

/** One row, one column: the whole snapshot as JSON. Read-only. */
export const SNAPSHOT_SQL = `
select json_build_object(
  'tables', (
    select coalesce(json_agg(json_build_object('table', c.relname, 'rls', c.relrowsecurity, 'force', c.relforcerowsecurity)
      order by c.relname), '[]')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')),
  'policies', (
    select coalesce(json_agg(json_build_object('table', schemaname || '.' || tablename, 'name', policyname, 'cmd', cmd,
      'roles', roles, 'permissive', permissive, 'using', qual, 'check', with_check)
      order by schemaname, tablename, policyname), '[]')
    from pg_policies where schemaname in ('public', 'storage')),
  -- read from the catalog, like the function grants below: information_schema.role_table_grants only lists grants that
  -- involve the role asking, and the hosted check asks as a read-only role, so it saw none at all
  'grants', (
    select coalesce(json_agg(json_build_object('table', 'public.' || t.relname, 'grantee', t.g, 'privilege', t.privilege)
      order by t.relname, t.g, t.privilege), '[]')
    from (
      select distinct c.relname, case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end as g,
        a.privilege_type as privilege
      from pg_class c join pg_namespace n on n.oid = c.relnamespace,
        aclexplode(coalesce(c.relacl, acldefault((case c.relkind when 'S' then 's' else 'r' end)::"char", c.relowner))) a
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S')) t
    where t.g in ('anon', 'authenticated', 'service_role', 'PUBLIC')),
  'functions', (
    select coalesce(json_agg(f order by f->>'fn'), '[]') from (
      select json_build_object('fn', p.oid::regprocedure::text, 'definer', p.prosecdef, 'execute', (
        select coalesce(json_agg(distinct g order by g), '[]') from (
          select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end as g
          from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          where a.privilege_type = 'EXECUTE') x
        where g in ('PUBLIC', 'anon', 'authenticated', 'service_role'))) as f
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') y),
  'migrations', (
    select coalesce(json_agg(version order by version), '[]') from supabase_migrations.schema_migrations)
) as snapshot`;

/** Public tables with row level security off. */
export const tablesWithoutRls = snapshot => snapshot.tables.filter(t => !t.rls).map(t => t.table);

const key = item => JSON.stringify(item);

/** What one snapshot has that the other does not, per section, in words. */
export function compareSnapshots(a, b, names = ['staging', 'production']) {
  const lines = [];
  for (const section of ['tables', 'policies', 'grants', 'functions', 'migrations']) {
    const inA = new Set(a[section].map(key));
    const inB = new Set(b[section].map(key));
    for (const item of inA) if (!inB.has(item)) lines.push(`${section}: only in ${names[0]}: ${item}`);
    for (const item of inB) if (!inA.has(item)) lines.push(`${section}: only in ${names[1]}: ${item}`);
  }
  return lines;
}

/** The whole check over two snapshots and two Auth configs. Returns the problems, empty when all is well. */
export function judge({ staging, production, stagingAuth, productionAuth, shared }) {
  const problems = [];
  for (const [name, s] of [
    ['staging', staging],
    ['production', production],
  ]) {
    for (const t of tablesWithoutRls(s)) problems.push(`${name}: public.${t} has row level security off`);
    // an empty section means the check could not read it, not that the project is clean
    for (const section of ['tables', 'policies', 'grants', 'functions', 'migrations'])
      if (s[section].length === 0) problems.push(`${name}: read no ${section} (the check cannot see them)`);
  }
  problems.push(...compareSnapshots(staging, production));
  if (stagingAuth) problems.push(...diffAuth(shared, stagingAuth).map(d => `staging auth: ${d}`));
  if (productionAuth) problems.push(...diffAuth(shared, productionAuth).map(d => `production auth: ${d}`));
  return problems;
}

async function snapshotOf(ref) {
  const rows = await api(`/v1/projects/${ref}/database/query`, {
    method: 'POST',
    body: { query: SNAPSHOT_SQL, read_only: true },
  });
  const snapshot = rows?.[0]?.snapshot;
  if (!snapshot) throw new Error(`No snapshot came back from ${ref}`);
  return typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot;
}

function localSnapshot() {
  const out = execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_dnd-manager-web', 'psql', '-U', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'],
    { input: `${SNAPSHOT_SQL};`, encoding: 'utf8' },
  );
  return JSON.parse(out.trim());
}

function summary(s) {
  return `${s.tables.length} tables, ${s.policies.length} policies, ${s.grants.length} grants, ${s.functions.length} functions, ${s.migrations.length} migrations`;
}

async function main() {
  const local = process.argv.includes('--local');
  let staging, production, stagingAuth, productionAuth;
  if (local) {
    staging = production = localSnapshot();
  } else {
    const s = process.env.STAGING_PROJECT_REF;
    const p = process.env.PRODUCTION_PROJECT_REF;
    if (!s || !p) throw new Error('STAGING_PROJECT_REF and PRODUCTION_PROJECT_REF must be set');
    [staging, production, stagingAuth, productionAuth] = await Promise.all([
      snapshotOf(s),
      snapshotOf(p),
      getAuth(s),
      getAuth(p),
    ]);
  }
  console.log(`staging:    ${summary(staging)}`);
  console.log(`production: ${summary(production)}`);
  const problems = judge({ staging, production, stagingAuth, productionAuth, shared: sharedSettings() });
  if (problems.length) {
    console.error(`verify:config found ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('verify:config passed: row level security is on everywhere and the two projects match.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(e.message);
    process.exit(1);
  });
}
