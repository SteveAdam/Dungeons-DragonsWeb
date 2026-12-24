// P2-2: tests for the roll function, with the database replaced by an in-memory stand-in.
//   pnpm test:functions
import assert from 'node:assert/strict';
import { BRANNOC, BRANNOC_ITEMS, successChance, type Injury } from '../_shared/rules-engine/index.ts';
import {
  handle,
  type CharacterRecord,
  type CheckRequestRecord,
  type RollForRequestArgs,
  type EffectRow,
  type ItemRow,
  type RollD20Args,
  type RollDeps,
  type TravelRouteRecord,
  type WeatherContext,
  type WeatherDayRecord,
} from './handler.ts';

const CAMPAIGN = '00000000-0000-4000-8000-000000000001';
const BRANNOC_ID = '00000000-0000-4000-8000-0000000000b1';
const SERA_ID = '00000000-0000-4000-8000-0000000000b2';
const GROUP_ID = '00000000-0000-4000-8000-0000000000a1';
const USERS = { 'token-dm': 'dm', 'token-player': 'player', 'token-sera': 'sera', 'token-outsider': 'outsider' };

const { name: _name, xp: _xp, ...brannocSheet } = BRANNOC;
// another player's character in the same campaign
const SERA: CharacterRecord = {
  id: SERA_ID,
  campaignId: CAMPAIGN,
  ownerId: 'sera',
  name: 'Sera',
  sheet: brannocSheet,
  xp: 900,
  levelApplied: 3,
  conditions: [],
  exhaustion: 0,
};

