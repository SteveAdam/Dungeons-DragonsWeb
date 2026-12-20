// P4-9: the sound itself, on the Web Audio API. Two decks (each an <audio> element, so a long track streams from disk
// instead of being decoded whole) cross into each other; each deck runs through its category's gain, and every category
// through the master gain. The elements live in the app shell, so nothing restarts when the screen changes.
import { fadeCurve, fadeGain, type Fade } from './crossfade';
import type { PlaylistKind } from './playlist';
import { RECIPES, type TaskSound, type Voice } from './taskSounds';

export const CATEGORIES = ['music', 'ambience', 'effects'] as const;
export type AudioCategory = (typeof CATEGORIES)[number];

/** The gain of each stage, 0 to 1, already counting mutes. */
export type Mix = Record<AudioCategory | 'master', number>;

export interface EngineEvents {
  /** The track being heard has moved on, in seconds. */
  onProgress: (position: number, length: number) => void;
  /** The track being heard ended (or broke off) by itself. */
  onEnded: () => void;
}

interface Deck {
  element: HTMLAudioElement;
  gain: GainNode | null;
  fade: Fade;
  url: string | null;
}

interface Stages {
  context: AudioContext;
  master: GainNode;
  categories: Record<AudioCategory, GainNode>;
}

/** Nothing went wrong: another track was chosen, or play was stopped, while this one was loading. */
export class Superseded extends Error {}

const SILENT: Fade = { from: 0, to: 0, start: 0, length: 0 };
const SAME_SOUND_GAP_MS = 250;

export class AudioEngine {
  readonly elements: readonly HTMLAudioElement[];
  private readonly decks: readonly [Deck, Deck];
  private readonly createContext: () => AudioContext;
  private events: EngineEvents = { onProgress: () => {}, onEnded: () => {} };
  private stages: Stages | null = null;
  private active = 0;
  private request = 0;
  private fadeTimer: ReturnType<typeof setTimeout> | undefined;
  private mix: Mix = { master: 1, music: 1, ambience: 1, effects: 1 };
  private noise: AudioBuffer | null = null;
  private readonly lastPlayed = new Map<TaskSound, number>();

  constructor(createContext: () => AudioContext = () => new AudioContext()) {
    this.createContext = createContext;
    const deck = (index: number): Deck => {
      const element = document.createElement('audio');
      element.preload = 'auto';
      element.dataset.deck = String(index + 1);
      const heard = () => index === this.active && this.decks[index].url !== null;
      element.addEventListener('timeupdate', () => {
        if (heard()) this.events.onProgress(element.currentTime, element.duration);
      });
      element.addEventListener('ended', () => {
        if (heard()) this.events.onEnded();
      });
      // a file that breaks off halfway; one that cannot start at all is reported by play()
      element.addEventListener('error', () => {
        if (heard()) this.events.onEnded();
      });
      return { element, gain: null, fade: SILENT, url: null };
    };
    this.decks = [deck(0), deck(1)];
    this.elements = this.decks.map(d => d.element);
  }

  listen(events: EngineEvents): void {
    this.events = events;
  }

  /** The audio clock and gains. Made at the first sound, because browsers only allow sound after a click or a key. */
  private open(): Stages {
    if (this.stages) return this.stages;
    const context = this.createContext();
    const master = context.createGain();
    master.gain.value = this.mix.master;
    master.connect(context.destination);
    const category = (name: AudioCategory) => {
      const gain = context.createGain();
      gain.gain.value = this.mix[name];
      gain.connect(master);
      return gain;
    };
    this.stages = {
      context,
      master,
      categories: { music: category('music'), ambience: category('ambience'), effects: category('effects') },
    };
    for (const deck of this.decks) {
      deck.gain = context.createGain();
      deck.gain.gain.value = 0;
      context.createMediaElementSource(deck.element).connect(deck.gain);
    }
    return this.stages;
  }

  setMix(mix: Mix): void {
    this.mix = mix;
    if (!this.stages) return;
    const { context, master, categories } = this.stages;
    // a short glide, so that moving a slider does not crackle
    master.gain.setTargetAtTime(mix.master, context.currentTime, 0.02);
    for (const name of CATEGORIES) categories[name].gain.setTargetAtTime(mix[name], context.currentTime, 0.02);
  }

