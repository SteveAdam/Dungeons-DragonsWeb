// P6-3: tests for the rest function, with the database replaced by an in-memory stand-in. The stand-in's finish
// moves the clock the way public.rest_finish does (pgTAP tests the real one).
//   pnpm test:functions
import assert from 'node:assert/strict';
import {
  DEFAULT_CHOICE_MINUTES,
  handle,
  type CharacterResult,
  type FinishArgs,
  type NewRequest,
  type RestDeps,
  type RestRequest,
  type StoredCharacter,
} from './handler.ts';

const CAMPAIGN = '00000000-0000-4000-8000-00000000ca01';
const GROUP = '00000000-0000-4000-8000-00000000a001';
const OTHER_GROUP = '00000000-0000-4000-8000-00000000a002';
const REGION = '00000000-0000-4000-8000-00000000e001';
const ANN = '00000000-0000-4000-8000-00000000c001';
const BO = '00000000-0000-4000-8000-00000000c002';
const LONER = '00000000-0000-4000-8000-00000000c003';
const HOUR = 3600;
const START = 100 * HOUR;
const NOW = new Date('2026-12-22T12:00:00Z');

// made-up adventurers: a d10 Hit Point Die and Constitution 14 (+2)
const sheet = (hp: number, max = 20, spent = 2, temp = 0) => ({
  className: 'Fighter',
  abilityScores: { str: 15, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
  hp: { max, current: hp, temp },
  hitDice: { die: 'd10', total: 3, spent },
});

interface World {
  deps: RestDeps;
  clock: { seconds: number };
  requests: Map<string, RestRequest>;
  finished: FinishArgs[];
  characters: Map<string, StoredCharacter>;
  combat: Set<string>;
  busy: string[];
  lastLong: Record<string, number>;
  free: { on: boolean };
  encounters: string[];
  now: { at: Date };
}

function world(): World {
  const clock = { seconds: START };
  const requests = new Map<string, RestRequest>();
  const finished: FinishArgs[] = [];
  const combat = new Set<string>();
  const busy: string[] = [];
  const lastLong: Record<string, number> = {};
  const free = { on: false };
  const encounters: string[] = [];
  const now = { at: NOW };
  const characters = new Map<string, StoredCharacter>([
    [ANN, { id: ANN, campaignId: CAMPAIGN, ownerId: 'ann', name: 'Ann', sheet: sheet(8), exhaustion: 2 }],
    [BO, { id: BO, campaignId: CAMPAIGN, ownerId: 'bo', name: 'Bo', sheet: sheet(15, 20, 1, 4), exhaustion: 0 }],
    [LONER, { id: LONER, campaignId: CAMPAIGN, ownerId: 'ann', name: 'Lone', sheet: sheet(3), exhaustion: 0 }],
  ]);
  const groups = new Map([
    [GROUP, { id: GROUP, campaignId: CAMPAIGN, name: 'The Lanterns', regionId: REGION, memberIds: [ANN, BO] }],
    [OTHER_GROUP, { id: OTHER_GROUP, campaignId: CAMPAIGN, name: 'Empty', regionId: null, memberIds: [] }],
  ]);
  let n = 0;
  const deps: RestDeps = {
    userFromToken: t =>
      Promise.resolve(
        ({ 'token-dm': 'dm', 'token-ann': 'ann', 'token-bo': 'bo', 'token-watch': 'watch' } as Record<string, string>)[
          t
        ] ?? null,
      ),
    roleIn: (_c, u) =>
      Promise.resolve(u === 'dm' ? 'dm' : u === 'ann' || u === 'bo' ? 'player' : u === 'watch' ? 'spectator' : null),
    loadGroup: id => Promise.resolve(groups.get(id) ?? null),
    groupOf: id => Promise.resolve(id === ANN || id === BO ? GROUP : null),
    loadCharacters: ids => Promise.resolve(ids.flatMap(id => (characters.has(id) ? [characters.get(id)!] : []))),
    loadRequest: id => Promise.resolve(requests.get(id) ?? null),
    inCombat: ids => Promise.resolve(ids.filter(id => combat.has(id))),
    busyElsewhere: () => Promise.resolve([...busy]),
    gameSeconds: () => Promise.resolve(clock.seconds),
    lastLongRests: ids =>
      Promise.resolve(Object.fromEntries(ids.flatMap(id => (id in lastLong ? [[id, lastLong[id]]] : [])))),
    shortRestsFree: () => Promise.resolve(free.on),
    insertRequest(row: NewRequest) {
      const open = [...requests.values()].some(
        r =>
          ['pending', 'approved', 'awaiting_choices'].includes(r.status) &&
          ((row.group_id && r.groupId === row.group_id) || (row.character_id && r.characterId === row.character_id)),
      );
      if (open) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
      n += 1;
      const r: RestRequest = {
        id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
        campaignId: row.campaign_id,
        groupId: row.group_id,
        characterId: row.character_id,
        kind: row.kind,
        requestedBy: row.requested_by,
        status: row.status,
        note: row.note,
        moveClock: row.move_clock,
        members: row.members,
        hitDiceChoices: {},
        startedAtSeconds: row.started_at_seconds,
        dueAt: row.due_at,
        createdAt: now.at.toISOString(),
      };
      requests.set(r.id, r);
      return Promise.resolve({ data: r, error: null });
    },
    updateRequest(id, from, patch) {
      const r = requests.get(id);
      if (!r || !from.includes(r.status)) return Promise.resolve(null);
      const next: RestRequest = {
        ...r,
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.move_clock !== undefined ? { moveClock: patch.move_clock } : {}),
        ...(patch.members ? { members: patch.members } : {}),
        ...(patch.started_at_seconds !== undefined ? { startedAtSeconds: patch.started_at_seconds } : {}),
        ...(patch.due_at !== undefined ? { dueAt: patch.due_at } : {}),
        ...(patch.hit_dice_choices ? { hitDiceChoices: patch.hit_dice_choices } : {}),
      };
      requests.set(id, next);
      return Promise.resolve(next);
    },
    finish(args) {
      const r = requests.get(args.p_request)!;
      if (!['approved', 'awaiting_choices'].includes(r.status)) {
        return Promise.resolve({ data: null, error: { code: '22023', message: 'This rest has already ended' } });
      }
      finished.push(args);
      const ended = (r.startedAtSeconds ?? clock.seconds) + args.p_rested_seconds;
      if (r.moveClock && ended > clock.seconds) clock.seconds = ended;
      requests.set(r.id, { ...r, status: args.p_interrupted ? 'interrupted' : 'completed' });
      return Promise.resolve({ data: { id: 'log-1', results: args.p_results }, error: null });
    },
    rollEncounter(token, regionId) {
      encounters.push(`${token}:${regionId}`);
      return Promise.resolve({ data: { results: [{ name: 'Wolf', count: 2 }] }, error: null });
    },
    // every die rolls a 6 (a d10 gives 6 + 2 = 8)
    randomInt: () => 6,
    now: () => now.at,
  };
  return { deps, clock, requests, finished, characters, combat, busy, lastLong, free, encounters, now };
}

