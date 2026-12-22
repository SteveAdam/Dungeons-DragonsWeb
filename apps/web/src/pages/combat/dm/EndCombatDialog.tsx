// P5-10: ending a combat. The DM sees the combat function's summary: the defeated monsters and their XP, the total,
// each Party member's share (and what is left over, as public.award_xp leaves it), and the damage each combatant
// dealt and took. Confirming ends the combat (timed conditions and Concentration end, the sheets keep the final
// numbers) and, if ticked, awards the XP to the Party. Then the monsters' remains: loot for the Party, as an item
// (create_item) or coins (the ledger).
import { useState } from 'react';
import type { EndSummary } from '../../../data/combat';
import { useEndSummary } from '../../../hooks/useCombatEnd';
import { useCreateItem } from '../../../hooks/useItems';
import { useAwardCoins } from '../../../hooks/useParty';
import styles from '../Combat.module.css';
import { n, splitText } from '../endText';
import { DmDialog } from './DmDialog';
import type { DmAction } from './dmText';

export function EndCombatDialog(props: {
  campaignId: string;
  combatId: string;
  version: number;
  busy: boolean;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
}) {
  const [ended, setEnded] = useState<{ summary: EndSummary; awarded: boolean; awardError?: string } | null>(null);
  const summary = useEndSummary(ended ? null : props);
  const [award, setAward] = useState(true);
  const s = ended?.summary ?? summary.data;

  const end = async () => {
    const result = await props.onAction({ action: 'end_combat', args: { awardXp: award && (s?.totalXp ?? 0) > 0 } });
    if (!result) return;
    setEnded({
      summary: (result.summary as EndSummary | undefined) ?? s!,
      awarded: result.awarded === true,
      awardError: typeof result.awardError === 'string' ? result.awardError : undefined,
    });
  };

  return (
    <DmDialog title={ended ? 'The combat is over' : 'End the combat'} onClose={props.onClose} wide>
      <div className={styles.dialogForm}>
        {!s && summary.isPending && <p role="status">Adding up the fight…</p>}
        {summary.error && !s && <p className={styles.error}>{summary.error.message}</p>}
        {s && (
          <>
            <h3 className={styles.dmHeading}>Defeated</h3>
            {s.monsters.length ? (
              <ul className={styles.spellResults} aria-label="Defeated monsters">
                {s.monsters.map(m => (
                  <li key={m.id}>
                    {m.name}: {n(m.xp)} XP
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>No monster was defeated.</p>
            )}
            <p>{splitText(s)}</p>

            <table className={styles.summaryTable} aria-label="Damage dealt and taken">
              <thead>
                <tr>
                  <th scope="col">Combatant</th>
                  <th scope="col">Dealt</th>
                  <th scope="col">Taken</th>
                </tr>
              </thead>
              <tbody>
                {s.combatants.map(c => (
                  <tr key={c.id}>
                    <th scope="row">{c.name}</th>
                    <td>{n(c.dealt)}</td>
                    <td>{n(c.taken)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {s.unsourced > 0 && (
              <p className={styles.muted}>{n(s.unsourced)} damage came from the DM’s controls, not a combatant.</p>
            )}

            {ended ? (
              <>
                <p role="status">
                  {ended.awarded
                    ? `Awarded ${n(ended.summary.totalXp)} XP to the Party.`
                    : ended.awardError
                      ? `The combat ended, but the XP was not awarded: ${ended.awardError}`
                      : 'The combat ended. No XP was awarded.'}
                </p>
                {ended.summary.partyId && (
                  <LootForm campaignId={props.campaignId} partyId={ended.summary.partyId} note={ended.summary.note} />
                )}
              </>
            ) : (
              <>
                {s.totalXp > 0 && (
                  <label className={styles.check}>
                    <input type="checkbox" checked={award} onChange={e => setAward(e.target.checked)} />
                    Award {n(s.totalXp)} XP to the Party (source: encounter)
                  </label>
                )}
                {props.error && <p className={styles.error}>{props.error}</p>}
                <div className={styles.dialogButtons}>
                  <button type="button" className={styles.actionOn} disabled={props.busy} onClick={() => void end()}>
                    End the combat
                  </button>
                  <button type="button" className={styles.action} onClick={props.onClose}>
                    Not yet
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </DmDialog>
  );
}

/** The monsters' remains: an item or coins for the Party. */
export function LootForm({ campaignId, partyId, note }: { campaignId: string; partyId: string; note: string }) {
  const createItem = useCreateItem(campaignId);
  const awardCoins = useAwardCoins(campaignId);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [coins, setCoins] = useState({ cp: '', sp: '', gp: '', pp: '' });
  const [given, setGiven] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);

  const addItem = async () => {
    const q = Math.max(1, Math.min(999, Math.floor(Number(quantity) || 1)));
    setFailed(null);
    try {
      await createItem.mutateAsync({
        campaignId,
        name: name.trim(),
        kind: 'gear',
        definition: {},
        ownerType: 'party',
        ownerId: partyId,
        quantity: q,
        weight: null,
        valueCp: 0,
        rarity: null,
        requiresAttunement: false,
        bound: false,
        srdRef: null,
      });
      setGiven(g => [...g, q > 1 ? `${name.trim()} ×${q}` : name.trim()]);
      setName('');
      setQuantity('1');
    } catch (e) {
      setFailed((e as Error).message);
    }
  };
  const amounts = Object.fromEntries(
    Object.entries(coins).map(([k, v]) => [k, Math.max(0, Math.floor(Number(v) || 0))]),
  ) as Record<'cp' | 'sp' | 'gp' | 'pp', number>;
  const anyCoins = Object.values(amounts).some(v => v > 0);
  const addCoins = async () => {
    setFailed(null);
    try {
      await awardCoins.mutateAsync({
        targetType: 'party',
        targetId: partyId,
        coins: amounts,
        source: 'encounter',
        note,
      });
      const words = (['pp', 'gp', 'sp', 'cp'] as const)
        .filter(k => amounts[k] > 0)
        .map(k => `${amounts[k]} ${k.toUpperCase()}`);
      setGiven(g => [...g, words.join(', ')]);
      setCoins({ cp: '', sp: '', gp: '', pp: '' });
    } catch (e) {
      setFailed((e as Error).message);
    }
  };

  return (
    <form className={styles.dialogForm} aria-label="Add loot" onSubmit={e => e.preventDefault()}>
      <h3 className={styles.dmHeading}>Add loot for the Party</h3>
      <div className={styles.damageRow}>
        <label>
          <span>Item</span>
          <input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          <span>Quantity</span>
          <input inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} />
        </label>
        <button
          type="button"
          className={styles.smallButton}
          disabled={!name.trim() || createItem.isPending}
          onClick={() => void addItem()}
        >
          Give the item
        </button>
      </div>
      <div className={styles.damageRow}>
        {(['pp', 'gp', 'sp', 'cp'] as const).map(k => (
          <label key={k}>
            <span>{k.toUpperCase()}</span>
            <input
              inputMode="numeric"
              value={coins[k]}
              onChange={e => setCoins(c => ({ ...c, [k]: e.target.value }))}
            />
          </label>
        ))}
        <button
          type="button"
          className={styles.smallButton}
          disabled={!anyCoins || awardCoins.isPending}
          onClick={() => void addCoins()}
        >
          Give the coins
        </button>
      </div>
      {failed && <p className={styles.error}>{failed}</p>}
      {given.length > 0 && (
        <p role="status" className={styles.muted}>
          Given to the Party: {given.join('; ')}.
        </p>
      )}
    </form>
  );
}
