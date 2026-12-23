// P6-8: injuries kept live wherever the reader is in the campaign. A player gets a toast when the DM applies, mends or
// takes back an injury of their character (their sheet reads it again); the DM gets one for each new "Cure this
// injury?" prompt, with a button to the Party tab where it waits. Loaded on its own, after the page (check:bundle).
import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInjuriesLive } from '../../hooks/useInjuries';
import { useMyRole } from '../../hooks/useMembers';
import { useToasts } from '../../state/toasts';

export default function InjuryListener({ campaignId }: { campaignId: string }) {
  const role = useMyRole(campaignId).data;
  const push = useToasts(s => s.push);
  const navigate = useNavigate();
  const onNotice = useCallback(
    (n: { characterId: string; message: string }) =>
      push(n.message, {
        label: 'Open the sheet',
        run: () => navigate(`/campaigns/${campaignId}/characters/${n.characterId}`),
      }),
    [push, navigate, campaignId],
  );
  const onOffer = useCallback(
    (message: string) =>
      push(message, { label: 'Open the party', run: () => navigate(`/campaigns/${campaignId}/party`) }),
    [push, navigate, campaignId],
  );
  useInjuriesLive(
    campaignId,
    role === 'player' || role === 'dm',
    role === 'player' ? onNotice : undefined,
    role === 'dm' ? onOffer : undefined,
  );
  return null;
}
