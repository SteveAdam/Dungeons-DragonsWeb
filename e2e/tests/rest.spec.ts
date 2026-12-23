// P6-3: a rest, end to end. A wounded level 1 Fighter in a party group asks for a short rest from the sheet; the DM
// approves it in the Party tab; the player's screen hears it start, and they spend their Hit Point Die; that last
// choice ends the rest on the server, which rolls the die, heals the sheet, spends the die and moves the game clock
// one hour. Both screens update live.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, person, rest, rows, rpc } from './helpers';

interface Sheet {
  hp: { current: number; max: number; temp: number };
  hitDice: { die: string; total: number; spent: number };
}

test('a short rest: request, approve, spend a Hit Point Die, the sheet heals and the clock moves', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'rest-dm');
  const player = await person(browser, 'rest-ann');
  let campaignId = '';
  let aldric = '';
  let clock = 0;

  await test.step('1. A level 1 Fighter in a party group, down to 3 hit points', async () => {
    campaignId = await createCampaignWithPlayers(dm, [player]);
    aldric = await createCharacter(player, campaignId, {
      name: 'Aldric',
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
      ],
      plus2: 'Strength',
      plus1: 'Constitution',
      // Soldier already gives Athletics and Intimidation, so the Fighter picks two others
      skills: ['Perception', 'Survival'],
    });
    const token = await dm.token();
    const group = await rpc(token, 'create_group', { p_campaign: campaignId, p_name: 'The Lanterns' });
    expect(group.status, JSON.stringify(group.body)).toBe(200);
    const assigned = await rpc(token, 'assign_character', { p_character: aldric, p_group: group.body });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(204);
    const [c] = await rows(token, `characters?id=eq.${aldric}&select=sheet`);
    const sheet = c.sheet as Sheet;
    const hurt = await rest(token, `characters?id=eq.${aldric}`, {
      method: 'PATCH',
      body: JSON.stringify({ sheet: { ...sheet, hp: { ...sheet.hp, current: 3 } } }),
    });
    expect(hurt.status, JSON.stringify(hurt.body)).toBe(200);
    const [camp] = await rows(token, `campaigns?id=eq.${campaignId}&select=game_seconds`);
    clock = Number(camp.game_seconds);
  });

  await test.step('2. The player asks for a short rest from the sheet', async () => {
    const page = player.page;
    await page.goto(`/campaigns/${campaignId}/characters/${aldric}`);
    const box = page.getByRole('region', { name: 'Rest', exact: true });
    await box.getByLabel('Note for the DM (optional)').fill('A quiet hour by the river');
    await box.getByRole('button', { name: 'Ask for a short rest' }).click();
    await expect(box.getByRole('status')).toHaveText('Waiting for the DM to approve the short rest.');
  });

  await test.step('3. The DM approves it in the Party tab', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/party`);
    const rests = page.getByRole('region', { name: 'Rests', exact: true });
    await expect(rests.getByText('“A quiet hour by the river”')).toBeVisible();
    await rests.getByRole('button', { name: 'Approve' }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve the short rest: The Lanterns' });
    await expect(dialog.getByRole('checkbox', { name: 'Move the game clock 1 hour' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(rests.getByText('Hit Point Dice chosen: none yet; waiting for Aldric.')).toBeVisible();
  });

  await test.step('4. The player’s screen hears it start; they spend their one Hit Point Die', async () => {
    const page = player.page;
    const box = page.getByRole('region', { name: 'Rest', exact: true });
    await expect(box.getByRole('status')).toHaveText('Short rest under way: choose how many Hit Point Dice to spend.');
    await box.getByRole('button', { name: 'Choose Hit Point Dice' }).click();
    const dialog = page.getByRole('dialog', { name: 'Aldric: spend Hit Point Dice' });
    await expect(dialog.getByText(/^About [\d.]+ hit points \(\d+ to \d+\)/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Spend 1 Hit Point Die' }).click();
    const card = box.getByRole('region', { name: 'Last rest' });
    await expect(card).toContainText('Last rest: Short rest, 1 hour');
    await expect(card).toContainText(/Spent 1 Hit Point Die \(rolled \d+ on the d10\): \d+ hit points? back/);
  });

  await test.step('5. The sheet is healed, the die is spent, the clock is an hour on; the DM’s log has it', async () => {
    const token = await dm.token();
    const [c] = await rows(token, `characters?id=eq.${aldric}&select=sheet`);
    const sheet = c.sheet as Sheet;
    const [log] = await rows(token, `rest_log?campaign_id=eq.${campaignId}&select=results,clock_advanced_seconds`);
    const result = (log.results as Record<string, { hp: number; healed: number; perDie: { roll: number }[] }>)[aldric];
    expect(result.perDie).toHaveLength(1);
    expect(sheet.hp.current).toBe(result.hp);
    expect(result.hp).toBe(Math.min(sheet.hp.max, 3 + result.healed));
    expect(result.healed).toBeGreaterThanOrEqual(1);
    expect(sheet.hitDice.spent).toBe(1);
    expect(Number(log.clock_advanced_seconds)).toBe(3600);
    const [camp] = await rows(token, `campaigns?id=eq.${campaignId}&select=game_seconds`);
    expect(Number(camp.game_seconds)).toBe(clock + 3600);
    await expect(
      dm.page.getByText('Short rest, The Lanterns (1 hour); the clock moved 1 hour.', { exact: true }),
    ).toBeVisible();
  });
});
