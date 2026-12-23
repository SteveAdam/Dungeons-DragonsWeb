// P1-7: the read-only Sheet tab. Every number comes from computeSheet in the rules engine; this page only lays
// them out. Tapping a save, skill or attack opens the odds popup, which shows the server's own preview of the roll
// (P2-2) and rolls through the roll Edge Function: the bonus is never sent from here.
import { computeSheet, knownSpellsOf, withoutRequirements, type ComputedRoll } from '@dnd-manager/rules-engine';
import {
  Backpack,
  BookOpen,
  ChevronRight,
  Dices,
  Route,
  ScrollText,
  Swords,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import { lazy, Suspense, useId, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { OddsPopup, type OddsCheck } from '../../components/odds/OddsPopup';
import {
  Cell,
  ICON_PROPS,
  IconLink,
  Input,
  PageGrid,
  Paper,
  RibbonTabs,
  SectionTitle,
  Tag,
  Toggle,
} from '../../components/ui';
import { friendlyMessage } from '../../data/errors';
import { rollForCharacter, type CharacterRollRequest } from '../../data/rolls';
import { ClockWidget } from '../../components/ClockWidget';
import { useCampaign } from '../../hooks/useCampaigns';
import {
  useCharacter,
  useCharacterEffects,
  useEffectSecrets,
  useRemoveEffect,
  useRollPreview,
} from '../../hooks/useCharacters';
import { useDmMode } from '../../hooks/useDmMode';
import { useMyInjuries } from '../../hooks/useInjuries';
import { engineInjury } from '../../data/injuries';
import { useCharacterItems } from '../../hooks/useItems';
import { useDetails } from '../../hooks/useSpells';
import { listSrdClasses, listSrdSpells } from '../../data/srd';
import { useQuery } from '@tanstack/react-query';
import type { LevelUpClass } from '@dnd-manager/rules-engine';
import { useMembers, useMyRole } from '../../hooks/useMembers';
import { durationText, timeLeft } from '../../lib/gameClock';
import { useShowDmIndicator } from '../../state/dmIndicator';
import { usePlayerShell } from '../../hooks/usePlayerShell';
import { ReadOnly } from '../../components/ReadOnly';
import { HerePanel } from './here/HerePanel';
import styles from './CharacterSheetPage.module.css';
import { EffectsTool } from './EffectsTool';
import { FeatureUses } from './features/FeatureUses';
import { ShortRestButton } from './features/ShortRestButton';
import { PackTab } from './pack/PackTab';
import { DetailsTab } from './spells/DetailsTab';
import { SpellsTab } from './spells/SpellsTab';

// P6-3, P6-4: the rest and downtime boxes load on their own, to keep the first download small (check:bundle)
const RestPanel = lazy(() => import('./rest/RestPanel').then(m => ({ default: m.RestPanel })));
const DowntimePanel = lazy(() => import('./downtime/DowntimePanel').then(m => ({ default: m.DowntimePanel })));
// P6-6: the Paths tab loads on its own
const PathsTab = lazy(() => import('./paths/PathsTab').then(m => ({ default: m.PathsTab })));
// P6-8: the Injuries card (and the DM's apply dialog) load on their own
const InjuriesCard = lazy(() => import('./injuries/InjuriesCard').then(m => ({ default: m.InjuriesCard })));

const TABS = [
  { id: 'sheet', label: 'Sheet', icon: ScrollText },
  { id: 'details', label: 'Details', icon: UserRound },
  { id: 'spells', label: 'Spells', icon: BookOpen },
  { id: 'pack', label: 'Pack', icon: Backpack },
  { id: 'paths', label: 'Paths', icon: Route },
];
const OPEN_TABS = ['sheet', 'pack', 'details', 'spells', 'paths'];
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);
const thousands = (n: number) => n.toLocaleString('en');

export function CharacterSheetPage() {
  const id = useId();
  const { campaignId = '', characterId = '', tab } = useParams();
  const navigate = useNavigate();
  const activeTab = tab ?? 'sheet';
  const campaign = useCampaign(campaignId);
  const { isDm, dmMode, setDmMode } = useDmMode(campaignId);
  useShowDmIndicator(dmMode);
  const character = useCharacter(characterId);
  const effects = useCharacterEffects(characterId);
  // P2-7: the equipped items make the armour class, the attacks and their effects
  const items = useCharacterItems(characterId);
  // P6-8: injuries lock items, lower numbers and give disadvantage (the roll server applies them again)
  const injuries = useMyInjuries(characterId);
  const effectIds = useMemo(() => (effects.data ?? []).map(e => e.id), [effects.data]);
  const secrets = useEffectSecrets(characterId, effectIds, dmMode);
  const remove = useRemoveEffect(characterId);
  const members = useMembers(campaignId);
  // P4-10: a spectator reads their sheet and changes nothing
  const readOnly = useMyRole(campaignId).data === 'spectator';
  // P4-11: in the phone shell the Here tab is in the bottom navigation, and opens over this page only with no map yet
  const { shell } = usePlayerShell(campaignId);
  const hereAsked = useSearchParams()[0].has('here');
  const needsStats = campaign.data?.settings?.itemStatRequirements !== false;
  const gameSeconds = campaign.data?.gameSeconds ?? 0;
  const clock = useMemo(() => ({ seconds: gameSeconds }), [gameSeconds]);
  const [dc, setDc] = useState('');
  const [ac, setAc] = useState('');
  const [odds, setOdds] = useState<{ request: CharacterRollRequest; check: OddsCheck; anchor: HTMLElement } | null>(
    null,
  );

  const sheet = useMemo(() => {
    if (!character.data || !items.data) return null;
    const all = { sheet: character.data.sheet, items: items.data };
    const gear = needsStats ? all : withoutRequirements(all);
    return computeSheet(
      gear.sheet,
      effects.data ?? [],
      clock,
      undefined,
      gear.items,
      (injuries.data ?? []).map(engineInjury),
    );
  }, [character.data, effects.data, items.data, clock, needsStats, injuries.data]);

  // P2-11: the Spells tab is for casters only; it needs the class table and the spell list
  const isCaster = !!character.data?.sheet.spellcastingAbility;
  const tabs = TABS.filter(t => t.id !== 'spells' || isCaster);
  const wantsSpells = activeTab === 'spells' && isCaster;
  const classes = useQuery({
    queryKey: ['srd', 'classes'],
    queryFn: listSrdClasses,
    staleTime: Infinity,
    enabled: wantsSpells,
  });
  const spellList = useQuery({
    queryKey: ['srd', 'spells'],
    queryFn: listSrdSpells,
    staleTime: Infinity,
    enabled: wantsSpells,
  });
  // the Details tab owns the alignment once it has one
  const details = useDetails(characterId);

  const campaignName = campaign.data?.name ?? 'Campaign';
  const crumb = (
    <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
      <IconLink to={`/campaigns/${campaignId}/characters`} icon={Swords}>
        {campaignName}
      </IconLink>
      <ChevronRight {...ICON_PROPS} className={styles.crumbSep} />
      <span aria-current="page">{character.data?.name ?? 'Character'}</span>
    </nav>
  );

  if (!OPEN_TABS.includes(activeTab)) {
    return <Navigate to={`/campaigns/${campaignId}/characters/${characterId}`} replace />;
  }
  if (activeTab === 'spells' && character.data && !isCaster) {
    return <Navigate to={`/campaigns/${campaignId}/characters/${characterId}`} replace />;
  }
  if (character.isPending || items.isPending) {
    return (
      <main className={styles.page}>
        {crumb}
        <p role="status" className={styles.status}>
          Unfolding the sheet…
        </p>
      </main>
    );
  }
  if (character.isError || !sheet) {
    return (
      <main className={styles.page}>
        {crumb}
        <ErrorNotice
          error={character.error ?? items.error}
          onRetry={() => (character.isError ? character.refetch() : items.refetch())}
        />
      </main>
    );
  }

  const data = character.data;
  const owner = members.data?.find(m => m.userId === data.ownerId);
  // the DM's target number: empty means "ask your DM", and the popup then uses a common middle value
  const dcValue = Number(dc) || 15;
  const acValue = Number(ac) || 13;

  function open(
    anchor: HTMLElement,
    label: string,
    kind: OddsCheck['kind'],
    skill: string,
    key: string,
    roll: ComputedRoll,
  ) {
    const target = kind === 'attack' ? acValue : dcValue;
    setOdds({
      anchor,
      request: { campaignId, characterId, kind, key, target },
      // shown until the server's preview arrives, which then replaces the bonus, mode and odds
      check: {
        label,
        kind,
        skill,
        bonus: roll.bonus,
        bonusBreakdown: roll.breakdown,
        target,
      },
    });
  }

  const lockedWeapons = sheet.attacks.filter(a => !a.usable);

  return (
    <PageGrid className={styles.frame}>
      <Cell className={styles.topBar}>
        {crumb}
        {owner && <span className={styles.player}>{`Played by ${owner.displayName}`}</span>}
        {data.ownerId === null && <span className={styles.player}>No player</span>}
        {readOnly && <Tag>Spectator: you can read, not change</Tag>}
        {isDm && <Toggle checked={dmMode} onChange={setDmMode} label="DM mode" />}
      </Cell>
      {dmMode && (
        // the DM's desk row: the clock beside the short rest strip, each on its own parchment (P6-3: rests for
        // the group are in the Rest box below and in the Party tab)
        <Cell className={styles.dmDesk}>
          <ClockWidget campaignId={campaignId} />
          <Paper as="div" texture="flat" className={styles.dmTools}>
            <ShortRestButton characterId={characterId} name={data.name} />
          </Paper>
        </Cell>
      )}
      {(!shell || hereAsked) && (
        <HerePanel campaignId={campaignId} characterId={characterId} readOnly={readOnly} sheet={!!shell} />
      )}
      <Cell className={styles.body}>
        <RibbonTabs
          aria-label="Character sections"
          tabs={tabs}
          value={activeTab}
          onChange={next =>
            navigate(`/campaigns/${campaignId}/characters/${characterId}${next === 'sheet' ? '' : `/${next}`}`)
          }
        />

        {activeTab === 'paths' ? (
          <Paper as="section" texture="full" role="tabpanel" aria-label="Paths" className={styles.sheet}>
            <Suspense
              fallback={
                <p role="status" className={styles.status}>
                  Tracing the paths…
                </p>
              }
            >
              <PathsTab campaignId={campaignId} characterId={characterId} />
            </Suspense>
          </Paper>
        ) : activeTab === 'details' ? (
          <Paper as="section" texture="full" role="tabpanel" aria-label="Details" className={styles.sheet}>
            <ReadOnly when={readOnly}>
              <DetailsTab characterId={characterId} campaignId={campaignId} />
            </ReadOnly>
          </Paper>
        ) : activeTab === 'spells' ? (
          <Paper as="section" texture="full" role="tabpanel" aria-label="Spells" className={styles.sheet}>
            {classes.isError || spellList.isError ? (
              <ErrorNotice
                error={classes.error ?? spellList.error}
                onRetry={() => (classes.isError ? classes.refetch() : spellList.refetch())}
              />
            ) : !classes.data || !spellList.data ? (
              <p role="status" className={styles.status}>
                Opening the spellbook…
              </p>
            ) : (
              (() => {
                const cls = classes.data.find(c => c.name === data.sheet.className) as LevelUpClass | undefined;
                return cls ? (
                  <ReadOnly when={readOnly}>
                    <div className={styles.targets}>
                      <label htmlFor={`${id}-spell-ac`}>Target armour class</label>
                      <Input
                        id={`${id}-spell-ac`}
                        type="number"
                        min={1}
                        max={40}
                        placeholder="13"
                        value={ac}
                        onChange={e => setAc(e.target.value)}
                        className={styles.targetInput}
                      />
                    </div>
                    <SpellsTab
                      characterId={characterId}
                      sheet={data.sheet}
                      computed={sheet}
                      cls={cls}
                      spells={spellList.data}
                      dmMode={dmMode}
                      prepareAfterRestOnly={campaign.data?.prepareAfterRestOnly ?? true}
                      onSpellAttack={(anchor, spell) =>
                        sheet.spellcasting &&
                        open(anchor, `${spell} (spell attack)`, 'attack', spell, `spell:${spell}`, {
                          bonus: sheet.spellcasting.attackBonus,
                          proficient: true,
                          breakdown: [
                            {
                              label: sheet.spellcasting.label,
                              value: sheet.abilities[sheet.spellcasting.ability].modifier,
                            },
                            { label: 'Proficiency', value: sheet.proficiencyBonus },
                          ],
                        })
                      }
                    />
                  </ReadOnly>
                ) : (
                  <p className={styles.muted}>{`The SRD has no class called ${data.sheet.className}.`}</p>
                );
              })()
            )}
          </Paper>
        ) : activeTab === 'pack' ? (
          <Paper as="section" texture="full" role="tabpanel" aria-label="Pack" className={styles.sheet}>
            <PackTab
              campaignId={campaignId}
              character={data}
              effects={effects.data ?? []}
              clock={clock}
              dmMode={dmMode}
              readOnly={readOnly}
              lockedItems={sheet?.lockedItems ?? []}
            />
          </Paper>
        ) : (
          // The book spread: who the character is on the left page, what they can do on the right. The pages sit side
          // by side on wide screens and stack on narrower ones.
          <section role="tabpanel" aria-label="Sheet" className={styles.spread}>
            <ReadOnly when={readOnly}>
              <Paper as="div" texture="full" className={`${styles.leaf} ${styles.leafLeft}`}>
                <header className={styles.header}>
                  <div className={styles.title}>
                    <h1 className={styles.name}>{data.name}</h1>
                    <p className={styles.muted}>{data.sheet.species}</p>
                    {data.sheet.inspiration && <Tag>Inspiration</Tag>}
                  </div>
                  <div className={styles.facts}>
                    <Box label="Class and level">{`${data.sheet.className} ${sheet.level}`}</Box>
                    <Box label="Background">{data.sheet.background}</Box>
                    <Box label="Alignment">{details.data?.alignment || data.sheet.alignment}</Box>
                  </div>
                </header>

                <div className={styles.box}>
                  <div className={styles.boxHead}>
                    <span className={styles.label}>Experience</span>
                    <span className={styles.muted}>
                      {sheet.xp.nextLevelAt === null
                        ? `${thousands(sheet.xp.total)}: the highest level`
                        : `${thousands(sheet.xp.total)} of ${thousands(sheet.xp.nextLevelAt)} for Level ${sheet.xp.level + 1}`}
                    </span>
                  </div>
                  <Bar label="Experience" value={sheet.xp.intoLevel} max={sheet.xp.intoLevel + sheet.xp.toNext} />
                </div>

                <section aria-label="Ability scores" className={styles.abilitySection}>
                  <SectionTitle>Ability scores</SectionTitle>
                  <div className={styles.abilities}>
                    {Object.values(sheet.abilities).map(a => (
                      <div key={a.ability} className={styles.ability}>
                        <span className={styles.label}>{a.label}</span>
                        <b className={a.score !== a.base ? styles.boosted : ''}>{a.score}</b>
                        <span>{signed(a.modifier)}</span>
                        {a.applied.length > 0 && <span className={styles.small}>{`${a.applied[0].name}`}</span>}
                      </div>
                    ))}
                  </div>
                </section>

                <RollList
                  title="Saving throws"
                  rows={sheet.saves.map(s => ({
                    key: s.ability,
                    label: s.label,
                    roll: s,
                    marks: s.proficient ? 1 : 0,
                  }))}
                  onPick={(anchor, row) =>
                    open(anchor, `${row.label} saving throw`, 'save', row.label, row.key, row.roll)
                  }
                />

                <section aria-labelledby={`${id}-effects`} className={styles.box}>
                  <h2 id={`${id}-effects`} className={styles.label}>
                    Active effects
                  </h2>
                  {sheet.activeEffects.length === 0 ? (
                    <p className={styles.muted}>None</p>
                  ) : (
                    <ul className={styles.chips}>
                      {sheet.activeEffects.map(e => (
                        <li key={e.id}>
                          <Tag>{`${e.name} · ${durationText(e, clock)}`}</Tag>
                          {dmMode && !e.id.startsWith('item:') && !e.id.startsWith('injury:') && (
                            <button
                              type="button"
                              className={styles.endEffect}
                              disabled={remove.isPending}
                              onClick={() => remove.mutate(e.id)}
                            >
                              {`End ${e.name}`}
                            </button>
                          )}
                          {dmMode && secrets.data?.get(e.id) && (
                            <span className={styles.secret}>{`DM only: ${secrets.data.get(e.id)}`}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {remove.isError && (
                    <p role="alert" className={styles.error}>
                      {friendlyMessage(remove.error)}
                    </p>
                  )}
                  {dmMode && <EffectsTool characterId={characterId} />}
                </section>

                <Suspense fallback={null}>
                  <InjuriesCard
                    campaignId={campaignId}
                    characterId={characterId}
                    characterName={data.name}
                    injuries={injuries.data ?? []}
                    lockedItems={sheet.lockedItems}
                    knownSpells={knownSpellsOf(data.sheet.spells)}
                    carried={(items.data ?? []).flatMap(i => [i.name, ...(i.srdRef ? [i.srdRef] : [])])}
                    dmMode={dmMode}
                    readOnly={readOnly}
                  />
                  <RestPanel campaignId={campaignId} characterId={characterId} />
                  <DowntimePanel campaignId={campaignId} characterId={characterId} />
                </Suspense>

                <FeatureUses
                  characterId={characterId}
                  className={data.sheet.className}
                  level={sheet.level}
                  abilityScores={data.sheet.abilityScores}
                  dmMode={dmMode}
                />

                <section aria-labelledby={`${id}-equipment`} className={styles.box}>
                  <h2 id={`${id}-equipment`} className={styles.label}>
                    Equipment
                  </h2>
                  <ul className={styles.list}>
                    {data.sheet.equipment.map(item => (
                      <li key={item}>{item}</li>
                    ))}
                    {sheet.attacks
                      .filter(a => !a.usable || a.unlockedBy)
                      .map(a => (
                        <li key={`gear-${a.id}`}>
                          {a.name}
                          <span className={styles.small}>
                            {a.unlockedBy
                              ? `Usable for ${a.unlockedBy.expiresAtSeconds ? timeLeft(a.unlockedBy.expiresAtSeconds, clock) : 'now'}, thanks to ${a.unlockedBy.name}`
                              : a.lockReasons.join('; ')}
                          </span>
                        </li>
                      ))}
                  </ul>
                  {lockedWeapons.length > 0 && (
                    <p className={styles.muted}>Locked items cannot be used until the need is met.</p>
                  )}
                </section>
              </Paper>

              <Paper as="div" texture="full" className={`${styles.leaf} ${styles.leafRight}`}>
                <div className={styles.stats}>
                  <Stat label="Armour" value={String(sheet.armorClass.value)} />
                  <Stat label="Initiative" value={signed(sheet.initiative.bonus)} />
                  <Stat label="Speed" value={String(sheet.speed.value)} />
                  <Stat label="Proficiency" value={signed(sheet.proficiencyBonus)} />
                </div>
                <p className={styles.muted}>{`Passive Perception ${sheet.passivePerception}`}</p>

                <div className={styles.box}>
                  <div className={styles.boxHead}>
                    <span className={styles.label}>Hit points</span>
                    <span>
                      {`${sheet.hp.current} of ${sheet.hp.max}${sheet.hp.temp ? ` (+${sheet.hp.temp} temporary)` : ''} · Hit dice ${sheet.hitDice.remaining}${sheet.hitDice.die}`}
                    </span>
                  </div>
                  <Bar label="Hit points" value={sheet.hp.current} max={sheet.hp.max} health />
                </div>

                <div className={styles.targets}>
                  <span>
                    <label htmlFor={`${id}-dc`}>DC</label>
                    <Input
                      id={`${id}-dc`}
                      type="number"
                      inputMode="numeric"
                      placeholder="Ask your DM"
                      value={dc}
                      onChange={e => setDc(e.target.value)}
                    />
                  </span>
                  <span>
                    <label htmlFor={`${id}-ac`}>Target armour class</label>
                    <Input
                      id={`${id}-ac`}
                      type="number"
                      inputMode="numeric"
                      placeholder="Ask your DM"
                      value={ac}
                      onChange={e => setAc(e.target.value)}
                    />
                  </span>
                </div>

                <RollList
                  title="Skills"
                  hint="tap to roll"
                  large
                  rows={sheet.skills.map(s => ({
                    key: s.key,
                    label: s.label,
                    roll: s,
                    marks: s.expertise ? 2 : s.proficient ? 1 : 0,
                  }))}
                  onPick={(anchor, row) => open(anchor, `${row.label} check`, 'check', row.label, row.key, row.roll)}
                />

                <section aria-labelledby={`${id}-attacks`} className={styles.attacks}>
                  <SectionTitle id={`${id}-attacks`}>Attacks</SectionTitle>
                  <ul className={styles.list}>
                    {sheet.attacks
                      .filter(a => a.usable)
                      .map(a => (
                        <li key={a.id}>
                          <button
                            type="button"
                            className={styles.attack}
                            onClick={e => open(e.currentTarget, a.name, 'attack', a.name, a.id, a)}
                          >
                            <span>
                              {a.name}
                              {a.mastery && <span className={styles.muted}>{` · ${a.mastery}`}</span>}
                              {a.unlockedBy && (
                                <span className={styles.small}>
                                  {`usable for ${a.unlockedBy.expiresAtSeconds ? timeLeft(a.unlockedBy.expiresAtSeconds, clock) : 'now'} (${a.unlockedBy.name})`}
                                </span>
                              )}
                            </span>
                            <b className={styles.big}>{signed(a.bonus)}</b>
                            <span>{`${a.damage} ${a.damageType}`}</span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </section>

                {sheet.xp.pending > 0 && (
                  <div className={styles.levelUp}>
                    <Tag>{`Level up available: ${sheet.xp.pending} ${sheet.xp.pending === 1 ? 'level' : 'levels'} (level ${sheet.xp.level} by XP)`}</Tag>
                    {!readOnly && (
                      <IconLink to={`/campaigns/${campaignId}/characters/${characterId}/level-up`} icon={TrendingUp}>
                        Level up
                      </IconLink>
                    )}
                    <span
                      className={styles.small}
                    >{`The sheet stays at level ${sheet.level} until you level up.`}</span>
                  </div>
                )}
              </Paper>
            </ReadOnly>
          </section>
        )}
      </Cell>
      {odds && <ServerOdds {...odds} onClose={() => setOdds(null)} />}
    </PageGrid>
  );
}

/** The odds popup for a character's roll: the server's preview, then the server's roll. */
function ServerOdds({
  request,
  check,
  anchor,
  onClose,
}: {
  request: CharacterRollRequest;
  check: OddsCheck;
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const preview = useRollPreview(request);
  const p = preview.data;
  const shown: OddsCheck = p
    ? {
        ...check,
        bonus: p.bonus,
        bonusBreakdown: p.bonusBreakdown,
        server: { mode: p.mode, reasons: p.reasons, chance: p.chance, critChance: p.critChance },
      }
    : check;
  return (
    <OddsPopup
      open
      check={shown}
      anchor={anchor}
      onClose={onClose}
      waiting={preview.isPending ? 'Asking the server for the odds…' : undefined}
      problem={preview.isError ? friendlyMessage(preview.error) : (p?.autoFail ?? undefined)}
      onRoll={() => rollForCharacter(request)}
    />
  );
}

function Box({ label, children }: { label: string; children: string }) {
  return (
    <div className={styles.box}>
      <span className={styles.label}>{label}</span>
      <span>{children}</span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.label}>{label}</span>
      <b className={styles.big}>{value}</b>
    </div>
  );
}

/** Display words only, so the bar's colour is never the only signal. They are not game terms. */
function healthWord(value: number, max: number) {
  if (value <= 0) return { word: 'Down', tone: 'low' };
  if (value * 4 <= max) return { word: 'Badly wounded', tone: 'low' };
  if (value * 2 <= max) return { word: 'Wounded', tone: 'mid' };
  return { word: 'Healthy', tone: 'high' };
}

function Bar({ label, value, max, health = false }: { label: string; value: number; max: number; health?: boolean }) {
  // remember the last value, to know when this one is a drop
  const [last, setLast] = useState(value);
  const [dropped, setDropped] = useState(false);
  if (value !== last) {
    setLast(value);
    setDropped(value < last);
  }
  const state = health ? healthWord(value, max) : null;
  return (
    <div className={styles.barRow}>
      <div
        key={dropped ? value : 'steady'}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={state ? `${value} of ${max}, ${state.word}` : undefined}
        className={`${styles.bar} ${dropped ? styles.shaken : ''}`}
      >
        <div
          className={styles.fill}
          data-tone={state?.tone}
          style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }}
        />
      </div>
      {state && <span className={styles.barWord}>{state.word}</span>}
    </div>
  );
}

interface RollRowData {
  key: string;
  label: string;
  roll: ComputedRoll;
  /** 0 none, 1 proficient, 2 expertise. */
  marks: number;
}

function RollList({
  title,
  hint,
  large = false,
  rows,
  onPick,
}: {
  title: string;
  hint?: string;
  /** A section of its own (blackletter title, two columns of rows) rather than a small box. */
  large?: boolean;
  rows: RollRowData[];
  onPick: (anchor: HTMLElement, row: RollRowData) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={large ? styles.rollSection : styles.box}>
      {large ? (
        <SectionTitle id={id}>
          {title} {hint && <span className={styles.hint}>{hint}</span>}
        </SectionTitle>
      ) : (
        <h2 id={id} className={styles.label}>
          {title} {hint && <span className={styles.muted}>{hint}</span>}
        </h2>
      )}
      <ul className={large ? `${styles.list} ${styles.twoColumns}` : styles.list}>
        {rows.map(row => (
          <li key={row.key}>
            <button
              type="button"
              className={styles.rollRow}
              aria-label={`${row.label} ${signed(row.roll.bonus)}${row.marks === 2 ? ', expertise' : row.marks ? ', proficient' : ''}: see the odds`}
              onClick={e => onPick(e.currentTarget, row)}
            >
              <span
                className={`${styles.dot} ${row.marks ? styles.dotOn : ''} ${row.marks === 2 ? styles.dotDouble : ''}`}
              />
              <i>{signed(row.roll.bonus)}</i>
              {row.label}
              <Dices {...ICON_PROPS} className={styles.rollIcon} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Development only: give or take away the Potion of Hill Giant Strength, to see the sheet change. */
