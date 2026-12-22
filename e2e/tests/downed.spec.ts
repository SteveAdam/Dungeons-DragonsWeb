// P5-10: the downed flow and the end of a combat, end to end. Aldric (player A) and Brin (player B) fight a wolf and a
// goblin. The DM drops Aldric to 0 hit points: on his turn his player sees the pips and the odds and rolls a death
// save from the screen; damage at 0 hit points adds a failure; player B never receives Aldric's pips. The DM heals
// him (the saves reset), finishes both monsters, and ends the combat from the screen: the summary lists the monsters
// and their XP, the XP goes to the Party's ledger (source 'encounter'), and Aldric's sheet keeps his final hit points.
// The past combat is in both players' history.
import { expect, test, type Page, type Response } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, createCharacter, person, rows, rpc, stack } from './helpers';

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

/** Every combat view and combat function answer the page receives. */
function recordResponses(page: Page): string[] {
  const seen: string[] = [];
  page.on('response', (r: Response) => {
    if (!/rpc\/get_combat_view|functions\/v1\/combat/.test(r.url())) return;
    void r
      .text()
      .then(t => seen.push(t))
      .catch(() => {});
  });
  return seen;
}

test('Phase 5: a character goes down, makes death saves, is healed, and the combat ends with XP awarded', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'dm-dwn');
  const a = await person(browser, 'player-dwn-a');
  const b = await person(browser, 'player-dwn-b');
  const bSeen = recordResponses(b.page);
  let campaignId = '';
  let aldricId = '';
  let brinId = '';
  const combatId = randomUUID();
  const ids: Record<string, string> = {};
  const base = () => ({ campaignId, combatId });
  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;
  const version = async () => {
    const view = await rpc(await dm.token(), 'get_combat_view', { p_combat: combatId });
    return view.body.combat as { version: number; currentCombatantId: string | null };
  };
  /** The DM ends turns until it is this combatant's. */
  async function turnTo(name: string) {
    for (let i = 0; i < 10; i++) {
      const c = await version();
      if (c.currentCombatantId === ids[name]) return;
      const next = await combat(await dm.token(), { ...base(), action: 'next_turn', version: c.version });
      expect(next.status, JSON.stringify(next.body)).toBe(200);
    }
    throw new Error(`It never became ${name}'s turn`);
  }
  const dmDo = async (action: string, args: Record<string, unknown>) => {
    const r = await combat(await dm.token(), { ...base(), action, version: (await version()).version, ...args });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  const aldric = async () => {
    const [row] = await rows(await dm.token(), `combatants?id=eq.${ids.Aldric}&select=hp_current,hp_max,death_saves`);
    return row as {
      hp_current: number;
      hp_max: number;
      death_saves: { status: string; successes: number; failures: number } | null;
    };
  };

  await test.step('0. A running combat: Aldric, Brin, a wolf and a goblin', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a, b]);
    aldricId = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    brinId = await createCharacter(b, campaignId, { name: 'Brin', ...FIGHTER });
    const token = await dm.token();
    const steps = [
      { action: 'create_combat', version: 0, name: 'Crossroads', grid: { squareFt: 5, pxPerSquare: 70 } },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: aldricId, x: 2, y: 2 },
          { characterId: brinId, x: 2, y: 4 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 6, y: 2 },
          { monsterRef: 'srd:goblin-warrior', side: 'enemy', x: 6, y: 4 },
        ],
      },
      { action: 'roll_initiative', version: 2 },
      { action: 'start', version: 3 },
    ];
    for (const s of steps) {
      const r = await combat(token, { ...base(), ...s });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
      ids[c.name as string] = c.id as string;
    }
    expect(Object.keys(ids).sort()).toEqual(['Aldric', 'Brin', 'Goblin Warrior', 'Wolf']);
  });

  await test.step('1. Aldric drops to 0; on his turn his player sees the pips and the odds and rolls', async () => {
    const before = await aldric();
    await dmDo('apply_damage', { combatantId: ids.Aldric, parts: [{ amount: before.hp_current, type: 'slashing' }] });
    expect((await aldric()).death_saves?.status).toBe('dying');
    await turnTo('Aldric');
    await a.page.goto(url());
    await b.page.goto(url());
    const panel = a.page.getByRole('region', { name: 'The dying' });
    await expect(panel).toContainText('Aldric is dying.');
    await expect(panel.getByLabel('0 successes and 0 failures')).toBeVisible();
    await expect(panel.getByRole('status')).toContainText('10 or higher on a d20 succeeds (55%)');
    await panel.getByRole('button', { name: 'Roll Aldric’s death save' }).click();
    await expect(a.page.getByRole('log', { name: 'Combat log' })).toContainText(
      /Aldric (made a death saving throw|rolled a 20)/,
    );
    const after = await aldric();
    if (after.death_saves?.status === 'dying') {
      // once a turn; the pips show the roll
      await expect(panel.getByRole('button', { name: 'Death save made this turn' })).toBeDisabled();
      const d = after.death_saves;
      await expect(panel.getByLabel(`${d.successes} successes and ${d.failures} failures`)).toBeVisible();
    }
    // a success or a failure (a 1 is two), or a 20 and back up: no single roll can kill from no failures
    expect(after.death_saves?.status).not.toBe('dead');
    // player B sees that Aldric is down, but not his pips
    await expect(b.page.getByRole('log', { name: 'Combat log' })).toContainText('Aldric');
    await expect(b.page.getByRole('region', { name: 'The dying' })).toHaveCount(0);
  });

  await test.step('2. Damage at 0 hit points adds a failure; then the DM heals him and the saves reset', async () => {
    const now = await aldric();
    if (now.death_saves?.status === 'dying' && (now.death_saves.failures ?? 0) < 2) {
      await dmDo('apply_damage', { combatantId: ids.Aldric, parts: [{ amount: 1, type: 'piercing' }] });
      expect((await aldric()).death_saves?.failures).toBe((now.death_saves.failures ?? 0) + 1);
      await expect(a.page.getByRole('region', { name: 'The dying' })).toContainText(
        `failures ${'●'.repeat(now.death_saves.failures + 1)}`,
      );
    }
    await dmDo('heal', { combatantId: ids.Aldric, amount: 5 });
    const healed = await aldric();
    expect(healed.death_saves).toEqual({ status: 'up', successes: 0, failures: 0 });
    expect(healed.hp_current).toBeGreaterThanOrEqual(5);
    await expect(a.page.getByRole('region', { name: 'The dying' })).toHaveCount(0);
  });

  await test.step('3. The DM finishes the monsters and ends the combat from the screen, awarding the XP', async () => {
    await dmDo('apply_damage', { combatantId: ids.Wolf, parts: [{ amount: 30, type: 'fire' }] });
    await dmDo('apply_damage', { combatantId: ids['Goblin Warrior'], parts: [{ amount: 30, type: 'fire' }] });
    const xpBefore = await rows(await dm.token(), `characters?id=in.(${aldricId},${brinId})&select=id,xp`);
    const page = dm.page;
    await page.goto(url());
    await page.getByRole('button', { name: 'End the combat' }).click();
    const dialog = page.getByRole('dialog', { name: 'End the combat' });
    const defeated = dialog.getByRole('list', { name: 'Defeated monsters' });
    await expect(defeated).toContainText('Wolf: 50 XP');
    await expect(defeated).toContainText('Goblin Warrior: 50 XP');
    await expect(dialog.getByText('100 XP: 50 each for 2 members.')).toBeVisible();
    await expect(dialog.getByRole('table', { name: 'Damage dealt and taken' })).toContainText('Aldric');
    await expect(dialog.getByRole('checkbox', { name: /Award 100 XP to the Party/ })).toBeChecked();
    await dialog.getByRole('button', { name: 'End the combat' }).click();
    await expect(page.getByText('Awarded 100 XP to the Party.')).toBeVisible();
    // the XP is in the ledger and on both sheets
    const token = await dm.token();
    const ledger = await rows(
      token,
      `ledger?target_id=in.(${aldricId},${brinId})&source=eq.encounter&select=target_id,note`,
    );
    expect(ledger).toHaveLength(2);
    expect(String(ledger[0].note)).toContain('Crossroads: ');
    const xpAfter = await rows(token, `characters?id=in.(${aldricId},${brinId})&select=id,xp`);
    for (const c of xpAfter) {
      const was = xpBefore.find(x => x.id === c.id)!.xp as number;
      expect(c.xp).toBe(was + 50);
    }
    // the sheet keeps the final hit points
    const final = await aldric();
    const [sheet] = await rows(token, `characters?id=eq.${aldricId}&select=sheet`);
    expect((sheet.sheet as { hp: { current: number } }).hp.current).toBe(final.hp_current);
    // loot for the Party
    const loot = page.getByRole('form', { name: 'Add loot' });
    await loot.getByRole('textbox', { name: 'GP' }).fill('12');
    await loot.getByRole('button', { name: 'Give the coins' }).click();
    await expect(loot.getByRole('status')).toContainText('Given to the Party: 12 GP.');
    // Aldric's player opens the ended combat (read-only) and reads how it ended
    await a.page.reload();
    await expect(a.page.getByRole('heading', { name: 'The combat is over' })).toBeVisible();
    await expect(a.page.getByRole('log', { name: 'Combat log' })).toContainText(
      'The combat ended. The Party earned 100 XP (50 each).',
    );
  });

  await test.step('4. Both players find the combat in their history; B never received Aldric’s pips', async () => {
    for (const p of [a, b]) {
      await p.page.goto(`/campaigns/${campaignId}/combats`);
      await expect(p.page.getByRole('link', { name: 'Crossroads' })).toBeVisible();
    }
    expect(bSeen.length).toBeGreaterThan(1);
    for (const text of bSeen) {
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        continue;
      }
      const list = (body as { combatants?: { name: string; deathSaves?: unknown }[] })?.combatants ?? [];
      for (const c of list) if (c.name === 'Aldric') expect(c.deathSaves).toBeUndefined();
    }
    // players cannot end a combat
    const refused = await combat(await a.token(), {
      ...base(),
      action: 'end_combat',
      version: (await version()).version,
    });
    expect([403, 409]).toContain(refused.status);
  });
});
