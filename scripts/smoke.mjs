// P7-1: the check after every deployment, against the deployed site itself.
//
//   node scripts/smoke.mjs <site url> --supabase <project url> --key <publishable key> [--csp enforce|report-only]
//
// It passes when: the sign-in page loads (and an app route loads the app, so the SPA fallback works); every response
// carries the security headers, with the policy in the expected mode and naming this environment's Supabase project;
// the main script is served with long caching; and Supabase Auth answers its health check. It retries for a minute,
// since a new Pages deployment can take a moment to answer on its address.
import { fileURLToPath } from 'node:url';

/** What is wrong with one response's headers (a Headers object), in words. Empty when all is well. */
export function checkHeaders(headers, { supabaseUrl, csp = 'enforce' }) {
  const problems = [];
  const name = csp === 'enforce' ? 'content-security-policy' : 'content-security-policy-report-only';
  const other = csp === 'enforce' ? 'content-security-policy-report-only' : 'content-security-policy';
  const policy = headers.get(name) ?? '';
  if (!policy) problems.push(`no ${name} header`);
  if (headers.get(other)) problems.push(`${other} is set too; this environment should be ${csp}`);
  for (const part of ["frame-ancestors 'none'", "object-src 'none'", `connect-src 'self' ${supabaseUrl}`]) {
    if (policy && !policy.includes(part)) problems.push(`the policy lacks ${part}`);
  }
  if (/script-src[^;]*('unsafe-inline'|'unsafe-eval')/.test(policy))
    problems.push('the policy allows inline or eval scripts');
  const expect = {
    'strict-transport-security': /max-age=\d{7,}/,
    'x-content-type-options': /^nosniff$/,
    'referrer-policy': /^strict-origin-when-cross-origin$/,
    'permissions-policy': /camera=\(\), microphone=\(\), geolocation=\(\)/,
    'x-frame-options': /^DENY$/,
  };
  for (const [h, re] of Object.entries(expect)) {
    if (!re.test(headers.get(h) ?? '')) problems.push(`${h} is ${JSON.stringify(headers.get(h))}`);
  }
  return problems;
}

const sleep = ms => new Promise(ok => setTimeout(ok, ms));

async function fetchRetry(url, init, tries = 12) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, init);
      if (r.ok || i >= tries - 1) return r;
    } catch (e) {
      if (i >= tries - 1) throw e;
    }
    await sleep(5000);
  }
}

export async function smoke({ site, supabaseUrl, key, csp }) {
  const problems = [];
  const base = site.replace(/\/+$/, '');
  for (const path of ['/login', '/campaigns']) {
    const r = await fetchRetry(`${base}${path}`);
    const html = await r.text();
    if (r.status !== 200 || !html.includes('id="root"')) problems.push(`${path}: ${r.status}, no app page`);
    problems.push(...checkHeaders(r.headers, { supabaseUrl, csp }).map(p => `${path}: ${p}`));
    if (path === '/login') {
      const script = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
      if (!script) problems.push('/login: no module script');
      else {
        const s = await fetchRetry(`${base}${script}`);
        if (s.status !== 200) problems.push(`${script}: ${s.status}`);
        if (!/immutable/.test(s.headers.get('cache-control') ?? ''))
          problems.push(`${script}: not cached as immutable`);
        problems.push(...checkHeaders(s.headers, { supabaseUrl, csp }).map(p => `${script}: ${p}`));
      }
    }
  }
  const health = await fetchRetry(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: key } });
  if (health.status !== 200)
    problems.push(`Supabase Auth health: ${health.status} ${(await health.text()).slice(0, 200)}`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = name => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const site = args[0];
  const supabaseUrl = flag('supabase')?.replace(/\/+$/, '');
  const key = flag('key');
  const csp = flag('csp') ?? 'enforce';
  if (!site || !supabaseUrl || !key || !['enforce', 'report-only'].includes(csp)) {
    console.error(
      'usage: node scripts/smoke.mjs <site url> --supabase <url> --key <publishable key> [--csp enforce|report-only]',
    );
    process.exit(2);
  }
  const problems = await smoke({ site, supabaseUrl, key, csp });
  if (problems.length) {
    console.error(`Smoke test of ${site} failed:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Smoke test of ${site} passed: pages, headers (${csp}), assets and Supabase Auth health.`);
}
