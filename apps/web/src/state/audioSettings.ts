// P4-9: how loud things are and which sounds play, saved in this browser for each person who signs in on it.
import { z } from 'zod';
import { create } from 'zustand';
import { MAX_CROSSFADE_SECONDS } from '../lib/audio/crossfade';
import type { Mix } from '../lib/audio/engine';
import { TASK_SOUNDS } from '../lib/audio/taskSounds';

const level = z.number().min(0).max(1);

export const audioSettingsSchema = z.object({
  volume: z
    .object({
      master: level.catch(0.8),
      music: level.catch(0.8),
      ambience: level.catch(0.6),
      effects: level.catch(0.6),
    })
    .default({}),
  muted: z
    .object({
      master: z.boolean().catch(false),
      music: z.boolean().catch(false),
      ambience: z.boolean().catch(false),
      effects: z.boolean().catch(false),
    })
    .default({}),
  crossfade: z.number().min(0).max(MAX_CROSSFADE_SECONDS).catch(4),
  /** null until the person chooses: then on for a DM and off for a player. */
  taskSounds: z.boolean().nullable().catch(null),
  /** Single task sounds the person has switched off. */
  silenced: z.array(z.enum(TASK_SOUNDS)).catch([]),
  shareNowPlaying: z.boolean().catch(false),
  minimised: z.boolean().catch(true),
});
export type AudioSettings = z.infer<typeof audioSettingsSchema>;

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = audioSettingsSchema.parse({});
export const audioSettingsKey = (userId: string) => `dm-manager:audio:${userId}`;

/** The saved settings. Anything missing or damaged falls back to its default. */
export function readAudioSettings(userId: string): AudioSettings {
  try {
    const parsed = audioSettingsSchema.safeParse(JSON.parse(localStorage.getItem(audioSettingsKey(userId)) ?? '{}'));
    return parsed.success ? parsed.data : DEFAULT_AUDIO_SETTINGS;
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

interface AudioSettingsState extends AudioSettings {
  userId: string | null;
  /** Whether this person runs the campaign they have open; it decides what an unset taskSounds means. */
  isDm: boolean;
  setIsDm: (isDm: boolean) => void;
  loadFor: (userId: string | null) => void;
  change: (changes: Partial<AudioSettings>) => void;
  setVolume: (stage: keyof Mix, volume: number) => void;
  setMuted: (stage: keyof Mix, muted: boolean) => void;
}

export const useAudioSettings = create<AudioSettingsState>()((set, get) => ({
  ...DEFAULT_AUDIO_SETTINGS,
  userId: null,
  isDm: false,
  setIsDm: isDm => set({ isDm }),
  loadFor: userId => set({ ...(userId ? readAudioSettings(userId) : DEFAULT_AUDIO_SETTINGS), userId }),
  change: changes => {
    set(changes);
    const { userId } = get();
    if (!userId) return;
    try {
      // parsing leaves out the functions and the user id
      localStorage.setItem(audioSettingsKey(userId), JSON.stringify(audioSettingsSchema.parse(get())));
    } catch {
      // storage full or blocked: the settings still hold until the page closes
    }
  },
  setVolume: (stage, volume) => get().change({ volume: { ...get().volume, [stage]: volume } }),
  setMuted: (stage, muted) => get().change({ muted: { ...get().muted, [stage]: muted } }),
}));

/** Off for a player until they ask for them, on for a DM until they do not. */
export const taskSoundsOn = (s: Pick<AudioSettingsState, 'taskSounds' | 'isDm'>) => s.taskSounds ?? s.isDm;

/** Volumes as gains. Hearing is roughly logarithmic, so the square of the slider sounds even along its length. */
export function mixOf({ volume, muted }: Pick<AudioSettings, 'volume' | 'muted'>): Mix {
  const gain = (stage: keyof Mix) => (muted[stage] ? 0 : volume[stage] ** 2);
  return { master: gain('master'), music: gain('music'), ambience: gain('ambience'), effects: gain('effects') };
}
