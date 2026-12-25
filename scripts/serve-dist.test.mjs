import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileFor, headersFor, parseHeaders, serve } from './serve-dist.mjs';

const FILE = `# a comment
/*
  X-Content-Type-Options: nosniff
  Content-Security-Policy: default-src 'self'; img-src 'self' https://x.test

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

test('a _headers file is read rule by rule, keeping colons inside values', () => {
  assert.deepEqual(parseHeaders(FILE), [
    {
      path: '/*',
      headers: [
        ['X-Content-Type-Options', 'nosniff'],
        ['Content-Security-Policy', "default-src 'self'; img-src 'self' https://x.test"],
      ],
    },
    { path: '/assets/*', headers: [['Cache-Control', 'public, max-age=31536000, immutable']] },
  ]);
  assert.throws(() => parseHeaders('  X-Orphan: 1'), /no path above it/);
});

test('every matching rule applies, in order', () => {
  const rules = parseHeaders(FILE);
  assert.equal(headersFor(rules, '/campaigns/1/maps').length, 2);
  assert.deepEqual(
    headersFor(rules, '/assets/index-a1.js').map(([n]) => n),
    ['X-Content-Type-Options', 'Content-Security-Policy', 'Cache-Control'],
  );
});

test('paths fall back to index.html, never leave the folder, and never serve _headers', () => {
  const root = mkdtempSync(join(tmpdir(), 'serve-dist-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), '<div id="root"></div>');
  writeFileSync(join(root, 'assets', 'a.js'), '1');
  writeFileSync(join(root, '_headers'), FILE);
  assert.equal(fileFor(root, '/assets/a.js'), join(root, 'assets', 'a.js'));
  assert.equal(fileFor(root, '/campaigns/1'), join(root, 'index.html'));
  assert.equal(fileFor(root, '/../package.json'), join(root, 'index.html'));
  assert.equal(fileFor(root, '/_headers'), join(root, 'index.html'));
});

test('the server sends the headers with the SPA fallback', async () => {
  const root = mkdtempSync(join(tmpdir(), 'serve-dist-'));
  writeFileSync(join(root, 'index.html'), '<div id="root"></div>');
  writeFileSync(join(root, '_headers'), FILE);
  const server = await serve(root, 0);
  try {
    const r = await fetch(`http://localhost:${server.address().port}/login`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await r.text(), /id="root"/);
  } finally {
    server.close();
  }
});
