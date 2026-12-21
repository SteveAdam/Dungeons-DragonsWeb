// P5-7: the DM's controls, end to end. A combat with Aldric, a wolf, a second wolf and a hidden lurker is set up
// through the combat function. From the screen only, the DM damages Aldric (with the function's preview), knocks him
// prone for a round, runs the wolf's Bite against him and undoes it: the hit points, the wolf's economy and the log
// go back exactly. The player's screen never shows the lurker, and shows the wolves as health bands.
import { expect, test } from '@playwright/test';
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

test('Phase 5: the DM damages, applies a condition, runs a monster attack and undoes it', async ({ browser }) => {
  test.setTimeout(240_000);
  const dm = await person(browser, 'dm-cdm');
  const a = await person(browser, 'player-cdm');
  let campaignId = '';
  const combatId = randomUUID();
  const ids: Record<string, string> = {};

  const state = async () => {
    const token = await dm.token();
    const [aldric] = await rows(token, `combatants?id=eq.${ids.Aldric}&select=hp_current,conditions`);
    const [wolf] = await rows(token, `combatants?id=eq.${ids.Wolf}&select=resources`);
    const log = await rows(token, `combat_log?combat_id=eq.${combatId}&select=seq&order=seq.desc&limit=1`);
    return {
      hp: aldric.hp_current as number,
      conditions: aldric.conditions as string[],
      wolf: wolf.resources,
      lastSeq: (log[0]?.seq as number) ?? 0,
    };
  };

  await test.step('0. A running combat: Aldric, two wolves and a hidden lurker', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    const token = await dm.token();
    const base = { campaignId, combatId };
    const steps = [
      { action: 'create_combat', version: 0, name: 'Mire', grid: { squareFt: 5, pxPerSquare: 70 } },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: aldric, x: 2, y: 2 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 3, y: 2 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 6, y: 6 },
          { monsterRef: 'srd:dire-wolf', name: 'Bog Lurker', side: 'enemy', x: 10, y: 8, hidden: true },
        ],
      },
      { action: 'roll_initiative', version: 2 },
      { action: 'start', version: 3 },
    ];
    for (const s of steps) {
      const r = await combat(token, { ...base, ...s });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
      ids[c.name as string] = c.id as string;
    }
    expect(Object.keys(ids).sort()).toEqual(['Aldric', 'Bog Lurker', 'Wolf', 'Wolf 2']);
  });

  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;

  await test.step('1. The DM damages Aldric, after the function’s preview', async () => {
    await a.page.goto(url());
    const page = dm.page;
    await page.goto(url());
    // the hidden lurker is on the DM's screen, marked
    await expect(page.getByRole('button', { name: /^Bog Lurker, enemy, .*hidden/ })).toBeVisible();
    const before = await state();
    await page.getByRole('combobox', { name: 'Combatant' }).selectOption({ label: 'Aldric' });
    await page.getByRole('button', { name: 'Damage', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Damage: Aldric' });
    await dialog.getByRole('textbox', { name: 'Amount' }).fill('3');
    await expect(dialog.getByRole('status', { name: 'What it will do' })).toContainText(
      `Hit points ${before.hp} → ${before.hp - 3}`,
    );
    await dialog.getByRole('button', { name: 'Apply the damage' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await state()).hp).toBe(before.hp - 3);
    // Aldric's player sees their own exact hit points change
    await a.page.getByRole('button', { name: 'Show as a list' }).click();
    await expect(a.page.getByRole('list', { name: 'Combatants' })).toContainText(`${before.hp - 3} of`);
  });

  await test.step('2. The DM knocks Aldric prone for a round', async () => {
    const page = dm.page;
    await page.getByRole('button', { name: 'Conditions', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Conditions: Aldric' });
    await dialog.getByRole('combobox', { name: 'Condition' }).selectOption('prone');
    await dialog.getByText('For some rounds').click();
    await dialog.getByRole('button', { name: 'Apply prone' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await state()).conditions).toContain('prone');
    await expect(a.page.getByRole('list', { name: 'Combatants' })).toContainText('prone');
  });

  await test.step('3. On the wolf’s turn, the DM runs its Bite at Aldric, then undoes it exactly', async () => {
    const page = dm.page;
    for (let i = 0; i < 6; i++) {
      if (await page.getByRole('heading', { name: 'Wolf’s actions' }).isVisible()) break;
      await page.getByRole('button', { name: 'Next turn' }).click();
      await page.waitForTimeout(400);
    }
    await expect(page.getByRole('heading', { name: 'Wolf’s actions' })).toBeVisible();
    await page.getByRole('button', { name: /^Aldric, party/ }).click();
    const attack = page.getByRole('button', { name: 'Attack Aldric with Bite' });
    await expect(attack).toBeEnabled();
    const before = await state();
    await attack.click();
    await expect(page.getByText(/^(A hit for \d+ damage|A critical hit for \d+ damage|A miss)\.$/)).toBeVisible();
    await expect.poll(async () => (await state()).lastSeq).toBeGreaterThan(before.lastSeq);
    await page.getByRole('button', { name: 'Undo last action' }).click();
    await expect(page.getByText('The last action is undone.')).toBeVisible();
    const after = await state();
    expect(after.hp).toBe(before.hp);
    expect(after.wolf).toEqual(before.wolf);
    // the log keeps what happened, then the undo marker everyone sees
    const view = await rpc(await a.token(), 'get_combat_view', { p_combat: combatId });
    const kinds = ((view.body.log ?? []) as { seq: number; kind: string }[]).filter(l => l.seq > before.lastSeq);
    expect(kinds.map(l => l.kind)).toEqual(expect.arrayContaining(['attack', 'undo']));
    await expect(a.page.getByRole('log', { name: 'Combat log' })).toContainText(
      'The DM undid the last action (attack).',
    );
  });

  await test.step('4. The player never sees the lurker, and sees the wolves as health bands', async () => {
    await a.page.reload();
    await expect(a.page.getByRole('heading', { name: 'Mire' })).toBeVisible();
    await expect(a.page.locator('body')).not.toContainText('Bog Lurker');
    const view = await rpc(await a.token(), 'get_combat_view', { p_combat: combatId });
    const list = (view.body.combatants ?? []) as { name: string; hp?: number; healthBand?: string }[];
    expect(list.map(c => c.name)).not.toContain('Bog Lurker');
    for (const w of list.filter(c => c.name.startsWith('Wolf'))) {
      expect(w.hp).toBeUndefined();
      expect(w.healthBand).toBeTruthy();
    }
  });
});
