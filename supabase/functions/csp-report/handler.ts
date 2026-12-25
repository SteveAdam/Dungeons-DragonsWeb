// P7-1: where browsers send Content-Security-Policy violation reports (the report-uri of every environment's policy).
//
// A report is sent by the browser with no sign-in, so this function is public (verify_jwt = false in config.toml).
// It reads at most 16 KB, keeps only the fields that say what was blocked, strips query strings and fragments from
// every address (they can hold tokens or signed-URL signatures), writes one structured log line, and answers 204.
// Nothing is stored in the database: the Supabase function logs keep the lines (P7-2 adds alerting).

export const MAX_BODY_BYTES = 16 * 1024;

/** The fields a report line keeps. */
export interface CspViolation {
  documentUri: string;
  blockedUri: string;
  directive: string;
  disposition: string;
  sourceFile: string;
  line: number | null;
}

/** An address without its query string or fragment; "inline", "eval" and the like are kept as they are. */
export function scrubUri(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.slice(0, 500);
  try {
    const u = new URL(s);
    return `${u.origin}${u.pathname}`;
  } catch {
    return s.split(/[?#]/)[0];
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '');

function one(r: Record<string, unknown>): CspViolation {
  // the old report-uri format uses kebab-case names; the Reporting API (report-to) uses camelCase in body
  return {
    documentUri: scrubUri(r['document-uri'] ?? r.documentURL),
    blockedUri: scrubUri(r['blocked-uri'] ?? r.blockedURL),
    directive: str(r['effective-directive'] ?? r.effectiveDirective ?? r['violated-directive']),
    disposition: str(r.disposition) || 'enforce',
    sourceFile: scrubUri(r['source-file'] ?? r.sourceFile),
    line:
      typeof (r['line-number'] ?? r.lineNumber) === 'number' ? ((r['line-number'] ?? r.lineNumber) as number) : null,
  };
}

/** Reads a report body in either format. Returns nothing for anything that is not a report. */
export function parseReports(body: unknown): CspViolation[] {
  if (Array.isArray(body)) {
    return body
      .filter(b => b && typeof b === 'object' && (b as { type?: unknown }).type === 'csp-violation')
      .slice(0, 20)
      .map(b => one(((b as { body?: unknown }).body ?? {}) as Record<string, unknown>));
  }
  if (body && typeof body === 'object' && 'csp-report' in body) {
    const r = (body as { 'csp-report': unknown })['csp-report'];
    if (r && typeof r === 'object') return [one(r as Record<string, unknown>)];
  }
  return [];
}

export interface CspReportDeps {
  log(line: string): void;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

export async function handle(req: Request, deps: CspReportDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: CORS });
  const length = Number(req.headers.get('content-length') ?? '0');
  if (length > MAX_BODY_BYTES) return new Response(null, { status: 413, headers: CORS });
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413, headers: CORS });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400, headers: CORS });
  }
  for (const v of parseReports(body)) {
    deps.log(JSON.stringify({ level: 'warn', fn: 'csp-report', msg: 'csp violation', ...v }));
  }
  return new Response(null, { status: 204, headers: CORS });
}