async function call(w: World, token: string | null, body: unknown) {
  const res = await handle(
    new Request('http://local/rest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
    w.deps,
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const requestOf = (b: Record<string, unknown>) => b.request as RestRequest;
const resultsOf = (w: World) => w.finished[w.finished.length - 1].p_results as Record<string, CharacterResult>;

async function approvedShortRest(w: World) {
  const asked = await call(w, 'token-ann', { action: 'request_rest', kind: 'short', characterId: ANN });
  const id = requestOf(asked.body).id;
  const ok = await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  return id;
}

// ---------------------------------------------------------------------------------------------------------------

Deno.test('the function needs a signed-in caller, POST and a known action', async () => {
  const w = world();
  assert.equal((await call(w, null, { action: 'request_rest' })).status, 401);
  assert.equal((await call(w, 'token-ann', { action: 'sleep' })).status, 400);
  const get = await handle(new Request('http://local/rest', { method: 'GET' }), w.deps);
  assert.equal(get.status, 405);
});

Deno.test('request_rest: a player asks for their group, who is then waiting for the DM', async () => {
  const w = world();
  const r = await call(w, 'token-ann', { action: 'request_rest', kind: 'long', characterId: ANN, note: 'Camp here' });
  assert.equal(r.status, 200);
  const req = requestOf(r.body);
  assert.equal(req.status, 'pending');
  assert.equal(req.groupId, GROUP);
  assert.deepEqual(req.members, [ANN, BO]);
  assert.equal(req.note, 'Camp here');
  assert.equal(w.clock.seconds, START, 'asking moves nothing');
});

Deno.test('request_rest: refused for a stranger, a spectator, another group, and a second open request', async () => {
  const w = world();
  assert.equal((await call(w, 'token-out', { action: 'request_rest', kind: 'short', groupId: GROUP })).status, 401);
  const watcher = await call(w, 'token-watch', { action: 'request_rest', kind: 'short', groupId: GROUP });
  assert.equal(watcher.status, 403);
  const lone = await call(w, 'token-bo', { action: 'request_rest', kind: 'short', characterId: LONER });
  assert.equal(lone.status, 403, 'Bo does not own the lone character');
  assert.equal((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).status, 200);
  const again = await call(w, 'token-bo', { action: 'request_rest', kind: 'long', groupId: GROUP });
  assert.equal(again.status, 409);
  assert.match(again.body.error as string, /already waiting/);
});

Deno.test('request_rest: a character in no group rests alone', async () => {
  const w = world();
  const r = await call(w, 'token-ann', { action: 'request_rest', kind: 'short', characterId: LONER });
  assert.equal(r.status, 200);
  assert.equal(requestOf(r.body).groupId, null);
  assert.deepEqual(requestOf(r.body).members, [LONER]);
});

Deno.test('request_rest: refused while a member is in a combat', async () => {
  const w = world();
  w.combat.add(BO);
  const r = await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Bo is in a combat: a rest cannot start until the combat ends.');
  assert.equal(w.requests.size, 0);
});

Deno.test(
  'request_rest: a second Long Rest within 16 hours of the last one is refused, with the time left',
  async () => {
    const w = world();
    w.lastLong[BO] = START - 10 * HOUR;
    const r = await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP });
    assert.equal(r.status, 409);
    assert.equal(
      r.body.error,
      'Bo: After a Long Rest, you must wait at least 16 hours before starting another one (6 h 0 min left).',
    );
    // a short rest is still fine, and so is a long one once 16 hours have passed
    assert.equal((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).status, 200);
    const w2 = world();
    w2.lastLong[BO] = START - 16 * HOUR;
    assert.equal((await call(w2, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).status, 200);
  },
);

Deno.test(
  'request_rest: with playersMayShortRestFreely a short rest starts at once, unless another group is busy',
  async () => {
    const w = world();
    w.free.on = true;
    const r = await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP });
    const req = requestOf(r.body);
    assert.equal(req.status, 'awaiting_choices');
    assert.equal(req.startedAtSeconds, START);
    assert.equal(req.dueAt, new Date(NOW.getTime() + DEFAULT_CHOICE_MINUTES * 60_000).toISOString());
    assert.equal(r.body.started, true);
    // a long rest still needs the DM
    const w2 = world();
    w2.free.on = true;
    const long = await call(w2, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP });
    assert.equal(requestOf(long.body).status, 'pending');
    // and so does a short one while another group has the spotlight
    const w3 = world();
    w3.free.on = true;
    w3.busy.push('The Others have the spotlight.');
    const busy = await call(w3, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP });
    assert.equal(requestOf(busy.body).status, 'pending');
  },
);

