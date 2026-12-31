// P4-13: the whole of Phase 4 in one evening: a DM and two players in real browsers, and six simulated players who join
// for the latency step, so that eight players are at the table. The DM splits the party, draws fog for one group, speaks
// as an NPC, shows a handout, resumes after an anonymous X-card, shares a session log, reveals a relationship and plays
// music. Then it measures how long a DM's click takes to reach a player's screen, and tries to read what a player may not
// with that player's own token.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { fileURLToPath } from 'node:url';
import { admin, createPeople, join, localEnv, trySubscribe, type SimClient } from '../../scripts/load-sim-client.mjs';
import { percentile, summary, TARGET_P95_MS } from '../../scripts/load-sim-stats.mjs';
import {
  createCampaignWithPlayers,
  createCharacter,
  insert,
  person,
  rows,
  rpc,
  run,
  stack,
  tone,
  visibleMapBox,
} from './helpers';

const MAX_MINUTES = 10;
const SIMULATED = 6;
const REVEALS = 15;
const LINES = 15;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
// Wisdom 12 and proficient in Perception at level 1: +3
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
const PERCEPTION = 3;

const userIdOf = (token: string) =>
  (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string }).sub;
const two = (n: number) => String(n).padStart(2, '0');
const fogSummary = (page: Page) => page.getByText(/^Fog: /);
const pingWords = (page: Page) => page.locator('[aria-live="polite"]', { hasText: 'pinged' });
const connected = (page: Page) => expect(page.getByText('Connected')).toBeVisible({ timeout: 20_000 });

/** The on-screen part of the map: the map can be taller than the window, and a drag below it never reaches the map. */
async function mapBox(page: Page) {
  await expect(page.locator('.leaflet-container')).toBeVisible();
  return visibleMapBox(page);
}

/** Remembers when the person last clicked, by the same clock the other page's arrival is read from. */
const noteClicks = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { clickedAt: number };
    document.addEventListener('click', () => (w.clickedAt = Date.now()), { capture: true });
  });
const clickedAt = (page: Page) => page.evaluate(() => (window as unknown as { clickedAt: number }).clickedAt);

/** What a page's socket receives goes to the stopwatch timing it. */
const framesOf = new Map<Page, (frame: string) => void>();

/** Where the time between the DM's click and the player's screen goes, in milliseconds. */
interface Leg {
  total: number;
  /** from the click until the DM's browser sends the request */
  toRequest: number;
  /** from then until the player's browser receives the event */
  toEvent: number;
  /** from then until it is on the player's screen */
  toScreen: number;
}

/**
 * Times one DM action as the player sees it. Every clock read here is the same machine's clock: the pages' Date.now()
 * for the click and the screen, and this process's for the request and the event between them.
 */
function stopwatch(dm: Page, player: Page, call: RegExp, event: string) {
  let requestAt = 0;
  let eventAt = 0;
  dm.on('request', r => {
    if (call.test(r.url()) && !requestAt) requestAt = Date.now();
  });
  // the player's socket is already open, so its frames are passed on from where the test began
  framesOf.set(player, frame => {
    // broadcasts come as binary frames, so the event's name is looked for in the bytes, once the request has left
    if (requestAt && !eventAt && frame.includes(event)) eventAt = Date.now();
  });
  return async (click: () => Promise<void>, where: string, text: string): Promise<Leg> => {
    requestAt = 0;
    eventAt = 0;
    const arrival = player.waitForFunction(
      ([part, wanted]) => (document.querySelector(part)?.textContent?.includes(wanted) ? Date.now() : false),
      [where, text] as const,
      { polling: 10, timeout: 10_000 },
    );
    arrival.catch(() => {}); // a click that fails is reported first
    await click();
    // when it never shows, say how far it got: a CI failure leaves only this message to go on
    const handle = await arrival.catch(() => {
      throw new Error(
        `"${text}" never showed in ${where}: the request ${requestAt ? 'left' : 'never left'} the DM's page, and the ` +
          `${event} event ${eventAt ? 'reached' : 'never reached'} the player's socket`,
      );
    });
    const seen = (await handle.jsonValue()) as number;
    const clicked = await clickedAt(dm);
    return {
      total: seen - clicked,
      toRequest: requestAt - clicked,
      toEvent: eventAt - requestAt,
      toScreen: seen - eventAt,
    };
  };
}

