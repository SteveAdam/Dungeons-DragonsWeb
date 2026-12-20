// The DM's "Simple short rest", for one character or for the whole Party: what each feature says a Short Rest gives
// back, a Warlock's Pact Magic slots, and effects that last until a short rest end. See simple_short_rest in 0035.
import { useState } from 'react';
import { Button, GameIcon } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { useSimpleShortRest, useSimpleShortRestParty } from '../../../hooks/useFeatures';
import styles from './features.module.css';

const RESTORES = 'feature uses that come back on a short rest, and Pact Magic slots';

export function ShortRestButton({ characterId, name }: { characterId: string; name: string }) {
  const rest = useSimpleShortRest(characterId);
  const [done, setDone] = useState(false);
  return (
    <div className={styles.restActions}>
      <Button
        variant="ghost"
        disabled={rest.isPending}
        onClick={() => {
          setDone(false);
          rest.mutate(undefined, { onSuccess: () => setDone(true) });
        }}
      >
        <GameIcon name="campfire" /> Simple short rest
      </Button>
      <span role="status" className={styles.muted}>
        {rest.isError ? '' : done ? `${name} has rested: ${RESTORES}.` : ''}
      </span>
      {rest.isError && (
        <span role="alert" className={styles.error}>
          {friendlyMessage(rest.error)}
        </span>
      )}
    </div>
  );
}

export function PartyShortRestButton({ campaignId }: { campaignId: string }) {
  const rest = useSimpleShortRestParty(campaignId);
  const [rested, setRested] = useState<number | null>(null);
  return (
    <div className={styles.restActions}>
      <Button
        variant="ghost"
        disabled={rest.isPending}
        onClick={() => {
          setRested(null);
          rest.mutate(undefined, { onSuccess: n => setRested(n) });
        }}
      >
        <GameIcon name="campfire" /> Simple short rest for the party
      </Button>
      <span role="status" className={styles.muted}>
        {rested === null ? '' : `${rested} ${rested === 1 ? 'character has' : 'characters have'} rested: ${RESTORES}.`}
      </span>
      {rest.isError && (
        <span role="alert" className={styles.error}>
          {friendlyMessage(rest.error)}
        </span>
      )}
    </div>
  );
}
