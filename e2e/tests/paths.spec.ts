// P6-6: an ability path, end to end. The player asks for a path from the character's Paths tab; the DM creates it
// from the request in the Party tab, with one step shown and one hidden; the player sees only the shown step (not in
// the page, not in the network response); the DM reveals the hidden one and the player is told, live.
// P6-7: a path moves on by itself. The bloom arrives before the group reaches the wood; once the group enters the
// Mourning Wood both steps complete, in order, without the DM touching the path, and a second visit changes nothing.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, insert, person, rollFunction, rpc, stack } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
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
  plus2: 'Strength',
  plus1: 'Constitution',
  skills: ['Perception', 'Survival'],
};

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

test('a path moves on by itself: a bloom, then the Mourning Wood, both steps done in order', async ({ browser }) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'auto-dm');
  const player = await person(browser, 'auto-tolin');
  let campaignId = '';
  let tolin = '';
  let map = '';
  let wood = '';
  let group = '';

  await test.step('1. Tolin in a group, a map with the Mourning Wood, and a path with two steps', async () => {
    campaignId = await createCampaignWithPlayers(dm, [player]);
    tolin = await createCharacter(player, campaignId, { name: 'Tolin', ...FIGHTER });
    const token = await dm.token();
    const image = `${campaignId}/paths.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    map = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'The Vale',
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      })
    ).id as string;
    wood = (
      await insert(token, 'regions', {
        map_id: map,
        name: 'Mourning Wood',
        cx: 1000,
        cy: 700,
        radius: 400,
        visible_to_players: true,
      })
    ).id as string;
    group = (await rpc(token, 'create_group', { p_campaign: campaignId, p_name: 'The Menders' })).body as string;
    const joined = await rpc(token, 'assign_character', { p_character: tolin, p_group: group });
    expect(joined.status, JSON.stringify(joined.body)).toBe(204);
    const made = await rpc(token, 'create_path', {
      p_character: tolin,
      p_goal: { kind: 'spell', ref: 'Moonwell Mending' },
      p_path: {
        name: 'The Art of Mending',
        mode: 'variant',
        steps: [
          {
            kind: 'visit_place',
            title: 'Reach the Mourning Wood',
            state: 'revealed',
            params: { place: 'Mourning Wood' },
          },
          {
            kind: 'obtain_item',
            title: 'Bring a heartroot bloom',
            state: 'revealed',
            params: { item: 'Heartroot bloom' },
            dependsOn: ['#0'],
          },
        ],
      },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
  });

  await test.step('2. The bloom comes first: its step waits for the wood', async () => {
    await player.page.goto(`/campaigns/${campaignId}/characters/${tolin}/paths`);
    const steps = player.page.getByRole('region', { name: 'Steps' });
    await expect(steps.getByText('Reach the Mourning Wood')).toBeVisible();
    const token = await dm.token();
    const item = await rpc(token, 'create_item', {
      p_campaign: campaignId,
      p_name: 'Heartroot Bloom',
      p_kind: 'quest',
      p_definition: {},
      p_owner_type: 'character',
      p_owner_id: tolin,
    });
    expect(item.status, JSON.stringify(item.body)).toBe(200);
    await player.page.reload();
    await expect(steps.getByRole('listitem').filter({ hasText: 'Bring a heartroot bloom' })).toContainText('To do');
  });

  await test.step('3. The group enters the wood: both steps complete, the player is told, live', async () => {
    const token = await dm.token();
    const moved = await rollFunction(token, {
      action: 'move-group',
      campaignId,
      groupId: group,
      mapId: map,
      regionId: wood,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const page = player.page;
    await expect(page.getByText('Step done on The Art of Mending: Bring a heartroot bloom.').first()).toBeVisible({
      timeout: 20_000,
    });
    const steps = page.getByRole('region', { name: 'Steps' });
    await expect(steps.getByText('Done by itself: Entered Mourning Wood')).toBeVisible();
    await expect(steps.getByText('Done by itself: Came to own Heartroot Bloom')).toBeVisible();
  });

  await test.step('4. The DM sees both in the feed, in order; a second visit adds nothing', async () => {
    const token = await dm.token();
    const again = await rollFunction(token, {
      action: 'move-group',
      campaignId,
      groupId: group,
      mapId: map,
      regionId: wood,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/party`);
    const feed = page.getByRole('region', { name: 'Steps completed automatically' });
    const items = feed.getByRole('listitem');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Bring a heartroot bloom');
    await expect(items.nth(1)).toContainText('Reach the Mourning Wood');
  });
});
