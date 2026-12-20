// P4-10: handing the campaign to someone else, and deleting it. Only the owner can do either. A deleted campaign waits
// 24 hours, where its DMs can restore it from their campaign list.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/authContext';
import { Button, Input, Paper } from '../../components/ui';
import type { Campaign } from '../../data/campaigns';
import { friendlyMessage } from '../../data/errors';
import { useDeleteCampaign, useTransferCampaign } from '../../hooks/useCampaigns';
import { useMembers } from '../../hooks/useMembers';
import styles from './settings.module.css';

function Transfer({ campaignId, ownerId }: { campaignId: string; ownerId: string | undefined }) {
  const members = useMembers(campaignId);
  const transfer = useTransferCampaign(campaignId);
  const [to, setTo] = useState('');
  const [confirming, setConfirming] = useState(false);
  const others = (members.data ?? []).filter(m => m.userId !== ownerId);
  const chosen = others.find(m => m.userId === to);

  return (
    <div className={styles.danger}>
      <h3 className={styles.subTitle}>Transfer ownership</h3>
      <p className={styles.hint}>The new owner becomes a DM. You stay a DM, but only they can delete the campaign.</p>
      {members.isSuccess && others.length === 0 ? (
        <p>Nobody else is in the campaign yet.</p>
      ) : confirming && chosen ? (
        <span className={styles.confirm}>
          <span>{`Make ${chosen.displayName} the owner? Only they can give it back.`}</span>
          <Button
            disabled={transfer.isPending}
            onClick={() => transfer.mutate(chosen.userId, { onSettled: () => setConfirming(false) })}
          >
            {transfer.isPending ? 'Transferring…' : 'Yes, transfer'}
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </span>
      ) : (
        <div className={styles.actions}>
          <select
            aria-label="New owner"
            className={styles.select}
            value={chosen ? to : ''}
            onChange={e => setTo(e.target.value)}
          >
            <option value="">Choose a member</option>
            {others.map(m => (
              <option key={m.userId} value={m.userId}>
                {m.displayName}
              </option>
            ))}
          </select>
          <Button variant="danger" disabled={!chosen} onClick={() => setConfirming(true)}>
            Transfer
          </Button>
        </div>
      )}
      {transfer.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(transfer.error)}
        </p>
      )}
    </div>
  );
}

function Delete({ campaignId, name }: { campaignId: string; name: string }) {
  const navigate = useNavigate();
  const remove = useDeleteCampaign(campaignId);
  const [typed, setTyped] = useState('');
  const matches = typed.trim() === name.trim();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (matches) remove.mutate(typed.trim(), { onSuccess: () => navigate('/campaigns', { replace: true }) });
  }

  return (
    <form className={styles.danger} onSubmit={onSubmit} aria-label="Delete the campaign">
      <h3 className={styles.subTitle}>Delete the campaign</h3>
      <p className={styles.hint}>
        Everyone loses access at once. For 24 hours you can restore it from your campaign list; after that its maps,
        characters and notes are gone for good.
      </p>
      <label htmlFor="delete-name">
        Type <b>{name}</b> to confirm
      </label>
      <div className={styles.actions}>
        <Input id="delete-name" value={typed} autoComplete="off" onChange={e => setTyped(e.target.value)} />
        <Button type="submit" variant="danger" disabled={!matches || remove.isPending}>
          {remove.isPending ? 'Deleting…' : 'Delete campaign'}
        </Button>
      </div>
      {remove.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(remove.error)}
        </p>
      )}
    </form>
  );
}

export function DangerZone({ campaignId, campaign }: { campaignId: string; campaign: Campaign }) {
  const { session } = useAuth();
  const isOwner = !!session && session.user.id === campaign.ownerId;
  return (
    <Paper
      as="section"
      texture="full"
      id="danger"
      aria-labelledby="danger-title"
      className={`${styles.card} ${styles.dangerCard}`}
    >
      <h2 id="danger-title" className={styles.title}>
        Danger zone
      </h2>
      {isOwner ? (
        <>
          <Transfer campaignId={campaignId} ownerId={campaign.ownerId} />
          <Delete campaignId={campaignId} name={campaign.name} />
        </>
      ) : (
        <p className={styles.hint}>Only the owner can transfer or delete this campaign.</p>
      )}
    </Paper>
  );
}