  /** Starts a track on the idle deck and fades the other one out. Rejects if the file cannot be played. */
  async play(file: Blob, category: PlaylistKind, fadeSeconds: number): Promise<void> {
    const { context, categories } = this.open();
    const mine = ++this.request;
    void context.resume();

    const incoming = this.decks[1 - this.active];
    // it may still be fading out from an earlier crossfade: that one is cut short
    clearTimeout(this.fadeTimer);
    this.silence(incoming);
    incoming.gain!.disconnect();
    incoming.gain!.connect(categories[category]);
    incoming.url = URL.createObjectURL(file);
    incoming.element.src = incoming.url;
    try {
      await incoming.element.play();
    } catch (error) {
      if (mine !== this.request) throw new Superseded();
      this.silence(incoming);
      throw error;
    }
    if (mine !== this.request) throw new Superseded();

    const outgoing = this.decks[this.active];
    const length = outgoing.url && !outgoing.element.paused && !outgoing.element.ended ? fadeSeconds : 0;
    this.active = 1 - this.active;
    this.ramp(incoming, 1, length);
    if (length > 0) {
      this.ramp(outgoing, 0, length);
      this.fadeTimer = setTimeout(() => this.silence(outgoing), length * 1000);
    } else this.silence(outgoing);
  }

  /** A crossfade in progress ends at once, so only the incoming track is left to resume. */
  pause(): void {
    clearTimeout(this.fadeTimer);
    this.request++;
    this.silence(this.decks[1 - this.active]);
    const deck = this.decks[this.active];
    if (deck.url) this.ramp(deck, 1, 0);
    deck.element.pause();
  }

  async resume(): Promise<void> {
    const deck = this.decks[this.active];
    if (!deck.url) return;
    void this.open().context.resume();
    await deck.element.play();
  }

  stop(): void {
    this.request++;
    clearTimeout(this.fadeTimer);
    this.decks.forEach(deck => this.silence(deck));
  }

  /** Plays one task sound through the effects gain. Returns false when it stayed quiet. */
  playSound(sound: TaskSound): boolean {
    if (this.mix.master === 0 || this.mix.effects === 0) return false;
    // nothing has been clicked yet, so the browser would hold the sound back and let it go off later, out of nowhere
    if (navigator.userActivation?.hasBeenActive === false) return false;
    const now = Date.now();
    if (now - (this.lastPlayed.get(sound) ?? -Infinity) < SAME_SOUND_GAP_MS) return false;
    this.lastPlayed.set(sound, now);
    const { context, categories } = this.open();
    void context.resume();
    for (const voice of RECIPES[sound]) this.voice(context, categories.effects, voice);
    return true;
  }

  private voice(context: AudioContext, out: AudioNode, voice: Voice) {
    const start = context.currentTime + 0.01 + voice.at;
    const end = start + voice.length;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(voice.peak, start + Math.min(0.015, voice.length / 4));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.connect(out);
    if (voice.kind === 'tone') {
      const oscillator = context.createOscillator();
      oscillator.type = voice.wave;
      oscillator.frequency.setValueAtTime(voice.from, start);
      if (voice.to) oscillator.frequency.exponentialRampToValueAtTime(voice.to, end);
      oscillator.connect(envelope);
      oscillator.start(start);
      oscillator.stop(end);
      return;
    }
    const source = context.createBufferSource();
    source.buffer = this.noise ??= whiteNoise(context);
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = voice.centre;
    band.Q.value = 2;
    source.connect(band);
    band.connect(envelope);
    source.start(start);
    source.stop(end);
  }

  private ramp(deck: Deck, to: number, length: number) {
    if (!deck.gain || !this.stages) return;
    const now = this.stages.context.currentTime;
    const from = fadeGain(deck.fade, now);
    const param = deck.gain.gain;
    param.cancelScheduledValues(now);
    if (length > 0) param.setValueCurveAtTime(fadeCurve(from, to), now, length);
    else param.setValueAtTime(to, now);
    deck.fade = { from, to, start: now, length };
  }

  private silence(deck: Deck) {
    if (!deck.url) return;
    deck.element.pause();
    this.ramp(deck, 0, 0);
    URL.revokeObjectURL(deck.url);
    deck.url = null;
    deck.element.removeAttribute('src');
    deck.element.load();
  }
}

function whiteNoise(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate / 2), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
