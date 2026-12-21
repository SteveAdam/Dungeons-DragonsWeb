// P5-5 (ENC-2, ENC-3): /campaigns/:campaignId/combat/new, the DM's encounter builder. Four steps on one page: the
// map and its grid, who fights, where they stand, and the summary with the Start button. Start creates the combat,
// adds everyone, rolls Initiative on the server and starts it, then opens the combat screen. Everyone else is sent
// back to the campaign; the combat function refuses them anyway.
//
// A random encounter (P3-2) arrives here with its creatures in the navigation state: { preload, mapId, name }.
import { ArrowLeft, LayoutGrid, Swords } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import {
  Button,
  Cell,
  ICON_PROPS,
  iconClasses,
  IconLink,
  Input,
  PageGrid,
  Paper,
  SectionTitle,
  Tag,
} from '../../components/ui';
import type { CombatSide, StartStep } from '../../data/combat';
import { friendlyMessage } from '../../data/errors';
import { useCampaign } from '../../hooks/useCampaigns';
import { useCharacters } from '../../hooks/useCharacters';
import {
  useEncounterLibrary,
  usePartyDangerStats,
  useStartEncounter,
  type LibraryEntry,
} from '../../hooks/useEncounter';
import { usePartyGroups } from '../../hooks/useHere';
import { useMaps } from '../../hooks/useMaps';
import { useMap, useMapImageUrl } from '../../hooks/useMapView';
import { useMyRole } from '../../hooks/useMembers';
import { useParty } from '../../hooks/useParty';
import { EncounterBoard, GridControls, type BoardImage } from './EncounterBoard';
import styles from './EncounterBuilder.module.css';
import {
  addCharacters,
  addCreatures,
  autoPlace,
  boardFor,
  calibrate,
  place,
  removeCombatant,
  setHidden,
  toPlanned,
  type DraftCombatant,
  type EncounterPreload,
} from './encounterDraft';
import {
  CombatantList,
  EncounterSummary,
  LibraryPicker,
  PartyPicker,
  type PartyChoice,
  type SummarySettings,
} from './EncounterParts';

/** A combat without a map is fought on a plain board of 20 by 12 squares. */
const PLAIN_BOARD = { cols: 20, rows: 12 };
const STEP_TEXT: Record<StartStep, string> = {
  create: 'Setting up the combat…',
  add: 'Bringing everyone in…',
  initiative: 'Rolling Initiative…',
  start: 'Starting round 1…',
};