function world(
  over: {
    brannoc?: Partial<CharacterRecord>;
    effects?: EffectRow[];
    items?: ItemRow[];
    /** P4-10: what the campaign's members who are not the DM are, and whether item requirements count. */
    role?: 'player' | 'spectator';
    itemRequirements?: boolean;
    rollError?: { code: string; message: string };
    /** P3-3: what search_region or move_group answers. */
    rpcResult?: { data: unknown; error: { code?: string; message: string } | null };
    weather?: WeatherContext;
    weatherRow?: WeatherDayRecord | null;
    /** P4-6: the check requests there are, and what roll_for_request answers. */
    requests?: CheckRequestRecord[];
    answerError?: { code: string; message: string };
    /** P6-8: the character's active injuries. */
    injuries?: Injury[];
    /** P6-9: the travel route there is. */
    route?: TravelRouteRecord | null;
    /** P6-10: the d6s a hazard rolls, in order. */
    d6?: number[];
    /** P6-11: other dice the server rolls, by number of sides, in order. */
    dice?: Record<number, number[]>;
    /** P6-11: what each rpc answers, by name (rpcResult answers the others). */
    rpcByName?: Record<string, { data: unknown; error: { code?: string; message: string } | null }>;
  } = {},
) {
  const calls: RollD20Args[] = [];
  const answers: RollForRequestArgs[] = [];
  const recorded: Record<string, unknown>[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const d6 = [...(over.d6 ?? [])];
  const characters: Record<string, CharacterRecord> = {
    [BRANNOC_ID]: {
      id: BRANNOC_ID,
      campaignId: CAMPAIGN,
      ownerId: 'player',
      name: 'Brannoc',
      sheet: brannocSheet,
      xp: 6900,
      levelApplied: 5,
      conditions: [],
      exhaustion: 0,
      ...over.brannoc,
    },
    [SERA_ID]: { ...SERA },
  };
  const deps: RollDeps = {
    userFromToken: token => Promise.resolve(USERS[token as keyof typeof USERS] ?? null),
    roleIn: (_c, user) => Promise.resolve(user === 'dm' ? 'dm' : user === 'outsider' ? null : (over.role ?? 'player')),
    loadCharacter: id => Promise.resolve(characters[id] ?? null),
    loadEffects: () => Promise.resolve(over.effects ?? []),
    loadItems: () => Promise.resolve(over.items ?? GEAR),
    gameSeconds: () => Promise.resolve(0),
    itemRequirements: () => Promise.resolve(over.itemRequirements ?? true),
    loadInjuries: () => Promise.resolve(over.injuries ?? []),
    loadWeatherContext: () =>
      Promise.resolve(over.weather ?? { position: null, maps: {}, zonesByMap: {}, links: {}, calendar: null }),
    weatherDay: () => Promise.resolve(over.weatherRow ?? null),
    recordWeatherDay: (zoneId, day, weather) => {
      recorded.push({ zoneId, day, ...weather });
      return Promise.resolve();
    },
    loadRoute: id => Promise.resolve(id === ROUTE_ID ? (over.route ?? null) : null),
    loadGroup: id =>
      Promise.resolve(id === GROUP_ID ? { campaignId: CAMPAIGN, characterIds: [BRANNOC_ID, SERA_ID] } : null),
    rpc: (name, args) => {
      rpcCalls.push({ name, args });
      if (over.rpcByName?.[name]) return Promise.resolve(over.rpcByName[name]);
      return Promise.resolve(
        over.rpcResult ?? { data: name === 'move_group' ? ['Mossy shrine'] : { roll: {}, found: [] }, error: null },
      );
    },
    randomInt: sides => {
      const queued = over.dice?.[sides];
      if (queued?.length) return queued.shift()!;
      if (sides !== 6 || d6.length === 0) throw new Error(`unexpected d${sides}`);
      return d6.shift()!;
    },
    loadRequest: id => Promise.resolve(over.requests?.find(r => r.id === id) ?? null),
    rollForRequest: args => {
      answers.push(args);
      if (over.answerError) return Promise.resolve({ data: null, error: over.answerError });
      const kept = 10;
      return Promise.resolve({
        data: { bonus: args.p_bonus, mode: args.p_mode, kept, total: kept + args.p_bonus, label: args.p_label },
        error: null,
      });
    },
    rollD20: args => {
      calls.push(args);
      if (over.rollError) return Promise.resolve({ data: null, error: over.rollError });
      // what roll_d20 stores: exactly the bonus it was given, with a fixed die
      const kept = 10;
      return Promise.resolve({
        data: {
          bonus: args.p_bonus,
          bonus_breakdown: args.p_breakdown,
          mode: args.p_mode,
          kept,
          total: kept + args.p_bonus,
        },
        error: null,
      });
    },
  };
  return { deps, calls, rpcCalls, recorded, answers };
}

// Brannoc's gear as items (P2-7), all equipped, as the database stores them
const GEAR: ItemRow[] = BRANNOC_ITEMS.map(i => ({ ...i, equipped: i.kind !== 'gear' }));

const athletics = { campaignId: CAMPAIGN, characterId: BRANNOC_ID, kind: 'check', key: 'athletics', target: 14 };

async function call(deps: RollDeps, token: string | null, body: unknown) {
  const res = await handle(
    new Request('http://localhost/roll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
    deps,
  );
  return { status: res.status, body: await res.json() };
}

Deno.test(
  'authorised: the owner previews Brannoc’s Athletics (+6) against DC 14 with the engine’s own odds',
  async () => {
    const { deps } = world();
    const { status, body } = await call(deps, 'token-player', { action: 'preview', ...athletics });
    assert.equal(status, 200);
    assert.equal(body.bonus, 6);
    assert.deepEqual(body.bonusBreakdown, [
      { label: 'Strength', value: 3 },
      { label: 'Proficiency', value: 3 },
    ]);
    assert.equal(body.mode, 'normal');
    assert.equal(body.chance, successChance({ kind: 'check', bonus: 6, target: 14, mode: 'normal' }).final);
    assert.equal(body.chance, 0.65);
    assert.equal(body.label, 'Athletics check');
  },
);

Deno.test(
  'pending levels do not count: 14000 XP (level 6) on a sheet built to level 5 keeps proficiency +3; level 9 applied gives +4',
  async () => {
    const { deps } = world({ brannoc: { xp: 14000, levelApplied: 5 } });
    const { body } = await call(deps, 'token-player', { action: 'preview', ...athletics });
    assert.equal(body.bonus, 6);
    const levelled = world({ brannoc: { xp: 48000, levelApplied: 9 } });
    assert.equal((await call(levelled.deps, 'token-player', { action: 'preview', ...athletics })).body.bonus, 7);
  },
);

Deno.test('client bonus ignored: a forged bonus and breakdown do not change the stored roll', async () => {
  const { deps, calls } = world();
  const { status, body } = await call(deps, 'token-player', {
    action: 'roll',
    ...athletics,
    bonus: 30,
    bonusBreakdown: [{ label: 'Trust me', value: 30 }],
    label: 'Forged',
  });
  assert.equal(status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p_bonus, 6);
  assert.deepEqual(calls[0].p_breakdown, [
    { label: 'Strength', value: 3 },
    { label: 'Proficiency', value: 3 },
  ]);
  assert.equal(calls[0].p_label, 'Athletics check');
  assert.equal(calls[0].p_actor, 'player');
  assert.equal(body.bonus, 6);
  assert.equal(body.total, 16);
});

Deno.test('player mode claim ignored: advantage asked for by a player is not given', async () => {
  const { deps, calls } = world();
  const claim = { mode: 'advantage', advantage: ['I have the high ground'] };
  const preview = await call(deps, 'token-player', { action: 'preview', ...athletics, ...claim });
  assert.equal(preview.body.mode, 'normal');
  assert.deepEqual(preview.body.reasons, []);
  await call(deps, 'token-player', { action: 'roll', ...athletics, ...claim });
  assert.equal(calls[0].p_mode, 'normal');
});

Deno.test('DM mode override: the DM may set the mode, and the roll uses it', async () => {
  const { deps, calls } = world();
  const preview = await call(deps, 'token-dm', { action: 'preview', ...athletics, mode: 'advantage' });
  assert.equal(preview.body.mode, 'advantage');
  assert.deepEqual(preview.body.reasons, [{ text: 'Set by the DM', kind: 'advantage', cancelled: false }]);
  assert.equal(preview.body.chance, successChance({ kind: 'check', bonus: 6, target: 14, mode: 'advantage' }).final);
  await call(deps, 'token-dm', { action: 'roll', ...athletics, mode: 'advantage', hidden: true });
  assert.equal(calls[0].p_mode, 'advantage');
  assert.equal(calls[0].p_hidden, true);
  assert.equal(calls[0].p_actor, 'dm');
  assert.equal(calls[0].p_bonus, 6, 'the DM sets the mode, not the bonus');
});

Deno.test('unauthorised: a player cannot preview or roll for another player’s character', async () => {
  const { deps, calls } = world();
  for (const action of ['preview', 'roll']) {
    const { status, body } = await call(deps, 'token-sera', { action, ...athletics });
    assert.equal(status, 403);
    assert.equal(body.error, 'You can only roll for your own character');
  }
  assert.equal(calls.length, 0);
});

Deno.test('unauthorised: no token, a bad token, or a stranger to the campaign', async () => {
  const { deps, calls } = world();
  assert.equal((await call(deps, null, { action: 'roll', ...athletics })).status, 401);
  assert.equal((await call(deps, 'forged', { action: 'roll', ...athletics })).status, 401);
  const outsider = await call(deps, 'token-outsider', { action: 'roll', ...athletics });
  assert.equal(outsider.status, 403);
  assert.equal(outsider.body.error, 'Only members of this campaign can roll here');
  assert.equal(calls.length, 0);
});

Deno.test('P4-10: a spectator sees the odds of their own character and rolls nothing', async () => {
  const { deps, calls } = world({ role: 'spectator' });
  assert.equal((await call(deps, 'token-player', { action: 'preview', ...athletics })).status, 200);
  const roll = await call(deps, 'token-player', { action: 'roll', ...athletics });
  assert.deepEqual(roll, { status: 403, body: { error: 'Spectators cannot roll' } });
  const search = await call(deps, 'token-player', { action: 'search', campaignId: CAMPAIGN, characterId: BRANNOC_ID });
  assert.equal(search.status, 403);
  assert.equal(calls.length, 0);
});

Deno.test('a player cannot make a hidden roll', async () => {
  const { deps, calls } = world();
  const { status } = await call(deps, 'token-player', { action: 'roll', ...athletics, hidden: true });
  assert.equal(status, 403);
  assert.equal(calls.length, 0);
});

Deno.test('conditions come from the database: a poisoned character rolls checks with disadvantage', async () => {
  const { deps } = world({ brannoc: { conditions: ['poisoned'] } });
  const { body } = await call(deps, 'token-player', { action: 'preview', ...athletics });
  assert.equal(body.mode, 'disadvantage');
  assert.equal(body.reasons[0].text, 'Poisoned: disadvantage on ability checks');
});

Deno.test('exhaustion is part of the bonus, and shows in the breakdown', async () => {
  const { deps, calls } = world({ brannoc: { exhaustion: 2 } });
  const { body } = await call(deps, 'token-player', { action: 'preview', ...athletics });
  assert.equal(body.bonus, 2);
  assert.deepEqual(body.bonusBreakdown.at(-1), { label: 'Exhaustion 2', value: -4 });
  await call(deps, 'token-player', { action: 'roll', ...athletics });
  assert.equal(calls[0].p_bonus, 2);
});

Deno.test('effects count, on the game clock: the potion unlocks the greatsword until game time passes it', async () => {
  const potion: EffectRow = {
    id: 'potion',
    name: 'Potion of Hill Giant Strength',
    source: 'Potion',
    stat: 'str',
    mode: 'set_at_least',
    value: 21,
    duration: { kind: 'until', atSeconds: 3600 },
    concentration: false,
  };
  const sword = { ...athletics, kind: 'attack', key: 'greatsword-drowned', target: 15 };
  const locked = await call(world().deps, 'token-player', { action: 'preview', ...sword });
  assert.equal(locked.status, 409);
  assert.match(locked.body.error, /Strength 17 needed, you have 16/);
  const { body } = await call(world({ effects: [potion] }).deps, 'token-player', { action: 'preview', ...sword });
  // Strength 21 (+5), proficiency +3, magic +1
  assert.equal(body.bonus, 9);
  assert.equal(body.critChance, 0.05);
});

Deno.test('saves and plain ability checks', async () => {
  const { deps } = world();
  const save = await call(deps, 'token-player', { action: 'preview', ...athletics, kind: 'save', key: 'con' });
  assert.equal(save.body.label, 'Constitution save');
  assert.equal(save.body.bonus, 5);
  const check = await call(deps, 'token-player', { action: 'preview', ...athletics, key: 'int' });
  assert.equal(check.body.label, 'Intelligence check');
  assert.equal(check.body.bonus, -1);
  const nope = await call(deps, 'token-player', { action: 'preview', ...athletics, kind: 'save', key: 'athletics' });
  assert.equal(nope.status, 400);
});

Deno.test('the rate limit comes back as 429', async () => {
  const { deps } = world({ rollError: { code: 'PT429', message: 'Too many rolls in the last minute.' } });
  const { status, body } = await call(deps, 'token-player', { action: 'roll', ...athletics });
  assert.equal(status, 429);
  assert.equal(body.error, 'Too many rolls in the last minute.');
});

Deno.test('bad requests are refused before anything is read', async () => {
  const { deps, calls } = world();
  assert.equal((await call(deps, 'token-player', { ...athletics, action: 'steal' })).status, 400);
  assert.equal((await call(deps, 'token-player', { action: 'roll', ...athletics, target: 'easy' })).status, 400);
  assert.equal((await call(deps, 'token-player', { action: 'roll', ...athletics, characterId: 'x' })).status, 400);
  assert.equal(calls.length, 0);
});

Deno.test('a damaged sheet is refused, not guessed at', async () => {
  const { deps } = world({ brannoc: { sheet: { className: 'Fighter' } } });
  const { status } = await call(deps, 'token-player', { action: 'preview', ...athletics });
  assert.equal(status, 422);
});

Deno.test('the browser’s CORS preflight is answered', async () => {
  const res = await handle(new Request('http://localhost/roll', { method: 'OPTIONS' }), world().deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  await res.body?.cancel();
});

Deno.test('attacks come from equipped items (P2-7): a weapon left in the pack cannot be rolled', async () => {
  const sword = { ...athletics, kind: 'attack', key: 'longsword', target: 15 };
  const wielded = await call(world().deps, 'token-player', { action: 'preview', ...sword });
  // Strength +3, proficiency +3, magic +1
  assert.equal(wielded.body.bonus, 7);
  const packed = GEAR.map(i => (i.id === 'longsword' ? { ...i, equipped: false } : i));
  const { status } = await call(world({ items: packed }).deps, 'token-player', { action: 'preview', ...sword });
  assert.equal(status, 404);
});

Deno.test('a damaged item is set aside, not allowed to stop every roll', async () => {
  const broken: ItemRow = { ...GEAR[0], id: 'broken', definition: { weapon: { damage: 'lots' } }, kind: 'magic' };
  const { status, body } = await call(world({ items: [...GEAR, broken] }).deps, 'token-player', {
    action: 'preview',
    ...athletics,
  });
  assert.equal(status, 200);
  assert.equal(body.bonus, 6);
});

Deno.test('spell attacks (P2-11): the spell attack bonus, for a cantrip or prepared spell only', async () => {
  // Brannoc as a caster with Intelligence 9 (−1) and proficiency +3: spell attack +2
  const caster = {
    brannoc: {
      sheet: { ...brannocSheet, spellcastingAbility: 'int', spells: { cantrips: ['Fire Bolt'], prepared: ['Shield'] } },
    },
  };
  const bolt = { ...athletics, kind: 'attack', key: 'spell:Fire Bolt', target: 13 };
  const { status, body } = await call(world(caster).deps, 'token-player', { action: 'preview', ...bolt });
  assert.equal(status, 200);
  assert.equal(body.bonus, 2);
  assert.equal(body.label, 'Fire Bolt (spell attack)');
  assert.deepEqual(body.bonusBreakdown, [
    { label: 'Intelligence', value: -1 },
    { label: 'Proficiency', value: 3 },
  ]);
  const unknown = await call(world(caster).deps, 'token-player', {
    action: 'preview',
    ...bolt,
    key: 'spell:Disintegrate',
  });
  assert.equal(unknown.status, 404);
  const fighter = await call(world().deps, 'token-player', { action: 'preview', ...bolt });
  assert.equal(fighter.status, 404);
});

// P3-3: searching a region and moving a group -----------------------------------------------------------------

const search = { action: 'search', campaignId: CAMPAIGN, characterId: BRANNOC_ID };
const perceptionBonus = async (deps: RollDeps) =>
  (await call(deps, 'token-player', { action: 'preview', ...athletics, key: 'perception' })).body.bonus as number;

Deno.test(
  'search: the server rolls with its own Perception bonus and every skill bonus, whatever the body says',
  async () => {
    const found = { roll: { kept: 18, total: 21 }, found: [{ name: 'Mossy shrine', kind: 'find' }] };
    const { deps, rpcCalls } = world({ rpcResult: { data: found, error: null } });
    const bonus = await perceptionBonus(deps);
    const { status, body } = await call(deps, 'token-player', { ...search, bonus: 30, p_bonuses: { perception: 30 } });
    assert.equal(status, 200);
    assert.deepEqual(body, found);
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].name, 'search_region');
    assert.equal(rpcCalls[0].args.p_actor, 'player');
    assert.equal(rpcCalls[0].args.p_bonus, bonus);
    assert.equal((rpcCalls[0].args.p_bonuses as Record<string, number>).perception, bonus);
    assert.equal(Object.keys(rpcCalls[0].args.p_bonuses as object).length, 18);
  },
);

Deno.test('search: nothing new comes back as an empty list', async () => {
  const { deps } = world({ rpcResult: { data: { roll: { kept: 2 }, found: [] }, error: null } });
  const { status, body } = await call(deps, 'token-player', search);
  assert.equal(status, 200);
  assert.deepEqual(body.found, []);
});

Deno.test('search: a second search within the cooldown is refused with 429', async () => {
  const { deps } = world({
    rpcResult: { data: null, error: { code: 'PT429', message: 'You searched here in the last 10 minutes.' } },
  });
  const { status, body } = await call(deps, 'token-player', search);
  assert.equal(status, 429);
  assert.match(body.error, /searched here/);
});

Deno.test('search: only with your own character', async () => {
  const { deps, rpcCalls } = world();
  const { status } = await call(deps, 'token-sera', search);
  assert.equal(status, 403);
  assert.equal(rpcCalls.length, 0);
});

Deno.test('move-group: DM only; the best passive score of the members goes to move_group', async () => {
  const { deps, rpcCalls } = world({ brannoc: { exhaustion: 2 } });
  const move = { action: 'move-group', campaignId: CAMPAIGN, groupId: GROUP_ID, mapId: null, regionId: null };
  assert.equal((await call(deps, 'token-player', move)).status, 403);
  assert.equal(rpcCalls.length, 0);

  const { status, body } = await call(deps, 'token-dm', move);
  assert.equal(status, 200);
  assert.deepEqual(body.revealed, ['Mossy shrine']);
  const passives = rpcCalls[0].args.p_passives as Record<string, number>;
  // Exhaustion lowers d20 tests, not passive scores: 10 + the Perception bonus without it
  const { deps: rested } = world();
  assert.equal(passives.perception, 10 + (await perceptionBonus(rested)));
  assert.equal(rpcCalls[0].args.p_actor, 'dm');
});

Deno.test('move-group: a group from another campaign is not found', async () => {
  const { deps } = world();
  const move = { action: 'move-group', campaignId: CAMPAIGN, groupId: SERA_ID, mapId: null, regionId: null };
  assert.equal((await call(deps, 'token-dm', move)).status, 404);
});

// P3-8: today's weather where the group is ----------------------------------------------------------------------

const weatherHere = { action: 'weather-here', campaignId: CAMPAIGN, characterId: BRANNOC_ID };
const FOREST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const inTown: WeatherContext = {
  position: { mapId: 'town', point: null },
  maps: {
    world: { id: 'world', parentPinId: null, parentRegionId: null, parentMapId: null },
    town: { id: 'town', parentPinId: 'pin', parentRegionId: null, parentMapId: 'world' },
  },
  zonesByMap: {
    world: [{ id: FOREST, x: 10, y: 10, radius: 50, climate: 'boreal', createdAt: '2026-01-01' }],
  },
  links: { pin: { x: 12, y: 12 } },
  calendar: null,
};

Deno.test('weather-here: a player gets the inherited weather, and the day goes into the history', async () => {
  const { deps, recorded } = world({ weather: inTown });
  const { status, body } = await call(deps, 'token-player', weatherHere);
  assert.equal(status, 200);
  assert.equal(body.weather.zoneId, FOREST);
  assert.equal(body.weather.day, 1);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].zoneId, FOREST);
  assert.equal(recorded[0].condition, body.weather.condition);
});

