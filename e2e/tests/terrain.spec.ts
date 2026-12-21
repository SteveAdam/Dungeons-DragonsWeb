// P5-8: terrain, obstacles and cover, end to end. A combat on a map: Aldric (his player) beside a wolf. The DM adds a
// bog, and the squares Aldric can reach shrink on his player's screen as it arrives. The DM then draws a low wall
// between them with the draw tools (from the keyboard), and the attack tooltip shows half cover (+2 AC) with a lower
// chance to hit. Both come from the combat function, which reads the features from the database.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, createCharacter, insert, person, rows, rpc, stack } from './helpers';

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

/** The shaded squares the mover can reach (aria-hidden, so counted by class). */
const reachCount = (page: Page) => page.getByTestId('reach').count();
/** The hit chance in the attack tooltip, as a number. */
async function hitChance(page: Page) {
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('Hit chance');
  const text = await tip.textContent();
  return Number(/Hit chance\s*(\d+)%/.exec(text ?? '')?.[1]);
}

test('Phase 5: difficult terrain shrinks the reach, and an obstacle gives half cover', async ({ browser }) => {
  test.setTimeout(240_000);
  const dm = await person(browser, 'dm-ter');
  const a = await person(browser, 'player-ter');
  let campaignId = '';
  let mapId = '';
  const combatId = randomUUID();
  const ids: Record<string, string> = {};

  await test.step('0. A combat on a map: Aldric beside a wolf, on Aldric’s turn', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    const token = await dm.token();
    const map = await insert(token, 'maps', {
      campaign_id: campaignId,
      name: 'The ford',
      image_path: `${campaignId}/ford.png`,
      width: 1400,
      height: 840,
      visible_to_players: true,
    });
    mapId = map.id as string;
    const base = { campaignId, combatId };
    const steps = [
      {
        action: 'create_combat',
        version: 0,
        name: 'The ford',
        mapId,
        grid: { squareFt: 5, pxPerSquare: 70 },
        settings: { showMonsterOdds: true, groupedInitiative: false, diagonalRule: 'chebyshev' },
      },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: aldric, x: 2, y: 2 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 3, y: 2 },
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
    // the DM ends turns until it is Aldric's
    for (let i = 0; i < 4; i++) {
      const view = await rpc(token, 'get_combat_view', { p_combat: combatId });
      const c = view.body.combat as { currentCombatantId: string; version: number };
      if (c.currentCombatantId === ids.Aldric) break;
      expect((await combat(token, { ...base, action: 'next_turn', version: c.version })).status).toBe(200);
    }
  });

  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;

  await test.step('1. The reachable area shrinks when the DM adds a bog', async () => {
    await a.page.goto(url());
    await expect(a.page.getByText('Your turn, Aldric')).toBeVisible();
    await expect(a.page.getByRole('region', { name: 'Terrain and obstacles' })).toContainText('None on this map.');
    await expect.poll(() => reachCount(a.page)).toBeGreaterThan(0);
    const open = await reachCount(a.page);
    // the bog: everything from row 4 down
    await insert(await dm.token(), 'battle_features', {
      map_id: mapId,
      kind: 'difficult_terrain',
      label: 'Bog',
      points: [
        { x: 0, y: 210 },
        { x: 1400, y: 210 },
        { x: 1400, y: 840 },
        { x: 0, y: 840 },
      ],
    });
    // features_updated reaches the player's screen, which refetches
    await expect(a.page.getByRole('region', { name: 'Terrain and obstacles' })).toContainText(
      'Difficult terrain “Bog”',
    );
    await expect.poll(() => reachCount(a.page)).toBeLessThan(open);
    const me = a.page.getByRole('button', { name: /^Aldric, party, at column 3, row 3/ });
    await me.focus();
    await a.page.keyboard.press('ArrowDown');
    await expect(a.page.getByRole('group', { name: 'Move' })).toContainText('Move 10 ft to column 3, row 4');
    await a.page.keyboard.press('Escape');
  });

  await test.step('2. The DM draws a low wall between them: half cover, a lower chance to hit', async () => {
    await a.page.getByRole('button', { name: /^Wolf, enemy/ }).click();
    await a.page.getByRole('combobox', { name: 'Weapon' }).selectOption({ label: 'Unarmed Strike' });
    await expect(a.page.getByRole('tooltip')).toContainText('no cover');
    const before = await hitChance(a.page);

    const page = dm.page;
    await page.goto(url());
    await page.getByRole('button', { name: 'Draw a wall (line)' }).click();
    const form = page.getByRole('form', { name: 'The feature being drawn' });
    for (const [column, row] of [
      ['4', '2'],
      ['4', '5'],
    ]) {
      await form.getByRole('textbox', { name: 'Column' }).fill(column);
      await form.getByRole('textbox', { name: 'Row' }).fill(row);
      await form.getByRole('button', { name: /Add a point/ }).click();
    }
    await form.getByRole('textbox', { name: 'Label (optional)' }).fill('Low wall');
    await form.getByRole('button', { name: 'Finish' }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Features on this map' })).toContainText(
      'Obstacle “Low wall”, half cover',
    );

    // the player's tooltip asks the function again and gets the wall's cover
    await expect(a.page.getByRole('tooltip')).toContainText('half cover (+2 AC)');
    expect(await hitChance(a.page)).toBe(before - 10);
  });
});
