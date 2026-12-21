// P5-6: moments of a combat that something else may want to mark, a sound above all (the audio ticket listens here).
// The screen raises them; nothing in the combat depends on anyone listening.

export type CombatCue =
  /** The combatant whose turn just began belongs to this person. */
  { type: 'your_turn'; combatId: string; combatantId: string; name: string };

type Listener = (cue: CombatCue) => void;

const listeners = new Set<Listener>();

/** Listens for every cue. Returns the function that stops. */
export function onCombatCue(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tells every listener; one that throws does not stop the others. */
export function emitCombatCue(cue: CombatCue): void {
  for (const listener of [...listeners]) {
    try {
      listener(cue);
    } catch {
      // a sound that fails to play is no reason to break the turn
    }
  }
}
