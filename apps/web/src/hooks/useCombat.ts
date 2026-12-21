// P5-6: what the combat screen reads and does. The view comes from get_combat_view and is fetched again whenever the
// campaign channel says the combat changed (combat_updated carries no data, only the new version) and after every
// action. An action made against an old picture of the table is refused; the screen then refetches and says so.
import { computeSheet, withoutRequirements } from '@dnd-manager/rules-engine';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCharacter } from '../data/characters';
import {
  CombatConflict,
  combatAction,
  getCombatDm,
  getCombatView,
  previewAttack,
  previewDamage,
  type CombatActionName,
  type CombatView,
} from '../data/combat';
import { useToasts } from '../state/toasts';
import { useCampaign } from './useCampaigns';
import { useItems } from './useItems';
import { queryKeys } from './queryKeys';
import { useRealtimeEvent } from './useRealtime';

export const CONFLICT_MESSAGE = 'The table moved on; try again.';

/** The combat as this member may see it, kept current by the campaign channel. */
export function useCombatView(combatId: string, enabled = true) {
  const key = queryKeys.combat(combatId);
  const query = useQuery({ queryKey: key, queryFn: () => getCombatView(combatId), enabled: !!combatId && enabled });
  useRefetchOnUpdate(combatId, key);
  return query;
}

/** P5-7: the DM's view: everything, hidden combatants and exact numbers included. */
export function useCombatDmView(combatId: string, enabled: boolean) {
  const key = [...queryKeys.combat(combatId), 'dm'];
  const query = useQuery({ queryKey: key, queryFn: () => getCombatDm(combatId), enabled: !!combatId && enabled });
  useRefetchOnUpdate(combatId, key);
  return query;
}

function useRefetchOnUpdate(combatId: string, key: readonly unknown[]) {
  const client = useQueryClient();
  useRealtimeEvent('combat_updated', payload => {
    if (payload.combatId !== combatId) return;
    // the channel may repeat itself or arrive after our own refetch: only a newer version is worth a request
    const seen = client.getQueryData<CombatView>(key)?.combat.version ?? 0;
    if (payload.version > seen) void client.invalidateQueries({ queryKey: key });
  });
}

export interface CombatActionRequest {
  action: CombatActionName;
  args?: Record<string, unknown>;
  /** P5-7: a macro's later steps expect the versions its earlier steps made. */
  version?: number;
}

/** Sends one action of the turn with the version on screen; always refetches afterwards. */
export function useCombatAction(campaignId: string, view: CombatView | undefined) {
  const client = useQueryClient();
  const push = useToasts(s => s.push);
  return useMutation({
    mutationFn: ({ action, args, version }: CombatActionRequest) => {
      if (!view) throw new Error('The combat has not loaded yet.');
      return version === undefined
        ? combatAction(view, campaignId, action, args)
        : combatAction(view, campaignId, action, args, version);
    },
    onError: error => {
      if (error instanceof CombatConflict) push(CONFLICT_MESSAGE);
    },
    onSettled: () => {
      if (view) void client.invalidateQueries({ queryKey: queryKeys.combat(view.combat.id) });
    },
  });
}

/** The odds of an attack, from the function; only the attacker's controller may ask. */
export function useAttackPreview(
  args: { campaignId: string; combatId: string; attackerId?: string; targetId?: string; weaponId?: string },
  version: number | undefined,
) {
  const { campaignId, combatId, attackerId, targetId, weaponId } = args;
  return useQuery({
    // the version is in the key: a move or a condition changes the odds
    queryKey: ['combats', combatId, 'preview', attackerId, targetId, weaponId, version],
    queryFn: () =>
      previewAttack({ campaignId, combatId, attackerId: attackerId!, targetId: targetId!, weaponId: weaponId! }),
    enabled: !!(attackerId && targetId && weaponId),
    staleTime: Infinity,
    retry: false,
  });
}

export interface WeaponOption {
  id: string;
  name: string;
}

export const UNARMED: WeaponOption = { id: 'unarmed', name: 'Unarmed Strike' };

/**
 * The attacks a character can make, from their sheet and their own gear (the function checks again). Unarmed Strike
 * is always there. Monsters' attacks come with the DM's controls (P5-7).
 */
export function useCharacterWeapons(campaignId: string, characterId: string | null | undefined): WeaponOption[] {
  const campaign = useCampaign(campaignId);
  const items = useItems(campaignId);
  const character = useQuery({
    queryKey: queryKeys.character(characterId ?? ''),
    queryFn: () => getCharacter(characterId!),
    enabled: !!characterId,
  });
  if (!characterId || !character.data || !items.data) return [UNARMED];
  const own = items.data.filter(i => i.ownerType === 'character' && i.ownerId === characterId);
  const all = { sheet: character.data.sheet, items: own };
  const gear = campaign.data?.settings?.itemStatRequirements === false ? withoutRequirements(all) : all;
  const seconds = campaign.data?.gameSeconds ?? 0;
  const sheet = computeSheet(gear.sheet, [], { seconds }, undefined, gear.items);
  return [...sheet.attacks.filter(a => a.usable).map(a => ({ id: a.id, name: a.name })), UNARMED];
}

/** P5-7: what damage would do to a combatant, from the function (the screen works nothing out itself). */
export function useDamagePreview(args: {
  campaignId: string;
  combatId: string;
  combatantId: string;
  parts: { amount: number; type: string }[];
  critical: boolean;
  version: number;
}) {
  const { version, ...rest } = args;
  return useQuery({
    queryKey: [
      'combats',
      args.combatId,
      'damage',
      args.combatantId,
      JSON.stringify(args.parts),
      args.critical,
      version,
    ],
    queryFn: () => previewDamage(rest),
    enabled: args.parts.some(p => p.amount > 0),
    staleTime: Infinity,
    retry: false,
  });
}
