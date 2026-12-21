// P5-5: what the encounter builder reads: the party's numbers for the danger estimate, the creatures of the library
// (SRD and the DM's own), and the call that starts the combat.
import {
  characterDangerStats,
  computeSheet,
  monsterDangerStats,
  withoutRequirements,
  type DangerStats,
  type MonsterDangerInput,
} from '@dnd-manager/rules-engine';
import { useMutation, useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getCharacter } from '../data/characters';
import { startEncounter, type EncounterPlan, type StartStep } from '../data/combat';
import { sizeOf, type LibraryCreature } from '../pages/combat/encounterDraft';
import { useCampaign } from './useCampaigns';
import { useCustomContent } from './useCustomContent';
import { useItems } from './useItems';
import { useSrdMonsters } from './useLibrary';
import { queryKeys } from './queryKeys';

/** The danger estimate's numbers for each character, by id, once their sheets and gear have loaded. */
export function usePartyDangerStats(campaignId: string, characterIds: readonly string[]) {
  const campaign = useCampaign(campaignId);
  const items = useItems(campaignId);
  const sheets = useQueries({
    queries: characterIds.map(id => ({ queryKey: queryKeys.character(id), queryFn: () => getCharacter(id) })),
  });
  const needsStats = campaign.data?.settings?.itemStatRequirements !== false;
  const seconds = campaign.data?.gameSeconds ?? 0;
  // a handful of characters: computed on each render, which is cheap
  const out = new Map<string, DangerStats>();
  if (!items.data) return out;
  for (const { data: character } of sheets) {
    if (!character) continue;
    const own = items.data.filter(i => i.ownerType === 'character' && i.ownerId === character.id);
    const all = { sheet: character.sheet, items: own };
    const gear = needsStats ? all : withoutRequirements(all);
    out.set(character.id, characterDangerStats(computeSheet(gear.sheet, [], { seconds }, undefined, gear.items)));
  }
  return out;
}

export interface LibraryEntry extends LibraryCreature {
  source: 'SRD' | 'Custom';
  challengeRating: string;
  stats: DangerStats;
}

/** Every creature the DM can add: the SRD's monsters and the campaign's custom ones, by name. */
export function useEncounterLibrary(campaignId: string) {
  const srd = useSrdMonsters();
  const custom = useCustomContent(campaignId);
  const entries = useMemo<LibraryEntry[]>(() => {
    const out: LibraryEntry[] = [];
    for (const m of srd.data ?? []) {
      out.push({
        ref: `srd:${m.id}`,
        name: m.name,
        size: sizeOf(m.size),
        xp: m.xp,
        source: 'SRD',
        challengeRating: m.challengeRating,
        stats: monsterDangerStats(m),
      });
    }
    for (const c of custom.data ?? []) {
      if (c.kind !== 'monster') continue;
      const d = c.definition as unknown as MonsterDangerInput & {
        size?: string[];
        xp?: number;
        challengeRating?: string;
      };
      out.push({
        ref: `custom:${c.id}`,
        name: c.name,
        size: sizeOf(d.size),
        xp: typeof d.xp === 'number' ? d.xp : 0,
        source: 'Custom',
        challengeRating: d.challengeRating ?? '',
        stats: monsterDangerStats(d),
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
  }, [srd.data, custom.data]);
  return { entries, isLoading: srd.isLoading || custom.isLoading, error: srd.error ?? custom.error };
}

export const useStartEncounter = () =>
  useMutation({
    mutationFn: ({ plan, onStep }: { plan: EncounterPlan; onStep?: (step: StartStep) => void }) =>
      startEncounter(plan, onStep),
  });
