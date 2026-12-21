// P5-5: the encounter builder's panels: who fights (the party, allies and monsters from the library), the list of
// combatants with their hidden toggles, and the summary with XP, the danger estimate and the combat's settings.
import {
  DANGER_DISCLAIMER,
  dangerEstimate,
  encounterXp,
  xpPerCharacter,
  type DangerStats,
} from '@dnd-manager/rules-engine';
import { EyeOff, Plus, Trash2, Users } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Button, ICON_PROPS, iconClasses, Input, Tag, Toggle } from '../../components/ui';
import type { CombatSide } from '../../data/combat';
import type { LibraryEntry } from '../../hooks/useEncounter';
import styles from './EncounterBuilder.module.css';
import type { DraftCombatant } from './encounterDraft';

const SIDE_LABEL: Record<CombatSide, string> = { party: 'Party', enemy: 'Enemy', neutral: 'Neutral' };

export interface PartyChoice {
  id: string;
  label: string;
  characterIds: string[];
  mapId: string | null;
}

/** Choose the whole Party or one of its groups, and add their characters. */
export function PartyPicker({
  choices,
  names,
  onAdd,
}: {
  choices: PartyChoice[];
  names: Map<string, string>;
  onAdd: (choice: PartyChoice) => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState('');
  const choice = choices.find(c => c.id === picked) ?? choices[0];
  if (!choice) return <p className={styles.hint}>This campaign has no characters in its Party yet.</p>;
  return (
    <div className={styles.row}>
      <label htmlFor={`${id}-party`} className={styles.field}>
        Characters from
        <select
          id={`${id}-party`}
          className={styles.select}
          value={choice.id}
          onChange={e => setPicked(e.target.value)}
        >
          {choices.map(c => (
            <option key={c.id} value={c.id}>
              {`${c.label} (${c.characterIds.length})`}
            </option>
          ))}
        </select>
      </label>
      <Button
        className={iconClasses.host}
        disabled={choice.characterIds.length === 0}
        onClick={() => onAdd(choice)}
        title={choice.characterIds.map(c => names.get(c) ?? 'Unknown').join(', ')}
      >
        <Users {...ICON_PROPS} className={iconClasses.icon} />
        Add the characters
      </Button>
    </div>
  );
}

/** Search the library and add a number of one creature, as enemies or as allies of the party. */
export function LibraryPicker({
  entries,
  loading,
  onAdd,
}: {
  entries: LibraryEntry[];
  loading: boolean;
  onAdd: (entry: LibraryEntry, count: number, side: CombatSide) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [countText, setCountText] = useState('1');
  const count = Math.min(20, Math.max(1, Math.round(Number(countText) || 1)));
  const [side, setSide] = useState<CombatSide>('enemy');
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter(e => e.name.toLowerCase().includes(q)).slice(0, 12) : [];
  }, [entries, query]);
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <label htmlFor={`${id}-q`} className={styles.field}>
          Search the library
          <Input
            id={`${id}-q`}
            type="search"
            value={query}
            placeholder={loading ? 'Opening the library…' : 'Wolf, Bandit, your own monsters…'}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
        <label htmlFor={`${id}-n`} className={styles.field}>
          How many
          <Input
            id={`${id}-n`}
            type="number"
            min={1}
            max={20}
            value={countText}
            onChange={e => setCountText(e.target.value)}
          />
        </label>
        <label htmlFor={`${id}-side`} className={styles.field}>
          Fights for
          <select
            id={`${id}-side`}
            className={styles.select}
            value={side}
            onChange={e => setSide(e.target.value as CombatSide)}
          >
            <option value="enemy">The enemy</option>
            <option value="party">The party (an ally)</option>
            <option value="neutral">Nobody (neutral)</option>
          </select>
        </label>
      </div>
      {found.length > 0 && (
        <ul className={styles.results} aria-label="Library results">
          {found.map(e => (
            <li key={e.ref}>
              <span>
                <b>{e.name}</b>{' '}
                <span className={styles.meta}>{`CR ${e.challengeRating || '?'} · ${e.xp} XP · ${e.source}`}</span>
              </span>
              <Button variant="ghost" className={iconClasses.host} onClick={() => onAdd(e, count, side)}>
                <Plus {...ICON_PROPS} className={iconClasses.icon} />
                {`Add ${count} ${e.name}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && !loading && found.length === 0 && <p className={styles.hint}>Nothing by that name.</p>}
    </div>
  );
}

/** Everyone in the fight, with a hidden toggle each, where they stand, and a way to take them out again. */
export function CombatantList({
  list,
  chosen,
  onChoose,
  onHidden,
  onRemove,
}: {
  list: readonly DraftCombatant[];
  chosen: string | null;
  onChoose: (key: string | null) => void;
  onHidden: (key: string, hidden: boolean) => void;
  onRemove: (key: string) => void;
}) {
  if (list.length === 0) return <p className={styles.hint}>Nobody yet: add the party and some monsters.</p>;
  return (
    <ul className={styles.combatants} aria-label="Combatants">
      {list.map(c => (
        <li
          key={c.key}
          className={`${styles.combatant} ${chosen === c.key ? styles.chosen : ''}`}
          draggable
          onDragStart={e => e.dataTransfer.setData('text/plain', c.key)}
        >
          <span className={styles.who}>
            <b>{c.name}</b>
            <Tag>{SIDE_LABEL[c.side]}</Tag>
            {c.hidden && <EyeOff {...ICON_PROPS} aria-label="Hidden from the players" />}
          </span>
          <span className={styles.meta}>
            {c.cell ? `Column ${c.cell.x + 1}, row ${c.cell.y + 1}` : 'Not placed'}
            {c.size !== 'medium' ? ` · ${c.size}` : ''}
          </span>
          <span className={styles.combatantActions}>
            <button
              type="button"
              className={styles.textButton}
              aria-pressed={chosen === c.key}
              onClick={() => onChoose(chosen === c.key ? null : c.key)}
            >
              {chosen === c.key ? `Placing ${c.name}: click a square` : `Place ${c.name}`}
            </button>
            <Toggle checked={c.hidden} onChange={on => onHidden(c.key, on)} label={`Hide ${c.name}`} />
            <button
              type="button"
              className={styles.iconButton}
              aria-label={`Remove ${c.name}`}
              onClick={() => onRemove(c.key)}
            >
              <Trash2 {...ICON_PROPS} />
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface SummarySettings {
  surprised: { party: boolean; enemy: boolean };
  groupedInitiative: boolean;
  showMonsterOdds: boolean;
}

/** Total XP and each character's share, the danger estimate with its disclaimer, and the combat's settings. */
export function EncounterSummary({
  list,
  partyStats,
  allyStats,
  monsterStats,
  settings,
  onSettings,
}: {
  list: readonly DraftCombatant[];
  partyStats: DangerStats[];
  allyStats: DangerStats[];
  monsterStats: DangerStats[];
  settings: SummarySettings;
  onSettings: (next: SummarySettings) => void;
}) {
  const characters = list.filter(c => c.kind === 'character');
  const enemies = list.filter(c => c.side === 'enemy');
  const total = encounterXp(enemies);
  const share = xpPerCharacter(total, characters.length);
  const waiting = partyStats.length < characters.length;
  const estimate =
    characters.length + allyStats.length > 0 && enemies.length > 0 && !waiting
      ? dangerEstimate([...partyStats, ...allyStats], monsterStats)
      : null;
  return (
    <div className={styles.stack}>
      <dl className={styles.totals}>
        <div>
          <dt>Total XP</dt>
          <dd>{total.toLocaleString('en-GB')}</dd>
        </div>
        <div>
          <dt>Each character</dt>
          <dd>{characters.length ? `${share.toLocaleString('en-GB')} XP` : 'No characters yet'}</dd>
        </div>
      </dl>
      <section aria-label="Danger estimate" className={styles.danger} data-band={estimate?.band ?? 'none'}>
        <p className={styles.band}>
          {estimate
            ? `Danger: ${estimate.band}`
            : waiting
              ? 'Danger: reading the party’s sheets…'
              : 'Danger: add the party and the enemy to see it'}
        </p>
        {estimate && <p>{estimate.sentence}</p>}
        <p className={styles.disclaimer}>{DANGER_DISCLAIMER}</p>
      </section>
      <div className={styles.toggles}>
        <Toggle
          checked={settings.surprised.party}
          onChange={party => onSettings({ ...settings, surprised: { ...settings.surprised, party } })}
          label="The party is surprised"
        />
        <Toggle
          checked={settings.surprised.enemy}
          onChange={enemy => onSettings({ ...settings, surprised: { ...settings.surprised, enemy } })}
          label="The enemy is surprised"
        />
        <Toggle
          checked={settings.groupedInitiative}
          onChange={groupedInitiative => onSettings({ ...settings, groupedInitiative })}
          label="Grouped Initiative for identical monsters"
        />
        <Toggle
          checked={settings.showMonsterOdds}
          onChange={showMonsterOdds => onSettings({ ...settings, showMonsterOdds })}
          label="Show players their odds against monsters"
        />
      </div>
    </div>
  );
}
