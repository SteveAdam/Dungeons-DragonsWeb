import assert from 'node:assert/strict';
import { test } from 'node:test';
import { desiredAuth, diffAuth } from './auth-config.mjs';
import { compareSnapshots, judge, tablesWithoutRls } from './verify-config.mjs';

const snapshot = () => ({
  tables: [
    { table: 'campaigns', rls: true, force: false },
    { table: 'maps', rls: true, force: false },
  ],
  policies: [{ table: 'public.maps', name: 'members read', cmd: 'SELECT', roles: ['authenticated'] }],
  grants: [{ table: 'public.maps', grantee: 'authenticated', privilege: 'SELECT' }],
  functions: [{ fn: 'is_member(uuid)', definer: true, execute: ['authenticated'] }],
  migrations: ['0001', '0002'],
});

test('matching projects with row level security on pass', () => {
  assert.deepEqual(judge({ staging: snapshot(), production: snapshot(), shared: {} }), []);
});

test('a table with row level security off fails, in either project', () => {
  const p = snapshot();
  p.tables[1].rls = false;
  assert.deepEqual(tablesWithoutRls(p), ['maps']);
  assert.ok(
    judge({ staging: snapshot(), production: p, shared: {} }).includes(
      'production: public.maps has row level security off',
    ),
  );
});

test('a policy, grant, function grant or migration on one side only is named', () => {
  const s = snapshot();
  s.policies.push({ table: 'public.maps', name: 'anyone reads', cmd: 'SELECT', roles: ['anon'] });
  s.functions[0].execute = ['PUBLIC', 'authenticated'];
  s.migrations.push('0003');
  const lines = compareSnapshots(s, snapshot());
  assert.equal(lines.filter(l => l.startsWith('policies: only in staging')).length, 1);
  assert.equal(lines.filter(l => l.startsWith('functions:')).length, 2);
  assert.ok(lines.includes('migrations: only in staging: "0003"'));
});

test('the Auth settings are built per environment and compared without secrets', () => {
  const env = {
    SITE_URL: 'https://app.example.test/',
    REDIRECT_URLS: 'https://app.example.test/**, https://*.example.pages.dev/**',
    OPEN_SIGNUPS: 'false',
    DISCORD_CLIENT_ID: '123',
  };
  const wanted = desiredAuth(env, { mailer_autoconfirm: false, password_min_length: 10 });
  assert.equal(wanted.site_url, 'https://app.example.test');
  assert.equal(wanted.uri_allow_list, 'https://app.example.test/**,https://*.example.pages.dev/**');
  assert.equal(wanted.disable_signup, true);
  assert.deepEqual(diffAuth(wanted, { ...wanted, external_discord_secret: 'hidden' }), []);
  assert.deepEqual(diffAuth({ password_min_length: 10, external_discord_secret: 'x' }, { password_min_length: 6 }), [
    'password_min_length: wanted 10, is 6',
  ]);
  assert.throws(() => desiredAuth({ ...env, SITE_URL: 'http://app.example.test' }), /https/);
  assert.throws(() => desiredAuth({ SITE_URL: 'https://a.test' }), /REDIRECT_URLS, DISCORD_CLIENT_ID/);
});
