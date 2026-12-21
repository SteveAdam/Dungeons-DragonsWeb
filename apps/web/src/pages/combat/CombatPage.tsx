// P5-6: /campaigns/:campaignId/combat/:combatId, the combat screen. Everything comes from get_combat_view (masked by
// the database) and is fetched again whenever the combat changes; every action goes through the combat function with
// the version on screen. The screen computes nothing that counts: the shaded squares and the odds are guidance, and
// the function decides.
// P5-7: the DM gets get_combat_dm instead (hidden combatants, exact numbers, stat blocks, notes, the whole log) and
// the DM's controls beside the action panel.
import { ArrowLeft, List, Map as MapIcon, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { ICON_PROPS, IconLink, Paper } from '../../components/ui';
import { fullTurnResources, type CombatDmView, type CombatView } from '../../data/combat';
import {
  useAttackPreview,
  useCharacterWeapons,
  useCombatAction,
  useCombatDmView,
  useCombatView,
  type CombatActionRequest,
} from '../../hooks/useCombat';
import { useMyRole } from '../../hooks/useMembers';
import { useMap, useMapImageUrl } from '../../hooks/useMapView';
import { emitCombatCue } from '../../state/combatCues';
import { ActionPanel, type PendingMove } from './ActionPanel';
import { AttackTooltip } from './AttackTooltip';
import { CombatBoard } from './CombatBoard';
import { CombatantList } from './CombatantList';
import { CombatLog } from './CombatLog';
import { DmControls } from './dm/DmControls';
import {
  boardSize,
  clampZoom,
  DEFAULT_ZOOM,
  moveFeet,
  occupiedCells,
  reachableCells,
  straightPath,
  ZOOM_STEPS,
  type Cell,
} from './combatGrid';
import { InitiativeStrip } from './InitiativeStrip';
import styles from './Combat.module.css';

const TOOLTIP_ID = 'attack-tooltip';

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
  const reachable =
    movable && origin
      ? reachableCells({
          from: origin,
          size: movable.size,
          remainingFt: remaining,
          rule: combat.settings.diagonalRule,
          squareFt: combat.grid.squareFt,
          board,
          taken: occupiedCells(combatants, movable.id),
        })
      : new Set<string>();
  const pendingMove: PendingMove | null =
    origin && pendingTo
      ? { to: pendingTo, feet: moveFeet(origin, pendingTo, combat.settings.diagonalRule, combat.grid.squareFt) }
      : null;

  const run = (request: CombatActionRequest) => {
    setMessage(null);
    action.mutate(request, {
      onSuccess: result => {
        setMessage(resultText(request, result));
        if (request.action === 'move') setPendingTo(null);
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
  const confirmMove = () => {
    if (origin && pendingTo) run({ action: 'move', args: { path: straightPath(origin, pendingTo) } });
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
          </Paper>
        )}
      </div>

      <Paper texture="flat" className={styles.logArea}>
        <CombatLog log={view.log} combatants={combatants} />
      </Paper>
    </div>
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
