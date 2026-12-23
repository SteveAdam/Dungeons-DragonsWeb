// P6-6: a player's path news, wherever they are in the campaign: a toast when the DM approves a path, reveals or
// ticks off a step, or completes it, with a button to the character's Paths tab. Only the character's player receives
// notices (row level security), so the DM gets none; the list of them is on the Paths tab. Loaded on its own, after
// the page (check:bundle).
import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LiveNotice } from '../../data/paths';
import { useMyRole } from '../../hooks/useMembers';
import { usePathsLive } from '../../hooks/usePaths';
import { useToasts } from '../../state/toasts';

export default function PathNoticeListener({ campaignId }: { campaignId: string }) {
  const role = useMyRole(campaignId);
  const push = useToasts(s => s.push);
  const navigate = useNavigate();
  const onNotice = useCallback(
    (n: LiveNotice) =>
      push(n.message, {
        label: 'Open paths',
        run: () => navigate(`/campaigns/${campaignId}/characters/${n.characterId}/paths`),
      }),
    [push, navigate, campaignId],
  );
  usePathsLive(campaignId, role.data === 'player', onNotice);
  return null;
}
