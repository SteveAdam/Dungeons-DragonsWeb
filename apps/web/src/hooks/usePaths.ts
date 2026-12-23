// P6-6: ability paths, kept live, and the actions on them. A player's paths come from get_my_paths (revealed steps
// only); the DM's from get_paths_dm. Completing a path changes the sheet (a granted spell, a feature note, an effect,
// an unlocked item), so the character is read again afterwards.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PathGoal } from '@dnd-manager/rules-engine';
import { useEffect } from 'react';
import {
  approveRequest,
  cancelPath,
  completePath,
  completeStep,
  createPath,
  declineRequest,
  deletePathTemplate,
  hideStep,
  listMyPaths,
  listPathFeed,
  listPathNotices,
  listPathRequests,
  listPathsDm,
  listPathTemplates,
  markPathNoticesSeen,
  requestPath,
  requestStepCheck,
  revealStep,
  savePathTemplate,
  subscribeToPaths,
  undoStep,
  updatePath,
  type LiveNotice,
  type PathDraft,
} from '../data/paths';
import { queryKeys } from './queryKeys';

export const useMyPaths = (characterId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.myPaths(characterId),
    queryFn: () => listMyPaths(characterId),
    enabled: enabled && !!characterId,
  });

export const usePathsDm = (campaignId: string, characterId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathsDm(campaignId, characterId),
    queryFn: () => listPathsDm(campaignId, characterId || undefined),
    enabled: enabled && !!campaignId,
  });

export const usePathRequests = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathRequests(campaignId),
    queryFn: () => listPathRequests(campaignId),
    enabled: enabled && !!campaignId,
  });

/** P6-7, DM only: steps completed automatically by play events. */
export const usePathFeed = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathFeed(campaignId),
    queryFn: () => listPathFeed(campaignId),
    enabled: enabled && !!campaignId,
  });

export const usePathTemplates = (campaignId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathTemplates(campaignId),
    queryFn: () => listPathTemplates(campaignId),
    enabled: enabled && !!campaignId,
  });

export const usePathNotices = (characterId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.pathNotices(characterId),
    queryFn: () => listPathNotices(characterId),
    enabled: enabled && !!characterId,
  });

/** Everything about paths, read again: the campaign's lists and every character's paths and notices. */
function refreshAll(client: ReturnType<typeof useQueryClient>, campaignId: string) {
  void client.invalidateQueries({ queryKey: ['campaigns', campaignId, 'paths'] });
  void client.invalidateQueries({
    predicate: q => q.queryKey[0] === 'characters' && (q.queryKey[2] === 'paths' || q.queryKey[2] === 'path-notices'),
  });
}

/**
 * Reads paths again when anything the reader may see changes, and hands each new notice to `onNotice` (a player's
 * toast). Row level security decides what arrives, so a player never receives a hidden step.
 */
export function usePathsLive(campaignId: string, enabled = true, onNotice?: (notice: LiveNotice) => void) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !campaignId) return;
    return subscribeToPaths(campaignId, () => refreshAll(client, campaignId), onNotice);
  }, [client, campaignId, enabled, onNotice]);
}

export type PathAction =
  | { action: 'request'; characterId: string; goal: PathGoal; reason: string }
  | { action: 'approve'; requestId: string; path: PathDraft; draft: boolean }
  | { action: 'decline'; requestId: string; note: string }
  | { action: 'create'; characterId: string; goal: PathGoal; path: PathDraft; draft: boolean }
  | { action: 'update'; pathId: string; changes: PathDraft & { open?: boolean } }
  | { action: 'reveal' | 'hide' | 'undo' | 'check'; stepId: string }
  | { action: 'completeStep'; stepId: string; note: string; override: boolean }
  | { action: 'complete'; pathId: string; note: string }
  | { action: 'cancel'; pathId: string; note: string }
  | { action: 'saveTemplate'; name: string; definition: PathDraft }
  | { action: 'deleteTemplate'; templateId: string }
  | { action: 'seen'; characterId: string };

async function run(campaignId: string, a: PathAction): Promise<unknown> {
  switch (a.action) {
    case 'request':
      return requestPath(a.characterId, a.goal, a.reason);
    case 'approve':
      return approveRequest(a.requestId, a.path, a.draft);
    case 'decline':
      return declineRequest(a.requestId, a.note);
    case 'create':
      return createPath(a.characterId, a.goal, a.path, a.draft);
    case 'update':
      return updatePath(a.pathId, a.changes);
    case 'reveal':
      return revealStep(a.stepId);
    case 'hide':
      return hideStep(a.stepId);
    case 'undo':
      return undoStep(a.stepId);
    case 'check':
      return requestStepCheck(a.stepId);
    case 'completeStep':
      return completeStep(a.stepId, a.note, a.override);
    case 'complete':
      return completePath(a.pathId, a.note);
    case 'cancel':
      return cancelPath(a.pathId, a.note);
    case 'saveTemplate':
      return savePathTemplate(campaignId, a.name, a.definition);
    case 'deleteTemplate':
      return deletePathTemplate(a.templateId);
    case 'seen':
      return markPathNoticesSeen(a.characterId);
  }
}

export function usePathAction(campaignId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (a: PathAction) => run(campaignId, a),
    onSuccess: (_data, a) => {
      refreshAll(client, campaignId);
      if (a.action === 'complete') {
        // the reward changed a sheet, an effect or an item
        void client.invalidateQueries({ queryKey: ['characters'] });
        void client.invalidateQueries({ queryKey: queryKeys.items(campaignId) });
      }
    },
  });
}
