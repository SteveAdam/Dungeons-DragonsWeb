// P4-10: who is in the campaign. The invitation, each member with their characters and when they were last here, and the
// characters whose player has left.
import { useState } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Button, Paper, Tag } from '../../components/ui';
import { friendlyMessage } from '../../data/errors';
import type { Member } from '../../data/members';
import { useInviteCode, useRotateInviteCode } from '../../hooks/useCampaigns';
import { useCharacters } from '../../hooks/useCharacters';
import { useGiveCharacter, useMembers, useRemoveMember, useSetMemberRole } from '../../hooks/useMembers';
import { usePresence } from '../../hooks/useRealtime';
import { inviteLink, lastSeenText, ROLE_LABELS } from '../../lib/members';
import styles from './settings.module.css';

function Invitation({ campaignId }: { campaignId: string }) {
  const invite = useInviteCode(campaignId, true);
  const rotate = useRotateInviteCode(campaignId);
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState('');
  const code = invite.data ?? null;

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(inviteLink(code));
      setSaid('Invite link copied.');
    } catch {
      setSaid('Could not copy. Give your players the code instead.');
    }
  }

  return (
    <div className={styles.invite}>
      <p className={styles.codeLine}>
        Invite code <b className={styles.code}>{code ?? (invite.isPending ? '…' : 'unavailable')}</b>
      </p>
      <div className={styles.actions}>
        <Button variant="ghost" disabled={!code} onClick={copy}>
          Copy invite link
        </Button>
        {confirming ? (
          <span className={styles.confirm}>
            <span>The old code and link stop working. Make a new one?</span>
            <Button
              disabled={rotate.isPending}
              onClick={() =>
                rotate.mutate(undefined, {
                  onSuccess: () => setSaid('A new code is ready. The old one no longer works.'),
                  onSettled: () => setConfirming(false),
                })
              }
            >
              {rotate.isPending ? 'Making…' : 'Yes, new code'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep the old one
            </Button>
          </span>
        ) : (
          <Button
            variant="ghost"
            disabled={!code}
            onClick={() => {
              setSaid('');
              setConfirming(true);
            }}
          >
            New invite code
          </Button>
        )}
      </div>
      <p role="status" className={styles.said}>
        {said}
      </p>
      {(invite.isError || rotate.isError) && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(invite.error ?? rotate.error)}
        </p>
      )}
    </div>
  );
}

function MemberRow({
  campaignId,
  member: m,
  isOwner,
  hereNow,
  characters,
}: {
  campaignId: string;
  member: Member;
  isOwner: boolean;
  hereNow: boolean;
  characters: string[];
}) {
  const remove = useRemoveMember(campaignId);
  const setRole = useSetMemberRole(campaignId);
  const [confirming, setConfirming] = useState(false);
  const error = remove.error ?? setRole.error;
  const about = [characters.join(', ') || null, lastSeenText(m.lastSeenAt, hereNow)].filter(Boolean).join(' · ');

  return (
    <li className={styles.member}>
      {m.avatarUrl ? (
        <img src={m.avatarUrl} alt="" className={styles.avatar} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span aria-hidden="true" className={styles.initial}>
          {m.displayName.charAt(0).toUpperCase()}
        </span>
      )}
      <span className={styles.who}>
        <span className={styles.name}>{m.displayName}</span>
        <span className={styles.about}>{about}</span>
      </span>
      {m.role === 'dm' ? (
        <Tag>{isOwner ? 'DM · owner' : ROLE_LABELS.dm}</Tag>
      ) : (
        <select
          aria-label={`Role of ${m.displayName}`}
          className={styles.select}
          value={m.role}
          disabled={setRole.isPending}
          onChange={e => setRole.mutate({ userId: m.userId, role: e.target.value as 'player' | 'spectator' })}
        >
          <option value="player">{ROLE_LABELS.player}</option>
          <option value="spectator">{ROLE_LABELS.spectator}</option>
        </select>
      )}
      {!isOwner &&
        (confirming ? (
          <span className={styles.confirm}>
            <span>
              {`Remove ${m.displayName}? They lose access at once.`}
              {characters.length > 0 && ' Their characters stay, without a player.'}
            </span>
            <Button
              disabled={remove.isPending}
              onClick={() => remove.mutate(m.userId, { onSettled: () => setConfirming(false) })}
            >
              {remove.isPending ? 'Removing…' : 'Yes, remove'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button
            variant="ghost"
            aria-label={`Remove ${m.displayName}`}
            onClick={() => {
              remove.reset();
              setConfirming(true);
            }}
          >
            Remove
          </Button>
        ))}
      {error && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(error)}
        </p>
      )}
    </li>
  );
}

function GiveCharacter({
  campaignId,
  character,
  players,
}: {
  campaignId: string;
  character: { id: string; name: string };
  players: readonly Member[];
}) {
  const give = useGiveCharacter(campaignId);
  const [to, setTo] = useState('');
  return (
    <li className={styles.member}>
      <span className={styles.who}>
        <span className={styles.name}>{character.name}</span>
      </span>
      <select
        aria-label={`New player for ${character.name}`}
        className={styles.select}
        value={to}
        onChange={e => setTo(e.target.value)}
      >
        <option value="">Choose a player</option>
        {players.map(p => (
          <option key={p.userId} value={p.userId}>
            {p.displayName}
          </option>
        ))}
      </select>
      <Button
        variant="ghost"
        aria-label={`Give ${character.name}`}
        disabled={!to || give.isPending}
        onClick={() => give.mutate({ characterId: character.id, userId: to })}
      >
        Give
      </Button>
      {give.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(give.error)}
        </p>
      )}
    </li>
  );
}

export function MembersSection({ campaignId, ownerId }: { campaignId: string; ownerId: string | undefined }) {
  const members = useMembers(campaignId);
  const characters = useCharacters(campaignId);
  const here = new Set(usePresence().map(p => p.userId));
  const unowned = (characters.data ?? []).filter(c => c.ownerId === null);

  return (
    <Paper as="section" texture="full" id="members" aria-labelledby="members-title" className={styles.card}>
      <h2 id="members-title" className={styles.title}>
        Members
      </h2>
      <Invitation campaignId={campaignId} />
      <p className={styles.hint}>A spectator sees what a player sees and cannot change anything.</p>
      {members.isError ? (
        <ErrorNotice error={members.error} onRetry={() => members.refetch()} />
      ) : !members.data ? (
        <p role="status" className={styles.hint}>
          Calling the roll…
        </p>
      ) : (
        <ul className={styles.list} aria-label="Members">
          {members.data.map(m => (
            <MemberRow
              key={m.userId}
              campaignId={campaignId}
              member={m}
              isOwner={m.userId === ownerId}
              hereNow={here.has(m.userId)}
              characters={(characters.data ?? []).filter(c => c.ownerId === m.userId).map(c => c.name)}
            />
          ))}
        </ul>
      )}
      {unowned.length > 0 && (
        <>
          <h3 className={styles.subTitle}>Characters without a player</h3>
          <ul className={styles.list} aria-label="Characters without a player">
            {unowned.map(c => (
              <GiveCharacter
                key={c.id}
                campaignId={campaignId}
                character={c}
                players={(members.data ?? []).filter(m => m.role === 'player')}
              />
            ))}
          </ul>
        </>
      )}
    </Paper>
  );
}