Deno.test('weather-here: a DM looking does not write history', async () => {
  const { deps, recorded } = world({ weather: inTown });
  const { status } = await call(deps, 'token-dm', weatherHere);
  assert.equal(status, 200);
  assert.equal(recorded.length, 0);
});

Deno.test('weather-here: an override wins, and is not written again', async () => {
  const row = { condition: 'storm', temperature: 'cold', wind: 'gale', overridden: true, note: 'The sky breaks' };
  const { deps, recorded } = world({ weather: inTown, weatherRow: row });
  const { body } = await call(deps, 'token-player', weatherHere);
  assert.equal(body.weather.condition, 'storm');
  assert.equal(body.weather.overridden, true);
  assert.equal(body.weather.note, 'The sky breaks');
  assert.equal(recorded.length, 0);
});

Deno.test('weather-here: a group nowhere has no weather', async () => {
  const { deps } = world();
  const { status, body } = await call(deps, 'token-player', weatherHere);
  assert.equal(status, 200);
  assert.equal(body.weather, null);
});

Deno.test('weather-here: another player cannot ask about my character', async () => {
  const { deps } = world({ weather: inTown, brannoc: { ownerId: 'someone-else' } });
  const { status } = await call(deps, 'token-player', weatherHere);
  assert.equal(status, 403);
});

