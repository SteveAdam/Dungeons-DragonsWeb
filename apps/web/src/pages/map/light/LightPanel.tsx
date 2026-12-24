// P6-10: the DM's light tools on a map. The ambient light (Bright, Dim, Darkness, or following the clock), a light to
// place (the SRD's Torch, Lamp, Hooded Lantern and Candle, or a custom radius) and the lights already placed, each of
// which can be changed or put out. While this panel is open a click on the map places the light being drawn.
import { LIGHT_PRESETS, type LightPreset } from '@dnd-manager/rules-engine';
import { Lightbulb, Pencil, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Button, ICON_PROPS, iconClasses, Input } from '../../../components/ui';
import {
  AMBIENT_LABEL,
  LIGHT_COLOR_LABEL,
  lightLine,
  pickPreset as pick,
  type LightForm,
} from '../../../components/light/lightText';
import { friendlyMessage } from '../../../data/errors';
import {
  AMBIENT_SETTINGS,
  LIGHT_COLORS,
  lightProblem,
  type AmbientSetting,
  type LightColor,
  type LightDraft,
  type MapLight,
} from '../../../data/light';
import styles from '../travel/travel.module.css';

export type { LightForm } from '../../../components/light/lightText';

interface Props {
  ambient: AmbientSetting;
  /** The ambient light now, in words ("Darkness (night, following the clock)"). */
  ambientText: string;
  lights: readonly MapLight[];
  form: LightForm;
  onForm: (form: LightForm) => void;
  onAmbient: (ambient: AmbientSetting) => void;
  onUpdate: (lightId: string, changes: Pick<LightDraft, 'label' | 'brightFt' | 'dimFt' | 'color'>) => void;
  onRemove: (lightId: string) => void;
  busy: boolean;
  error: unknown;
  /** The map has no scale yet: lights can be placed and described, but not drawn to size. */
  scaleMissing: boolean;
}

export function LightPanel(props: Props) {
  const { form, onForm } = props;
  const id = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const problem = lightProblem(form);

  const setPreset = (preset: LightForm['preset']) =>
    onForm(
      preset === 'custom'
        ? { ...form, preset }
        : { ...form, preset, label: LIGHT_PRESETS[preset].label, ...pick(preset) },
    );
  const number = (value: string) => (value === '' ? 0 : Math.trunc(Number(value)));

  return (
    <section className={styles.panel} aria-label="Light">
      <h3 className={styles.title}>Light</h3>
      <div className={styles.row}>
        <span className={styles.field}>
          <label htmlFor={`${id}-ambient`}>Where no light reaches</label>
          <select
            id={`${id}-ambient`}
            className={styles.select}
            value={props.ambient}
            disabled={props.busy}
            onChange={e => props.onAmbient(e.target.value as AmbientSetting)}
          >
            {AMBIENT_SETTINGS.map(a => (
              <option key={a} value={a}>
                {AMBIENT_LABEL[a]}
              </option>
            ))}
          </select>
        </span>
        <p className={styles.muted}>Now: {props.ambientText}.</p>
      </div>

      <form
        aria-label={editing ? 'Change the light' : 'A light to place'}
        onSubmit={e => {
          e.preventDefault();
          if (!editing || problem) return;
          props.onUpdate(editing, { label: form.label, brightFt: form.brightFt, dimFt: form.dimFt, color: form.color });
          setEditing(null);
        }}
      >
        <div className={styles.row}>
          <span className={styles.field}>
            <label htmlFor={`${id}-preset`}>Light source</label>
            <select
              id={`${id}-preset`}
              className={styles.select}
              value={form.preset}
              onChange={e => setPreset(e.target.value as LightForm['preset'])}
            >
              {(Object.keys(LIGHT_PRESETS) as LightPreset[]).map(p => (
                <option key={p} value={p}>
                  {LIGHT_PRESETS[p].label}
                </option>
              ))}
              <option value="custom">Custom radius</option>
            </select>
          </span>
          <span className={styles.field}>
            <label htmlFor={`${id}-label`}>Name</label>
            <Input id={`${id}-label`} value={form.label} onChange={e => onForm({ ...form, label: e.target.value })} />
          </span>
          <span className={styles.field}>
            <label htmlFor={`${id}-bright`}>Bright Light (ft.)</label>
            <Input
              id={`${id}-bright`}
              type="number"
              min={0}
              max={1000}
              className={styles.number}
              value={form.brightFt}
              onChange={e => onForm({ ...form, preset: 'custom', brightFt: number(e.target.value) })}
            />
          </span>
          <span className={styles.field}>
            <label htmlFor={`${id}-dim`}>Dim Light beyond (ft.)</label>
            <Input
              id={`${id}-dim`}
              type="number"
              min={0}
              max={1000}
              className={styles.number}
              value={form.dimFt}
              onChange={e => onForm({ ...form, preset: 'custom', dimFt: number(e.target.value) })}
            />
          </span>
          <span className={styles.field}>
            <label htmlFor={`${id}-color`}>Colour</label>
            <select
              id={`${id}-color`}
              className={styles.select}
              value={form.color}
              onChange={e => onForm({ ...form, color: e.target.value as LightColor })}
            >
              {LIGHT_COLORS.map(c => (
                <option key={c} value={c}>
                  {LIGHT_COLOR_LABEL[c]}
                </option>
              ))}
            </select>
          </span>
        </div>
        <p className={styles.muted} role="status">
          {problem ??
            (editing
              ? 'Change the light, then save.'
              : `Click the map to place it: ${lightLine(form)}.${props.scaleMissing ? ' Set the map’s scale to see how far it reaches.' : ''}`)}
        </p>
        {editing && (
          <div className={styles.row}>
            <Button type="submit" className={iconClasses.host} disabled={!!problem || props.busy}>
              <Lightbulb {...ICON_PROPS} className={iconClasses.icon} />
              Save the light
            </Button>
            <Button type="button" variant="ghost" className={iconClasses.host} onClick={() => setEditing(null)}>
              <X {...ICON_PROPS} className={iconClasses.icon} />
              Cancel
            </Button>
          </div>
        )}
      </form>

      {props.lights.length > 0 && (
        <ul className={styles.list} aria-label="Lights on this map">
          {props.lights.map(l => (
            <li key={l.id} className={styles.row}>
              <span>{lightLine(l)}</span>
              <Button
                variant="ghost"
                className={iconClasses.host}
                aria-label={`Change ${l.label}`}
                onClick={() => {
                  setEditing(l.id);
                  onForm({ preset: 'custom', label: l.label, brightFt: l.brightFt, dimFt: l.dimFt, color: l.color });
                }}
              >
                <Pencil {...ICON_PROPS} className={iconClasses.icon} />
                Change
              </Button>
              <Button
                variant="ghost"
                className={iconClasses.host}
                aria-label={`Put out ${l.label}`}
                disabled={props.busy}
                onClick={() => props.onRemove(l.id)}
              >
                <Trash2 {...ICON_PROPS} className={iconClasses.icon} />
                Put out
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!!props.error && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(props.error)}
        </p>
      )}
    </section>
  );
}
