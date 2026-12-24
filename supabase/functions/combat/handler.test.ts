// P5-4: tests for the combat function, with the database replaced by an in-memory stand-in that follows the same
// rules as public.combat_commit (version check, idempotency keys, upserts, the log, undo marks).
//   pnpm test:functions
import assert from 'node:assert/strict';
import { BRANNOC, BRANNOC_ITEMS, type BattleFeature, type CombatSpell } from '../_shared/rules-engine/index.ts';
import type { CharacterRecord, ItemRow } from '../roll/handler.ts';
import {
  handle,
  monsterAttack,
  rollDice,
  splitDamage,
  type ActionRecord,
  type LoadedCombat,
  type CombatDeps,
  type CombatantRecord,
  type CombatRecord,
  type CommitArgs,
  type LogEntry,
  type MonsterBlock,
  type RollD20NoTarget,
} from './handler.ts';

const CAMPAIGN = '00000000-0000-4000-8000-000000000001';
const OTHER_CAMPAIGN = '00000000-0000-4000-8000-000000000002';
const COMBAT = '00000000-0000-4000-8000-0000000000c1';
const BRANNOC_ID = '00000000-0000-4000-8000-0000000000b1';
const SERA_ID = '00000000-0000-4000-8000-0000000000b2';
const USERS: Record<string, string> = {
  'token-dm': 'dm',
  'token-player': 'player',
  'token-sera': 'sera',
  'token-watcher': 'watcher',
  'token-outsider': 'outsider',
};
const GEAR: ItemRow[] = BRANNOC_ITEMS.map(i => ({ ...i, equipped: i.kind !== 'gear' }));
const { name: _n, xp: _x, ...sheet } = BRANNOC;

/** A made-up monster for the tests (not an SRD creature). */
const RAIDER: MonsterBlock = {
  name: 'Raider',
  size: ['Medium'],
  armourClass: 12,
  hitPoints: 11,
  xp: 25,
  initiative: { bonus: 1 },
  speeds: { walk: 30 },
  abilityScores: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
  saves: { str: 1, dex: 1, con: 1, int: 0, wis: 0, cha: 0 },
  damageResistances: [],
  actions: [{ name: 'Club', description: 'Melee Attack Roll: +3, reach 5 ft. Hit: 3 (1d4 + 1) Bludgeoning damage.' }],
  attacks: [
    { name: 'Club', attackBonus: 3, reachOrRange: 'reach 5 ft.', damage: [{ dice: '1d4 + 1', type: 'bludgeoning' }] },
  ],
};

/** Made-up spells for the tests (not SRD spells), worded the way spell descriptions are. */
const SPELLS: Record<string, CombatSpell> = {
  Emberburst: {
    id: 'emberburst',
    name: 'Emberburst',
    level: 3,
    castingTime: 'Action',
    range: '120 feet',
    components: { v: true, s: true, m: true, materialText: 'a pinch of soot' },
    duration: 'Instantaneous',
    concentration: false,
    text: 'Sparks gather at a point you choose within range. Each creature in a 10-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 6d6 Fire damage on a failed save or half as much damage on a successful one.',
    mechanics: {
      damage: { dice: '6d6', type: 'fire', perSlotLevel: '1d6' },
      save: { ability: 'dex', onSuccess: 'half' },
    },
  },
  Frostlance: {
    id: 'frostlance',
    name: 'Frostlance',
    level: 0,
    castingTime: 'Action',
    range: '60 feet',
    components: { v: true, s: true, m: false },
    duration: 'Instantaneous',
    concentration: false,
    text: 'You hurl a shard of ice. Make a ranged spell attack against the target. On a hit, it takes 1d8 Cold damage.',
    mechanics: { attack: true, damage: { dice: '1d8', type: 'cold' }, cantripScaling: true },
  },
  'Stilling Gaze': {
    id: 'stilling-gaze',
    name: 'Stilling Gaze',
    level: 2,
    castingTime: 'Action',
    range: '20 feet',
    components: { v: true, s: true, m: false },
    duration: 'Concentration, up to 1 minute',
    concentration: true,
    text: 'Choose a creature you can see within range. On a failed save, the target has the Paralyzed condition for the duration. At the end of each of its turns, the target repeats the save, ending the spell on itself on a success.',
    mechanics: { save: { ability: 'wis', onSuccess: 'other' } },
  },
  'Mending Light': {
    id: 'mending-light',
    name: 'Mending Light',
    level: 1,
    castingTime: 'Bonus Action',
    range: '60 feet',
    components: { v: true, s: false, m: false },
    duration: 'Instantaneous',
    concentration: false,
    text: 'A creature you can see regains Hit Points equal to 1d6 plus your spellcasting ability modifier.',
    mechanics: { healing: { dice: '1d6', addAbilityModifier: true, perSlotLevel: '1d6' } },
  },
  'Whispered Ward': {
    id: 'whispered-ward',
    name: 'Whispered Ward',
    level: 1,
    castingTime: 'Action',
    range: 'Touch',
    components: { v: true, s: true, m: false },
    duration: '1 hour',
    concentration: false,
    text: 'A faint ward settles on a creature you touch.',
  },
};

interface Store {
  combats: Record<string, CombatRecord>;
  combatants: Record<string, Omit<CombatantRecord, 'ownerId'> & { combatId: string }>;
  secrets: Record<string, MonsterBlock | null>;
  log: (LogEntry & { combatId: string; seq: number })[];
  actions: (ActionRecord & { combatId: string; result: unknown })[];
  /** P5-8: the features on the combat's map. */
  features: BattleFeature[];
  /** P6-10: the map's light, when the test sets one. */
  light?: LoadedCombat['light'];
}

function world(
  over: {
    d20?: number[];
    dice?: number[];
    role?: Record<string, 'player' | 'spectator'>;
    spendError?: { code?: string; message: string };
    /** P5-10: how many characters the Party has (3 by default), and an error from award_xp. */
    members?: number;
    awardError?: string;
  } = {},
) {
  const d20 = [...(over.d20 ?? [])];
  const dice = [...(over.dice ?? [])];
  const rolls: RollD20NoTarget[] = [];
  const commits: CommitArgs[] = [];
  const spent: { token: string; characterId: string; spell: string; slotLevel: number | null }[] = [];
  const broken: string[] = [];
  const awards: { token: string; partyId: string; amount: number; note: string }[] = [];
  let ids = 0;
  const trapChecks: Parameters<NonNullable<CombatDeps['trapCheckPoints']>>[0][] = [];
  const store: Store = { combats: {}, combatants: {}, secrets: {}, log: [], actions: [], features: [] };
  const characters: Record<string, CharacterRecord> = {
    [BRANNOC_ID]: {
      id: BRANNOC_ID,
      campaignId: CAMPAIGN,
      ownerId: 'player',
      name: 'Brannoc',
      sheet,
      xp: 6900,
      levelApplied: 5,
      conditions: [],
      exhaustion: 0,
    },
    [SERA_ID]: {
      id: SERA_ID,
      campaignId: CAMPAIGN,
      ownerId: 'sera',
      name: 'Sera',
      // P5-9: Sera casts with Intelligence (9: -1), Proficiency Bonus +3 at level 5: DC 10, attack +2
      sheet: {
        ...sheet,
        masteries: ['sap'],
        spellcastingAbility: 'int',
        spells: {
          cantrips: ['Frostlance'],
          prepared: ['Emberburst', 'Stilling Gaze', 'Mending Light', 'Whispered Ward'],
        },
      },
      xp: 6900,
      levelApplied: 5,
      conditions: [],
      exhaustion: 0,
    },
  };
  const owner = (c: { characterId: string | null }) =>
    c.characterId ? (characters[c.characterId]?.ownerId ?? null) : null;
  const deps: CombatDeps = {
    userFromToken: t => Promise.resolve(USERS[t] ?? null),
    roleIn: (campaign, user) =>
      Promise.resolve(
        campaign !== CAMPAIGN || user === 'outsider'
          ? null
          : user === 'dm'
            ? 'dm'
            : user === 'watcher'
              ? 'spectator'
              : (over.role?.[user] ?? 'player'),
      ),
    loadCombat: combatId => {
      const combat = store.combats[combatId];
      if (!combat) return Promise.resolve(null);
      const list = Object.values(store.combatants)
        .filter(c => c.combatId === combatId)
        .map(({ combatId: _c, ...c }) => structured({ ...c, ownerId: owner(c) }));
      return Promise.resolve({
        combat: structured(combat),
        combatants: list,
        statBlocks: Object.fromEntries(list.map(c => [c.id, store.secrets[c.id] ?? null])),
        features: structured(store.features),
        ...(store.light ? { light: structured(store.light) } : {}),
      });
    },
    speciesSenses: () => Promise.resolve({}),
    trapCheckPoints: args => {
      trapChecks.push(args);
      return Promise.resolve([]);
    },
    findAction: (combatId, key) => {
      const a = store.actions.find(x => x.combatId === combatId && x.key === key);
      return Promise.resolve(a ? { result: a.result } : null);
    },
    lastAction: combatId => {
      const list = store.actions.filter(a => a.combatId === combatId);
      return Promise.resolve(list.length ? structured(list[list.length - 1]) : null);
    },
    commit: args => {
      commits.push(structured(args));
      const dup = store.actions.find(a => a.combatId === args.combatId && a.key === args.key);
      if (dup)
        return Promise.resolve({
          status: 'duplicate',
          version: store.combats[args.combatId]?.version ?? null,
          result: dup.result,
        });
      let version: number;
      if (args.create) {
        if (store.combats[args.combatId]) return Promise.resolve({ status: 'conflict' });
        store.combats[args.combatId] = {
          id: args.combatId,
          campaignId: args.campaignId,
          mapId: args.create.map_id,
          name: args.create.name,
          status: 'setup',
          round: 0,
          turnIndex: 0,
          turnOrder: [],
          marks: [],
          version: 1,
          grid: args.create.grid,
          settings: args.create.settings,
          startedAt: null,
          endedAt: null,
        };
        version = 1;
      } else {
        const c = store.combats[args.combatId];
        if (!c || c.campaignId !== args.campaignId) return Promise.resolve({ status: 'missing' });
        if (c.version !== args.expectedVersion) return Promise.resolve({ status: 'conflict', version: c.version });
        const p = args.patch;
        store.combats[args.combatId] = {
          ...c,
          name: p.name ?? c.name,
          status: p.status ?? c.status,
          round: p.round ?? c.round,
          turnIndex: p.turn_index ?? c.turnIndex,
          turnOrder: p.turn_order ?? c.turnOrder,
          marks: p.marks ?? c.marks,
          settings: p.settings ?? c.settings,
          startedAt: 'started_at' in p ? (p.started_at ?? null) : c.startedAt,
          endedAt: 'ended_at' in p ? (p.ended_at ?? null) : c.endedAt,
          version: c.version + 1,
        };
        version = c.version + 1;
      }
      for (const row of args.combatants) {
        const { ownerId: _o, ...rest } = row;
        store.combatants[row.id] = structured({ ...rest, combatId: args.combatId });
      }
      for (const id of args.remove) delete store.combatants[id];
      for (const s of args.secrets) store.secrets[s.combatant_id] = s.stat_block;
      let seq = store.log.filter(l => l.combatId === args.combatId).length;
      for (const l of args.log) store.log.push({ ...l, combatId: args.combatId, seq: ++seq });
      store.actions.push({
        combatId: args.combatId,
        key: args.key,
        action: args.action,
        before: args.before,
        undoOf: args.undoOf,
        undone: false,
        result: args.result,
      });
      if (args.undoOf) {
        const undone = store.actions.find(a => a.combatId === args.combatId && a.key === args.undoOf);
        if (undone) undone.undone = true;
      }
      return Promise.resolve({ status: 'ok', version, result: args.result });
    },
    loadCharacter: id => Promise.resolve(characters[id] ?? null),
    loadEffects: () => Promise.resolve([]),
    loadItems: () => Promise.resolve(GEAR),
    loadInjuries: () => Promise.resolve([]),
    gameSeconds: () => Promise.resolve(0),
    itemRequirements: () => Promise.resolve(true),
    loadMonster: ref => Promise.resolve(ref === 'srd:raider' ? structured(RAIDER) : null),
    rollD20: args => {
      rolls.push(args);
      const n = args.p_mode === 'normal' ? 1 : 2;
      const got = Array.from({ length: n }, () => d20.shift() ?? 10);
      const kept =
        args.p_mode === 'advantage' ? Math.max(...got) : args.p_mode === 'disadvantage' ? Math.min(...got) : got[0];
      return Promise.resolve({
        data: { id: `roll-${rolls.length}`, dice: got, kept, total: kept + args.p_bonus },
        error: null,
      });
    },
    randomInt: sides => Math.min(sides, dice.shift() ?? Math.ceil(sides / 2)),
    loadSpell: name => Promise.resolve(SPELLS[name] ? structured(SPELLS[name]) : null),
    spendSpell: (token, args) => {
      spent.push({ token, ...args });
      return Promise.resolve(over.spendError ?? null);
    },
    breakConcentration: (_token, characterId) => {
      broken.push(characterId);
      return Promise.resolve();
    },
    party: () => Promise.resolve({ partyId: 'party-1', members: over.members ?? 3 }),
    awardXp: (token, args) => {
      awards.push({ token, ...args });
      return Promise.resolve(over.awardError ? { message: over.awardError } : null);
    },
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    now: () => '2026-12-21T12:00:00.000Z',
  };
  return { deps, store, rolls, commits, d20, dice, characters, spent, broken, awards, trapChecks };
}

