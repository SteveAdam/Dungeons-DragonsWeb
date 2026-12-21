// P5-9: spells on the combat screen. What a character can cast now (cantrips and prepared spells from the sheet, the
// slots left from the spell state), and the function's previews of a cast and of a Concentration save. The function
// decides everything again when the spell is cast.
import {
  castingKind,
  computeSheet,
  hasMechanics,
  slotsFor,
  spellArea,
  spellRange,
  type AreaTemplate,
  type CastingKind,
  type CombatSpell,
  type SpellRange,
} from '@dnd-manager/rules-engine';
import { useQuery } from '@tanstack/react-query';
import { getCharacter } from '../data/characters';
import { previewSave, previewSpell, type SpellCastRequest } from '../data/combat';
import { useSrdClasses, useSrdSpells } from './useLibrary';
import { queryKeys } from './queryKeys';
import { useSpellState } from './useSpells';

export interface CombatSpellOption {
  name: string;
  level: number;
  castingKind: CastingKind;
  concentration: boolean;
  range: SpellRange;
  rangeText: string;
  /** The area the text describes, when the function runs the spell. */
  template: AreaTemplate | null;
  attack: boolean;
  healing: boolean;
  /** No encoded mechanics: logged for the DM to resolve. */
  manual: boolean;
}

export interface CasterSpells {
  ready: boolean;
  spells: CombatSpellOption[];
  /** Slots left by level: index 0 is level 1. */
  slotsLeft: number[];
}

export function toSpellOption(spell: CombatSpell): CombatSpellOption {
  const manual = !hasMechanics(spell);
  return {
    name: spell.name,
    level: spell.level,
    castingKind: castingKind(spell.castingTime),
    concentration: spell.concentration,
    range: spellRange(spell.range),
    rangeText: spell.range,
    template: manual ? null : spellArea(spell.text),
    attack: !!spell.mechanics?.attack,
    healing: !!spell.mechanics?.healing,
    manual,
  };
}

/** The spells a character can cast in the fight: cantrips, then prepared spells by level. Empty for non-casters. */
export function useCasterSpells(characterId: string | null): CasterSpells {
  const character = useQuery({
    queryKey: queryKeys.character(characterId ?? ''),
    queryFn: () => getCharacter(characterId!),
    enabled: !!characterId,
  });
  const sheet = character.data?.sheet;
  const caster = !!sheet?.spellcastingAbility;
  const spells = useSrdSpells(caster);
  const classes = useSrdClasses(caster);
  const state = useSpellState(caster && characterId ? characterId : undefined);
  const none: CasterSpells = { ready: !!character.data && !caster, spells: [], slotsLeft: Array(9).fill(0) };
  if (!sheet || !caster || !spells.data || !classes.data || !state.data) return none;
  const known = sheet.spells ?? { cantrips: [], prepared: [] };
  const byName = new Map(spells.data.map(s => [s.name, s]));
  const list = [...known.cantrips, ...known.prepared]
    .map(n => byName.get(n))
    .filter((s): s is NonNullable<typeof s> => !!s)
    .map(s => toSpellOption(s as CombatSpell))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const cls = classes.data.find(c => c.name === sheet.className);
  let max: number[] = Array(9).fill(0);
  try {
    if (cls) max = slotsFor(cls, computeSheet(sheet, [], { seconds: 0 }).level);
  } catch {
    // a level the class table does not describe: no slots
  }
  const used = state.data.slotsUsed;
  return { ready: true, spells: list, slotsLeft: max.map((n, i) => Math.max(0, n - (used[i] ?? 0))) };
}

/** The function's preview of a cast; only the caster's controller may ask. */
export function useSpellPreview(
  args: (SpellCastRequest & { campaignId: string; combatId: string }) | null,
  version: number | undefined,
) {
  return useQuery({
    queryKey: ['combats', args?.combatId ?? '', 'spell-preview', JSON.stringify(args), version],
    queryFn: () => previewSpell(args!),
    enabled: !!args,
    staleTime: Infinity,
    retry: false,
  });
}

/** The DC and odds of a pending Concentration save. */
export function useSavePreview(
  args: { campaignId: string; combatId: string; combatantId: string } | null,
  version: number | undefined,
) {
  return useQuery({
    queryKey: ['combats', args?.combatId ?? '', 'save-preview', args?.combatantId, version],
    queryFn: () => previewSave(args!),
    enabled: !!args,
    staleTime: Infinity,
    retry: false,
  });
}
