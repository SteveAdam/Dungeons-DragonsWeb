import assert from 'node:assert/strict';
import { test } from 'node:test';
import { percentile, summary } from './load-sim-stats.mjs';

test('percentiles use the nearest rank, whatever the order', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.equal(percentile(hundred, 50), 50);
  assert.equal(percentile(hundred, 95), 95);
  assert.equal(percentile(hundred, 100), 100);
  assert.equal(percentile([7], 50), 7);
  assert.equal(percentile([1, 1000], 95), 1000);
});

test('a summary rounds, and says nothing when nothing arrived', () => {
  assert.deepEqual(summary([10.4, 20.6]), { deliveries: 2, p50: 10, p95: 21, max: 21 });
  assert.deepEqual(summary([]), { deliveries: 0, p50: null, p95: null, max: null });
});
