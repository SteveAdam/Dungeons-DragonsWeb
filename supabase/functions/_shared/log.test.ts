import assert from 'node:assert/strict';
import { campaignOf, createLogger, type Level, logged, MAX_STRING, redact } from './log.ts';
function assertEquals(actual: unknown, expected: unknown) {
  assert.deepEqual(actual, expected);
}
function assertStringIncludes(text: string, part: string) {
  assert.ok(text.includes(part), `${part} missing from ${text}`);
}

// made-up fixtures
const CAMPAIGN = '7b0c2f5e-1d4a-4c3b-9e8f-0a1b2c3d4e5f';
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0LXVzZXIifQ.c2lnbmF0dXJlLWZha2U';

function capture() {
  const lines: { level: Level; data: Record<string, unknown> }[] = [];
  return { lines, write: (level: Level, line: string) => lines.push({ level, data: JSON.parse(line) }) };
}

Deno.test('redact takes out tokens, keys, email addresses, quoted row values and query strings', () => {
  const out = redact(
    `auth ${FAKE_JWT} Bearer abc.def sb_secret_abc123 from someone@example.test: Key (name)=(The Hidden Shrine) at https://x.test/sign/a.png?token=zzz`,
  );
  for (const leak of [FAKE_JWT, 'abc.def', 'sb_secret_abc123', 'someone@example.test', 'Hidden Shrine', 'token=zzz']) {
    assert.ok(!out.includes(leak), `${leak} leaked: ${out}`);
  }
  assertStringIncludes(out, '(name)=(…)');
  assertStringIncludes(out, 'https://x.test/sign/a.png?…');
  assertEquals(redact('x'.repeat(1000)).length, MAX_STRING);
});

Deno.test('a line carries the time, level, function, request and context; secrets and objects are not logged', () => {
  const { lines, write } = capture();
  const log = createLogger({
    fn: 'roll',
    requestId: 'req-12345678',
    write,
    now: () => new Date('2026-12-29T12:00:00Z'),
  });
  log.set({ campaign_id: CAMPAIGN });
  log.warn('slow', { ms: 1200, access_token: 'abc', row: { secret_notes: 'the DM’s plan' } as never, note: undefined });
  assertEquals(lines.length, 1);
  assertEquals(lines[0].level, 'warn');
  assertEquals(lines[0].data, {
    ts: '2026-12-29T12:00:00.000Z',
    level: 'warn',
    fn: 'roll',
    request_id: 'req-12345678',
    msg: 'slow',
    campaign_id: CAMPAIGN,
    ms: 1200,
    access_token: '[redacted]',
    row: '[not logged]',
  });
});

Deno.test('an error is logged by name, redacted message and a few frames', () => {
  const { lines, write } = capture();
  createLogger({ fn: 'combat', write }).error('failed', {
    error: new Error(`for someone@example.test with ${FAKE_JWT}`),
  });
  const error = lines[0].data.error as { name: string; message: string; stack: string[] };
  assertEquals(error.name, 'Error');
  assertEquals(error.message, 'for [email] with [jwt]');
  assert.ok(error.stack.length > 0 && error.stack.length <= 6);
});

Deno.test('the campaign is read from a JSON body, only when it is an id', async () => {
  const post = (body: unknown) =>
    new Request('http://x.test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  assertEquals(await campaignOf(post({ campaignId: CAMPAIGN, notes: 'x' })), CAMPAIGN);
  assertEquals(await campaignOf(post({ campaignId: 'not an id' })), undefined);
  assertEquals(await campaignOf(new Request('http://x.test')), undefined);
  // the handler can still read the body
  const req = post({ campaignId: CAMPAIGN });
  await campaignOf(req);
  assertEquals((await req.json()).campaignId, CAMPAIGN);
});

Deno.test('a logged handler: one request line per answer, the request id on the answer, a throw becomes a 500', async () => {
  const { lines, write } = capture();
  let t = 0;
  const ok = logged('roll', () => new Response('{}', { status: 201 }), { write, now: () => (t += 5) });
  const res = await ok(new Request('http://x.test', { headers: { 'x-request-id': 'from-client-123' } }));
  assertEquals(res.status, 201);
  assertEquals(res.headers.get('x-request-id'), 'from-client-123');
  assertEquals(lines.at(-1)?.data.msg, 'request');
  assertEquals(lines.at(-1)?.data.status, 201);
  assertEquals(lines.at(-1)?.data.ms, 5);
  assertEquals(lines.at(-1)?.level, 'info');

  const broken = logged('roll', () => Promise.reject(new Error('boom')), { write });
  const failed = await broken(new Request('http://x.test', { headers: { 'x-request-id': 'bad id with spaces' } }));
  assertEquals(failed.status, 500);
  assertEquals(await failed.json(), { error: 'Something went wrong on the server' });
  assert.ok(/^[0-9a-f-]{36}$/.test(failed.headers.get('x-request-id') ?? ''), 'a made-up id is replaced');
  assertEquals(
    lines.slice(-2).map((l) => [l.level, l.data.msg]),
    [
      ['error', 'unhandled error'],
      ['error', 'request'],
    ],
  );
});
