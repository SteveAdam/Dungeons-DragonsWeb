// P4-12, P4-13: one simulated person at the table, shared by load-sim.mjs and the Phase 4 end-to-end test. A simulated
// person is a labelled account without a password, on the local stack only, with an own connection.
import { execSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// supabase-js belongs to the app, so it is found from there
const { createClient } = createRequire(new URL('../apps/web/package.json', import.meta.url))('@supabase/supabase-js');

/** Every simulated account's email starts with this, and ends in @example.test. */
export const LABEL = 'load-sim-';

/** The local stack's address and keys. Throws for anything that is not 127.0.0.1 or localhost. */
export function localEnv() {
  const out = execSync('pnpm exec supabase status -o env', {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const env = Object.fromEntries(
    out
      .split(/\r?\n/)
      .filter(line => line.includes('='))
      .map(line => {
        const i = line.indexOf('=');
        return [line.slice(0, i), line.slice(i + 1).replace(/^"|"$/g, '')];
      }),
  );
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.API_URL ?? '')) {
    throw new Error(`Refusing to simulate people on ${env.API_URL}: only the local stack (pnpm db:start) is allowed.`);
  }
  return env;
}

/** The service role: sets things up and takes them away. Nothing that is measured goes through it. */
export async function admin(env, method, path, body) {
  const r = await fetch(`${env.API_URL}${path}`, {
    method,
    headers: {
      apikey: env.SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

/** Signed here with the local stack's own secret, because sign-ins are limited to 30 in five minutes. */
function tokenFor(env, userId, email) {
  const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
    sub: userId,
    email,
    role: 'authenticated',
    aud: 'authenticated',
    iat: now,
    exp: now + 3600,
  })}`;
  return `${body}.${createHmac('sha256', env.JWT_SECRET).update(body).digest('base64url')}`;
}

/** Makes one account per name. */
export async function createPeople(env, names, tag = '') {
  const people = [];
  for (const [i, name] of names.entries()) {
    const email = `${LABEL}${tag}${i}@example.test`;
    const user = await admin(env, 'POST', '/auth/v1/admin/users', { email, email_confirm: true });
    people.push({ id: user.id, email, name, token: tokenFor(env, user.id, email) });
  }
  return people;
}

async function connect(env, token) {
  const client = createClient(env.API_URL, env.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    accessToken: async () => token,
  });
  await client.realtime.setAuth(token);
  return client;
}

/** Takes a person to the table: the channels the app joins, and their presence. `heard(userId, event, data)`. */
export async function join(env, person, { campaignId, isDm = false, heard }) {
  const client = await connect(env, person.token);
  const topics = [`campaign:${campaignId}`, `user:${campaignId}:${person.id}`];
  if (isDm) topics.push(`dm:${campaignId}`);
  let seen = 0;
  await Promise.all(
    topics.map(
      (topic, i) =>
        new Promise((done, fail) => {
          const channel = client.channel(topic, {
            config: { private: true, ...(i === 0 ? { presence: { key: person.id } } : {}) },
          });
          channel.on('broadcast', { event: '*' }, m => heard(person.id, m.event, m.payload?.data));
          if (i === 0) {
            channel.on('presence', { event: 'sync' }, () => (seen = Object.keys(channel.presenceState()).length));
          }
          channel.subscribe((status, error) => {
            if (status === 'SUBSCRIBED') {
              if (i === 0) {
                void channel.track({
                  userId: person.id,
                  name: person.name,
                  characterId: null,
                  groupId: null,
                  status: 'active',
                  since: new Date().toISOString(),
                });
              }
              done();
            } else if (status !== 'CLOSED') fail(new Error(`${person.name} could not join: ${status} ${error ?? ''}`));
          });
        }),
    ),
  );
  return {
    ...person,
    client,
    /** How many people this one sees at the table. */
    seen: () => seen,
    leave: async () => {
      await client.removeAllChannels();
      await client.realtime.disconnect();
    },
  };
}

/** Whether someone with this token may listen to a topic: 'allowed' or 'refused'. No answer is an error, not a refusal. */
export async function trySubscribe(env, token, topic) {
  const client = await connect(env, token);
  try {
    return await new Promise((done, fail) => {
      client.channel(topic, { config: { private: true } }).subscribe(status => {
        if (status === 'SUBSCRIBED') done('allowed');
        else if (status === 'CHANNEL_ERROR') done('refused');
        else if (status === 'TIMED_OUT') fail(new Error(`no answer for ${topic}`));
      });
    });
  } finally {
    await client.removeAllChannels();
    await client.realtime.disconnect();
  }
}
