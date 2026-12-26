// P6-12: the whole of Phase 6 in one campaign. A DM and two players in real browsers: Brannoc, a human fighter of the
// Vanguard, and Mira, a human wizard of the Lanterns. Most of it is played through the API with each person's own
// token, as the app's screens send it; the browsers check what a player reads (the path, the injury card, the odds).
//
// No test switch is in the game: outcomes are made certain by the numbers. Checks the scenario needs to pass have
// DC 1 (a d20 plus a bonus of 0 or more always meets it); the trap Brannoc finds has a DC his passive Perception (13)
// meets and Mira's (9) does not. Where a roll is truly random (Hit Point Dice, Second Wind, a fall, the trap's save
// and damage), the test checks that the state changed as the logged roll says it should, never a particular result.
//
// The last step is the security check: every refusal a player must get, through direct API calls.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, insert, person, rest, rows, rpc, stack } from './helpers';

const MAX_MINUTES = 12;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

// strings only the DM may ever read: no player response may contain them
const CANARY = {
  hiddenStep: 'HIDDEN-STEP-CANARY',
  pathSecret: 'PATH-SECRET-CANARY',
  injuryNote: 'INJURY-NOTE-CANARY',
  hiddenCure: 'HIDDEN-CURE-CANARY',
  trapEffect: 'TRAP-EFFECT-CANARY',
  trapNotes: 'TRAP-NOTES-CANARY',
  hiddenTrap: 'HIDDEN-TRAP-CANARY',
};

