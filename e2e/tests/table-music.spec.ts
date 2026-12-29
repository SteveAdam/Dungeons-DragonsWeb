// Shared table music: a DM shares a YouTube link; a player chooses to listen and follows the DM's play, pause and stop.
// YouTube itself is never reached: its IFrame API script is answered with a stand-in player that records what the app
// told it, so the test is about the app's sync and not YouTube's availability.
import { expect, test, type Page } from '@playwright/test';
import { createCampaignWithPlayers, person } from './helpers';

// made-up, shaped like a YouTube video id
const VIDEO = 'abcDEF12_-3';

/** The stand-in: a player whose clock runs while it plays. window.__yt is the last one made. */
const FAKE_API = `
(() => {
  class Player {
    constructor(element, options) {
      this.options = options; this.state = -1; this.base = 0; this.since = 0; this.video = null; this.calls = [];
      const box = document.createElement('div');
      box.dataset.testid = 'fake-youtube'; box.style.width = '100%'; box.style.height = '100%';
      element.replaceWith(box);
      window.__yt = this;
      setTimeout(() => options.events.onReady({ target: this }), 0);
    }
    emit(state) { this.state = state; this.options.events.onStateChange?.({ data: state, target: this }); }
    getCurrentTime() { return this.state === 1 ? this.base + (Date.now() - this.since) / 1000 : this.base; }
    getPlayerState() { return this.state; }
    getPlaylistIndex() { return 0; }
    loadVideoById(o) { this.calls.push('load'); this.video = o.videoId; this.base = o.startSeconds || 0; this.since = Date.now(); this.emit(1); }
    cueVideoById(o) { this.calls.push('cue'); this.video = o.videoId; this.base = o.startSeconds || 0; this.emit(5); }
    playVideo() { this.calls.push('play'); this.since = Date.now(); this.emit(1); }
    pauseVideo() { this.calls.push('pause'); this.base = this.getCurrentTime(); this.emit(2); }
    seekTo(s) { this.calls.push('seek'); this.base = s; this.since = Date.now(); }
    setVolume() {} mute() {} unMute() {}
    destroy() { this.calls.push('destroy'); }
  }
  window.YT = { Player };
  window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
})();
`;

async function fakeYouTube(page: Page) {
  await page.route('https://www.youtube.com/**', route =>
    route.request().url() === 'https://www.youtube.com/iframe_api'
      ? route.fulfill({ contentType: 'text/javascript', body: FAKE_API })
      : route.abort(),
  );
}

const fake = (page: Page) =>
  page.evaluate(() => {
    const yt = (window as unknown as { __yt?: { video: string; state: number; calls: string[] } }).__yt;
    return yt ? { video: yt.video, state: yt.state, calls: yt.calls } : null;
  });

test('Table music: the DM shares a YouTube link and a player who listens follows it', async ({ browser }) => {
  const dm = await person(browser, 'dm-tm');
  const player = await person(browser, 'player-tm');
  await fakeYouTube(dm.page);
  await fakeYouTube(player.page);
  const campaignId = await createCampaignWithPlayers(dm, [player]);
  await dm.page.goto(`/campaigns/${campaignId}`);
  await player.page.goto(`/campaigns/${campaignId}`);
  const dmSound = dm.page.getByRole('region', { name: 'Sound' });
  const playerSound = player.page.getByRole('region', { name: 'Sound' });

  await test.step('Nothing is loaded from YouTube before anyone listens', async () => {
    await expect(dm.page.getByText('Connected')).toBeVisible();
    expect(await fake(player.page)).toBeNull();
  });

  await test.step('The DM shares a video', async () => {
    await dmSound.getByRole('button', { name: 'Open the player' }).click();
    await dmSound.getByRole('button', { name: 'Share YouTube music' }).click();
    await dmSound.getByLabel('YouTube link').fill(`https://www.youtube.com/watch?v=${VIDEO}`);
    await dmSound.getByLabel('Name for the table (optional)').fill('Tavern');
    await dmSound.getByRole('button', { name: 'Play for the table' }).click();
    await expect.poll(() => fake(dm.page)).toMatchObject({ video: VIDEO, state: 1 });
  });

  await test.step('The player is asked, and only then plays it, in a player at least 200 by 200', async () => {
    await expect(playerSound.getByText('The DM is playing Tavern for the table')).toBeVisible();
    expect(await fake(player.page)).toBeNull();
    await playerSound.getByRole('button', { name: 'Listen' }).click();
    await expect.poll(() => fake(player.page)).toMatchObject({ video: VIDEO, state: 1 });
    const box = await playerSound.getByTestId('youtube-player').boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(200);
    expect(box?.height).toBeGreaterThanOrEqual(200);
  });

  await test.step('The DM pauses on their player, and the player’s pauses too', async () => {
    await dm.page.evaluate(() => (window as unknown as { __yt: { pauseVideo(): void } }).__yt.pauseVideo());
    await expect.poll(() => fake(player.page).then(f => f?.state), { timeout: 10_000 }).toBe(2);
  });

  await test.step('The sound panel opens above the player, never over it', async () => {
    await playerSound.getByRole('button', { name: 'Open the player' }).click();
    await playerSound.getByRole('button', { name: 'Sound settings' }).click();
    const panel = await player.page.getByRole('complementary', { name: 'Sound', exact: true }).boundingBox();
    const video = await playerSound.getByTestId('youtube-player').boundingBox();
    expect(panel!.y + panel!.height).toBeLessThanOrEqual(video!.y);
    await player.page.getByRole('button', { name: 'Close the sound panel' }).click();
  });

  await test.step('The DM stops it for everyone', async () => {
    await dmSound.getByRole('button', { name: 'Stop the music for everyone' }).click();
    await expect(playerSound.getByTestId('youtube-player')).toHaveCount(0);
    await expect(playerSound.getByRole('button', { name: 'Listen' })).toHaveCount(0);
    expect((await fake(player.page))?.calls).toContain('destroy');
  });
});
