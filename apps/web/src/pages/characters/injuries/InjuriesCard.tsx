// P6-8: the Injuries card on the sheet. The player reads each active injury's consequences, the items it locks and
// the ways to mend it: visible cures with how near they are, hinted cures as their hint only (hidden cures never
// reach this page). In DM mode the card shows every cure, the "Cure this injury?" prompts, and the DM's buttons:
// apply, mend, undo.
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Tag } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { Cure } from '@dnd-manager/rules-engine';
import type { DmInjury, PlayerInjury } from '../../../data/injuries';
import { useInjuriesDm, useInjuryAction } from '../../../hooks/useInjuries';
import { useSrdClasses, useSrdSpells } from '../../../hooks/useLibrary';
import { useMyPaths, usePathsDm } from '../../../hooks/usePaths';
import restStyles from '../rest/rest.module.css';
import styles from '../paths/paths.module.css';
import { ApplyInjuryDialog } from './ApplyInjuryDialog';
import { CureOfferList } from './CureOffers';
import {
  activeCount,
  consequenceLines,
  cureStatus,
  cureTitle,
  VISIBILITY_LABELS,
  type CureContext,
  type PathInfo,
} from './injuryText';

export interface InjuriesCardProps {
  campaignId: string;
  characterId: string;
  characterName: string;
  /** From get_my_injuries (the sheet reads it for computeSheet too). */
  injuries: readonly PlayerInjury[];
  /** computeSheet's lockedItems. */
  lockedItems: readonly { id: string; name: string; reasons: string[] }[];
  knownSpells: readonly string[];
  /** Names (and SRD refs) of the carried items. */
  carried: readonly string[];
  dmMode: boolean;
  readOnly?: boolean;
}

export function InjuriesCard(props: InjuriesCardProps) {
  const { campaignId, characterId, characterName, dmMode, readOnly = false } = props;
  const id = useId();
  const [applying, setApplying] = useState(false);
  const dm = useInjuriesDm(campaignId, characterId, dmMode);
  const myPaths = useMyPaths(characterId, !dmMode);
  const dmPaths = usePathsDm(campaignId, characterId, dmMode);
  const wantsSpells = props.injuries.some(i => i.cures.some(c => 'kind' in c && c.kind === 'spell'));
  const spells = useSrdSpells(wantsSpells);
  const classes = useSrdClasses(wantsSpells);

  const paths = (dmMode ? dmPaths.data : myPaths.data) ?? [];
  const ctx: CureContext = {
    spells: spells.data,
    classes: classes.data,
    knownSpells: props.knownSpells,
    paths: paths.map(p => {
      const required = p.steps.filter(s => !s.optional);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        done: required.filter(s => s.state === 'done').length,
        total: required.length,
      };
    }),
    items: props.carried,
  };
  const pathName = (pathId: string) => paths.find(p => p.id === pathId)?.name;
  // a visible path cure names its own path; the link opens the path's character (the DM's, or the player's own)
  const pathLink = (c: { pathId: string; pathCharacterId?: string }) => {
    const owner = c.pathCharacterId ?? (paths.some(p => p.id === c.pathId) ? characterId : undefined);
    return owner && (dmMode || owner === characterId) ? `/campaigns/${campaignId}/characters/${owner}/paths` : null;
  };

  const shown: readonly (PlayerInjury | DmInjury)[] = dmMode ? (dm.data ?? []) : props.injuries;
  const active = shown.filter(i => i.status === 'active');
  const mended = shown.filter(i => i.status === 'cured');
  if (!dmMode && shown.length === 0) return null;

  return (
    <section aria-labelledby={`${id}-title`} className={restStyles.box}>
      <div className={restStyles.actions}>
        <h2 id={`${id}-title`} className={restStyles.label}>
          Injuries
        </h2>
        {active.length > 0 && <Tag>{activeCount(active.length)}</Tag>}
      </div>
      {dmMode && dm.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(dm.error)}
        </p>
      )}
      {active.length === 0 && <p className={restStyles.muted}>None active.</p>}
      {active.map(i => (
        <InjuryEntry
          key={i.id}
          injury={i}
          campaignId={campaignId}
          ctx={ctx}
          pathName={pathName}
          pathLink={pathLink}
          locked={props.lockedItems.filter(l => l.reasons.includes(i.name)).map(l => l.name)}
          dmMode={dmMode}
        />
      ))}
      {mended.length > 0 && (
        <details>
          <summary>{`Mended (${mended.length})`}</summary>
          <ul className={styles.lines}>
            {mended.map(i => (
              <li key={i.id} className={styles.line}>
                <span className={styles.lineMain}>
                  <span className={styles.lineTitle}>{i.name}</span>
                  {i.curedAt && (
                    <span className={styles.lineState}>{`Mended ${new Date(i.curedAt).toLocaleDateString()}`}</span>
                  )}
                </span>
                {dmMode && <UndoButton campaignId={campaignId} injuryId={i.id} label={`Undo the cure of ${i.name}`} />}
              </li>
            ))}
          </ul>
        </details>
      )}
      {dmMode && !readOnly && (
        <div>
          <Button variant="ghost" onClick={() => setApplying(true)}>
            Apply an injury
          </Button>
        </div>
      )}
      {applying && (
        <ApplyInjuryDialog
          campaignId={campaignId}
          characterId={characterId}
          characterName={characterName}
          onClose={() => setApplying(false)}
        />
      )}
    </section>
  );
}

