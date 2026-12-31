// P7-2: a short report on how a hosted project is being used and whether it is healthy, from its database and logs.
//
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=<ref> pnpm ops:report [--hours 24]
//
// It prints, for the last N hours (at most 24, the most the logs API answers in one query):
//   - connections per campaign: members seen in the last few minutes and over the period. The app notes "seen" when
//     someone opens a campaign live and every SEEN_EVERY_MS while it stays open (members.last_seen_at), so this is the
//     presence count without joining every campaign's channel;
//   - rolls per hour and combat actions per hour;
//   - each Edge Function's calls and errors (answers of 500 and up) from the function logs;
//   - database size and Storage use per bucket.
// Campaigns are shown by id only, and nothing a player wrote is read. The token needs read access to the project's
// database and its analytics logs; every database query is sent read-only.
import { fileURLToPath } from 'node:url';
import { api } from './auth-config.mjs';

/** How often the app notes that someone is in a campaign (apps/web/src/hooks/useLiveCampaign.ts SEEN_EVERY_MS). */
export const SEEN_EVERY_MINUTES = 5;
/** The most hours one logs query may cover (Supabase's logs API). */
export const MAX_HOURS = 24;

export function parseHours(argv) {
  const i = argv.indexOf('--hours');
  if (i < 0) return MAX_HOURS;
  const n = Number(argv[i + 1]);
  if (!Number.isInteger(n) || n < 1 || n > MAX_HOURS)
    throw new Error(`--hours must be a whole number from 1 to ${MAX_HOURS}`);
  return n;
}

/** The database queries, each answering rows; `hours` is a checked whole number, so it is written into the text. */
export function databaseQueries(hours) {
  const since = `now() - interval '${hours} hours'`;
  return {
    connections: `select campaign_id::text as campaign,
        count(*) filter (where last_seen_at > now() - interval '${SEEN_EVERY_MINUTES + 1} minutes')::int as here_now,
        count(*) filter (where last_seen_at > ${since})::int as seen
      from public.members where last_seen_at > ${since}
      group by campaign_id order by here_now desc, seen desc limit 50`,
    rolls: `select to_char(date_trunc('hour', created_at), 'YYYY-MM-DD HH24:00') as hour, count(*)::int as count
      from public.rolls where created_at > ${since} group by 1 order by 1`,
    combatActions: `select to_char(date_trunc('hour', created_at), 'YYYY-MM-DD HH24:00') as hour, count(*)::int as count
      from public.combat_actions where created_at > ${since} group by 1 order by 1`,
    storage: `select 'database' as bucket, null::int as files, pg_database_size(current_database())::bigint as bytes
      union all
      select bucket_id, count(*)::int, coalesce(sum((metadata->>'size')::bigint), 0)::bigint
        from storage.objects group by bucket_id`,
  };
}

/** The logs query: calls and server errors per function. */
export const FUNCTION_ERRORS_SQL = `select log_attributes['function_id'] as function_id,
    count() as calls,
    countIf(toInt32OrZero(log_attributes['response.status_code']) >= 500) as errors
  from logs
  where source = 'function_edge_logs'
  group by function_id
  order by errors desc
  limit 100`;

export function bytes(n) {
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024;
  let u = 0;
  while (x >= 1024 && u < units.length - 1) {
    x /= 1024;
    u += 1;
  }
  return `${x.toFixed(1)} ${units[u]}`;
}

function table(headers, rows) {
  if (rows.length === 0) return '  (none)';
  const cells = [headers, ...rows.map(r => r.map(c => String(c ?? '')))];
  const widths = headers.map((_, i) => Math.max(...cells.map(r => r[i].length)));
  return cells.map(r => `  ${r.map((c, i) => c.padEnd(widths[i])).join('  ')}`.trimEnd()).join('\n');
}

/** The report as text, from the rows each query answered. */
export function formatReport({ ref, hours, connections, rolls, combatActions, storage, functions, functionNames }) {
  const name = id => functionNames.get(id) ?? id;
  const sum = rows => rows.reduce((n, r) => n + Number(r.count), 0);
  return [
    `Ops report for ${ref}, the last ${hours} hours (${new Date().toISOString()})`,
    '',
    `Connections per campaign (here now = seen in the last ${SEEN_EVERY_MINUTES + 1} minutes)`,
    table(
      ['campaign', 'here now', `seen in ${hours} h`],
      connections.map(r => [r.campaign, r.here_now, r.seen]),
    ),
    '',
    `Rolls per hour (${sum(rolls)} in all)`,
    table(
      ['hour (UTC)', 'rolls'],
      rolls.map(r => [r.hour, r.count]),
    ),
    '',
    `Combat actions per hour (${sum(combatActions)} in all)`,
    table(
      ['hour (UTC)', 'actions'],
      combatActions.map(r => [r.hour, r.count]),
    ),
    '',
    'Edge Functions (errors = answers of 500 and up)',
    functions === null
      ? '  (the logs could not be read: see the message above)'
      : table(
          ['function', 'calls', 'errors'],
          functions.map(r => [name(r.function_id), r.calls, r.errors]),
        ),
    '',
    'Storage',
    table(
      ['where', 'files', 'size'],
      storage.map(r => [r.bucket, r.files ?? '', bytes(r.bytes)]),
    ),
  ].join('\n');
}

async function query(ref, sql) {
  return (
    (await api(`/v1/projects/${ref}/database/query`, { method: 'POST', body: { query: sql, read_only: true } })) ?? []
  );
}

async function functionLogs(ref, hours) {
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const params = new URLSearchParams({
    sql: FUNCTION_ERRORS_SQL,
    iso_timestamp_start: start.toISOString(),
    iso_timestamp_end: end.toISOString(),
  });
  const answer = await api(`/v1/projects/${ref}/analytics/endpoints/logs?${params}`);
  if (answer?.error) throw new Error(`the logs query failed: ${JSON.stringify(answer.error).slice(0, 300)}`);
  return answer?.result ?? [];
}

async function main() {
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!ref) throw new Error('SUPABASE_PROJECT_REF is not set (the project to report on)');
  const hours = parseHours(process.argv.slice(2));
  const q = databaseQueries(hours);
  const [connections, rolls, combatActions, storage] = await Promise.all([
    query(ref, q.connections),
    query(ref, q.rolls),
    query(ref, q.combatActions),
    query(ref, q.storage),
  ]);
  let functions = null;
  let functionNames = new Map();
  try {
    const [rows, list] = await Promise.all([functionLogs(ref, hours), api(`/v1/projects/${ref}/functions`)]);
    functions = rows;
    functionNames = new Map((list ?? []).map(f => [f.id, f.slug ?? f.name]));
  } catch (e) {
    console.error(`Could not read the function logs: ${e.message}`);
  }
  console.log(formatReport({ ref, hours, connections, rolls, combatActions, storage, functions, functionNames }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(e.message);
    process.exit(1);
  });
}
