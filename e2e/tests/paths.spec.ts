// P6-6: an ability path, end to end. The player asks for a path from the character's Paths tab; the DM creates it
// from the request in the Party tab, with one step shown and one hidden; the player sees only the shown step (not in
// the page, not in the network response); the DM reveals the hidden one and the player is told, live.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, person } from './helpers';

test('a path: request, approval from the request, a hidden step kept hidden, then revealed', async ({ browser }) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'path-dm');
  const player = await person(browser, 'path-tolin');
  let campaignId = '';
  let tolin = '';
  const responses: string[] = [];

  await test.step('1. A character in a campaign', async () => {
    campaignId = await createCampaignWithPlayers(dm, [player]);
    // the character set-up the rest spec already walks through
    tolin = await createCharacter(player, campaignId, {
      name: 'Tolin',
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
  });

  await test.step('2. The player asks for a path from the Paths tab', async () => {
    const page = player.page;
    await page.goto(`/campaigns/${campaignId}/characters/${tolin}/paths`);
    const form = page.getByRole('form', { name: 'Ask for a path' });
    await form.getByLabel('Spell (search the library, or write your own)').fill('Moonwell Mending');
    await form.getByLabel('Why your character wants it (optional)').fill('To restore what was lost');
    await form.getByRole('button', { name: 'Send the request' }).click();
    await expect(form.getByText('Sent to the DM.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Your requests' }).getByText('Waiting for the DM')).toBeVisible();
  });

  await test.step('3. The DM creates the path from the request, with a hidden step', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/party`);
    const queue = page.getByRole('region', { name: 'Path requests' });
    await expect(queue.getByText('Tolin: Moonwell Mending')).toBeVisible();
    await queue.getByRole('button', { name: 'Create path from request…' }).click();
    const wizard = page.getByRole('form', { name: 'Path from Tolin’s request' });
    await wizard.getByLabel('Name').fill('The Art of Mending');
    await wizard.getByRole('radio', { name: /DM variant/ }).check();
    await wizard.getByRole('button', { name: '3. Steps' }).click();
    await wizard.getByLabel('Add a step').selectOption({ label: 'Meet someone' });
    await wizard.getByRole('button', { name: 'Add step' }).click();
    await wizard.getByLabel('Step 1 title').fill('Find the Moonwell elder');
    await wizard.getByLabel('Step 1', { exact: true }).getByRole('checkbox', { name: 'Shown to the player' }).check();
    await wizard.getByLabel('Add a step').selectOption({ label: 'DM approval' });
    await wizard.getByRole('button', { name: 'Add step' }).click();
    await wizard.getByLabel('Step 2 title').fill('The price of the secret grove');
    await wizard.getByRole('button', { name: '5. Reveal and save' }).click();
    await wizard.getByRole('button', { name: 'Approve and save' }).click();
    await expect(queue.getByText('No requests waiting.')).toBeVisible();
  });

  await test.step('4. The player sees the path and the shown step only, in the page and on the wire', async () => {
    const page = player.page;
    page.on('response', async r => {
      if (r.url().includes('get_my_paths')) responses.push(await r.text().catch(() => ''));
    });
    await page.goto(`/campaigns/${campaignId}/characters/${tolin}/paths`);
    const steps = page.getByRole('region', { name: 'Steps' });
    await expect(steps.getByText('Find the Moonwell elder')).toBeVisible();
    await expect(page.getByText('The DM approved your path: The Art of Mending.')).toBeVisible();
    await expect(page.getByText(/secret grove/)).toHaveCount(0);
    expect(responses.length).toBeGreaterThan(0);
    expect(responses.join('\n')).not.toMatch(/secret grove/);
  });

  await test.step('5. The DM reveals the hidden step; the player is told, live', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/characters/${tolin}/paths`);
    const editor = page.getByRole('region', { name: 'Run the path' });
    const hidden = editor.getByRole('listitem').filter({ hasText: 'The price of the secret grove' });
    // the box follows the server: it ticks once the reveal is saved
    const shown = hidden.getByRole('checkbox', { name: 'Shown to the player' });
    await shown.click();
    await expect(shown).toBeChecked();
    await expect(hidden.getByText('(To do)')).toBeVisible();

    const playerPage = player.page;
    await expect(
      playerPage.getByText('A new step on The Art of Mending: The price of the secret grove.').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      playerPage.getByRole('region', { name: 'Steps' }).getByText('The price of the secret grove'),
    ).toBeVisible();
  });
});
