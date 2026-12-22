// P5-11: the parts of @3d-dice/dice-box-threejs (MIT) the app uses. The package ships no types.
declare module '@3d-dice/dice-box-threejs' {
  export interface DiceBoxColorset {
    name: string;
    foreground: string;
    background: string;
    outline: string;
    texture: string;
    material: 'none' | 'metal' | 'wood' | 'glass' | 'plastic';
  }

  export interface DiceBoxConfig {
    assetPath?: string;
    framerate?: number;
    sounds?: boolean;
    shadows?: boolean;
    theme_surface?: string;
    theme_customColorset?: DiceBoxColorset | null;
    theme_material?: DiceBoxColorset['material'];
    gravity_multiplier?: number;
    light_intensity?: number;
    baseScale?: number;
    strength?: number;
    iterationLimit?: number;
  }

  export interface DiceBoxResult {
    notation: string;
    sets: { num: number; type: string; sides: number; rolls: { value: number; reason: string }[]; total: number }[];
    total: number;
  }

  export default class DiceBox {
    constructor(containerSelector: string, config?: DiceBoxConfig);
    initialize(): Promise<void>;
    /** "2d20@17,4" rolls two d20 that land on 17 and 4. */
    roll(notation: string): Promise<DiceBoxResult>;
    clearDice(): void;
  }
}