Deno.test('cancel_request: whoever asked can cancel while it waits; others cannot', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).body).id;
  assert.equal((await call(w, 'token-bo', { action: 'cancel_request', requestId: id })).status, 403);
  const r = await call(w, 'token-ann', { action: 'cancel_request', requestId: id });
  assert.equal(requestOf(r.body).status, 'cancelled');
  assert.equal((await call(w, 'token-ann', { action: 'cancel_request', requestId: id })).status, 409);
});

Deno.test('decline_rest: the DM only', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).body).id;
  const player = await call(w, 'token-ann', { action: 'decline_rest', requestId: id });
  assert.equal(player.status, 403);
  assert.equal(player.body.error, 'Only the DM can decline a rest');
  const r = await call(w, 'token-dm', { action: 'decline_rest', requestId: id, note: 'Wolves are near' });
  assert.equal(requestOf(r.body).status, 'declined');
  assert.equal(requestOf(r.body).note, 'Wolves are near');
});

Deno.test('approve_rest: a player cannot approve', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).body).id;
  const r = await call(w, 'token-bo', { action: 'approve_rest', requestId: id });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only the DM can approve a rest');
  assert.equal(w.requests.get(id)!.status, 'pending');
});

Deno.test('approve_rest: a short rest waits for choices; a long rest is under way', async () => {
  const w = world();
  const id = await approvedShortRest(w);
  const req = w.requests.get(id)!;
  assert.equal(req.status, 'awaiting_choices');
  assert.equal(req.startedAtSeconds, START);
  assert.equal(req.moveClock, true);
  const w2 = world();
  const long = requestOf((await call(w2, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body);
  const ok = await call(w2, 'token-dm', { action: 'approve_rest', requestId: long.id });
  assert.equal(requestOf(ok.body).status, 'approved');
  assert.equal(requestOf(ok.body).dueAt, null, 'a long rest ends when the DM ends it, unless they set a time');
});

Deno.test(
  'approve_rest: another group busy -> a warning to acknowledge, or rest without moving the clock',
  async () => {
    const w = world();
    w.busy.push('The Others have the spotlight.', 'The combat “Bridge” is under way.');
    const id = requestOf(
      (await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body,
    ).id;
    const warned = await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
    assert.equal(warned.status, 409);
    assert.equal(warned.body.needsAcknowledgement, true);
    assert.deepEqual(warned.body.warnings, ['The Others have the spotlight.', 'The combat “Bridge” is under way.']);
    assert.equal(w.requests.get(id)!.status, 'pending', 'nothing changed');
    // resting without moving the clock needs no acknowledgement
    const still = await call(w, 'token-dm', { action: 'approve_rest', requestId: id, moveClock: false });
    assert.equal(still.status, 200);
    assert.equal(requestOf(still.body).moveClock, false);
    // and acknowledging lets the clock move
    const w2 = world();
    w2.busy.push('The Others have the spotlight.');
    const id2 = requestOf(
      (await call(w2, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body,
    ).id;
    const ack = await call(w2, 'token-dm', { action: 'approve_rest', requestId: id2, acknowledgeWarnings: true });
    assert.equal(requestOf(ack.body).moveClock, true);
  },
);

Deno.test('approve_rest: refused when the group has gone into a combat since it asked', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'short', groupId: GROUP })).body).id;
  w.combat.add(ANN);
  const r = await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
  assert.equal(r.status, 409);
  assert.match(r.body.error as string, /Ann is in a combat/);
});