/** Characters as the creation wizard's last step sends them. Made up for the test. */
const BRANNOC = {
  name: 'Brannoc',
  species: 'human',
  size: 'medium',
  class: 'fighter',
  background: 'soldier',
  // Strength 15 + 2 = 17 (the greatsword's requirement); Wisdom 12 and Perception: passive Perception 13
  abilities: { method: 'standard', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
  backgroundBonus: { plus2: 'str', plus1: 'con' },
  skills: ['perception', 'survival'],
  equipment: { class: 'A', background: 'A' },
  spells: { cantrips: [], prepared: [], spellbook: [] },
  alignment: 'Neutral good',
  details: { personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '' },
};
const MIRA = {
  ...BRANNOC,
  name: 'Mira',
  class: 'wizard',
  background: 'sage',
  // Wisdom 8 and no Perception: passive Perception 9
  abilities: { method: 'standard', base: { str: 10, dex: 13, con: 14, int: 15, wis: 8, cha: 12 } },
  backgroundBonus: { plus2: 'int', plus1: 'con' },
  skills: ['investigation', 'medicine'],
  spells: {
    cantrips: ['Fire Bolt', 'Light', 'Mage Hand'],
    spellbook: ['Detect Magic', 'Feather Fall', 'Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
    prepared: ['Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
  },
};

type Row = Record<string, unknown>;
interface Sheet {
  hp: { current: number; max: number; temp: number };
  hitDice: { die: string; total: number; spent: number };
  spells?: { prepared?: string[]; granted?: { name: string; pathId: string }[] };
}

/** One call of an Edge Function, tried again while the local functions server wakes up or restarts a worker. */
async function fn(name: string, token: string, body: object) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${stack.url}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.status < 500 || attempt === 12) return { status: r.status, body: await r.json().catch(() => null) };
    await r.text();
    await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

/** Every body a page receives from the stack, to scan for what must never reach a player. */
function recordResponses(page: Page) {
  const bodies: string[] = [];
  page.on('response', r => {
    if (!r.url().startsWith(stack.url)) return;
    void r
      .text()
      .then(t => bodies.push(t))
      .catch(() => undefined);
  });
  return bodies;
}

/** A refusal: an HTTP error, whatever its code. */
const refused = (r: { status: number }) => r.status >= 400;

test('Phase 6: paths, injuries, rests, resources, downtime, travel, light, hazards and traps @phase6-e2e', async ({
  browser,
}) => {
  test.setTimeout(MAX_MINUTES * 60_000);
  const started = Date.now();
  const dm = await person(browser, 'dm-p6');
  const a = await person(browser, 'player-p6a');
  const b = await person(browser, 'player-p6b');
  const aSaw = recordResponses(a.page);
  const bSaw = recordResponses(b.page);
  const apiSaw: string[] = [];
  let campaignId = '';
  let brannoc = '';
  let mira = '';
  let vanguard = '';
  let lanterns = '';
  let pathId = '';
  let injuryId = '';
  let periodId = '';
  let activityId = '';
  let mapId = '';
  let dartTrap = '';
  let latchTrap = '';
  let hiddenTrap = '';
  let combatId = '';
  const steps: Record<string, string> = {};

  /** A named step that prints how long it took (the whole test has 12 minutes). */
  const step = (title: string, body: () => Promise<void>) =>
    test.step(title, async () => {
      const t = Date.now();
      await body();
      console.log(`  ${title.split('.')[0]}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    });
  /** A player's API call, its response kept for the leak scan. */
  const as = async (p: typeof a, call: (token: string) => Promise<{ status: number; body: unknown }>) => {
    const r = await call(await p.token());
    apiSaw.push(JSON.stringify(r.body ?? null));
    return r;
  };
  const dmRpc = async (name: string, args: object) => {
    const r = await rpc(await dm.token(), name, args);
    expect(r.status, `${name}: ${JSON.stringify(r.body)}`).toBeLessThan(300);
    return r.body;
  };
  const clock = async () =>
    Number((await rows(await dm.token(), `campaigns?id=eq.${campaignId}&select=game_seconds`))[0].game_seconds);
  const sheetOf = async (id: string) =>
    (await rows(await dm.token(), `characters?id=eq.${id}&select=sheet,exhaustion,level_applied`))[0] as {
      sheet: Sheet;
      exhaustion: number;
      level_applied: number;
    };
  const restFn = (p: typeof a, body: object) => as(p, token => fn('rest', token, { campaignId, ...body }));
  const spent = async (feature: string) => {
    const [use] = await rows(await dm.token(), `character_feature_uses?character_id=eq.${brannoc}&select=used`);
    return Number((use?.used as Record<string, number> | undefined)?.[feature] ?? 0);
  };

  await step('0. Two players, a fighter and a wizard in two groups; the fighter reaches level 2', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a, b]);
    for (const [p, choices] of [
      [a, BRANNOC],
      [b, MIRA],
    ] as const) {
      const made = await fn('create-character', await p.token(), { campaignId, choices });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      if (p === a) brannoc = (made.body as { characterId: string }).characterId;
      else mira = (made.body as { characterId: string }).characterId;
    }
    vanguard = (await dmRpc('create_group', { p_campaign: campaignId, p_name: 'The Vanguard' })) as string;
    lanterns = (await dmRpc('create_group', { p_campaign: campaignId, p_name: 'The Lanterns' })) as string;
    await dmRpc('assign_character', { p_character: brannoc, p_group: vanguard });
    await dmRpc('assign_character', { p_character: mira, p_group: lanterns });
    // level 2 brings Action Surge
    await dmRpc('award_xp', {
      p_target_type: 'character',
      p_target_id: brannoc,
      p_amount: 300,
      p_source: 'milestone',
      p_note: 'The road so far',
    });
    const up = await fn('apply-level-up', await a.token(), {
      characterId: brannoc,
      choices: { toLevel: 2, hitPoints: { method: 'average' }, spells: { cantrips: [], prepared: [], spellbook: [] } },
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect((await sheetOf(brannoc)).level_applied).toBe(2);
    // the custom spell the path teaches (a DM variant needs one in the campaign)
    await insert(await dm.token(), 'custom_content', {
      campaign_id: campaignId,
      kind: 'spell',
      name: 'Regenerate',
      definition: { level: 7, school: 'transmutation' },
    });
  });

  await step('1. Brannoc asks for Regenerate; the DM approves a variant with four steps and a hidden one', async () => {
    const asked = await as(a, t =>
      rpc(t, 'request_path', {
        p_character: brannoc,
        p_goal: { kind: 'spell', ref: 'Regenerate' },
        p_reason: 'To grow back what the hag took',
      }),
    );
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const requestId = (asked.body as { id: string }).id;
    await dmRpc('approve_request', {
      p_request: requestId,
      p_path: {
        name: 'The Green Rite',
        mode: 'variant',
        dmNotes: `${CANARY.pathSecret}: the elder lies about the price`,
        reward: { kind: 'add_spell', params: { spell: 'Regenerate' } },
        steps: [
          { kind: 'meet_npc', title: 'Find the Moonwell elder', state: 'revealed', params: { npc: 'Moonwell Elder' } },
          { kind: 'obtain_item', title: 'Bring a troll heart', state: 'revealed', params: { item: 'Troll Heart' } },
          { kind: 'downtime_days', title: 'Study the rite', state: 'revealed', params: { days: 3 } },
          { kind: 'pass_check', title: 'Endure the rite', state: 'revealed', params: { skill: 'athletics', dc: 1 } },
          { kind: 'obtain_item', title: `${CANARY.hiddenStep}: the nest`, params: { item: 'Phoenix Feather' } },
        ],
      },
    });
    const [made] = (await dmRpc('get_paths_dm', { p_campaign: campaignId, p_character: brannoc })) as {
      id: string;
      steps: { id: string; title: string }[];
    }[];
    pathId = made.id;
    for (const s of made.steps) steps[s.title.split(':')[0]] = s.id;
    expect(made.steps).toHaveLength(5);

    // the player sees the four shown steps only, through the API and on the page
    const mine = await as(a, t => rpc(t, 'get_my_paths', { p_character: brannoc }));
    expect(mine.status).toBe(200);
    const text = JSON.stringify(mine.body);
    for (const title of ['Find the Moonwell elder', 'Bring a troll heart', 'Study the rite', 'Endure the rite']) {
      expect(text).toContain(title);
    }
    expect(text).not.toContain(CANARY.hiddenStep);
    expect(text).not.toContain(CANARY.pathSecret);
    await a.page.goto(`/campaigns/${campaignId}/characters/${brannoc}/paths`);
    await expect(a.page.getByRole('region', { name: 'Steps' }).getByText('Endure the rite')).toBeVisible();
    await expect(a.page.getByText(CANARY.hiddenStep)).toHaveCount(0);
  });

  await step(
    '2. Play completes the steps: a line, an item, a downtime activity, a check; the hidden one waits',
    async () => {
      const token = await dm.token();
      // the elder speaks to the Vanguard
      const elder = (
        await insert(token, 'entities', {
          campaign_id: campaignId,
          type: 'npc',
          name: 'Moonwell Elder',
          visible_to_players: true,
        })
      ).id as string;
      await dmRpc('say_line', {
        p_npc: elder,
        p_text: 'So you seek the rite.',
        p_options: [],
        p_group_ids: [vanguard],
      });
      // a troll heart is given
      await dmRpc('create_item', {
        p_campaign: campaignId,
        p_name: 'Troll Heart',
        p_kind: 'quest',
        p_definition: {},
        p_owner_type: 'character',
        p_owner_id: brannoc,
      });
      // a downtime activity linked to the study step, finished (step 6 checks its period, charge and check)
      const period = (await dmRpc('open_period', {
        p_campaign: campaignId,
        p_name: 'The long winter',
        p_days: 10,
        p_move_clock: true,
        p_acknowledge: true,
      })) as { id: string };
      periodId = period.id;
      const proposed = await as(a, t =>
        rpc(t, 'propose_activity', {
          p_period: periodId,
          p_character: brannoc,
          p_kind: 'research',
          p_title: 'Study the rite with the elder',
          p_days: 3,
        }),
      );
      expect(proposed.status, JSON.stringify(proposed.body)).toBe(200);
      activityId = (proposed.body as { id: string }).id;
      const linked = await as(a, t =>
        rpc(t, 'link_activity_step', { p_activity: activityId, p_step: steps['Study the rite'] }),
      );
      expect(linked.status, JSON.stringify(linked.body)).toBe(200);
      await dmRpc('approve_activity', {
        p_activity: activityId,
        p_days: 3,
        p_cost: { gp: 5 },
        // Athletics on Strength 17 (+3): even a natural 1 makes DC 1, which History on Intelligence 8 (-1) would not
        p_check: { skill: 'athletics', dc: 1, showOdds: true },
      });
      const spentDays = await as(a, t => rpc(t, 'spend_days', { p_activity: activityId, p_days: 3 }));
      expect(spentDays.status, JSON.stringify(spentDays.body)).toBe(200);
      const activityCheck = (await dmRpc('request_activity_check', { p_activity: activityId })) as string;
      const rolledActivity = await as(a, t =>
        fn('roll', t, { action: 'roll', campaignId, characterId: brannoc, requestId: activityCheck }),
      );
      expect(rolledActivity.status, JSON.stringify(rolledActivity.body)).toBe(200);
      await dmRpc('complete_activity', { p_activity: activityId, p_note: 'The rite is learnt by heart' });
      // the rite's check, through the roll function
      const stepCheck = (await dmRpc('request_step_check', { p_step: steps['Endure the rite'] })) as string;
      const rolledStep = await as(a, t =>
        fn('roll', t, { action: 'roll', campaignId, characterId: brannoc, requestId: stepCheck }),
      );
      expect(rolledStep.status, JSON.stringify(rolledStep.body)).toBe(200);

      const state = async () =>
        Object.fromEntries(
          (await rows(await dm.token(), `path_steps?path_id=eq.${pathId}&select=id,state`)).map(s => [s.id, s.state]),
        );
      await expect.poll(async () => (await state())[steps['Endure the rite']]).toBe('done');
      const now = await state();
      for (const k of ['Find the Moonwell elder', 'Bring a troll heart', 'Study the rite'])
        expect(now[steps[k]]).toBe('done');

      // the feather arrives first: the hidden step stays hidden, and the player still cannot read it
      await dmRpc('create_item', {
        p_campaign: campaignId,
        p_name: 'Phoenix Feather',
        p_kind: 'quest',
        p_definition: {},
        p_owner_type: 'character',
        p_owner_id: brannoc,
      });
      expect((await state())[steps[CANARY.hiddenStep]]).toBe('hidden');
      expect(JSON.stringify((await as(a, t => rpc(t, 'get_my_paths', { p_character: brannoc }))).body)).not.toContain(
        CANARY.hiddenStep,
      );
      // revealed, it completes at once from the earlier event; the path is ready for the DM
      await dmRpc('reveal_step', { p_step: steps[CANARY.hiddenStep] });
      expect((await state())[steps[CANARY.hiddenStep]]).toBe('done');
      const [p] = await rows(await dm.token(), `paths?id=eq.${pathId}&select=status`);
      expect(p.status).toBe('ready');
    },
  );

  await step('3. Lost left arm: the greatsword locks and Athletics is at disadvantage; the path cures it', async () => {
    await dmRpc('create_item', {
      p_campaign: campaignId,
      p_name: 'Greatsword of the Drowned',
      p_kind: 'magic',
      p_definition: {
        weapon: {
          category: 'martial',
          kind: 'melee',
          damage: { dice: '2d6', type: 'slashing' },
          properties: ['heavy', 'two-handed'],
          mastery: 'graze',
        },
        requirements: [{ stat: 'str', min: 17, onUnmet: 'lock' }],
      },
      p_owner_type: 'character',
      p_owner_id: brannoc,
    });
    const injury = (await dmRpc('apply_injury', {
      p_character: brannoc,
      p_injury: {
        name: 'Lost left arm',
        bodyPart: 'Arm',
        notes: CANARY.injuryNote,
        consequences: [
          { kind: 'lock_items', tags: ['two_handed', 'shield'] },
          { kind: 'disadvantage', on: 'check', skill: 'athletics' },
        ],
        cures: [
          { kind: 'path', pathId, visibility: 'visible', label: 'The Green Rite' },
          { kind: 'item', itemRef: CANARY.hiddenCure, visibility: 'hidden' },
        ],
      },
    })) as { id: string };
    injuryId = injury.id;

    const page = a.page;
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}`);
    const card = page.getByRole('article', { name: 'Lost left arm' });
    await expect(card).toContainText('The Greatsword of the Drowned is locked while this lasts.');
    await page.getByRole('button', { name: /^Athletics \+5/ }).click();
    await expect(page.getByRole('dialog').getByRole('list', { name: 'Advantage and disadvantage' })).toContainText(
      'Disadvantage: Lost left arm',
    );
    await page.keyboard.press('Escape');

    // the DM approves the completed path: the server adds the spell and the audit has it
    await dmRpc('complete_path', { p_path: pathId, p_note: 'The rite worked' });
    const { sheet } = await sheetOf(brannoc);
    expect(sheet.spells?.granted).toEqual([expect.objectContaining({ name: 'Regenerate', pathId })]);
    const audit = await rows(await dm.token(), `path_audit?path_id=eq.${pathId}&action=eq.completed&select=details`);
    expect(audit).toHaveLength(1);
    // which offers the cure; the DM confirms, and the arm is mended
    const [offer] = await rows(
      await dm.token(),
      `injury_cure_offers?injury_id=eq.${injuryId}&status=eq.open&select=id,cure_id`,
    );
    expect(offer).toBeTruthy();
    await dmRpc('cure_injury', { p_injury: injuryId, p_offer: offer.id, p_note: 'The rite regrew it' });
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}/pack`);
    await expect(page.getByText('Greatsword of the Drowned').first()).toBeVisible();
    await expect(page.getByText('Locked while this lasts: Lost left arm')).toHaveCount(0);
  });

  await step('4. Rests: short, long, a second long refused, none in a combat, the other group warned', async () => {
    const token = await dm.token();
    // wounded, tired, Second Wind and Action Surge spent (step 5 follows them), and Mira has cast with a slot
    const { sheet } = await sheetOf(brannoc);
    const hurt = await rest(token, `characters?id=eq.${brannoc}`, {
      method: 'PATCH',
      body: JSON.stringify({ sheet: { ...sheet, hp: { ...sheet.hp, current: 3 } }, exhaustion: 1 }),
    });
    expect(hurt.status, JSON.stringify(hurt.body)).toBe(200);
    for (const feature of ['Second Wind', 'Second Wind', 'Action Surge']) {
      const used = await as(a, t => rpc(t, 'use_resource', { p_character: brannoc, p_feature: feature }));
      expect(used.status, `${feature}: ${JSON.stringify(used.body)}`).toBe(200);
    }
    expect(await spent('Second Wind')).toBe(2);
    expect(await spent('Action Surge')).toBe(1);
    const cast = await as(b, t =>
      rpc(t, 'cast_spell', { p_character: mira, p_spell: 'Magic Missile', p_slot_level: 1 }),
    );
    expect(cast.status, JSON.stringify(cast.body)).toBe(200);
    const swap = ['Mage Armor', 'Magic Missile', 'Sleep', 'Feather Fall'];
    expect(refused(await as(b, t => rpc(t, 'set_prepared_spells', { p_character: mira, p_prepared: swap })))).toBe(
      true,
    );

    // another group has the spotlight: moving the clock needs the DM's acknowledgement
    await dmRpc('set_spotlight', { p_campaign: campaignId, p_group: lanterns, p_summary: 'Mira reads' });
    const warned = await fn('rest', token, {
      campaignId,
      action: 'approve_rest',
      startNow: true,
      kind: 'short',
      groupId: vanguard,
    });
    expect(warned.status).toBe(409);
    expect(warned.body).toMatchObject({ needsAcknowledgement: true });
    await dmRpc('set_spotlight', { p_campaign: campaignId, p_group: null, p_summary: '' });

    // a short rest: asked, approved, one Hit Point Die spent, an hour on the clock
    let before = await clock();
    const asked = await restFn(a, { action: 'request_rest', kind: 'short', groupId: vanguard });
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const requestId = (asked.body as { request: { id: string } }).request.id;
    expect((await fn('rest', token, { campaignId, action: 'approve_rest', requestId })).status).toBe(200);
    const chose = await restFn(a, { action: 'submit_hit_dice_choices', requestId, characterId: brannoc, dice: 1 });
    expect(chose.status, JSON.stringify(chose.body)).toBe(200);
    expect(await clock()).toBe(before + 3600);
    const [short] = await rows(token, `rest_log?campaign_id=eq.${campaignId}&kind=eq.short&select=results`);
    const result = (
      short.results as Record<string, { hp: number; hpBefore: number; healed: number; perDie: unknown[] }>
    )[brannoc];
    expect(result.perDie).toHaveLength(1);
    expect((await sheetOf(brannoc)).sheet.hp.current).toBe(result.hp);
    // Second Wind healed him on the server first, so the rest starts where the log says
    const max = (await sheetOf(brannoc)).sheet.hp.max;
    expect(result.hp).toBe(Math.min(max, result.hpBefore + result.healed));
    // two Second Winds can roll him back to full; a die then heals nothing, and otherwise at least 1
    if (result.hpBefore < max) expect(result.healed).toBeGreaterThanOrEqual(1);
    else expect(result.healed).toBe(0);
    // step 5 reads the resources here, after the short rest
    expect(await spent('Second Wind')).toBe(1);
    expect(await spent('Action Surge')).toBe(0);

    // long rests for both groups: 8 hours each, everything back, Exhaustion down by one
    for (const [group, p] of [
      [vanguard, a],
      [lanterns, b],
    ] as const) {
      before = await clock();
      const long = await restFn(p, { action: 'request_rest', kind: 'long', groupId: group });
      expect(long.status, JSON.stringify(long.body)).toBe(200);
      const id = (long.body as { request: { id: string } }).request.id;
      expect((await fn('rest', token, { campaignId, action: 'approve_rest', requestId: id })).status).toBe(200);
      const done = await fn('rest', token, { campaignId, action: 'complete_rest', requestId: id });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(await clock()).toBe(before + 8 * 3600);
    }
    const after = await sheetOf(brannoc);
    expect(after.sheet.hp.current).toBe(after.sheet.hp.max);
    expect(after.sheet.hitDice.spent).toBe(0);
    expect(after.exhaustion).toBe(0);
    expect(await spent('Second Wind')).toBe(0);
    const [slots] = await rows(token, `character_spell_state?character_id=eq.${mira}&select=slots_used,prepare_open`);
    expect((slots.slots_used as number[]).every(n => n === 0)).toBe(true);
    expect(slots.prepare_open).toBe(true);
    // after a long rest Mira may change her prepared spells
    const changed = await as(b, t => rpc(t, 'set_prepared_spells', { p_character: mira, p_prepared: swap }));
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);

    // another long rest so soon is refused (SRD 5.2.1: 16 hours after the last one)
    const again = await restFn(a, { action: 'request_rest', kind: 'long', groupId: vanguard });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).toMatch(/Brannoc: After a Long Rest, you must wait at least 16 hours/);

    // nor is a rest allowed during a combat
    combatId = randomUUID();
    const made = await fn('combat', token, {
      idempotencyKey: randomUUID(),
      campaignId,
      combatId,
      action: 'create_combat',
      version: 0,
      name: 'In the dark',
      grid: { squareFt: 5, pxPerSquare: 70 },
      settings: { showMonsterOdds: true, groupedInitiative: false, diagonalRule: 'chebyshev' },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const joined = await fn('combat', token, {
      idempotencyKey: randomUUID(),
      campaignId,
      combatId,
      action: 'add_combatants',
      version: 1,
      combatants: [
        { characterId: brannoc, x: 2, y: 2 },
        { monsterRef: 'srd:wolf', side: 'enemy', x: 3, y: 2 },
      ],
    });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    const inFight = await restFn(a, { action: 'request_rest', kind: 'short', groupId: vanguard });
    expect(inFight.status).toBe(409);
    expect(JSON.stringify(inFight.body)).toMatch(/combat/i);
  });

  await step('5. Class resources: Second Wind and Action Surge come back on the right rest', async () => {
    // counted in step 4: Second Wind 2 spent, one back on the short rest, all on the long; Action Surge back on the short
    const log = await rows(
      await dm.token(),
      `feature_use_log?character_id=eq.${brannoc}&kind=eq.use&select=feature,amount&order=created_at`,
    );
    expect(log.filter(l => l.feature === 'Second Wind')).toHaveLength(2);
    expect(log.filter(l => l.feature === 'Action Surge')).toHaveLength(1);
    expect(await spent('Second Wind')).toBe(0);
    expect(await spent('Action Surge')).toBe(0);
  });

  await step('6. Downtime: a 10-day period, a charged activity, a completed check', async () => {
    const token = await dm.token();
    const [period] = await rows(token, `downtime_periods?id=eq.${periodId}&select=days`);
    expect(period.days).toBe(10);
    const [activity] = await rows(
      token,
      `downtime_activities?id=eq.${activityId}&select=status,cost,days_done,outcome`,
    );
    expect(activity).toMatchObject({ status: 'completed', cost: { gp: 5 }, days_done: 3 });
    expect((activity.outcome as { check: { dc: number; success: boolean } }).check).toMatchObject({
      dc: 1,
      success: true,
    });
    const ledger = await rows(token, `ledger?campaign_id=eq.${campaignId}&kind=eq.coin&select=note,amount`);
    const charged = ledger.filter(l => String(l.note).startsWith('Downtime:'));
    expect(charged).toHaveLength(1);
    expect(charged[0].amount).toMatchObject({ gp: -5 });
  });

  await step(
    '7. Travel: a calibrated map, a three-day route, three days with clock, weather and encounters',
    async () => {
      const token = await dm.token();
      const image = `${campaignId}/vale.png`;
      const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
        method: 'POST',
        headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
        body: PNG,
      });
      expect(upload.status, await upload.clone().text()).toBe(200);
      const vale = (
        await insert(token, 'maps', {
          campaign_id: campaignId,
          name: 'The Long Vale',
          image_path: image,
          width: 2000,
          height: 1400,
          visible_to_players: true,
        })
      ).id as string;
      // calibrated as the scale tool saves it: 1,600 pixels are 70 miles, so the map is 87.5 miles across
      const scaled = await rest(token, `maps?id=eq.${vale}`, {
        method: 'PATCH',
        body: JSON.stringify({ scale_width: 87.5, scale_unit: 'mi' }),
      });
      expect(scaled.status, JSON.stringify(scaled.body)).toBe(200);
      const fields = (
        await insert(token, 'regions', {
          map_id: vale,
          name: 'Barley Fields',
          cx: 1000,
          cy: 700,
          radius: 900,
          terrain: 'grassland',
          visible_to_players: true,
        })
      ).id as string;
      await insert(token, 'region_content', { region_id: fields, kind: 'creature', name: 'Field mice' });
      await insert(token, 'weather_zones', {
        campaign_id: campaignId,
        map_id: vale,
        name: 'The Vale',
        center_x: 1000,
        center_y: 700,
        radius: 1300,
        climate: 'temperate',
      });
      const route = (await dmRpc('save_route', {
        p_route: null,
        p_map: vale,
        p_name: 'Across the Vale',
        p_points: [
          { x: 200, y: 700 },
          { x: 1800, y: 700 },
        ],
        p_pace: 'normal',
        p_hours: 8,
        p_group: null,
      })) as string;
      await dmRpc('start_journey', { p_route: route, p_group: lanterns });
      const start = await clock();
      for (let day = 1; day <= 3; day++) {
        const r = await fn('roll', token, { action: 'travel-day', campaignId, routeId: route });
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        // the weather where they stop for the night
        expect((r.body as { weather: unknown }).weather, `day ${day}`).toBeTruthy();
        expect(await clock()).toBe(start + day * 86_400);
      }
      const days = await rows(token, `travel_route_days?route_id=eq.${route}&select=clock_from,clock_to`);
      expect(days).toHaveLength(3);
      for (const d of days) expect(Number(d.clock_to) - Number(d.clock_from)).toBe(86_400);
      const rolled = await rows(token, `encounter_rolls?campaign_id=eq.${campaignId}&select=region_name`);
      expect(rolled.map(r => r.region_name)).toEqual(['Barley Fields', 'Barley Fields', 'Barley Fields']);
      const [r] = await rows(token, `travel_routes?id=eq.${route}&select=status`);
      expect(r.status).toBe('finished');
    },
  );

  await step('8. Light and hazards: an attack in darkness says why; a 30-foot fall is applied', async () => {
    const token = await dm.token();
    const image = `${campaignId}/crypt.png`;
    await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    // the trap corridor of step 9, dark: 1,400 pixels across 700 feet
    mapId = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'The Crypt',
        image_path: image,
        width: 1400,
        height: 840,
        visible_to_players: true,
        scale_width: 700,
        scale_unit: 'ft',
        ambient_light: 'dark',
      })
    ).id as string;
    // the fight of step 4 moves to the crypt and starts
    const base = { campaignId, combatId };
    const [c] = await rows(token, `combats?id=eq.${combatId}&select=version`);
    let version = Number(c.version);
    const set = await rest(token, `combats?id=eq.${combatId}`, {
      method: 'PATCH',
      body: JSON.stringify({ map_id: mapId }),
    });
    expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);
    for (const s of [{ action: 'roll_initiative' }, { action: 'start' }]) {
      const r = await fn('combat', token, { idempotencyKey: randomUUID(), ...base, ...s, version });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      version++;
    }
    const ids: Record<string, string> = {};
    for (const x of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`))
      ids[x.name as string] = x.id as string;
    const preview = await as(a, t =>
      fn('combat', t, {
        action: 'preview_attack',
        ...base,
        attackerId: ids.Brannoc,
        targetId: ids.Wolf,
        weaponId: 'unarmed',
      }),
    );
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const mode = (preview.body as { mode: { mode: string; reasons: { text: string }[] } }).mode;
    expect(mode.mode).toBe('disadvantage');
    expect(mode.reasons.map(r => r.text)).toContain('You cannot see the target in darkness');
    const ended = await fn('combat', token, { idempotencyKey: randomUUID(), ...base, action: 'end_combat', version });
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);

    // Mira falls 30 feet: 3d6, as logged, off the sheet, landing Prone
    const hpBefore = (await sheetOf(mira)).sheet.hp;
    const fall = await fn('roll', token, {
      action: 'hazard',
      campaignId,
      hazard: 'fall',
      heightFt: 30,
      targets: [{ characterId: mira }],
    });
    expect(fall.status, JSON.stringify(fall.body)).toBe(200);
    const [entry] = await rows(token, `hazard_log?character_id=eq.${mira}&select=damage,hp_after,details`);
    const rolls = (entry.details as { rolls: number[] }).rolls;
    expect(rolls).toHaveLength(3);
    expect(entry.damage).toBe(rolls.reduce((n, r) => n + r, 0));
    expect(entry.hp_after).toBe(Math.max(0, hpBefore.current - Math.max(0, (entry.damage as number) - hpBefore.temp)));
    expect((await sheetOf(mira)).sheet.hp.current).toBe(entry.hp_after);
  });

  await step('9. Traps: Brannoc notices the dart trap and Mira does not; it goes off; he disarms another', async () => {
    const token = await dm.token();
    const trap = async (name: string, x: number, detectDc: number, disarmDc: number, effect: object, notes = '') => {
      const t = await insert(token, 'traps', {
        map_id: mapId,
        name,
        shape: 'circle',
        x,
        y: 420,
        radius: 5,
        detect: { skill: 'perception', dc: detectDc, passive: true },
        trigger: 'enter',
        disarm: { skill: 'sleightOfHand', dc: disarmDc, tool: null, showOdds: false },
      });
      await insert(token, 'trap_secrets', { trap_id: t.id, campaign_id: campaignId, effect, notes });
      return t.id as string;
    };
    // the dart template's numbers (an app default): DC 13 to notice, a DC 13 Dexterity save, 2d4 piercing, half on a save
    dartTrap = await trap(
      'Dart trap',
      400,
      13,
      15,
      {
        save: { ability: 'dex', dc: 13, onSuccess: 'half' },
        damage: [{ dice: '2d4', type: 'piercing' }],
        conditions: [],
        text: CANARY.trapEffect,
      },
      CANARY.trapNotes,
    );
    latchTrap = await trap('Spring latch', 1000, 5, 1, { save: null, damage: [], conditions: [], text: 'A click' });
    hiddenTrap = await trap(CANARY.hiddenTrap, 1300, 30, 30, { save: null, damage: [], conditions: [], text: '' });

    // both groups stop 10 pixels from its edge (5 feet, half a foot a pixel), not in it; only the Vanguard notices it
    const place = async (group: string, x: number) => {
      const moved = await fn('roll', token, {
        action: 'move-group',
        campaignId,
        groupId: group,
        mapId,
        regionId: null,
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      const at = await rest(token, `party_groups?id=eq.${group}`, {
        method: 'PATCH',
        body: JSON.stringify({ x, y: 420 }),
      });
      expect(at.status, JSON.stringify(at.body)).toBe(200);
      const checked = await fn('roll', token, { action: 'trap-check', campaignId, groupId: group });
      expect(checked.status, JSON.stringify(checked.body)).toBe(200);
      return checked.body as { detected: { name: string }[]; triggered: { name: string }[] };
    };
    expect((await place(lanterns, 385)).detected).toEqual([]);
    expect((await place(vanguard, 385)).detected.map(t => t.name)).toEqual(['Dart trap']);
    const found = await rows(token, `trap_detections?trap_id=eq.${dartTrap}&select=group_id,how`);
    expect(found).toEqual([{ group_id: vanguard, how: 'passive' }]);
    expect((await as(a, t => rpc(t, 'get_traps_for_player', { p_map: mapId }))).body).toEqual([
      expect.objectContaining({ name: 'Dart trap' }),
    ]);
    expect((await as(b, t => rpc(t, 'get_traps_for_player', { p_map: mapId }))).body).toEqual([]);

    // the Vanguard walks into it: the DM is asked, and applies it
    const into = await place(vanguard, 400);
    expect(into.triggered.map(t => t.name)).toEqual(['Dart trap']);
    const [prompt] = await rows(token, `trap_prompts?trap_id=eq.${dartTrap}&status=eq.open&select=id`);
    const hpBefore = (await sheetOf(brannoc)).sheet.hp.current;
    const applied = await fn('roll', token, { action: 'trap-resolve', campaignId, promptId: prompt.id });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    const [logged] = await rows(token, `trap_log?trap_id=eq.${dartTrap}&event=eq.applied&select=details`);
    const d = logged.details as {
      damage: number;
      hpBefore: number;
      hpAfter: number;
      save: { success: boolean; dc: number };
      rolled: { total: number }[];
    };
    expect(d.save.dc).toBe(13);
    expect(d.damage).toBe(d.save.success ? Math.floor(d.rolled[0].total / 2) : d.rolled[0].total);
    expect(d.hpBefore).toBe(hpBefore);
    expect((await sheetOf(brannoc)).sheet.hp.current).toBe(d.hpAfter);
    const [dart] = await rows(token, `traps?id=eq.${dartTrap}&select=state`);
    expect(dart.state).toBe('triggered');

    // the spring latch, noticed on the way (DC 5), is disarmed with a DC 1 check
    await place(vanguard, 985);
    const asked = await as(a, t => rpc(t, 'request_disarm', { p_trap: latchTrap, p_character: brannoc }));
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const rolled = await as(a, t =>
      fn('roll', t, { action: 'roll', campaignId, characterId: brannoc, requestId: asked.body as string }),
    );
    expect(rolled.status, JSON.stringify(rolled.body)).toBe(200);
    await expect
      .poll(async () => (await rows(token, `traps?id=eq.${latchTrap}&select=state`))[0].state)
      .toBe('disarmed');
  });

  await step('10. Security: what a player can neither read nor do, through direct API calls', async () => {
    const [ta, tb] = [await a.token(), await b.token()];
    // nothing hidden is readable
    for (const [token, path] of [
      [tb, `path_steps?path_id=eq.${pathId}&select=id`],
      [ta, `path_secrets?select=path_id`],
      [ta, `injury_secrets?select=injury_id`],
      [ta, `traps?select=id`],
      [ta, `trap_secrets?select=trap_id`],
      [ta, `trap_log?select=id`],
      [ta, `trap_prompts?select=id`],
      [tb, `downtime_activities?character_id=eq.${brannoc}&select=id`],
      [tb, `injuries?character_id=eq.${brannoc}&select=id`],
    ] as const) {
      const r = await rest(token, path);
      apiSaw.push(JSON.stringify(r.body));
      expect(r.body, path).toEqual([]);
    }
    const injuries = await as(a, t => rpc(t, 'get_my_injuries', { p_character: brannoc }));
    expect(JSON.stringify(injuries.body)).not.toContain(CANARY.hiddenCure);
    expect(refused(await as(b, t => rpc(t, 'get_my_injuries', { p_character: brannoc })))).toBe(true);
    expect(refused(await as(a, t => rpc(t, 'get_paths_dm', { p_campaign: campaignId })))).toBe(true);

    // nothing a player does approves, completes, cures, moves the clock or sets off a trap
    const asked = await as(a, t =>
      rpc(t, 'request_path', { p_character: brannoc, p_goal: { kind: 'custom', text: 'A second arm' } }),
    );
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const pathRequest = (asked.body as { id: string }).id;
    const restAsked = await restFn(b, { action: 'request_rest', kind: 'short', groupId: lanterns });
    expect(restAsked.status, JSON.stringify(restAsked.body)).toBe(200);
    const restRequest = (restAsked.body as { request: { id: string } }).request.id;
    const attempts: [string, () => Promise<{ status: number; body: unknown }>][] = [
      ['approve their own path request', () => as(a, t => rpc(t, 'approve_request', { p_request: pathRequest }))],
      ['approve their own rest', () => restFn(b, { action: 'approve_rest', requestId: restRequest })],
      [
        'start a rest without the DM',
        () => restFn(b, { action: 'approve_rest', startNow: true, kind: 'long', groupId: lanterns }),
      ],
      ['complete a path', () => as(a, t => rpc(t, 'complete_path', { p_path: pathId }))],
      ['complete a step', () => as(a, t => rpc(t, 'complete_step', { p_step: steps['Find the Moonwell elder'] }))],
      ['reveal a step', () => as(a, t => rpc(t, 'reveal_step', { p_step: steps[CANARY.hiddenStep] }))],
      [
        'apply an injury',
        () =>
          as(a, t =>
            rpc(t, 'apply_injury', { p_character: mira, p_injury: { name: 'Bruise', consequences: [], cures: [] } }),
          ),
      ],
      ['cure an injury', () => as(a, t => rpc(t, 'cure_injury', { p_injury: injuryId }))],
      ['advance the clock', () => as(a, t => rpc(t, 'advance_clock', { p_campaign: campaignId, p_seconds: 3600 }))],
      [
        'open a downtime period',
        () => as(a, t => rpc(t, 'open_period', { p_campaign: campaignId, p_name: 'Holiday', p_days: 5 })),
      ],
      ['trigger a trap', () => as(a, t => rpc(t, 'trigger_trap', { p_trap: hiddenTrap }))],
      ['reset a trap', () => as(a, t => rpc(t, 'reset_trap', { p_trap: dartTrap }))],
      ['check for traps', () => as(a, t => fn('roll', t, { action: 'trap-check', campaignId, groupId: vanguard }))],
      [
        'write a trap',
        () =>
          as(a, t =>
            rest(t, `traps?id=eq.${dartTrap}`, { method: 'PATCH', body: JSON.stringify({ state: 'disarmed' }) }),
          ),
      ],
    ];
    for (const [what, attempt] of attempts) {
      const r = await attempt();
      // a PATCH that matches no row is a 200 with nothing changed: both are refusals here
      const blocked = refused(r) || (Array.isArray(r.body) && r.body.length === 0);
      expect(blocked, `a player could ${what}: ${r.status} ${JSON.stringify(r.body)}`).toBe(true);
    }
    const [dart] = await rows(await dm.token(), `traps?id=eq.${dartTrap}&select=state`);
    expect(dart.state).toBe('triggered');

    // and no response either player received, in the browser or from the API, carried a hidden string
    await a.page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await b.page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await a.page.waitForLoadState('networkidle');
    await b.page.waitForLoadState('networkidle');
    const everything = [...aSaw, ...bSaw, ...apiSaw];
    expect(everything.length).toBeGreaterThan(20);
    // the hidden step is shown since step 2, so its title may now be read: steps 1 and 2 checked it while hidden
    const secrets = Object.values(CANARY).filter(c => c !== CANARY.hiddenStep);
    for (const body of everything) {
      for (const secret of secrets) expect(body).not.toContain(secret);
    }
    for (const body of bSaw) expect(body).not.toContain('Dart trap');

    const minutes = (Date.now() - started) / 60_000;
    console.log(`  Phase 6 took ${minutes.toFixed(1)} minutes`);
    expect(minutes).toBeLessThan(MAX_MINUTES);
  });
});
