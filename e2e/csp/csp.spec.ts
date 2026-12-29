// P7-1: every main screen works under the enforced Content Security Policy, with nothing blocked. A DM and a player go
// through sign-in, the campaign, a map with a stored image, live updates, a 3D dice roll and the DM's own music; every
// violation the browser raises on the way is collected, and the test fails if there is one.
//   cd e2e && pnpm exec playwright test -c playwright.csp.config.ts
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCampaignWithPlayers, createCharacter, insert, person, stack, tone, type Person } from '../tests/helpers';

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

interface Watch {
  violations: string[];
  sockets: string[];
}

/** Collects every CSP violation on the page (the DOM event and the console line), and the websockets it opens. */
async function watch(p: Person): Promise<Watch> {
  const w: Watch = { violations: [], sockets: [] };
  await p.page.exposeFunction('__cspViolation', (v: string) => w.violations.push(v));
  await p.page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => {
      (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(
        `${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} (${e.sourceFile}:${e.lineNumber})`,
      );
    });
  });
  p.page.on('console', m => {
    if (/Content Security Policy/i.test(m.text())) w.violations.push(`console: ${m.text()}`);
  });
  p.page.on('websocket', ws => w.sockets.push(ws.url()));
  return w;
}

const imageLoaded = (page: Page) =>
  page
    .locator('img.leaflet-image-layer')
    .first()
    .evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0);

