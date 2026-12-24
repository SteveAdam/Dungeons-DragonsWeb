// P5-6: /campaigns/:campaignId/combat/:combatId, the combat screen. Everything comes from get_combat_view (masked by
// the database) and is fetched again whenever the combat changes; every action goes through the combat function with
// the version on screen. The screen computes nothing that counts: the shaded squares and the odds are guidance, and
// the function decides.
// P5-7: the DM gets get_combat_dm instead (hidden combatants, exact numbers, stat blocks, notes, the whole log) and
// the DM's controls beside the action panel.
// P5-8: the map's terrain and obstacles are drawn and listed for everyone; the DM draws them here. Movement previews
// and the path a move sends come from the engine's search, the same one the function prices moves with.
// P5-9: a caster casts from the Cast a spell panel; an area spell is placed on the board. A combatant holding a spell
// with Concentration shows it, with the save damage brings and its odds.
// P5-10: a dying character's death saves (pips and odds for its player and the DM), first aid, and the DM's End.
import { ArrowLeft, List, Map as MapIcon, ZoomIn, ZoomOut } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { ICON_PROPS, IconLink, Paper } from '../../components/ui';
import { fullTurnResources, type CombatDmView, type CombatView, type SpellOutcome } from '../../data/combat';
import {
  useAttackPreview,
  useCharacterWeapons,
  useCombatAction,
  useCombatDmView,
  useCombatView,
  type CombatActionRequest,
} from '../../hooks/useCombat';
import { useDice3d } from '../../hooks/useDice3d';
import { useMyRole } from '../../hooks/useMembers';
import { useBattleFeatureActions, useBattleFeatures } from '../../hooks/useBattleFeatures';
import { useCasterSpells, useSavePreview, useSpellPreview } from '../../hooks/useCombatSpells';
import { queryKeys } from '../../hooks/queryKeys';
import { useMap, useMapImageUrl } from '../../hooks/useMapView';
import { useLights } from '../../hooks/useLight';
import { useCampaign } from '../../hooks/useCampaigns';
import { LightSummary } from '../../components/light/LightSummary';
import { ambientNow } from '../../components/light/lightText';
import type { MapLight } from '../../data/light';
import { emitCombatCue } from '../../state/combatCues';
import { ActionPanel, type PendingMove } from './ActionPanel';
import { AttackTooltip } from './AttackTooltip';
import { CombatBoard } from './CombatBoard';
import { CombatantList } from './CombatantList';
import { CombatLog } from './CombatLog';
import { DmControls } from './dm/DmControls';
import { boardSize, cellKey, clampZoom, DEFAULT_ZOOM, moveOptions, ZOOM_STEPS, type Cell } from './combatGrid';
import { CastPanel, ConcentrationBanner, type SpellChoice } from './CastPanel';
import { DeathSavePanel } from './DeathSavePanel';
import { FeatureList } from './FeatureList';
import { aimAt, aimCells, aimTargets, defaultAim, turnAim } from './spellAim';
import { FeatureTools, type FeatureDraft } from './FeatureTools';
import { InitiativeStrip } from './InitiativeStrip';
import styles from './Combat.module.css';

const TOOLTIP_ID = 'attack-tooltip';
const NO_LIGHTS: MapLight[] = [];

/** Words for what an action did, from the function's answer. */
function resultText(request: CombatActionRequest, result: Record<string, unknown>): string {
  if (request.action === 'move') {
    const oa = (result.opportunityAttacks ?? []) as { name: string }[];
    return `Moved ${String(result.feet)} ft.${oa.length ? ` ${oa.map(o => o.name).join(', ')} may make an Opportunity Attack.` : ''}`;
  }
  if (request.action === 'attack') {
    if (!result.hit) return 'A miss.';
    return `${result.critical ? 'A critical hit' : 'A hit'} for ${String(result.damage ?? 0)} damage.`;
  }
  if (request.action === 'next_turn') return 'Turn ended.';
  if (request.action === 'undo_last') return 'The last action is undone.';
  if (request.action === 'save_action') {
    const out = (result.outcomes ?? []) as { name: string; saved: boolean; damage: number }[];
    return out.map(o => `${o.name} ${o.saved ? 'saved' : 'failed'}, ${o.damage} damage`).join('; ') + '.';
  }
  if (request.action === 'condition_save' || request.action === 'concentration_save') {
    return result.saved ? 'Saved.' : 'Failed the save.';
  }
  if (request.action === 'apply_damage') return `${String(result.dealt ?? 0)} damage dealt.`;
  if (request.action === 'cast_spell') return `${String(result.spell ?? 'The spell')} is cast.`;
  if (request.action === 'end_concentration') return 'Concentration ended.';
  if (request.action === 'death_save') {
    const words: Record<string, string> = {
      success: 'A success.',
      failure: 'A failure.',
      two_failures: 'A 1: two failures.',
      stable: 'Three successes: stable.',
      dead: 'Three failures: dead.',
      regains_1_hp: 'A 20: back up with 1 hit point.',
    };
    return `Death save ${String(result.total ?? '')}. ${words[String(result.outcome)] ?? ''}`.trim();
  }
  if (request.action === 'stabilise') return result.ok ? 'Stable.' : 'The first aid did not work.';
  if (request.action === 'end_combat') return 'The combat ended.';
  const hide = result.hide as { success: boolean } | undefined;
  if (hide) return hide.success ? 'You are hidden.' : 'You were seen.';
  return 'Done.';
}

