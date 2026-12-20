// P4-9: the DM's music, end to end, with two folders of tones made here. The same <audio> elements play on while the DM
// moves between maps and notes, one playlist crosses into another, entering a linked region offers its scene, and
// nothing the browser sends anywhere carries audio.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCampaignWithPlayers, insert, person, rpc, stack } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A quiet tone as a WAV file: 8-bit mono, 8 kHz. */
function tone(seconds: number, pitch: number): Buffer {
  const rate = 8000;
  const samples = Buffer.alloc(seconds * rate);
  for (let i = 0; i < samples.length; i++)
    samples[i] = 128 + Math.round(20 * Math.sin((2 * Math.PI * pitch * i) / rate));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

interface DeckState {
  mark: string | undefined;
  playing: boolean;
  at: number;
}
/** Both decks, with the mark step 1 leaves on them: a new element or a reloaded page would not carry it. */
const decks = (page: Page) =>
  page.locator('audio[data-deck]').evaluateAll(all =>
    (all as HTMLAudioElement[]).map<DeckState>(a => ({
      mark: a.dataset.mark,
      playing: !a.paused && !a.ended,
      at: a.currentTime,
    })),
  );
const soundsMade = (page: Page) => page.evaluate(() => (window as unknown as { soundsMade: number }).soundsMade);

test('Phase 4: music carries on across screens and never leaves the device', async ({ browser }, testInfo) => {
  const dm = await person(browser, 'dm-audio');
  const a = await person(browser, 'player-audio');
  const { page } = dm;
  let campaignId = '';
  let npc = '';
  const music = testInfo.outputPath('Music');
  for (const [folder, file, seconds, pitch] of [
    ['Battle', '1 Drums.wav', 60, 110],
    ['Battle', '2 Horns.wav', 60, 165],
    ['Tavern', 'Jig.wav', 60, 220],
  ] as const) {
    mkdirSync(join(music, folder), { recursive: true });
    writeFileSync(join(music, folder, file), tone(seconds, pitch));
  }

  // everything that leaves the browser: every request with its body, and every websocket frame
  const media: string[] = [];
  const carriers: string[] = [];
  let sent = 0;
  const isAudio = (body: Buffer | string | null) => !!body && Buffer.from(body).includes('WAVEfmt');
  page.on('request', r => {
    if (r.resourceType() === 'media') media.push(r.url());
    if (r.url().startsWith('blob:')) return;
    sent++;
    const type = r.headers()['content-type'] ?? '';
    if (isAudio(r.postDataBuffer()) || type.startsWith('audio/')) carriers.push(r.url());
  });
  page.on('websocket', ws =>
    ws.on('framesent', f => {
      sent++;
      if (isAudio(f.payload)) carriers.push(ws.url());
    }),
  );

  await page.addInitScript(() => {
    // the folder picker is the system's own dialog, which a test cannot use; without it the app falls back to a file input
    delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
    const w = window as unknown as { soundsMade: number };
    w.soundsMade = 0;
    const start = AudioScheduledSourceNode.prototype.start;
    for (const kind of [OscillatorNode, AudioBufferSourceNode]) {
      kind.prototype.start = function (this: AudioScheduledSourceNode, when?: number) {
        w.soundsMade++;
        start.call(this, when);
      };
    }
  });

  const open = () => page.getByRole('complementary', { name: 'Music and sound' });
  const player = page.getByRole('region', { name: 'Sound', exact: true });

  await test.step('0. A campaign with two maps, a region, a group and a hidden NPC', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const token = await dm.token();
    const maps: string[] = [];
    for (const name of ['Harbour', 'Cellars']) {
      const image = `${campaignId}/${name}.png`;
      const r = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
        method: 'POST',
        headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
        body: PNG,
      });
      expect(r.status).toBe(200);
      const map = await insert(token, 'maps', {
        campaign_id: campaignId,
        name,
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      });
      maps.push(map.id as string);
    }
    await insert(token, 'regions', { map_id: maps[0], name: 'Docks', cx: 1000, cy: 700, radius: 300 });
    npc = (
      await insert(token, 'entities', {
        campaign_id: campaignId,
        type: 'npc',
        name: 'Maren',
        visible_to_players: false,
      })
    ).id as string;
    await page.goto(`/campaigns/${campaignId}/maps`);
  });

  await test.step('1. The DM loads a folder and plays it', async () => {
    await player.getByRole('button', { name: 'Open the player' }).click();
    await player.getByRole('button', { name: 'Music and sound settings' }).click();
    await open()
      .getByLabel(/Add a folder/)
      .setInputFiles(music);
    await expect(open().getByRole('button', { name: /Battle 2 tracks/ })).toBeVisible();
    await open()
      .getByRole('button', { name: /Tavern 1 track/ })
      .click();
    await open().getByText('Star as a scene').click();
    await open().getByLabel('Scene name').fill('The Rusty Anchor');
    await open().getByLabel('Offer it on this map').selectOption({ label: 'Harbour' });
    await open().getByLabel('Region').selectOption({ label: 'Docks' });
    await expect(open().getByText('1 track, for Docks, Harbour')).toBeVisible();
    await expect(open().getByRole('list', { name: 'Tracks in Tavern' })).toContainText('1:00');
    await open().getByRole('button', { name: 'Play Battle' }).click();
    await expect(player).toContainText('1 Drums');
    await page.keyboard.press('Escape');
    await page
      .locator('audio[data-deck]')
      .evaluateAll(all => all.forEach(x => ((x as HTMLElement).dataset.mark = 'same')));
  });

  await test.step('2. Moving between maps and notes never restarts it', async () => {
    let before = 0;
    const stillPlaying = async (where: string) => {
      const now = await decks(page);
      expect(
        now.map(d => d.mark),
        where,
      ).toEqual(['same', 'same']);
      const on = now.filter(d => d.playing);
      expect(on, where).toHaveLength(1);
      expect(on[0].at, where).toBeGreaterThan(before);
      before = on[0].at;
    };
    await stillPlaying('on the hub');
    await page
      .getByRole('link', { name: /Harbour/ })
      .first()
      .click();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await stillPlaying('on a map');
    await page.goBack();
    await page
      .getByRole('link', { name: /Cellars/ })
      .first()
      .click();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await stillPlaying('on another map');
    await page.goBack();
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.waitForURL('**/notes**');
    await stillPlaying('in the notes');
  });

  await test.step('3. A group entering the docks offers the scene, which crosses in when the DM says so', async () => {
    await page.getByRole('tab', { name: 'Maps' }).click();
    await page
      .getByRole('link', { name: /Harbour/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await page.getByRole('button', { name: '+ New group' }).click();
    await page.getByRole('button', { name: /Bring .* here/ }).click();
    const offer = page.getByRole('status', { name: 'Notifications' });
    await expect(offer).toContainText('“The Rusty Anchor”');
    expect((await decks(page)).filter(d => d.playing)).toHaveLength(1);
    await offer.getByRole('button', { name: 'Play scene' }).click();
    await expect(player).toContainText('The Rusty Anchor');
    // both decks sound during the crossfade (4 seconds), and one is left after it
    expect((await decks(page)).filter(d => d.playing)).toHaveLength(2);
    await expect.poll(async () => (await decks(page)).filter(d => d.playing).length, { timeout: 8000 }).toBe(1);
    expect((await decks(page)).map(d => d.mark)).toEqual(['same', 'same']);
  });

  await test.step('4. The table sees the title once the DM shares it, and only the title', async () => {
    await a.page.goto(`/campaigns/${campaignId}`);
    await expect(a.page.getByText('Connected')).toBeVisible({ timeout: 15_000 });
    await expect(a.page.getByText('Jig')).toHaveCount(0);
    await player.getByRole('button', { name: 'Music and sound settings' }).click();
    await open().getByRole('tab', { name: 'Settings' }).click();
    await open().getByText('Share now playing').click();
    await expect(a.page.getByRole('region', { name: 'Sound', exact: true })).toContainText('Jig');
    expect(await a.page.locator('audio[src]').count()).toBe(0);
  });

  await test.step('5. A reveal makes a sound, and none while task sounds are muted', async () => {
    const reveal = async () =>
      expect((await rpc(await dm.token(), 'reveal_in_web', { p_kind: 'entity', p_id: npc })).status).toBe(200);
    const before = await soundsMade(page);
    await reveal();
    await expect.poll(() => soundsMade(page)).toBeGreaterThan(before);

    await open().getByText('Mute task sounds').click();
    const other = await insert(await dm.token(), 'entities', {
      campaign_id: campaignId,
      type: 'npc',
      name: 'Orla',
      visible_to_players: false,
    });
    npc = other.id as string;
    const muted = await soundsMade(page);
    await reveal();
    await page.waitForTimeout(1500);
    expect(await soundsMade(page)).toBe(muted);
    await open().getByText('Mute task sounds').click();
  });

  await test.step('6. After a reload the library is there, and says the folder must be picked again', async () => {
    await page.reload();
    await player.getByRole('button', { name: 'Music and sound settings' }).click();
    await expect(open().getByText('Pick the folder “Music” again to play this.')).toHaveCount(2);
    await open()
      .getByLabel(/Add a folder/)
      .setInputFiles(music);
    await open().getByRole('button', { name: 'Play The Rusty Anchor' }).click();
    await expect(player).toContainText('Jig');
  });

  await test.step('7. A dice roll makes a sound too', async () => {
    await open().getByRole('tab', { name: 'Settings' }).click();
    // chosen outright, so it also holds outside the campaign, where nobody is the DM
    await open().getByText('Play task sounds').click();
    await open().getByText('Play task sounds').click();
    await page.goto('/dev/odds');
    await page.getByRole('button', { name: 'Show the odds' }).click();
    const before = await soundsMade(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Roll' }).click();
    await expect.poll(() => soundsMade(page)).toBeGreaterThan(before);
  });

  await test.step('8. No request or message carried audio: the decks only read local blobs', async () => {
    expect(media.length).toBeGreaterThan(0);
    expect(media.filter(url => !url.startsWith('blob:'))).toEqual([]);
    expect(carriers).toEqual([]);
    expect(sent).toBeGreaterThan(20);
    console.log(`  audio: ${media.length} local blob reads; 0 of ${sent} outgoing requests and messages carried audio`);
  });
  rmSync(music, { recursive: true });
});