// P4-6: checks the DM offers through the dialogue tool
const REQUEST_ID = '00000000-0000-4000-8000-0000000000c1';
const persuasion = (over: Partial<CheckRequestRecord> = {}): CheckRequestRecord => ({
  id: REQUEST_ID,
  campaignId: CAMPAIGN,
  characterIds: [BRANNOC_ID],
  key: 'persuasion',
  kind: 'check',
  dc: 13,
  mode: 'normal',
  reason: null,
  showOdds: true,
  status: 'open',
  ...over,
});
const answer = { campaignId: CAMPAIGN, characterId: BRANNOC_ID, requestId: REQUEST_ID };

Deno.test('requested check: the preview uses the request’s skill and DC (Persuasion +0 at DC 13 is 40%)', async () => {
  const { deps } = world({ requests: [persuasion()] });
  const { status, body } = await call(deps, 'token-player', { action: 'preview', ...answer });
  assert.equal(status, 200);
  assert.equal(body.label, 'Persuasion check');
  assert.equal(body.bonus, 0);
  assert.equal(body.chance, 0.4);
});

Deno.test('requested check: a client-sent DC, skill, kind or mode is ignored', async () => {
  const { deps, answers, calls } = world({ requests: [persuasion()] });
  const forged = { ...answer, kind: 'attack', key: 'athletics', target: 2, mode: 'advantage', bonus: 30 };
  const preview = await call(deps, 'token-dm', { action: 'preview', ...forged });
  assert.equal(preview.body.label, 'Persuasion check');
  assert.equal(preview.body.mode, 'normal');
  assert.equal(preview.body.chance, 0.4);
  const { status, body } = await call(deps, 'token-player', { action: 'roll', ...forged });
  assert.equal(status, 200);
  assert.equal(body.label, 'Persuasion check');
  assert.equal(answers.length, 1);
  assert.deepEqual(
    { label: answers[0].p_label, bonus: answers[0].p_bonus, mode: answers[0].p_mode, request: answers[0].p_request },
    { label: 'Persuasion check', bonus: 0, mode: 'normal', request: REQUEST_ID },
  );
  // the answer goes through roll_for_request (one per character), never straight to roll_d20
  assert.equal(calls.length, 0);
});

