// P4-11: the DM rolls one check or save for several characters at once. Each is a roll of its own, made on the server
// with that character's bonus and effects, and logged like any other. A secret roll is one the players never see.
import { useId, useState } from 'react';
import { Button, Input, Toggle } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import { friendlyMessage } from '../../../data/errors';
import type { Party } from '../../../data/party';
import type { PartyGroup } from '../../../data/partyGroups';
import { rollForCharacter, type RollRow } from '../../../data/rolls';
import { SkillSelect } from '../../dialogue/editors';
import styles from './live.module.css';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const signed = (n: number) => (n < 0 ? `- ${-n}` : `+ ${n}`);

interface Outcome {
  name: string;
  roll?: RollRow;
  error?: string;
}

export function RollForParty({
  campaignId,
  groups,
  selectedGroupId,
  party,
  characters,
}: {
  campaignId: string;
  groups: readonly PartyGroup[];
  selectedGroupId: string | null;
  party: Party | null;
  characters: readonly CharacterSummary[];
}) {
  const id = useId();
  const [who, setWho] = useState(selectedGroupId ?? 'party');
  const [kind, setKind] = useState<'check' | 'save'>('check');
  const [key, setKey] = useState('perception');
  const [dc, setDc] = useState('12');
  const [hidden, setHidden] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const memberIds = who === 'party' ? (party?.memberIds ?? []) : (groups.find(g => g.id === who)?.characterIds ?? []);
  const rollers = characters.filter(c => memberIds.includes(c.id));
  const target = Number(dc);
  const targetOk = Number.isInteger(target) && target >= 1 && target <= 40;
  const passed = (outcomes ?? []).filter(o => o.roll?.success).length;
  const rolled = (outcomes ?? []).filter(o => o.roll).length;

  async function rollAll() {
    setRolling(true);
    setOutcomes(null);
    const results = await Promise.allSettled(
      rollers.map(c => rollForCharacter({ campaignId, characterId: c.id, kind, key, target, hidden })),
    );
    setOutcomes(
      results.map((r, i) =>
        r.status === 'fulfilled'
          ? { name: rollers[i].name, roll: r.value }
          : { name: rollers[i].name, error: friendlyMessage(r.reason) },
      ),
    );
    setRolling(false);
  }

  return (
    <form
      aria-labelledby={`${id}-title`}
      className={styles.form}
      onSubmit={e => {
        e.preventDefault();
        void rollAll();
      }}
    >
      <h2 id={`${id}-title`} className={styles.sheetTitle}>
        Roll for party
      </h2>
      <div className={styles.fields}>
        <label className={styles.field}>
          Who rolls
          <select value={who} onChange={e => setWho(e.target.value)} className={styles.select}>
            <option value="party">{party ? `${party.name} (everyone)` : 'The whole party'}</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Check or save
          <select
            value={kind}
            className={styles.select}
            onChange={e => {
              const next = e.target.value as 'check' | 'save';
              setKind(next);
              if (next === 'save' && !ABILITIES.includes(key)) setKey('dex');
            }}
          >
            <option value="check">Check</option>
            <option value="save">Saving throw</option>
          </select>
        </label>
        <div className={styles.field}>
          <label htmlFor={`${id}-key`}>{kind === 'save' ? 'Ability' : 'Skill or ability'}</label>
          <SkillSelect id={`${id}-key`} value={key} onChange={setKey} abilitiesOnly={kind === 'save'} />
        </div>
        <label className={`${styles.field} ${styles.short}`}>
          DC
          <Input type="number" inputMode="numeric" min={1} max={40} value={dc} onChange={e => setDc(e.target.value)} />
        </label>
      </div>
      <Toggle checked={hidden} onChange={setHidden} label="Roll in secret" />
      {rollers.length === 0 && <p className={styles.muted}>Nobody is in that group yet.</p>}
      <Button type="submit" disabled={rolling || rollers.length === 0 || !targetOk}>
        {rolling ? 'Rolling…' : `Roll for ${rollers.length === 1 ? rollers[0].name : `${rollers.length} characters`}`}
      </Button>
      <div role="status" aria-live="polite">
        {outcomes && (
          <>
            {rolled > 0 && <p className={styles.tally}>{`${passed} of ${rolled} succeed`}</p>}
            <ul className={styles.list} aria-label="The rolls">
              {outcomes.map(o => (
                <li key={o.name} className={styles.outcome}>
                  <span className={styles.outcomeName}>{o.name}</span>
                  {o.roll ? (
                    <>
                      <span className={styles.muted}>{`${o.roll.kept} ${signed(o.roll.bonus)}`}</span>
                      <b>{o.roll.total}</b>
                      <span className={o.roll.success ? styles.good : styles.bad}>
                        {o.roll.success ? 'Success' : 'Failure'}
                      </span>
                    </>
                  ) : (
                    <span className={styles.bad}>{o.error}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </form>
  );
}
