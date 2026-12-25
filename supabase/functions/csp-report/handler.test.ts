// P7-1: tests for the CSP report endpoint.
//   pnpm test:functions
import assert from 'node:assert/strict';
import { handle, MAX_BODY_BYTES, parseReports, scrubUri } from './handler.ts';

const post = (body: string, type = 'application/csp-report') =>
  new Request('http://local/csp-report', { method: 'POST', headers: { 'content-type': type }, body });

Deno.test('scrubUri keeps the origin and path, never a query or fragment', () => {
  assert.deepEqual(
    scrubUri('https://x.supabase.co/storage/v1/object/sign/maps/a.png?token=made-up#frag'),
    'https://x.supabase.co/storage/v1/object/sign/maps/a.png',
  );
  assert.deepEqual(scrubUri('inline'), 'inline');
  assert.deepEqual(scrubUri(42), '');
});

Deno.test('both report formats are read', () => {
  const old = parseReports({
    'csp-report': {
      'document-uri': 'https://app.test/campaigns/1?x=1',
      'blocked-uri': 'https://evil.test/a.js',
      'effective-directive': 'script-src-elem',
      disposition: 'report',
      'line-number': 3,
    },
  });
  assert.deepEqual(old, [
    {
      documentUri: 'https://app.test/campaigns/1',
      blockedUri: 'https://evil.test/a.js',
      directive: 'script-src-elem',
      disposition: 'report',
      sourceFile: '',
      line: 3,
    },
  ]);
  const api = parseReports([
    {
      type: 'csp-violation',
      body: { documentURL: 'https://app.test/', blockedURL: 'eval', effectiveDirective: 'script-src' },
    },
    { type: 'deprecation', body: {} },
  ]);
  assert.deepEqual(api.length, 1);
  assert.deepEqual(api[0].blockedUri, 'eval');
});

Deno.test('a report is logged once, scrubbed, and answered with 204', async () => {
  const lines: string[] = [];
  const r = await handle(
    post(
      JSON.stringify({
        'csp-report': { 'document-uri': 'https://app.test/?access_token=made-up', 'blocked-uri': 'inline' },
      }),
    ),
    { log: l => lines.push(l) },
  );
  assert.deepEqual(r.status, 204);
  assert.deepEqual(lines.length, 1);
  assert.deepEqual(lines[0].includes('made-up'), false);
});

Deno.test('a body that is too big, not JSON, or not a POST is refused, and nothing is logged', async () => {
  const lines: string[] = [];
  const deps = { log: (l: string) => lines.push(l) };
  assert.deepEqual((await handle(post('x'.repeat(MAX_BODY_BYTES + 1)), deps)).status, 413);
  assert.deepEqual((await handle(post('not json'), deps)).status, 400);
  assert.deepEqual((await handle(new Request('http://local/csp-report'), deps)).status, 405);
  assert.deepEqual((await handle(post(JSON.stringify({ hello: 'world' })), deps)).status, 204);
  assert.deepEqual(lines, []);
});
