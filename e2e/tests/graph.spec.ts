// P4-8: the relationship web, end to end. The DM opens a web with a hidden faction and two hidden relationships, pins
// nodes, and reveals one relationship; the player, watching, sees it arrive. Nothing the player's page receives from
// the API names the hidden faction.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, insert, person, rows } from './helpers';

test('Phase 4: the relationship web', async ({ browser }) => {
  const dm = await person(browser, 'dm-web');
  const a = await person(browser, 'player-web');
  let campaignId = '';
  const ids: Record<string, string> = {};
  // every API response the player's page receives
  const playerSaw: string[] = [];
  a.page.on('response', async r => {
    if (!r.url().includes('/rest/v1/') && !r.url().includes('/realtime/')) return;
    playerSaw.push(await r.text().catch(() => ''));
  });

  await test.step('0. A campaign: Maren owns Port Vellum; the port secretly holds the wood and serves a hidden choir', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const token = await dm.token();
    for (const [key, type, name, visible] of [
      ['maren', 'npc', 'Captain Maren', true],
      ['port', 'location', 'Port Vellum', true],
      ['wood', 'location', 'Mourning Wood', true],
      ['choir', 'faction', 'Drowned Choir', false],
    ] as const) {
      ids[key] = (await insert(token, 'entities', { campaign_id: campaignId, type, name, visible_to_players: visible }))
        .id as string;
    }
    for (const [key, from, to, ab, ba, hidden] of [
      ['owns', 'maren', 'port', 'owns', 'is owned by', false],
      ['holds', 'port', 'wood', 'holds', 'is held by', true],
      ['serves', 'port', 'choir', 'serves', 'is served by', true],
    ] as const) {
      ids[key] = (
        await insert(token, 'entity_links', {
          campaign_id: campaignId,
          a_id: ids[from],
          b_id: ids[to],
          label_ab: ab,
          label_ba: ba,
          hidden,
        })
      ).id as string;
    }
  });

  await test.step('1. The DM sees everything and pins nodes; the pins are saved for everyone', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/graph`);
    await expect(page.getByRole('img', { name: /5 entities and 3 relationships shown/ })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Pin every node where it is' }).click();
    await expect(page.getByText('Pinned: the web now opens like this for everyone')).toBeVisible();
    const pinned = await rows(await dm.token(), `graph_positions?campaign_id=eq.${campaignId}&select=entity_id,pinned`);
    // (every campaign also has The Party)
    expect(pinned).toHaveLength(5);
    expect(pinned.every(p => p.pinned === true)).toBe(true);

    // one node unpinned from its panel, and pinned again
    await page.goto(`/campaigns/${campaignId}/graph?entity=${ids.maren}`);
    const panel = page.getByRole('region', { name: 'Captain Maren' });
    await panel.getByRole('button', { name: 'Unpin' }).click();
    await expect(panel.getByRole('button', { name: 'Pin here' })).toBeVisible();
    await panel.getByRole('button', { name: 'Pin here' }).click();
    await expect(panel.getByRole('button', { name: 'Unpin' })).toBeVisible();
  });

  await test.step('2. The player sees only what is shown; the DM reveals a relationship and it arrives live', async () => {
    await a.page.goto(`/campaigns/${campaignId}/graph`);
    await expect(a.page.getByText('Connected')).toBeVisible({ timeout: 15_000 });
    await expect(a.page.getByRole('img', { name: /4 entities and 1 relationship shown/ })).toBeVisible({
      timeout: 30_000,
    });
    await expect(a.page.getByRole('button', { name: /Pin|Reveal/ })).toHaveCount(0);

    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/graph?entity=${ids.port}`);
    await page
      .getByRole('region', { name: 'Port Vellum' })
      .getByRole('button', { name: 'Reveal: Port Vellum holds Mourning Wood' })
      .click();
    await expect(a.page.getByRole('img', { name: /4 entities and 2 relationships shown/ })).toBeVisible({
      timeout: 10_000,
    });
    await a.page.goto(`/campaigns/${campaignId}/graph?view=table`);
    const table = a.page.getByRole('table', { name: 'Relationships (2)' });
    await expect(table).toContainText('Port Vellumholds (is held by)Mourning Wood');
  });

  await test.step('3. Nothing the player received names the hidden faction', async () => {
    expect(playerSaw.length).toBeGreaterThan(0);
    expect(playerSaw.filter(body => body.includes('Drowned Choir'))).toEqual([]);
    expect(playerSaw.filter(body => body.includes(ids.choir))).toEqual([]);
    await expect(a.page.getByText('Drowned Choir')).toHaveCount(0);
    const token = await a.token();
    expect(await rows(token, `entities?campaign_id=eq.${campaignId}&select=name&order=name`)).toEqual([
      { name: 'Captain Maren' },
      { name: 'Mourning Wood' },
      { name: 'Port Vellum' },
      { name: 'The Party' },
    ]);
    expect(await rows(token, `graph_positions?entity_id=eq.${ids.choir}`)).toEqual([]);
    expect(await rows(token, `entity_links?id=eq.${ids.serves}`)).toEqual([]);
  });
});
