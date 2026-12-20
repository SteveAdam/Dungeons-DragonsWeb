// P4-9: the two decks, against a stand-in for the Web Audio API that records what each gain was told to do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, Superseded } from './engine';

class FakeParam {
  value = 1;
  curves: { from: number; to: number; length: number }[] = [];
  cancelScheduledValues() {}
  setValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number) {
    this.value = v;
  }
  exponentialRampToValueAtTime() {}
  setValueCurveAtTime(curve: Float32Array, _at: number, length: number) {
    this.curves.push({ from: curve[0], to: curve[curve.length - 1], length });
    this.value = curve[curve.length - 1];
  }
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  type = '';
  buffer: unknown = null;
  outputs: FakeNode[] = [];
  connect(to: FakeNode) {
    this.outputs.push(to);
    return to;
  }
  disconnect() {
    this.outputs = [];
  }
  start() {}
  stop() {}
}

function fakeContext() {
  const gains: FakeNode[] = [];
  const played: FakeNode[] = [];
  const context = {
    currentTime: 0,
    sampleRate: 8,
    destination: new FakeNode(),
    resume: async () => {},
    createGain: () => {
      const node = new FakeNode();
      gains.push(node);
      return node;
    },
    createMediaElementSource: () => new FakeNode(),
    createOscillator: () => {
      const node = new FakeNode();
      played.push(node);
      return node;
    },
    createBufferSource: () => {
      const node = new FakeNode();
      played.push(node);
      return node;
    },
    createBiquadFilter: () => new FakeNode(),
    createBuffer: () => ({ getChannelData: () => new Float32Array(4) }),
  };
  // the order AudioEngine.open() makes them in
  const named = () => ({
    master: gains[0],
    music: gains[1],
    ambience: gains[2],
    effects: gains[3],
    a: gains[4],
    b: gains[5],
  });
  return { context: context as unknown as AudioContext, clock: context, named, played };
}

const track = new Blob(['x']);

describe('AudioEngine', () => {
  let fake: ReturnType<typeof fakeContext>;
  let engine: AudioEngine;
  let urls = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: false, configurable: true });
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: true, configurable: true });
    });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => `blob:${++urls}`);
    URL.revokeObjectURL = vi.fn();
    fake = fakeContext();
    engine = new AudioEngine(() => fake.context);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('plays the first track at once, with nothing to fade from', async () => {
    await engine.play(track, 'music', 4);
    const { b, music } = fake.named();
    expect(b.gain).toMatchObject({ value: 1, curves: [] });
    expect(b.outputs).toEqual([music]);
  });

  it('crosses the decks, then lets go of the old track', async () => {
    await engine.play(track, 'music', 4);
    await engine.play(track, 'ambience', 4);
    const { a, b, ambience } = fake.named();
    expect(a.gain.curves).toEqual([{ from: 0, to: 1, length: 4 }]);
    expect(b.gain.curves).toEqual([{ from: 1, to: 0, length: 4 }]);
    expect(a.outputs).toEqual([ambience]);
    const old = engine.elements[1];
    expect(old.paused).toBe(false);
    vi.advanceTimersByTime(4000);
    expect(old.paused).toBe(true);
    expect(old.hasAttribute('src')).toBe(false);
  });

  it('fades out from where an interrupted fade had got to', async () => {
    await engine.play(track, 'music', 4);
    await engine.play(track, 'music', 4);
    fake.clock.currentTime = 2;
    await engine.play(track, 'music', 4);
    const { a } = fake.named();
    expect(a.gain.curves[1].from).toBeCloseTo(Math.SQRT1_2);
    expect(a.gain.curves[1].to).toBe(0);
  });

  it('cuts over with a fade of 0', async () => {
    await engine.play(track, 'music', 4);
    await engine.play(track, 'music', 0);
    const { a, b } = fake.named();
    expect([a.gain.value, b.gain.value]).toEqual([1, 0]);
    expect(engine.elements[1].paused).toBe(true);
  });

  it('keeps the track that is on when the next one will not play', async () => {
    await engine.play(track, 'music', 4);
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new Error('bad file'));
    await expect(engine.play(track, 'music', 4)).rejects.toThrow('bad file');
    expect(engine.elements[1].paused).toBe(false);
    expect(fake.named().b.gain.value).toBe(1);
  });

  it('drops a track that was still loading when play was paused', async () => {
    await engine.play(track, 'music', 4);
    const loading = engine.play(track, 'music', 4);
    engine.pause();
    await expect(loading).rejects.toThrow(Superseded);
    expect(engine.elements.map(e => e.paused)).toEqual([true, true]);
  });

  it('only reports the track being heard', async () => {
    const onEnded = vi.fn();
    engine.listen({ onEnded, onProgress: vi.fn() });
    await engine.play(track, 'music', 4);
    engine.elements[0].dispatchEvent(new Event('ended'));
    expect(onEnded).not.toHaveBeenCalled();
    engine.elements[1].dispatchEvent(new Event('ended'));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('sends every category through the master gain', async () => {
    await engine.play(track, 'music', 0);
    engine.setMix({ master: 0.5, music: 0, ambience: 0.2, effects: 1 });
    const { master, music, ambience, effects } = fake.named();
    expect([master, music, ambience, effects].map(n => n.gain.value)).toEqual([0.5, 0, 0.2, 1]);
    for (const node of [music, ambience, effects]) expect(node.outputs).toEqual([master]);
  });

  it('plays a task sound, and not while effects or everything is muted', () => {
    expect(engine.playSound('dice')).toBe(true);
    expect(fake.played.length).toBeGreaterThan(0);
    engine.setMix({ master: 1, music: 1, ambience: 1, effects: 0 });
    expect(engine.playSound('reveal')).toBe(false);
    engine.setMix({ master: 0, music: 1, ambience: 1, effects: 1 });
    expect(engine.playSound('reveal')).toBe(false);
  });

  it('does not pile the same sound up', () => {
    expect(engine.playSound('message')).toBe(true);
    expect(engine.playSound('message')).toBe(false);
    vi.advanceTimersByTime(300);
    expect(engine.playSound('message')).toBe(true);
  });
});
