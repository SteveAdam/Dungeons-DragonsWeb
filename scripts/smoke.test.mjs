import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { headersFile } from '../apps/web/build/deployConfig.ts';
import { serve } from './serve-dist.mjs';
import { checkHeaders, smoke } from './smoke.mjs';

const SUPABASE = 'https://abcdefghijklmnopqrst.supabase.co';
const good = () =>
  new Headers({
    'content-security-policy': `default-src 'self'; script-src 'self'; connect-src 'self' ${SUPABASE} wss://x; object-src 'none'; frame-ancestors 'none'`,
    'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'x-frame-options': 'DENY',
  });

test('complete headers pass', () => {
  assert.deepEqual(checkHeaders(good(), { supabaseUrl: SUPABASE }), []);
});

test('a missing header, the wrong mode or a wrong project is named', () => {
  const h = good();
  h.delete('x-content-type-options');
  assert.deepEqual(checkHeaders(h, { supabaseUrl: SUPABASE }), ['x-content-type-options is null']);
  assert.ok(
    checkHeaders(good(), { supabaseUrl: SUPABASE, csp: 'report-only' }).includes(
      'no content-security-policy-report-only header',
    ),
  );
  assert.ok(
    checkHeaders(good(), { supabaseUrl: 'https://other.supabase.co' }).includes(
      "the policy lacks connect-src 'self' https://other.supabase.co",
    ),
  );
  const loose = good();
  loose.set('content-security-policy', `${loose.get('content-security-policy')}; script-src 'self' 'unsafe-eval'`);
  assert.ok(checkHeaders(loose, { supabaseUrl: SUPABASE }).includes('the policy allows inline or eval scripts'));
});

test('the whole smoke test passes against a build served with its own _headers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'smoke-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(
    join(root, 'index.html'),
    '<script type="module" crossorigin src="/assets/index-a1.js"></script><div id="root"></div>',
  );
  writeFileSync(join(root, 'assets', 'index-a1.js'), 'export {}');
  const auth = createServer((req, res) => {
    res.statusCode = req.url === '/auth/v1/health' && req.headers.apikey === 'sb_publishable_made-up' ? 200 : 401;
    res.end('{}');
  });
  await new Promise(ok => auth.listen(0, ok));
  const supabaseUrl = `http://localhost:${auth.address().port}`;
  // the very file a staging build writes (apps/web/build/deployConfig.ts)
  const file = headersFile({ supabaseUrl, appEnv: 'staging', cspMode: 'enforce' });
  writeFileSync(join(root, '_headers'), file);
  const site = await serve(root, 0);
  try {
    const problems = await smoke({
      site: `http://localhost:${site.address().port}`,
      supabaseUrl,
      key: 'sb_publishable_made-up',
      csp: 'enforce',
    });
    assert.deepEqual(problems, []);
  } finally {
    site.close();
    auth.close();
  }
});
