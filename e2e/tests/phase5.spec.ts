// P5-12: the whole of Phase 5 in one fight. A DM and two players in real browsers (Aldric the fighter, Sera the wizard);
// four more players (Corin, Dalla, Edda and Fenn) play through the API with their own tokens. Five of the DM's own
// monsters, one of them hidden, face the party: the encounter builder starts the fight, and the order is checked
// against the logged Initiative rolls. Three rounds bring an Opportunity Attack, a throw at long range, cover, a
// Weapon Mastery, Dodge, Help and a grapple; then an area spell, a lost Concentration, a character at 0 hit points,
// an undo, the end of the combat with XP and loot, the security of the combat function and the realtime latency.
//
// No test switch is in the game: outcomes are made certain by the fight itself. The Paper Wolves have armour class 1
// and the Iron Wolf 30; the DM gives Dalla and Edda Strength 30 (an effect, as at the table); a paralysed target fails
// Strength saves. Every monster has 300 hit points, so nothing dies before the DM decides. Where a roll is truly
// random (death saves, a Concentration save, a monster's Constitution save), the test checks that the state changed
// as the logged roll says it should, never a particular result.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPeople, localEnv } from '../../scripts/load-sim-client.mjs';
import { percentile, summary, TARGET_P95_MS } from '../../scripts/load-sim-stats.mjs';
import { createCampaignWithPlayers, createCharacter, insert, person, rest, rows, rpc, run, stack } from './helpers';

const MAX_MINUTES = 12;
const LATENCY_ACTIONS = 30;
const MONSTER_HP = 300;

const FIGHTER = {
  species: 'Dwarf',
  cls: 'Fighter',
  background: 'Soldier',
  scores: [
    ['Strength', '15'],
    ['Dexterity', '13'],
    ['Constitution', '14'],
    ['Intelligence', '8'],
    ['Wisdom', '12'],
    ['Charisma', '10'],
  ] as [string, string][],
  plus2: 'Constitution',
  plus1: 'Strength',
  skills: ['Perception', 'Survival'],
};
const WIZARD = {
  species: 'Elf',
  cls: 'Wizard',
  background: 'Sage',
  scores: [
    ['Strength', '8'],
    ['Dexterity', '13'],
    ['Constitution', '14'],
    ['Intelligence', '15'],
    ['Wisdom', '12'],
    ['Charisma', '10'],
  ] as [string, string][],
  plus2: 'Intelligence',
  plus1: 'Constitution',
  skills: ['Investigation', 'Medicine'],
  spells: {
    cantrips: ['Fire Bolt', 'Light', 'Mage Hand'],
    spellbook: ['Detect Magic', 'Feather Fall', 'Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
    prepared: ['Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
  },
};
/** The four players who play through the API: fighters made by the create-character function, as the wizard sends. */
const API_PLAYERS = [
  { name: 'Corin', dex: 13 },
  { name: 'Dalla', dex: 14 },
  { name: 'Edda', dex: 12 },
  { name: 'Fenn', dex: 15 },
];
function fighterChoices(name: string, dex: number) {
  const rest = [15, 14, 13, 12, 10, 8].filter(n => n !== dex);
  const [str, con, wis, cha, int] = rest;
  return {
    name,
    species: 'human',
    size: 'medium',
    class: 'fighter',
    background: 'soldier',
    abilities: { method: 'standard', base: { str, dex, con, int, wis, cha } },
    backgroundBonus: { plus2: 'str', plus1: 'con' },
    skills: ['perception', 'survival'],
    equipment: { class: 'A', background: 'A' },
    spells: { cantrips: [], prepared: [], spellbook: [] },
    alignment: 'Lawful neutral',
    details: { personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '' },
  };
}

/** The DM's own monsters, cloned from the SRD wolf as the library's Clone does. */
const MONSTERS = [
  { name: 'Paper Wolf', armourClass: 1, count: 3 },
  { name: 'Iron Wolf', armourClass: 30, count: 1 },
  { name: 'Lurker', armourClass: 1, count: 1 },
];
/** The order the DM sets after checking the rolled one, so that the script knows whose turn comes next. */
const ORDER = [
  'Aldric',
  'Sera',
  'Corin',
  'Dalla',
  'Edda',
  'Fenn',
  'Paper Wolf 1',
  'Paper Wolf 2',
  'Paper Wolf 3',
  'Iron Wolf',
  'Lurker',
];
/** Where everyone stands for the three rounds (squares, from 0). */
const LAYOUT: Record<string, { x: number; y: number }> = {
  // 45 feet from the Iron Wolf: a javelin (30/120) at long range, with no enemy beside him
  Aldric: { x: 1, y: 1 },
  'Iron Wolf': { x: 1, y: 10 },
  Sera: { x: 2, y: 14 },
  // Corin steps away from Paper Wolf 1: an Opportunity Attack
  Corin: { x: 6, y: 1 },
  'Paper Wolf 1': { x: 7, y: 1 },
  // Dalla throws past Fenn at Paper Wolf 2: half cover; Fenn helps against it
  Dalla: { x: 10, y: 5 },
  Fenn: { x: 11, y: 5 },
  'Paper Wolf 2': { x: 12, y: 5 },
  // Edda swings at Paper Wolf 3 (Sap), then grapples it
  Edda: { x: 15, y: 1 },
  'Paper Wolf 3': { x: 16, y: 1 },
  Lurker: { x: 19, y: 8 },
};

type Row = Record<string, unknown>;
interface Death {
  status: string;
  successes: number;
  failures: number;
}

/** One call of the combat function with a person's own token, retried while the local functions server wakes up. */
async function combat(token: string, body: Record<string, unknown>) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${stack.url}/functions/v1/combat`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: randomUUID(), ...body }),
    });
    if (r.status < 500 || attempt === 12) return { status: r.status, body: await r.json().catch(() => null) };
    await r.text();
    await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

/** One call of the create-character function, as the wizard's last step sends it. */
async function createByApi(token: string, campaignId: string, choices: object) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${stack.url}/functions/v1/create-character`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaignId, choices }),
    });
    const body = await r.json().catch(() => null);
    if (r.status < 500 || attempt === 12) {
      expect(r.status, JSON.stringify(body)).toBe(201);
      return (body as { characterId: string }).characterId;
    }
    await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

