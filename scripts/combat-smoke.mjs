#!/usr/bin/env node
// P5-4 acceptance: a scripted combat through the combat Edge Function only, against the local stack.
//
//   pnpm db:start                       (the local stack, with the SRD imported: pnpm srd:import)
//   pnpm functions:serve                (in another terminal)
//   node scripts/combat-smoke.mjs
//
// It makes three throwaway accounts (a DM and two players, with random passwords that are never printed), a campaign,
// two characters with Brannoc's sheet and gear, and then runs: create, add 2 characters and 2 SRD monsters, roll
// Initiative, three rounds of attacks and damage, undo, a stale version, a repeated key, and end. Each step checks
// what the players' view shows. Everything it made is deleted at the end. Local stack only.
import { execSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { BRANNOC, BRANNOC_ITEMS } from '../packages/rules-engine/src/fixtures.ts';

const env = Object.fromEntries(
  execSync('pnpm exec supabase status -o env', { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(line => line.includes('='))
    .map(line => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1).replace(/^"|"$/g, '')];
    }),
);
const api = env.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(api ?? '')) {
  console.error(`Refusing to run against ${api}: this script only runs against the local stack.`);
  process.exit(2);
}
const service = {
  apikey: env.SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

async function rest(method, path, body, headers = service) {
  const r = await fetch(`${api}${path}`, {
    method,
    headers: { ...headers, Prefer: 'return=representation' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

let failures = 0;
function check(ok, what) {
  console.log(`${ok ? '  ok ' : '  FAIL'} ${what}`);
  if (!ok) failures++;
}

// ACCOUNTS, CAMPAIGN, CHARACTERS ----------------------------------------------------------------------------------
const run = randomBytes(4).toString('hex');
const people = {};
for (const who of ['dm', 'p1', 'p2']) {
  const email = `combat-smoke-${who}-${run}@test.local`;
  const password = randomBytes(18).toString('base64url');
  const user = await rest('POST', '/auth/v1/admin/users', { email, password, email_confirm: true });
  const r = await fetch(`${api}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`sign in ${who}: ${r.status}`);
  people[who] = { id: user.id, token: (await r.json()).access_token };
}

const campaignId = randomUUID();
await rest('POST', '/rest/v1/campaigns', { id: campaignId, owner_id: people.dm.id, name: `Combat smoke ${run}` });
await rest('POST', '/rest/v1/members', [
  { campaign_id: campaignId, user_id: people.p1.id, role: 'player' },
  { campaign_id: campaignId, user_id: people.p2.id, role: 'player' },
]);

const { name: _n, xp, ...sheet } = BRANNOC;
async function character(owner, name, extra = {}) {
  const [c] = await rest('POST', '/rest/v1/characters', {
    campaign_id: campaignId,
    owner_id: owner,
    name,
    xp,
    level_applied: 5,
    sheet: { ...sheet, ...extra },
  });
  let longsword = null;
  for (const item of BRANNOC_ITEMS) {
    const entityName = await rest('POST', '/rest/v1/rpc/free_entity_name', { c: campaignId, base: item.name });
    const [entity] = await rest('POST', '/rest/v1/entities', {
      campaign_id: campaignId,
      type: 'item',
      name: entityName,
    });
    await rest('POST', '/rest/v1/items', {
      entity_id: entity.id,
      campaign_id: campaignId,
      kind: item.kind,
      definition: item.definition,
      weight: item.weight,
      quantity: item.quantity,
      owner_type: 'character',
      owner_id: c.id,
      equipped: item.kind !== 'gear',
    });
    if (item.id === 'longsword') longsword = entity.id;
  }
  return { id: c.id, longsword };
}
const brannoc = await character(people.p1.id, 'Brannoc');
const sera = await character(people.p2.id, 'Sera', { masteries: ['sap'] });

// THE FUNCTION ----------------------------------------------------------------------------------------------------
const combatId = randomUUID();
let version = 0;
async function call(who, action, body = {}, opts = {}) {
  const r = await fetch(`${api}/functions/v1/combat`, {
    method: 'POST',
    headers: { apikey: env.ANON_KEY, Authorization: `Bearer ${people[who].token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action,
      campaignId,
      combatId,
      version: opts.version ?? version,
      idempotencyKey: opts.key ?? randomUUID(),
      ...body,
    }),
  });
  const json = await r.json();
  if (json.version) version = json.version;
  return { status: r.status, body: json };
}
const rpc = (who, fn) =>
  rest(
    'POST',
    `/rest/v1/rpc/${fn}`,
    { p_combat: combatId },
    {
      apikey: env.ANON_KEY,
      Authorization: `Bearer ${people[who].token}`,
      'Content-Type': 'application/json',
    },
  );

console.log('Setting up');
check((await call('dm', 'create_combat', { name: 'Smoke at the ford' })).status === 200, 'create_combat');
const added = await call('dm', 'add_combatants', {
  combatants: [
    { characterId: brannoc.id, x: 0, y: 0 },
    { characterId: sera.id, x: 0, y: 1 },
    { monsterRef: 'srd:goblin-warrior', x: 1, y: 0 },
    { monsterRef: 'srd:bandit', x: 1, y: 1 },
  ],
});
check(added.status === 200 && added.body.result.added.length === 4, 'add 2 characters and 2 monsters');
check((await call('dm', 'roll_initiative')).status === 200, 'roll Initiative on the server');
check((await call('dm', 'start')).status === 200, 'start');

const dmView = () => rpc('dm', 'get_combat_dm');
const statBlockAttack = c => c.statBlock?.attacks?.find(a => a.attackBonus !== undefined)?.name;

// a stale version and a repeated key
const stale = await call('dm', 'next_turn', {}, { version: version - 1 });
check(stale.status === 409, 'a stale version gets 409');
const fixedKey = randomUUID();
let view = await dmView();
const anyMonster = view.combatants.find(c => c.kind === 'monster');
const once = await call(
  'dm',
  'apply_damage',
  { combatantId: anyMonster.id, amount: 1, type: 'fire' },
  { key: fixedKey },
);
const twice = await call(
  'dm',
  'apply_damage',
  { combatantId: anyMonster.id, amount: 1, type: 'fire' },
  { key: fixedKey },
);
view = await dmView();
check(once.status === 200 && twice.body.replayed === true, 'a repeated key returns the stored result');
check(
  view.combatants.find(c => c.id === anyMonster.id).hp_current === anyMonster.hp_current - 1,
  'and damages only once',
);

console.log('Three rounds');
let undone = false;
for (let guard = 0; guard < 40; guard++) {
  view = await dmView();
  if (view.combat.round > 3) break;
  const cur = view.combatants.find(c => c.id === view.combat.turn_order[view.combat.turn_index]);
  const foes = view.combatants.filter(c => c.side !== cur.side && !c.defeated && !c.removed && c.hp_current > 0);
  const owner = cur.kind === 'character' ? (cur.character_id === brannoc.id ? 'p1' : 'p2') : 'dm';
  if (cur.death_saves?.status === 'dying') {
    const ds = await call(owner, 'death_save');
    check(ds.status === 200, `round ${view.combat.round}: ${cur.name} makes a death save (${ds.body.result?.outcome})`);
  } else if (foes.length && !cur.defeated) {
    const weaponId =
      cur.kind === 'character'
        ? cur.character_id === brannoc.id
          ? brannoc.longsword
          : sera.longsword
        : statBlockAttack(cur);
    const target = foes[0];
    const hit = await call(owner, 'attack', { targetId: target.id, weaponId, bonus: 40, damage: 99 });
    check(
      hit.status === 200,
      `round ${view.combat.round}: ${cur.name} attacks ${target.name}: ${hit.body.result?.hit ? `hit for ${hit.body.result.damage}` : 'miss'}${hit.status !== 200 ? ` (${hit.body.error})` : ''}`,
    );
    if (hit.status === 200 && hit.body.result?.hit && !undone) {
      const before = view.combatants.find(c => c.id === target.id);
      const u = await call('dm', 'undo_last');
      const after = (await dmView()).combatants.find(c => c.id === target.id);
      check(
        u.status === 200 && after.hp_current === before.hp_current,
        `undo_last puts ${target.name}'s hit points back (${after.hp_current})`,
      );
      undone = true;
      const again = await call(owner, 'attack', { targetId: target.id, weaponId });
      check(again.status === 200, `${cur.name} attacks again after the undo`);
    }
  }
  // what the players see
  const pv = await rpc('p1', 'get_combat_view');
  const monsters = pv.combatants.filter(c => c.kind === 'monster');
  check(
    monsters.every(m => !('hp' in m) && !('ac' in m) && m.healthBand),
    'players see monsters as health bands only',
  );
  check(!JSON.stringify(pv).includes('"statBlock"'), 'players see no stat block');
  const next = await call(owner, 'next_turn');
  if (next.status !== 200) {
    check(false, `next_turn: ${next.body.error}`);
    break;
  }
}

view = await dmView();
const mirrored = await rest('GET', `/rest/v1/characters?id=eq.${brannoc.id}&select=sheet`);
const b = view.combatants.find(c => c.character_id === brannoc.id);
check(mirrored[0].sheet.hp.current === b.hp_current, `Brannoc's sheet follows the combat (${b.hp_current} hit points)`);
check((await call('p1', 'end_combat')).status === 403, 'a player cannot end the combat');
check((await call('dm', 'end_combat')).status === 200, 'the DM ends it');
const log = (await dmView()).log;
console.log(
  `The log has ${log.length} entries; the players see ${(await rpc('p2', 'get_combat_view')).log.length} of them.`,
);

// CLEAN UP --------------------------------------------------------------------------------------------------------
try {
  execSync(
    `docker exec supabase_db_dnd-manager-web psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "select set_config('app.campaign_admin', 'on', false); delete from campaigns where id = '${campaignId}'"`,
    { stdio: 'ignore' },
  );
} catch {
  console.log(`(could not delete campaign ${campaignId}; remove it by hand)`);
}
for (const who of Object.values(people)) await rest('DELETE', `/auth/v1/admin/users/${who.id}`);
console.log(failures ? `${failures} checks failed` : 'All checks passed');
process.exit(failures ? 1 : 0);
