// P4-10: campaign settings and members, end to end. A spectator reads and cannot write, a new invite code ends the old
// one, and a removed player loses the campaign on the screen in front of them and through the API.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, insert, person, rest, rows, rpc, run, signUp } from './helpers';

const LOREM = {
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
};

test('Phase 4: campaign settings and members', async ({ browser }) => {
  const dm = await person(browser, 'dm-set');
  const a = await person(browser, 'player-a-set');
  const b = await person(browser, 'player-b-set');
  const late = await person(browser, 'late-set');
  const nameA = a.email.split('@')[0];
  const nameB = b.email.split('@')[0];
  const campaignName = `E2E ${run}`;
  let campaignId = '';
  let oldLink = '';

  const restoreLine = () => dm.page.getByRole('region', { name: 'Deleted campaigns' });

  await test.step('0. A campaign with two players, and an NPC both can see', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a, b]);
    await insert(await dm.token(), 'entities', {
      campaign_id: campaignId,
      type: 'npc',
      name: 'Old Maren',
      visible_to_players: true,
    });
    await dm.page.getByRole('link', { name: 'Campaign settings' }).click();
    await expect(dm.page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await expect(dm.page.getByRole('combobox', { name: `Role of ${nameA}` })).toHaveValue('player');
  });

  await test.step('1. A player cannot open the settings or change one', async () => {
    await a.page.goto(`/campaigns/${campaignId}/settings`);
    await a.page.waitForURL(`**/campaigns/${campaignId}`);
    const refused = await rpc(await a.token(), 'set_campaign_setting', {
      p_campaign: campaignId,
      p_key: 'flanking',
      p_value: true,
    });
    expect(refused.status).toBe(403);
  });

  await test.step('2. The DM changes a rule, and the log says so', async () => {
    const rules = dm.page.getByRole('region', { name: 'Rules' });
    await rules.getByText('Flanking', { exact: true }).click();
    await expect(rules.getByRole('switch', { name: 'Flanking' })).toBeChecked();
    await expect(rules.getByRole('list', { name: 'Recent changes' })).toContainText('Flanking: from off to on');
    await dm.page.reload();
    await expect(rules.getByRole('switch', { name: 'Flanking' })).toBeChecked();
  });

  await test.step('2b. Reaching the connection budget shows the DM a banner (P4-12)', async () => {
    const rules = dm.page.getByRole('region', { name: 'Rules' });
    await rules.getByRole('spinbutton', { name: 'Connection budget' }).fill('5');
    await rules.getByRole('button', { name: 'Save budget' }).click();
    await expect(rules.getByRole('list', { name: 'Recent changes' })).toContainText('Connection budget: from 25 to 5');
    const tabs = [];
    for (let i = 0; i < 4; i++) {
      const tab = await dm.page.context().newPage();
      await tab.goto(`/campaigns/${campaignId}`);
      tabs.push(tab);
    }
    const banner = dm.page.getByRole('alert').filter({ hasText: 'live connections are in use' });
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(a.page.getByText('live connections are in use')).toHaveCount(0);
    for (const tab of tabs) await tab.close();
    await expect(banner).toBeHidden({ timeout: 30_000 });
  });

  await test.step('3. A player becomes a spectator: they read what they read before, and write nothing', async () => {
    const token = await a.token();
    const before = await rows(token, `entities?campaign_id=eq.${campaignId}&select=name`);
    await dm.page.getByRole('combobox', { name: `Role of ${nameA}` }).selectOption('spectator');
    await expect(async () => {
      const [me] = await rows(token, `members?campaign_id=eq.${campaignId}&role=eq.spectator&select=role`);
      expect(me?.role).toBe('spectator');
    }).toPass();
    expect(await rows(token, `entities?campaign_id=eq.${campaignId}&select=name`)).toEqual(before);
    expect(before).toContainEqual({ name: 'Old Maren' });

    const userId = (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string }).sub;
    const character = await rest(token, 'characters', {
      method: 'POST',
      body: JSON.stringify({ campaign_id: campaignId, owner_id: userId, name: 'Sneak', sheet: LOREM }),
    });
    expect(character.status).toBe(403);
    const message = await rpc(token, 'send_message', { p_campaign: campaignId, p_player: userId, p_body: 'hello' });
    expect(message.status, JSON.stringify(message.body)).toBe(403);

    await a.page.goto(`/campaigns/${campaignId}/characters`);
    await expect(a.page.getByText('No characters yet.')).toBeVisible();
    await expect(a.page.getByRole('link', { name: 'Create a character' })).toHaveCount(0);
    await expect(a.page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
    await expect(a.page.getByRole('button', { name: 'Messages' })).toHaveCount(0);
  });

  await test.step('4. A new invite code: the old link no longer lets anyone in, the new one does', async () => {
    const page = dm.page;
    const code = page.locator('b', { hasText: /^[0-9A-Z]{6,}$/ });
    const old = (await code.textContent()) as string;
    oldLink = `/campaigns?join=${old}`;
    await page.getByRole('button', { name: 'New invite code' }).click();
    await page.getByRole('button', { name: 'Yes, new code' }).click();
    await expect(code).not.toHaveText(old);
    const fresh = (await code.textContent()) as string;

    await signUp(late);
    await late.page.goto(oldLink);
    await expect(late.page.getByLabel('Invite code', { exact: true })).toHaveValue(old);
    await late.page.getByRole('button', { name: 'Join campaign' }).click();
    await expect(late.page.getByRole('alert')).toBeVisible();
    await late.page.goto(`/campaigns?join=${fresh}`);
    await late.page.getByRole('button', { name: 'Join campaign' }).click();
    await late.page.waitForURL(`**/campaigns/${campaignId}**`);
  });

  await test.step('5. The DM removes a player, who loses access on the spot', async () => {
    await b.page.goto(`/campaigns/${campaignId}/entities`);
    await expect(b.page.getByText('Old Maren')).toBeVisible();
    const token = await b.token();
    await dm.page.getByRole('button', { name: `Remove ${nameB}` }).click();
    await dm.page.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(dm.page.getByRole('combobox', { name: `Role of ${nameB}` })).toHaveCount(0);

    // through the API at once, with the token they already hold
    expect(await rows(token, `campaigns?id=eq.${campaignId}&select=id`)).toEqual([]);
    expect(await rows(token, `entities?campaign_id=eq.${campaignId}&select=id`)).toEqual([]);
    // and on the screen they had open, without a reload
    await b.page.waitForURL('**/campaigns');
    await expect(b.page.getByText('Old Maren')).toHaveCount(0);
    await expect(b.page.getByRole('link', { name: new RegExp(campaignName) })).toHaveCount(0);
    await b.page.goto(`/campaigns/${campaignId}/entities`);
    await expect(b.page.getByText('Old Maren')).toHaveCount(0);
    await expect(b.page.getByRole('alert')).toBeVisible();
  });

  await test.step('6. The DM deletes the campaign and restores it', async () => {
    const page = dm.page;
    const zone = page.getByRole('form', { name: 'Delete the campaign' });
    await expect(zone.getByRole('button', { name: 'Delete campaign' })).toBeDisabled();
    await zone.getByRole('textbox').fill(campaignName);
    await zone.getByRole('button', { name: 'Delete campaign' }).click();
    await page.waitForURL('**/campaigns');
    expect(await rows(await late.token(), `campaigns?id=eq.${campaignId}&select=id`)).toEqual([]);

    await restoreLine()
      .getByRole('button', { name: `Restore ${campaignName}` })
      .click();
    await expect(page.getByRole('link', { name: new RegExp(campaignName) })).toBeVisible();
    await expect(restoreLine()).toHaveCount(0);
    expect(await rows(await late.token(), `campaigns?id=eq.${campaignId}&select=id`)).toEqual([{ id: campaignId }]);
  });
});
