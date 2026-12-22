// P5-11: the 3D dice library, loaded only when someone rolls with 3D dice on. The dice take the parchment theme's
// colours from the CSS tokens (no images and no sounds are fetched). There is only ever one dice box: the library
// adds a window listener that it never removes, so a box is made once and kept.

/** What the tray needs from the library. */
export interface DiceEngine {
  /** Plays the throw; resolves when the dice have settled. */
  roll(notation: string): Promise<unknown>;
  clearDice(): void;
}

const token = (name: string, root: Element) => getComputedStyle(root).getPropertyValue(name).trim();

/** Loads the library and sets a dice box up in the element with this id. */
export async function loadEngine(containerId: string): Promise<DiceEngine> {
  const { default: DiceBox } = await import('@3d-dice/dice-box-threejs');
  const root = document.documentElement;
  const box = new DiceBox(`#${containerId}`, {
    sounds: false,
    shadows: false,
    // Heavy, gentle dice: measured in a browser, they come to rest well inside a second and the library calls them
    // settled after 1.1 to 1.8 s. The iteration limit stays at the library's default: a lower one stops the throw
    // before the dice rest, and then a die can show a face other than the one it was told to land on.
    gravity_multiplier: 4000,
    strength: 0.4,
    light_intensity: 0.9,
    theme_customColorset: {
      name: 'parchment',
      foreground: token('--paper', root),
      background: token('--desk', root),
      outline: token('--gold', root),
      texture: 'none',
      material: 'plastic',
    },
  });
  await box.initialize();
  return box;
}