/** A straight path, one square at a time (diagonals first), from one square to another. */
function pathTo(from: { x: number; y: number }, to: { x: number; y: number }) {
  const steps: { x: number; y: number }[] = [];
  let { x, y } = from;
  while (x !== to.x || y !== to.y) {
    x += Math.sign(to.x - x);
    y += Math.sign(to.y - y);
    steps.push({ x, y });
  }
  return steps;
}

/** The death save rules (SRD 5.2.1, "Death Saving Throws"): what one roll does to the dying state. */
function expectedAfterDeathSave(before: Death, total: number): Death {
  if (total === 20) return { status: 'up', successes: 0, failures: 0 };
  if (total >= 10) {
    const successes = before.successes + 1;
    return successes >= 3 ? { status: 'stable', successes: 0, failures: 0 } : { ...before, successes };
  }
  const failures = before.failures + (total === 1 ? 2 : 1);
  return failures >= 3 ? { status: 'dead', successes: before.successes, failures: 3 } : { ...before, failures };
}

/** Records, in the page, when each "Signal N" first shows in the combat log: the screen's own clock. */
async function watchSignals(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __signals: Record<string, number> };
    w.__signals = {};
    const look = () => {
      for (const log of document.querySelectorAll('[role="log"]')) {
        for (const m of (log.textContent ?? '').matchAll(/Signal (\d+)/g)) {
          if (!(m[1] in w.__signals)) w.__signals[m[1]] = Date.now();
        }
      }
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    look();
  });
}
async function signalSeenAt(page: Page, n: number): Promise<number> {
  const handle = await page.waitForFunction(
    key => (window as unknown as { __signals: Record<string, number> }).__signals[key] ?? null,
    String(n),
    { timeout: 10_000, polling: 'raf' },
  );
  return (await handle.jsonValue()) as number;
}

