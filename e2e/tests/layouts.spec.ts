// P4-11: the two layouts people play in. A player does the core loop on a 360 px phone (the map, what is here, the dice,
// the sheet, the pack, notes), and a DM runs a short session on a tablet held sideways without leaving the table.
import { expect, test, type Page } from '@playwright/test';
import { createCampaignWithPlayers, createCharacter, insert, person, rows, rpc, stack } from './helpers';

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
  plus2: 'Constitution',
  plus1: 'Strength',
  skills: ['Perception', 'Survival'],
};

const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Visible buttons, links and fields on the screen now that are smaller than 44 px each way. */
const smallTargets = (page: Page, within: string) =>
  page.evaluate(scope => {
    const small: string[] = [];
    for (const root of document.querySelectorAll(scope)) {
      for (const el of root.querySelectorAll<HTMLElement>('button, a[href], summary, select')) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        const r = el.getBoundingClientRect();
        // a pin or token on the map has its own size, set by the map (MAP-3)
        if (r.width === 0 || el.closest('.leaflet-container')) continue;
        if (r.width < 43.5 || r.height < 43.5)
          small.push(
            `${el.getAttribute('aria-label') ?? el.textContent}: ${Math.round(r.width)}x${Math.round(r.height)}`,
          );
      }
    }
    return small;
  }, within);

