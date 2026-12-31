// P7-2: error tracking with Sentry (its free Developer plan; docs/monitoring.md).
//
// The SDK is loaded after the page has started, as its own chunk: the main bundle does not grow by it. An error that
// happens before it has loaded is held (up to MAX_EARLY) and sent once it has. Nothing loads when the build has no
// DSN (local builds, tests), so no data leaves without one being set on purpose.
//
// No personal data is sent: the SDK's own collection is switched off (user, cookies, headers, bodies, query strings,
// local variables), console messages are not kept as breadcrumbs, and every event and breadcrumb is scrubbed again
// here (tokens, keys, email addresses, query strings and fragments, which hold Supabase's sign-in tokens after a
// redirect; monitoringSdk.ts, loaded with the SDK). Events carry the release (the commit) and the environment, so a source map uploaded for that commit
// turns the stack into the app's own code.
export interface MonitoringConfig {
  dsn: string;
  release: string;
  environment: string;
  /** The share of errors sent, 0 to 1. */
  sampleRate: number;
}

/** The share of errors sent when the build does not say (app default): all of them. */
export const DEFAULT_SAMPLE_RATE = 1;
/** Errors held before the SDK has loaded. */
export const MAX_EARLY = 10;

interface MonitoringEnv {
  VITE_SENTRY_DSN?: string;
  VITE_SENTRY_SAMPLE_RATE?: string;
  VITE_RELEASE?: string;
  VITE_APP_ENV?: string;
  MODE?: string;
}

/** The settings from the build's environment; null when error tracking is off (no DSN). */
export function monitoringConfig(env: MonitoringEnv): MonitoringConfig | null {
  const dsn = env.VITE_SENTRY_DSN?.trim();
  if (!dsn || env.MODE === 'test') return null;
  const rate = Number(env.VITE_SENTRY_SAMPLE_RATE);
  return {
    dsn,
    release: env.VITE_RELEASE || 'local',
    environment: env.VITE_APP_ENV || 'local',
    sampleRate:
      Number.isFinite(rate) && rate >= 0 && rate <= 1 && env.VITE_SENTRY_SAMPLE_RATE ? rate : DEFAULT_SAMPLE_RATE,
  };
}

/** What the lazily loaded chunk (monitoringSdk.ts: the SDK and the scrubbing) offers. */
export interface Sdk {
  start(config: MonitoringConfig): void;
  captureException(error: unknown): void;
}

let sdk: Sdk | null = null;
let early: unknown[] = [];
let listening = false;

function holdEarly(e: unknown) {
  if (!sdk && early.length < MAX_EARLY) early.push(e);
}
const onError = (e: globalThis.ErrorEvent) => holdEarly(e.error ?? e.message);
const onRejection = (e: PromiseRejectionEvent) => holdEarly(e.reason);

/**
 * Starts error tracking: holds early errors at once, loads the SDK when the browser is idle, then sends what was held.
 * Does nothing without a config.
 */
export function startMonitoring(
  config: MonitoringConfig | null,
  load: () => Promise<Sdk> = () => import('./monitoringSdk'),
  whenIdle: (run: () => void) => void = run =>
    'requestIdleCallback' in window ? window.requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1000),
): Promise<void> {
  if (!config) return Promise.resolve();
  if (!listening) {
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    listening = true;
  }
  return new Promise(resolve =>
    whenIdle(() => {
      load()
        .then(loaded => {
          // from here the SDK's own handlers see uncaught errors
          window.removeEventListener('error', onError);
          window.removeEventListener('unhandledrejection', onRejection);
          listening = false;
          loaded.start(config);
          sdk = loaded;
          for (const e of early) loaded.captureException(e);
          early = [];
        })
        // the tracker could not be reached (blocked, offline): the app goes on without it
        .catch(() => undefined)
        .finally(resolve);
    }),
  );
}

/** Reports an error the app caught (a render error React recovered from, say); held until the SDK has loaded. */
export function reportError(error: unknown) {
  if (sdk) sdk.captureException(error);
  else holdEarly(error);
}

/** For tests: forget the loaded SDK and anything held. */
export function resetMonitoring() {
  sdk = null;
  early = [];
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  listening = false;
}
