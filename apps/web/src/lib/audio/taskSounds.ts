// P4-9 (AUD-5): which sound an app event makes, and how each sound is built. Every sound is made here from tones and
// filtered noise; the app ships no recordings.
import type { RealtimeEvent } from '../realtime';

export const TASK_SOUNDS = ['dice', 'crit', 'reveal', 'turn', 'levelUp', 'pause', 'handout', 'message'] as const;
export type TaskSound = (typeof TASK_SOUNDS)[number];

export const TASK_SOUND_NAMES: Record<TaskSound, string> = {
  dice: 'Dice roll',
  crit: 'Critical hit',
  reveal: 'Reveal',
  turn: 'Turn start',
  levelUp: 'Level up',
  pause: 'Pause requested',
  handout: 'Handout shown',
  message: 'Message received',
};

/** Something that happened in this browser, or a live event from the table (`mine`: this person caused it). */
export type AppEvent =
  { type: 'roll'; crit: boolean } | { type: 'level_up' } | { type: 'live'; event: RealtimeEvent; mine: boolean };

/** The sound for an event, or null for the ones that stay quiet. */
export function soundFor(happened: AppEvent): TaskSound | null {
  if (happened.type === 'roll') return happened.crit ? 'crit' : 'dice';
  if (happened.type === 'level_up') return 'levelUp';
  const { event, mine } = happened;
  switch (event.type) {
    case 'reveal':
      return 'reveal';
    case 'fog_stroke':
      // lifting the whole fog is a reveal; a sound for each brush stroke would be noise
      return event.payload.kind !== 'partial' && event.payload.mode === 'reveal_all' ? 'reveal' : null;
    case 'turn':
      return 'turn';
    case 'pause':
      return event.payload.state === 'requested' ? 'pause' : null;
    case 'handout':
      return 'handout';
    case 'message':
      return mine ? null : 'message';
    default:
      return null;
  }
}

export type Voice = {
  /** Seconds after the sound begins, and how long this part lasts. */
  at: number;
  length: number;
  /** The loudest it gets, 0 to 1. */
  peak: number;
} & (
  | { kind: 'tone'; wave: 'sine' | 'triangle'; from: number; to?: number }
  /** Noise around one pitch, for knocks and paper. */
  | { kind: 'noise'; centre: number }
);

const tone = (at: number, length: number, from: number, peak = 0.3, wave: 'sine' | 'triangle' = 'triangle'): Voice => ({
  kind: 'tone',
  at,
  length,
  from,
  peak,
  wave,
});
const knock = (at: number, centre: number, peak: number): Voice => ({ kind: 'noise', at, length: 0.05, centre, peak });

export const RECIPES: Record<TaskSound, Voice[]> = {
  // a die clattering to rest: knocks that come quicker and quieter
  dice: [
    knock(0, 1800, 0.8),
    knock(0.09, 2300, 0.6),
    knock(0.16, 1600, 0.5),
    knock(0.22, 2100, 0.35),
    knock(0.27, 1900, 0.2),
  ],
  // a blow, then a bright fifth
  crit: [
    { kind: 'tone', wave: 'sine', at: 0, length: 0.25, from: 160, to: 55, peak: 0.7 },
    knock(0, 900, 0.7),
    tone(0.1, 0.5, 587.33),
    tone(0.1, 0.6, 880, 0.25),
  ],
  reveal: [tone(0, 0.5, 523.25, 0.2, 'sine'), tone(0.1, 0.5, 659.25, 0.2, 'sine'), tone(0.2, 0.8, 987.77, 0.2, 'sine')],
  turn: [tone(0, 0.18, 392), tone(0.16, 0.4, 587.33)],
  levelUp: [tone(0, 0.2, 392), tone(0.14, 0.2, 493.88), tone(0.28, 0.2, 587.33), tone(0.42, 0.8, 783.99, 0.35)],
  // low and soft: somebody may be upset, so nothing startling
  pause: [tone(0, 0.5, 329.63, 0.3, 'sine'), tone(0.3, 0.7, 261.63, 0.3, 'sine')],
  handout: [{ kind: 'noise', at: 0, length: 0.3, centre: 3200, peak: 0.35 }, tone(0.22, 0.4, 698.46, 0.2, 'sine')],
  message: [tone(0, 0.12, 880, 0.2, 'sine'), tone(0.1, 0.25, 1174.66, 0.2, 'sine')],
};
