// P5-9: casting a spell on the combat screen. Pick a spell (cantrips and prepared spells) and a slot; an area spell is
// placed on the grid (a click or a drag, a corner by column and row, turned with the buttons), and the creatures it
// reaches are listed; a single-target spell takes a target. The function's preview shows the save DC or the odds, or
// why the cast cannot be made. The DM may add or remove targets. Casting spends the slot and the action.
import { useState } from 'react';
import type { SpellAim, SpellOutcome, SpellPreview, ViewCombatant } from '../../data/combat';
import type { CasterSpells, CombatSpellOption } from '../../hooks/useCombatSpells';
import styles from './Combat.module.css';
import { spellOutcomeText } from './combatLogText';
import { aimText, startsFromCaster } from './spellAim';

export interface SpellChoice {
  name: string;
  slotLevel: number | null;
  aim: SpellAim | null;
  /** A single-target spell's target. */
  targetId: string | null;
  /** The DM's own list of targets for an area, replacing the area's. */
  targetIds: string[] | null;
}

const KIND_WORDS = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction', long: 'longer than a turn' };
const ABILITY_WORDS: Record<string, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};
const pct = (p: number) => `${Math.round(p * 100)}%`;

export function CastPanel(props: {
  caster: ViewCombatant;
  combatants: readonly ViewCombatant[];
  isDm: boolean;
  spells: CasterSpells;
  choice: SpellChoice | null;
  onChoice: (choice: SpellChoice | null) => void;
  /** The area's targets as the screen works them out, before the preview answers. */
  areaTargets: readonly ViewCombatant[];
  preview: { data?: SpellPreview; isFetching: boolean; error: Error | null };
  onCast: () => void;
  busy: boolean;
  results: { spell: string; outcomes: SpellOutcome[] } | null;
  onTurn: (by: number) => void;
}) {
  const { caster, spells, choice, preview, busy } = props;
  const [column, setColumn] = useState('');
  const [row, setRow] = useState('');
  const option: CombatSpellOption | undefined = spells.spells.find(s => s.name === choice?.name);

  if (!spells.ready) {
    return (
      <p role="status" className={styles.muted}>
        Opening {caster.name}’s spells…
      </p>
    );
  }
  if (spells.spells.length === 0) return null;

  const slotsFrom = (level: number) =>
    Array.from({ length: 9 }, (_, i) => i + 1).filter(l => l >= level && (spells.slotsLeft[l - 1] ?? 0) > 0);
  const choose = (name: string) => {
    const s = spells.spells.find(x => x.name === name);
    if (!s) return props.onChoice(null);
    props.onChoice({
      name,
      slotLevel: s.level === 0 ? null : (slotsFrom(s.level)[0] ?? s.level),
      aim: null,
      targetId: null,
      targetIds: null,
    });
  };
  const area = !!option?.template;
  const p = preview.data;
  const shown = p?.allowed && p.targets ? p.targets : props.areaTargets.map(t => ({ id: t.id, name: t.name }));
  const visible = props.combatants.filter(c => c.x !== null || props.isDm);
  const turnable =
    option?.template &&
    option.template.shape !== 'emanation' &&
    !['sphere', 'cylinder'].includes(option.template.shape);
  const ready =
    !!option &&
    !busy &&
    !preview.isFetching &&
    !!p?.allowed &&
    (option.manual || (area ? !!choice?.aim || !!choice?.targetIds : !!choice?.targetId));

  return (
    <section className={styles.dialogForm} aria-labelledby="cast-panel">
      <h3 id="cast-panel" className={styles.dmHeading}>
        Cast a spell
      </h3>
      <label>
        <span>Spell</span>
        <select value={choice?.name ?? ''} onChange={e => choose(e.target.value)}>
          <option value="">Choose a spell</option>
          {spells.spells.map(s => (
            <option key={s.name} value={s.name} disabled={s.level > 0 && slotsFrom(s.level).length === 0}>
              {s.name} ({s.level === 0 ? 'cantrip' : `level ${s.level}`}, {KIND_WORDS[s.castingKind]}
              {s.concentration ? ', Concentration' : ''})
            </option>
          ))}
        </select>
      </label>

      {option && choice && (
        <>
          {option.level > 0 && (
            <label>
              <span>Spell slot</span>
              <select
                value={choice.slotLevel ?? ''}
                onChange={e => props.onChoice({ ...choice, slotLevel: Number(e.target.value) })}
              >
                {slotsFrom(option.level).map(l => (
                  <option key={l} value={l}>
                    Level {l} ({spells.slotsLeft[l - 1]} left)
                  </option>
                ))}
              </select>
            </label>
          )}

          {option.template && (
            <div className={styles.dialogForm}>
              <p role="status" className={styles.muted}>
                A {option.template.sizeFt}-foot {option.template.shape}. {aimText(option, choice.aim)}{' '}
                {startsFromCaster(option)
                  ? 'Click the map to point it.'
                  : option.template.shape === 'emanation'
                    ? ''
                    : 'Click or drag on the map to place it.'}
              </p>
              {!startsFromCaster(option) && option.template.shape !== 'emanation' && (
                <div className={styles.damageRow}>
                  <label>
                    <span>Column</span>
                    <input inputMode="numeric" value={column} onChange={e => setColumn(e.target.value)} />
                  </label>
                  <label>
                    <span>Row</span>
                    <input inputMode="numeric" value={row} onChange={e => setRow(e.target.value)} />
                  </label>
                  <button
                    type="button"
                    className={styles.smallButton}
                    onClick={() => {
                      const c = Math.round(Number(column));
                      const r = Math.round(Number(row));
                      if (!Number.isFinite(c) || !Number.isFinite(r) || c < 1 || r < 1) return;
                      // the top left corner of that square
                      props.onChoice({
                        ...choice,
                        aim: { origin: { x: c - 1, y: r - 1 }, direction: choice.aim?.direction ?? 0 },
                      });
                    }}
                  >
                    Place at that square’s top left corner
                  </button>
                </div>
              )}
              {turnable && (
                <div className={styles.buttonWrap}>
                  <button type="button" className={styles.smallButton} onClick={() => props.onTurn(-15)}>
                    Turn left 15°
                  </button>
                  <button type="button" className={styles.smallButton} onClick={() => props.onTurn(15)}>
                    Turn right 15°
                  </button>
                </div>
              )}
              {props.isDm ? (
                <fieldset className={styles.fieldset}>
                  <legend>Targets (the DM may change them)</legend>
                  {visible.map(c => {
                    const list = choice.targetIds ?? shown.map(t => t.id);
                    return (
                      <label key={c.id} className={styles.check}>
                        <input
                          type="checkbox"
                          checked={list.includes(c.id)}
                          onChange={e =>
                            props.onChoice({
                              ...choice,
                              targetIds: e.target.checked ? [...list, c.id] : list.filter(x => x !== c.id),
                            })
                          }
                        />
                        {c.name}
                      </label>
                    );
                  })}
                </fieldset>
              ) : (
                <p className={styles.muted} aria-live="polite">
                  {shown.length ? `In the area: ${shown.map(t => t.name).join(', ')}.` : 'Nobody is in the area.'}
                </p>
              )}
            </div>
          )}

          {!option.template && !option.manual && (
            <label>
              <span>Target</span>
              <select
                value={choice.targetId ?? ''}
                onChange={e => props.onChoice({ ...choice, targetId: e.target.value || null })}
              >
                <option value="">Choose a target</option>
                {visible.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.id === caster.id ? `${c.name} (yourself)` : c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div aria-live="polite" className={styles.muted}>
            {preview.isFetching && <p>Working out the spell…</p>}
            {preview.error && (
              <p className={styles.error}>{preview.error.message || 'The spell could not be checked.'}</p>
            )}
            {p && !p.allowed && <p className={styles.error}>{p.refusal}</p>}
            {p?.allowed && (
              <>
                {p.manual && <p>The DM resolves this spell: casting it logs it and spends the slot.</p>}
                {p.save && (
                  <p>
                    DC {p.save.dc} {ABILITY_WORDS[p.save.ability] ?? p.save.ability} save
                    {p.damageDice ? `, ${p.damageDice} damage` : ''}.
                  </p>
                )}
                {p.attack && (
                  <p>
                    Spell attack {p.attack.bonus >= 0 ? `+${p.attack.bonus}` : p.attack.bonus}
                    {p.attack.chance !== null && p.attack.chance !== undefined
                      ? `: ${pct(p.attack.chance)} to hit`
                      : ''}
                    {p.damageDice ? `, ${p.damageDice} damage` : ''}.{!p.attack.allowed && ` ${p.attack.refusal ?? ''}`}
                  </p>
                )}
                {p.healingDice && <p>Heals {p.healingDice}.</p>}
                {p.concentration && <p>Needs Concentration: it ends any spell you are concentrating on.</p>}
              </>
            )}
          </div>

          <div className={styles.dialogButtons}>
            <button type="button" className={styles.actionOn} disabled={!ready} onClick={props.onCast}>
              Cast {option.name}
            </button>
            <button type="button" className={styles.action} onClick={() => props.onChoice(null)}>
              Cancel
            </button>
          </div>
        </>
      )}

      {props.results && (
        <div aria-live="polite">
          <p className={styles.muted}>{props.results.spell}:</p>
          {props.results.outcomes.length ? (
            <ul className={styles.spellResults} aria-label={`Results of ${props.results.spell}`}>
              {props.results.outcomes.map(o => (
                <li key={o.combatantId}>{spellOutcomeText(props.results!.spell, o)}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>Cast. The DM resolves what it does.</p>
          )}
        </div>
      )}
    </section>
  );
}

/** P5-9: the spell held with Concentration, ending it, and the save that damage brings, with its odds. */
export function ConcentrationBanner(props: {
  combatant: ViewCombatant;
  odds: { dc: number; chance: number } | null;
  busy: boolean;
  onEnd: () => void;
  onRoll: () => void;
}) {
  const { combatant: c, odds } = props;
  const spell = c.concentration?.spellId;
  if (!spell) return null;
  const due = c.concentration?.pendingDc;
  return (
    <section className={styles.concentration} aria-label={`${c.name}’s Concentration`}>
      <p>
        {c.name} is concentrating on <b>{spell}</b>.
      </p>
      {due ? (
        <p role="alert">
          A DC {due} Constitution save is due to keep it
          {odds ? ` (${pct(odds.chance)} chance to succeed)` : ''}.
        </p>
      ) : null}
      <div className={styles.buttonWrap}>
        {due ? (
          <button type="button" className={styles.actionOn} disabled={props.busy} onClick={props.onRoll}>
            Roll {c.name}’s Concentration save
          </button>
        ) : null}
        <button type="button" className={styles.smallButton} disabled={props.busy} onClick={props.onEnd}>
          End Concentration on {spell}
        </button>
      </div>
    </section>
  );
}
