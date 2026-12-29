import { afterEach, describe, expect, it } from 'vitest';
import { loadYouTubeApi, resetYouTubeApi, type YTNamespace } from './youtubeApi';

const scripts = () => [...document.head.querySelectorAll('script')].filter(s => s.src.includes('youtube.com'));

afterEach(() => {
  for (const s of scripts()) s.remove();
  delete window.YT;
  delete window.onYouTubeIframeAPIReady;
  resetYouTubeApi();
});

describe('loadYouTubeApi', () => {
  it('adds YouTube’s script once and resolves when it is ready', async () => {
    const first = loadYouTubeApi();
    const second = loadYouTubeApi();
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]?.src).toBe('https://www.youtube.com/iframe_api');
    const yt = { Player: class {} } as unknown as YTNamespace;
    window.YT = yt;
    window.onYouTubeIframeAPIReady?.();
    await expect(first).resolves.toBe(yt);
    await expect(second).resolves.toBe(yt);
  });

  it('uses the player already loaded', async () => {
    const yt = { Player: class {} } as unknown as YTNamespace;
    window.YT = yt;
    await expect(loadYouTubeApi()).resolves.toBe(yt);
    expect(scripts()).toHaveLength(0);
  });

  it('may be tried again when YouTube cannot be reached', async () => {
    const first = loadYouTubeApi();
    scripts()[0]?.dispatchEvent(new Event('error'));
    await expect(first).rejects.toThrow('could not be reached');
    expect(scripts()).toHaveLength(0);
    void loadYouTubeApi().catch(() => {});
    expect(scripts()).toHaveLength(1);
  });
});