test('P7-1: the main screens run under the enforced CSP with no violations', async ({ browser }, testInfo) => {
  const dm = await person(browser, 'dm-csp');
  const a = await person(browser, 'player-csp');
  const dmWatch = await watch(dm);
  const aWatch = await watch(a);
  let campaignId = '';
  let map = '';
  let brannoc = '';

  await test.step('1. The sign-in page carries the enforced policy and the other headers', async () => {
    const r = await dm.page.goto('/login');
    const h = r!.headers();
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy']).toContain(`connect-src 'self' ${stack.url}`);
    expect(h['content-security-policy-report-only']).toBeUndefined();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy']).toContain('camera=(), microphone=(), geolocation=()');
    expect(h['strict-transport-security']).toContain('max-age=');
    await expect(dm.page.getByRole('button', { name: /Create an account/ })).toBeVisible();
  });

  await test.step('2. Sign-up, a campaign, a player joining, and a character made in the wizard', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    brannoc = await createCharacter(a, campaignId, { name: 'Brannoc', ...FIGHTER });
  });

  await test.step('3. A map with a stored image, seen by both, over a live connection', async () => {
    const token = await dm.token();
    const image = `${campaignId}/csp.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    map = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'Greywater',
        image_path: image,
        width: 2000,
        height: 1400,
        visible_to_players: true,
      })
    ).id as string;
    for (const p of [dm, a]) {
      await p.page.goto(`/campaigns/${campaignId}/maps/${map}`);
      await expect(p.page.locator('.leaflet-container')).toBeVisible();
      await expect.poll(() => imageLoaded(p.page), { timeout: 30_000 }).toBe(true);
    }
    const ws = stack.url.replace(/^http/, 'ws');
    expect(dmWatch.sockets.some(s => s.startsWith(`${ws}/realtime/`))).toBe(true);
    expect(aWatch.sockets.some(s => s.startsWith(`${ws}/realtime/`))).toBe(true);
  });

  await test.step('4. The DM’s other screens', async () => {
    for (const path of ['', '/notes', '/graph', '/library', '/combats', '/settings']) {
      await dm.page.goto(`/campaigns/${campaignId}${path}`);
      await expect(dm.page.locator('main, [role=main]').first()).toBeVisible();
      await dm.page.waitForLoadState('networkidle');
    }
  });

  await test.step('5. The DM plays music from their own computer', async () => {
    const page = dm.page;
    const music = testInfo.outputPath('Music');
    mkdirSync(join(music, 'Battle'), { recursive: true });
    writeFileSync(join(music, 'Battle', 'Drums.wav'), tone(20, 110));
    await page.addInitScript(() => {
      // the system folder picker cannot be used by a test; without it the app falls back to a file input
      delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
    });
    await page.goto(`/campaigns/${campaignId}/maps/${map}`);
    const player = page.getByRole('region', { name: 'Sound', exact: true });
    const open = page.getByRole('complementary', { name: 'Music and sound' });
    await player.getByRole('button', { name: 'Open the player' }).click();
    await player.getByRole('button', { name: 'Music and sound settings' }).click();
    await open.getByLabel(/Add a folder/).setInputFiles(music);
    await open.getByRole('button', { name: 'Play Battle' }).click();
    await expect(player).toContainText('Drums');
    await expect
      .poll(() =>
        page
          .locator('audio[data-deck]')
          .evaluateAll(all => (all as HTMLAudioElement[]).some(x => !x.paused && x.src.startsWith('blob:'))),
      )
      .toBe(true);
  });

  await test.step('5b. The DM shares YouTube music and a player listens: YouTube’s script and frame are allowed', async () => {
    // YouTube is not reached: its script is answered with one that frames a stand-in page, through the same policy
    const fakeApi = `window.YT = { Player: class {
      constructor(el, o) { const f = document.createElement('iframe'); f.src = 'https://www.youtube.com/embed/abcDEF12_-3?enablejsapi=1';
        f.width = '100%'; f.height = '100%'; el.replaceWith(f); this.o = o; setTimeout(() => o.events.onReady({ target: this }), 0); }
      getCurrentTime() { return 0; } getPlayerState() { return 1; } getPlaylistIndex() { return 0; }
      loadVideoById() {} cueVideoById() {} loadPlaylist() {} cuePlaylist() {} playVideo() {} pauseVideo() {} seekTo() {}
      setVolume() {} mute() {} unMute() {} destroy() {} } };
      window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;
    for (const p of [dm.page, a.page]) {
      await p.route('https://www.youtube.com/**', route =>
        route.request().url().endsWith('/iframe_api')
          ? route.fulfill({ contentType: 'text/javascript', body: fakeApi })
          : route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Stand-in</title><p>video</p>' }),
      );
    }
    await dm.page.getByRole('button', { name: 'Close the sound panel' }).click();
    const dmSound = dm.page.getByRole('region', { name: 'Sound', exact: true });
    await dmSound.getByRole('button', { name: 'Share YouTube music' }).click();
    await dmSound.getByLabel('YouTube link').fill('https://youtu.be/abcDEF12_-3');
    await dmSound.getByRole('button', { name: 'Play for the table' }).click();
    await expect(dmSound.locator('iframe[src^="https://www.youtube.com/embed/"]')).toBeVisible();
    await a.page.goto(`/campaigns/${campaignId}`);
    const aSound = a.page.getByRole('region', { name: 'Sound', exact: true });
    await aSound.getByRole('button', { name: 'Listen' }).click();
    await expect(aSound.locator('iframe[src^="https://www.youtube.com/embed/"]')).toBeVisible();
    await expect(aSound.frameLocator('iframe').getByText('video')).toBeVisible();
    await dmSound.getByRole('button', { name: 'Stop the music for everyone' }).click();
  });

  await test.step('6. A roll with 3D dice on', async () => {
    const page = a.page;
    await page.addInitScript(() => {
      localStorage.setItem(
        'dm-manager:display',
        JSON.stringify({ state: { reduceTexture: false, plainFont: false, dice3d: true }, version: 0 }),
      );
      // Headless Chromium paints this page in software, one frame every 150 to 800 ms, and the app rightly takes that
      // for a device too slow for 3D dice (lib/dice3d/capability.ts). What is tested here is that the real library
      // loads and draws under the policy, so frames are reported 60 a second; the library itself is not replaced.
      const raf = window.requestAnimationFrame.bind(window);
      const w = window as unknown as { framesSeen: number };
      let time = 0;
      w.framesSeen = 0;
      window.requestAnimationFrame = cb =>
        raf(() => {
          w.framesSeen++;
          cb((time += 1000 / 60));
        });
    });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 300));
    });
    const chunks: string[] = [];
    page.on('response', r => {
      if (/\/assets\/.*\.js$/.test(r.url())) chunks.push(r.url());
    });
    await page.goto(`/campaigns/${campaignId}/characters/${brannoc}`);
    await page.getByRole('button', { name: /^Athletics \+/ }).click();
    const popup = page.getByRole('dialog');
    await expect(popup).toBeVisible();
    // the popup times 12 frame gaps (13 animation frames, lib/dice3d/capability.ts) before it decides the device can
    // show 3D dice, and nothing on screen says when that is done; frames still come slowly here (only their timestamps
    // are steady) and nothing else on the sheet asks for frames, so 13 frames seen means the check is over
    const frames = () => page.evaluate(() => (window as unknown as { framesSeen: number }).framesSeen);
    await expect.poll(frames, { timeout: 60_000 }).toBeGreaterThanOrEqual(13);
    // the button waits for the server's odds (the roll function), which a freshly started local runtime is slow to give
    const roll = popup.getByRole('button', { name: 'Roll', exact: true });
    await expect(roll).toBeEnabled({ timeout: 60_000 });
    await roll.click();
    await expect(popup.getByRole('button', { name: 'Roll again' })).toBeVisible({ timeout: 60_000 });
    // the 3D path ran: the tray layer was made and the library's chunk was fetched; nothing was blocked on the way
    await expect(
      page.locator('#dice-tray'),
      `violations ${JSON.stringify(aWatch.violations)}; errors ${JSON.stringify(errors)}; popup ${await popup.innerText()}`,
    ).toBeAttached();
    expect(
      chunks.some(u => /dice-box/i.test(u)),
      chunks.join(' '),
    ).toBe(true);
  });

  await test.step('7. Nothing was blocked', async () => {
    expect(dmWatch.violations, 'the DM’s pages').toEqual([]);
    expect(aWatch.violations, 'the player’s pages').toEqual([]);
  });
});