function structured<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

let keys = 0;
const key = () => `test-key-${++keys}`;

async function call(deps: CombatDeps, token: string | null, body: Record<string, unknown>) {
  const res = await handle(
    new Request('http://localhost/combat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
    deps,
  );
  return { status: res.status, body: await res.json() };
}

type World = ReturnType<typeof world>;
const version = (w: World) => w.store.combats[COMBAT].version;
const byName = (w: World, name: string) => Object.values(w.store.combatants).find(c => c.name === name)!;
const current = (w: World) => w.store.combats[COMBAT].turnOrder[w.store.combats[COMBAT].turnIndex];

/** Sends an action with the current version and a fresh idempotency key. */
async function act(w: World, token: string, action: string, body: Record<string, unknown> = {}) {
  return await call(w.deps, token, {
    action,
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    version: w.store.combats[COMBAT]?.version,
    idempotencyKey: key(),
    ...body,
  });
}

/** A combat with Brannoc, Sera and two Raiders, set up but not started. */
async function setUp(w: World) {
  const made = await call(w.deps, 'token-dm', {
    action: 'create_combat',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    name: 'Ambush at the ford',
    idempotencyKey: key(),
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const added = await act(w, 'token-dm', 'add_combatants', {
    combatants: [
      { characterId: BRANNOC_ID, x: 0, y: 0 },
      { characterId: SERA_ID, x: 0, y: 1 },
      { monsterRef: 'srd:raider', x: 1, y: 0 },
      { monsterRef: 'srd:raider', x: 6, y: 6 },
    ],
  });
  assert.equal(added.status, 200, JSON.stringify(added.body));
}

/** Set up, Initiative rolled so the order is Brannoc, Raider, Sera, Raider 2, and started. */
async function running(over: Parameters<typeof world>[0] = {}) {
  const w = world(over);
  await setUp(w);
  // the order of the rolls is the order of the combatants: Brannoc, Sera, Raider, Raider 2
  w.d20.push(18, 5, 12, 2);
  const rolled = await act(w, 'token-dm', 'roll_initiative');
  assert.equal(rolled.status, 200, JSON.stringify(rolled.body));
  const started = await act(w, 'token-dm', 'start');
  assert.equal(started.status, 200, JSON.stringify(started.body));
  return w;
}

// PARSING -----------------------------------------------------------------------------------------------------------

Deno.test('splitDamage and rollDice read the engine’s damage expressions', () => {
  assert.deepEqual(splitDamage('1d8+4'), { dice: '1d8', modifier: 4 });
  assert.deepEqual(splitDamage('2d6 + 1d4 - 1'), { dice: '2d6+1d4', modifier: -1 });
  assert.equal(
    rollDice('2d8+1d6', () => 3),
    9,
  );
  assert.equal(
    rollDice('1', () => 6),
    1,
  );
});

Deno.test('monsterAttack reads reach, range and leaves out damage that needs a condition', () => {
  const thrower: MonsterBlock = {
    ...RAIDER,
    actions: [
      {
        name: 'Spear',
        description:
          'Melee or Ranged Attack Roll: +4, reach 5 ft. or range 20/60 ft. Hit: 5 (1d6 + 2) Piercing damage, plus 2 (1d4) Piercing damage if the attack roll had Advantage.',
      },
    ],
    attacks: [
      {
        name: 'Spear',
        attackBonus: 4,
        reachOrRange: 'reach 5 ft. or range 20/60 ft.',
        damage: [
          { dice: '1d6 + 2', type: 'piercing' },
          { dice: '1d4', type: 'piercing' },
        ],
      },
    ],
  };
  const near = monsterAttack(thrower, 'spear', 5)!;
  assert.equal(near.kind, 'melee');
  assert.deepEqual(near.damage, [{ dice: '1d6', type: 'piercing', modifier: 2 }]);
  const far = monsterAttack(thrower, 'Spear', 30)!;
  assert.equal(far.kind, 'ranged');
  assert.deepEqual(far.range, { normal: 20, long: 60 });
  assert.equal(monsterAttack(thrower, 'Bite', 5), null);
});

// AUTHORISATION AND REQUESTS ---------------------------------------------------------------------------------------

Deno.test('a request needs a signed-in member, a known action and an idempotency key', async () => {
  const w = world();
  assert.equal((await call(w.deps, null, { action: 'start' })).status, 401);
  assert.equal((await call(w.deps, 'token-outsider', { action: 'start', campaignId: CAMPAIGN })).status, 403);
  assert.equal((await call(w.deps, 'token-dm', { action: 'explode', campaignId: CAMPAIGN })).status, 400);
  const noKey = await call(w.deps, 'token-dm', {
    action: 'create_combat',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    name: 'x',
  });
  assert.equal(noKey.status, 400);
  assert.match(noKey.body.error, /idempotencyKey/);
});

Deno.test('create_combat: DM only; repeating the key returns the first answer', async () => {
  const w = world();
  const body = {
    action: 'create_combat',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    name: 'Bridge',
    idempotencyKey: 'create-once',
  };
  assert.equal((await call(w.deps, 'token-player', body)).status, 403);
  const first = await call(w.deps, 'token-dm', body);
  assert.equal(first.status, 200);
  const again = await call(w.deps, 'token-dm', body);
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal(Object.keys(w.store.combats).length, 1);
  // a second combat with the same id and a new key is refused
  assert.equal((await call(w.deps, 'token-dm', { ...body, idempotencyKey: 'create-twice' })).status, 409);
});

Deno.test('a combat in another campaign is not found', async () => {
  const w = world();
  await setUp(w);
  const res = await call(w.deps, 'token-dm', {
    action: 'start',
    campaignId: OTHER_CAMPAIGN,
    combatId: COMBAT,
    version: version(w),
    idempotencyKey: key(),
  });
  assert.equal(res.status, 403);
});

Deno.test('add_combatants: characters from their sheets, monsters from the stat block, numbered; DM only', async () => {
  const w = world();
  await setUp(w);
  const brannoc = byName(w, 'Brannoc');
  assert.equal(brannoc.hpMax, 50);
  assert.equal(brannoc.hpCurrent, 39);
  assert.equal(brannoc.side, 'party');
  assert.equal(byName(w, 'Raider').ac, 12);
  assert.equal(byName(w, 'Raider 2').hpMax, 11);
  assert.deepEqual(w.store.secrets[byName(w, 'Raider').id], RAIDER);
  assert.equal(
    (await act(w, 'token-player', 'add_combatants', { combatants: [{ monsterRef: 'srd:raider' }] })).status,
    403,
  );
  assert.equal((await act(w, 'token-dm', 'add_combatants', { combatants: [{ characterId: BRANNOC_ID }] })).status, 409);
  assert.equal(
    (await act(w, 'token-dm', 'add_combatants', { combatants: [{ monsterRef: 'srd:dragon' }] })).status,
    404,
  );
});

Deno.test(
  'add_combatants: the builder names the creatures and may hide anyone, characters included (P5-5)',
  async () => {
    const w = world();
    const made = await call(w.deps, 'token-dm', {
      action: 'create_combat',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      name: 'Mourning Wood',
      idempotencyKey: key(),
    });
    assert.equal(made.status, 200);
    const added = await act(w, 'token-dm', 'add_combatants', {
      combatants: [
        { characterId: BRANNOC_ID, hidden: true },
        { monsterRef: 'srd:raider', name: 'Raider 1' },
        { monsterRef: 'srd:raider', name: 'Raider 2', hidden: true },
      ],
    });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal(byName(w, 'Brannoc').hidden, true);
    assert.equal(byName(w, 'Raider 1').hidden, false);
    assert.equal(byName(w, 'Raider 2').hidden, true);
  },
);

Deno.test('stale version: 409 with the current version, and nothing is written', async () => {
  const w = world();
  await setUp(w);
  const before = w.commits.length;
  const res = await call(w.deps, 'token-dm', {
    action: 'roll_initiative',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    version: version(w) - 1,
    idempotencyKey: key(),
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.version, version(w));
  assert.equal(w.commits.length, before);
  assert.equal(w.rolls.length, 0);
});

Deno.test(
  'every mutating action: stale version 409, spectators 403, repeated key returns the stored answer',
  async () => {
    const actions = [
      'add_combatants',
      'remove_combatant',
      'roll_initiative',
      'start',
      'next_turn',
      'move',
      'take_action',
      'attack',
      'apply_damage',
      'heal',
      'set_temp_hp',
      'apply_condition',
      'remove_condition',
      'death_save',
      'concentration_save',
      'set_hidden',
      'reorder_initiative',
      'undo_last',
      'end_combat',
    ];
    const w = await running();
    for (const action of actions) {
      const stale = await call(w.deps, 'token-dm', {
        action,
        campaignId: CAMPAIGN,
        combatId: COMBAT,
        version: version(w) + 5,
        idempotencyKey: key(),
      });
      assert.equal(stale.status, 409, `${action}: stale version`);
      const watcher = await act(w, 'token-watcher', action);
      assert.equal(watcher.status, 403, `${action}: spectator`);
    }
    // a stored key answers before anything is checked or rolled
    const raider = byName(w, 'Raider');
    const first = await call(w.deps, 'token-dm', {
      action: 'apply_damage',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      version: version(w),
      idempotencyKey: 'damage-once',
      combatantId: raider.id,
      amount: 3,
      type: 'fire',
    });
    assert.equal(first.status, 200);
    const replay = await call(w.deps, 'token-dm', {
      action: 'apply_damage',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      version: 1,
      idempotencyKey: 'damage-once',
      combatantId: raider.id,
      amount: 3,
      type: 'fire',
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.replayed, true);
    assert.deepEqual(replay.body.result, first.body.result);
    assert.equal(byName(w, 'Raider').hpCurrent, 8);
  },
);

// INITIATIVE AND TURNS ---------------------------------------------------------------------------------------------

Deno.test('roll_initiative: the server rolls with the stored bonus; a client bonus and mode are ignored', async () => {
  const w = world();
  await setUp(w);
  w.d20.push(18, 5, 12, 2);
  const res = await act(w, 'token-dm', 'roll_initiative', { bonus: 30, mode: 'advantage', total: 99 });
  assert.equal(res.status, 200);
  assert.ok(w.rolls.every(r => r.p_kind === 'initiative' && r.p_mode === 'normal'));
  assert.equal(w.rolls[0].p_bonus, 1); // Brannoc: Dexterity 12
  assert.equal(byName(w, 'Brannoc').initiative, 19);
  // monsters' rolls are hidden from the players' feed
  assert.equal(w.rolls[2].p_hidden, true);
  assert.equal(w.rolls[2].p_character, null);
});

Deno.test('roll_initiative: a player rolls only for their own character; surprise gives Disadvantage', async () => {
  const w = world();
  await setUp(w);
  const sera = byName(w, 'Sera');
  assert.equal((await act(w, 'token-player', 'roll_initiative', { combatantIds: [sera.id] })).status, 403);
  const mine = await act(w, 'token-player', 'roll_initiative');
  assert.equal(mine.status, 200);
  assert.deepEqual(
    mine.body.result.initiative.map((x: { id: string }) => x.id),
    [byName(w, 'Brannoc').id],
  );
  assert.equal((await act(w, 'token-player', 'roll_initiative', { surprised: [sera.id] })).status, 403);
  w.d20.push(15, 4);
  await act(w, 'token-dm', 'roll_initiative', { combatantIds: [sera.id], surprised: [sera.id] });
  assert.equal(w.rolls[w.rolls.length - 1].p_mode, 'disadvantage');
  assert.equal(byName(w, 'Sera').initiative, 5);
});

Deno.test('start: needs everyone’s Initiative, ranks them, and gives the first turn its resources', async () => {
  const w = world();
  await setUp(w);
  assert.equal((await act(w, 'token-dm', 'start')).status, 409);
  w.d20.push(18, 5, 12, 2);
  await act(w, 'token-dm', 'roll_initiative');
  assert.equal((await act(w, 'token-player', 'start')).status, 403);
  const res = await act(w, 'token-dm', 'start');
  assert.equal(res.status, 200);
  const c = w.store.combats[COMBAT];
  assert.equal(c.status, 'active');
  assert.equal(c.round, 1);
  assert.deepEqual(
    c.turnOrder.map(id => w.store.combatants[id].name),
    ['Brannoc', 'Raider', 'Sera', 'Raider 2'],
  );
  assert.equal(byName(w, 'Brannoc').resources.actions, 1);
  assert.equal(byName(w, 'Sera').resources.actions, 0);
  assert.equal((await act(w, 'token-dm', 'start')).status, 409);
});

Deno.test('next_turn: only the current combatant’s player or the DM; rounds advance', async () => {
  const w = await running();
  assert.equal((await act(w, 'token-sera', 'next_turn')).status, 403);
  assert.equal((await act(w, 'token-player', 'next_turn')).status, 200);
  assert.equal(w.store.combatants[current(w)].name, 'Raider');
  assert.equal(byName(w, 'Brannoc').resources.actions, 0);
  await act(w, 'token-dm', 'next_turn');
  await act(w, 'token-sera', 'next_turn');
  const res = await act(w, 'token-dm', 'next_turn');
  assert.equal(res.body.result.round, 2);
  assert.equal(w.store.combatants[current(w)].name, 'Brannoc');
});

Deno.test('P6-11: a move on a map checks each square passed through for traps; with no map, none', async () => {
  const w = await running();
  const off = await act(w, 'token-player', 'move', { path: [{ x: -1, y: 0 }] });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(w.trapChecks.length, 0);
  // the store keeps a new copy of the combat after each change
  const combat = Object.values(w.store.combats)[0];
  combat.mapId = 'f2c4b6d8-0000-4000-8000-000000000001';
  const res = await act(w, 'token-player', 'move', {
    path: [
      { x: -2, y: 0 },
      { x: -3, y: 0 },
    ],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const px = combat.grid.pxPerSquare;
  assert.deepEqual(w.trapChecks, [
    {
      actor: 'player',
      mapId: combat.mapId,
      points: [
        { x: -1.5 * px, y: 0.5 * px },
        { x: -2.5 * px, y: 0.5 * px },
      ],
      characterId: BRANNOC_ID,
      who: 'Brannoc',
    },
  ]);
  // a refused move checks nothing
  await act(w, 'token-player', 'move', { path: [-4, -5, -6, -7, -8].map(x => ({ x, y: 0 })) });
  assert.equal(w.trapChecks.length, 1);
});

// MOVEMENT AND ACTIONS -----------------------------------------------------------------------------------------------

Deno.test(
  'move: spends movement along the path, lists Opportunity Attacks, refuses too far and out of turn',
  async () => {
    const w = await running();
    // Brannoc (speed 25) leaves the Raider's reach: the Raider may make an Opportunity Attack
    const res = await act(w, 'token-player', 'move', {
      path: [
        { x: -1, y: 0 },
        { x: -2, y: 0 },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.result.feet, 10);
    assert.equal(res.body.result.movementRemainingFt, 15);
    assert.deepEqual(
      res.body.result.opportunityAttacks.map((o: { name: string }) => o.name),
      ['Raider'],
    );
    assert.equal(byName(w, 'Brannoc').x, -2);
    const far = await act(w, 'token-player', 'move', { path: [-3, -4, -5, -6].map(x => ({ x, y: 0 })) });
    assert.equal(far.status, 409);
    assert.match(far.body.error, /15 ft/);
    assert.equal(
      (await act(w, 'token-sera', 'move', { combatantId: byName(w, 'Sera').id, path: [{ x: 0, y: 2 }] })).status,
      409,
    );
    assert.equal((await act(w, 'token-player', 'move', { path: [{ x: 5, y: 5 }] })).status, 400);
  },
);

Deno.test('take_action: Disengage stops Opportunity Attacks; a second action is refused', async () => {
  const w = await running();
  assert.equal((await act(w, 'token-player', 'take_action', { choice: 'disengage' })).status, 200);
  const moved = await act(w, 'token-player', 'move', { path: [{ x: -1, y: 0 }] });
  assert.deepEqual(moved.body.result.opportunityAttacks, []);
  const again = await act(w, 'token-player', 'take_action', { choice: 'dodge' });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /No action left/);
  assert.equal(
    (await act(w, 'token-sera', 'take_action', { combatantId: byName(w, 'Sera').id, choice: 'dash' })).status,
    409,
  );
});

Deno.test('take_action: Dash adds the Speed again; Hide rolls Stealth against DC 15 on the server', async () => {
  const w = await running();
  await act(w, 'token-player', 'take_action', { choice: 'dash' });
  assert.equal(byName(w, 'Brannoc').resources.movementRemainingFt, 50);
  await act(w, 'token-player', 'next_turn');
  await act(w, 'token-dm', 'next_turn');
  w.d20.push(14);
  const hid = await act(w, 'token-sera', 'take_action', { choice: 'hide', bonus: 20 });
  assert.equal(hid.status, 200);
  const roll = w.rolls[w.rolls.length - 1];
  assert.equal(roll.p_target, 15);
  assert.notEqual(roll.p_bonus, 20);
  assert.equal(hid.body.result.hide.success, roll.p_bonus + 14 >= 15);
});

// ATTACKS ------------------------------------------------------------------------------------------------------------

Deno.test('attack: the server rolls the d20 and damage; a client bonus, mode and damage are ignored', async () => {
  const w = await running({ dice: [6] });
  const raider = byName(w, 'Raider');
  w.d20.push(9);
  const res = await act(w, 'token-player', 'attack', {
    targetId: raider.id,
    weaponId: 'longsword',
    bonus: 40,
    mode: 'advantage',
    damage: 99,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const roll = w.rolls[w.rolls.length - 1];
  assert.equal(roll.p_kind, 'attack');
  assert.equal(roll.p_mode, 'normal');
  assert.equal(roll.p_bonus, 7); // Strength +3, Proficiency +3, +1 weapon
  assert.equal(roll.p_target, null); // the Raider's armour class stays out of the roll feed
  assert.equal(res.body.result.hit, true);
  // P5-11: the d20 the server threw comes back for the 3D dice
  assert.deepEqual(res.body.result.dice, [9]);
  assert.equal(res.body.result.natural, 9);
  // 1d8 showed 6, +3 Strength +1 magic = 10 of the Raider's 11
  assert.equal(byName(w, 'Raider').hpCurrent, 1);
  assert.equal(res.body.result.healthBand, 'near_death');
  assert.equal(res.body.result.hpAfter, undefined);
  // the attack used the Attack action
  assert.equal(byName(w, 'Brannoc').resources.actions, 0);
  assert.equal(byName(w, 'Brannoc').resources.attacksRemaining, 0);
  // the public log has no hit points of the monster; the DM entry does
  const pub = w.store.log.filter(l => l.kind === 'attack');
  assert.equal(pub[0].visibility, 'public');
  assert.equal('hpAfter' in pub[0].payload, false);
  assert.equal(w.store.log.find(l => l.kind === 'attack_detail')!.payload.hpAfter, 1);
});

Deno.test(
  'attack: a second attack without one left is refused; another player cannot attack with Brannoc',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    assert.equal(
      (
        await act(w, 'token-sera', 'attack', {
          attackerId: byName(w, 'Brannoc').id,
          targetId: raider.id,
          weaponId: 'longsword',
        })
      ).status,
      403,
    );
    w.d20.push(2);
    assert.equal((await act(w, 'token-player', 'attack', { targetId: raider.id, weaponId: 'longsword' })).status, 200);
    const second = await act(w, 'token-player', 'attack', { targetId: raider.id, weaponId: 'longsword' });
    assert.equal(second.status, 409);
    assert.match(second.body.error, /No action left/);
  },
);

Deno.test(
  'attack: out of turn is refused unless it is a Reaction; an Opportunity Attack uses the Reaction',
  async () => {
    const w = await running();
    const brannoc = byName(w, 'Brannoc');
    const raider = byName(w, 'Raider');
    const out = await act(w, 'token-dm', 'attack', { attackerId: raider.id, targetId: brannoc.id, weaponId: 'Club' });
    assert.equal(out.status, 409);
    w.d20.push(15);
    const oa = await act(w, 'token-dm', 'attack', {
      attackerId: raider.id,
      targetId: brannoc.id,
      weaponId: 'Club',
      reaction: true,
    });
    assert.equal(oa.status, 200, JSON.stringify(oa.body));
    assert.equal(byName(w, 'Raider').resources.reactions, 0);
    // the monster's roll is hidden and not linked to a character
    assert.equal(w.rolls[w.rolls.length - 1].p_hidden, true);
    const twice = await act(w, 'token-dm', 'attack', {
      attackerId: raider.id,
      targetId: brannoc.id,
      weaponId: 'Club',
      reaction: true,
    });
    assert.equal(twice.status, 409);
  },
);

Deno.test('a hidden character’s rolls are hidden and keep its name out of the roll feed (P5-6)', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  const raider = byName(w, 'Raider');
  assert.equal((await act(w, 'token-dm', 'set_hidden', { combatantId: brannoc.id, hidden: true })).status, 200);
  // while hidden, the character does not exist for its player: the DM runs it
  assert.equal((await act(w, 'token-player', 'attack', { targetId: raider.id, weaponId: 'longsword' })).status, 404);
  const res = await act(w, 'token-dm', 'attack', {
    attackerId: brannoc.id,
    targetId: raider.id,
    weaponId: 'longsword',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const roll = w.rolls[w.rolls.length - 1];
  assert.equal(roll.p_hidden, true);
  assert.ok(!roll.p_label.includes('Brannoc'), roll.p_label);
  assert.ok(roll.p_label.startsWith('Someone'), roll.p_label);
});

Deno.test('attack: out of reach is refused before any dice are rolled', async () => {
  const w = await running();
  const far = byName(w, 'Raider 2');
  const before = w.rolls.length;
  const res = await act(w, 'token-player', 'attack', { targetId: far.id, weaponId: 'longsword' });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /reach/);
  assert.equal(w.rolls.length, before);
});

Deno.test(
  'attack: a natural 20 doubles the dice; a character at 0 falls Unconscious and is mirrored as dying',
  async () => {
    const w = await running({ dice: [4, 4] });
    const brannoc = byName(w, 'Brannoc');
    await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 36, type: 'slashing' });
    await act(w, 'token-player', 'next_turn');
    w.d20.push(20);
    const res = await act(w, 'token-dm', 'attack', { targetId: brannoc.id, weaponId: 'Club' });
    assert.equal(res.status, 200);
    assert.equal(res.body.result.critical, true);
    // 2d4 showed 4 + 4, +1 = 9 against 3 hit points left
    assert.equal(byName(w, 'Brannoc').hpCurrent, 0);
    assert.deepEqual(byName(w, 'Brannoc').deathSaves, { status: 'dying', successes: 0, failures: 0 });
    assert.ok(byName(w, 'Brannoc').conditions.includes('unconscious'));
  },
);

Deno.test(
  'preview_attack: the engine’s odds; a monster’s odds are hidden from players when the DM says so',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    const p = await call(w.deps, 'token-player', {
      action: 'preview_attack',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      attackerId: byName(w, 'Brannoc').id,
      targetId: raider.id,
      weaponId: 'longsword',
    });
    assert.equal(p.status, 200);
    assert.equal(p.body.chance, 0.8); // +7 against AC 12
    assert.equal(p.body.targetAc, undefined);
    // P5-6: the tooltip names the weapon and its bonus
    assert.equal(p.body.weapon, 'Longsword +1');
    assert.equal(p.body.bonus, 7);
    w.store.combats[COMBAT].settings.showMonsterOdds = false;
    const masked = await call(w.deps, 'token-player', {
      action: 'preview_attack',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      attackerId: byName(w, 'Brannoc').id,
      targetId: raider.id,
      weaponId: 'longsword',
    });
    assert.equal(masked.body.chance, null);
    assert.equal(masked.body.critChance, null);
    // the bonus and the reasons are still shown
    assert.equal(masked.body.bonus, 7);
    assert.ok(Array.isArray(masked.body.mode.reasons));
    const dm = await call(w.deps, 'token-dm', {
      action: 'preview_attack',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      attackerId: byName(w, 'Brannoc').id,
      targetId: raider.id,
      weaponId: 'longsword',
    });
    assert.equal(dm.body.targetAc, 12);
  },
);

Deno.test('Weapon Mastery: Sera has unlocked Sap, so a hit marks the target until her next turn', async () => {
  const w = await running();
  await act(w, 'token-player', 'next_turn');
  await act(w, 'token-dm', 'next_turn');
  // Sera's longsword has the Sap mastery in the fixture; she has unlocked it
  const raider = byName(w, 'Raider');
  await act(w, 'token-dm', 'move', { combatantId: raider.id, path: [{ x: 1, y: 1 }], forced: true });
  w.d20.push(15);
  const res = await act(w, 'token-sera', 'attack', { targetId: raider.id, weaponId: 'longsword' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.mastery?.kind, 'sap');
  assert.equal(w.store.combats[COMBAT].marks.length, 1);
  // the Raider's next attack has Disadvantage
  await act(w, 'token-sera', 'next_turn');
  await act(w, 'token-dm', 'next_turn');
  await act(w, 'token-player', 'next_turn');
  const preview = await call(w.deps, 'token-dm', {
    action: 'preview_attack',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    attackerId: raider.id,
    targetId: byName(w, 'Sera').id,
    weaponId: 'Club',
  });
  assert.equal(preview.body.mode.mode, 'disadvantage');
  // it ends at the start of Sera's next turn
  await act(w, 'token-dm', 'next_turn');
  assert.equal(w.store.combats[COMBAT].marks.length, 0);
});

Deno.test(
  'P6-10: in darkness, an attacker without Darkvision has Disadvantage, with the reason; a torch ends it',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    // the Raider (made up) sees in the dark; Brannoc's sheet has no senses
    w.store.secrets[raider.id] = { ...RAIDER, senses: ['Darkvision 60 ft.'] };
    w.store.light = { ambient: 'dark', lights: [] };
    const preview = () =>
      call(w.deps, 'token-player', {
        action: 'preview_attack',
        campaignId: CAMPAIGN,
        combatId: COMBAT,
        attackerId: byName(w, 'Brannoc').id,
        targetId: raider.id,
        weaponId: 'longsword',
      });
    const dark = await preview();
    assert.equal(dark.status, 200, JSON.stringify(dark.body));
    assert.equal(dark.body.mode.mode, 'disadvantage');
    assert.ok(
      dark.body.mode.reasons.some((r: { text: string }) => r.text === 'You cannot see the target in darkness'),
      JSON.stringify(dark.body.mode.reasons),
    );
    // a torch in the Raider's square (squares are 70 pixels): both stand in its Bright Light
    w.store.light = { ambient: 'dark', lights: [{ x: 105, y: 35, brightFt: 20, dimFt: 20 }] };
    const lit = await preview();
    assert.equal(lit.body.mode.mode, 'normal');
    assert.equal(lit.body.mode.reasons.length, 0);
    // and a map in Bright Light is no different from one without light at all
    w.store.light = { ambient: 'bright', lights: [] };
    assert.equal((await preview()).body.mode.mode, 'normal');
  },
);

// HEALTH, CONDITIONS AND SAVES -----------------------------------------------------------------------------------

Deno.test('apply_damage, heal and set_temp_hp: DM only, through the engine', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  assert.equal((await act(w, 'token-player', 'heal', { combatantId: brannoc.id, amount: 5 })).status, 403);
  await act(w, 'token-dm', 'set_temp_hp', { combatantId: brannoc.id, amount: 5 });
  assert.equal(byName(w, 'Brannoc').hpTemp, 5);
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 8, type: 'fire' });
  assert.equal(byName(w, 'Brannoc').hpTemp, 0);
  assert.equal(byName(w, 'Brannoc').hpCurrent, 36);
  await act(w, 'token-dm', 'heal', { combatantId: brannoc.id, amount: 100 });
  assert.equal(byName(w, 'Brannoc').hpCurrent, 50);
});

Deno.test('a monster at 0 hit points is defeated and skipped', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  await act(w, 'token-dm', 'apply_damage', { combatantId: raider.id, amount: 20, type: 'fire' });
  assert.equal(byName(w, 'Raider').defeated, true);
  await act(w, 'token-player', 'next_turn');
  assert.equal(w.store.combatants[current(w)].name, 'Sera');
});

Deno.test('conditions: DM only, checked against the list; Incapacitated ends Concentration', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  assert.equal(
    (await act(w, 'token-player', 'apply_condition', { combatantId: brannoc.id, condition: 'prone' })).status,
    403,
  );
  assert.equal(
    (await act(w, 'token-dm', 'apply_condition', { combatantId: brannoc.id, condition: 'sleepy' })).status,
    400,
  );
  await act(w, 'token-player', 'take_action', { choice: 'other', label: 'Magic', concentrationSpell: 'bless' });
  assert.equal(byName(w, 'Brannoc').concentration?.spellId, 'bless');
  const res = await act(w, 'token-dm', 'apply_condition', { combatantId: brannoc.id, condition: 'stunned' });
  assert.equal(res.body.result.concentrationEnded, true);
  await act(w, 'token-dm', 'remove_condition', { combatantId: brannoc.id, condition: 'stunned' });
  assert.deepEqual(byName(w, 'Brannoc').conditions, []);
});

Deno.test('concentration_save: due after damage, rolled by the server against the DC', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  assert.equal((await act(w, 'token-player', 'concentration_save', { combatantId: brannoc.id })).status, 409);
  await act(w, 'token-player', 'take_action', { choice: 'other', label: 'Magic', concentrationSpell: 'bless' });
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 24, type: 'fire' });
  assert.equal(byName(w, 'Brannoc').concentration?.pendingDc, 12);
  w.d20.push(3);
  const res = await act(w, 'token-player', 'concentration_save', { combatantId: brannoc.id, bonus: 30 });
  assert.equal(res.status, 200);
  assert.equal(w.rolls[w.rolls.length - 1].p_target, 12);
  assert.equal(res.body.result.kept, false);
  assert.equal(byName(w, 'Brannoc').concentration, null);
});

