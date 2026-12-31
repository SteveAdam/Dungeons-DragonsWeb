// P7-1: what a deployable build needs, checked when `vite build` starts, and the security headers it is served with.
//
// The build reads its settings from the environment (CI sets them per environment, a developer's apps/web/.env sets
// them locally). A production or staging build that is missing one fails here, before anything is bundled, with the
// names of what is missing. `vite dev` and the tests are not checked: they fall back to the local stack.
//
// The headers are written to dist/_headers, which Cloudflare Pages applies to every static response. The Content
// Security Policy names the environment's own Supabase project, so each environment's build carries its own file.
import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * The text of the <style> element cytoscape adds to the page on the relationship graph (P3, GraphPage). The policy
 * allows exactly this text by its hash; build/deployConfig.test.ts reads cytoscape's own code to check it still is.
 */
export const CYTOSCAPE_STYLE = '.__________cytoscape_container { position: relative; }';
const CYTOSCAPE_STYLE_HASH = createHash('sha256').update(CYTOSCAPE_STYLE).digest('base64');

export const APP_ENVS = ['local', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];
export const CSP_MODES = ['report-only', 'enforce'] as const;
export type CspMode = (typeof CSP_MODES)[number];

const httpsUnlessLocal = (env: AppEnv) => (url: string) => env === 'local' || url.startsWith('https://');

/** The settings a build needs. Every value here ends up in the public bundle or the public headers: no secrets. */
export interface BuildConfig {
  appEnv: AppEnv;
  supabaseUrl: string;
  /** The publishable (or legacy anon) key: public by design, row level security is what protects the data. */
  supabaseKey: string;
  cspMode: CspMode;
  /** The commit the build is made from, shown in the app's diagnostics and used by P7-2's error tracking. */
  release: string;
  /** P7-2: the origin errors are sent to (from VITE_SENTRY_DSN, which is public by design); null without tracking. */
  sentryIngest: string | null;
}

const raw = z.object({
  VITE_APP_ENV: z.enum(APP_ENVS, {
    errorMap: () => ({ message: `VITE_APP_ENV must be one of ${APP_ENVS.join(', ')}` }),
  }),
  VITE_SUPABASE_URL: z
    .string({ required_error: 'VITE_SUPABASE_URL is missing' })
    .url('VITE_SUPABASE_URL must be a URL, like https://<project-ref>.supabase.co'),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
  VITE_SUPABASE_ANON_KEY: z.string().optional(),
  CSP_MODE: z.enum(CSP_MODES).optional(),
  VITE_RELEASE: z.string().max(64).optional(),
  VITE_SENTRY_DSN: z.string().optional(),
});

/** The origin of a Sentry DSN (https://<public key>@<ingest host>/<project id>); null when it is not one. */
export function sentryIngestOf(dsn: string): string | null {
  try {
    const u = new URL(dsn);
    return u.username && /^\/\d+$/.test(u.pathname) ? u.origin : null;
  } catch {
    return null;
  }
}

