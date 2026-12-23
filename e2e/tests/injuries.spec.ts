// P6-8: an injury, end to end. The DM applies "Lost left arm" to Brannoc from his sheet, with a visible spell cure, a
// visible path cure and a hidden one. The player's sheet shows the card, the pack shows the two-handed greatsword
// locked, and the odds popup puts Athletics at disadvantage, with the injury as the reason. No response the player
// receives carries the hidden cure. Completing the linked path raises "Cure this injury?" for the DM; one click mends
// the arm, unlocks the greatsword (Strength 17 is met) and clears the reason.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, person, rpc } from './helpers';

test('an injury: applied by the DM, locked and at disadvantage for the player, mended from a completed path', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'injury-dm');
  const player = await person(browser, 'injury-brannoc');
  let campaignId = '';
  let brannoc = '';
  const responses: string[] = [];

  await test.step('1. Brannoc carries a two-handed greatsword, and has a mending path', async () => {
    campaignId = await createCampaignWithPlayers(dm, [player]);
    // Strength 15 + 2 = 17: the greatsword's requirement is met; Athletics +5 (Soldier)
    brannoc = await createCharacter(player, campaignId, {
      name: 'Brannoc',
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
      skills: ['Perception', 'Survival'],
    });
    const token = await dm.token();
    const item = await rpc(token, 'create_item', {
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
        magicBonus: 1,
        requirements: [{ stat: 'str', min: 17, onUnmet: 'lock' }],
      },
      p_owner_type: 'character',
      p_owner_id: brannoc,
    });
    expect(item.status, JSON.stringify(item.body)).toBe(200);
    const path = await rpc(token, 'create_path', {
      p_character: brannoc,
      p_goal: { kind: 'custom', text: 'Mend the arm' },
      p_path: {
        name: 'Limb Mending',
        mode: 'variant',
        steps: [],
        reward: { kind: 'custom', params: { text: 'A new arm' } },
      },
    });
    expect(path.status, JSON.stringify(path.body)).toBe(200);
  });

  await test.step('2. The DM applies Lost left arm from the sheet', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}`);
    await page.getByRole('button', { name: 'Apply an injury' }).click();
    const dialog = page.getByRole('dialog', { name: 'Apply an injury' });
    await dialog.getByLabel('Injury').fill('Lost left arm');
    await dialog.getByLabel('Body part').fill('Arm');
    await dialog.getByRole('checkbox', { name: 'Cannot use: two-handed weapons' }).check();
    await dialog.getByRole('checkbox', { name: 'Cannot use: shields' }).check();
    await dialog.getByLabel('Add a consequence').selectOption('disadvantage');
    await expect(dialog.getByRole('list', { name: 'What the player will read' })).toContainText(
      'Disadvantage on Athletics checks',
    );
    await dialog.getByRole('button', { name: 'Add a cure' }).click();
    await dialog
      .getByRole('group', { name: 'Cure 1' })
      .getByLabel(/^Spell/)
      .fill('Regenerate');
    await dialog.getByRole('button', { name: 'Add a cure' }).click();
    const cure2 = dialog.getByRole('group', { name: 'Cure 2' });
    await cure2.getByLabel('Kind').selectOption('path');
    await cure2.getByLabel('Path').selectOption({ label: 'Limb Mending' });
    await dialog.getByRole('button', { name: 'Add a cure' }).click();
    const cure3 = dialog.getByRole('group', { name: 'Cure 3' });
    await cure3.getByLabel('Kind').selectOption('item');
    await cure3.getByLabel('Item').fill('Smith prosthetic');
    await cure3.getByLabel('Who sees it').selectOption('hidden');
    await dialog.getByRole('button', { name: 'Apply injury' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('article', { name: 'Lost left arm' })).toContainText('Hidden: only you know');
  });

  await test.step('3. The player sees the card, the locked greatsword and the disadvantage; never the hidden cure', async () => {
    const page = player.page;
    page.on('response', async r => {
      if (r.url().includes('get_my_injuries')) responses.push(await r.text().catch(() => ''));
    });
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}`);
    const card = page.getByRole('article', { name: 'Lost left arm' });
    await expect(card).toContainText('Cannot use two-handed weapons or a shield');
    await expect(card).toContainText('The Greatsword of the Drowned is locked while this lasts.');
    await expect(card.getByRole('list', { name: 'Ways to mend Lost left arm' })).toContainText('Regenerate');
    await expect(card.getByRole('link', { name: 'View path' })).toBeVisible();
    await expect(card).not.toContainText('Smith prosthetic');

    await page.getByRole('button', { name: /^Athletics \+5/ }).click();
    const popup = page.getByRole('dialog');
    await expect(popup.getByRole('list', { name: 'Advantage and disadvantage' })).toContainText(
      'Disadvantage: Lost left arm',
    );
    await page.keyboard.press('Escape');

    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}/pack`);
    // the Fighter's own shield and two-handed weapon are locked too; the greatsword is the one we follow
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: 'Greatsword of the Drowned' })
        .getByText('Locked while this lasts: Lost left arm'),
    ).toBeVisible();
    expect(responses.length).toBeGreaterThan(0);
    expect(responses.join('\n')).not.toMatch(/Smith prosthetic/i);
  });

  await test.step('4. The linked path completes: the DM is asked, and one click mends the arm', async () => {
    const token = await dm.token();
    const [made] = (await rpc(token, 'get_paths_dm', { p_campaign: campaignId, p_character: brannoc })).body as {
      id: string;
    }[];
    const done = await rpc(token, 'complete_path', { p_path: made.id, p_note: 'The ritual worked' });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/party`);
    const box = page.getByRole('region', { name: 'Injuries to mend' });
    await expect(box).toContainText("Limb Mending is complete. Cure Brannoc's Lost left arm?");
    await box.getByRole('button', { name: 'Cure Lost left arm' }).click();
    await expect(box).toContainText('Nothing to confirm.');
  });

  await test.step('5. The arm is mended: the greatsword unlocks and Athletics is a plain roll again', async () => {
    const page = player.page;
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}`);
    await expect(page.getByText('Mended (1)')).toBeVisible();
    await expect(page.getByRole('article', { name: 'Lost left arm' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Athletics \+5/ }).click();
    const popup = page.getByRole('dialog');
    await expect(popup.getByRole('button', { name: 'Roll', exact: true })).toBeVisible();
    await expect(popup.getByRole('list', { name: 'Advantage and disadvantage' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}/pack`);
    await expect(page.getByText('Locked while this lasts: Lost left arm')).toHaveCount(0);
    expect(responses.join('\n')).not.toMatch(/Smith prosthetic/i);
  });
});