Deno.test('requested check: the mode and its reason come from the request', async () => {
  const { deps } = world({ requests: [persuasion({ mode: 'advantage', reason: 'She likes you' })] });
  const { body } = await call(deps, 'token-player', { action: 'preview', ...answer, mode: 'disadvantage' });
  assert.equal(body.mode, 'advantage');
  assert.deepEqual(body.reasons, [{ text: 'She likes you', kind: 'advantage', cancelled: false }]);
});

Deno.test(
  'requested check: with the odds hidden a player’s preview has no chance (the bonus still shows)',
  async () => {
    const { deps } = world({ requests: [persuasion({ showOdds: false })] });
    const player = await call(deps, 'token-player', { action: 'preview', ...answer });
    assert.equal(player.body.chance, null);
    assert.equal(player.body.bonus, 0);
    const dm = await call(deps, 'token-dm', { action: 'preview', ...answer });
    assert.equal(dm.body.chance, 0.4);
  },
);

Deno.test('requested check: one answer per character (the database refuses a second)', async () => {
  const { deps } = world({
    requests: [persuasion()],
    answerError: { code: '23505', message: 'That character has already answered this check' },
  });
  const { status, body } = await call(deps, 'token-player', { action: 'roll', ...answer });
  assert.equal(status, 409);
  assert.equal(body.error, 'That character has already answered this check');
});