export default function EncounterBuilderPage() {
  const { campaignId = '' } = useParams();
  const preload = (useLocation().state ?? {}) as EncounterPreload;
  const navigate = useNavigate();
  const role = useMyRole(campaignId);
  const campaign = useCampaign(campaignId);
  const isDm = role.data === 'dm';

  const [planId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(preload.name ? `${preload.name} encounter` : 'Encounter');
  const [mapId, setMapId] = useState<string | null>(preload.mapId ?? null);
  const [mapChosen, setMapChosen] = useState(!!preload.mapId);
  const [squareFt, setSquareFt] = useState(5);
  const [pxPerSquare, setPxPerSquare] = useState(70);
  const [calibrateSquares, setCalibrateSquares] = useState(5);
  const [calibrating, setCalibrating] = useState(false);
  const [list, setList] = useState<DraftCombatant[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [settings, setSettings] = useState<SummarySettings>({
    surprised: { party: false, enemy: false },
    groupedInitiative: false,
    showMonsterOdds: true,
  });
  const [step, setStep] = useState<StartStep | null>(null);

  const maps = useMaps(isDm ? campaignId : undefined, true);
  const map = useMap(mapId ?? undefined, true);
  const imageUrl = useMapImageUrl(map.data?.imagePath);
  const party = useParty(isDm ? campaignId : undefined);
  const groups = usePartyGroups(campaignId, isDm);
  const characters = useCharacters(isDm ? campaignId : undefined);
  const library = useEncounterLibrary(campaignId);
  const start = useStartEncounter();

  const names = useMemo(() => new Map((characters.data ?? []).map(c => [c.id, c.name])), [characters.data]);
  const choices = useMemo<PartyChoice[]>(() => {
    const out: PartyChoice[] = [];
    for (const g of groups.data ?? [])
      if (g.characterIds.length) out.push({ id: g.id, label: g.name, characterIds: g.characterIds, mapId: g.mapId });
    if (party.data) out.push({ id: 'party', label: party.data.name, characterIds: party.data.memberIds, mapId: null });
    return out;
  }, [groups.data, party.data]);

  // the random encounter's creatures, added once the library has loaded
  const preloaded = useRef(false);
  useEffect(() => {
    if (preloaded.current || !preload.preload?.length || library.entries.length === 0) return;
    preloaded.current = true;
    let next: DraftCombatant[] = [];
    for (const p of preload.preload) {
      const entry = library.entries.find(e => e.ref === p.monsterRef);
      if (entry) next = addCreatures(next, entry, p.count, 'enemy');
    }
    setList(l => [...l, ...next]);
  }, [library.entries, preload.preload]);

  const image: BoardImage = map.data
    ? { url: imageUrl.data ?? null, width: map.data.width, height: map.data.height }
    : { url: null, width: PLAIN_BOARD.cols * pxPerSquare, height: PLAIN_BOARD.rows * pxPerSquare };
  const board = boardFor(image.width, image.height, pxPerSquare);

  const characterIds = list.flatMap(c => (c.characterId ? [c.characterId] : []));
  const partyStats = usePartyDangerStats(campaignId, characterIds);
  const statsOf = (c: DraftCombatant) => library.entries.find(e => e.ref === c.monsterRef)?.stats;
  const allyStats = list.filter(c => c.kind !== 'character' && c.side === 'party').flatMap(c => statsOf(c) ?? []);
  const monsterStats = list.filter(c => c.side === 'enemy').flatMap(c => statsOf(c) ?? []);

  if (role.isSuccess && role.data === null) return <Navigate to="/campaigns" replace />;
  if (role.isSuccess && !isDm) return <Navigate to={`/campaigns/${campaignId}`} replace />;
  const failed = [campaign, role].find(q => q.isError);

  const addParty = (choice: PartyChoice) => {
    const chars = choice.characterIds.map(id => ({ id, name: names.get(id) ?? 'Character' }));
    setList(l => addCharacters(l, chars));
    if (!mapChosen && choice.mapId) setMapId(choice.mapId);
  };
  const addFromLibrary = (entry: LibraryEntry, count: number, side: CombatSide) =>
    setList(l => addCreatures(l, entry, count, side));

  const onStart = () => {
    start.mutate(
      {
        plan: {
          planId,
          campaignId,
          name: name.trim() || 'Encounter',
          mapId,
          grid: { squareFt, pxPerSquare },
          settings: { showMonsterOdds: settings.showMonsterOdds, groupedInitiative: settings.groupedInitiative },
          combatants: toPlanned(list),
          surprised: [
            ...(settings.surprised.party ? (['party'] as const) : []),
            ...(settings.surprised.enemy ? (['enemy'] as const) : []),
          ],
        },
        onStep: setStep,
      },
      { onSuccess: combatId => navigate(`/campaigns/${campaignId}/combat/${combatId}`) },
    );
  };

  return (
    <PageGrid className={styles.page}>
      <Cell className={styles.top}>
        <IconLink to={`/campaigns/${campaignId}`} end icon={ArrowLeft} className={styles.back}>
          {campaign.data?.name ?? 'The campaign'}
        </IconLink>
        {isDm && <Tag>DM only</Tag>}
      </Cell>
      <Cell>
        <SectionTitle as="h1" onDesk>
          New encounter
        </SectionTitle>
      </Cell>
      {failed ? (
        <Cell>
          <ErrorNotice error={failed.error} onRetry={() => failed.refetch()} />
        </Cell>
      ) : !isDm ? (
        <Cell>
          <p role="status" className={styles.status}>
            Setting out the battlefield…
          </p>
        </Cell>
      ) : (
        <>
          <Cell span={7} spanMd={6} className={styles.column}>
            <Paper as="section" texture="flat" className={styles.card} aria-labelledby="enc-map">
              <h2 id="enc-map" className={styles.title}>
                1. The map and its grid
              </h2>
              <div className={styles.row}>
                <label className={styles.field}>
                  Name
                  <Input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
                </label>
                <label className={styles.field}>
                  Map
                  <select
                    className={styles.select}
                    value={mapId ?? ''}
                    onChange={e => {
                      setMapId(e.target.value || null);
                      setMapChosen(true);
                    }}
                  >
                    <option value="">No map: a plain grid</option>
                    {(maps.data ?? []).map(m => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <GridControls
                squareFt={squareFt}
                pxPerSquare={pxPerSquare}
                calibrateSquares={calibrateSquares}
                calibrating={calibrating}
                onChange={next => {
                  if (next.squareFt !== undefined) setSquareFt(next.squareFt);
                  if (next.pxPerSquare !== undefined) setPxPerSquare(next.pxPerSquare);
                  if (next.calibrateSquares !== undefined) setCalibrateSquares(next.calibrateSquares);
                  if (next.calibrating !== undefined) setCalibrating(next.calibrating);
                }}
              />
              <p className={styles.hint}>
                {`${board.cols} by ${board.rows} squares of ${squareFt} feet.`}
                {chosen ? ` Click a square to place ${list.find(c => c.key === chosen)?.name ?? 'them'}.` : ''}
              </p>
              <EncounterBoard
                image={image}
                pxPerSquare={pxPerSquare}
                board={board}
                list={list}
                chosen={chosen}
                onChoose={setChosen}
                onPlace={(key, cell) => setList(l => place(l, key, cell, board))}
                calibrating={calibrating}
                onCalibrated={px => {
                  const next = calibrate(px, calibrateSquares);
                  if (next) setPxPerSquare(next);
                  setCalibrating(false);
                }}
              />
              <div className={styles.row}>
                <Button
                  variant="ghost"
                  className={iconClasses.host}
                  disabled={list.every(c => c.cell)}
                  onClick={() => setList(l => autoPlace(l, board))}
                >
                  <LayoutGrid {...ICON_PROPS} className={iconClasses.icon} />
                  Auto-place in rows
                </Button>
              </div>
            </Paper>
          </Cell>
          <Cell span={5} spanMd={6} className={styles.column}>
            <Paper as="section" texture="flat" className={styles.card} aria-labelledby="enc-who">
              <h2 id="enc-who" className={styles.title}>
                2. Who fights
              </h2>
              <PartyPicker choices={choices} names={names} onAdd={addParty} />
              <LibraryPicker entries={library.entries} loading={library.isLoading} onAdd={addFromLibrary} />
              {preload.unlinked?.length ? (
                <p className={styles.hint}>
                  {`The roll also turned up ${preload.unlinked.join(', ')}, with no monster linked: add them from the library.`}
                </p>
              ) : null}
              <h3 className={styles.subTitle}>3. Combatants</h3>
              <CombatantList
                list={list}
                chosen={chosen}
                onChoose={setChosen}
                onHidden={(key, on) => setList(l => setHidden(l, key, on))}
                onRemove={key => {
                  setList(l => removeCombatant(l, key));
                  if (chosen === key) setChosen(null);
                }}
              />
            </Paper>
            <Paper as="section" texture="flat" className={styles.card} aria-labelledby="enc-sum">
              <h2 id="enc-sum" className={styles.title}>
                4. Summary
              </h2>
              <EncounterSummary
                list={list}
                partyStats={characterIds.flatMap(id => partyStats.get(id) ?? [])}
                allyStats={allyStats}
                monsterStats={monsterStats}
                settings={settings}
                onSettings={setSettings}
              />
              <Button className={iconClasses.host} disabled={list.length === 0 || start.isPending} onClick={onStart}>
                <Swords {...ICON_PROPS} className={iconClasses.icon} />
                {start.isPending && step ? STEP_TEXT[step] : 'Start the combat'}
              </Button>
              {start.isError && (
                <p role="alert" className={styles.error}>
                  {`${friendlyMessage(start.error)} Press Start again to carry on from there.`}
                </p>
              )}
            </Paper>
          </Cell>
        </>
      )}
    </PageGrid>
  );
}