/** Checks the build environment. Throws one error listing every problem, so a broken CI setting is fixed in one go. */
export function readBuildConfig(env: Record<string, string | undefined>): BuildConfig {
  // a developer's own build defaults to local; CI must always say which environment it builds
  const withDefault = env.VITE_APP_ENV || env.CI ? env : { ...env, VITE_APP_ENV: 'local' };
  const parsed = raw.safeParse(withDefault);
  const problems: string[] = parsed.success ? [] : parsed.error.issues.map(i => i.message);
  if (parsed.success) {
    const v = parsed.data;
    const key = v.VITE_SUPABASE_PUBLISHABLE_KEY || v.VITE_SUPABASE_ANON_KEY;
    if (!key) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is missing');
    if (key && /service_role|^sb_secret_/.test(key + keyRole(key))) {
      problems.push('The Supabase key is a secret (service role) key: a build may only carry the publishable key');
    }
    if (!httpsUnlessLocal(v.VITE_APP_ENV)(v.VITE_SUPABASE_URL)) {
      problems.push(`A ${v.VITE_APP_ENV} build must talk to Supabase over https`);
    }
    if (v.VITE_APP_ENV !== 'local' && !v.VITE_RELEASE) problems.push('VITE_RELEASE (the commit) is missing');
    const dsn = v.VITE_SENTRY_DSN?.trim() || null;
    const sentryIngest = dsn ? sentryIngestOf(dsn) : null;
    if (dsn && (!sentryIngest || !httpsUnlessLocal(v.VITE_APP_ENV)(sentryIngest))) {
      problems.push('VITE_SENTRY_DSN must be a Sentry DSN over https, like https://<key>@<ingest host>/<project id>');
    }
    if (problems.length === 0) {
      return {
        appEnv: v.VITE_APP_ENV,
        supabaseUrl: v.VITE_SUPABASE_URL.replace(/\/+$/, ''),
        supabaseKey: key!,
        cspMode: v.CSP_MODE ?? 'enforce',
        release: v.VITE_RELEASE ?? 'local',
        sentryIngest,
      };
    }
  }
  throw new Error(`The build settings are not right:\n${problems.map(p => `  - ${p}`).join('\n')}`);
}

/** The role inside a legacy JWT key ("anon" or "service_role"); empty for anything else. */
function keyRole(key: string): string {
  const part = key.split('.')[1];
  if (!part) return '';
  try {
    const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { role?: unknown };
    return typeof json.role === 'string' ? json.role : '';
  } catch {
    return '';
  }
}

/** One source of a CSP directive and why the app needs it. docs/security-headers.md lists the same reasons. */
export interface CspSource {
  directive: string;
  source: string;
  reason: string;
}

/** Every source the policy allows, with its reason. */
export function cspSources(config: Pick<BuildConfig, 'supabaseUrl'> & { sentryIngest?: string | null }): CspSource[] {
  const https = config.supabaseUrl;
  const wss = https.replace(/^http/, 'ws');
  return [
    { directive: 'default-src', source: "'self'", reason: 'Anything not listed below comes only from the app itself.' },
    { directive: 'script-src', source: "'self'", reason: 'The bundled JavaScript; no inline scripts, no eval.' },
    {
      directive: 'script-src',
      source: 'https://www.youtube.com',
      reason: 'YouTube’s IFrame Player API, loaded only when someone listens to the table music.',
    },
    {
      directive: 'frame-src',
      source: 'https://www.youtube.com',
      reason: 'The visible YouTube player for the table music; nothing else is framed.',
    },
    { directive: 'style-src', source: "'self'", reason: 'The bundled CSS files (fonts, Leaflet, the app).' },
    { directive: 'style-src-elem', source: "'self'", reason: 'The bundled CSS files, as <link> elements.' },
    {
      directive: 'style-src-elem',
      source: `'sha256-${CYTOSCAPE_STYLE_HASH}'`,
      reason:
        'The one <style> block cytoscape adds for the relationship graph (CYTOSCAPE_STYLE), allowed by its hash only.',
    },
    {
      directive: 'style-src-attr',
      source: "'unsafe-inline'",
      reason:
        'style="…" attributes in index.html (the paper and terrain SVG patterns) and those React writes. Attributes only: no <style> blocks, no inline scripts.',
    },
    { directive: 'img-src', source: "'self'", reason: 'Icons and the app manifest images.' },
    {
      directive: 'img-src',
      source: 'data:',
      reason: 'The paper, grain and brick textures in tokens.css are inline SVG data URLs.',
    },
    { directive: 'img-src', source: 'blob:', reason: 'A map image previewed in the browser before it is uploaded.' },
    { directive: 'img-src', source: https, reason: 'Map and handout images, through signed Storage URLs.' },
    { directive: 'img-src', source: 'https://cdn.discordapp.com', reason: 'Discord avatars of members.' },
    {
      directive: 'media-src',
      source: 'blob:',
      reason: 'Audio files the DM picks from their own computer (P4-9); the app ships no sound files.',
    },
    { directive: 'font-src', source: "'self'", reason: 'The four fonts, bundled with @fontsource.' },
    { directive: 'connect-src', source: "'self'", reason: 'The app’s own files.' },
    { directive: 'connect-src', source: https, reason: 'Supabase: database API, auth, storage, Edge Functions.' },
    { directive: 'connect-src', source: wss, reason: 'Supabase Realtime (presence, pings, live updates).' },
    ...(config.sentryIngest
      ? [
          {
            directive: 'connect-src',
            source: config.sentryIngest,
            reason: 'Sentry, where error reports go (P7-2); only when the build names a DSN.',
          },
        ]
      : []),
    { directive: 'worker-src', source: "'self'", reason: 'No workers today; only the app’s own if one is added.' },
    { directive: 'manifest-src', source: "'self'", reason: 'The installable app manifest.' },
    { directive: 'object-src', source: "'none'", reason: 'No plugins.' },
    { directive: 'base-uri', source: "'self'", reason: 'A <base> tag cannot point the app elsewhere.' },
    { directive: 'form-action', source: "'self'", reason: 'Forms post nowhere else.' },
    {
      directive: 'frame-ancestors',
      source: "'none'",
      reason: 'No site may frame the app (a Discord Activity ticket may relax this for one route).',
    },
  ];
}

