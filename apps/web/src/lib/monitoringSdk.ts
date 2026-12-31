// P7-2: the part of error tracking that loads after the page has started (monitoring.ts): Sentry's SDK, its options,
// and the scrubbing every event and breadcrumb goes through before it is sent.
import * as Sentry from '@sentry/browser';
import type { Breadcrumb, BrowserOptions, ErrorEvent } from '@sentry/browser';
import type { MonitoringConfig } from './monitoring';

const REDACTIONS: [RegExp, string][] = [
  [/eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]+/g, '[jwt]'],
  [/\bBearer\s+\S+/gi, 'Bearer [redacted]'],
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '[key]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // the query string and fragment of any address (a sign-in redirect puts its tokens in the fragment)
  [/((?:https?:\/\/|\/)[^\s?#"'()]*)[?#][^\s"'()]*/g, '$1'],
];

/** Text with tokens, keys, email addresses and query strings taken out. */
export function scrubText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  return out;
}

/** An address without its query string or fragment. */
export function scrubUrl(url: string): string {
  return url.split(/[?#]/)[0];
}

const URL_KEYS = ['url', 'from', 'to'] as const;

/** A breadcrumb that is safe to send, or null to drop it (console output can hold anything). */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === 'console') return null;
  const data = crumb.data ? { ...crumb.data } : undefined;
  if (data) {
    for (const key of URL_KEYS) if (typeof data[key] === 'string') data[key] = scrubUrl(data[key] as string);
    // a request's or a form's body is never kept
    delete data.body;
    delete data.input;
  }
  return { ...crumb, ...(crumb.message ? { message: scrubText(crumb.message) } : {}), ...(data ? { data } : {}) };
}

/** An event that is safe to send: no user, no request details beyond the page's path, every message scrubbed. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const out: ErrorEvent = { ...event };
  delete out.user;
  delete out.extra;
  delete out.server_name;
  if (out.request) out.request = out.request.url ? { url: scrubUrl(out.request.url) } : {};
  if (out.message) out.message = scrubText(out.message);
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map(v => ({ ...v, ...(v.value ? { value: scrubText(v.value) } : {}) })),
    };
  }
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => !!b);
  return out;
}

/** The options the SDK is started with. */
export function sentryOptions(config: MonitoringConfig): BrowserOptions {
  return {
    dsn: config.dsn,
    release: config.release,
    environment: config.environment,
    sampleRate: config.sampleRate,
    // errors only: no performance tracing, no session replay (the free plan's quota, and less data sent)
    tracesSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    beforeSend: event => scrubEvent(event),
    beforeBreadcrumb: crumb => scrubBreadcrumb(crumb),
  };
}

export function start(config: MonitoringConfig) {
  Sentry.init(sentryOptions(config));
}

export function captureException(error: unknown) {
  Sentry.captureException(error);
}
