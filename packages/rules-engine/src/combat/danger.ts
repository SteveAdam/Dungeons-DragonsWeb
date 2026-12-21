// P5-5: what an encounter is worth and how dangerous it looks (ENC-2, ENC-3).
//
// encounterXp and xpPerCharacter use the SRD's XP values, as the monsters carry them (stat block "XP" or
// XP_BY_CHALLENGE_RATING). dangerEstimate is this app's OWN heuristic, not a published difficulty table: it is
// guidance for the DM and says so.
//
// THE MODEL
// 1. Each combatant is reduced to four numbers: hit points, armour class, its best attack bonus, and the damage it
//    deals in a round if every attack hits (damagePerRound for a monster; a character's best attack).
// 2. The chance one attack hits is (21 + bonus - armour class) / 20, kept between 5% and 95% (a natural 1 always
//    misses and a natural 20 always hits). Critical hits are not counted.
// 3. The party focuses its attacks on one monster at a time. Against monster i its expected damage per round is the
//    sum over the party of damage × the chance to hit that monster's armour class, and monster i lasts
//    t_i = hit points / that damage rounds. Rounds for the party to win = the sum of every t_i.
// 4. The monsters spread their attacks over the party: each monster's expected damage per round uses its average
//    chance to hit the party's armour classes. Monsters that are still standing keep attacking, so while monster i is
//    being fought the party takes the damage of every monster not yet defeated. The party fights the monsters in the
//    order that keeps that damage lowest (highest damage per round of fighting first).
// 5. The ratio is the damage the party is expected to take before the last monster falls, divided by the party's hit
//    points: 0.3 means the fight costs about a third of the party's hit points. Rounds for the monsters to down the
//    party = the party's hit points / the monsters' full expected damage per round, for reference.
// 6. The verdict comes from the ratio: below 0.2 light, below 0.45 moderate, below 0.8 heavy, otherwise a deadly risk.
//
// Adding a monster never lowers the ratio: it adds its own fighting time and its own damage, and changes nothing
// about the others. Things the model leaves out, and that the DM weighs: spells and features (a character's damage
// is one weapon attack per turn, so martial characters with Extra Attack and spellcasters are underestimated),
// healing, resistances, terrain, surprise, and party members falling (their damage stops; the model keeps it).
import { averageDamage, damagePerRound, type MonsterDamageLike } from '../monsters';
import type { ComputedSheet } from '../sheet';

/** One combatant as the estimate sees it. */
export interface DangerStats {
  hp: number;
  ac: number;
  /** The best attack bonus; for a monster with only saving throw attacks, its save DC - 8. */
  attackBonus: number;
  /** Average damage in a round if every attack hits. */
  damagePerRound: number;
}

export type DangerBand = 'light' | 'moderate' | 'heavy' | 'deadly risk';

export interface DangerEstimate {
  /** The share of the party's hit points the fight is expected to cost (0.3 is about a third). */
  ratio: number;
  band: DangerBand;
  /** Rounds for the party to defeat every monster (Infinity when it cannot hurt them). */
  roundsToWin: number;
  /** Rounds for the monsters, at full strength, to bring the party to 0 hit points (Infinity when they cannot). */
  roundsToLose: number;
  /** The verdict in a sentence. */
  sentence: string;
  /** Always shown with the estimate. */
  disclaimer: string;
}

export const DANGER_DISCLAIMER =
  'Guidance only: a rough estimate from attack bonuses, armour class, average damage and hit points. It leaves out spells, features, terrain and tactics, and it is not a published difficulty rating.';

/** The verdict bands, by the ratio's upper limit (the last band has none). */
export const DANGER_BANDS: readonly { band: DangerBand; below: number }[] = [
  { band: 'light', below: 0.2 },
  { band: 'moderate', below: 0.45 },
  { band: 'heavy', below: 0.8 },
  { band: 'deadly risk', below: Infinity },
];

/** The total XP of a group of monsters, each with its XP value. */
export function encounterXp(monsters: readonly { xp: number }[]): number {
  return monsters.reduce((sum, m) => sum + Math.max(0, m.xp), 0);
}

/** Each character's share, rounded down; nothing for an empty party. */
export function xpPerCharacter(total: number, partySize: number): number {
  return partySize > 0 ? Math.floor(Math.max(0, total) / partySize) : 0;
}

/** The chance one attack hits: a natural 1 always misses and a natural 20 always hits. */
export function hitChance(attackBonus: number, armourClass: number): number {
  return Math.min(0.95, Math.max(0.05, (21 + attackBonus - armourClass) / 20));
}

