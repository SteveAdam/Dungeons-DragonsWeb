// P7-2: structured logs for the Edge Functions. Every line is one JSON object with a time, a level, the function's
// name, the request's id and (when the request names one) its campaign, so a line in the Supabase logs can be traced
// to the request a player made and grouped by function or campaign.
//
// What may be logged is kept narrow on purpose. A line holds ids, numbers, short strings and errors only: objects and
// arrays are refused (a request or a row would carry what players must not see, a DM's secret notes or a hidden
// roll), and every string is redacted (tokens, keys, email addresses, the values Postgres quotes in its error details)
// and cut short.

export type Level = 'debug' | 'info' | 'warn' | 'error';
export type LogValue = string | number | boolean | null | undefined | Error;
export type LogFields = Record<string, LogValue>;

export interface Logger {
  readonly requestId: string;
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** Adds fields (a campaign id found later, say) to every line after this. */
  set(fields: LogFields): void;
}

/** The longest string a line keeps (a message, a field, an error's message). */
export const MAX_STRING = 300;
/** The most stack frames an error line keeps. */
export const MAX_FRAMES = 6;

const SECRET_KEY = /token|secret|password|passphrase|authorization|cookie|api[-_]?key|jwt|session|credential/i;
const REDACTIONS: [RegExp, string][] = [
  // a JWT (an access token, the legacy anon or service-role key)
  [/eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]+/g, '[jwt]'],
  [/\bBearer\s+\S+/gi, 'Bearer [redacted]'],
  // Supabase's newer keys
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '[key]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // Postgres error details quote the values of a row: Key (name)=(The Hidden Shrine) already exists
  [/\(([^()]*)\)=\(([^()]*)\)/g, '($1)=(…)'],
  // a signed Storage URL's signature, or any query string on an address
  [/(https?:\/\/[^\s?#"']+)\?[^\s"']*/g, '$1?…'],
];

/** A string with secrets and personal data taken out, cut to MAX_STRING. */
export function redact(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING - 1)}…` : out;
}

function errorFields(e: Error) {
  const frames = (e.stack ?? '')
    .split('\n')
    .slice(1, MAX_FRAMES + 1)
    .map((f) => redact(f.trim()));
  return { name: e.name, message: redact(e.message), ...(frames.length ? { stack: frames } : {}) };
}

/** The fields a line may carry: secrets named by their key are dropped, the rest made safe. */
export function safeFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (SECRET_KEY.test(key)) out[key] = '[redacted]';
    else if (value instanceof Error) out[key] = errorFields(value);
    else if (typeof value === 'string') out[key] = redact(value);
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) out[key] = value;
    // an object or an array is never logged: say that something was left out, not what
    else out[key] = '[not logged]';
  }
  return out;
}

export interface LoggerOptions {
  fn: string;
  requestId?: string;
  /** Where lines go; the default writes each to the console at its level. */
  write?: (level: Level, line: string) => void;
  now?: () => Date;
}

const consoleWrite = (level: Level, line: string) => {
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

export function createLogger(
  { fn, requestId = crypto.randomUUID(), write = consoleWrite, now = () => new Date() }: LoggerOptions,
): Logger {
  let context: LogFields = {};
  const line = (level: Level, msg: string, fields: LogFields = {}) =>
    write(
      level,
      JSON.stringify({
        ts: now().toISOString(),
        level,
        fn,
        request_id: requestId,
        msg: redact(msg),
        ...safeFields({ ...context, ...fields }),
      }),
    );
  return {
    requestId,
    debug: (msg, fields) => line('debug', msg, fields),
    info: (msg, fields) => line('info', msg, fields),
    warn: (msg, fields) => line('warn', msg, fields),
    error: (msg, fields) => line('error', msg, fields),
    set(fields) {
      context = { ...context, ...fields };
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The campaign a request's JSON body names (campaignId), if it is an id; nothing else is read from the body. */
export async function campaignOf(req: Request): Promise<string | undefined> {
  if (req.method !== 'POST' || !(req.headers.get('content-type') ?? '').includes('json')) return undefined;
  try {
    const body = (await req.clone().json()) as { campaignId?: unknown } | null;
    const id = body?.campaignId;
    return typeof id === 'string' && UUID.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** A request id the caller sent (only a sensible one), or a new one. */
function requestIdOf(req: Request): string {
  const sent = req.headers.get('x-request-id') ?? '';
  return /^[\w-]{8,64}$/.test(sent) ? sent : crypto.randomUUID();
}

export interface LoggedOptions {
  write?: LoggerOptions['write'];
  now?: () => number;
}

/**
 * A function's request handler, with a logger of its own per request and one line when it answers: the method, the
 * status, how long it took. The answer carries the request id (x-request-id), so an error a player reports can be
 * found in the logs. A handler that throws is logged and answered with a plain 500.
 */
export function logged(
  fn: string,
  handler: (req: Request, log: Logger) => Promise<Response> | Response,
  options: LoggedOptions = {},
): (req: Request) => Promise<Response> {
  const clock = options.now ?? (() => performance.now());
  return async (req) => {
    const log = createLogger({ fn, requestId: requestIdOf(req), write: options.write });
    const started = clock();
    log.set({ campaign_id: await campaignOf(req) });
    let res: Response;
    try {
      res = await handler(req, log);
    } catch (e) {
      log.error('unhandled error', { error: e instanceof Error ? e : new Error(String(e)) });
      res = new Response(JSON.stringify({ error: 'Something went wrong on the server' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    const ms = Math.round(clock() - started);
    const level: Level = res.status >= 500 ? 'error' : res.status >= 400 ? 'warn' : 'info';
    log[level]('request', { method: req.method, status: res.status, ms });
    const headers = new Headers(res.headers);
    headers.set('x-request-id', log.requestId);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
}

/** Logs a caught error through the request's logger, or the console where a test gave none. */
export function reportError(log: Logger | undefined, msg: string, e: unknown) {
  const error = e instanceof Error ? e : new Error(String(e));
  if (log) log.error(msg, { error });
  else console.error(msg, error);
}
