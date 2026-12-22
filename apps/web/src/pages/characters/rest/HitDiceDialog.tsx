// P6-3: a player's choice for a short rest: how many Hit Point Dice to spend, with the healing they can expect
// (the rules engine's hitDiceHealing; the server rolls the dice when the rest ends).
import { dieFaces, hitDiceHealing } from '@dnd-manager/rules-engine';
import { useId, useState, type FormEvent } from 'react';
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../components/ui';
import { plural } from '../features/featureUseText';
import styles from './rest.module.css';

interface Props {
  name: string;
  die: string;
  conMod: number;
  /** Hit Point Dice not yet spent. */
  left: number;
  hp: number;
  maxHp: number;
  pending: boolean;
  error: string | null;
  onSubmit: (dice: number) => void;
  onClose: () => void;
}

export function HitDiceDialog({ name, die, conMod, left, hp, maxHp, pending, error, onSubmit, onClose }: Props) {
  const id = useId();
  const [dice, setDice] = useState(Math.min(1, left));
  const valid = Number.isInteger(dice) && dice >= 0 && dice <= left;
  const healing = valid ? hitDiceHealing(die, conMod, dice) : null;
  const missing = Math.max(0, maxHp - hp);
  const sign = conMod >= 0 ? `+ ${conMod}` : `− ${-conMod}`;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (valid) onSubmit(dice);
  }

  return (
    <HandoutDialog title={`${name}: spend Hit Point Dice`} kicker="Short rest" onClose={onClose}>
      <form className={styles.field} onSubmit={submit}>
        <p className={styles.status}>
          {`Each ${die} you spend heals its roll ${sign} (your Constitution modifier), at least 1. You have ${plural(
            left,
            'Hit Point Die',
            'Hit Point Dice',
          )} left and are ${missing === 0 ? 'at full hit points' : `${missing} short of your maximum of ${maxHp}`}.`}
        </p>
        <label htmlFor={`${id}-dice`}>Hit Point Dice to spend</label>
        <Input
          id={`${id}-dice`}
          type="number"
          className={styles.number}
          min={0}
          max={left}
          step={1}
          value={Number.isNaN(dice) ? '' : dice}
          onChange={e => setDice(e.target.valueAsNumber)}
          data-autofocus
        />
        <p role="status" className={styles.muted}>
          {!valid
            ? `Choose from 0 to ${left}.`
            : !healing || dice === 0
              ? 'No dice: you heal nothing, but still gain the short rest’s other benefits.'
              : `About ${healing.average} hit points (${healing.least} to ${healing.most})${
                  healing.most > missing ? `; you regain at most the ${missing} you are missing` : ''
                }.`}
        </p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <Button type="submit" disabled={!valid || pending || !dieFaces(die)}>
            {pending
              ? 'Sending…'
              : dice === 0
                ? 'Spend none'
                : `Spend ${plural(dice, 'Hit Point Die', 'Hit Point Dice')}`}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Not now
          </Button>
        </div>
      </form>
    </HandoutDialog>
  );
}