Deno.test('requested check: not offered to this character, closed, or from another campaign', async () => {
  const { deps } = world({
    requests: [
      persuasion({ characterIds: [SERA_ID] }),
      persuasion({ id: '00000000-0000-4000-8000-0000000000c2', status: 'closed' }),
      persuasion({ id: '00000000-0000-4000-8000-0000000000c3', campaignId: '00000000-0000-4000-8000-000000000009' }),
    ],
  });
  assert.equal((await call(deps, 'token-player', { action: 'roll', ...answer })).status, 403);
  const closed = { ...answer, requestId: '00000000-0000-4000-8000-0000000000c2' };
  assert.equal((await call(deps, 'token-player', { action: 'roll', ...closed })).status, 409);
  const elsewhere = { ...answer, requestId: '00000000-0000-4000-8000-0000000000c3' };
  assert.equal((await call(deps, 'token-player', { action: 'roll', ...elsewhere })).status, 404);
  // and a player still rolls only for their own character
  const { deps: d2 } = world({ requests: [persuasion({ characterIds: [SERA_ID] })] });
  const sera = { ...answer, characterId: SERA_ID };
  assert.equal((await call(d2, 'token-player', { action: 'roll', ...sera })).status, 403);
});

Deno.test('requested check: a malformed request id is refused', async () => {
  const { deps } = world({ requests: [persuasion()] });
  const { status } = await call(deps, 'token-player', { action: 'roll', ...answer, requestId: 'not-an-id' });
  assert.equal(status, 400);
});

// P6-8: a made-up "Lost left arm" on Brannoc
const LOST_ARM: Injury = {
  id: 'inj-1',
  characterId: BRANNOC_ID,
  name: 'Lost left arm',
  bodyPart: 'Arm',
  status: 'active',
  cures: [],
  consequences: [
    { kind: 'lock_items', tags: ['two_handed', 'shield'] },
    { kind: 'disadvantage', on: 'check', skill: 'athletics' },
  ],
};

Deno.test('injuries: a lost arm gives Athletics disadvantage in the odds, with the injury as the reason', async () => {
  const { deps } = world({ injuries: [LOST_ARM] });
  const { status, body } = await call(deps, 'token-player', { action: 'preview', ...athletics });
  assert.equal(status, 200);
  assert.equal(body.mode, 'disadvantage');
  assert.deepEqual(body.reasons, [{ text: 'Lost left arm', kind: 'disadvantage', cancelled: false }]);
  assert.equal(body.chance, successChance({ kind: 'check', bonus: 6, target: 14, mode: 'disadvantage' }).final);
  const str = await call(deps, 'token-player', { action: 'preview', ...athletics, key: 'str' });
  assert.equal(str.body.mode, 'normal');
});

Deno.test('injuries: the two-handed greatsword is locked by a lost arm; the versatile longsword is not', async () => {
  const { deps, calls } = world({ injuries: [LOST_ARM] });
  const sword = await call(deps, 'token-player', {
    action: 'roll',
    ...athletics,
    kind: 'attack',
    key: 'greatsword-drowned',
    target: 15,
  });
  assert.equal(sword.status, 409);
  assert.match(sword.body.error, /Lost left arm/);
  assert.equal(calls.length, 0);
  const longsword = await call(deps, 'token-player', {
    action: 'preview',
    ...athletics,
    kind: 'attack',
    key: 'longsword',
    target: 15,
  });
  assert.equal(longsword.status, 200);
});

Deno.test('injuries: a save the injury does not name keeps its normal odds', async () => {
  const { deps } = world({ injuries: [LOST_ARM] });
  const save = await call(deps, 'token-player', { action: 'preview', ...athletics, kind: 'save', key: 'str' });
  assert.equal(save.body.mode, 'normal');
});

// P6-9: a travel day ----------------------------------------------------------------------------------------------

const ROUTE_ID = '00000000-0000-4000-8000-0000000000c1';
const FIELDS_ID = '00000000-0000-4000-8000-0000000000d1';
const MARSH_ID = '00000000-0000-4000-8000-0000000000d2';
// made-up map, 0.1 mile a pixel: 30 miles of fields, 10 open miles, 30 miles of marsh
const ROUTE: TravelRouteRecord = {
  campaignId: CAMPAIGN,
  mapId: 'vale',
  groupId: GROUP_ID,
  name: 'To the marsh',
  points: [
    { x: 0, y: 0 },
    { x: 700, y: 0 },
  ],
  pace: 'fast',
  hoursPerDay: 8,
  dayIndex: 1,
  status: 'active',
  milesPerPx: 0.1,
  regions: [
    { id: FIELDS_ID, name: 'Barley Fields', cx: 150, cy: 0, radius: 150, terrain: 'grassland' },
    { id: MARSH_ID, name: 'Grey Marsh', cx: 550, cy: 0, radius: 150, terrain: 'swamp' },
  ],
};
const travel = (clock?: string) => ({ action: 'travel-day', campaignId: CAMPAIGN, routeId: ROUTE_ID, clock });