function InjuryEntry({
  injury,
  campaignId,
  ctx,
  pathName,
  pathLink,
  locked,
  dmMode,
}: {
  injury: PlayerInjury | DmInjury;
  campaignId: string;
  ctx: CureContext;
  pathName: (pathId: string) => string | undefined;
  pathLink: (c: { pathId: string; pathCharacterId?: string }) => string | null;
  locked: string[];
  dmMode: boolean;
}) {
  const action = useInjuryAction(campaignId);
  const dmInjury = dmMode && 'offers' in injury ? injury : null;
  const titleOf = (c: Cure & PathInfo) =>
    cureTitle(c, c.kind === 'path' ? (c.pathName ?? pathName(c.pathId)) : undefined);
  return (
    <article className={styles.line} aria-label={injury.name}>
      <span className={styles.lineMain}>
        <h3 className={restStyles.subLabel}>{injury.name}</h3>
        {(injury.bodyPart || injury.context) && (
          <span className={styles.lineState}>{[injury.bodyPart, injury.context].filter(Boolean).join(' · ')}</span>
        )}
        <ul className={styles.lines} aria-label={`What ${injury.name} does`}>
          {consequenceLines(injury.consequences).map((t, n) => (
            <li key={n}>{t}</li>
          ))}
        </ul>
        {locked.map(name => (
          <p key={name} className={restStyles.muted}>{`The ${name} is locked while this lasts.`}</p>
        ))}
        {injury.cures.length > 0 && (
          <>
            <h4 className={restStyles.subLabel}>Ways to mend it</h4>
            <ul className={styles.lines} aria-label={`Ways to mend ${injury.name}`}>
              {injury.cures.map(c =>
                !('kind' in c) ? (
                  <li key={c.id} className={styles.line}>
                    <span className={styles.lineMain}>
                      <span className={styles.lineTitle}>A rumour</span>
                      <span className={styles.lineState}>{c.hintText}</span>
                    </span>
                  </li>
                ) : (
                  <li key={c.id} className={styles.line}>
                    <span className={styles.lineMain}>
                      <span className={styles.lineTitle}>{titleOf(c)}</span>
                      {c.hintText && <span className={styles.lineState}>{c.hintText}</span>}
                      {cureStatus(c, ctx) && <span className={styles.lineState}>{cureStatus(c, ctx)}</span>}
                      {dmMode && <span className={styles.lineState}>{VISIBILITY_LABELS[c.visibility]}</span>}
                    </span>
                    <span className={restStyles.actions}>
                      {c.kind === 'path' && pathLink(c) && <Link to={pathLink(c)!}>View path</Link>}
                      {dmInjury && (
                        <button
                          type="button"
                          className={styles.smallButton}
                          disabled={action.isPending}
                          onClick={() => action.mutate({ action: 'cure', injuryId: injury.id, cureId: c.id })}
                        >
                          {`Mended by ${titleOf(c)}`}
                        </button>
                      )}
                    </span>
                  </li>
                ),
              )}
            </ul>
          </>
        )}
        {dmInjury && (
          <>
            <CureOfferList campaignId={campaignId} injuries={[dmInjury]} />
            {dmInjury.notes && <p className={restStyles.muted}>{`Your notes: ${dmInjury.notes}`}</p>}
            <span className={restStyles.actions}>
              <button
                type="button"
                className={styles.smallButton}
                disabled={action.isPending}
                onClick={() => action.mutate({ action: 'cure', injuryId: injury.id })}
              >
                {`Mark ${injury.name} as mended`}
              </button>
              <UndoButton campaignId={campaignId} injuryId={injury.id} label={`Take back ${injury.name}`} />
            </span>
          </>
        )}
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
      </span>
    </article>
  );
}

function UndoButton({ campaignId, injuryId, label }: { campaignId: string; injuryId: string; label: string }) {
  const action = useInjuryAction(campaignId);
  return (
    <button
      type="button"
      className={styles.smallButton}
      disabled={action.isPending}
      onClick={() => action.mutate({ action: 'undo', injuryId })}
    >
      {label}
    </button>
  );
}