test('Phase 5: six characters and five monsters fight it out, end to end @phase5-e2e', async ({ browser }) => {
  test.setTimeout(MAX_MINUTES * 60_000);
  const started = Date.now();
  const env = localEnv();
  const dm = await person(browser, 'dm-p5');
  const a = await person(browser, 'player-p5a');
  const b = await person(browser, 'player-p5b');
  let campaignId = '';
  let combatId = '';
  const characters: Record<string, string> = {};
  const tokens: Record<string, () => Promise<string>> = {};
  const ids: Record<string, string> = {};
  const customIds: Record<string, string> = {};
  let round0 = 0;

  /** A named step that prints how long it took (the whole test has 12 minutes). */
  const step = (title: string, body: () => Promise<void>) =>
    test.step(title, async () => {
      const t = Date.now();
      await body();
      console.log(`  ${title.split('.')[0]}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    });
  const base = () => ({ campaignId, combatId });
  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;
  const combatRow = async () => {
    const [c] = await rows(await dm.token(), `combats?id=eq.${combatId}&select=*`);
    return c as Row & { version: number; round: number; turn_index: number; turn_order: string[]; marks: Row[] };
  };
  const combatant = async (name: string) => {
    const [c] = await rows(await dm.token(), `combatants?id=eq.${ids[name]}&select=*`);
    return c as Row & { hp_current: number; death_saves: Death; conditions: string[]; resources: Row; x: number };
  };
  /** A call with someone's token at the combat's current version; it must succeed. */
  async function act(token: string, action: string, args: Record<string, unknown> = {}) {
    const r = await combat(token, { ...base(), action, version: (await combatRow()).version, ...args });
    expect(r.status, `${action}: ${JSON.stringify(r.body)}`).toBe(200);
    return r.body as { version: number; result: Row & Record<string, any> };
  }
  const dmDo = async (action: string, args: Record<string, unknown> = {}) => act(await dm.token(), action, args);
  const play = async (name: string, action: string, args: Record<string, unknown> = {}) =>
    act(await tokens[name](), action, args);
  /** The DM ends turns until it is this combatant's. */
  async function turnTo(name: string) {
    for (let i = 0; i < ORDER.length + 1; i++) {
      const c = await combatRow();
      if (c.turn_order[c.turn_index] === ids[name]) return c.round;
      await dmDo('next_turn');
    }
    throw new Error(`It never became ${name}'s turn`);
  }
  /** After an End turn pressed on a screen: wait until the server has moved on from this combatant. */
  async function turnEnded(name: string) {
    await expect
      .poll(async () => {
        const c = await combatRow();
        return c.turn_order[c.turn_index];
      })
      .not.toBe(ids[name]);
  }
  /** The DM's newest log entry of a kind. */
  async function lastLog(kind: string) {
    const [entry] = await rows(
      await dm.token(),
      `combat_log?combat_id=eq.${combatId}&kind=eq.${kind}&order=seq.desc&limit=1&select=payload,roll_id`,
    );
    return entry as { payload: Row & Record<string, any>; roll_id: string | null };
  }
  /** Moves combatants by force (the DM's own move), each to its square, through a free row first. */
  async function place(where: Record<string, { x: number; y: number }>) {
    const names = Object.keys(where);
    for (const [i, name] of names.entries()) {
      const c = await combatant(name);
      const stage = { x: 40 + i, y: 40 };
      await dmDo('move', { forced: true, combatantId: ids[name], path: pathTo({ x: c.x, y: c.y as number }, stage) });
    }
    for (const [i, name] of names.entries()) {
      await dmDo('move', { forced: true, combatantId: ids[name], path: pathTo({ x: 40 + i, y: 40 }, where[name]) });
    }
  }
  /** A character's equipped weapon by its SRD id. */
  async function weapon(name: string, srd: string) {
    const items = await rows(
      await dm.token(),
      `items?owner_id=eq.${characters[name]}&srd_ref=eq.${srd}&select=entity_id`,
    );
    expect(items.length, `${name} carries a ${srd}`).toBeGreaterThan(0);
    return items[0].entity_id as string;
  }

  await step(
    '1. Six characters and five monsters (one hidden); the encounter is built from the library and started',
    async () => {
      campaignId = await createCampaignWithPlayers(dm, [a, b]);
      const [secret] = await rows(await dm.token(), `campaign_secrets?campaign_id=eq.${campaignId}&select=invite_code`);
      // the four API players: their own accounts and tokens; each joins with the invite code and makes a fighter
      const people = await createPeople(
        env,
        API_PLAYERS.map(p => p.name),
        `p5-${run}-`,
      );
      for (const [i, p] of API_PLAYERS.entries()) {
        const token = people[i].token as string;
        tokens[p.name] = () => Promise.resolve(token);
        const joined = await rpc(token, 'join_campaign', { code: secret.invite_code });
        expect(joined.status, JSON.stringify(joined.body)).toBe(200);
        characters[p.name] = await createByApi(token, campaignId, fighterChoices(p.name, p.dex));
      }
      characters.Aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
      characters.Sera = await createCharacter(b, campaignId, { name: 'Sera', ...WIZARD });
      tokens.Aldric = () => a.token();
      tokens.Sera = () => b.token();

      const token = await dm.token();
      // the DM's monsters: 300 hit points each, armour class 1 or 30
      const [srd] = await rows(token, `srd_monsters?id=eq.wolf&select=data`);
      const { id: _id, name: _name, source: _source, ...wolf } = srd.data as Row;
      for (const m of MONSTERS) {
        const row = await insert(token, 'custom_content', {
          campaign_id: campaignId,
          kind: 'monster',
          name: m.name,
          parent_ref: 'srd:wolf',
          definition: { ...wolf, armourClass: m.armourClass, hitPoints: MONSTER_HP },
        });
        customIds[m.name] = row.id as string;
      }
      // the DM's effects, as at the table: Dalla and Edda have Strength 30; Edda knows the Sap mastery
      for (const name of ['Dalla', 'Edda']) {
        const effect = await rpc(token, 'apply_effect', {
          p_character: characters[name],
          p_name: 'Giant strength',
          p_source: 'Potion',
          p_stat: 'str',
          p_mode: 'set',
          p_value: 30,
          p_duration: { kind: 'permanent' },
        });
        expect(effect.status, JSON.stringify(effect.body)).toBe(200);
      }
      const [edda] = await rows(token, `characters?id=eq.${characters.Edda}&select=sheet`);
      const patched = await rest(token, `characters?id=eq.${characters.Edda}`, {
        method: 'PATCH',
        body: JSON.stringify({ sheet: { ...(edda.sheet as Row), masteries: ['sap'] } }),
      });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);

      const page = dm.page;
      await page.goto(`/campaigns/${campaignId}`);
      await page.getByRole('link', { name: 'New encounter' }).click();
      await page.getByLabel('Name', { exact: true }).fill('Wolf Hollow');
      await page.getByLabel('Characters from').selectOption({ label: 'The Party (6)' });
      await page.getByRole('button', { name: 'Add the characters' }).click();
      const search = page.getByLabel('Search the library');
      const howMany = page.getByLabel('How many');
      for (const m of MONSTERS) {
        await search.fill(m.name);
        await howMany.fill(String(m.count));
        await page.getByRole('button', { name: `Add ${m.count} ${m.name}` }).click();
      }
      // the switch's box is drawn over its checkbox, so the label is what gets pressed
      await page.getByText('Hide Lurker', { exact: true }).click();
      await expect(page.getByRole('switch', { name: 'Hide Lurker' })).toBeChecked();
      await expect(page.getByRole('list', { name: 'Combatants' }).locator('li b')).toHaveCount(11);
      await page.getByRole('button', { name: 'Auto-place in rows' }).click();
      await page.getByRole('button', { name: 'Start the combat' }).click();
      await page.waitForURL(/\/combat\/[0-9a-f-]{36}$/, { timeout: 60_000 });
      combatId = page.url().split('/').pop() as string;
      await expect(page.getByRole('heading', { name: 'Round 1' })).toBeVisible({ timeout: 30_000 });
      for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
        ids[c.name as string] = c.id as string;
      }
      expect(Object.keys(ids).sort()).toEqual([...ORDER].sort());
    },
  );

  await step(
    '2. The order matches the logged rolls and Dexterity breaks ties; players never see the Lurker',
    async () => {
      const token = await dm.token();
      const c = await combatRow();
      expect(c).toMatchObject({ status: 'active', round: 1 });
      const list = await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name,initiative,dex_score,hidden`);
      const byId = new Map(list.map(x => [x.id as string, x]));
      // every Initiative is the total of its logged roll
      const logged = await rows(
        token,
        `combat_log?combat_id=eq.${combatId}&kind=eq.initiative&select=payload,visibility,rolls(total,label)`,
      );
      expect(logged).toHaveLength(11);
      for (const entry of logged) {
        const p = entry.payload as { combatantId: string; total: number };
        const roll = entry.rolls as { total: number };
        expect(roll.total).toBe(p.total);
        expect(byId.get(p.combatantId)?.initiative).toBe(p.total);
        // the Lurker's roll is the DM's alone
        expect(entry.visibility).toBe(byId.get(p.combatantId)?.hidden ? 'dm' : 'public');
      }
      // higher first; on a tie, the higher Dexterity score
      const ranked = c.turn_order.map(id => byId.get(id)!);
      for (let i = 1; i < ranked.length; i++) {
        const [hi, lo] = [ranked[i - 1], ranked[i]] as { initiative: number; dex_score: number }[];
        expect(hi.initiative > lo.initiative || (hi.initiative === lo.initiative && hi.dex_score >= lo.dex_score)).toBe(
          true,
        );
      }
      // both players' screens list ten, in the same order, without the Lurker
      const shown = ranked.filter(x => !x.hidden).map(x => x.name as string);
      for (const p of [a, b]) {
        await p.page.goto(url());
        const order = p.page.getByRole('list', { name: 'Initiative order' });
        await expect(order.getByRole('listitem')).toHaveCount(10);
        await expect(order).not.toContainText('Lurker');
        const texts = await order.getByRole('listitem').allInnerTexts();
        expect(texts.map(t => shown.findIndex(n => t.includes(n)))).toEqual(shown.map((_, i) => i));
        const view = await rpc(await p.token(), 'get_combat_view', { p_combat: combatId });
        expect(JSON.stringify(view.body)).not.toContain('Lurker');
        expect(JSON.stringify(view.body)).not.toContain(ids.Lurker);
      }
      // the DM sets a fixed order for the script (the reorder control), and everyone takes their place
      await dmDo('reorder_initiative', { order: ORDER.map(n => ids[n]) });
      await place(LAYOUT);
      round0 = await turnTo('Aldric');
    },
  );

  await step(
    '3. Three rounds: an Opportunity Attack, long range, cover, a mastery, Dodge, Help and a grapple',
    async () => {
      // --- round 1 ---
      // Aldric (his screen): a javelin at the Iron Wolf, 45 feet away: long range, and the tooltip says so
      const page = a.page;
      await page.goto(url());
      await expect(page.getByText('Your turn, Aldric')).toBeVisible();
      await page.getByRole('button', { name: /^Iron Wolf, enemy/ }).click();
      await page.getByRole('combobox', { name: 'Weapon' }).selectOption({ label: 'Javelin (5)' });
      await expect(page.getByRole('tooltip')).toContainText('long range (Disadvantage)');
      await page.getByRole('button', { name: 'Attack Iron Wolf with Javelin' }).click();
      await expect(page.getByText(/^(A hit for \d+ damage|A critical hit for \d+ damage|A miss)\.$/)).toBeVisible({
        timeout: 30_000,
      });
      const thrown = (await lastLog('attack_detail')).payload;
      expect(thrown.mode).toMatchObject({
        mode: 'disadvantage',
        reasons: [expect.objectContaining({ kind: 'disadvantage', text: 'Beyond normal range' })],
      });
      expect(thrown.dice).toHaveLength(2);
      expect(thrown.natural).toBe(Math.min(...(thrown.dice as number[])));
      // armour class 30: only a natural 20 hits
      expect(thrown.hit).toBe(thrown.natural === 20);
      await page.getByRole('button', { name: 'End turn' }).click();
      await turnEnded('Aldric');

      // Sera takes the Dodge action
      await turnTo('Sera');
      await play('Sera', 'take_action', { choice: 'dodge' });
      expect(JSON.stringify((await combatant('Sera')).resources)).toContain('dodging');

      // Corin walks out of Paper Wolf 1's reach: it may make an Opportunity Attack, and the DM's screen asks
      await turnTo('Corin');
      const moved = await play('Corin', 'move', { path: [{ x: 5, y: 1 }] });
      expect((moved.result.opportunityAttacks as { name: string }[]).map(o => o.name)).toEqual(['Paper Wolf 1']);
      // read from a fresh load: step 9 measures the live updates, so this check does not hang on one broadcast
      await dm.page.reload();
      await expect(dm.page.getByText('Corin left Paper Wolf 1’s reach: an Opportunity Attack?')).toBeVisible();

      // Dalla throws a javelin at Paper Wolf 2 past Fenn: half cover, +2 to its armour class 1
      await turnTo('Dalla');
      const javelin = await weapon('Dalla', 'javelin');
      const odds = await combat(await tokens.Dalla(), {
        ...base(),
        action: 'preview_attack',
        attackerId: ids.Dalla,
        targetId: ids['Paper Wolf 2'],
        weaponId: javelin,
      });
      expect(odds.status, JSON.stringify(odds.body)).toBe(200);
      expect(odds.body).toMatchObject({ allowed: true, cover: 'half' });
      await play('Dalla', 'attack', { targetId: ids['Paper Wolf 2'], weaponId: javelin });
      const covered = (await lastLog('attack_detail')).payload;
      expect(covered.hit).toBe(covered.natural !== 1);

      // Edda swings her flail at Paper Wolf 3: on a hit, Sap gives it Disadvantage on its next attack
      await turnTo('Edda');
      const flail = await weapon('Edda', 'flail');
      const swing = await play('Edda', 'attack', { targetId: ids['Paper Wolf 3'], weaponId: flail });
      expect(swing.result.hit).toBe(swing.result.natural !== 1);
      if (swing.result.hit) {
        expect(swing.result.mastery).toMatchObject({ kind: 'sap' });
        const marks = (await combatRow()).marks as { kind: string; targetId: string }[];
        expect(marks).toContainEqual(expect.objectContaining({ kind: 'sap', targetId: ids['Paper Wolf 3'] }));
      }

      // Fenn helps against Paper Wolf 2, next to him
      await turnTo('Fenn');
      await play('Fenn', 'take_action', { choice: 'help', help: { kind: 'attack', enemyId: ids['Paper Wolf 2'] } });
      expect(JSON.stringify((await combatant('Fenn')).resources)).toContain(ids['Paper Wolf 2']);

      // --- round 2 ---: the DM paralyses Paper Wolf 3; Edda grapples it (a paralysed creature fails the save)
      expect(await turnTo('Aldric')).toBe(round0 + 1);
      await dmDo('apply_condition', { combatantId: ids['Paper Wolf 3'], condition: 'paralyzed' });
      await turnTo('Edda');
      const grapple = await play('Edda', 'unarmed', { targetId: ids['Paper Wolf 3'], option: 'grapple' });
      expect(grapple.result).toMatchObject({ option: 'grapple', outcome: 'grappled', saved: false });
      expect((await combatant('Paper Wolf 3')).conditions).toContain('grappled');
      await a.page.reload();
      await expect(a.page.getByRole('log', { name: 'Combat log' })).toContainText('Edda grappled Paper Wolf 3.');

      // --- round 3 ---: everyone passes
      expect(await turnTo('Aldric')).toBe(round0 + 2);
      expect(await turnTo('Lurker')).toBe(round0 + 2);
    },
  );

  await step(
    '4. Thunderwave catches three monsters, each with its own save; Sera loses or keeps Concentration',
    async () => {
      // the DM brings three monsters next to Sera
      await place({ 'Paper Wolf 1': { x: 3, y: 13 }, 'Paper Wolf 2': { x: 3, y: 14 }, 'Iron Wolf': { x: 3, y: 15 } });
      expect(await turnTo('Sera')).toBe(round0 + 3);
      const page = b.page;
      await page.goto(url());
      await expect(page.getByText('Your turn, Sera')).toBeVisible();
      await page.getByRole('combobox', { name: 'Spell' }).selectOption('Thunderwave');
      // she stands low on the map: bring her square into view before clicking beside it
      const token = page.getByRole('button', { name: /^Sera, party/ });
      await token.scrollIntoViewIfNeeded();
      const me = await token.boundingBox();
      expect(me).not.toBeNull();
      await page.mouse.click(me!.x + me!.width * 3.5, me!.y + me!.height / 2);
      const area = page.getByText(/^In the area: /);
      for (const name of ['Paper Wolf 1', 'Paper Wolf 2', 'Iron Wolf']) await expect(area).toContainText(name);
      await expect(page.getByText(/^DC \d+ Constitution save, 2d8 damage\.$/)).toBeVisible();
      const dc = Number((await page.getByText(/^DC \d+ Constitution save/).innerText()).match(/DC (\d+)/)![1]);
      await page.getByRole('button', { name: 'Cast Thunderwave' }).click();
      await expect(page.getByRole('list', { name: 'Results of Thunderwave' }).getByRole('listitem')).toHaveCount(3);
      // each monster's save, as the DM's log has it: saved exactly when its total reached the DC; half damage then
      const detail = (await lastLog('spell_detail')).payload as {
        saves: { id: string; total: number }[];
        outcomes: { combatantId: string; saved: boolean; damage: number }[];
      };
      expect(detail.outcomes).toHaveLength(3);
      const full = Math.max(...detail.outcomes.filter(o => !o.saved).map(o => o.damage), 0);
      for (const o of detail.outcomes) {
        const save = detail.saves.find(s => s.id === o.combatantId)!;
        expect(o.saved).toBe(save.total >= dc);
        if (o.saved && full) expect(o.damage).toBe(Math.floor(full / 2));
      }

      // next turn: Sleep, held with Concentration; then the DM hurts her and she rolls to keep it
      await page.getByRole('button', { name: 'End turn' }).click();
      await turnEnded('Sera');
      expect(await turnTo('Sera')).toBe(round0 + 4);
      await play('Sera', 'cast_spell', {
        casterId: ids.Sera,
        spell: 'Sleep',
        area: { origin: { x: 4, y: 14 }, direction: 0 },
      });
      expect((await combatant('Sera')).concentration).not.toBeNull();
      await dmDo('apply_damage', { combatantId: ids.Sera, parts: [{ amount: 2, type: 'piercing' }] });
      const saved = await play('Sera', 'concentration_save', { combatantId: ids.Sera });
      const logged = (await lastLog('concentration')).payload;
      expect(saved.result.dc).toBe(10);
      expect(saved.result.kept).toBe(saved.result.total >= saved.result.dc);
      expect(logged).toMatchObject({ kept: saved.result.kept, dc: 10 });
      const after = await combatant('Sera');
      if (saved.result.kept) expect(after.concentration).not.toBeNull();
      else expect(after.concentration).toBeNull();
    },
  );

  let beforeHeal: { combat: Row; combatants: Row[] } | null = null;
  await step('5. Corin drops to 0, makes death saves across turns, and is healed', async () => {
    const corin = await combatant('Corin');
    await dmDo('apply_damage', { combatantId: ids.Corin, parts: [{ amount: corin.hp_current, type: 'slashing' }] });
    expect((await combatant('Corin')).death_saves).toEqual({ status: 'dying', successes: 0, failures: 0 });
    let saves = 0;
    for (let turn = 0; turn < 2; turn++) {
      await turnTo('Corin');
      const before = (await combatant('Corin')).death_saves;
      await play('Corin', 'death_save');
      saves += 1;
      const { payload } = await lastLog('death_save_detail');
      const after = await combatant('Corin');
      // the state moved exactly as the logged d20 says
      const expected = expectedAfterDeathSave(before, payload.total as number);
      expect(after.death_saves.status).toBe(expected.status);
      if (expected.status === 'dying') expect(after.death_saves).toEqual(expected);
      if (expected.status === 'up') expect(after.hp_current).toBe(1);
      // stop while he can still be saved: a 20 brings him back, and a second roll only follows a clean first one,
      // since a natural 1 counts two failures (1 failure + a natural 1 would kill him before the heal)
      if (after.death_saves.status !== 'dying' || after.death_saves.failures >= 1) break;
      if (turn === 0) await dmDo('next_turn');
    }
    expect(saves).toBeGreaterThan(0);
    test.info().annotations.push({ type: 'death saves', description: `Corin made ${saves} death save(s)` });
    // the heal (the DM's), after a snapshot for the undo
    const token = await dm.token();
    beforeHeal = {
      combat: await combatRow(),
      combatants: await rows(token, `combatants?combat_id=eq.${combatId}&select=*&order=id`),
    };
    await dmDo('heal', { combatantId: ids.Corin, amount: 5 });
    const healed = await combatant('Corin');
    expect(healed.death_saves).toEqual({ status: 'up', successes: 0, failures: 0 });
    expect(healed.hp_current).toBeGreaterThanOrEqual(5);
  });

  await step('6. The DM undoes the last action: the state is exactly as before it', async () => {
    const undone = await dmDo('undo_last');
    expect(undone.result.undone).toBe('heal');
    const token = await dm.token();
    const now = {
      combat: await combatRow(),
      combatants: await rows(token, `combatants?combat_id=eq.${combatId}&select=*&order=id`),
    };
    const { version: _v1, ...was } = beforeHeal!.combat;
    const { version: _v2, ...is } = now.combat;
    expect(is).toEqual(was);
    expect(now.combatants).toEqual(beforeHeal!.combatants);
    await dmDo('heal', { combatantId: ids.Corin, amount: 5 });
  });

  await step('7. The combat ends: XP to the Party, final hit points on every sheet, loot added', async () => {
    const token = await dm.token();
    for (const name of ORDER.slice(6)) {
      await dmDo('apply_damage', { combatantId: ids[name], parts: [{ amount: MONSTER_HP + 50, type: 'force' }] });
    }
    const all = Object.values(characters);
    const xpBefore = await rows(token, `characters?id=in.(${all.join(',')})&select=id,xp`);
    const page = dm.page;
    await page.goto(url());
    await page.getByRole('button', { name: 'End the combat' }).click();
    const dialog = page.getByRole('dialog', { name: 'End the combat' });
    await expect(dialog.getByRole('list', { name: 'Defeated monsters' }).getByRole('listitem')).toHaveCount(5);
    const award = dialog.getByRole('checkbox', { name: /Award \d+ XP to the Party/ });
    await expect(award).toBeChecked();
    await dialog.getByRole('button', { name: 'End the combat' }).click();
    await expect(page.getByText(/^Awarded \d+ XP to the Party\.$/)).toBeVisible();
    // the same share on each of the six sheets, in the ledger too
    const xpAfter = await rows(token, `characters?id=in.(${all.join(',')})&select=id,xp,sheet`);
    const gains = xpAfter.map(c => (c.xp as number) - (xpBefore.find(x => x.id === c.id)!.xp as number));
    expect(new Set(gains).size).toBe(1);
    expect(gains[0]).toBeGreaterThan(0);
    const ledger = await rows(token, `ledger?target_id=in.(${all.join(',')})&source=eq.encounter&select=target_id`);
    expect(ledger).toHaveLength(6);
    // each sheet keeps the hit points the fight left
    for (const [name, characterId] of Object.entries(characters)) {
      const sheet = xpAfter.find(c => c.id === characterId)!.sheet as { hp: { current: number } };
      expect(sheet.hp.current, name).toBe((await combatant(name)).hp_current);
    }
    const loot = page.getByRole('form', { name: 'Add loot' });
    await loot.getByRole('textbox', { name: 'GP' }).fill('30');
    await loot.getByRole('button', { name: 'Give the coins' }).click();
    await expect(loot.getByRole('status')).toContainText('Given to the Party: 30 GP.');
    await a.page.reload();
    await expect(a.page.getByRole('heading', { name: 'The combat is over' })).toBeVisible();
  });

  // a second, smaller fight for the checks that need a running combat: a wolf and a hidden goblin
  let ambushId = '';
  await step(
    '8. With their own tokens, players cannot act for others, read secrets or run the DM’s actions',
    async () => {
      const dmToken = await dm.token();
      ambushId = randomUUID();
      const ambush = { campaignId, combatId: ambushId };
      const setup = [
        {
          action: 'create_combat',
          version: 0,
          name: 'Ambush',
          grid: { squareFt: 5, pxPerSquare: 70 },
          settings: { showMonsterOdds: false },
        },
        {
          action: 'add_combatants',
          version: 1,
          combatants: [
            { characterId: characters.Aldric, x: 1, y: 1 },
            { characterId: characters.Sera, x: 1, y: 3 },
            { characterId: characters.Dalla, x: 1, y: 5 },
            { monsterRef: 'srd:wolf', side: 'enemy', x: 2, y: 1 },
            { monsterRef: 'srd:goblin-warrior', side: 'enemy', x: 9, y: 9, hidden: true },
          ],
        },
        { action: 'roll_initiative', version: 2 },
        { action: 'start', version: 3 },
      ];
      for (const s of setup) {
        const r = await combat(dmToken, { ...ambush, ...s });
        expect(r.status, JSON.stringify(r.body)).toBe(200);
      }
      const list = await rows(dmToken, `combatants?combat_id=eq.${ambushId}&select=id,name,character_id`);
      const idOf = (name: string) => list.find(c => c.name === name)!.id as string;
      const owners: Record<string, () => Promise<string>> = {
        Aldric: tokens.Aldric,
        Sera: tokens.Sera,
        Dalla: tokens.Dalla,
      };
      const version = async () =>
        (await rows(dmToken, `combats?id=eq.${ambushId}&select=version`))[0].version as number;
      const current = async () => {
        const [c] = await rows(dmToken, `combats?id=eq.${ambushId}&select=turn_order,turn_index`);
        return (c.turn_order as string[])[c.turn_index as number];
      };
      // the DM ends turns until a character's: then the other two are out of turn
      const party = ['Aldric', 'Sera', 'Dalla'];
      for (let i = 0; i < 6 && !party.map(idOf).includes(await current()); i++) {
        const r = await combat(dmToken, { ...ambush, action: 'next_turn', version: await version() });
        expect(r.status).toBe(200);
      }
      const currentId = await current();
      const actor = party.find(n => idOf(n) === currentId)!;
      expect(actor, 'a character’s turn').toBeTruthy();
      const others = party.filter(n => n !== actor);

      // out of turn, and for another character
      const outOfTurn = await combat(await owners[others[0]](), {
        ...ambush,
        action: 'take_action',
        version: await version(),
        choice: 'dodge',
      });
      expect([403, 409], JSON.stringify(outOfTurn.body)).toContain(outOfTurn.status);
      const forAnother = await combat(await owners[others[0]](), {
        ...ambush,
        action: 'take_action',
        version: await version(),
        combatantId: idOf(actor),
        choice: 'dodge',
      });
      expect(forAnother.status, JSON.stringify(forAnother.body)).toBe(403);
      const attackForAnother = await combat(await owners[others[1]](), {
        ...ambush,
        action: 'attack',
        version: await version(),
        attackerId: idOf(actor),
        targetId: idOf('Wolf'),
        weaponId: 'unarmed',
      });
      expect(attackForAnother.status, JSON.stringify(attackForAnother.body)).toBe(403);

      // the tables behind the view: nothing for a player (the DM reads them all)
      const tables = [
        `combatants?combat_id=eq.${ambushId}&select=id`,
        `combatant_secrets?combatant_id=in.(${list.map(c => c.id).join(',')})&select=combatant_id`,
        `combat_log?combat_id=eq.${ambushId}&select=seq`,
        `combat_actions?combat_id=eq.${ambushId}&select=key`,
        `combats?id=eq.${ambushId}&select=id`,
        `custom_content?campaign_id=eq.${campaignId}&kind=eq.monster&select=id,definition`,
      ];
      for (const t of tables) {
        expect((await rows(dmToken, t)).length, `the DM reads ${t}`).toBeGreaterThan(0);
        for (const name of ['Aldric', 'Sera', 'Dalla'])
          expect(await rows(await owners[name](), t), `${name} reads ${t}`).toEqual([]);
      }

      // the view a player gets: no hidden goblin, no monster hit points, no armour class of a monster
      for (const name of ['Aldric', 'Dalla']) {
        const view = await rpc(await owners[name](), 'get_combat_view', { p_combat: ambushId });
        expect(view.status).toBe(200);
        const text = JSON.stringify(view.body);
        expect(text).not.toContain('Goblin');
        expect(text).not.toContain(idOf('Goblin Warrior'));
        const wolf = (view.body.combatants as Row[]).find(c => c.name === 'Wolf')!;
        for (const key of ['hp', 'hpMax', 'hpTemp', 'ac', 'resources']) expect(wolf, key).not.toHaveProperty(key);
      }
      // the odds setting is off: a preview against the wolf gives no chance (from which its armour class would follow)
      const preview = await combat(await owners[actor](), {
        ...ambush,
        action: 'preview_attack',
        attackerId: idOf(actor),
        targetId: idOf('Wolf'),
        weaponId: 'unarmed',
      });
      expect(preview.status, JSON.stringify(preview.body)).toBe(200);
      expect(preview.body.chance).toBeNull();
      expect(preview.body).not.toHaveProperty('targetAc');
      expect(preview.body).not.toHaveProperty('needed');

      // the DM's actions
      const dmOnly = [
        { action: 'apply_damage', combatantId: idOf('Wolf'), parts: [{ amount: 5, type: 'fire' }] },
        { action: 'undo_last' },
        { action: 'end_combat', awardXp: true },
        { action: 'set_hidden', combatantId: idOf('Goblin Warrior'), hidden: false },
      ];
      for (const body of dmOnly) {
        const r = await combat(await owners[actor](), { ...ambush, version: await version(), ...body });
        expect(r.status, `${body.action}: ${JSON.stringify(r.body)}`).toBe(403);
      }

      // the same idempotency key twice: one Dodge, the same answer
      const key = randomUUID();
      const once = { ...ambush, action: 'take_action', choice: 'dodge', idempotencyKey: key, version: await version() };
      const first = await combat(await owners[actor](), once);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      const second = await combat(await owners[actor](), once);
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ result: first.body.result, replayed: true });
      expect(await version()).toBe(first.body.version);

      // a stale version: 409, with the current one
      const stale = await combat(await owners[actor](), {
        ...ambush,
        action: 'move',
        version: (first.body.version as number) - 1,
        path: [{ x: 1, y: 7 }],
      });
      expect(stale.status).toBe(409);
      expect(stale.body.version).toBe(first.body.version);
    },
  );

  await step('9. Thirty DM actions reach both players’ screens with a p95 under a second', async () => {
    // P4-1 (the realtime layer) carries combat_updated; without it there is nothing to measure
    const realtime = fileURLToPath(new URL('../../apps/web/src/hooks/useRealtime.ts', import.meta.url));
    if (!existsSync(realtime)) {
      console.log('  latency: skipped, P4-1 (realtime) is not built');
      test.info().annotations.push({ type: 'skipped', description: 'latency: P4-1 is not built' });
      return;
    }
    const dmToken = await dm.token();
    const ambush = { campaignId, combatId: ambushId };
    const list = await rows(dmToken, `combatants?combat_id=eq.${ambushId}&select=id,name`);
    const wolf = list.find(c => c.name === 'Wolf')!.id as string;
    const screens = [a.page, b.page];
    for (const p of screens) {
      await p.goto(`/campaigns/${campaignId}/combat/${ambushId}`);
      await expect(p.getByRole('log', { name: 'Combat log' })).toBeVisible();
      await watchSignals(p);
    }
    let version = ((await rows(dmToken, `combats?id=eq.${ambushId}&select=version`))[0].version as number) ?? 0;
    const signal = async (n: number) => {
      const r = await combat(dmToken, {
        ...ambush,
        action: 'log_action',
        version,
        combatantId: wolf,
        kind: 'other',
        name: `Signal ${n}`,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      version = r.body.version as number;
    };
    // a warm-up line: both screens are listening once it shows (a page may still be joining the channel)
    for (let n = 1001; ; n++) {
      await signal(n);
      const seen = await Promise.all(screens.map(p => signalSeenAt(p, n).catch(() => null)));
      if (seen.every(Boolean)) break;
      expect(n, 'the screens never heard the warm-up').toBeLessThan(1004);
      for (const [i, p] of screens.entries()) if (!seen[i]) await p.reload().then(() => watchSignals(p));
    }
    const times: number[] = [];
    const perScreen: Record<string, number[]> = { Aldric: [], Sera: [] };
    for (let n = 1; n <= LATENCY_ACTIONS; n++) {
      const sent = Date.now();
      await signal(n);
      const seen = await Promise.all(screens.map(p => signalSeenAt(p, n)));
      seen.forEach((at, i) => {
        times.push(at - sent);
        perScreen[i === 0 ? 'Aldric' : 'Sera'].push(at - sent);
      });
    }
    const report = {
      generatedAt: new Date().toISOString(),
      measured: 'from the DM’s combat action leaving the test to the log line on each player’s screen, in milliseconds',
      actions: LATENCY_ACTIONS,
      screens: screens.length,
      targetP95Ms: TARGET_P95_MS,
      all: summary(times),
      aldric: summary(perScreen.Aldric),
      sera: summary(perScreen.Sera),
      timesMs: times,
    };
    const folder = fileURLToPath(new URL('../latency/', import.meta.url));
    mkdirSync(folder, { recursive: true });
    writeFileSync(path(folder, 'phase5-latency.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`  combat latency, ${LATENCY_ACTIONS} actions to ${screens.length} screens (ms):`);
    console.table({ all: report.all, Aldric: report.aldric, Sera: report.sera });
    expect(times).toHaveLength(LATENCY_ACTIONS * screens.length);
    expect(Math.min(...times)).toBeGreaterThanOrEqual(0);
    expect(percentile(times, 95)).toBeLessThan(TARGET_P95_MS);
  });

  const minutes = (Date.now() - started) / 60_000;
  console.log(`  Phase 5 end to end: ${minutes.toFixed(1)} minutes`);
  expect(minutes).toBeLessThan(MAX_MINUTES);
});