Deno.test('approve_rest with startNow: the DM starts a rest without a request', async () => {
  const w = world();
  const r = await call(w, 'token-dm', {
    action: 'approve_rest',
    startNow: true,
    kind: 'long',
    groupId: GROUP,
    minutes: 5,
  });
  assert.equal(r.status, 200);
  const req = requestOf(r.body);
  assert.equal(req.status, 'approved');
  assert.equal(req.requestedBy, 'dm');
  assert.equal(req.dueAt, new Date(NOW.getTime() + 5 * 60_000).toISOString());
  const player = await call(w, 'token-ann', {
    action: 'approve_rest',
    startNow: true,
    kind: 'short',
    characterId: LONER,
  });
  assert.equal(player.status, 403);
  assert.equal(player.body.error, 'Only the DM can start a rest');
});

Deno.test(
  'submit_hit_dice_choices: only the owner, within the dice left; the rest ends when everyone has chosen',
  async () => {
    const w = world();
    const id = await approvedShortRest(w);
    const notYours = await call(w, 'token-bo', {
      action: 'submit_hit_dice_choices',
      requestId: id,
      characterId: ANN,
      dice: 1,
    });
    assert.equal(notYours.status, 403);
    const tooMany = await call(w, 'token-ann', {
      action: 'submit_hit_dice_choices',
      requestId: id,
      characterId: ANN,
      dice: 2,
    });
    assert.equal(tooMany.status, 422);
    assert.equal(tooMany.body.error, 'Ann can spend from 0 to 1 Hit Point Dice');
    const ann = await call(w, 'token-ann', {
      action: 'submit_hit_dice_choices',
      requestId: id,
      characterId: ANN,
      dice: 1,
    });
    assert.deepEqual(ann.body.waitingFor, ['Bo']);
    assert.equal(w.finished.length, 0);
    const bo = await call(w, 'token-bo', {
      action: 'submit_hit_dice_choices',
      requestId: id,
      characterId: BO,
      dice: 0,
    });
    assert.equal(bo.status, 200);
    assert.ok(bo.body.log, 'the last choice ends the rest');
    assert.equal(w.requests.get(id)!.status, 'completed');
  },
);

