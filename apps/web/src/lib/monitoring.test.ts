import type { ErrorEvent } from '@sentry/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SAMPLE_RATE,
  MAX_EARLY,
  monitoringConfig,
  reportError,
  resetMonitoring,
  startMonitoring,
} from './monitoring';
import { scrubBreadcrumb, scrubEvent, scrubText, sentryOptions } from './monitoringSdk';

// made-up fixtures
const DSN = 'https://publickey@o1.ingest.example.test/2';
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.ZmFrZXNpZ25hdHVyZQ';
const config = { dsn: DSN, release: 'abc123', environment: 'staging', sampleRate: 1 };

afterEach(() => resetMonitoring());

describe('the build’s settings', () => {
  it('are off without a DSN, and in tests', () => {
    expect(monitoringConfig({})).toBeNull();
    expect(monitoringConfig({ VITE_SENTRY_DSN: DSN, MODE: 'test' })).toBeNull();
  });

  it('carry the release, the environment and a sample rate within 0 to 1', () => {
    expect(
      monitoringConfig({
        VITE_SENTRY_DSN: DSN,
        VITE_RELEASE: 'abc',
        VITE_APP_ENV: 'production',
        VITE_SENTRY_SAMPLE_RATE: '0.5',
      }),
    ).toEqual({
      dsn: DSN,
      release: 'abc',
      environment: 'production',
      sampleRate: 0.5,
    });
    expect(monitoringConfig({ VITE_SENTRY_DSN: DSN, VITE_SENTRY_SAMPLE_RATE: '7' })?.sampleRate).toBe(
      DEFAULT_SAMPLE_RATE,
    );
    expect(monitoringConfig({ VITE_SENTRY_DSN: DSN })).toMatchObject({ release: 'local', environment: 'local' });
  });

  it('switch off the SDK’s own collection of personal data and tracing', () => {
    expect(sentryOptions(config)).toMatchObject({
      release: 'abc123',
      environment: 'staging',
      tracesSampleRate: 0,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    });
  });
});

describe('scrubbing', () => {
  it('takes tokens, keys, email addresses and query strings out of text', () => {
    const out = scrubText(
      `token ${FAKE_JWT} Bearer abc sb_publishable_xyz from someone@example.test at https://app.test/auth#access_token=zzz and /campaigns/1?hazard=pit`,
    );
    for (const leak of [
      FAKE_JWT,
      'Bearer abc',
      'sb_publishable_xyz',
      'someone@example.test',
      'access_token',
      'hazard=pit',
    ]) {
      expect(out).not.toContain(leak);
    }
    expect(out).toContain('https://app.test/auth');
    expect(out).toContain('/campaigns/1');
  });

  it('sends an event without its user, request details or extra data, and with clean messages', () => {
    const event = {
      message: `failed for someone@example.test`,
      user: { id: 'u1', email: 'someone@example.test', ip_address: '10.0.0.1' },
      request: { url: 'https://app.test/campaigns/1?code=SECRET#x', headers: { cookie: 'c' }, data: 'body' },
      extra: { notes: 'The DM’s plan' },
      exception: { values: [{ type: 'Error', value: `bad ${FAKE_JWT}` }] },
      breadcrumbs: [
        { category: 'console', message: 'the hidden roll was 3' },
        {
          category: 'fetch',
          data: { url: 'https://db.test/rest/v1/notes?select=secret_notes', method: 'GET', body: '{}' },
        },
        { category: 'navigation', data: { from: '/a?x=1', to: '/b#t' } },
      ],
    } as unknown as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.extra).toBeUndefined();
    expect(out.request).toEqual({ url: 'https://app.test/campaigns/1' });
    expect(out.message).toBe('failed for [email]');
    expect(out.exception?.values?.[0].value).toBe('bad [jwt]');
    expect(out.breadcrumbs).toEqual([
      { category: 'fetch', data: { url: 'https://db.test/rest/v1/notes', method: 'GET' } },
      { category: 'navigation', data: { from: '/a', to: '/b' } },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/someone@|SECRET|secret_notes|hidden roll|DM’s plan/);
  });

  it('drops console breadcrumbs as they happen', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'x' })).toBeNull();
  });
});

describe('starting', () => {
  const now = (run: () => void) => run();

  it('loads nothing without a config', async () => {
    const load = vi.fn();
    await startMonitoring(null, load, now);
    expect(load).not.toHaveBeenCalled();
  });

  it('holds errors from before the SDK loads and sends them once it has, up to a limit', async () => {
    const sdk = { start: vi.fn(), captureException: vi.fn() };
    let finishLoading: () => void = () => {};
    const loaded = new Promise<void>(resolve => (finishLoading = resolve));
    const started = startMonitoring(config, () => loaded.then(() => sdk), now);
    reportError(new Error('caught early'));
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('uncaught early') }));
    for (let i = 0; i < MAX_EARLY + 5; i++) reportError(new Error(`more ${i}`));
    finishLoading();
    await started;
    expect(sdk.start).toHaveBeenCalledWith(config);
    expect(sdk.captureException).toHaveBeenCalledTimes(MAX_EARLY);
    expect(sdk.captureException.mock.calls[0][0]).toEqual(new Error('caught early'));
    expect(sdk.captureException.mock.calls[1][0]).toEqual(new Error('uncaught early'));
    reportError(new Error('later'));
    expect(sdk.captureException).toHaveBeenLastCalledWith(new Error('later'));
  });

  it('goes on without tracking when the SDK cannot be loaded', async () => {
    await expect(startMonitoring(config, () => Promise.reject(new Error('blocked')), now)).resolves.toBeUndefined();
  });
});