Deno.test('death_save: only for the dying current combatant, once a turn; three successes make it stable', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  assert.equal((await act(w, 'token-player', 'death_save')).status, 409);
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 39, type: 'fire' });
  w.d20.push(12, 13, 14);
  assert.equal((await act(w, 'token-sera', 'death_save')).status, 403);
  assert.equal((await act(w, 'token-player', 'death_save')).body.result.outcome, 'success');
  assert.equal((await act(w, 'token-player', 'death_save')).status, 409);
  for (let turn = 0; turn < 2; turn++) {
    for (let i = 0; i < 4; i++) await act(w, i === 0 ? 'token-player' : 'token-dm', 'next_turn');
    await act(w, 'token-player', 'death_save');
  }
  assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'stable');
});

Deno.test('set_hidden, reorder_initiative, remove_combatant and end_combat are the DM’s', async () => {
  const w = await running();
  const raider2 = byName(w, 'Raider 2');
  assert.equal((await act(w, 'token-player', 'set_hidden', { combatantId: raider2.id, hidden: true })).status, 403);
  assert.equal((await act(w, 'token-dm', 'set_hidden', { combatantId: raider2.id, hidden: true })).status, 200);
  // a hidden combatant does not exist for players
  assert.equal((await act(w, 'token-player', 'attack', { targetId: raider2.id, weaponId: 'longsword' })).status, 404);
  const order = [...w.store.combats[COMBAT].turnOrder].reverse();
  assert.equal((await act(w, 'token-player', 'reorder_initiative', { order })).status, 403);
  assert.equal((await act(w, 'token-dm', 'reorder_initiative', { order: order.slice(1) })).status, 400);
  assert.equal((await act(w, 'token-dm', 'reorder_initiative', { order })).status, 200);
  assert.equal(w.store.combatants[current(w)].name, 'Brannoc');
  assert.equal((await act(w, 'token-dm', 'remove_combatant', { combatantId: raider2.id })).status, 200);
  assert.equal(byName(w, 'Raider 2').removed, true);
  assert.equal((await act(w, 'token-player', 'end_combat')).status, 403);
  assert.equal((await act(w, 'token-dm', 'end_combat')).status, 200);
  assert.equal(w.store.combats[COMBAT].status, 'ended');
  assert.equal((await act(w, 'token-player', 'next_turn')).status, 409);
});