Deno.test('a short rest: Hit Point Dice healed, the clock moves 1 hour', async () => {
  const w = world();
  const id = await approvedShortRest(w);
  await call(w, 'token-ann', { action: 'submit_hit_dice_choices', requestId: id, characterId: ANN, dice: 1 });
  await call(w, 'token-bo', { action: 'submit_hit_dice_choices', requestId: id, characterId: BO, dice: 2 });
  const results = resultsOf(w);
  // Ann: 8 HP, one d10 rolled 6, +2 -> 16; two of three dice now spent
  assert.deepEqual(
    {
      benefit: results[ANN].benefit,
      hp: results[ANN].hp,
      healed: results[ANN].healed,
      spent: results[ANN].hitDiceSpent,
    },
    { benefit: 'short', hp: 16, healed: 8, spent: 3 },
  );
  assert.deepEqual(results[ANN].perDie, [{ die: 'd10', roll: 6, healed: 8 }]);
  // Bo: 15 of 20, two dice of 8 each, capped at 20; a short rest keeps Temporary Hit Points and Exhaustion
  assert.equal(results[BO].hp, 20);
  assert.equal(results[BO].healed, 5);
  assert.equal(results[BO].temp, 4);
  assert.equal(results[ANN].exhaustion, 2);
  assert.equal(w.finished[0].p_rested_seconds, HOUR);
  assert.equal(w.clock.seconds, START + HOUR);
});

Deno.test('a long rest: everything back, Exhaustion down one, the clock moves 8 hours', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body).id;
  await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
  const done = await call(w, 'token-dm', { action: 'complete_rest', requestId: id });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const results = resultsOf(w);
  assert.deepEqual(
    {
      benefit: results[ANN].benefit,
      hp: results[ANN].hp,
      spent: results[ANN].hitDiceSpent,
      back: results[ANN].hitDiceRestored,
      ex: results[ANN].exhaustion,
    },
    { benefit: 'long', hp: 20, spent: 0, back: 2, ex: 1 },
  );
  assert.equal(results[BO].temp, 0);
  assert.equal(results[BO].tempLost, 4);
  assert.equal(w.finished[0].p_rested_seconds, 8 * HOUR);
  assert.equal(w.clock.seconds, START + 8 * HOUR);
});

Deno.test('with moveClock false the clock stays where it is', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body).id;
  await call(w, 'token-dm', { action: 'approve_rest', requestId: id, moveClock: false });
  await call(w, 'token-dm', { action: 'complete_rest', requestId: id });
  assert.equal(w.clock.seconds, START);
  assert.equal(resultsOf(w)[ANN].benefit, 'long');
});

Deno.test('complete_rest: a player cannot end a rest early, but may once its time has passed', async () => {
  const w = world();
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body).id;
  await call(w, 'token-dm', { action: 'approve_rest', requestId: id, minutes: 30 });
  const early = await call(w, 'token-ann', { action: 'complete_rest', requestId: id });
  assert.equal(early.status, 403);
  assert.equal(early.body.error, 'Only the DM can end a rest before its time');
  w.now.at = new Date(NOW.getTime() + 31 * 60_000);
  assert.equal((await call(w, 'token-watch', { action: 'complete_rest', requestId: id })).status, 403);
  const due = await call(w, 'token-ann', { action: 'complete_rest', requestId: id });
  assert.equal(due.status, 200);
  assert.equal((await call(w, 'token-dm', { action: 'complete_rest', requestId: id })).status, 409);
});

Deno.test('a short rest that ends by time: those who did not choose spend no dice', async () => {
  const w = world();
  const id = await approvedShortRest(w);
  await call(w, 'token-ann', { action: 'submit_hit_dice_choices', requestId: id, characterId: ANN, dice: 1 });
  await call(w, 'token-dm', { action: 'complete_rest', requestId: id });
  const results = resultsOf(w);
  assert.equal(results[ANN].healed, 8);
  assert.equal(results[BO].hitDiceUsed, 0);
  assert.equal(results[BO].healed, 0);
  assert.equal(results[BO].benefit, 'short', 'still the short rest’s other benefits');
});