/** A character for the estimate, from the computed sheet: its best usable attack, or an Unarmed Strike. */
export function characterDangerStats(sheet: ComputedSheet): DangerStats {
  const expected = (bonus: number, damage: number) => damage * hitChance(bonus, 13);
  let best: { bonus: number; damage: number } | null = null;
  for (const a of sheet.attacks) {
    if (!a.usable) continue;
    let damage: number;
    try {
      damage = averageDamage(a.damage);
    } catch {
      continue;
    }
    if (!best || expected(a.bonus, damage) > expected(best.bonus, best.damage)) best = { bonus: a.bonus, damage };
  }
  const str = sheet.abilities.str.modifier;
  const unarmed = { bonus: str + sheet.proficiencyBonus, damage: Math.max(1, 1 + str) };
  if (!best || expected(unarmed.bonus, unarmed.damage) > expected(best.bonus, best.damage)) best = unarmed;
  return {
    hp: Math.max(0, sheet.hp.current) + Math.max(0, sheet.hp.temp),
    ac: sheet.armorClass.value,
    attackBonus: best.bonus,
    damagePerRound: Math.max(0, best.damage),
  };
}

/** What dangerEstimate reads from a stat block (an SRD monster or a custom one). */
export interface MonsterDangerInput extends MonsterDamageLike {
  armourClass: number;
  hitPoints: number;
  attacks: readonly (MonsterDamageLike['attacks'][number] & { attackBonus?: number; saveDc?: number })[];
  proficiencyBonus?: number;
}

/** A monster for the estimate, from its stat block. */
export function monsterDangerStats(block: MonsterDangerInput): DangerStats {
  const bonuses = block.attacks.flatMap(a =>
    a.attackBonus !== undefined ? [a.attackBonus] : a.saveDc !== undefined ? [a.saveDc - 8] : [],
  );
  let damage: number;
  try {
    damage = damagePerRound(block);
  } catch {
    // a dice expression it cannot read: the monster counts as dealing no damage
    damage = 0;
  }
  return {
    hp: block.hitPoints,
    ac: block.armourClass,
    attackBonus: bonuses.length ? Math.max(...bonuses) : (block.proficiencyBonus ?? 2),
    damagePerRound: damage,
  };
}

const bandOf = (ratio: number): DangerBand =>
  (DANGER_BANDS.find(b => ratio < b.below) ?? DANGER_BANDS[DANGER_BANDS.length - 1]).band;

const SENTENCES: Record<DangerBand, string> = {
  light: 'A light fight: the party should win easily and lose few hit points.',
  moderate: 'A moderate fight: expect it to cost the party a fair share of its hit points.',
  heavy: 'A heavy fight: the party should win, but someone may well drop.',
  'deadly risk': 'A deadly risk: the monsters may bring the whole party down.',
};

const round1 = (n: number) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : n);

/** How dangerous the monsters look for this party. See the model at the top of this file. */
export function dangerEstimate(party: readonly DangerStats[], monsters: readonly DangerStats[]): DangerEstimate {
  const partyHp = party.reduce((sum, p) => sum + Math.max(0, p.hp), 0);
  const make = (ratio: number, roundsToWin: number, roundsToLose: number): DangerEstimate => {
    const band = bandOf(ratio);
    const rounds =
      Number.isFinite(roundsToWin) && monsters.length
        ? ` The party needs about ${round1(roundsToWin)} round${round1(roundsToWin) === 1 ? '' : 's'} to win.`
        : '';
    return {
      ratio,
      band,
      roundsToWin,
      roundsToLose,
      sentence: `${SENTENCES[band]}${rounds}`,
      disclaimer: DANGER_DISCLAIMER,
    };
  };
  if (monsters.length === 0) return make(0, 0, Infinity);
  if (partyHp === 0) return make(Infinity, Infinity, 0);

  // each monster's expected damage per round, against the party's armour classes on average
  const threat = monsters.map(
    m =>
      Math.max(0, m.damagePerRound) *
      (party.length ? party.reduce((sum, p) => sum + hitChance(m.attackBonus, p.ac), 0) / party.length : 0),
  );
  // how long the party takes over each monster
  const time = monsters.map(m => {
    const dpr = party.reduce((sum, p) => sum + Math.max(0, p.damagePerRound) * hitChance(p.attackBonus, m.ac), 0);
    return dpr > 0 ? Math.max(0, m.hp) / dpr : Infinity;
  });
  const totalThreat = threat.reduce((a, b) => a + b, 0);
  const roundsToLose = totalThreat > 0 ? partyHp / totalThreat : Infinity;
  const roundsToWin = time.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(roundsToWin)) return make(totalThreat > 0 ? Infinity : 0, Infinity, roundsToLose);

  // the order that keeps the damage taken lowest: the most damage removed per round of fighting first
  const order = monsters
    .map((_, i) => i)
    .sort((a, b) => (time[a] === 0 ? -1 : time[b] === 0 ? 1 : threat[b] / time[b] - threat[a] / time[a]));
  let standing = totalThreat;
  let taken = 0;
  for (const i of order) {
    taken += standing * time[i];
    standing -= threat[i];
  }
  return make(taken / partyHp, roundsToWin, roundsToLose);
}