test('Phase 4: the phone shell and the DM tablet layout', async ({ browser }) => {
  const dm = await person(browser, 'dm-lay');
  const a = await person(browser, 'player-a-lay');
  let campaignId = '';
  let map = '';

  await test.step('0. A Fighter in a group, in a region with an NPC and a shrine', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    const token = await dm.token();
    const image = `${campaignId}/layouts.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    map = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'Mourning Wood',
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      })
    ).id as string;
    const wood = (
      await insert(token, 'regions', {
        map_id: map,
        name: 'Mourning Wood',
        cx: 1000,
        cy: 700,
        radius: 400,
        visible_to_players: true,
      })
    ).id as string;
    for (const row of [
      { kind: 'folk', name: 'Orsa, hedge witch', state: 'found', details: { description: 'She sells charms.' } },
      { kind: 'interactable', name: 'Mossy shrine', state: 'found', details: { description: 'Old, and tended.' } },
    ])
      await insert(token, 'region_content', { region_id: wood, ...row });
    await insert(token, 'entities', { campaign_id: campaignId, type: 'npc', name: 'Orsa', visible_to_players: true });
    const group = await rpc(token, 'create_group', { p_campaign: campaignId, p_name: 'The Vanguard' });
    const joined = await rpc(token, 'assign_character', { p_character: aldric, p_group: group.body });
    expect(joined.status, JSON.stringify(joined.body)).toBe(204);
  });

  await test.step('1. The DM brings the group to the wood from a tablet, at the live table', async () => {
    const page = dm.page;
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(`/campaigns/${campaignId}/maps/${map}`);
    await page.getByRole('button', { name: 'Table' }).click();
    const tracker = page.getByRole('complementary', { name: 'Party groups' });
    const frame = page.getByRole('region', { name: 'Map', exact: true });
    const tools = page.getByRole('complementary', { name: 'Table tools' });
    await tracker.getByLabel('Move The Vanguard to a region').selectOption({ label: 'Mourning Wood' });
    await expect(tracker.getByRole('button', { name: 'The Vanguard is on this map' })).toBeVisible({ timeout: 30_000 });

    // groups, map, tools, side by side
    const [left, centre, right] = await Promise.all([tracker, frame, tools].map(async l => (await l.boundingBox())!));
    expect(left.x + left.width).toBeLessThanOrEqual(centre.x);
    expect(centre.x + centre.width).toBeLessThanOrEqual(right.x);
    expect(centre.width).toBeGreaterThan(left.width);
    await noSideways(page);
  });

  await test.step('2. On a 360 px phone the player opens the campaign, and lands on the map with what is here', async () => {
    const page = a.page;
    // leave the character page first: on a phone it would be remembered as the last open tab
    await page.goto('/campaigns');
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole('link', { name: /E2E/ }).click();
    await page.waitForURL(`**/maps/${map}`, { timeout: 30_000 });
    const nav = page.getByRole('navigation', { name: 'Your character' });
    await expect(nav.getByRole('link')).toHaveText(['Here', 'Sheet', 'Pack', 'Notes']);
    await expect(nav.getByRole('link', { name: 'Here' })).toHaveAttribute('aria-current', 'page');
    const here = page.getByRole('complementary', { name: 'Here' });
    await expect(here.getByText('Orsa, hedge witch')).toBeVisible();
    await noSideways(page);
    expect(await smallTargets(page, 'header, nav, main, #here-panel, #root')).toEqual([]);

    // the sheet folds away from its own handle and comes back from the bottom bar
    await here.getByRole('button', { name: 'Here: Mourning Wood' }).click();
    await expect(here.getByText('Orsa, hedge witch')).toBeHidden();
    await nav.getByRole('link', { name: 'Here' }).click();
    await expect(here.getByText('Orsa, hedge witch')).toBeVisible();
    await here.getByRole('button', { name: 'Examine' }).click();
    await expect(here.getByText('Old, and tended.')).toBeVisible();
  });

  await test.step('3. Ping floats over the map', async () => {
    const page = a.page;
    const ping = page.getByRole('button', { name: 'Ping', exact: true });
    const sheet = (await page.getByRole('complementary', { name: 'Here' }).boundingBox())!;
    const box = (await ping.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(sheet.y);
    await ping.click();
    await expect(page.getByText(/Click a spot to ping it/)).toBeVisible();
    await page.getByRole('button', { name: 'Stop pinging' }).click();
  });

  await test.step('4. The dice open over the whole screen, and roll', async () => {
    const page = a.page;
    await page.getByRole('button', { name: 'Search' }).click();
    const dice = page.getByRole('dialog', { name: 'Search the area' });
    await expect(dice).toBeVisible();
    expect(await dice.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 740 });
    expect(await smallTargets(page, '[role=dialog]')).toEqual([]);
    await dice.getByRole('button', { name: 'Roll', exact: true }).click({ timeout: 30_000 });
    await expect(dice.getByRole('button', { name: 'Roll again' })).toBeVisible({ timeout: 60_000 });
    await dice.getByRole('button', { name: 'Close the odds' }).click();
    await expect(dice).toHaveCount(0);
  });

  await test.step('5. Sheet, Pack and Notes are one press away, and the last one is remembered', async () => {
    const page = a.page;
    const nav = page.getByRole('navigation', { name: 'Your character' });
    await nav.getByRole('link', { name: 'Sheet' }).click();
    await expect(page.getByRole('heading', { name: 'Aldric' })).toBeVisible();
    await noSideways(page);
    await nav.getByRole('link', { name: 'Notes' }).click();
    await page.waitForURL(`**/campaigns/${campaignId}/notes`, { timeout: 30_000 });
    await noSideways(page);
    await nav.getByRole('link', { name: 'Pack' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Pack' })).toBeVisible();
    await noSideways(page);
    await page.goto('/campaigns');
    await page.getByRole('link', { name: /E2E/ }).click();
    await page.waitForURL(`**/pack`, { timeout: 30_000 });
  });

  await test.step('5b. Reduce texture and Plain font reach the phone shell', async () => {
    const page = a.page;
    const nav = page.getByRole('navigation', { name: 'Your character' });
    const look = () =>
      nav.evaluate(el => ({
        ground: getComputedStyle(el).backgroundImage,
        font: getComputedStyle(el.querySelector('a') as Element).fontFamily,
      }));
    const before = await look();
    expect(before.ground).toContain('url(');
    await page.getByLabel('Menu', { exact: true }).click();
    await page.getByText('Reduce texture').click();
    await page.getByText('Plain font').click();
    const after = await look();
    expect(after.ground).not.toContain('url(');
    expect(after.font).not.toBe(before.font);
    await page.getByLabel('Menu', { exact: true }).click();
  });

  await test.step('6. The DM speaks, rolls, awards, inspires, notes and pauses without leaving the table', async () => {
    const page = dm.page;
    const address = page.url();
    const bar = page.getByRole('toolbar', { name: 'Table actions' });
    const tools = page.getByRole('complementary', { name: 'Table tools' });

    await tools.getByRole('textbox', { name: 'What Orsa says' }).fill('Mind the roots, travellers.');
    await tools.getByRole('button', { name: 'Say it' }).click();
    await expect(a.page.getByText('Mind the roots, travellers.')).toBeVisible({ timeout: 30_000 });

    await bar.getByRole('button', { name: 'Roll for party' }).click();
    const roll = page.getByRole('dialog', { name: 'Roll for party' });
    await roll.getByRole('button', { name: 'Roll for Aldric' }).click();
    await expect(roll.getByText(/^[01] of 1 succeed$/)).toBeVisible({ timeout: 60_000 });

    await bar.getByRole('button', { name: 'Award XP' }).click();
    const xp = page.getByRole('dialog', { name: 'Award XP' });
    await xp.getByLabel('XP', { exact: true }).fill('50');
    await xp.getByRole('button', { name: 'Award XP', exact: true }).click();
    await expect(xp.getByText('Awarded 50 XP to The Party.')).toBeVisible();

    await bar.getByRole('button', { name: 'Inspiration' }).click();
    const inspiration = page.getByRole('dialog', { name: 'Inspiration' });
    await inspiration.getByText('Aldric').click();
    await expect(inspiration.getByRole('switch', { name: 'Aldric' })).toBeChecked();
    await expect(a.page.getByText('The DM gave Aldric Inspiration.')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(inspiration).toHaveCount(0);

    await expect(bar.getByRole('button', { name: /^Start combat/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(bar.getByRole('button', { name: /^Undo/ })).toHaveAttribute('aria-disabled', 'true');

    await tools.getByRole('tab', { name: 'Notes' }).click();
    await tools.getByRole('button', { name: 'Start the session 1 log' }).click();
    await tools.getByLabel('Add to the session 1 log').fill('They met Orsa.');
    await tools.getByRole('button', { name: 'Add note' }).click();
    await expect(tools.getByRole('article')).toContainText('They met Orsa.');

    await bar.getByRole('button', { name: 'Pause table' }).click();
    await expect(a.page.getByText('The table is paused')).toBeVisible({ timeout: 30_000 });
    await bar.getByRole('button', { name: 'Resume table' }).click();
    await expect(a.page.getByText('The table is paused')).toHaveCount(0, { timeout: 30_000 });

    await bar.getByRole('button', { name: 'Reveal fog' }).click();
    await page.getByRole('button', { name: /^Turn on fog/ }).click();
    await expect(page.getByRole('button', { name: /Reveal all/ })).toBeVisible();
    expect(page.url()).toBe(address);

    const [sheet] = await rows(await dm.token(), `characters?campaign_id=eq.${campaignId}&select=xp,sheet`);
    expect(sheet.xp).toBe(50);
    expect((sheet.sheet as { inspiration: boolean }).inspiration).toBe(true);
  });
});
