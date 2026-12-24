// P6-10: the DM's Hazards panel. Pick a hazard and the characters it reaches; the panel works out what the SRD says
// happens to each, asks for the saves through the check request flow, and applies the damage or Exhaustion through
// the roll function, which logs it. A fall's dice are rolled on the server.
import { TriangleAlert, Send, Skull } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { friendlyMessage } from '../../data/errors';
import { HAZARDS, type HazardKind, type HazardResult } from '../../data/hazards';
import { useApplyHazard, useHazardLog, useHazardSubjects, useOfferHazardSave } from '../../hooks/useHazards';
import { Button, ICON_PROPS, iconClasses, Input } from '../ui';
import { DEFAULT_PARAMS, HAZARD_LABEL, outcomeFor, resultLine, type HazardParams } from './hazardText';
import styles from './hazards.module.css';

const SAVE_HAZARDS: readonly HazardKind[] = ['cold', 'heat', 'hunger'];

export function HazardsPanel({ campaignId, initial = 'fall' }: { campaignId: string; initial?: HazardKind }) {
  const id = useId();
  const subjects = useHazardSubjects(campaignId);
  const log = useHazardLog(campaignId);
  const apply = useApplyHazard(campaignId);
  const offer = useOfferHazardSave(campaignId);
  const [hazard, setHazard] = useState<HazardKind>(initial);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [chosenParams, setParams] = useState<HazardParams>(DEFAULT_PARAMS);
  // the armour read from each sheet, until the DM corrects it
  const [armorOverride, setArmorOverride] = useState<ReadonlySet<string> | null>(null);
  const [hour, setHour] = useState(1);
  const [halved, setHalved] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [levels, setLevels] = useState(1);
  const [results, setResults] = useState<HazardResult[] | null>(null);
  const [offered, setOffered] = useState<string | null>(null);

  // a suggestion from the weather card arrives as a new initial hazard (state adjusted while rendering, not in an effect)
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setHazard(initial);
  }
  const list = useMemo(() => subjects.data ?? [], [subjects.data]);
  const sheetArmor = useMemo(() => new Set(list.filter(s => s.mediumOrHeavyArmor).map(s => s.id)), [list]);
  const params: HazardParams = { ...chosenParams, armored: armorOverride ?? sheetArmor };

  const toggle = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };
  const picked = list.filter(s => chosen.has(s.id));
  const outcomes = picked.map(s => ({ who: s, out: outcomeFor(hazard, s, params, hour) }));
  const saves = outcomes.filter(o => o.out.save);
  const asksSave = SAVE_HAZARDS.includes(hazard) && saves.length > 0;
  const number = (value: string, max: number) => Math.max(0, Math.min(max, Number(value) || 0));
  const set = <K extends keyof HazardParams>(key: K, value: HazardParams[K]) =>
    setParams(p => ({ ...p, [key]: value }));

  function changeHazard(next: HazardKind) {
    setHazard(next);
    setFailed(new Set());
    setResults(null);
    setOffered(null);
    setHour(1);
  }

  function askForSaves() {
    // one request per roll mode: characters in Medium or Heavy armour roll extreme heat with Disadvantage
    const groups = new Map<string, typeof saves>();
    for (const s of saves) {
      const k = `${s.out.save!.dc}:${s.out.save!.disadvantage}`;
      groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    const prompt =
      hazard === 'hunger'
        ? 'Too little food today: Constitution save or 1 Exhaustion level'
        : `${HAZARD_LABEL[hazard]}, hour ${hour}: Constitution save or 1 Exhaustion level`;
    for (const group of groups.values()) {
      const save = group[0].out.save!;
      offer.mutate(
        {
          characterIds: group.map(g => g.who.id),
          key: 'con',
          kind: 'save',
          dc: save.dc,
          mode: save.disadvantage ? 'disadvantage' : 'normal',
          reason: save.reason,
          showOdds: true,
          prompt,
          npcId: null,
        },
        { onSuccess: () => setOffered(`Asked ${group.map(g => g.who.name).join(', ')} for a DC ${save.dc} save.`) },
      );
    }
  }

  function applyNow() {
    const targets = picked.flatMap(s => {
      if (hazard === 'fall') return [{ characterId: s.id, exhaustion: 0, halved: halved.has(s.id) }];
      const out = outcomeFor(hazard, s, params, hour);
      const exhaustion =
        hazard === 'suffocation' ? levels : out.autoExhaustion + (out.save && failed.has(s.id) ? 1 : 0);
      return exhaustion > 0 ? [{ characterId: s.id, exhaustion }] : [];
    });
    apply.mutate(
      {
        hazard,
        targets,
        heightFt: hazard === 'fall' ? params.heightFt : undefined,
        intoLiquid: hazard === 'fall' ? params.intoLiquid : undefined,
        note: outcomes[0]?.out.text.slice(0, 300) ?? '',
      },
      { onSuccess: setResults },
    );
  }

  const applyLabel =
    hazard === 'fall'
      ? 'Roll the damage and apply'
      : hazard === 'suffocation'
        ? `Apply ${levels} Exhaustion ${levels === 1 ? 'level' : 'levels'}`
        : asksSave
          ? 'Apply Exhaustion to those who failed'
          : 'Apply';
  const nothingToApply =
    picked.length === 0 ||
    (hazard !== 'fall' &&
      hazard !== 'suffocation' &&
      !outcomes.some(o => o.out.autoExhaustion > 0 || (o.out.save && failed.has(o.who.id))));

  return (
    <section className={styles.panel} aria-label="Hazards" id="hazards">
      <h3 className={styles.title}>
        <TriangleAlert {...ICON_PROPS} /> Hazards
      </h3>
      <div className={styles.row}>
        <span className={styles.field}>
          <label htmlFor={`${id}-hazard`}>Hazard</label>
          <select
            id={`${id}-hazard`}
            className={styles.select}
            value={hazard}
            onChange={e => changeHazard(e.target.value as HazardKind)}
          >
            {HAZARDS.map(h => (
              <option key={h} value={h}>
                {HAZARD_LABEL[h]}
              </option>
            ))}
          </select>
        </span>
        {hazard === 'fall' && (
          <>
            <span className={styles.field}>
              <label htmlFor={`${id}-height`}>Height (ft.)</label>
              <Input
                id={`${id}-height`}
                type="number"
                min={0}
                className={styles.number}
                value={params.heightFt}
                onChange={e => set('heightFt', number(e.target.value, 10000))}
              />
            </span>
            <label className={styles.check}>
              <input type="checkbox" checked={params.intoLiquid} onChange={e => set('intoLiquid', e.target.checked)} />
              Into water or another liquid
            </label>
          </>
        )}
        {(hazard === 'cold' || hazard === 'heat') && (
          <>
            <span className={styles.field}>
              <label htmlFor={`${id}-hours`}>Hours exposed</label>
              <Input
                id={`${id}-hours`}
                type="number"
                min={1}
                max={72}
                className={styles.number}
                value={params.hours}
                onChange={e => {
                  const h = Math.max(1, number(e.target.value, 72));
                  set('hours', h);
                  setHour(x => Math.min(x, h));
                }}
              />
            </span>
            <span className={styles.field}>
              <label htmlFor={`${id}-hour`}>Save for hour</label>
              <Input
                id={`${id}-hour`}
                type="number"
                min={1}
                max={params.hours}
                className={styles.number}
                value={hour}
                onChange={e => setHour(Math.max(1, Math.min(params.hours, Number(e.target.value) || 1)))}
              />
            </span>
          </>
        )}
        {hazard === 'heat' && (
          <label className={styles.check}>
            <input type="checkbox" checked={params.hasWater} onChange={e => set('hasWater', e.target.checked)} />
            Drinkable water to hand
          </label>
        )}
        {hazard === 'thirst' && (
          <span className={styles.field}>
            <label htmlFor={`${id}-water`}>Water each drank today (gallons)</label>
            <Input
              id={`${id}-water`}
              type="number"
              min={0}
              step="0.25"
              className={styles.number}
              value={params.gallons}
              onChange={e => set('gallons', number(e.target.value, 100))}
            />
          </span>
        )}
        {hazard === 'hunger' && (
          <>
            <span className={styles.field}>
              <label htmlFor={`${id}-food`}>Food each ate today (pounds)</label>
              <Input
                id={`${id}-food`}
                type="number"
                min={0}
                step="0.25"
                className={styles.number}
                value={params.pounds}
                onChange={e => set('pounds', number(e.target.value, 100))}
              />
            </span>
            <span className={styles.field}>
              <label htmlFor={`${id}-days`}>Days in a row without food</label>
              <Input
                id={`${id}-days`}
                type="number"
                min={0}
                className={styles.number}
                value={params.daysWithoutFood}
                onChange={e => set('daysWithoutFood', number(e.target.value, 365))}
              />
            </span>
          </>
        )}
        {hazard === 'suffocation' && (
          <span className={styles.field}>
            <label htmlFor={`${id}-levels`}>Turns out of breath (1 level each)</label>
            <Input
              id={`${id}-levels`}
              type="number"
              min={1}
              max={6}
              className={styles.number}
              value={levels}
              onChange={e => setLevels(Math.max(1, number(e.target.value, 6)))}
            />
          </span>
        )}
      </div>

      <fieldset className={styles.who}>
        <legend>Who it reaches</legend>
        {subjects.isPending && <p className={styles.muted}>Loading the characters…</p>}
        {list.length === 0 && !subjects.isPending && (
          <p className={styles.muted}>This campaign has no characters yet.</p>
        )}
        <ul className={styles.list}>
          {list.map(s => {
            const on = chosen.has(s.id);
            const out = on ? outcomeFor(hazard, s, params, hour) : null;
            return (
              <li key={s.id} className={styles.subject}>
                <label className={styles.check}>
                  <input type="checkbox" checked={on} onChange={() => setChosen(c => toggle(c, s.id))} />
                  {s.name}
                  <span className={styles.muted}>
                    {` · ${s.hp.current}/${s.hp.max} hit points${s.hp.temp ? ` (+${s.hp.temp})` : ''} · Exhaustion ${s.exhaustion}`}
                  </span>
                </label>
                {out && (
                  <div className={styles.detail}>
                    <p>{out.text}</p>
                    <div className={styles.row}>
                      {hazard === 'fall' && params.intoLiquid && (
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={halved.has(s.id)}
                            onChange={() => setHalved(h => toggle(h, s.id))}
                          />
                          Made the DC 15 check (half damage)
                        </label>
                      )}
                      {(hazard === 'cold' || hazard === 'heat') && (
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={params.resistant.has(s.id)}
                            onChange={() => set('resistant', toggle(params.resistant, s.id))}
                          />
                          {`Resistance or Immunity to ${hazard === 'cold' ? 'Cold' : 'Fire'} damage`}
                        </label>
                      )}
                      {hazard === 'heat' && (
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={params.armored.has(s.id)}
                            onChange={() => setArmorOverride(toggle(params.armored, s.id))}
                          />
                          Medium or Heavy armour
                        </label>
                      )}
                      {out.save && (
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={failed.has(s.id)}
                            onChange={() => setFailed(f => toggle(f, s.id))}
                          />
                          Failed the save
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className={styles.row}>
        {asksSave && (
          <Button
            type="button"
            variant="ghost"
            className={iconClasses.host}
            disabled={offer.isPending}
            onClick={askForSaves}
          >
            <Send {...ICON_PROPS} className={iconClasses.icon} />
            Ask for the save
          </Button>
        )}
        <Button
          type="button"
          className={iconClasses.host}
          disabled={nothingToApply || apply.isPending}
          onClick={applyNow}
        >
          <Skull {...ICON_PROPS} className={iconClasses.icon} />
          {applyLabel}
        </Button>
      </div>
      {offered && (
        <p role="status" className={styles.muted}>
          {offered}
        </p>
      )}
      {!!(apply.error ?? offer.error) && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(apply.error ?? offer.error)}
        </p>
      )}
      {results && (
        <ul className={styles.list} aria-label="What the hazard did" role="status">
          {results.map(r => (
            <li key={r.characterId}>{resultLine(r)}</li>
          ))}
        </ul>
      )}
      {(log.data?.length ?? 0) > 0 && (
        <details className={styles.log}>
          <summary>Recent hazards</summary>
          <ul className={styles.list}>
            {log.data!.map(e => (
              <li key={e.id}>
                {resultLine({
                  characterId: e.characterId,
                  name: `${HAZARD_LABEL[e.hazard]}, ${e.characterName}`,
                  damage: e.damage,
                  hpBefore: e.hpBefore,
                  hpAfter: e.hpAfter,
                  exhaustionBefore: e.exhaustionBefore,
                  exhaustionAfter: e.exhaustionAfter,
                  conditionsAdded: e.conditionsAdded,
                  dead: e.details.dead === true,
                  rolls: Array.isArray(e.details.rolls) ? (e.details.rolls as number[]) : undefined,
                })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
