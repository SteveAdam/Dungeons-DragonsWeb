// P5-5: the encounter builder, end to end. The DM builds the Mourning Wood fight from the library (three thornwolves
// and a hidden bog lurker, the DM's own monsters) against the party, sees the danger estimate with its disclaimer, and
// starts it: the combat function creates it, adds everyone, rolls Initiative on the server and starts round 1. The
// player's view of the combat leaves the hidden lurker out.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, insert, person, rows, rpc } from './helpers';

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

test('Phase 5: the encounter builder starts a combat through the function', async ({ browser }) => {
  const dm = await person(browser, 'dm-enc');
  const a = await person(browser, 'player-enc');
  let campaignId = '';
  let combatId = '';

  await test.step('0. A campaign with one character, and the DM’s own Thornwolf and Bog Lurker', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    const token = await dm.token();
    // custom monsters cloned from SRD stat blocks, as the library's Clone does
    for (const [name, parent] of [
      ['Thornwolf', 'wolf'],
      ['Bog Lurker', 'dire-wolf'],
    ] as const) {
      const [srd] = await rows(token, `srd_monsters?id=eq.${parent}&select=data`);
      const { id: _id, name: _name, source: _source, ...definition } = srd.data as Record<string, unknown>;
      await insert(token, 'custom_content', {
        campaign_id: campaignId,
        kind: 'monster',
        name,
        parent_ref: `srd:${parent}`,
        definition,
      });
    }
  });

  await test.step('1. The DM builds the fight from the library in under two minutes and starts it', async () => {
    const page = dm.page;
    const began = Date.now();
    await page.goto(`/campaigns/${campaignId}`);
    await page.getByRole('link', { name: 'New encounter' }).click();
    await expect(page.getByRole('heading', { name: 'New encounter' })).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill('Mourning Wood');
    await page.getByLabel('Characters from').selectOption({ label: 'The Party (1)' });
    await page.getByRole('button', { name: 'Add the characters' }).click();

    const search = page.getByLabel('Search the library');
    const howMany = page.getByLabel('How many');
    await search.fill('Thornwolf');
    await howMany.fill('3');
    await page.getByRole('button', { name: 'Add 3 Thornwolf' }).click();
    await search.fill('Bog Lurker');
    await howMany.fill('1');
    await page.getByRole('button', { name: 'Add 1 Bog Lurker' }).click();
    // the switch's box is drawn over its checkbox, so the label is what gets pressed
    await page.getByText('Hide Bog Lurker', { exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Hide Bog Lurker' })).toBeChecked();

    const list = page.getByRole('list', { name: 'Combatants' });
    await expect(list.locator('li b')).toHaveText([
      'Aldric',
      'Thornwolf 1',
      'Thornwolf 2',
      'Thornwolf 3',
      'Bog Lurker',
    ]);
    const danger = page.getByRole('region', { name: 'Danger estimate' });
    await expect(danger.getByText(/^Danger: (light|moderate|heavy|deadly risk)$/)).toBeVisible({ timeout: 30_000 });
    await expect(danger.getByText(/^Guidance only/)).toBeVisible();

    await page.getByRole('button', { name: 'Auto-place in rows' }).click();
    await expect(page.getByRole('button', { name: /^Aldric, at column 1, row 1$/ })).toBeVisible();
    await page.getByRole('button', { name: 'Start the combat' }).click();
    await page.waitForURL(/\/combat\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    expect(Date.now() - began).toBeLessThan(120_000);
    combatId = page.url().split('/').pop() as string;
    await expect(page.getByRole('heading', { name: 'Round 1' })).toBeVisible({ timeout: 30_000 });
  });

  await test.step('2. The server rolled Initiative for everyone and started; the hidden lurker stays hidden', async () => {
    const token = await dm.token();
    const combatants = await rows(token, `combatants?combat_id=eq.${combatId}&select=name,initiative,hidden,x,y`);
    expect(combatants.map(c => c.name).sort()).toEqual(
      ['Aldric', 'Bog Lurker', 'Thornwolf 1', 'Thornwolf 2', 'Thornwolf 3'].sort(),
    );
    expect(combatants.every(c => typeof c.initiative === 'number')).toBe(true);
    expect(combatants.every(c => c.x !== null && c.y !== null)).toBe(true);
    expect(combatants.find(c => c.name === 'Bog Lurker')?.hidden).toBe(true);
    const [combat] = await rows(token, `combats?id=eq.${combatId}&select=status,round,version`);
    expect(combat).toMatchObject({ status: 'active', round: 1, version: 4 });

    // the player reads the combat only through the masked view: no lurker, no monster hit points
    const view = await rpc(await a.token(), 'get_combat_view', { p_combat: combatId });
    expect(view.status).toBe(200);
    const text = JSON.stringify(view.body);
    expect(text).not.toContain('Bog Lurker');
    const wolves = (view.body.combatants as { name: string; hp?: number; healthBand?: string }[]).filter(c =>
      c.name.startsWith('Thornwolf'),
    );
    expect(wolves).toHaveLength(3);
    expect(wolves.every(w => w.hp === undefined && w.healthBand === 'unhurt')).toBe(true);

    await a.page.goto(`/campaigns/${campaignId}/combat/${combatId}`);
    const order = a.page.getByRole('list', { name: 'Initiative order' });
    await expect(order.getByRole('listitem')).toHaveCount(4);
    await expect(order).not.toContainText('Bog Lurker');
  });
});