Deno.test('travel-day: the DM advances the day the engine plans, with the clock moved a whole day', async () => {
  const { deps, rpcCalls } = world({
    route: ROUTE,
    rpcResult: {
      data: { dayIndex: 1, arrived: false, encounters: [{ regionName: 'Grey Marsh' }], revealed: [] },
      error: null,
    },
  });
  assert.equal((await call(deps, 'token-player', travel())).status, 403);
  assert.equal(rpcCalls.length, 0);

  const { status, body } = await call(deps, 'token-dm', travel());
  assert.equal(status, 200);
  const args = rpcCalls[0].args;
  assert.equal(rpcCalls[0].name, 'travel_day');
  assert.equal(args.p_actor, 'dm');
  assert.equal(args.p_day, 1);
  // day 2: 10 open miles, then the marsh holds the fast pace to slow
  assert.deepEqual(args.p_regions, [MARSH_ID]);
  assert.equal(args.p_to_mile, 52);
  assert.equal(args.p_seconds, 86_400);
  assert.equal(args.p_last, false);
  assert.ok((args.p_passives as Record<string, number>).perception > 0);
  assert.deepEqual(body.day, { index: 1, of: 3, fromMile: 30, toMile: args.p_to_mile, hours: 8 });
  assert.deepEqual(body.encounters, [{ regionName: 'Grey Marsh' }]);
});

Deno.test('travel-day: the clock moves the travel hours, or not at all, as the DM chooses', async () => {
  const { deps, rpcCalls } = world({ route: { ...ROUTE, dayIndex: 2 } });
  await call(deps, 'token-dm', travel('travel'));
  assert.equal(rpcCalls[0].args.p_last, true);
  assert.equal(rpcCalls[0].args.p_seconds, Math.round(((70 - 52) / (18 / 8)) * 3600));
  await call(deps, 'token-dm', travel('none'));
  assert.equal(rpcCalls[1].args.p_seconds, 0);
  assert.equal((await call(deps, 'token-dm', travel('week'))).status, 400);
});

Deno.test('travel-day: a journey that is over, not started, or in another campaign is refused', async () => {
  assert.equal((await call(world({ route: { ...ROUTE, dayIndex: 3 } }).deps, 'token-dm', travel())).status, 409);
  assert.equal((await call(world({ route: { ...ROUTE, status: 'planned' } }).deps, 'token-dm', travel())).status, 409);
  assert.equal((await call(world({ route: null }).deps, 'token-dm', travel())).status, 404);
  const twice = world({
    route: ROUTE,
    rpcResult: { data: null, error: { code: '40001', message: 'That day has already been travelled' } },
  });
  assert.equal((await call(twice.deps, 'token-dm', travel())).status, 409);
});

// P6-10: HAZARDS -------------------------------------------------------------------------------------------------

Deno.test(
  'hazard: a 30-foot fall rolls 3d6 for each character and applies it, Prone, through apply_hazard',
  async () => {
    const { deps, rpcCalls } = world({ d6: [4, 2, 6], rpcResult: { data: { hpAfter: 32 }, error: null } });
    const res = await call(deps, 'token-dm', {
      action: 'hazard',
      campaignId: CAMPAIGN,
      hazard: 'fall',
      heightFt: 30,
      targets: [{ characterId: BRANNOC_ID }],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].name, 'apply_hazard');
    assert.deepEqual(rpcCalls[0].args.p_conditions, ['prone']);
    assert.equal(rpcCalls[0].args.p_damage, 12);
    assert.equal(rpcCalls[0].args.p_actor, 'dm');
    assert.deepEqual((rpcCalls[0].args.p_details as { rolls: number[] }).rolls, [4, 2, 6]);
    assert.deepEqual(res.body.results[0].rolls, [4, 2, 6]);
  },
);

