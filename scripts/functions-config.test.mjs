// Every Edge Function folder has its own section in supabase/config.toml with the shared import map. Without one,
// `supabase functions deploy` uploads the function without functions/deno.json and the hosted bundler cannot resolve
// "@supabase/supabase-js" (local `functions serve` finds the file anyway, so only a deploy shows it).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../supabase/', import.meta.url);
const config = readFileSync(new URL('config.toml', root), 'utf8');
const functions = readdirSync(new URL('functions/', root), { withFileTypes: true })
  .filter(d => d.isDirectory() && !d.name.startsWith('_') && existsSync(new URL(`functions/${d.name}/index.ts`, root)))
  .map(d => d.name);

/** The lines of one [functions.<name>] section, up to the next section. */
function section(name) {
  const start = config.indexOf(`[functions.${name}]`);
  if (start < 0) return null;
  const rest = config.slice(start + 1);
  const end = rest.search(/^\[/m);
  return end < 0 ? rest : rest.slice(0, end);
}

test('there are functions to check', () => {
  assert.ok(functions.includes('roll') && functions.includes('combat'), functions.join(', '));
});

for (const name of functions) {
  test(`${name} has a config.toml section with the shared import map and its entrypoint`, () => {
    const body = section(name);
    assert.ok(body, `add [functions.${name}] to supabase/config.toml`);
    assert.match(body, /^import_map = "\.\/functions\/deno\.json"$/m);
    assert.match(body, new RegExp(`^entrypoint = "\\./functions/${name}/index\\.ts"$`, 'm'));
    assert.match(body, /^verify_jwt = (true|false)$/m);
  });
}
