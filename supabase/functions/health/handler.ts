// P7-2: is the app's backend up? The uptime check (UptimeRobot, docs/monitoring.md) calls this every few minutes and
// alerts when it fails twice in a row.
//
// It is public (verify_jwt = false in config.toml): an uptime service has no sign-in. So it says only whether each
// part answered and how long the check took: no versions, no counts, no error text, nothing about any campaign.
// Answers 200 when the database and auth both answered, 503 otherwise. Each part has its own time limit.

export type Part = 'database' | 'auth';
export interface HealthDeps {
  /** Resolves when the database answered a trivial read; rejects otherwise. */
  database(signal: AbortSignal): Promise<void>;
  /** Resolves when the auth service answered its own health check; rejects otherwise. */
  auth(signal: AbortSignal): Promise<void>;
  now?: () => number;
  /** Logs a failed part (the reason stays in the logs, never in the answer). */
  onFailure?: (part: Part, e: unknown) => void;
}

/** How long one part may take before it counts as down (app default). */
export const PART_TIMEOUT_MS = 5000;

async function check(part: Part, run: (signal: AbortSignal) => Promise<void>, deps: HealthDeps): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${part} took longer than ${PART_TIMEOUT_MS} ms`));
    }, PART_TIMEOUT_MS);
  });
  try {
    await Promise.race([run(controller.signal), timeout]);
    return true;
  } catch (e) {
    deps.onFailure?.(part, e);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function handle(req: Request, deps: HealthDeps): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const now = deps.now ?? (() => performance.now());
  const started = now();
  const [database, auth] = await Promise.all([check('database', deps.database, deps), check('auth', deps.auth, deps)]);
  const ok = database && auth;
  const body = {
    status: ok ? 'ok' : 'down',
    database: database ? 'ok' : 'down',
    auth: auth ? 'ok' : 'down',
    ms: Math.round(now() - started),
  };
  return new Response(req.method === 'HEAD' ? null : JSON.stringify(body), {
    status: ok ? 200 : 503,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