function YourTurn({ view }: { view: CombatView }) {
  const current = view.combatants.find(c => c.id === view.combat.currentCombatantId);
  const mine = !!current?.mine && view.combat.status === 'active';
  const last = useRef<string | null>(null);
  useEffect(() => {
    const key = mine && current ? `${view.combat.round}:${current.id}` : null;
    if (key && key !== last.current && current) {
      emitCombatCue({ type: 'your_turn', combatId: view.combat.id, combatantId: current.id, name: current.name });
    }
    last.current = key;
  }, [mine, current, view.combat.id, view.combat.round]);
  return (
    <p role="status" className={mine ? styles.banner : styles.srOnly}>
      {mine && current ? `Your turn, ${current.name}` : ''}
    </p>
  );
}

function Screen({ campaignId, view, dm }: { campaignId: string; view: CombatView; dm: CombatDmView | null }) {
  const isDm = !!dm;
  const { combat, combatants } = view;
  const current = combatants.find(c => c.id === combat.currentCombatantId) ?? null;
  const canAct = !!current && combat.status === 'active' && (current.mine || isDm);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [weaponChoice, setWeaponChoice] = useState<string | null>(null);
  const [pendingTo, setPendingTo] = useState<Cell | null>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [asList, setAsList] = useState(false);
  const [image, setImage] = useState<{ width: number; height: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const map = useMap(combat.mapId ?? undefined, false);
  const imageUrl = useMapImageUrl(map.data?.imagePath);
  const action = useCombatAction(campaignId, view);
  const dice3d = useDice3d();
  const features = useBattleFeatures(combat.mapId);
  const featureList = features.data ?? [];
  // P6-10: the map's light: shaded on the board and described in words beside it
  const lights = useLights(combat.mapId);
  const campaign = useCampaign(campaignId);
  const lightList = lights.data ?? NO_LIGHTS;
  const ambient = map.data ? ambientNow(map.data.ambientLight, campaign.data?.gameSeconds ?? 0) : null;
  const boardLight =
    ambient && ambient.level !== 'bright'
      ? { lights: lightList, ambient: ambient.level, ftPerPx: combat.grid.squareFt / combat.grid.pxPerSquare }
      : null;
  const [draft, setDraft] = useState<FeatureDraft | null>(null);
  const client = useQueryClient();
  // P5-9: the spell being cast, and what the last one did
  const [choice, setChoice] = useState<SpellChoice | null>(null);
  const [spellResults, setSpellResults] = useState<{ spell: string; outcomes: SpellOutcome[] } | null>(null);

  const weapons = useCharacterWeapons(campaignId, canAct && current?.kind === 'character' ? current.characterId : null);
  const charWeapons = canAct && current?.kind === 'character' ? weapons : [];
  const weaponId = charWeapons.some(w => w.id === weaponChoice) ? weaponChoice! : (charWeapons[0]?.id ?? '');
  const target = combatants.find(c => c.id === targetId && c.id !== current?.id) ?? null;

  // the turn changed or the target left: start afresh
  const turnKey = `${combat.round}:${current?.id ?? ''}`;
  const [seenTurn, setSeenTurn] = useState(turnKey);
  if (seenTurn !== turnKey) {
    setSeenTurn(turnKey);
    setPendingTo(null);
    setMessage(null);
    setChoice(null);
    setSpellResults(null);
  }

  const preview = useAttackPreview(
    { campaignId, combatId: combat.id, attackerId: canAct ? current?.id : undefined, targetId: target?.id, weaponId },
    combat.version,
  );

  // the map's size is stored with it; the image's own size stands in until the map has loaded
  const mapSize = map.data ? { width: map.data.width, height: map.data.height } : image;
  const board = boardSize(combatants, mapSize && { ...mapSize, pxPerSquare: combat.grid.pxPerSquare });
  // only a combatant whose economy is known can be moved here (the DM moves monsters with P5-7's controls)
  const movable = canAct && current?.resources && current.x !== null && current.y !== null ? current : null;
  const origin = movable ? { x: movable.x!, y: movable.y! } : null;
  const remaining = movable ? fullTurnResources(movable).movementRemainingFt : 0;
  const options = movable
    ? moveOptions({
        mover: movable,
        combatants,
        features: featureList,
        remainingFt: remaining,
        rule: combat.settings.diagonalRule,
        grid: combat.grid,
        board,
      })
    : new Map<string, { feet: number; path: Cell[] }>();
  const reachable = new Set(options.keys());
  const pendingOption = pendingTo ? options.get(cellKey(pendingTo)) : undefined;
  const pendingMove: PendingMove | null =
    origin && pendingTo && pendingOption ? { to: pendingTo, feet: pendingOption.feet } : null;

  const run = (request: CombatActionRequest) => {
    setMessage(null);
    action.mutate(request, {
      onSuccess: result => {
        if (request.action === 'move') setPendingTo(null);
        // P5-11: an attack's d20 are thrown as 3D dice first (when on); the words are the server's either way
        const dice = request.action === 'attack' && Array.isArray(result.dice) ? (result.dice as number[]) : null;
        if (dice && dice3d.on) void dice3d.play(dice).then(() => setMessage(resultText(request, result)));
        else setMessage(resultText(request, result));
      },
    });
  };
  // the DM's controls wait for the answer (a macro's next step needs the last one done)
  const runAsync = async (request: CombatActionRequest) => {
    setMessage(null);
    try {
      const result = await action.mutateAsync(request);
      setMessage(resultText(request, result));
      return result;
    } catch {
      return null;
    }
  };
  // P5-9: spells. The caster is the current combatant when it is a character the viewer controls.
  const caster = canAct && current?.kind === 'character' && current.x !== null ? current : null;
  const casterSpells = useCasterSpells(caster?.characterId ?? null);
  const spellOption = casterSpells.spells.find(s => s.name === choice?.name) ?? null;
  const aim = spellOption && caster ? (choice?.aim ?? defaultAim(spellOption, caster)) : null;
  const cells = spellOption && caster ? aimCells(spellOption, caster, aim, combat.grid.squareFt) : new Set<string>();
  const areaTargets = aimTargets(cells, combatants);
  const castArgs =
    caster && choice && spellOption
      ? {
          casterId: caster.id,
          spell: choice.name,
          ...(choice.slotLevel !== null ? { slotLevel: choice.slotLevel } : {}),
          ...(spellOption.template && aim ? { area: aim } : {}),
          ...(spellOption.template
            ? isDm && choice.targetIds
              ? { targetIds: choice.targetIds }
              : {}
            : choice.targetId
              ? { targetIds: [choice.targetId] }
              : {}),
        }
      : null;
  const spellPreview = useSpellPreview(
    castArgs ? { campaignId, combatId: combat.id, ...castArgs } : null,
    combat.version,
  );
  const affected = new Set((spellPreview.data?.targets ?? areaTargets).map(t => t.id));
  const castSpell = async () => {
    if (!castArgs || !caster) return;
    const result = await runAsync({ action: 'cast_spell', args: castArgs });
    if (!result) return;
    setSpellResults({
      spell: String(result.spell ?? castArgs.spell),
      outcomes: (result.outcomes ?? []) as SpellOutcome[],
    });
    setChoice(null);
    if (caster.characterId) void client.invalidateQueries({ queryKey: queryKeys.spellState(caster.characterId) });
  };
  // Concentration: the viewer's own concentrating characters, and for the DM the combatant whose turn it is
  const concentrating = combatants.filter(c => c.concentration?.spellId && (isDm ? c.id === current?.id : c.mine));
  const saveDue = concentrating.find(c => c.concentration?.pendingDc);
  const saveOdds = useSavePreview(
    saveDue ? { campaignId, combatId: combat.id, combatantId: saveDue.id } : null,
    combat.version,
  );

  const confirmMove = () => {
    if (origin && pendingOption) run({ action: 'move', args: { path: pendingOption.path } });
  };
  // a conflict's message is "The table moved on; try again."; a refusal by the rules says why
  const errorText = action.error ? action.error.message || 'That did not work. Try again.' : null;

  return (
    <div className={styles.screen}>
      <YourTurn view={view} />
      <Paper texture="flat" className={styles.stripCard}>
        <InitiativeStrip
          combatants={combatants}
          currentId={combat.currentCombatantId}
          round={combat.round}
          status={combat.status}
        />
      </Paper>

      <div className={styles.boardArea}>
        <div className={styles.boardTools} role="toolbar" aria-label="Map view">
          <button
            type="button"
            className={styles.tool}
            onClick={() => setZoom(z => clampZoom(z - 1))}
            disabled={asList || zoom === 0}
          >
            <ZoomOut {...ICON_PROPS} aria-hidden="true" /> Zoom out
          </button>
          <button
            type="button"
            className={styles.tool}
            onClick={() => setZoom(z => clampZoom(z + 1))}
            disabled={asList || zoom === ZOOM_STEPS.length - 1}
          >
            <ZoomIn {...ICON_PROPS} aria-hidden="true" /> Zoom in
          </button>
          <button type="button" className={styles.tool} aria-pressed={asList} onClick={() => setAsList(l => !l)}>
            {asList ? <MapIcon {...ICON_PROPS} aria-hidden="true" /> : <List {...ICON_PROPS} aria-hidden="true" />}
            {asList ? ' Show the grid' : ' Show as a list'}
          </button>
        </div>
        {asList ? (
          <Paper texture="flat" className={styles.listCard}>
            <CombatantList
              combatants={combatants}
              currentId={combat.currentCombatantId}
              targetId={target?.id ?? null}
              canTarget={canAct}
              onTarget={id => setTargetId(t => (t === id ? null : id))}
            />
          </Paper>
        ) : (
          <CombatBoard
            combatants={combatants}
            board={board}
            cell={ZOOM_STEPS[zoom]}
            imageUrl={imageUrl.data ?? null}
            image={mapSize}
            pxPerSquare={combat.grid.pxPerSquare}
            onImageSize={setImage}
            currentId={combat.currentCombatantId}
            movableId={movable?.id ?? null}
            reachable={reachable}
            pendingTo={pendingTo}
            onPendingTo={setPendingTo}
            onConfirmMove={confirmMove}
            targetId={target?.id ?? null}
            onTarget={setTargetId}
            tooltipId={canAct && target ? TOOLTIP_ID : null}
            onZoom={step => setZoom(z => clampZoom(z + step))}
            features={featureList}
            draft={isDm ? draft : null}
            onDrawPoint={
              isDm && draft
                ? p => setDraft(d => (d && !(d.line && d.points.length >= 2) ? { ...d, points: [...d.points, p] } : d))
                : undefined
            }
            onAimPoint={
              spellOption?.template && caster && choice
                ? p => setChoice(ch => (ch ? { ...ch, aim: aimAt(spellOption, caster, p, ch.aim ?? aim) } : ch))
                : undefined
            }
            aimCells={cells}
            affectedIds={affected}
            light={boardLight}
          />
        )}
        {movable && (
          <p className={styles.deskNote}>
            {remaining} ft of movement left. Drag your token, click a shaded square, or use the arrow keys on your
            token, then confirm.
          </p>
        )}
      </div>

      <div className={styles.side}>
        {combat.mapId && (
          <Paper texture="flat" className={styles.panelCard}>
            <FeatureList features={featureList} pxPerSquare={combat.grid.pxPerSquare} />
            {ambient && (lightList.length > 0 || ambient.level !== 'bright') && (
              <LightSummary ambientText={ambient.text} lights={lightList} />
            )}
          </Paper>
        )}
        <Paper texture="flat" className={styles.panelCard}>
          <ActionPanel
            current={current}
            canAct={canAct}
            isDm={isDm}
            weapons={charWeapons}
            weaponId={weaponId}
            onWeapon={setWeaponChoice}
            target={target}
            pendingMove={pendingMove}
            onConfirmMove={confirmMove}
            onCancelMove={() => setPendingTo(null)}
            onAction={run}
            busy={action.isPending}
            message={message}
            error={errorText}
          />
          <DeathSavePanel
            combatants={dm ? dm.combatants : combatants}
            current={(dm ? dm.combatants : combatants).find(c => c.id === current?.id) ?? null}
            canAct={canAct}
            isDm={isDm}
            busy={action.isPending}
            onRun={run}
          />
          {concentrating.map(c => (
            <ConcentrationBanner
              key={c.id}
              combatant={c}
              odds={c.id === saveDue?.id && saveOdds.data ? saveOdds.data : null}
              busy={action.isPending}
              onEnd={() => run({ action: 'end_concentration', args: { combatantId: c.id } })}
              onRoll={() => run({ action: 'concentration_save', args: { combatantId: c.id } })}
            />
          ))}
          {caster && (
            <CastPanel
              caster={caster}
              combatants={combatants}
              isDm={isDm}
              spells={casterSpells}
              choice={choice}
              onChoice={c => {
                setChoice(c);
                if (c) setSpellResults(null);
              }}
              areaTargets={areaTargets}
              preview={spellPreview}
              onCast={() => void castSpell()}
              busy={action.isPending}
              results={spellResults}
              onTurn={by =>
                setChoice(ch =>
                  ch && spellOption && caster && (ch.aim ?? aim)
                    ? { ...ch, aim: turnAim(spellOption, caster, (ch.aim ?? aim)!, by) }
                    : ch,
                )
              }
            />
          )}
          {canAct && target && (
            <AttackTooltip
              id={TOOLTIP_ID}
              targetName={target.name}
              preview={preview.data}
              loading={preview.isFetching}
              error={preview.error ? preview.error.message || 'The odds could not be worked out.' : null}
            />
          )}
        </Paper>
        {dm && (
          <Paper texture="flat" className={styles.panelCard}>
            <DmControls
              campaignId={campaignId}
              view={dm}
              targetId={target?.id ?? null}
              busy={action.isPending}
              error={errorText}
              onAction={runAsync}
            />
            {combat.mapId && (
              <DmFeatureTools
                mapId={combat.mapId}
                map={mapSize}
                features={featureList}
                draft={draft}
                onDraft={setDraft}
                pxPerSquare={combat.grid.pxPerSquare}
              />
            )}
          </Paper>
        )}
      </div>

      <Paper texture="flat" className={styles.logArea}>
        <CombatLog log={view.log} combatants={combatants} />
      </Paper>
    </div>
  );
}

/** P5-8: the draw tools, saving through the battle_features table (the DM's own rows). */
function DmFeatureTools(props: {
  mapId: string;
  map: { width: number; height: number } | null;
  features: Parameters<typeof FeatureTools>[0]['features'];
  draft: FeatureDraft | null;
  onDraft: (d: FeatureDraft | null) => void;
  pxPerSquare: number;
}) {
  const { create, update, remove } = useBattleFeatureActions(props.mapId, props.map);
  const failed = [create, update, remove].find(m => m.isError)?.error;
  const quietly = <T,>(p: Promise<T>) => p.catch(() => null);
  return (
    <FeatureTools
      features={props.features}
      draft={props.draft}
      onDraft={props.onDraft}
      pxPerSquare={props.pxPerSquare}
      busy={create.isPending || update.isPending || remove.isPending}
      error={failed ? failed.message || 'That did not save. Try again.' : null}
      onCreate={d =>
        quietly(
          create.mutateAsync({
            kind: d.kind,
            points: d.points,
            cover: d.kind === 'obstacle' ? d.cover : null,
            label: d.label,
          }),
        )
      }
      onUpdate={(id, changes) => quietly(update.mutateAsync({ id, ...changes }))}
      onDelete={id => quietly(remove.mutateAsync(id))}
    />
  );
}

export default function CombatPage() {
  const { campaignId = '', combatId = '' } = useParams();
  const role = useMyRole(campaignId);
  const isDm = role.data === 'dm';
  // the DM reads get_combat_dm; everyone else the masked view (once the role is known)
  const masked = useCombatView(combatId, !role.isLoading && !isDm);
  const dmView = useCombatDmView(combatId, isDm);
  const combat = isDm ? dmView : masked;
  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <IconLink to={`/campaigns/${campaignId}`} end icon={ArrowLeft} className={styles.back}>
          The campaign
        </IconLink>
        <h1 className={styles.heading}>{combat.data?.combat.name ?? 'Combat'}</h1>
      </div>
      {combat.isError ? (
        <ErrorNotice error={combat.error} onRetry={() => combat.refetch()} />
      ) : !combat.data ? (
        <p role="status" className={styles.loading}>
          Drawing steel…
        </p>
      ) : (
        <Screen campaignId={campaignId} view={combat.data} dm={isDm ? (dmView.data ?? null) : null} />
      )}
    </div>
  );
}