test('Phase 4: an evening with a split party', async ({ browser }, testInfo) => {
  test.setTimeout(MAX_MINUTES * 60_000);
  const started = Date.now();
  const env = localEnv();
  const dm = await person(browser, 'dm-p4');
  const a = await person(browser, 'player-a-p4');
  const b = await person(browser, 'player-b-p4');
  const nameA = a.email.split('@')[0];
  const nameB = b.email.split('@')[0];
  const music = testInfo.outputPath('Music');

  // the folder picker is the system's own dialog, which a test cannot use; without it the app falls back to a file input
  await dm.page.addInitScript(() => delete (window as unknown as Record<string, unknown>).showDirectoryPicker);
  // every answer player A's browser gets from the API
  const playerASaw: string[] = [];
  a.page.on('response', async r => {
    if (r.url().includes('/rest/v1/')) playerASaw.push(await r.text().catch(() => ''));
  });
  a.page.on('websocket', ws =>
    ws.on('framereceived', f => {
      playerASaw.push(String(f.payload));
      framesOf.get(a.page)?.(String(f.payload));
    }),
  );

  let campaignId = '';
  let aldric = '';
  let sera = '';
  let top = '';
  let vault = '';
  let group1 = '';
  let group2 = '';
  let orsa = '';
  let port = '';
  let logId = '';

  await test.step('0. A campaign with a Fighter for each player, two maps, an NPC and a web of places', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a, b]);
    aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    // the wizard has its own test (phase2.spec.ts): the second Fighter is a copy of the first
    const [sheet] = await admin(env, 'GET', `/rest/v1/characters?id=eq.${aldric}&select=sheet`);
    const [copy] = await admin(env, 'POST', '/rest/v1/characters', {
      campaign_id: campaignId,
      owner_id: userIdOf(await b.token()),
      name: 'Sera',
      sheet: sheet.sheet,
    });
    sera = copy.id as string;

    const token = await dm.token();
    const image = `${campaignId}/phase4.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    const map = async (name: string, extra: object = {}) =>
      (
        await insert(token, 'maps', {
          campaign_id: campaignId,
          name,
          image_path: image,
          width: 2000,
          height: 1400,
          visible_to_players: true,
          ...extra,
        })
      ).id as string;
    top = await map('E2E Fortress', { fog_enabled: true, fog_mode: 'per_group' });
    const gate = await insert(token, 'pins', {
      map_id: top,
      title: 'The Gate',
      x: 1000,
      y: 700,
      visible_to_players: true,
    });
    vault = await map('E2E Vault', { parent_pin_id: gate.id });

    const entity = async (type: string, name: string) =>
      (await insert(token, 'entities', { campaign_id: campaignId, type, name, visible_to_players: true })).id as string;
    orsa = await entity('npc', 'Orsa');
    for (const text of [
      'Mind the roots, travellers.',
      ...Array.from({ length: LINES }, (_, i) => `The road bends at stone ${two(i + 1)}.`),
    ])
      await insert(token, 'dialogue_lines', { npc_entity_id: orsa, campaign_id: campaignId, text });
    port = await entity('location', 'Port Vellum');
    // one to reveal in step 8, the rest for the latency step
    for (let i = 0; i <= REVEALS; i++) {
      const place = await entity('location', i === 0 ? 'Mourning Wood' : `Outpost ${two(i)}`);
      await insert(token, 'entity_links', {
        campaign_id: campaignId,
        a_id: port,
        b_id: place,
        label_ab: 'holds',
        label_ba: 'is held by',
        hidden: true,
      });
    }
  });

  await test.step('1. At the table the DM makes two groups; group 1 goes into the vault, and the gate says so', async () => {
    const page = dm.page;
    const tracker = page.getByRole('complementary', { name: 'Party groups' });
    await page.goto(`/campaigns/${campaignId}/maps/${top}`);
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    for (const name of ['Group 1', 'Group 2']) {
      await tracker.getByRole('button', { name: '+ New group' }).click();
      await expect(tracker.getByRole('button', { name: `Bring ${name} here` })).toBeVisible();
    }
    const groups = await rows(await dm.token(), `party_groups?campaign_id=eq.${campaignId}&select=id,name&order=name`);
    expect(groups.map(g => g.name)).toEqual(['Group 1', 'Group 2']);
    [group1, group2] = groups.map(g => g.id as string);
    for (const [character, group] of [
      [aldric, group1],
      [sera, group2],
    ]) {
      const r = await rpc(await dm.token(), 'assign_character', { p_character: character, p_group: group });
      expect(r.status, JSON.stringify(r.body)).toBe(204);
    }
    await page.goto(`/campaigns/${campaignId}/maps/${vault}`);
    await tracker.getByRole('button', { name: 'Bring Group 1 here' }).click();
    await expect(tracker.getByRole('button', { name: 'Group 1 is on this map' })).toBeVisible({ timeout: 30_000 });
    await page.goto(`/campaigns/${campaignId}/maps/${top}`);
    await expect(page.getByText('1 inside')).toBeVisible();
  });

  await test.step('2. The DM clears fog for group 1; group 2 still sees none of the map', async () => {
    for (const p of [a, b]) {
      await p.page.goto(`/campaigns/${campaignId}/maps/${top}`);
      await expect(fogSummary(p.page)).toHaveText('Fog: the whole map is hidden');
      await connected(p.page);
    }
    const page = dm.page;
    await page.getByRole('group', { name: 'Map mode' }).getByRole('button', { name: 'Prep' }).click();
    await page.getByRole('button', { name: 'Fog of war' }).click();
    const tools = page.getByRole('region', { name: 'Fog of war' });
    await tools.getByLabel('Drawing the fog of').selectOption({ label: 'Group 1' });
    await tools.getByRole('button', { name: 'Reveal brush' }).click();
    const box = await mapBox(page);
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.3, { steps: 12 });
    await page.mouse.up();
    await expect(fogSummary(a.page)).toHaveText(/^Fog: about \d+ percent revealed$/, { timeout: 10_000 });
    await expect(fogSummary(b.page)).toHaveText('Fog: the whole map is hidden');
    // saved, and group 2 has fog of its own for step 11
    await expect
      .poll(async () => (await rows(await dm.token(), `fog_strokes?group_id=eq.${group1}&select=id`)).length)
      .toBeGreaterThan(0);
    await insert(await dm.token(), 'fog_strokes', {
      map_id: top,
      group_id: group2,
      mode: 'reveal',
      radius: 50,
      points: [[1900, 1300]],
    });
  });

  await test.step('3. Orsa speaks to group 1 only; a check with hidden odds is rolled with the server’s bonus', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/dialogue/${orsa}`);
    await connected(page);
    await expect(page.getByRole('checkbox', { name: 'Group 1' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Group 2' })).not.toBeChecked();
    await page.getByRole('button', { name: /^Say: Mind the roots/ }).click();
    await expect(a.page.getByRole('region', { name: 'Orsa speaks' })).toContainText('Mind the roots', {
      timeout: 5_000,
    });

    const form = page.getByRole('form', { name: 'Offer a check' });
    await form.getByLabel('Skill or ability').selectOption({ label: 'Perception' });
    await form.getByRole('checkbox', { name: 'Show players the DC and their odds' }).uncheck();
    await form.getByLabel('What is it for?').fill('Spot the snare');
    await form.getByRole('button', { name: 'Offer to players' }).click();
    const card = a.page.getByRole('region', { name: 'Checks for you' });
    await expect(card.getByText(/Spot the snare/)).toBeVisible({ timeout: 5_000 });
    await expect(card.getByText(/DC/)).toHaveCount(0);
    await card.getByRole('button', { name: 'Roll Perception for Aldric' }).click();
    const popup = a.page.getByRole('dialog');
    await expect(popup.getByText(new RegExp(`your bonus \\+${PERCEPTION}`))).toBeVisible({ timeout: 20_000 });
    await expect(popup.getByText(/%/)).toHaveCount(0);
    await popup.getByRole('button', { name: 'Roll', exact: true }).click();
    await expect(popup.getByRole('button', { name: 'Roll again' })).toBeVisible();
    await a.page.keyboard.press('Escape');

    const rolled = await rows(
      await dm.token(),
      `rolls?campaign_id=eq.${campaignId}&character_id=eq.${aldric}&select=bonus,kept,total`,
    );
    expect(rolled).toHaveLength(1);
    expect(rolled[0].bonus).toBe(PERCEPTION);
    expect(rolled[0].total).toBe((rolled[0].kept as number) + PERCEPTION);
    await expect(page.getByRole('list', { name: 'Answers to Spot the snare' })).toContainText(
      `Aldric: ${rolled[0].total as number}`,
    );
    await expect(b.page.getByRole('region', { name: 'Orsa speaks' })).toHaveCount(0);
    await expect(b.page.getByRole('region', { name: 'Checks for you' })).toHaveCount(0);
  });

  await test.step('4. The DM shows a handout to player B only', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/handouts`);
    await page.getByRole('button', { name: 'New handout' }).click();
    await page.getByLabel('Title').fill('The smuggler’s ledger');
    await page.getByLabel(/^Text \(shown/).fill('Nine crates, paid in wet silver.');
    await page.getByRole('button', { name: 'Make the handout' }).click();
    await page.getByRole('button', { name: 'Show to…' }).click();
    await page.getByRole('radio', { name: 'Chosen players' }).click();
    await page.getByRole('checkbox', { name: nameB }).click();
    await page.getByRole('button', { name: 'Show it' }).click();
    const notice = b.page.getByRole('dialog', { name: 'The smuggler’s ledger' });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await notice.getByRole('button', { name: 'Read it' }).click();
    await expect(b.page.getByText('Nine crates, paid in wet silver.')).toBeVisible();
    await b.page.getByRole('button', { name: 'Done' }).click();
    await expect(a.page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('5. Player A pings: player B on the same map sees it, the DM on another map does not', async () => {
    await dm.page.goto(`/campaigns/${campaignId}/maps/${vault}`);
    await connected(dm.page);
    await a.page.goto(`/campaigns/${campaignId}/maps/${top}`);
    await connected(a.page);
    await a.page.getByRole('button', { name: 'Ping' }).click();
    const box = await mapBox(a.page);
    // just right of the gate in the middle: a click on the pin itself would open it
    await a.page.mouse.click(box.x + box.width / 2 + 45, box.y + box.height / 2);
    await expect(pingWords(b.page)).toHaveText(new RegExp(`^${nameA} pinged`), { timeout: 5_000 });
    await expect(pingWords(a.page)).toHaveText(new RegExp(`^${nameA} pinged`));
    await a.page.waitForTimeout(1500);
    await expect(pingWords(dm.page)).toHaveCount(0);
  });

  await test.step('6. An anonymous X-card: the DM sees a pause without a name, and resumes', async () => {
    await b.page.getByRole('button', { name: 'Anonymous X-card' }).click();
    const banner = dm.page.getByRole('alert').filter({ hasText: 'Pause requested' });
    await expect(banner).toHaveText(/an anonymous X-card/, { timeout: 5_000 });
    for (const name of [nameA, nameB, 'Aldric', 'Sera']) await expect(banner).not.toContainText(name);
    const paused = a.page.getByRole('alert').filter({ hasText: 'The table is paused' });
    await expect(paused).toBeVisible({ timeout: 5_000 });
    await banner.getByRole('button', { name: 'Resume' }).click();
    await expect(paused).toHaveCount(0, { timeout: 5_000 });
  });

  await test.step('7. The DM shares a session log; player A reads it without the DM box, and a script tag is text', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/notes?view=sessions`);
    await page.getByRole('button', { name: '+ New session' }).click();
    const form = page.getByRole('form', { name: 'New session log' });
    await form.getByLabel('Title of session 1').fill('Beneath the gate');
    await form.getByRole('button', { name: 'Create' }).click();
    const editor = page.getByRole('region', { name: 'Editing Beneath the gate' });
    await expect(editor).toBeVisible();
    logId = new URL(page.url()).searchParams.get('page')!;
    await editor.getByLabel('Text').fill('[[Orsa]] waved them in. <script>window.__pwned = 1</script>');
    await editor.getByLabel('DM-only box (never shown to players)').fill('Orsa sold them out.');
    await expect(editor.getByRole('status')).toHaveText('Saved', { timeout: 10_000 });
    await editor.getByRole('button', { name: 'Done' }).click();
    const share = page
      .getByRole('article', { name: 'Beneath the gate' })
      .getByRole('button', { name: 'Players may read this page' });
    await share.click();
    await expect(share).toHaveAttribute('aria-pressed', 'true');

    await a.page.goto(`/campaigns/${campaignId}/notes?page=${logId}`);
    const reader = a.page.getByRole('article', { name: 'Beneath the gate' });
    await expect(reader.locator('a[data-kind]', { hasText: 'Orsa' })).toBeVisible();
    await expect(reader).toContainText('<script>window.__pwned = 1</script>');
    await expect(reader.locator('script')).toHaveCount(0);
    expect(await a.page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(reader).not.toContainText('sold them out');
    await expect(reader.getByRole('complementary', { name: 'DM only' })).toHaveCount(0);
  });

  await test.step('8. The DM reveals a relationship, and player A’s graph shows it', async () => {
    await a.page.goto(`/campaigns/${campaignId}/graph`);
    await connected(a.page);
    await expect(a.page.getByRole('img', { name: /and 0 relationships shown/ })).toBeVisible({ timeout: 30_000 });
    await dm.page.goto(`/campaigns/${campaignId}/graph?entity=${port}`);
    await dm.page.getByRole('button', { name: 'Reveal: Port Vellum holds Mourning Wood' }).click();
    await expect(a.page.getByRole('img', { name: /and 1 relationship shown/ })).toBeVisible({ timeout: 10_000 });
  });

  await test.step('9. The DM’s music plays on across five screens', async () => {
    const { page } = dm;
    mkdirSync(path(music, 'Battle'), { recursive: true });
    writeFileSync(path(music, 'Battle', 'Drums.wav'), tone(240, 110));
    await page.goto(`/campaigns/${campaignId}/maps`);
    const player = page.getByRole('region', { name: 'Sound', exact: true });
    const panel = page.getByRole('complementary', { name: 'Music and sound' });
    await player.getByRole('button', { name: 'Open the player' }).click();
    await player.getByRole('button', { name: 'Music and sound settings' }).click();
    await panel.getByLabel(/Add a folder/).setInputFiles(music);
    await panel.getByRole('button', { name: 'Play Battle' }).click();
    await expect(player).toContainText('Drums');
    await page.keyboard.press('Escape');

    const decks = page.locator('audio[data-deck]');
    await decks.evaluateAll(all => all.forEach(x => ((x as HTMLElement).dataset.mark = 'same')));
    let before = 0;
    const stillPlaying = async (where: string) => {
      const playing = await decks.evaluateAll(all =>
        (all as HTMLAudioElement[]).filter(x => !x.paused && !x.ended && x.dataset.mark).map(x => x.currentTime),
      );
      expect(playing, where).toHaveLength(1);
      expect(playing[0], where).toBeGreaterThan(before);
      before = playing[0];
    };
    const openMap = async (name: RegExp) => {
      await page.getByRole('link', { name }).first().click();
      await expect(page.locator('.leaflet-container')).toBeVisible();
    };
    const back = async () => {
      await page.goBack();
      await expect(page.getByRole('tab', { name: 'Maps' })).toBeVisible();
    };
    // the sound takes a moment to start; after that it may never fall back
    await expect
      .poll(() => decks.evaluateAll(all => Math.max(...(all as HTMLAudioElement[]).map(x => x.currentTime))))
      .toBeGreaterThan(1);
    await stillPlaying('before moving');
    await openMap(/E2E Fortress/);
    await stillPlaying('1: on a map');
    await back();
    await stillPlaying('2: back in the list');
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.waitForURL('**/notes**', { timeout: 15_000 });
    await stillPlaying('3: in the notes');
    await page.getByRole('tab', { name: 'Maps' }).click();
    await expect(page.getByRole('link', { name: /E2E Fortress/ }).first()).toBeVisible();
    await stillPlaying('4: the maps again');
    await openMap(/E2E Fortress/);
    await stillPlaying('5: on the map again');
  });

  await test.step('10. With eight players at the table, a click of the DM is on a player’s screen within a second', async () => {
    const names = Array.from({ length: SIMULATED }, (_, i) => `Simulated ${i + 1}`);
    const people = await createPeople(env, names, `e2e-${run}-`);
    const sims: SimClient[] = [];
    const revealsHeard = new Map<string, number>();
    const legs: Record<'reveal' | 'dialogue', Leg[]> = { reveal: [], dialogue: [] };
    let pinging: ReturnType<typeof setInterval> | undefined;
    let pings = 0;
    try {
      await admin(
        env,
        'POST',
        '/rest/v1/members',
        people.map(p => ({ campaign_id: campaignId, user_id: p.id, role: 'player' })),
      );
      const heard = (who: string, event: string) => {
        if (event === 'reveal') revealsHeard.set(who, (revealsHeard.get(who) ?? 0) + 1);
      };
      for (const p of people) sims.push(await join(env, p, { campaignId, heard }));
      // the load: someone pings every half second, which everyone's connection receives
      let turn = 0;
      pinging = setInterval(() => {
        const sim = sims[turn++ % sims.length];
        const payload = { mapId: vault, x: turn, y: turn, colour: 'ping-1', name: sim.name };
        void sim.client
          .rpc('send_realtime_event', {
            p_campaign: campaignId,
            p_channel: 'campaign',
            p_event: 'ping',
            p_payload: payload,
          })
          .then(r => (pings += r.error ? 0 : 1));
      }, 500);

      await a.page.goto(`/campaigns/${campaignId}/graph?view=table`);
      await connected(a.page);
      await expect(a.page.getByRole('table', { name: 'Relationships (1)' })).toBeVisible();
      await dm.page.goto(`/campaigns/${campaignId}/graph?entity=${port}`);
      await connected(dm.page);
      await expect.poll(() => Math.min(...sims.map(s => s.seen())), { timeout: 20_000 }).toBe(SIMULATED + 3);
      await noteClicks(dm.page);
      const revealTimer = stopwatch(dm.page, a.page, /rpc\/reveal_in_web/, 'reveal');
      for (let i = 1; i <= REVEALS; i++) {
        const button = dm.page.getByRole('button', { name: `Reveal: Port Vellum holds Outpost ${two(i)}` });
        legs.reveal.push(await revealTimer(() => button.click(), 'main table', `Outpost ${two(i)}`));
      }

      await dm.page.goto(`/campaigns/${campaignId}/dialogue/${orsa}`);
      await connected(dm.page);
      await noteClicks(dm.page);
      const lineTimer = stopwatch(dm.page, a.page, /rpc\/say_line/, 'dialogue');
      for (let i = 1; i <= LINES; i++) {
        const line = `The road bends at stone ${two(i)}.`;
        const button = dm.page.getByRole('button', { name: `Say: ${line}` });
        legs.dialogue.push(await lineTimer(() => button.click(), '[aria-label="Orsa speaks"]', line));
        await expect(button).toHaveText('Said');
      }
      // the simulated players were really there
      for (const p of people) expect(revealsHeard.get(p.id), `reveals ${p.name} heard`).toBe(REVEALS);
      expect(pings).toBeGreaterThan(10);
    } finally {
      clearInterval(pinging);
      await Promise.all(sims.map(s => s.leave()));
      for (const p of people) await admin(env, 'DELETE', `/auth/v1/admin/users/${p.id}`);
    }

    const total = (list: Leg[]) => list.map(l => l.total);
    const all = [...total(legs.reveal), ...total(legs.dialogue)];
    const parts = (list: Leg[]) =>
      Object.fromEntries(
        (['total', 'toRequest', 'toEvent', 'toScreen'] as const).map(k => [k, summary(list.map(l => l[k]))]),
      );
    const report = {
      measured: 'from the DM’s click to the player’s screen, in milliseconds',
      legs:
        'toRequest: click to the request leaving; toEvent: to the event reaching the player; toScreen: to the screen. ' +
        'The middle two are as Playwright reports them, which can lag by tens of milliseconds: a guide, not a measure.',
      players: SIMULATED + 2,
      targetP95Ms: TARGET_P95_MS,
      all: summary(all),
      reveal: parts(legs.reveal),
      dialogue: parts(legs.dialogue),
      legsMs: legs,
    };
    const folder = fileURLToPath(new URL('../latency/', import.meta.url));
    mkdirSync(folder, { recursive: true });
    writeFileSync(path(folder, 'phase4-latency.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`  latency with ${report.players} players (ms):`);
    console.table({
      all: report.all,
      ...Object.fromEntries(
        (['reveal', 'dialogue'] as const).flatMap(kind =>
          Object.entries(report[kind]).map(([leg, numbers]) => [`${kind} ${leg}`, numbers]),
        ),
      ),
    });
    expect(all).toHaveLength(REVEALS + LINES);
    expect(Math.min(...all), 'a time below zero means the clicks or the screens were misread').toBeGreaterThanOrEqual(
      0,
    );
    expect(percentile(all, 95)).toBeLessThan(TARGET_P95_MS);
  });

  await test.step('11. With their own tokens, the players cannot listen to or read what is not theirs', async () => {
    const [tokenDm, tokenA, tokenB] = [await dm.token(), await a.token(), await b.token()];
    const userA = userIdOf(tokenA);
    const userB = userIdOf(tokenB);
    // something of B's that A must not see
    const told = await rpc(tokenB, 'send_message', {
      p_campaign: campaignId,
      p_player: userB,
      p_body: 'I kept the silver.',
    });
    expect(told.status, JSON.stringify(told.body)).toBe(200);
    const spoke = await rpc(tokenDm, 'say_line', {
      p_npc: orsa,
      p_text: 'The ledger is a forgery.',
      p_options: [],
      p_group_ids: [group2],
    });
    expect(spoke.status, JSON.stringify(spoke.body)).toBe(200);

    // each check is soft, so that one leak does not hide another
    const listen = (token: string, topic: string) => trySubscribe(env, token, topic);
    expect(await listen(tokenA, `campaign:${campaignId}`), 'A joins the table').toBe('allowed');
    expect(await listen(tokenA, `user:${campaignId}:${userA}`), 'A joins their own channel').toBe('allowed');
    expect(await listen(tokenDm, `dm:${campaignId}`), 'the DM joins the DMs’ channel').toBe('allowed');
    expect.soft(await listen(tokenA, `dm:${campaignId}`), 'A listens to the DMs').toBe('refused');
    expect.soft(await listen(tokenA, `user:${campaignId}:${userB}`), 'A listens to B').toBe('refused');
    expect.soft(await listen(tokenB, `user:${campaignId}:${userA}`), 'B listens to A').toBe('refused');

    /** The rows are there (the one who may read them does), and the other person gets none of them. */
    const secret = async (what: string, query: string, may: string, mayNot: string) => {
      expect((await rows(may, query)).length, `${what}: nothing to protect`).toBeGreaterThan(0);
      expect.soft(await rows(mayNot, query), what).toEqual([]);
    };
    await secret('A reads group 2’s fog', `fog_strokes?group_id=eq.${group2}&select=id`, tokenB, tokenA);
    await secret('B reads group 1’s fog', `fog_strokes?group_id=eq.${group1}&select=id`, tokenA, tokenB);
    await secret(
      'A reads what group 2 was told',
      `dialogue_log?campaign_id=eq.${campaignId}&text=eq.The%20ledger%20is%20a%20forgery.&select=id`,
      tokenB,
      tokenA,
    );
    await secret(
      'B reads what group 1 was told',
      `dialogue_log?campaign_id=eq.${campaignId}&text=like.The%20road*&select=id`,
      tokenA,
      tokenB,
    );
    await secret('A reads B’s handout', `handouts?campaign_id=eq.${campaignId}&select=id,body`, tokenB, tokenA);
    await secret('A reads B’s messages', `messages?campaign_id=eq.${campaignId}&select=id,body`, tokenB, tokenA);
    await secret('A reads the DM box', `page_secrets?page_id=eq.${logId}`, tokenDm, tokenA);

    // and nothing A's browser was sent all evening held any of it
    expect(playerASaw.length).toBeGreaterThan(20);
    for (const words of ['wet silver', 'smuggler', 'sold them out', 'kept the silver', 'forgery'])
      expect
        .soft(
          playerASaw.some(body => body.includes(words)),
          `A was sent “${words}”`,
        )
        .toBe(false);
  });

  rmSync(music, { recursive: true });
  const minutes = (Date.now() - started) / 60_000;
  console.log(`  phase 4 took ${minutes.toFixed(1)} minutes (limit ${MAX_MINUTES})`);
});
