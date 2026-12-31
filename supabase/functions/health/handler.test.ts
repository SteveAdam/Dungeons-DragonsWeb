// P7-2: tests for the health function.
//   pnpm test:functions
import assert from 'node:assert/strict';
import { handle, type HealthDeps, PART_TIMEOUT_MS } from './handler.ts';

const up = () => Promise.resolve();
const down = () => Promise.reject(new Error('connection refused at db.internal:5432'));
const get = () => new Request('http://x.test/functions/v1/health');

Deno.test('200 when the database and auth both answer', async () => {
  let t = 0;
  const res = await handle(get(), { database: up, auth: up, now: () => (t += 7) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { status: 'ok', database: 'ok', auth: 'ok', ms: 7 });
});

Deno.test('503 when a part fails; the reason goes to the logs, not the answer', async () => {
  const failures: string[] = [];
  const res = await handle(get(), { database: down, auth: up, onFailure: part => failures.push(part) });
  assert.equal(res.status, 503);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { status: 'down', database: 'down', auth: 'ok', ms: JSON.parse(text).ms });
  assert.ok(!text.includes('refused'));
  assert.deepEqual(failures, ['database']);
});

Deno.test('a part that hangs counts as down after its time limit, and is told to stop', async () => {
  let aborted = false;
  const hang: HealthDeps['auth'] = signal =>
    new Promise(() => signal.addEventListener('abort', () => (aborted = true)));
  const started = Date.now();
  const res = await handle(get(), { database: up, auth: hang });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).auth, 'down');
  assert.ok(aborted);
  assert.ok(Date.now() - started < PART_TIMEOUT_MS + 2000);
});

Deno.test('HEAD answers without a body; other methods are refused', async () => {
  const head = await handle(new Request('http://x.test', { method: 'HEAD' }), { database: up, auth: up });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await handle(new Request('http://x.test', { method: 'POST' }), { database: up, auth: up });
  assert.equal(post.status, 405);
});
