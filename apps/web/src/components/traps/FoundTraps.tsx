// P6-11: the traps a player's groups have found on this map, each with how it might be disarmed. Trying sends a check
// request; the DC stays hidden unless the DM shows it, and the roll arrives like any other check.
import { ShieldAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { friendlyMessage } from '../../data/errors';
import type { FoundTrap } from '../../data/traps';
import { Button, ICON_PROPS, iconClasses } from '../ui';
import { disarmWords } from './trapText';
import styles from './traps.module.css';

interface Props {
  traps: readonly FoundTrap[];
  /** The player's own characters in this campaign. */
  characters: readonly { id: string; name: string }[];
  onDisarm: (trapId: string, characterId: string) => void;
  busy: boolean;
  error: unknown;
  /** The trap whose check was just sent, to say so. */
  sentFor: string | null;
}

export function FoundTraps({ traps, characters, onDisarm, busy, error, sentFor }: Props) {
  const id = useId();
  const [who, setWho] = useState('');
  const character = characters.find(c => c.id === who) ?? characters[0] ?? null;
  if (traps.length === 0) return null;
  return (
    <section className={styles.panel} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Traps you have found</h3>
      {characters.length > 1 && (
        <label className={styles.row}>
          Who tries
          <select value={character?.id ?? ''} onChange={e => setWho(e.target.value)}>
            {characters.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ul className={styles.list}>
        {traps.map(t => (
          <li key={t.id} className={styles.item}>
            <span className={styles.itemName}>{t.name}</span>
            <span className={styles.note}>Disarm: {disarmWords(t.disarmCheck, t.disarmTool)}</span>
            {t.disarmCheck && character && (
              <span className={styles.actions}>
                <Button
                  className={iconClasses.host}
                  aria-label={`Disarm ${t.name}`}
                  disabled={busy}
                  onClick={() => onDisarm(t.id, character.id)}
                >
                  <ShieldAlert {...ICON_PROPS} className={iconClasses.icon} />
                  Disarm
                </Button>
              </span>
            )}
            {sentFor === t.id && (
              <span className={styles.note} role="status">
                {character?.name ?? 'Your character'} is trying: roll the check when it appears.
              </span>
            )}
          </li>
        ))}
      </ul>
      {error != null && (
        <p className={styles.note} role="alert">
          {friendlyMessage(error)}
        </p>
      )}
    </section>
  );
}