Deno.test('hazard: into water, a character who made the check takes half, rounded down', async () => {
  const { deps, rpcCalls } = world({ d6: [4, 2, 5] });
  const res = await call(deps, 'token-dm', {
    action: 'hazard',
    campaignId: CAMPAIGN,
    hazard: 'fall',
    heightFt: 30,
    intoLiquid: true,
    targets: [{ characterId: BRANNOC_ID, halved: true }],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(rpcCalls[0].args.p_damage, 5);
});

Deno.test('hazard: a failed cold save applies the Exhaustion the DM gives; a short fall does nothing', async () => {
  const cold = world();
  const res = await call(cold.deps, 'token-dm', {
    action: 'hazard',
    campaignId: CAMPAIGN,
    hazard: 'cold',
    note: 'DC 10 Constitution, hour 1',
    targets: [
      { characterId: BRANNOC_ID, exhaustion: 1 },
      { characterId: SERA_ID, exhaustion: 0 },
    ],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(cold.rpcCalls.length, 2);
  assert.equal(cold.rpcCalls[0].args.p_exhaustion, 1);
  assert.equal(cold.rpcCalls[0].args.p_damage, 0);
  const short = world();
  const fell = await call(short.deps, 'token-dm', {
    action: 'hazard',
    campaignId: CAMPAIGN,
    hazard: 'fall',
    heightFt: 8,
    targets: [{ characterId: BRANNOC_ID }],
  });
  assert.equal(fell.body.results[0].skipped, true);
  assert.equal(short.rpcCalls.length, 0);
});

Deno.test('hazard: DM only, and the request is checked', async () => {
  const { deps } = world({ d6: [1, 1, 1] });
  const fall = {
    action: 'hazard',
    campaignId: CAMPAIGN,
    hazard: 'fall',
    heightFt: 30,
    targets: [{ characterId: BRANNOC_ID }],
  };
  assert.equal((await call(deps, 'token-player', fall)).status, 403);
  assert.equal((await call(deps, 'token-dm', { ...fall, hazard: 'lava' })).status, 400);
  assert.equal((await call(deps, 'token-dm', { ...fall, heightFt: -5 })).status, 400);
  assert.equal(
    (await call(deps, 'token-dm', { ...fall, hazard: 'heat', targets: [{ characterId: BRANNOC_ID }] })).status,
    400,
  );
  assert.equal(
    (await call(deps, 'token-dm', { ...fall, targets: [{ characterId: BRANNOC_ID }, { characterId: BRANNOC_ID }] }))
      .status,
    400,
  );
});

// P6-11: TRAPS ----------------------------------------------------------------------------------------------------

const PROMPT_ID = '7a1d0b4e-9c2f-4e8a-b6d3-1f5e2c7a9b40';
// a made-up dart trap: DC 13 Dexterity save, 2d4 Piercing, half on a success, Poisoned on a failure
const DARTS = {
  save: { ability: 'dex', dc: 13, onSuccess: 'half' },
  damage: [{ dice: '2d4', type: 'piercing' }],
  conditions: ['poisoned'],
  text: '',
};
const context = (over: Record<string, unknown> = {}) => ({
  data: {
    promptId: PROMPT_ID,
    kind: 'trigger',
    status: 'open',
    campaignId: CAMPAIGN,
    trap: { id: 't1', name: 'Dart trap' },
    effect: DARTS,
    characterIds: [BRANNOC_ID, SERA_ID],
    ...over,
  },
  error: null,
});

Deno.test("trap-check: the group's best passive scores go to trap_check_group; only the DM may call it", async () => {
  const { deps, rpcCalls } = world({
    rpcByName: {
      trap_check_group: { data: { detected: [{ id: 't1', name: 'Dart trap' }], triggered: [] }, error: null },
    },
  });
  const res = await call(deps, 'token-dm', { action: 'trap-check', campaignId: CAMPAIGN, groupId: GROUP_ID });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.detected, [{ id: 't1', name: 'Dart trap' }]);
  assert.equal(rpcCalls[0].name, 'trap_check_group');
  const passives = rpcCalls[0].args.p_passives as Record<string, number>;
  assert.equal(typeof passives.perception, 'number');
  assert.equal(typeof passives.investigation, 'number');
  const player = await call(world().deps, 'token-player', {
    action: 'trap-check',
    campaignId: CAMPAIGN,
    groupId: GROUP_ID,
  });
  assert.equal(player.status, 403);
});

Deno.test(
  'trap-resolve: damage rolled once; a made save takes half (rounded down), a failed one all of it and the condition',
  async () => {
    const { deps, rpcCalls } = world({
      // the 2d4 first, then one d20 for each character's save
      dice: { 4: [3, 4], 20: [20, 1] },
      rpcByName: { trap_resolution_context: context(), apply_trap: { data: [{ name: 'Brannoc' }], error: null } },
    });
    const res = await call(deps, 'token-dm', { action: 'trap-resolve', campaignId: CAMPAIGN, promptId: PROMPT_ID });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.rolled, [{ type: 'piercing', expression: '2d4', rolls: [3, 4], total: 7 }]);
    const apply = rpcCalls.find(c => c.name === 'apply_trap')!;
    assert.equal(apply.args.p_actor, 'dm');
    assert.equal(apply.args.p_prompt, PROMPT_ID);
    const [brannoc, sera] = apply.args.p_results as {
      characterId: string;
      damage: number;
      conditions: string[];
      save: { kept: number; bonus: number; total: number; success: boolean; dc: number };
    }[];
    assert.equal(brannoc.characterId, BRANNOC_ID);
    assert.equal(brannoc.save.kept, 20);
    assert.equal(brannoc.save.total, 20 + brannoc.save.bonus);
    assert.equal(brannoc.save.success, true);
    assert.equal(brannoc.damage, 3);
    assert.deepEqual(brannoc.conditions, []);
    assert.equal(sera.save.success, false);
    assert.equal(sera.damage, 7);
    assert.deepEqual(sera.conditions, ['poisoned']);
  },
);

Deno.test('trap-resolve: the DM can narrow who was in it; a resolved prompt and a player are refused', async () => {
  const only = world({ dice: { 4: [1, 1], 20: [2] }, rpcByName: { trap_resolution_context: context() } });
  const res = await call(only.deps, 'token-dm', {
    action: 'trap-resolve',
    campaignId: CAMPAIGN,
    promptId: PROMPT_ID,
    characterIds: [SERA_ID],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const apply = only.rpcCalls.find(c => c.name === 'apply_trap')!;
  assert.deepEqual(
    (apply.args.p_results as { characterId: string }[]).map(r => r.characterId),
    [SERA_ID],
  );
  const done = world({ rpcByName: { trap_resolution_context: context({ status: 'resolved' }) } });
  assert.equal(
    (await call(done.deps, 'token-dm', { action: 'trap-resolve', campaignId: CAMPAIGN, promptId: PROMPT_ID })).status,
    409,
  );
  assert.equal(
    (await call(world().deps, 'token-player', { action: 'trap-resolve', campaignId: CAMPAIGN, promptId: PROMPT_ID }))
      .status,
    403,
  );
  assert.equal(
    (
      await call(world().deps, 'token-dm', {
        action: 'trap-resolve',
        campaignId: CAMPAIGN,
        promptId: PROMPT_ID,
        characterIds: [SERA_ID, SERA_ID],
      })
    ).status,
    400,
  );
});
