import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytes, databaseQueries, FUNCTION_ERRORS_SQL, formatReport, MAX_HOURS, parseHours } from './ops-report.mjs';

test('hours default to the most one logs query covers, and are checked', () => {
  assert.equal(parseHours([]), MAX_HOURS);
  assert.equal(parseHours(['--hours', '6']), 6);
  for (const bad of ['0', '25', '1.5', 'x; drop table rolls']) assert.throws(() => parseHours(['--hours', bad]));
});

test('the queries read counts and ids only, never what players wrote', () => {
  // casts (::text) are not columns
  const sql = Object.values(databaseQueries(6)).join('\n').replace(/::\w+/g, '');
  assert.match(sql, /interval '6 hours'/);
  for (const column of ['notes', 'name', 'email', 'text', 'body', 'secret', 'description', 'payload']) {
    assert.doesNotMatch(sql, new RegExp(`\\b${column}\\b`), column);
  }
  assert.match(FUNCTION_ERRORS_SQL, /source = 'function_edge_logs'/);
  assert.match(FUNCTION_ERRORS_SQL, /limit \d+/);
});

test('sizes read as people say them', () => {
  assert.equal(bytes(512), '512 B');
  assert.equal(bytes(2048), '2.0 KB');
  assert.equal(bytes(5 * 1024 ** 3), '5.0 GB');
});

test('the report names functions, sums each hour and shows empty sections plainly', () => {
  // made-up rows
  const text = formatReport({
    ref: 'abc',
    hours: 24,
    connections: [{ campaign: '11111111-2222-3333-4444-555555555555', here_now: 3, seen: 5 }],
    rolls: [
      { hour: '2026-12-29 10:00', count: 4 },
      { hour: '2026-12-29 11:00', count: 6 },
    ],
    combatActions: [],
    storage: [{ bucket: 'database', files: null, bytes: 30 * 1024 ** 2 }],
    functions: [{ function_id: 'f1', calls: 120, errors: 2 }],
    functionNames: new Map([['f1', 'roll']]),
  });
  assert.match(text, /Rolls per hour \(10 in all\)/);
  assert.match(text, /Combat actions per hour \(0 in all\)\n {2}\(none\)/);
  assert.match(text, /roll +120 +2/);
  assert.match(text, /database +30\.0 MB/);
  assert.match(text, /11111111-2222-3333-4444-555555555555 +3 +5/);
});

test('a report still comes when the logs could not be read', () => {
  const text = formatReport({
    ref: 'abc',
    hours: 1,
    connections: [],
    rolls: [],
    combatActions: [],
    storage: [],
    functions: null,
    functionNames: new Map(),
  });
  assert.match(text, /the logs could not be read/);
});
