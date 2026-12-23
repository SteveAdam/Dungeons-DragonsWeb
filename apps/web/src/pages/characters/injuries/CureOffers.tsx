// P6-8, DM only: the "Cure this injury?" prompts. A matching spell cast in the campaign, or a completed linked path,
// raises one; one click cures the injury (unlocking its items and clearing its odds reasons), another sets it aside.
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import type { DmInjury } from '../../../data/injuries';
import { useInjuriesDm, useInjuryAction } from '../../../hooks/useInjuries';
import restStyles from '../rest/rest.module.css';
import styles from '../paths/paths.module.css';

/** The open prompts of some injuries, each with its two buttons. */
export function CureOfferList({
  campaignId,
  injuries,
  showCharacter = false,
}: {
  campaignId: string;
  injuries: readonly DmInjury[];
  showCharacter?: boolean;
}) {
  const action = useInjuryAction(campaignId);
  const offers = injuries.flatMap(i => (i.status === 'active' ? i.offers.map(o => ({ injury: i, offer: o })) : []));
  if (offers.length === 0) return null;
  return (
    <>
      <ul className={styles.lines} aria-label="Cure this injury?">
        {offers.map(({ injury, offer }) => (
          <li key={offer.id} className={styles.line}>
            <span className={styles.lineMain}>
              <span className={styles.lineTitle}>Cure this injury?</span>
              <span className={styles.lineState}>{offer.message}</span>
              {showCharacter && (
                <Link to={`/campaigns/${campaignId}/characters/${injury.characterId}`}>
                  {`Open ${injury.characterName}`}
                </Link>
              )}
            </span>
            <span className={restStyles.actions}>
              <Button
                disabled={action.isPending}
                onClick={() => action.mutate({ action: 'cure', injuryId: injury.id, offerId: offer.id })}
              >
                {`Cure ${injury.name}`}
              </Button>
              <Button
                variant="ghost"
                disabled={action.isPending}
                onClick={() => action.mutate({ action: 'dismiss', offerId: offer.id })}
              >
                Not now
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {action.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}
    </>
  );
}

/** The Party tab's box: every open prompt in the campaign. */
export function CureOffers({ campaignId }: { campaignId: string }) {
  const id = useId();
  const injuries = useInjuriesDm(campaignId);
  const open = (injuries.data ?? []).some(i => i.status === 'active' && i.offers.length > 0);
  return (
    <section className={restStyles.box} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={restStyles.label}>
        Injuries to mend
      </h3>
      {injuries.isError ? (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(injuries.error)}
        </p>
      ) : injuries.isPending ? (
        <p role="status" className={restStyles.status}>
          Reading the injuries…
        </p>
      ) : open ? (
        <CureOfferList campaignId={campaignId} injuries={injuries.data} showCharacter />
      ) : (
        <p className={restStyles.muted}>
          Nothing to confirm. When a matching spell is cast or a linked path completes, it asks here.
        </p>
      )}
    </section>
  );
}