Deno.test('a character at 0 Hit Points rests with the group but gains nothing', async () => {
  const w = world();
  w.characters.set(BO, { ...w.characters.get(BO)!, sheet: sheet(0) });
  const id = requestOf((await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body).id;
  await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
  await call(w, 'token-dm', { action: 'complete_rest', requestId: id });
  assert.deepEqual(resultsOf(w)[BO], {
    name: 'Bo',
    benefit: 'none',
    reason: 'To start a Long Rest, you must have at least 1 Hit Point.',
  });
  // and a short rest does not wait for their choice
  const w2 = world();
  w2.characters.set(BO, { ...w2.characters.get(BO)!, sheet: sheet(0) });
  const id2 = await approvedShortRest(w2);
  const ann = await call(w2, 'token-ann', {
    action: 'submit_hit_dice_choices',
    requestId: id2,
    characterId: ANN,
    dice: 0,
  });
  assert.ok(ann.body.log);
});

Deno.test(
  'interrupt_rest: the DM only; partial time on the clock; a long rest of an hour or more gives a short rest',
  async () => {
    const w = world();
    const id = requestOf(
      (await call(w, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body,
    ).id;
    await call(w, 'token-dm', { action: 'approve_rest', requestId: id });
    assert.equal((await call(w, 'token-ann', { action: 'interrupt_rest', requestId: id, hours: 3 })).status, 403);
    assert.equal((await call(w, 'token-dm', { action: 'interrupt_rest', requestId: id, hours: 8 })).status, 400);
    const r = await call(w, 'token-dm', { action: 'interrupt_rest', requestId: id, hours: 3, rollEncounter: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.encounter, { results: [{ name: 'Wolf', count: 2 }] });
    assert.deepEqual(w.encounters, [`token-dm:${REGION}`], 'rolled with the DM’s own token');
    assert.equal(w.finished[0].p_interrupted, true);
    assert.equal(w.clock.seconds, START + 3 * HOUR);
    assert.equal(resultsOf(w)[ANN].benefit, 'short');
    assert.equal(resultsOf(w)[ANN].hitDiceUsed, 0);
    assert.equal(w.requests.get(id)!.status, 'interrupted');
  },
);

Deno.test('interrupt_rest: an interrupted short rest, or a long one within its first hour, gives nothing', async () => {
  const w = world();
  const id = await approvedShortRest(w);
  await call(w, 'token-dm', { action: 'interrupt_rest', requestId: id, hours: 0.5 });
  assert.equal(resultsOf(w)[ANN].benefit, 'none');
  assert.equal(resultsOf(w)[ANN].reason, 'An interrupted Short Rest gives no benefits.');
  assert.equal(w.clock.seconds, START + HOUR / 2);
  const w2 = world();
  const id2 = requestOf(
    (await call(w2, 'token-ann', { action: 'request_rest', kind: 'long', groupId: GROUP })).body,
  ).id;
  await call(w2, 'token-dm', { action: 'approve_rest', requestId: id2 });
  await call(w2, 'token-dm', { action: 'interrupt_rest', requestId: id2, hours: 0.75 });
  assert.equal(resultsOf(w2)[BO].reason, 'The Long Rest was interrupted within its first hour.');
});

Deno.test('interrupt_rest: no encounter roll for a rest outside any region', async () => {
  const w = world();
  const r = await call(w, 'token-dm', { action: 'approve_rest', startNow: true, kind: 'long', characterId: LONER });
  const id = requestOf(r.body).id;
  const roll = await call(w, 'token-dm', { action: 'interrupt_rest', requestId: id, hours: 2, rollEncounter: true });
  assert.equal(roll.status, 409);
  assert.equal(w.requests.get(id)!.status, 'approved', 'nothing ended');
});

Deno.test('a group with nobody in it cannot rest', async () => {
  const w = world();
  const r = await call(w, 'token-dm', { action: 'approve_rest', startNow: true, kind: 'short', groupId: OTHER_GROUP });
  assert.equal(r.status, 422);
});
