// P4-11: the DM's action bar, fixed to the bottom of the live table (the mockup's dark bar). Real buttons in a toolbar,
// so every action is reached with Tab. An action that is not built yet can still be focused, and says why it waits.
import { CirclePause, CirclePlay, Dices, Eye, Sparkles, Swords, Trophy, Undo2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ICON_PROPS } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { PartyGroup } from '../../../data/partyGroups';
import { useBottomBar } from '../../../hooks/useBottomBar';
import { useCharacters } from '../../../hooks/useCharacters';
import { useParty } from '../../../hooks/useParty';
import { useRequestPause, useResumeTable, useTablePause } from '../../../hooks/useSafety';
import { useToasts } from '../../../state/toasts';
import { AwardXpForm } from '../../hub/party/PartyForms';
import { ActionSheet } from './ActionSheet';
import { InspirationPanel } from './InspirationPanel';
import { RollForParty } from './RollForParty';
import styles from './live.module.css';

type Open = 'roll' | 'xp' | 'inspiration';

function Action({
  icon: Icon,
  label,
  name,
  why,
  danger = false,
  ...state
}: {
  icon: LucideIcon;
  label: string;
  /** The whole name, when the word on the button is too short to stand alone. */
  name?: string;
  /** Set when the action cannot be used yet, and why. */
  why?: string;
  danger?: boolean;
  busy?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.action}
      data-danger={danger || undefined}
      aria-label={why ? `${label} (${why})` : name}
      aria-disabled={why ? true : undefined}
      title={why}
      disabled={state.busy}
      aria-pressed={state.pressed}
      aria-expanded={state.expanded}
      onClick={why ? undefined : state.onClick}
    >
      <Icon {...ICON_PROPS} />
      {label}
    </button>
  );
}

export function ActionBar({
  campaignId,
  groups,
  selectedGroupId,
  revealing,
  onReveal,
}: {
  campaignId: string;
  groups: readonly PartyGroup[];
  selectedGroupId: string | null;
  /** The fog brush tools are open. */
  revealing: boolean;
  onReveal: () => void;
}) {
  useBottomBar('actions');
  const [open, setOpen] = useState<Open | null>(null);
  const party = useParty(campaignId);
  const characters = useCharacters(campaignId);
  const pause = useTablePause(campaignId);
  const request = useRequestPause(campaignId);
  const resume = useResumeTable(campaignId);
  const push = useToasts(s => s.push);
  const paused = pause.data?.paused === true;
  const toggle = (which: Open) => setOpen(o => (o === which ? null : which));
  const close = () => setOpen(null);
  const onError = (e: unknown) => push(friendlyMessage(e));

  return createPortal(
    <section aria-label="Live table" className={styles.bar}>
      {open && (
        <ActionSheet
          key={open}
          label={{ roll: 'Roll for party', xp: 'Award XP', inspiration: 'Inspiration' }[open]}
          onClose={close}
        >
          {open === 'roll' ? (
            <RollForParty
              campaignId={campaignId}
              groups={groups}
              selectedGroupId={selectedGroupId}
              party={party.data ?? null}
              characters={characters.data ?? []}
            />
          ) : open === 'inspiration' ? (
            <InspirationPanel campaignId={campaignId} characters={characters.data ?? []} />
          ) : party.data ? (
            <AwardXpForm campaignId={campaignId} party={party.data} characters={characters.data ?? []} />
          ) : (
            <p role={party.isError ? 'alert' : 'status'} className={styles.muted}>
              {party.isError ? friendlyMessage(party.error) : 'Finding the party…'}
            </p>
          )}
        </ActionSheet>
      )}
      <div role="toolbar" aria-label="Table actions" className={styles.actions}>
        <Action icon={Eye} label="Reveal" name="Reveal fog" pressed={revealing} onClick={onReveal} />
        <Action icon={Dices} label="Roll for party" expanded={open === 'roll'} onClick={() => toggle('roll')} />
        <Action icon={Trophy} label="Award XP" expanded={open === 'xp'} onClick={() => toggle('xp')} />
        <Action
          icon={Sparkles}
          label="Inspiration"
          expanded={open === 'inspiration'}
          onClick={() => toggle('inspiration')}
        />
        <Action icon={Swords} label="Start combat" why="combat comes in a later update" />
        <Action icon={Undo2} label="Undo" why="undo comes in a later update" />
        {paused ? (
          <Action
            icon={CirclePlay}
            label="Resume table"
            danger
            busy={resume.isPending}
            onClick={() => resume.mutate(undefined, { onError })}
          />
        ) : (
          <Action
            icon={CirclePause}
            label="Pause table"
            danger
            busy={request.isPending}
            onClick={() => request.mutate(false, { onError })}
          />
        )}
      </div>
    </section>,
    document.body,
  );
}