// UNDO -----------------------------------------------------------------------------------------------------------

Deno.test('undo_last: an attack is undone, restoring hit points and the action economy, once', async () => {
  const w = await running({ dice: [6] });
  const raider = byName(w, 'Raider');
  w.d20.push(15);
  await act(w, 'token-player', 'attack', { targetId: raider.id, weaponId: 'longsword' });
  assert.equal(byName(w, 'Raider').hpCurrent, 1);
  assert.equal(byName(w, 'Brannoc').resources.actions, 0);
  assert.equal((await act(w, 'token-player', 'undo_last')).status, 403);
  const undo = await act(w, 'token-dm', 'undo_last');
  assert.equal(undo.status, 200);
  assert.equal(undo.body.result.undone, 'attack');
  assert.equal(byName(w, 'Raider').hpCurrent, 11);
  assert.equal(byName(w, 'Brannoc').resources.actions, 1);
  // the log keeps the attack and adds the undo
  assert.deepEqual(
    w.store.log.slice(-3).map(l => l.kind),
    ['attack', 'attack_detail', 'undo'],
  );
  assert.equal((await act(w, 'token-dm', 'undo_last')).status, 409);
});

Deno.test('undo_last: undoing add_combatants removes them again', async () => {
  const w = world();
  await setUp(w);
  await act(w, 'token-dm', 'add_combatants', { combatants: [{ monsterRef: 'srd:raider' }] });
  assert.ok(byName(w, 'Raider 3'));
  await act(w, 'token-dm', 'undo_last');
  assert.equal(byName(w, 'Raider 3'), undefined);
});

// THE SCRIPTED COMBAT --------------------------------------------------------------------------------------------

