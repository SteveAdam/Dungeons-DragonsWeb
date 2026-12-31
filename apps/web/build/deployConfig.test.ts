// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CYTOSCAPE_STYLE,
  cspHeader,
  cspSources,
  headersFile,
  readBuildConfig,
  securityHeaders,
} from './deployConfig.ts';

const staging = {
  VITE_APP_ENV: 'staging',
  VITE_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test-made-up',
  VITE_RELEASE: '0123abc',
};

/** A made-up legacy JWT with the given role (unsigned: only the middle part is read). */
const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;

describe('readBuildConfig', () => {
  it('accepts a complete staging environment', () => {
    expect(readBuildConfig(staging)).toEqual({
      appEnv: 'staging',
      supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co',
      supabaseKey: 'sb_publishable_test-made-up',
      cspMode: 'enforce',
      release: '0123abc',
      sentryIngest: null,
    });
  });

  it('reads a Sentry DSN for its ingest origin, and refuses anything else (P7-2)', () => {
    // a made-up DSN
    const dsn = 'https://publickey123@o4500000000000.ingest.example.test/4500000000001';
    expect(readBuildConfig({ ...staging, VITE_SENTRY_DSN: dsn }).sentryIngest).toBe(
      'https://o4500000000000.ingest.example.test',
    );
    expect(() => readBuildConfig({ ...staging, VITE_SENTRY_DSN: 'https://ingest.example.test/' })).toThrow(
      /VITE_SENTRY_DSN/,
    );
    expect(() => readBuildConfig({ ...staging, VITE_SENTRY_DSN: 'http://k@ingest.example.test/1' })).toThrow(
      /VITE_SENTRY_DSN/,
    );
    const csp = cspHeader(readBuildConfig({ ...staging, VITE_SENTRY_DSN: dsn }));
    expect(csp).toContain('wss://abcdefghijklmnopqrst.supabase.co https://o4500000000000.ingest.example.test;');
  });

  it('lists every missing setting at once', () => {
    expect(() => readBuildConfig({ VITE_APP_ENV: 'production' })).toThrow(/VITE_SUPABASE_URL is missing/);
    let message = '';
    try {
      readBuildConfig({ VITE_APP_ENV: 'production', VITE_SUPABASE_URL: 'https://x.supabase.co' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is missing');
    expect(message).toContain('VITE_RELEASE (the commit) is missing');
  });

  it('defaults to a local build on a developer’s machine, but not on CI', () => {
    const local = { VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'local-made-up' };
    expect(readBuildConfig(local).appEnv).toBe('local');
    expect(() => readBuildConfig({ ...local, CI: 'true' })).toThrow(/VITE_APP_ENV must be one of/);
  });

  it('refuses an unknown environment', () => {
    expect(() => readBuildConfig({ ...staging, VITE_APP_ENV: 'prod' })).toThrow(/VITE_APP_ENV must be one of/);
  });

  it('refuses a secret key, new style or legacy', () => {
    expect(() => readBuildConfig({ ...staging, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_made-up' })).toThrow(
      /secret \(service role\) key/,
    );
    expect(() =>
      readBuildConfig({
        ...staging,
        VITE_SUPABASE_PUBLISHABLE_KEY: undefined,
        VITE_SUPABASE_ANON_KEY: jwt('service_role'),
      }),
    ).toThrow(/secret \(service role\) key/);
    expect(
      readBuildConfig({ ...staging, VITE_SUPABASE_PUBLISHABLE_KEY: undefined, VITE_SUPABASE_ANON_KEY: jwt('anon') })
        .supabaseKey,
    ).toBe(jwt('anon'));
  });

  it('needs https outside local builds, and allows the local stack over http', () => {
    expect(() => readBuildConfig({ ...staging, VITE_SUPABASE_URL: 'http://example.test' })).toThrow(/over https/);
    expect(
      readBuildConfig({
        VITE_APP_ENV: 'local',
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'local-made-up',
      }).release,
    ).toBe('local');
  });
});

describe('the security headers', () => {
  const config = readBuildConfig(staging);

  it('names the environment’s own Supabase project for data and realtime, and nothing unexplained', () => {
    const csp = cspHeader(config);
    expect(csp).toContain(
      "connect-src 'self' https://abcdefghijklmnopqrst.supabase.co wss://abcdefghijklmnopqrst.supabase.co",
    );
    expect(csp).toContain("script-src 'self' https://www.youtube.com;");
    expect(csp).toContain('frame-src https://www.youtube.com;');
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('report-uri https://abcdefghijklmnopqrst.supabase.co/functions/v1/csp-report');
    for (const s of cspSources(config)) expect(s.reason.length).toBeGreaterThan(10);
  });

  it('switches between report-only and enforced', () => {
    expect(securityHeaders({ ...config, cspMode: 'report-only' })[0][0]).toBe('Content-Security-Policy-Report-Only');
    expect(securityHeaders(config)[0][0]).toBe('Content-Security-Policy');
  });

  it('writes a _headers file Cloudflare accepts, with noindex outside production', () => {
    const file = headersFile(config);
    expect(file.startsWith('# Written by')).toBe(true);
    for (const name of [
      'Content-Security-Policy',
      'Strict-Transport-Security',
      'X-Content-Type-Options: nosniff',
      'Referrer-Policy',
      'Permissions-Policy: camera=(), microphone=(), geolocation=()',
      'X-Robots-Tag: noindex',
    ]) {
      expect(file).toContain(name);
    }
    for (const line of file.split('\n')) expect(line.length).toBeLessThanOrEqual(2000);
    expect(headersFile({ ...config, appEnv: 'production' })).not.toContain('noindex');
  });
});

describe('docs/security-headers.md', () => {
  it('has a row for every source the policy allows', () => {
    // Prettier pads the table's cells, so runs of spaces count as one
    const doc = readFileSync(new URL('../../../docs/security-headers.md', import.meta.url), 'utf8').replace(/ +/g, ' ');
    const rows = cspSources({
      supabaseUrl: 'https://<project-ref>.supabase.co',
      sentryIngest: 'https://<sentry ingest host>',
    }).filter(s => !doc.includes(`| \`${s.directive}\` | \`${s.source}\` |`));
    expect(rows).toEqual([]);
  });
});

describe('the cytoscape <style> block', () => {
  it('is still exactly the text whose hash the policy allows', () => {
    // cytoscape writes it as '.' + className + ' { position: relative; }'; rebuild it from its own code
    const code = readFileSync(new URL('../node_modules/cytoscape/dist/cytoscape.esm.mjs', import.meta.url), 'utf8');
    const className = code.match(/var className = '([^']+)';/)?.[1];
    const text = code.match(/stylesheet\.textContent = '([^']*)' \+ className \+ '([^']*)';/);
    expect(className && text && `${text[1]}${className}${text[2]}`).toBe(CYTOSCAPE_STYLE);
    expect(cspHeader({ supabaseUrl: 'https://x.supabase.co', appEnv: 'staging' })).toContain(
      "style-src-elem 'self' 'sha256-pgvDUBa4IjFA2yuSJ2cqcyxmNYJMborsd0ORcRv9vw8='",
    );
  });
});
