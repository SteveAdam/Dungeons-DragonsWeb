// P6-9: a journey, end to end. The DM calibrates a map's scale from two points, plans a three-day route through two
// regions, sets a group out on it and advances three days: each day moves the clock 24 hours, rolls the encounters of
// the regions crossed, shows the weather where the group stops and moves the group's token to the night's stop. With
// "Share route" on, the group's player sees how far along it they are.
import { expect, test, type Page } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, insert, person, rows, rpc, stack } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Clicks the map at a fraction of its width and height. */
async function clickMap(page: Page, fx: number, fy = 0.5) {
  // the planner's panels sit above the map, so bring the map into view before clicking on it
  const map = page.locator('.leaflet-container');
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  if (!box) throw new Error('no map on the page');
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

test('a journey: calibrate, plan three days through two regions, advance each day', async ({ browser }) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'travel-dm');
  const player = await person(browser, 'travel-walker');
  let campaignId = '';
  let mapId = '';
  let group = '';
  const fields = { id: '' };
  const hills = { id: '' };

  await test.step('1. A map of 2000 by 1400 pixels with two regions, each with a creature that always appears', async () => {
    campaignId = await createCampaignWithPlayers(dm, [player]);
    const wayfarer = await createCharacter(player, campaignId, {
      name: 'Wayfarer',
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
    const image = `${campaignId}/travel.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    mapId = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'The Long Vale',
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      })
    ).id as string;
    const region = async (name: string, cx: number, terrain: string) =>
      (
        await insert(token, 'regions', {
          map_id: mapId,
          name,
          cx,
          cy: 700,
          radius: 350,
          terrain,
          visible_to_players: true,
        })
      ).id as string;
    fields.id = await region('Barley Fields', 600, 'grassland');
    hills.id = await region('Grey Hills', 1400, 'hills');
    for (const [id, name] of [
      [fields.id, 'Field mice'],
      [hills.id, 'Hill goats'],
    ]) {
      await insert(token, 'region_content', { region_id: id, kind: 'creature', name });
    }
    await insert(token, 'weather_zones', {
      campaign_id: campaignId,
      map_id: mapId,
      name: 'The Vale',
      center_x: 1000,
      center_y: 700,
      radius: 1300,
      climate: 'temperate',
    });
    group = (await rpc(token, 'create_group', { p_campaign: campaignId, p_name: 'The Walkers' })).body as string;
    const joined = await rpc(token, 'assign_character', { p_character: wayfarer, p_group: group });
    expect(joined.status, JSON.stringify(joined.body)).toBe(204);
  });

  await test.step('2. The DM calibrates the scale: the two points are 70 miles apart', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await page.getByRole('button', { name: 'Calibrate scale' }).click();
    const bar = page.getByRole('form', { name: 'Calibrate the scale' });
    await clickMap(page, 0.1);
    await clickMap(page, 0.9);
    await expect(bar.getByRole('status')).toContainText('pixels apart');
    await bar.getByLabel('Real distance between them').fill('70');
    await bar.getByRole('button', { name: 'Save the scale' }).click();
    await expect(bar).toBeHidden();
    const [saved] = await rows(await dm.token(), `maps?id=eq.${mapId}&select=scale_width,scale_unit`);
    expect(saved.scale_unit).toBe('mi');
    expect(Number(saved.scale_width)).toBeGreaterThan(70);
  });

  await test.step('3. The DM plans a route between the same points: three days through both regions', async () => {
    const page = dm.page;
    await page.getByRole('button', { name: 'Travel' }).click();
    const planner = page.getByRole('form', { name: 'Plan a journey' });
    await clickMap(page, 0.1);
    await clickMap(page, 0.9);
    await expect(planner.getByText(/^70 miles · 3 travel days/)).toBeVisible();
    await expect(planner.getByText('Regions crossed: Barley Fields, Grey Hills.')).toBeVisible();
    await expect(planner.getByRole('list', { name: 'Stops for the night' }).getByRole('listitem')).toHaveCount(3);
    await planner.getByLabel('Route name').fill('Across the Vale');
    await planner.getByRole('button', { name: 'Save route' }).click();
    await expect(planner.getByText('Saved Across the Vale. Set a group out on it below.')).toBeVisible();
  });

  await test.step('4. The Walkers set out, and the DM shares the route', async () => {
    const page = dm.page;
    const card = page.getByRole('article', { name: 'Across the Vale' });
    await card.getByLabel('Group').selectOption({ label: 'The Walkers' });
    await card.getByRole('button', { name: 'Start journey' }).click();
    await expect(card.getByText('0 of 3 days travelled')).toBeVisible();
    await card.getByText('Share route with the group').click();
    await expect(card.getByRole('switch', { name: 'Share route with the group' })).toBeChecked();
  });

  await test.step('5. Three travel days: the clock, the weather and the encounter rolls follow', async () => {
    const page = dm.page;
    const token = await dm.token();
    const clock = async () =>
      Number((await rows(token, `campaigns?id=eq.${campaignId}&select=game_seconds`))[0].game_seconds);
    const start = await clock();
    const card = page.getByRole('article', { name: 'Across the Vale' });
    const expected = [
      ['Barley Fields: Field mice'],
      ['Barley Fields: Field mice', 'Grey Hills: Hill goats'],
      ['Grey Hills: Hill goats'],
    ];
    for (let day = 1; day <= 3; day++) {
      await card.getByRole('button', { name: 'Advance a day' }).click();
      const report = card.getByRole('status', { name: `Day ${day} of 3` });
      await expect(report).toBeVisible();
      await expect(report.getByRole('list', { name: 'Encounter rolls' }).getByRole('listitem')).toHaveText(
        expected[day - 1],
      );
      await expect(report.getByRole('region', { name: 'Weather where they stop' })).toBeVisible();
      expect(await clock()).toBe(start + day * 86_400);
    }
    await expect(card.getByText('Arrived')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Advance a day' })).toHaveCount(0);
    const rolled = await rows(token, `encounter_rolls?campaign_id=eq.${campaignId}&select=region_name`);
    expect(rolled.map(r => r.region_name).sort()).toEqual([
      'Barley Fields',
      'Barley Fields',
      'Grey Hills',
      'Grey Hills',
    ]);
    const [walkers] = await rows(token, `party_groups?id=eq.${group}&select=map_id,x`);
    expect(walkers.map_id).toBe(mapId);
    expect(Number(walkers.x)).toBeGreaterThan(1700);
  });

  await test.step('6. The group’s player sees the shared journey, arrived', async () => {
    await player.page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await expect(player.page.getByText('The Walkers’ journey, Across the Vale: arrived.')).toBeVisible();
  });
});