Deno.test(
  'a scripted combat: create, two characters and two monsters, Initiative, three rounds of attacks, end',
  async () => {
    const w = await running({ dice: Array(40).fill(3) });
    const id = (name: string) => byName(w, name).id;
    for (let round = 1; round <= 3; round++) {
      assert.equal(w.store.combats[COMBAT].round, round);
      // Brannoc swings at the Raider next to him
      w.d20.push(14);
      if (!byName(w, 'Raider').defeated) {
        assert.equal(
          (await act(w, 'token-player', 'attack', { targetId: id('Raider'), weaponId: 'longsword' })).status,
          200,
        );
      }
      await act(w, 'token-player', 'next_turn');
      // the Raider hits back if it still can
      if (w.store.combatants[current(w)].name === 'Raider') {
        w.d20.push(12);
        assert.equal((await act(w, 'token-dm', 'attack', { targetId: id('Brannoc'), weaponId: 'Club' })).status, 200);
        await act(w, 'token-dm', 'next_turn');
      }
      // Sera walks up to the second Raider and attacks when she reaches it
      const sera = byName(w, 'Sera');
      if (round === 1) {
        const path = [1, 2, 3, 4, 5].map(n => ({ x: n, y: Math.min(n + 1, 5) }));
        assert.equal((await act(w, 'token-sera', 'move', { path })).status, 200);
      }
      if (sera.x !== null && !byName(w, 'Raider 2').defeated) {
        w.d20.push(16);
        await act(w, 'token-sera', 'attack', { targetId: id('Raider 2'), weaponId: 'longsword' });
      }
      await act(w, 'token-sera', 'next_turn');
      if (w.store.combatants[current(w)].name === 'Raider 2') {
        w.d20.push(8);
        await act(w, 'token-dm', 'attack', { targetId: id('Sera'), weaponId: 'Club' });
        await act(w, 'token-dm', 'next_turn');
      }
    }
    assert.equal(byName(w, 'Raider').defeated, true);
    assert.equal(byName(w, 'Raider 2').defeated, true);
    const ended = await act(w, 'token-dm', 'end_combat');
    assert.equal(ended.status, 200);
    assert.equal(w.store.combats[COMBAT].status, 'ended');
    // every write went through combat_commit, each with its own key, and the version counted them
    const keysUsed = new Set(w.commits.map(c => c.key));
    assert.equal(keysUsed.size, w.commits.length);
    assert.equal(version(w), w.commits.length);
    assert.ok(w.store.log.some(l => l.kind === 'attack' && l.payload.hit === true));
  },
);

// P5-7: THE DM'S CONTROLS ------------------------------------------------------------------------------------------

Deno.test(
  'apply_damage takes several types at once; preview_damage shows the result without applying it (P5-7)',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    // the raider resists fire for this test
    w.store.secrets[raider.id] = { ...RAIDER, damageResistances: ['fire'] };
    const parts = [
      { amount: 3, type: 'slashing' },
      { amount: 4, type: 'fire' },
    ];
    const preview = await call(w.deps, 'token-dm', {
      action: 'preview_damage',
      campaignId: CAMPAIGN,
      combatId: COMBAT,
      combatantId: raider.id,
      parts,
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body.byType, { slashing: 3, fire: 2 });
    assert.equal(preview.body.hpAfter, 11 - 5);
    assert.equal(byName(w, 'Raider').hpCurrent, 11, 'a preview changes nothing');
    assert.equal(
      (
        await call(w.deps, 'token-player', {
          action: 'preview_damage',
          campaignId: CAMPAIGN,
          combatId: COMBAT,
          combatantId: raider.id,
          parts,
        })
      ).status,
      403,
    );
    const res = await act(w, 'token-dm', 'apply_damage', { combatantId: raider.id, parts });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(byName(w, 'Raider').hpCurrent, 6);
    assert.deepEqual(res.body.result.byType, { slashing: 3, fire: 2 });
  },
);

Deno.test('set_hp: the DM edits hit points directly; a monster at 0 is defeated (P5-7)', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  assert.equal((await act(w, 'token-player', 'set_hp', { combatantId: raider.id, hp: 3 })).status, 403);
  assert.equal((await act(w, 'token-dm', 'set_hp', { combatantId: raider.id, hp: 99 })).status, 400);
  assert.equal((await act(w, 'token-dm', 'set_hp', { combatantId: raider.id, hp: 4 })).status, 200);
  assert.equal(byName(w, 'Raider').hpCurrent, 4);
  await act(w, 'token-dm', 'set_hp', { combatantId: raider.id, hp: 0 });
  assert.equal(byName(w, 'Raider').defeated, true);
  const pub = w.store.log.filter(l => l.kind === 'set_hp' && l.visibility === 'public');
  assert.ok(
    pub.every(l => !('hp' in l.payload)),
    'players see a band for a monster, not its hit points',
  );
});

