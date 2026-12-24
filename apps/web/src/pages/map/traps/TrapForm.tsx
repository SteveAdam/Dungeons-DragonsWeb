// P6-11: the fields of a trap the DM is placing or changing: its name, shape and size, how it is found, what sets it
// off, how it is disarmed, and its effect (the save, the damage, the conditions and what happens). The effect and the
// notes are the DM's alone: players never receive them.
import {
  ABILITY_KEYS,
  ABILITY_LABELS,
  CONDITIONS,
  DAMAGE_TYPES,
  SKILL_KEYS,
  SKILLS,
  type Ability,
  type Condition,
} from '@dnd-manager/rules-engine';
import {
  TRAP_TRIGGERS,
  type TrapDamageType,
  type TrapDraft,
  type TrapShape,
  type TrapTrigger,
} from '@dnd-manager/rules-engine/traps';
import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Button, ICON_PROPS, iconClasses, Input } from '../../../components/ui';
import { conditionName, TRIGGER_WORDS } from '../../../components/traps/trapText';
import traps from '../../../components/traps/traps.module.css';
import styles from '../travel/travel.module.css';

const SHAPE_WORDS: Record<TrapShape, string> = { cell: 'One square', circle: 'Circle', polygon: 'Drawn area' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const whole = (value: string) => (value === '' ? 0 : Math.trunc(Number(value)));

interface Props {
  draft: TrapDraft;
  onDraft: (draft: TrapDraft) => void;
  /** Feet per image pixel, or null when the map has no scale (sizes are then in pixels). */
  ftPerPx: number | null;
}

export function TrapForm({ draft, onDraft, ftPerPx }: Props) {
  const id = useId();
  const set = (changes: Partial<TrapDraft>) => onDraft({ ...draft, ...changes });
  const effect = draft.effect;
  const setEffect = (changes: Partial<TrapDraft['effect']>) => set({ effect: { ...effect, ...changes } });
  // a square is sized by its side, a circle by its radius
  const span = draft.shape === 'cell' ? 2 : 1;
  const unit = ftPerPx ? 'ft.' : 'pixels';
  const size = Math.round(draft.radius * span * (ftPerPx ?? 1));
  const setSize = (n: number) => set({ radius: Math.max(1, n / span / (ftPerPx ?? 1)) });

  return (
    <div className={traps.panel}>
      <div className={traps.row}>
        <label>
          Name
          <Input value={draft.name} maxLength={60} onChange={e => set({ name: e.target.value })} />
        </label>
        <label>
          Shape
          <select
            className={styles.select}
            value={draft.shape}
            onChange={e => set({ shape: e.target.value as TrapShape })}
          >
            {(Object.keys(SHAPE_WORDS) as TrapShape[]).map(s => (
              <option key={s} value={s}>
                {SHAPE_WORDS[s]}
              </option>
            ))}
          </select>
        </label>
        {draft.shape !== 'polygon' && (
          <label>
            {draft.shape === 'cell' ? `Side (${unit})` : `Radius (${unit})`}
            <Input
              type="number"
              min={1}
              className={traps.small}
              value={size}
              onChange={e => setSize(whole(e.target.value))}
            />
          </label>
        )}
        <label>
          Goes off by
          <select
            className={styles.select}
            value={draft.trigger}
            onChange={e => set({ trigger: e.target.value as TrapTrigger })}
          >
            {TRAP_TRIGGERS.map(t => (
              <option key={t} value={t}>
                {TRIGGER_WORDS[t]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className={traps.fieldset}>
        <legend>Finding it</legend>
        <div className={traps.row}>
          <label>
            Check
            <select
              className={styles.select}
              value={draft.detect.skill}
              onChange={e =>
                set({ detect: { ...draft.detect, skill: e.target.value as 'perception' | 'investigation' } })
              }
            >
              <option value="perception">Wisdom (Perception)</option>
              <option value="investigation">Intelligence (Investigation)</option>
            </select>
          </label>
          <label>
            DC
            <Input
              type="number"
              min={1}
              max={30}
              className={traps.small}
              value={draft.detect.dc}
              onChange={e => set({ detect: { ...draft.detect, dc: whole(e.target.value) } })}
            />
          </label>
          <label className={traps.check}>
            <input
              type="checkbox"
              checked={draft.detect.passive}
              onChange={e => set({ detect: { ...draft.detect, passive: e.target.checked } })}
            />
            A passive score notices it
          </label>
        </div>
      </fieldset>

      <fieldset className={traps.fieldset}>
        <legend>Disarming it</legend>
        <label className={`${traps.row} ${traps.check}`}>
          <input
            type="checkbox"
            checked={!!draft.disarm}
            onChange={e =>
              set({
                disarm: e.target.checked
                  ? { skill: 'sleightOfHand', dc: 15, tool: "Thieves' Tools", showOdds: false }
                  : null,
              })
            }
          />
          A check can disarm it
        </label>
        {draft.disarm && (
          <div className={traps.row}>
            <label>
              Check
              <select
                className={styles.select}
                value={draft.disarm.skill}
                onChange={e => set({ disarm: { ...draft.disarm!, skill: e.target.value as Ability } })}
              >
                {SKILL_KEYS.map(k => (
                  <option key={k} value={k}>
                    {SKILLS[k].label}
                  </option>
                ))}
                {ABILITY_KEYS.map(a => (
                  <option key={a} value={a}>
                    {ABILITY_LABELS[a].label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              DC
              <Input
                type="number"
                min={1}
                max={30}
                className={traps.small}
                value={draft.disarm.dc}
                onChange={e => set({ disarm: { ...draft.disarm!, dc: whole(e.target.value) } })}
              />
            </label>
            <label>
              Tool (optional)
              <Input
                value={draft.disarm.tool ?? ''}
                maxLength={60}
                onChange={e =>
                  set({ disarm: { ...draft.disarm!, tool: e.target.value === '' ? null : e.target.value } })
                }
              />
            </label>
            <label className={traps.check}>
              <input
                type="checkbox"
                checked={draft.disarm.showOdds}
                onChange={e => set({ disarm: { ...draft.disarm!, showOdds: e.target.checked } })}
              />
              Show players the DC and their odds
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className={traps.fieldset}>
        <legend>What it does (only you see this)</legend>
        <div className={traps.row}>
          <label>
            Save
            <select
              className={styles.select}
              value={effect.save?.ability ?? ''}
              onChange={e =>
                setEffect({
                  save: e.target.value
                    ? {
                        ability: e.target.value as Ability,
                        dc: effect.save?.dc ?? 13,
                        onSuccess: effect.save?.onSuccess ?? 'half',
                      }
                    : null,
                })
              }
            >
              <option value="">No save</option>
              {ABILITY_KEYS.map(a => (
                <option key={a} value={a}>
                  {ABILITY_LABELS[a].label}
                </option>
              ))}
            </select>
          </label>
          {effect.save && (
            <>
              <label>
                DC
                <Input
                  type="number"
                  min={1}
                  max={30}
                  className={traps.small}
                  value={effect.save.dc}
                  onChange={e => setEffect({ save: { ...effect.save!, dc: whole(e.target.value) } })}
                />
              </label>
              <label>
                On a success
                <select
                  className={styles.select}
                  value={effect.save.onSuccess}
                  onChange={e => setEffect({ save: { ...effect.save!, onSuccess: e.target.value as 'none' | 'half' } })}
                >
                  <option value="half">Half damage</option>
                  <option value="none">Nothing happens</option>
                </select>
              </label>
            </>
          )}
        </div>
        {effect.damage.map((d, i) => (
          <div key={i} className={traps.row}>
            <label>
              Damage dice
              <Input
                id={`${id}-dice-${i}`}
                value={d.dice}
                className={traps.small}
                onChange={e =>
                  setEffect({ damage: effect.damage.map((x, j) => (j === i ? { ...x, dice: e.target.value } : x)) })
                }
              />
            </label>
            <label>
              Type
              <select
                className={styles.select}
                value={d.type}
                onChange={e =>
                  setEffect({
                    damage: effect.damage.map((x, j) =>
                      j === i ? { ...x, type: e.target.value as TrapDamageType } : x,
                    ),
                  })
                }
              >
                {DAMAGE_TYPES.map(t => (
                  <option key={t} value={t}>
                    {capital(t)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="ghost"
              className={iconClasses.host}
              aria-label={`Remove the ${d.dice} damage`}
              onClick={() => setEffect({ damage: effect.damage.filter((_x, j) => j !== i) })}
            >
              <Trash2 {...ICON_PROPS} className={iconClasses.icon} />
              Remove
            </Button>
          </div>
        ))}
        {effect.damage.length < 4 && (
          <div className={traps.row}>
            <Button
              type="button"
              variant="ghost"
              className={iconClasses.host}
              onClick={() => setEffect({ damage: [...effect.damage, { dice: '1d6', type: 'piercing' }] })}
            >
              <Plus {...ICON_PROPS} className={iconClasses.icon} />
              Add damage
            </Button>
          </div>
        )}
        <fieldset className={traps.fieldset}>
          <legend>Conditions on a failed save (or on everyone, with no save)</legend>
          <div className={traps.conditions}>
            {CONDITIONS.map(c => (
              <label key={c} className={traps.check}>
                <input
                  type="checkbox"
                  checked={effect.conditions.includes(c)}
                  onChange={e =>
                    setEffect({
                      conditions: e.target.checked
                        ? [...effect.conditions, c as Condition]
                        : effect.conditions.filter(x => x !== c),
                    })
                  }
                />
                {conditionName(c)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={traps.panel}>
          What happens
          <textarea
            className={styles.select}
            rows={2}
            maxLength={500}
            value={effect.text}
            onChange={e => setEffect({ text: e.target.value })}
          />
        </label>
        <label className={traps.panel}>
          Notes
          <textarea
            className={styles.select}
            rows={2}
            maxLength={1000}
            value={draft.notes}
            onChange={e => set({ notes: e.target.value })}
          />
        </label>
      </fieldset>
    </div>
  );
}
