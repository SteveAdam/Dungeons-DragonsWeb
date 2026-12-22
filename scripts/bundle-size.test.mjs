import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSize, initialScripts, judge } from './bundle-size.mjs';

test('the initial scripts are the entry module and its preloads, once each', () => {
  const html = `<head>
    <script type="module" crossorigin src="/assets/index-a1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/react-b2.js">
    <link rel="modulepreload" crossorigin href="/assets/react-b2.js">
    <link rel="stylesheet" crossorigin href="/assets/index-c3.css">
  </head>`;
  assert.deepEqual(initialScripts(html), ['/assets/index-a1.js', '/assets/react-b2.js']);
});

test('gzip shrinks repeated text', () => {
  assert.ok(gzipSize('dice '.repeat(1000)) < 200);
});

test('the bundle may grow only by the allowance, and never take in the dice library', () => {
  const budget = { mainGzipBytes: 1000, allowedGrowthBytes: 100 };
  assert.deepEqual(judge({ total: 1100, budget, diceIn: [] }), { ok: true, limit: 1100, problems: [] });
  const over = judge({ total: 1101, budget, diceIn: [] });
  assert.equal(over.ok, false);
  assert.match(over.problems[0], /1101 bytes gzipped, over the budget of 1000 \+ 100/);
  const dice = judge({ total: 900, budget, diceIn: ['/assets/index-a1.js'] });
  assert.equal(dice.ok, false);
  assert.match(dice.problems[0], /index-a1\.js contains the 3D dice library/);
});