Deno.test('a condition for one round ends when the turn it was applied on comes round again (P5-7)', async () => {
  const w = await running();
  const sera = byName(w, 'Sera');
  const res = await act(w, 'token-dm', 'apply_condition', {
    combatantId: sera.id,
    condition: 'frightened',
    duration: { rounds: 1 },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(byName(w, 'Sera').conditions, ['frightened']);
  assert.equal(w.store.combats[COMBAT].marks.length, 1);
  // Brannoc's turn → Raider → Sera → Raider 2 → Brannoc again: it ends as Brannoc's next turn starts
  for (let i = 0; i < 3; i++) await act(w, 'token-dm', 'next_turn');
  assert.deepEqual(byName(w, 'Sera').conditions, ['frightened']);
  await act(w, 'token-dm', 'next_turn');
  assert.deepEqual(byName(w, 'Sera').conditions, []);
  assert.equal(w.store.combats[COMBAT].marks.length, 0);
  assert.ok(w.store.log.some(l => l.kind === 'condition_ended' && l.visibility === 'public'));
});

Deno.test(
  'a condition until the end of a named combatant’s turn, and removing it removes its timer (P5-7)',
  async () => {
    const w = await running();
    const sera = byName(w, 'Sera');
    const raider = byName(w, 'Raider');
    await act(w, 'token-dm', 'apply_condition', {
      combatantId: sera.id,
      condition: 'prone',
      duration: { untilTurnEndOf: raider.id },
    });
    await act(w, 'token-dm', 'next_turn'); // Brannoc's turn ends: the raider's begins
    assert.deepEqual(byName(w, 'Sera').conditions, ['prone']);
    await act(w, 'token-dm', 'next_turn'); // the raider's turn ends
    assert.deepEqual(byName(w, 'Sera').conditions, []);
    await act(w, 'token-dm', 'apply_condition', {
      combatantId: sera.id,
      condition: 'blinded',
      duration: { rounds: 3 },
    });
    await act(w, 'token-dm', 'remove_condition', { combatantId: sera.id, condition: 'blinded' });
    assert.equal(w.store.combats[COMBAT].marks.length, 0);
  },
);

Deno.test(
  'a repeated save falls due at the end of the target’s turn; a success ends the condition (P5-7)',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    const applied = await act(w, 'token-dm', 'apply_condition', {
      combatantId: raider.id,
      condition: 'paralyzed',
      save: { ability: 'con', dc: 12 },
    });
    const markId = applied.body.result.markId as string;
    assert.ok(markId);
    await act(w, 'token-dm', 'next_turn'); // Brannoc → the raider
    const ended = await act(w, 'token-dm', 'next_turn'); // the raider's turn ends: its save is due
    assert.deepEqual(
      ended.body.result.conditionSaves.map((s: { markId: string; dc: number }) => [s.markId, s.dc]),
      [[markId, 12]],
    );
    assert.ok(w.store.log.some(l => l.kind === 'save_due' && l.visibility === 'dm'));
    // 4 + 1 (its Constitution save) fails and keeps it; 15 + 1 succeeds and ends it
    w.d20.push(4);
    const fail = await act(w, 'token-dm', 'condition_save', { markId });
    assert.equal(fail.body.result.saved, false);
    assert.deepEqual(byName(w, 'Raider').conditions, ['paralyzed']);
    w.d20.push(15);
    const ok = await act(w, 'token-dm', 'condition_save', { markId });
    assert.equal(ok.body.result.saved, true);
    assert.deepEqual(byName(w, 'Raider').conditions, []);
    assert.equal(w.store.combats[COMBAT].marks.length, 0);
  },
);

const SPITTER: MonsterBlock = {
  ...RAIDER,
  actions: [
    ...(RAIDER.actions ?? []),
    {
      name: 'Acid Spit',
      description:
        'Dexterity Saving Throw: DC 12, each creature in a 15-foot Line. Failure: 7 (2d6) Acid damage, and the target has the Prone condition. Success: Half damage only.',
    },
    { name: 'Multiattack', description: 'The raider makes two Club attacks.' },
  ],
  attacks: [
    ...(RAIDER.attacks ?? []),
    { name: 'Acid Spit', damage: [{ dice: '2d6', type: 'acid' }], saveDc: 12, saveAbility: 'dex' },
  ],
};

Deno.test(
  'save_action: one damage roll, a save for each target, half on a success, the condition on a failure (P5-7)',
  async () => {
    const w = await running({ dice: [4, 4] });
    const raider = byName(w, 'Raider');
    w.store.secrets[raider.id] = SPITTER;
    await act(w, 'token-dm', 'next_turn'); // the raider's turn
    const brannoc = byName(w, 'Brannoc');
    const sera = byName(w, 'Sera');
    const before = { brannoc: brannoc.hpCurrent, sera: sera.hpCurrent };
    w.d20.push(2, 19); // Brannoc fails, Sera saves
    const res = await act(w, 'token-dm', 'save_action', {
      attackerId: raider.id,
      actionName: 'Acid Spit',
      targetIds: [brannoc.id, sera.id],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [b, s] = res.body.result.outcomes as { saved: boolean; damage: number; conditions: string[] }[];
    assert.deepEqual([b.saved, b.damage, b.conditions], [false, 8, ['prone']]);
    assert.deepEqual([s.saved, s.damage, s.conditions], [true, 4, []]);
    assert.equal(byName(w, 'Brannoc').hpCurrent, before.brannoc - 8);
    assert.equal(byName(w, 'Sera').hpCurrent, before.sera - 4);
    assert.ok(byName(w, 'Brannoc').conditions.includes('prone'));
    // it used the raider's action
    assert.equal(
      (
        await act(w, 'token-dm', 'save_action', {
          attackerId: raider.id,
          actionName: 'Acid Spit',
          targetIds: [sera.id],
        })
      ).status,
      409,
    );
    // the DC and the dice stay in the DM's log
    assert.ok(w.store.log.some(l => l.kind === 'save_action_detail' && l.visibility === 'dm'));
    assert.ok(
      w.store.log.filter(l => l.kind === 'save_result').every(l => l.visibility === 'public' && !('dc' in l.payload)),
    );
  },
);

Deno.test('Multiattack: a monster’s Attack action gives the attacks its Multiattack lists (P5-7)', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  w.store.secrets[raider.id] = SPITTER;
  await act(w, 'token-dm', 'next_turn'); // the raider's turn starts with two attacks per Attack action
  const sera = byName(w, 'Sera');
  await act(w, 'token-dm', 'move', { combatantId: raider.id, path: [{ x: sera.x!, y: sera.y! - 1 }], forced: true });
  w.d20.push(2, 2, 2);
  const first = await act(w, 'token-dm', 'attack', { attackerId: raider.id, targetId: sera.id, weaponId: 'Club' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const second = await act(w, 'token-dm', 'attack', { attackerId: raider.id, targetId: sera.id, weaponId: 'Club' });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(
    (await act(w, 'token-dm', 'attack', { attackerId: raider.id, targetId: sera.id, weaponId: 'Club' })).status,
    409,
  );
});

Deno.test('a hidden roll: the DM’s attack is logged for the DM only (P5-7)', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  await act(w, 'token-dm', 'next_turn');
  const sera = byName(w, 'Sera');
  await act(w, 'token-dm', 'move', { combatantId: raider.id, path: [{ x: sera.x!, y: sera.y! - 1 }], forced: true });
  w.d20.push(15);
  const res = await act(w, 'token-dm', 'attack', {
    attackerId: raider.id,
    targetId: sera.id,
    weaponId: 'Club',
    hidden: true,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const entry = w.store.log.filter(l => l.kind === 'attack').pop()!;
  assert.equal(entry.visibility, 'dm');
});

Deno.test('log_action spends the bonus action or reaction; set_notes keeps the stat block (P5-7)', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  await act(w, 'token-dm', 'next_turn');
  const bonus = await act(w, 'token-dm', 'log_action', {
    combatantId: raider.id,
    kind: 'bonus',
    name: 'Nimble Escape',
  });
  assert.equal(bonus.status, 200, JSON.stringify(bonus.body));
  assert.equal(
    (await act(w, 'token-dm', 'log_action', { combatantId: raider.id, kind: 'bonus', name: 'Again' })).status,
    409,
  );
  assert.equal(
    (await act(w, 'token-dm', 'log_action', { combatantId: raider.id, kind: 'legendary', name: 'Tail' })).status,
    200,
  );
  assert.equal(
    (await act(w, 'token-dm', 'log_action', { combatantId: raider.id, kind: 'reaction', name: 'Parry' })).status,
    200,
  );
  assert.equal(
    (await act(w, 'token-dm', 'log_action', { combatantId: raider.id, kind: 'reaction', name: 'Parry' })).status,
    409,
  );
  assert.equal(
    (await act(w, 'token-player', 'log_action', { combatantId: raider.id, kind: 'other', name: 'x' })).status,
    403,
  );
  const notes = await act(w, 'token-dm', 'set_notes', { combatantId: raider.id, notes: 'Flees at half hit points' });
  assert.equal(notes.status, 200);
  assert.deepEqual(w.store.secrets[raider.id], RAIDER);
});

Deno.test('a player’s move that gives the DM an Opportunity Attack to confirm is in the DM’s log (P5-7)', async () => {
  const w = await running();
  const raider = byName(w, 'Raider');
  const brannoc = byName(w, 'Brannoc');
  await act(w, 'token-dm', 'move', {
    combatantId: raider.id,
    path: [{ x: brannoc.x! + 1, y: brannoc.y! }],
    forced: true,
  });
  const moved = await act(w, 'token-player', 'move', { path: [{ x: brannoc.x! - 1, y: brannoc.y! }] });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const prompt = w.store.log.filter(l => l.kind === 'opportunity').pop();
  assert.ok(prompt);
  assert.equal(prompt.visibility, 'dm');
  assert.deepEqual(
    (prompt.payload.attackers as { combatantId: string }[]).map(a => a.combatantId),
    [raider.id],
  );
});

// P5-8: TERRAIN, OBSTACLES AND COVER -------------------------------------------------------------------------------
// The grid is 70 pixels a square. Brannoc (0,0), Sera (0,1), the Raider (1,0), Raider 2 (6,6); Brannoc's turn.

/** A rectangle of squares, in pixels. */
const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0 * 70, y: y0 * 70 },
  { x: x1 * 70, y: y0 * 70 },
  { x: x1 * 70, y: y1 * 70 },
  { x: x0 * 70, y: y1 * 70 },
];

Deno.test('move: Difficult Terrain costs double, and the cost is the function’s, not the client’s (P5-8)', async () => {
  const w = await running();
  w.store.features = [{ kind: 'difficult_terrain', points: box(2, 0, 5, 6) }];
  const res = await act(w, 'token-player', 'move', {
    path: [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.feet, 25); // 5, then 10 and 10 in the bog
  assert.equal(res.body.result.movementRemainingFt, 0);
});

Deno.test('move: through an enemy is refused; through an ally is fine, but not ending there (P5-8)', async () => {
  const w = await running();
  const through = await act(w, 'token-player', 'move', {
    path: [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  });
  assert.equal(through.status, 409);
  assert.equal(through.body.error, 'A creature is in the way');
  const onSera = await act(w, 'token-player', 'move', { path: [{ x: 0, y: 1 }] });
  assert.equal(onSera.status, 409);
  assert.match(onSera.body.error, /cannot end your move/);
  const past = await act(w, 'token-player', 'move', {
    path: [
      { x: 0, y: 1 },
      { x: 0, y: 2 },
    ],
  });
  assert.equal(past.status, 200, JSON.stringify(past.body));
  assert.equal(past.body.result.feet, 10);
});

Deno.test('move: an obstacle blocks the way; a forced move by the DM is not priced (P5-8)', async () => {
  const w = await running();
  w.store.features = [
    {
      kind: 'obstacle',
      points: [
        { x: 140, y: 0 },
        { x: 140, y: 700 },
      ],
      cover: 'total',
    },
  ];
  const res = await act(w, 'token-player', 'move', {
    path: [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ],
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'An obstacle is in the way');
  assert.equal(byName(w, 'Brannoc').x, 0);
});

Deno.test(
  'attack: an obstacle between gives its cover to the preview and the roll; the DM can only add (P5-8)',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    w.store.features = [
      {
        kind: 'obstacle',
        points: [
          { x: 70, y: 10 },
          { x: 70, y: 60 },
        ],
        cover: 'half',
      },
    ];
    const preview = (cover?: string) =>
      call(w.deps, 'token-dm', {
        action: 'preview_attack',
        campaignId: CAMPAIGN,
        combatId: COMBAT,
        attackerId: byName(w, 'Brannoc').id,
        targetId: raider.id,
        weaponId: 'longsword',
        cover,
      });
    const half = await preview();
    assert.equal(half.status, 200, JSON.stringify(half.body));
    assert.equal(half.body.cover, 'half');
    assert.equal(half.body.chance, 0.7); // +7 against AC 12 + 2
    assert.equal(half.body.targetAc, 14);
    assert.equal((await preview('three_quarters')).body.cover, 'three_quarters');
    // a lower word from the DM changes nothing
    assert.equal((await preview('none')).body.cover, 'half');
  },
);

Deno.test('attack: a creature in the way gives Half Cover (P5-8)', async () => {
  const w = await running();
  // Raider 2 stands two squares beyond the first: the first is in the way
  w.store.combatants[byName(w, 'Raider 2').id].x = 2;
  w.store.combatants[byName(w, 'Raider 2').id].y = 0;
  const p = await call(w.deps, 'token-dm', {
    action: 'preview_attack',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    attackerId: byName(w, 'Brannoc').id,
    targetId: byName(w, 'Raider 2').id,
    weaponId: 'longsword',
  });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.cover, 'half');
});

Deno.test('save_action: cover helps a Dexterity save; Total Cover keeps a target out of it (P5-8)', async () => {
  const w = await running({ dice: [4, 4] });
  const raider = byName(w, 'Raider');
  w.store.secrets[raider.id] = SPITTER;
  await act(w, 'token-dm', 'next_turn'); // the raider's turn
  const brannoc = byName(w, 'Brannoc');
  // half cover between the raider (1,0) and Brannoc (0,0)
  w.store.features = [
    {
      kind: 'obstacle',
      points: [
        { x: 70, y: 10 },
        { x: 70, y: 60 },
      ],
      cover: 'half',
    },
  ];
  w.d20.push(9);
  const res = await act(w, 'token-dm', 'save_action', {
    attackerId: raider.id,
    actionName: 'Acid Spit',
    targetIds: [brannoc.id],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const withCover = w.rolls.at(-1)!.p_bonus;

  const w2 = await running({ dice: [4, 4] });
  w2.store.secrets[byName(w2, 'Raider').id] = SPITTER;
  await act(w2, 'token-dm', 'next_turn');
  w2.store.features = [
    {
      kind: 'obstacle',
      points: [
        { x: 70, y: 10 },
        { x: 70, y: 60 },
      ],
      cover: 'total',
    },
  ];
  const hpBefore = byName(w2, 'Brannoc').hpCurrent;
  const out = await act(w2, 'token-dm', 'save_action', {
    attackerId: byName(w2, 'Raider').id,
    actionName: 'Acid Spit',
    targetIds: [byName(w2, 'Brannoc').id],
  });
  assert.equal(out.body.result.outcomes[0].cover, 'total');
  assert.equal(out.body.result.outcomes[0].damage, 0);
  assert.equal(byName(w2, 'Brannoc').hpCurrent, hpBefore);

  // the same save without cover has a bonus 2 lower
  const w3 = await running({ dice: [4, 4] });
  w3.store.secrets[byName(w3, 'Raider').id] = SPITTER;
  await act(w3, 'token-dm', 'next_turn');
  w3.d20.push(9);
  await act(w3, 'token-dm', 'save_action', {
    attackerId: byName(w3, 'Raider').id,
    actionName: 'Acid Spit',
    targetIds: [byName(w3, 'Brannoc').id],
  });
  assert.equal(withCover - w3.rolls.at(-1)!.p_bonus, 2);
});

// SPELLS (P5-9) -------------------------------------------------------------------------------------------------------

/** Running, and the DM ends turns until it is Sera's (the order is Brannoc, Raider, Sera, Raider 2). */
async function serasTurn(over: Parameters<typeof world>[0] = {}) {
  const w = await running(over);
  for (let i = 0; i < 2; i++) assert.equal((await act(w, 'token-dm', 'next_turn')).status, 200);
  assert.equal(current(w), byName(w, 'Sera').id);
  return w;
}

Deno.test('P5-9: an area spell hits everyone in it; each saves; damage is rolled once; half on a success', async () => {
  // six 6s of damage first (36), then the saves in the order of the combatants: Brannoc and Sera roll d20s, the
  // Raider's save is rolled by the server (a player cast it) from the dice
  const w = await serasTurn({ dice: [6, 6, 6, 6, 6, 6, 1] });
  w.d20.push(2, 15);
  const raider = byName(w, 'Raider');
  // the sphere's centre is the corner between Brannoc (0,0), Sera (0,1) and the Raider (1,0)
  const preview = await call(w.deps, 'token-sera', {
    action: 'preview_spell',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    spell: 'Emberburst',
    area: { origin: { x: 1, y: 1 }, direction: 0 },
  });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.deepEqual(
    preview.body.targets.map((t: { name: string }) => t.name),
    ['Brannoc', 'Sera', 'Raider'],
  );
  assert.deepEqual(preview.body.save, { ability: 'dex', dc: 10 });
  assert.equal(JSON.stringify(preview.body).includes('armourClass'), false);

  const r = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Emberburst',
    area: { origin: { x: 1, y: 1 }, direction: 0 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(w.spent, [{ token: 'token-sera', characterId: SERA_ID, spell: 'Emberburst', slotLevel: 3 }]);
  const out = r.body.result.outcomes as { name: string; saved: boolean; damage: number; total?: number }[];
  assert.deepEqual(
    out.map(o => [o.name, o.saved, o.damage]),
    [
      ['Brannoc', false, 36],
      ['Sera', true, 18],
      ['Raider', false, 36],
    ],
  );
  // a player sees the characters' totals, never the monster's
  assert.equal(typeof out[0].total, 'number');
  assert.equal('total' in out[2], false);
  assert.equal(byName(w, 'Raider').hpCurrent, 0);
  assert.equal(byName(w, 'Raider').id, raider.id);
  const results = w.store.log.filter(l => l.kind === 'spell_result');
  assert.equal(results.length, 3);
  assert.ok(results.every(l => l.visibility === 'public'));
  assert.equal(JSON.stringify(results).includes('"total"'), false);
  // the Magic action is spent, and the slot of the turn
  const sera = byName(w, 'Sera');
  assert.equal(sera.resources.actions, 0);
  assert.ok(sera.resources.slotSpentTurn);
});

Deno.test('P5-9: a higher slot adds dice; only one slot a turn', async () => {
  const w = await serasTurn();
  const r = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Emberburst',
    slotLevel: 5,
    area: { origin: { x: 8, y: 8 }, direction: 0 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const detail = w.store.log.find(l => l.kind === 'spell_detail')!;
  // 8d6 with every die on 3 (the stand-in's default)
  assert.equal((detail.payload.rolled as { damage: number }).damage, 24);
  assert.equal(w.spent[0].slotLevel, 5);
  const second = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Mending Light',
    targetIds: [byName(w, 'Brannoc').id],
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.error, 'On a turn, you can expend only one spell slot to cast a spell.');
  // the preview says so too, so the screen keeps Cast off; a cantrip is still allowed
  const preview = await act(w, 'token-sera', 'preview_spell', {
    spell: 'Mending Light',
    targetIds: [byName(w, 'Brannoc').id],
  });
  assert.deepEqual(preview.body, {
    allowed: false,
    refusal: 'On a turn, you can expend only one spell slot to cast a spell.',
  });
});

Deno.test('P5-9: targets must be in range; the area’s point too', async () => {
  const w = await serasTurn();
  // Raider 2 is at (6,6), 30 feet from Sera; Stilling Gaze reaches 20
  const far = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Stilling Gaze',
    targetIds: [byName(w, 'Raider 2').id],
  });
  assert.equal(far.status, 409);
  assert.match(far.body.error, /Raider 2 is 30 ft away; Stilling Gaze reaches 20 ft/);
  const preview = await call(w.deps, 'token-sera', {
    action: 'preview_spell',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    spell: 'Stilling Gaze',
    targetIds: [byName(w, 'Raider 2').id],
  });
  assert.deepEqual(preview.body, { allowed: false, refusal: far.body.error });
  const point = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Emberburst',
    area: { origin: { x: 40, y: 1 }, direction: 0 },
  });
  assert.equal(point.status, 409);
  assert.match(point.body.error, /reaches 120 ft/);
  const touch = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Whispered Ward',
    targetIds: [byName(w, 'Raider 2').id],
  });
  assert.equal(touch.status, 409);
  // nothing was spent for any of them
  assert.equal(w.spent.length, 0);
  // an area spell needs its area
  assert.equal((await act(w, 'token-sera', 'cast_spell', { spell: 'Emberburst' })).status, 400);
});

Deno.test('P5-9: who may cast what', async () => {
  const w = await serasTurn();
  // Brannoc's player cannot cast for Sera
  assert.equal(
    (await act(w, 'token-player', 'cast_spell', { spell: 'Frostlance', targetIds: [byName(w, 'Raider').id] })).status,
    403,
  );
  // not prepared, unknown, and a monster caster
  const unknown = await act(w, 'token-sera', 'cast_spell', { spell: 'Nonesuch', targetIds: [byName(w, 'Raider').id] });
  assert.equal(unknown.status, 404);
  w.characters[SERA_ID].sheet = { ...(w.characters[SERA_ID].sheet as object), spells: { cantrips: [], prepared: [] } };
  const unprepared = await act(w, 'token-sera', 'cast_spell', {
    spell: 'Frostlance',
    targetIds: [byName(w, 'Raider').id],
  });
  assert.equal(unprepared.status, 409);
  assert.match(unprepared.body.error, /not one of Sera’s cantrips/);
  const monster = await act(w, 'token-dm', 'cast_spell', { casterId: byName(w, 'Raider').id, spell: 'Frostlance' });
  assert.equal(monster.status, 409);
  // the database's own refusal (a slot that is not there) comes back as it is
  const v = await serasTurn({ spendError: { code: '22023', message: 'No level 3 spell slot left' } });
  const none = await act(v, 'token-sera', 'cast_spell', {
    spell: 'Emberburst',
    area: { origin: { x: 8, y: 8 }, direction: 0 },
  });
  assert.equal(none.status, 422);
  assert.equal(none.body.error, 'No level 3 spell slot left');
  assert.equal(v.store.log.filter(l => l.kind === 'spell_cast').length, 0);
});

Deno.test('P5-9: an attack spell rolls against the target’s armour class; a healing spell heals', async () => {
  const w = await serasTurn({ dice: [8] });
  w.d20.push(15);
  const raider = byName(w, 'Raider');
  const r = await act(w, 'token-sera', 'cast_spell', { spell: 'Frostlance', targetIds: [raider.id] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // 15 + 2 against AC 12: a hit, and the cantrip is 2d8 at level 5 (8 + 4)
  assert.equal(r.body.result.outcomes[0].hit, true);
  assert.equal(byName(w, 'Raider').hpCurrent, Math.max(0, raider.hpCurrent - 12));
  assert.deepEqual(w.spent[0], { token: 'token-sera', characterId: SERA_ID, spell: 'Frostlance', slotLevel: null });
  // a Bonus Action spell after a cantrip: the turn's slot is still free
  const brannoc = byName(w, 'Brannoc');
  w.store.combatants[brannoc.id].hpCurrent = 10;
  const healed = await act(w, 'token-sera', 'cast_spell', { spell: 'Mending Light', targetIds: [brannoc.id] });
  assert.equal(healed.status, 200, JSON.stringify(healed.body));
  // 1d6 (3) minus 1 for Intelligence
  assert.equal(byName(w, 'Brannoc').hpCurrent, 12);
  assert.equal(byName(w, 'Sera').resources.bonusActions, 0);
});

Deno.test('P5-9: Concentration: the spell’s condition ends when the caster fails the save', async () => {
  // the Raider's Wisdom save is rolled from the dice: 1 fails against DC 10
  const w = await serasTurn({ dice: [1] });
  const raider = byName(w, 'Raider');
  const cast = await act(w, 'token-sera', 'cast_spell', { spell: 'Stilling Gaze', targetIds: [raider.id] });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.ok(byName(w, 'Raider').conditions.includes('paralyzed'));
  assert.deepEqual(byName(w, 'Sera').concentration, { spellId: 'Stilling Gaze', pendingDc: null });
  const mark = w.store.combats[COMBAT].marks.find(m => m.kind === 'condition')!;
  assert.deepEqual(mark.spell, { casterId: byName(w, 'Sera').id, name: 'Stilling Gaze' });
  assert.deepEqual(mark.save, { ability: 'wis', dc: 10 });
  assert.equal(mark.turnsFromNow, 9);

  // damage brings a DC 10 save; the odds are there for whoever rolls it
  assert.equal(
    (
      await act(w, 'token-dm', 'apply_damage', {
        combatantId: byName(w, 'Sera').id,
        parts: [{ amount: 6, type: 'fire' }],
      })
    ).status,
    200,
  );
  const odds = await call(w.deps, 'token-sera', {
    action: 'preview_save',
    campaignId: CAMPAIGN,
    combatId: COMBAT,
    combatantId: byName(w, 'Sera').id,
  });
  assert.equal(odds.status, 200);
  assert.equal(odds.body.dc, 10);
  assert.ok(odds.body.chance > 0 && odds.body.chance < 1);
  w.d20.push(1);
  const save = await act(w, 'token-sera', 'concentration_save', { combatantId: byName(w, 'Sera').id });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  assert.equal(save.body.result.kept, false);
  assert.equal(byName(w, 'Sera').concentration, null);
  assert.equal(byName(w, 'Raider').conditions.includes('paralyzed'), false);
  assert.equal(
    w.store.combats[COMBAT].marks.some(m => m.spell),
    false,
  );
  const ended = w.store.log.find(l => l.kind === 'spell_ended')!;
  assert.deepEqual(ended.payload, {
    casterId: byName(w, 'Sera').id,
    caster: 'Sera',
    spell: 'Stilling Gaze',
    freed: ['Raider'],
  });
  assert.deepEqual(w.broken, [SERA_ID]);
});

Deno.test('P5-9: ending Concentration by choice; a spell with no mechanics is only logged', async () => {
  const w = await serasTurn({ dice: [1] });
  await act(w, 'token-sera', 'cast_spell', { spell: 'Stilling Gaze', targetIds: [byName(w, 'Raider').id] });
  const end = await act(w, 'token-sera', 'end_concentration', { combatantId: byName(w, 'Sera').id });
  assert.equal(end.status, 200, JSON.stringify(end.body));
  assert.equal(byName(w, 'Raider').conditions.includes('paralyzed'), false);

  const v = await serasTurn();
  const ward = await act(v, 'token-sera', 'cast_spell', {
    spell: 'Whispered Ward',
    targetIds: [byName(v, 'Brannoc').id],
  });
  assert.equal(ward.status, 200, JSON.stringify(ward.body));
  assert.equal(ward.body.result.manual, true);
  assert.deepEqual(ward.body.result.outcomes, []);
  const logged = v.store.log.find(l => l.kind === 'spell_cast')!;
  assert.equal(logged.payload.manual, true);
  assert.equal(logged.payload.components, 'V, S');
});

Deno.test('P5-9: the DM may change an area’s targets', async () => {
  const w = await serasTurn();
  const r = await act(w, 'token-dm', 'cast_spell', {
    casterId: byName(w, 'Sera').id,
    spell: 'Emberburst',
    area: { origin: { x: 1, y: 1 }, direction: 0 },
    targetIds: [byName(w, 'Raider 2').id],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    r.body.result.outcomes.map((o: { name: string }) => o.name),
    ['Raider 2'],
  );
  // the DM sees the monster's total
  assert.equal(typeof r.body.result.outcomes[0].total, 'number');
});

// P5-10: THE DOWNED FLOW AND THE END OF A COMBAT -------------------------------------------------------------------

Deno.test(
  'P5-10: death saves: other players see only that one was made; a 1 is two failures; three is death',
  async () => {
    const w = await running();
    const brannoc = byName(w, 'Brannoc');
    await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: brannoc.hpCurrent, type: 'fire' });
    assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'dying');
    assert.ok(byName(w, 'Brannoc').conditions.includes('unconscious'));
    w.d20.push(5);
    const first = await act(w, 'token-player', 'death_save');
    assert.equal(first.body.result.outcome, 'failure');
    const pub = w.store.log.filter(l => l.kind === 'death_save').at(-1)!;
    assert.equal(pub.visibility, 'public');
    assert.deepEqual(pub.payload, { combatantId: brannoc.id, name: 'Brannoc', outcome: 'made' });
    const detail = w.store.log.filter(l => l.kind === 'death_save_detail').at(-1)!;
    assert.equal(detail.visibility, 'dm');
    assert.deepEqual(detail.payload.state, { status: 'dying', successes: 0, failures: 1 });
    // damage at 0 hit points is a failure; a natural 1 is two more: dead, and out of the fight
    await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 3, type: 'fire' });
    assert.equal(byName(w, 'Brannoc').deathSaves?.failures, 2);
    for (let i = 0; i < 4; i++) await act(w, i === 0 ? 'token-player' : 'token-dm', 'next_turn');
    w.d20.push(1);
    assert.equal((await act(w, 'token-player', 'death_save')).body.result.outcome, 'dead');
    assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'dead');
    assert.equal(byName(w, 'Brannoc').defeated, true);
    assert.equal(w.store.log.filter(l => l.kind === 'death_save').at(-1)!.payload.outcome, 'dead');
  },
);

