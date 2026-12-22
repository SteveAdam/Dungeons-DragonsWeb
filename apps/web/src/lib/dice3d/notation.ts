// P5-11: the dice library's notation for a roll whose faces are already known. The server rolls; the animation only
// shows those values: "2d20@17,4" makes two d20 land on 17 and 4.

/** No more dice than this in one animation (phones). */
export const MAX_DICE = 4;

/**
 * The notation that lands on exactly these values, or null when there is nothing safe to show: no dice, too many, or
 * a value that is not a face of the die.
 */
export function forcedNotation(values: readonly number[], sides = 20): string | null {
  if (values.length === 0 || values.length > MAX_DICE) return null;
  if (!values.every(v => Number.isInteger(v) && v >= 1 && v <= sides)) return null;
  return `${values.length}d${sides}@${values.join(',')}`;
}
