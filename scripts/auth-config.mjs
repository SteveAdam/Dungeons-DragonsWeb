// P7-1: the hosted projects' Auth settings, kept as code. supabase/auth/settings.json holds the rules every hosted
// environment shares (email confirmation, password rules, rate limits, which sign-in methods exist); the addresses and
// the Discord app differ per environment and come from that GitHub environment's variables and secrets.
//
//   node scripts/auth-config.mjs apply   # PATCH the project's Auth config (deploy workflow, after approval)
//   node scripts/auth-config.mjs check   # fail if the project differs (verify:config uses checkAuth)
//
// Environment: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, SITE_URL, REDIRECT_URLS (comma separated),
// OPEN_SIGNUPS ("true" or "false"), DISCORD_CLIENT_ID, and for apply DISCORD_CLIENT_SECRET.
// docs/auth-production.md explains every value.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SETTINGS = new URL('../supabase/auth/settings.json', import.meta.url);

export const sharedSettings = () => JSON.parse(readFileSync(SETTINGS, 'utf8'));

/** The Management API's base address. */
export const API = 'https://api.supabase.com';

/** One Management API call; throws with the API's own words on an error. */
export async function api(path, { method = 'GET', body, token = process.env.SUPABASE_ACCESS_TOKEN } = {}) {
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is not set');
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

/** The settings one environment should have: the shared file plus its own addresses and Discord app. */
export function desiredAuth(env, shared = sharedSettings()) {
  const missing = ['SITE_URL', 'REDIRECT_URLS', 'DISCORD_CLIENT_ID'].filter(k => !env[k]);
  if (missing.length) throw new Error(`Missing for the Auth config: ${missing.join(', ')}`);
  if (!['true', 'false'].includes(env.OPEN_SIGNUPS ?? 'true')) throw new Error('OPEN_SIGNUPS must be true or false');
  const site = env.SITE_URL.replace(/\/+$/, '');
  if (!site.startsWith('https://')) throw new Error('SITE_URL must be an https address');
  const redirects = env.REDIRECT_URLS.split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return {
    ...shared,
    site_url: site,
    uri_allow_list: redirects.join(','),
    disable_signup: (env.OPEN_SIGNUPS ?? 'true') === 'false',
    external_discord_enabled: true,
    external_discord_client_id: env.DISCORD_CLIENT_ID,
  };
}

/** The keys whose value on the project is not the wanted one, as "key: wanted → actual". Secrets are never compared. */
export function diffAuth(desired, actual) {
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(desired)
    .filter(k => !k.endsWith('_secret') && !same(desired[k], actual[k]))
    .map(k => `${k}: wanted ${JSON.stringify(desired[k])}, is ${JSON.stringify(actual[k] ?? null)}`);
}

export const getAuth = ref => api(`/v1/projects/${ref}/config/auth`);

async function main(command) {
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!ref) throw new Error('SUPABASE_PROJECT_REF is not set');
  const desired = desiredAuth(process.env);
  if (command === 'apply') {
    if (!process.env.DISCORD_CLIENT_SECRET) throw new Error('DISCORD_CLIENT_SECRET is not set');
    await api(`/v1/projects/${ref}/config/auth`, {
      method: 'PATCH',
      body: { ...desired, external_discord_secret: process.env.DISCORD_CLIENT_SECRET },
    });
  } else if (command !== 'check') {
    throw new Error('usage: node scripts/auth-config.mjs apply|check');
  }
  const differences = diffAuth(desired, await getAuth(ref));
  if (differences.length) {
    console.error(`Auth config of ${ref} differs:\n  ${differences.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Auth config of ${ref} is as written (${Object.keys(desired).length} settings).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch(e => {
    console.error(e.message);
    process.exit(1);
  });
}
