// P4-7: notes, wiki links and session logs, end to end. The DM writes a session log through the editor, linking an
// NPC (picked from the [[ list), a location, a pin and a hidden page, with a script tag in it and a DM-only box; each
// link goes to the right place and the NPC shows the backlink. The player reads the shared log without the DM box or
// the hidden page's link, and the script tag is text for both.
import { expect, test } from '@playwright/test';
import { createCampaignWithPlayers, insert, person, rows, stack } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

async function uploadMap(token: string, path: string) {
  const r = await fetch(`${stack.url}/storage/v1/object/maps/${path}`, {
    method: 'POST',
    headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
    body: PNG,
  });
  expect(r.status, await r.clone().text()).toBe(200);
}

/** A [[link]] in the page's text (not the "Linked entities" strip, which names some of them again). */
const inText = (reader: import('@playwright/test').Locator, name: string) =>
  reader.locator('a[data-kind]', { hasText: name });

const pwned = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned);

test('Phase 4: notes, wiki links and session logs', async ({ browser }) => {
  const dm = await person(browser, 'dm-notes');
  const a = await person(browser, 'player-notes');
  let campaignId = '';
  let maren = '';
  let harbour = '';
  let lighthouse = '';
  let logId = '';

  await test.step('0. A campaign with an NPC, a location, a hidden page and a map with a pin', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const token = await dm.token();
    maren = (
      await insert(token, 'entities', {
        campaign_id: campaignId,
        type: 'npc',
        name: 'Captain Maren',
        visible_to_players: true,
      })
    ).id as string;
    await insert(token, 'entities', {
      campaign_id: campaignId,
      type: 'location',
      name: 'Port Vellum',
      visible_to_players: true,
    });
    await insert(token, 'pages', {
      campaign_id: campaignId,
      title: 'Cult plans',
      body: 'They meet at night.',
      visible_to_players: false,
    });
    const image = `${campaignId}/harbour.png`;
    await uploadMap(token, image);
    harbour = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'E2E Harbour',
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      })
    ).id as string;
    lighthouse = (
      await insert(token, 'pins', {
        map_id: harbour,
        title: 'The Old Lighthouse',
        x: 1000,
        y: 700,
        visible_to_players: true,
      })
    ).id as string;
  });

  await test.step('1. The DM writes a session log with links, a script tag and a DM box, and shares it', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/notes?view=sessions`);
    await page.getByRole('button', { name: '+ New session' }).click();
    const form = page.getByRole('form', { name: 'New session log' });
    await form.getByLabel('Title of session 1').fill('The harbour burns');
    await form.getByRole('button', { name: 'Create' }).click();
    const editor = page.getByRole('region', { name: 'Editing The harbour burns' });
    await expect(editor).toBeVisible();
    logId = new URL(page.url()).searchParams.get('page')!;
    expect(logId).toMatch(/^[0-9a-f-]{36}$/);

    const text = editor.getByLabel('Text');
    await text.click();
    // the NPC through the link picker
    await page.keyboard.type('Fog lifted. [[capt');
    await expect(editor.getByRole('option', { name: /Captain Maren/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      ' shouted from [[Port Vellum]] by [[The Old Lighthouse]]; nobody read [[Cult plans]]. <script>window.__pwned = 1</script>',
    );
    await expect(text).toHaveValue(
      'Fog lifted. [[Captain Maren]] shouted from [[Port Vellum]] by [[The Old Lighthouse]]; nobody read [[Cult plans]]. <script>window.__pwned = 1</script>',
    );
    await editor.getByLabel('DM-only box (never shown to players)').fill('Harbourmaster is the cultist.');
    await expect(editor.getByRole('status')).toHaveText('Saved', { timeout: 10_000 });
    await editor.getByRole('button', { name: 'Done' }).click();

    const reader = page.getByRole('article', { name: 'The harbour burns' });
    await expect(reader.getByRole('complementary', { name: 'DM only' })).toHaveText(/Harbourmaster is the cultist\./);
    await reader.getByRole('button', { name: 'Players may read this page' }).click();
    await expect(reader.getByRole('button', { name: 'Players may read this page' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // the database parsed the links on save
    const links = await rows(
      await dm.token(),
      `content_links?source_id=eq.${logId}&select=target_name,target_kind&order=target_name`,
    );
    expect(links).toEqual([
      { target_name: 'captain maren', target_kind: 'entity' },
      { target_name: 'cult plans', target_kind: 'page' },
      { target_name: 'port vellum', target_kind: 'entity' },
      { target_name: 'the old lighthouse', target_kind: 'pin' },
    ]);
  });

  await test.step('2. Each link goes to the right place, and the NPC lists the log among its backlinks', async () => {
    const page = dm.page;
    const reader = page.getByRole('article', { name: 'The harbour burns' });
    await inText(reader, 'Captain Maren').click();
    await expect(page).toHaveURL(new RegExp(`/campaigns/${campaignId}/entities\\?entity=${maren}`));
    const about = page.getByRole('region', { name: 'About Captain Maren' });
    await expect(about.getByRole('list', { name: 'Linked from' }).getByRole('link')).toHaveText('The harbour burns');

    await about.getByRole('link', { name: 'The harbour burns' }).click();
    await expect(page).toHaveURL(new RegExp(`notes\\?page=${logId}`));
    await inText(page.getByRole('article', { name: 'The harbour burns' }), 'Port Vellum').click();
    await expect(page.getByRole('region', { name: 'About Port Vellum' })).toBeVisible();

    await page.goto(`/campaigns/${campaignId}/notes?page=${logId}`);
    await inText(page.getByRole('article', { name: 'The harbour burns' }), 'The Old Lighthouse').click();
    await expect(page).toHaveURL(new RegExp(`/maps/${harbour}\\?pin=${lighthouse}`));
    await expect(page.getByRole('complementary', { name: 'Pin: The Old Lighthouse' })).toBeVisible({ timeout: 15_000 });
  });

  await test.step('3. The player reads the shared log: no DM box, no link to the hidden page, the script is text', async () => {
    const page = a.page;
    await page.goto(`/campaigns/${campaignId}/notes?page=${logId}`);
    const reader = page.getByRole('article', { name: 'The harbour burns' });
    await expect(reader).toContainText('nobody read Cult plans.');
    await expect(reader.getByRole('link', { name: 'Cult plans' })).toHaveCount(0);
    await expect(inText(reader, 'Captain Maren')).toBeVisible();
    await expect(reader.getByRole('complementary', { name: 'DM only' })).toHaveCount(0);
    await expect(reader).not.toContainText('Harbourmaster');
    await expect(reader).toContainText('<script>window.__pwned = 1</script>');
    await expect(reader.locator('script')).toHaveCount(0);
    expect(await pwned(page)).toBeUndefined();
    expect(await pwned(dm.page)).toBeUndefined();

    // and the API gives the player neither the DM box nor the hidden page or its link
    const token = await a.token();
    expect(await rows(token, `page_secrets?page_id=eq.${logId}`)).toEqual([]);
    expect(await rows(token, `pages?campaign_id=eq.${campaignId}&title=eq.Cult%20plans&select=id`)).toEqual([]);
    const theirs = await rows(token, `content_links?source_id=eq.${logId}&select=target_name&order=target_name`);
    expect(theirs.map(l => l.target_name)).toEqual(['captain maren', 'port vellum', 'the old lighthouse']);
  });
});