Deno.test('P5-10: a 20 regains 1 hit point; healing resets the saves; massive damage kills outright', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: brannoc.hpCurrent, type: 'fire' });
  w.d20.push(20);
  assert.equal((await act(w, 'token-player', 'death_save')).body.result.outcome, 'regains_1_hp');
  assert.equal(byName(w, 'Brannoc').hpCurrent, 1);
  assert.equal(byName(w, 'Brannoc').conditions.includes('unconscious'), false);
  // down again with a failure, then healed: the saves reset and Unconscious ends
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 1, type: 'fire' });
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 1, type: 'fire' });
  assert.equal(byName(w, 'Brannoc').deathSaves?.failures, 1);
  await act(w, 'token-dm', 'heal', { combatantId: brannoc.id, amount: 6 });
  assert.equal(byName(w, 'Brannoc').hpCurrent, 6);
  assert.deepEqual(byName(w, 'Brannoc').deathSaves, { status: 'up', successes: 0, failures: 0 });
  assert.equal(byName(w, 'Brannoc').conditions.includes('unconscious'), false);
  // damage that leaves at least the hit point maximum over: dead at once
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: 6 + brannoc.hpMax, type: 'fire' });
  assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'dead');
});

Deno.test('P5-10: stabilising: a Medicine check within 5 feet, or the DM’s effect', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: brannoc.hpCurrent, type: 'fire' });
  // to Sera's turn (Brannoc, Raider, Sera)
  for (let i = 0; i < 2; i++) await act(w, 'token-dm', 'next_turn');
  assert.equal(current(w), byName(w, 'Sera').id);
  assert.equal(
    (await act(w, 'token-sera', 'stabilise', { targetId: brannoc.id, method: 'effect' })).status,
    403,
    'only the DM stabilises with an effect',
  );
  // a failed check spends the Help action and changes nothing else
  w.d20.push(2);
  const failed = await act(w, 'token-sera', 'stabilise', { targetId: brannoc.id });
  assert.equal(failed.status, 200, JSON.stringify(failed.body));
  assert.equal(failed.body.result.ok, false);
  assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'dying');
  assert.equal(byName(w, 'Sera').resources.actions, 0);
  assert.equal(w.rolls.at(-1)!.p_target, 10);
  assert.equal((await act(w, 'token-sera', 'stabilise', { targetId: brannoc.id })).status, 409);
  // the DM's effect needs no roll
  const done = await act(w, 'token-dm', 'stabilise', { targetId: brannoc.id, method: 'effect' });
  assert.equal(done.status, 200);
  assert.deepEqual(byName(w, 'Brannoc').deathSaves, { status: 'stable', successes: 0, failures: 0 });
  assert.equal(w.store.log.at(-1)!.kind, 'stabilised');
  assert.equal((await act(w, 'token-dm', 'stabilise', { targetId: brannoc.id, method: 'effect' })).status, 409);
});