/** The policy as one header value. */
export function cspHeader(
  config: Pick<BuildConfig, 'supabaseUrl' | 'appEnv'> & { sentryIngest?: string | null },
): string {
  const byDirective = new Map<string, string[]>();
  for (const s of cspSources(config)) byDirective.set(s.directive, [...(byDirective.get(s.directive) ?? []), s.source]);
  const parts = [...byDirective].map(([d, sources]) => `${d} ${sources.join(' ')}`);
  // violations are reported to the csp-report Edge Function of the same project (P7-1)
  parts.push(`report-uri ${config.supabaseUrl}/functions/v1/csp-report`);
  if (config.appEnv !== 'local') parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

/** Cloudflare Pages allows 2,000 characters on one line of _headers. */
export const HEADER_LINE_LIMIT = 2000;

/** The headers every response carries. */
export function securityHeaders(
  config: Pick<BuildConfig, 'supabaseUrl' | 'appEnv' | 'cspMode'> & { sentryIngest?: string | null },
): [string, string][] {
  const csp = config.cspMode === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
  return [
    [csp, cspHeader(config)],
    // two years; browsers ignore it over http, so the local test server is unaffected. No "preload": joining the
    // preload list is a commitment for a custom domain and all its subdomains (docs/security-headers.md)
    ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
    ['X-Content-Type-Options', 'nosniff'],
    // older browsers that ignore frame-ancestors (and frame-ancestors is ignored in report-only mode)
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    // nothing the app uses; fullscreen and wake lock stay with the app itself for the table view (P7-9)
    [
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=(), fullscreen=(self), screen-wake-lock=(self)',
    ],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
  ];
}

/** dist/_headers for Cloudflare Pages: the security headers on every path, long caching for hashed assets. */
export function headersFile(
  config: Pick<BuildConfig, 'supabaseUrl' | 'appEnv' | 'cspMode'> & { sentryIngest?: string | null },
): string {
  const lines = ['# Written by apps/web/build/deployConfig.ts at build time (P7-1). Do not edit dist/_headers.', '/*'];
  for (const [name, value] of securityHeaders(config)) lines.push(`  ${name}: ${value}`);
  // previews must not be indexed
  if (config.appEnv !== 'production') lines.push('  X-Robots-Tag: noindex');
  lines.push('/assets/*', '  Cache-Control: public, max-age=31536000, immutable');
  const tooLong = lines.find(l => l.length > HEADER_LINE_LIMIT);
  if (tooLong) {
    throw new Error(`A _headers line is ${tooLong.length} characters, over Cloudflare's ${HEADER_LINE_LIMIT}`);
  }
  return `${lines.join('\n')}\n`;
}