Deno.test('P5-10: a Medicine check of 10 or more stabilises; too far away is refused', async () => {
  const w = await running();
  const brannoc = byName(w, 'Brannoc');
  await act(w, 'token-dm', 'apply_damage', { combatantId: brannoc.id, amount: brannoc.hpCurrent, type: 'fire' });
  for (let i = 0; i < 2; i++) await act(w, 'token-dm', 'next_turn');
  w.d20.push(19);
  const ok = await act(w, 'token-sera', 'stabilise', { targetId: brannoc.id });
  assert.equal(ok.body.result.ok, true);
  assert.equal(byName(w, 'Brannoc').deathSaves?.status, 'stable');
  // on Raider 2's turn, at (6,6), Brannoc at (0,0) is too far away
  const far = await running();
  const b = byName(far, 'Brannoc');
  await act(far, 'token-dm', 'apply_damage', { combatantId: b.id, amount: b.hpCurrent, type: 'fire' });
  for (let i = 0; i < 3; i++) await act(far, 'token-dm', 'next_turn');
  assert.equal(current(far), byName(far, 'Raider 2').id);
  const refused = await act(far, 'token-dm', 'stabilise', { targetId: b.id });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error, 'Raider 2 must be within 5 ft of Brannoc');
});

Deno.test(
  'P5-10: the end summary is the DM’s: defeated monsters, XP split with the remainder, damage tallies',
  async () => {
    const w = await running({ dice: [6] });
    const raider = byName(w, 'Raider');
    const raider2 = byName(w, 'Raider 2');
    // Brannoc hits the Raider (6 + his bonus), then the DM finishes both Raiders
    w.d20.push(15);
    const hit = await act(w, 'token-player', 'attack', { targetId: raider.id, weaponId: 'longsword' });
    assert.equal(hit.status, 200, JSON.stringify(hit.body));
    const dealt = 11 - byName(w, 'Raider').hpCurrent;
    await act(w, 'token-dm', 'apply_damage', { combatantId: raider.id, amount: 20, type: 'fire' });
    await act(w, 'token-dm', 'apply_damage', { combatantId: raider2.id, amount: 20, type: 'fire' });
    assert.equal((await act(w, 'token-player', 'end_summary')).status, 403);
    const s = await act(w, 'token-dm', 'end_summary');
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.deepEqual(
      s.body.monsters.map((m: { name: string; xp: number }) => [m.name, m.xp]),
      [
        ['Raider', 25],
        ['Raider 2', 25],
      ],
    );
    // 50 XP among 3 members: 16 each, 2 left over
    assert.equal(s.body.totalXp, 50);
    assert.equal(s.body.each, 16);
    assert.equal(s.body.remainder, 2);
    assert.equal(s.body.partyId, 'party-1');
    assert.equal(s.body.note, 'Ambush at the ford: Raider ×2');
    const row = (name: string) => s.body.combatants.find((c: { name: string }) => c.name === name);
    assert.equal(row('Brannoc').dealt, dealt);
    // the whole damage counts, not only the hit points it took away
    assert.equal(row('Raider').taken, dealt + 20);
    assert.ok(s.body.unsourced > 0);
  },
);

Deno.test(
  'P5-10: ending awards the XP to the Party, clears timed conditions and Concentration, syncs sheets',
  async () => {
    const w = await running();
    const raider = byName(w, 'Raider');
    const sera = byName(w, 'Sera');
    await act(w, 'token-dm', 'apply_damage', { combatantId: raider.id, amount: 20, type: 'fire' });
    await act(w, 'token-dm', 'apply_damage', { combatantId: sera.id, amount: 4, type: 'fire' });
    await act(w, 'token-dm', 'apply_condition', {
      combatantId: byName(w, 'Brannoc').id,
      condition: 'frightened',
      duration: { rounds: 3 },
    });
    assert.ok(byName(w, 'Brannoc').conditions.includes('frightened'));
    w.store.combatants[sera.id] = {
      ...byName(w, 'Sera'),
      concentration: { spellId: 'Stilling Gaze', pendingDc: null },
    };
    assert.equal((await act(w, 'token-player', 'end_combat', { awardXp: true })).status, 403);
    const ended = await act(w, 'token-dm', 'end_combat', { awardXp: true });
    assert.equal(ended.status, 200, JSON.stringify(ended.body));
    assert.equal(ended.body.result.awarded, true);
    assert.deepEqual(w.awards, [
      { token: 'token-dm', partyId: 'party-1', amount: 25, note: 'Ambush at the ford: Raider' },
    ]);
    assert.equal(w.store.combats[COMBAT].status, 'ended');
    assert.deepEqual(w.store.combats[COMBAT].marks, []);
    assert.equal(byName(w, 'Brannoc').conditions.includes('frightened'), false);
    assert.equal(byName(w, 'Sera').concentration, null);
    assert.deepEqual(w.broken, [SERA_ID]);
    // every character is in the last commit, so combat_commit writes its final hit points to the sheet
    const last = w.commits.at(-1)!;
    const seraRow = last.combatants.find(c => c.id === sera.id)!;
    assert.equal(seraRow.hpCurrent, sera.hpCurrent - 4);
    assert.ok(last.combatants.some(c => c.characterId === BRANNOC_ID));
    const log = w.store.log.filter(l => l.kind === 'combat_ended').at(-1)!;
    assert.deepEqual(log.payload, { round: 1, defeated: ['Raider'], xp: 25, each: 8 });
    assert.equal((await act(w, 'token-dm', 'end_combat')).status, 409);
  },
);

Deno.test('P5-10: without the award, or when award_xp fails, the combat still ends', async () => {
  const w = await running({ awardError: 'boom' });
  await act(w, 'token-dm', 'apply_damage', { combatantId: byName(w, 'Raider').id, amount: 20, type: 'fire' });
  const ended = await act(w, 'token-dm', 'end_combat', { awardXp: true });
  assert.equal(ended.status, 200);
  assert.equal(ended.body.result.awarded, false);
  assert.equal(ended.body.result.awardError, 'boom');
  const quiet = await running();
  const plain = await act(quiet, 'token-dm', 'end_combat');
  assert.equal(plain.body.result.awarded, false);
  assert.deepEqual(quiet.awards, []);
  // no members to share among: refused before anything changes
  const empty = await running({ members: 0 });
  await act(empty, 'token-dm', 'apply_damage', { combatantId: byName(empty, 'Raider').id, amount: 20, type: 'fire' });
  assert.equal((await act(empty, 'token-dm', 'end_combat', { awardXp: true })).status, 409);
  assert.equal(empty.store.combats[COMBAT].status, 'active');
});

// P5-12: GRAPPLE AND SHOVE ------------------------------------------------------------------------------------------

Deno.test('unarmed: a Paralyzed Raider fails the save whatever it rolls, and is Grappled', async () => {
  // a monster's save forced by a player's action is rolled by the server itself (the fake's dice queue)
  const w = await running({ dice: [20] });
  const raider = byName(w, 'Raider');
  const dm = await act(w, 'token-dm', 'apply_condition', { combatantId: raider.id, condition: 'paralyzed' });
  assert.equal(dm.status, 200, JSON.stringify(dm.body));
  const res = await act(w, 'token-player', 'unarmed', { targetId: raider.id, option: 'grapple' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  // the better of its Strength and Dexterity saves (+1 each: Strength), against 8 + Strength +4 + Proficiency +2
  assert.equal(res.body.result.ability, 'str');
  assert.equal(res.body.result.dc, 14);
  assert.equal(res.body.result.saved, false);
  assert.equal(res.body.result.outcome, 'grappled');
  assert.ok(byName(w, 'Raider').conditions.includes('grappled'));
  // it was one attack of Brannoc's Attack action
  assert.equal(byName(w, 'Brannoc').resources.actions, 0);
  assert.equal(byName(w, 'Brannoc').resources.attacksRemaining, 0);
  const pub = w.store.log.find(l => l.kind === 'unarmed')!;
  assert.equal(pub.visibility, 'public');
  assert.equal('total' in pub.payload, false);
  assert.equal(w.store.log.find(l => l.kind === 'unarmed_detail')!.payload.total, 21);
});

Deno.test('unarmed: a shove knocks Prone on a failed save; a save that succeeds resists it', async () => {
  const w = await running({ dice: [2] });
  const raider = byName(w, 'Raider');
  const res = await act(w, 'token-player', 'unarmed', { targetId: raider.id, option: 'shove', shove: 'prone' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.outcome, 'prone');
  assert.ok(byName(w, 'Raider').conditions.includes('prone'));

  const w2 = await running({ dice: [19] });
  const resisted = await act(w2, 'token-player', 'unarmed', {
    targetId: byName(w2, 'Raider').id,
    option: 'shove',
    shove: 'push',
  });
  assert.equal(resisted.body.result.outcome, 'resisted');
  assert.deepEqual([byName(w2, 'Raider').x, byName(w2, 'Raider').y], [1, 0]);
});

Deno.test('unarmed: a push moves the target 5 feet away from the attacker', async () => {
  const w = await running({ dice: [2] });
  const res = await act(w, 'token-player', 'unarmed', {
    targetId: byName(w, 'Raider').id,
    option: 'shove',
    shove: 'push',
  });
  assert.equal(res.body.result.outcome, 'pushed');
  assert.deepEqual([byName(w, 'Raider').x, byName(w, 'Raider').y], [2, 0]);
});

Deno.test('unarmed: refused out of reach, with a bad option, or for someone else’s character', async () => {
  const w = await running();
  const far = await act(w, 'token-player', 'unarmed', { targetId: byName(w, 'Raider 2').id, option: 'grapple' });
  assert.equal(far.status, 409);
  assert.match(far.body.error, /within 5 feet/);
  const bad = await act(w, 'token-player', 'unarmed', { targetId: byName(w, 'Raider').id, option: 'trip' });
  assert.equal(bad.status, 400);
  const other = await act(w, 'token-player', 'unarmed', {
    attackerId: byName(w, 'Sera').id,
    targetId: byName(w, 'Raider').id,
    option: 'grapple',
  });
  assert.equal(other.status, 403);
});
