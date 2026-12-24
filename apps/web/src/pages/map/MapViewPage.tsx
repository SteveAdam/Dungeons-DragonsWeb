import {
  ArrowUp,
  ChevronRight,
  CircleDashed,
  CloudSun,
  Eye,
  EyeOff,
  Map as MapIcon,
  MapPinPlus,
  PawPrint,
  Footprints,
  Lightbulb,
  Radio,
  Ruler,
  Scaling,
  Settings2,
  Shield,
  ShieldAlert,
  Swords,
  Thermometer,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Button, Cell, ICON_PROPS, iconClasses, IconLink, PageGrid, Tag, Toggle } from '../../components/ui';
import { friendlyMessage, toDataError } from '../../data/errors';
import type { Member } from '../../data/members';
import type { PingMute } from '../../data/pings';
import { useAuth } from '../../auth/authContext';
import { useMembers } from '../../hooks/useMembers';
import { useLivePings, useMutePings, usePingMutes, useSendPing } from '../../hooks/usePings';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { nearestPinName, pingAnnouncement, pingColour, pingColourValue } from '../../lib/pings';
import type { MapTrailStep } from '../../data/maps';
import type { PartyGroup } from '../../data/partyGroups';
import type { MemberVitals } from '../../data/groupTokens';
import type { Pin } from '../../data/pins';
import type { RegionContent } from '../../data/regionContent';
import type { Region } from '../../data/regions';
import type { SpawnPin } from '../../data/spawnPins';
import { useCampaign } from '../../hooks/useCampaigns';
import {
  useEntranceCounts,
  useMemberVitals,
  usePlaceGroup,
  useSetSpotlight,
  useShareGroupPositions,
  useSpotlight,
} from '../../hooks/useGroupMap';
import {
  useAddFogStroke,
  useClearFog,
  useFogBroadcast,
  useFogStrokes,
  useLiveFog,
  useReplaceFog,
  useSetMapFog,
  type FogEvent,
} from '../../hooks/useFog';
import { useCreateGroup, usePartyGroups } from '../../hooks/useHere';
import { useDmMode } from '../../hooks/useDmMode';
import { useMedia } from '../../hooks/useMedia';
import { useRealtime } from '../../hooks/useRealtime';
import { usePlayerShell } from '../../hooks/usePlayerShell';
import {
  useCreatePin,
  useMap,
  useMapImageUrl,
  useMapTrail,
  usePins,
  useSetMapVisible,
  useSubMaps,
  useUpdatePin,
} from '../../hooks/useMapView';
import { useCreateSpawnPin, useRegionContent, useSpawnPins, useUpdateSpawnPin } from '../../hooks/useRegionContent';
import { useCreateRegion, useRegions, useUpdateRegion } from '../../hooks/useRegions';
import type { ImagePoint } from '../../lib/mapCoordinates';
import {
  fitPoints,
  fogSummary,
  MAX_STROKE_POINTS,
  oppositeStroke,
  renderFog,
  revealedFraction,
  simplifyFog,
  summaryCell,
  type FogPoint,
  type FogStroke,
} from '../../lib/fog';
import { nextGroup, regionAt, tokenPoint } from '../../lib/groupTokens';
import { gridCellPx } from '../../lib/mapGeometry';
import { useShowDmIndicator } from '../../state/dmIndicator';
import { useMapMode } from '../../state/mapMode';
import { Compass } from './Compass';
import { LayersMenu, type LayerState } from './LayersMenu';
import { MapCanvas, type GroupTokenView, type RegionCircle } from './MapCanvas';
import { MapSettingsPanel } from './MapSettingsPanel';
import toolStyles from './MapTools.module.css';
import { WeatherPanel } from './WeatherPanel';
import { todayOf, weatherOfDay } from '../../data/weather';
import { useCalendar } from '../../hooks/useCalendar';
import { useUpdateWeatherZone, useWeatherDays, useWeatherZones } from '../../hooks/useWeather';
import styles from './MapView.module.css';
import { MeasureBar } from './MeasureBar';
import type { CanvasTravelRoute } from './MapCanvas';
import { CalibrateBar } from './travel/CalibrateBar';
import { JourneyPanel } from './travel/JourneyPanel';
import { JourneyProgress } from './travel/JourneyProgress';
import { TravelPlanner } from './travel/TravelPlanner';
import { planFor } from './travel/travelText';
import { useRoutes } from '../../hooks/useTravel';
import { useSetMapTools } from '../../hooks/useMapView';
import { useLightAction, useLights } from '../../hooks/useLight';
import { LightSummary } from '../../components/light/LightSummary';
import { ambientNow, feetPerPixel } from '../../components/light/lightText';
import type { MapLight } from '../../data/light';
import { LightPanel } from './light/LightPanel';
import { FoundTraps } from '../../components/traps/FoundTraps';
import type { ShapeTrap } from '../../components/traps/TrapShapes';
import { useCharacters } from '../../hooks/useCharacters';
import {
  useFoundTraps,
  useMapTraps,
  useRequestDisarm,
  useResolveTrap,
  useTrapAction,
  useTrapCheck,
  useTrapLog,
  useTrapPrompts,
  useTrapUpdates,
} from '../../hooks/useTraps';
import type { FoundTrap, MapTrap, TrapLogEntry, TrapPrompt } from '../../data/traps';
import { clickTrap, newTrapEdit, type TrapEdit } from './traps/trapEdit';
// P6-11: part of this (lazy) page: a chunk of its own would split the shared chunks and grow the main bundle
import { TrapPanel } from './traps/TrapPanel';
import { DEFAULT_LIGHT_FORM, type LightForm } from '../../components/light/lightText';
import { PingMenu } from './PingMenu';
import { PinPanel } from './PinPanel';
import { PinSearch } from './PinSearch';
import { RegionPanel } from './RegionPanel';
import { SpawnPinPanel } from './SpawnPinPanel';
import { BRUSH_MAX, BRUSH_MIN, FogToolbar } from './fog/FogToolbar';
import { GroupStrip } from './table/GroupStrip';
import { GroupTracker } from './table/GroupTracker';
import { ModeSwitch } from './table/ModeSwitch';
import { HerePanel } from '../characters/here/HerePanel';
import { ActionBar } from './live/ActionBar';
import { LiveTools } from './live/LiveTools';

const NO_SUB_MAPS: ReadonlySet<string> = new Set();
const NO_TRAIL: MapTrailStep[] = [];
const NO_REGIONS: Region[] = [];
const NO_PINS: Pin[] = [];

type Selection = { kind: 'pin' | 'region' | 'spawn'; id: string } | { kind: 'settings' } | { kind: 'weather' };
/** P6-9 adds calibrating the scale and planning a journey: both, like measuring, add points with clicks. */
type MapTool =
  'pin' | 'region' | 'spawn' | 'measure' | 'weather' | 'ping' | 'calibrate' | 'travel' | 'lights' | 'traps';
const NO_MAP_TRAPS: MapTrap[] = [];
const NO_FOUND_TRAPS: FoundTrap[] = [];
const NO_TRAP_PROMPTS: TrapPrompt[] = [];
const NO_TRAP_LOG: TrapLogEntry[] = [];
const NO_LIGHTS: MapLight[] = [];
const POINT_TOOLS: readonly (MapTool | null)[] = ['measure', 'calibrate', 'travel'];
const NO_ROUTES: CanvasTravelRoute[] = [];
const NO_SPAWN_PINS: SpawnPin[] = [];
const NO_CONTENT: RegionContent[] = [];
const NO_GROUPS: PartyGroup[] = [];
const NO_VITALS: MemberVitals[] = [];
const NO_STROKES: FogStroke[] = [];
const NO_MEMBERS: Member[] = [];
const NO_MUTES: PingMute[] = [];
const UNDO_DEPTH = 20;
const newKey = () => crypto.randomUUID();

/**
 * Map view, prep mode (P0-8). Everything hidden is requested only while a DM has DM mode on, so a player and a
 * DM previewing as one make exactly the same requests: no hidden map, no hidden pin, no DM notes.
 */
export function MapViewPage() {
  const { mapId = '' } = useParams();
  // a new map (entering a detail map, or going back up) starts fresh: new Leaflet view, no selection. DM mode
  // lives in a store outside the page, so it carries over.
  return <MapView key={mapId} />;
}

function MapView() {
  const { campaignId = '', mapId = '' } = useParams();
  const navigate = useNavigate();
  const campaign = useCampaign(campaignId);
  const { isDm, dmMode, setDmMode } = useDmMode(campaignId);
  useShowDmIndicator(dmMode);
  // P4-2: the DM runs the game in table mode (no editing tools or panels, the tracker beside the map) and prepares in
  // prep mode. Everyone else already has the table view.
  const [mode, setMode] = useMapMode(campaignId);
  const table = dmMode && mode === 'table';
  // P4-11: the live table's shape: three columns on a tablet held sideways or wider, two under the map on one held
  // upright, one on a phone. A player on a phone gets the shell: the map, with what is here in a sheet over it.
  const threePanes = useMedia('panes');
  const narrow = useMedia('below-tablet');
  const panes = threePanes ? 'three' : narrow ? 'one' : 'two';
  const { shell } = usePlayerShell(dmMode ? undefined : campaignId);

  const map = useMap(mapId, dmMode);
  const pins = usePins(mapId, dmMode);
  const pinIds = useMemo(() => (pins.data ?? []).map(p => p.id), [pins.data]);
  const trail = useMapTrail(map.data, dmMode);
  const image = useMapImageUrl(map.data?.imagePath);
  // P6-10: the map's light sources (everyone who can see the map sees them)
  const lights = useLights(mapId);
  const lightAction = useLightAction(campaignId, mapId);
  const createPin = useCreatePin(mapId);
  const updatePin = useUpdatePin(mapId);
  const setVisible = useSetMapVisible(campaignId);
  const regions = useRegions(mapId, dmMode);
  const createRegion = useCreateRegion(mapId);
  const updateRegion = useUpdateRegion(mapId);
  const regionIds = useMemo(() => (regions.data ?? []).map(r => r.id), [regions.data]);
  const subMaps = useSubMaps(mapId, pinIds, regionIds, dmMode);
  // spawn pins and region content are DM only: asked for only while DM mode is on
  const spawnPins = useSpawnPins(mapId, dmMode);
  const content = useRegionContent(regionIds, dmMode);
  const createSpawnPin = useCreateSpawnPin(mapId);
  const updateSpawnPin = useUpdateSpawnPin(mapId);
  // what a player sees: the zones on a map they can read, each with today's weather as an icon
  const allZones = useWeatherZones(campaignId);
  const updateZone = useUpdateWeatherZone(campaignId);
  const calendar = useCalendar(campaignId);
  const mapZones = useMemo(() => (allZones.data ?? []).filter(z => z.mapId === mapId), [allZones.data, mapId]);
  const zoneDays = useWeatherDays(
    campaignId,
    mapZones.map(z => z.id),
  );
  const today = todayOf(campaign.data?.gameSeconds ?? 0);
  const canvasZones = useMemo(
    () =>
      mapZones.map(z => ({
        ...z,
        condition: weatherOfDay(z, today, calendar.data ?? null, zoneDays.data ?? []).condition,
      })),
    [mapZones, today, calendar.data, zoneDays.data],
  );
  // P4-2: group tokens. What a player may read of the groups is the database's decision (their own, or all when shared).
  const groups = usePartyGroups(campaignId, !!campaignId);
  const groupList = groups.data ?? NO_GROUPS;
  const vitals = useMemberVitals(campaignId, dmMode);
  const entranceCounts = useEntranceCounts(mapId);
  const spotlight = useSpotlight(campaignId, dmMode);
  const placeGroup = usePlaceGroup(campaignId);
  const setSpotlight = useSetSpotlight(campaignId);
  const share = useShareGroupPositions(campaignId, groupList);
  const createGroup = useCreateGroup(campaignId);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const fogStrokes = useFogStrokes(mapId, map.data?.fogEnabled === true || dmMode);
  const liveFog = useLiveFog(mapId);
  const fogBroadcast = useFogBroadcast(campaignId, map.data, groups.data ?? NO_GROUPS);
  const addStroke = useAddFogStroke(mapId);
  const clearFogM = useClearFog(mapId);
  const replaceFogM = useReplaceFog(mapId);
  const setMapFog = useSetMapFog();
  const [fogTools, setFogTools] = useState(false);
  const [brushMode, setBrushMode] = useState<'reveal' | 'hide' | null>(null);
  const [brushRadius, setBrushRadius] = useState(60);
  const [fogGroupChoice, setFogGroupChoice] = useState<string | null>(null);
  const [draftStroke, setDraftStroke] = useState<FogStroke | null>(null);
  const [undoStack, setUndoStack] = useState<FogStroke[]>([]);
  const strokeKey = useRef('');
  const [showTokens, setShowTokens] = useState(true);
  // a token being dragged or nudged is drawn where it is going, until the move is saved
  const [moving, setMoving] = useState<Record<string, ImagePoint>>({});
  const nudgeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = nudgeTimers.current;
    return () => timers.forEach(t => clearTimeout(t));
  }, []);
  const steps = trail.data ?? NO_TRAIL;
  const up = steps.length > 0 ? steps[steps.length - 1] : null;
  // the maps that cannot go beneath a pin or region on this map: this one and every map above it
  const excludeMapIds = useMemo(() => [mapId, ...steps.map(s => s.mapId)], [mapId, steps]);

  // one thing is open in the side panel at a time: a pin, a region or the map settings
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tool, setTool] = useState<MapTool | null>(null);
  const [zoneDraft, setZoneDraft] = useState<RegionCircle | null>(null);
  const [layers, setLayers] = useState<LayerState>({ pins: true, regions: true, grid: true, compass: true });
  const [route, setRoute] = useState<ImagePoint[]>([]);
  const [lightForm, setLightForm] = useState<LightForm>(DEFAULT_LIGHT_FORM);
  const [focus, setFocus] = useState<{ x: number; y: number; key: number } | null>(null);
  const selected =
    !table && layers.pins && selection?.kind === 'pin' ? (pins.data?.find(p => p.id === selection.id) ?? null) : null;
  const selectedRegion =
    !table && layers.regions && selection?.kind === 'region'
      ? (regions.data?.find(r => r.id === selection.id) ?? null)
      : null;
  const placing = tool === 'pin' && dmMode && !table && layers.pins;
  const drawing = tool === 'region' && dmMode && !table && layers.regions;
  const measuring = tool === 'measure';
  const calibrating = tool === 'calibrate' && dmMode && !table;
  const planning = tool === 'travel' && dmMode;
  const lighting = tool === 'lights' && dmMode;
  // P6-11: traps. The DM reads every trap on the map; a player only the ones their groups have found
  const trapping = tool === 'traps' && dmMode;
  useTrapUpdates();
  const mapTraps = useMapTraps(mapId, dmMode);
  const foundTraps = useFoundTraps(mapId, !dmMode);
  const trapPrompts = useTrapPrompts(campaignId, dmMode);
  const trapLog = useTrapLog(campaignId, trapping);
  const trapAction = useTrapAction(campaignId, mapId);
  const resolveTrap = useResolveTrap(campaignId);
  const requestDisarm = useRequestDisarm(campaignId);
  const trapCheck = useTrapCheck(campaignId);
  const characters = useCharacters(campaignId);
  const [trapEdit, setTrapEdit] = useState<TrapEdit>(newTrapEdit);
  const [disarmSent, setDisarmSent] = useState<string | null>(null);
  const canvasTraps = useMemo((): ShapeTrap[] => {
    if (!dmMode) return (foundTraps.data ?? NO_FOUND_TRAPS).map(t => ({ ...t, state: null }));
    const list: ShapeTrap[] = (mapTraps.data ?? NO_MAP_TRAPS).map(t =>
      trapping && t.id === trapEdit.id ? { ...t, ...trapEdit.draft } : t,
    );
    // a drawn area being placed shows once it has its corners
    if (trapping && !trapEdit.id && trapEdit.draft.shape === 'polygon' && trapEdit.draft.points.length >= 3) {
      list.push({ ...trapEdit.draft, id: 'trap-draft', state: 'armed' });
    }
    return list;
  }, [dmMode, foundTraps.data, mapTraps.data, trapping, trapEdit]);
  const waitingTraps = trapPrompts.data?.length ?? 0;
  const spawning = tool === 'spawn' && dmMode && !table;
  const drawingZone = tool === 'weather' && dmMode && !table;
  const selectedSpawn =
    dmMode && !table && selection?.kind === 'spawn' ? (spawnPins.data?.find(p => p.id === selection.id) ?? null) : null;
  const subMapPinIds = useMemo(() => (subMaps.data ? new Set(subMaps.data.byPin.keys()) : NO_SUB_MAPS), [subMaps.data]);
  const subMapRegionIds = useMemo(
    () => (subMaps.data ? new Set(subMaps.data.byRegion.keys()) : NO_SUB_MAPS),
    [subMaps.data],
  );
  const selectPin = (id: string) => setSelection({ kind: 'pin', id });

  // P4-7: a [[link]] to a pin opens the map at ?pin=…: once the pins are in, select it and fly there (once per link)
  const [searchParams] = useSearchParams();
  const linkedPin = searchParams.get('pin');
  const landedOn = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedPin || landedOn.current === linkedPin) return;
    const pin = pins.data?.find(p => p.id === linkedPin);
    if (!pin) return;
    landedOn.current = linkedPin;
    setSelection({ kind: 'pin', id: pin.id });
    setFocus({ x: pin.x, y: pin.y, key: Date.now() });
  }, [linkedPin, pins.data]);
  const toggleTool = (which: MapTool) =>
    setTool(t => {
      const next = t === which ? null : which;
      // the measured, calibrated or planned points belong to the tool that drew them
      if (POINT_TOOLS.includes(t) || POINT_TOOLS.includes(next)) setRoute([]);
      return next;
    });

  // Alt+Up goes up one level, as the button does (MAP-2). Not while typing, where Alt+Up may mean something else.
  useEffect(() => {
    if (!up) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.key !== 'ArrowUp') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      navigate(`/campaigns/${campaignId}/maps/${up.mapId}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [up, navigate, campaignId]);

  // P4-4: pings. Anyone may ping unless the DM turned player pings off or muted them (the database refuses too); the
  // DM always can. A ping is shown to everyone viewing this map, and said in words for screen readers.
  const { session } = useAuth();
  const myId = session?.user.id;
  const members = useMembers(campaignId);
  const memberList = members.data ?? NO_MEMBERS;
  const me = memberList.find(m => m.userId === myId);
  const mutes = usePingMutes(campaignId);
  const muteList = mutes.data ?? NO_MUTES;
  const mutedMe = !isDm && muteList.some(m => m.userId === myId);
  const pingsEnabled = campaign.data?.pingsEnabled !== false;
  const canPing = isDm || (pingsEnabled && !mutedMe && me?.role !== 'spectator');
  const mutePlayer = useMutePings(campaignId);
  const pingSize = useMemo(
    () => ({ width: map.data?.width ?? 0, height: map.data?.height ?? 0 }),
    [map.data?.width, map.data?.height],
  );
  const pingPins = useMemo(() => (layers.pins ? (pins.data ?? NO_PINS) : NO_PINS), [layers.pins, pins.data]);
  const livePings = useLivePings({ mapId, size: pingSize, members: memberList, pingsEnabled, pins: pingPins });
  const sendPing = useSendPing(mapId, me, memberList);
  const [pingNote, setPingNote] = useState<string | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const pinging = tool === 'ping' && canPing;
  const pingAt = async (point: ImagePoint) => {
    const result = await sendPing(point);
    if (!result) return setPingNote('Pings need a live connection to the table.');
    if (result.ok) {
      setPingNote(null);
      if (me) {
        livePings.showOwn({
          sender: me.userId,
          x: point.x,
          y: point.y,
          colour: pingColour(me.userId, memberList),
          name: me.displayName,
        });
      }
    } else if (result.reason === 'rate-limited') {
      setPingNote('One ping every two seconds: wait a moment.');
    } else if (result.reason === 'failed' && toDataError(result.error).kind === 'forbidden') {
      setPingNote('Your pings are off for now.');
      void mutes.refetch();
    } else {
      setPingNote(result.reason === 'failed' ? friendlyMessage(result.error) : 'That ping could not be sent.');
    }
  };

  // Escape leaves add-pin, draw-region or measuring mode
  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setTool(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool]);

  const regionList = regions.data ?? NO_REGIONS;
  // P6-9: the DM reads every route on the map; a player only their group's shared ones
  const routes = useRoutes(mapId, !!mapId && (dmMode || !isDm));
  const setScale = useSetMapTools();
  // saves a group's spot: entering a different map or region moves the group first, so what it notices is revealed
  const commitToken = (group: PartyGroup, point: ImagePoint) => {
    const regionId = regionAt(point, regionList)?.id ?? null;
    const move = group.mapId !== mapId || group.regionId !== regionId ? { mapId, regionId } : null;
    placeGroup.mutate(
      { group, point, move },
      {
        // P6-11: then the passive check for traps near it, and any it walked into
        onSuccess: () => trapCheck.mutate(group),
        onSettled: () =>
          setMoving(m => {
            const { [group.id]: _done, ...rest } = m;
            void _done;
            return rest;
          }),
      },
    );
  };
  const moveToken = (groupId: string, point: ImagePoint, now: boolean) => {
    const group = groupList.find(g => g.id === groupId);
    if (!group) return;
    setMoving(m => ({ ...m, [groupId]: point }));
    clearTimeout(nudgeTimers.current.get(groupId));
    if (now) return commitToken(group, point);
    // arrow keys come in a run: save when they stop
    nudgeTimers.current.set(
      groupId,
      setTimeout(() => commitToken(group, point), 500),
    );
  };
  // P4-12: the table learns which map a DM has open, to mark the players whose group is elsewhere. A map players may
  // not see is never named.
  const realtime = useRealtime();
  const sharedMapId = isDm && map.data?.visibleToPlayers ? mapId : null;
  useEffect(() => {
    realtime?.setMap(sharedMapId);
    return () => realtime?.setMap(null);
  }, [realtime, sharedMapId]);

  // P4-3: fog of war (cosmetic). Players read their fog (shared, or their group's) and see it opaque; the DM sees the
  // fog being drawn (shared, or the chosen group's) see-through.
  const fogOn = map.data?.fogEnabled === true;
  const perGroup = map.data?.fogMode === 'per_group';
  const fogGroupId = perGroup ? (fogGroupChoice ?? selectedGroupId ?? groupList[0]?.id ?? null) : null;
  const shownStrokes = useMemo(() => {
    const saved = (fogStrokes.data ?? []).filter(s =>
      dmMode ? s.groupId === fogGroupId : perGroup ? s.groupId !== null : s.groupId === null,
    );
    const live = dmMode ? [] : [...liveFog.values()].filter(s => (perGroup ? s.groupId !== null : s.groupId === null));
    return [...saved, ...live, ...(draftStroke ? [draftStroke] : [])];
  }, [fogStrokes.data, liveFog, draftStroke, dmMode, perGroup, fogGroupId]);
  const fogText = useMemo(() => {
    if (!fogOn || !map.data) return null;
    const { width, height } = map.data;
    return fogSummary(revealedFraction(renderFog(shownStrokes, width, height, summaryCell(width, height))));
  }, [fogOn, map.data, shownStrokes]);
  const editingStrokes = dmMode ? (fogStrokes.data ?? []).filter(s => s.groupId === fogGroupId) : NO_STROKES;
  const brushing = dmMode && fogTools && fogOn && brushMode !== null && !(perGroup && !fogGroupId);
  const fogEvent = (kind: FogEvent['kind'], stroke: FogStroke, key: string): FogEvent => ({
    mapId,
    groupId: fogGroupId,
    kind,
    strokeKey: key,
    mode: stroke.mode,
    radius: Math.round(stroke.radius),
    points: stroke.points.length > 500 ? [] : stroke.points.map(p => [p[0], p[1]] as [number, number]),
  });
  const fogReload = () => fogBroadcast(fogEvent('reload', { mode: 'hide_all', radius: 0, points: [] }, newKey()));
  const saveStroke = (stroke: FogStroke, key: string, undoable: boolean) =>
    addStroke.mutate(
      { groupId: fogGroupId, stroke },
      {
        onSuccess: () => {
          if (undoable) setUndoStack(u => [...u, stroke].slice(-UNDO_DEPTH));
          fogBroadcast(stroke.points.length > 500 ? fogEvent('reload', stroke, key) : fogEvent('final', stroke, key));
        },
        onSettled: () => setDraftStroke(null),
      },
    );
  const onBrushStroke = (points: FogPoint[], done: boolean) => {
    if (!brushMode) return;
    if (!strokeKey.current) strokeKey.current = newKey();
    if (!done) {
      const live: FogStroke = { mode: brushMode, radius: brushRadius, points };
      setDraftStroke(live);
      // others see it grow: sendBatched lets one part through every 100 ms (P4-12)
      fogBroadcast(
        fogEvent('partial', { ...live, points: fitPoints(points, 500, brushRadius / 8) }, strokeKey.current),
      );
      return;
    }
    const key = strokeKey.current;
    strokeKey.current = '';
    const stroke: FogStroke = {
      mode: brushMode,
      radius: brushRadius,
      points: fitPoints(points, MAX_STROKE_POINTS, Math.max(0.5, brushRadius / 8)),
    };
    setDraftStroke(stroke);
    saveStroke(stroke, key, true);
  };
  const undoFog = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last || addStroke.isPending) return;
    setUndoStack(u => u.slice(0, -1));
    saveStroke(oppositeStroke(last), newKey(), false);
  };
  const undoRef = useRef(undoFog);
  useEffect(() => {
    undoRef.current = undoFog;
  });
  const clearAll = (mode: 'reveal' | 'hide') =>
    clearFogM.mutate(
      { groupId: fogGroupId, mode },
      {
        onSuccess: () => {
          setUndoStack([]);
          fogReload();
        },
      },
    );
  const simplifyNow = () => {
    if (!map.data) return;
    const simpler = simplifyFog(editingStrokes, map.data.width, map.data.height);
    replaceFogM.mutate(
      { groupId: fogGroupId, strokes: simpler },
      {
        onSuccess: () => {
          setUndoStack([]);
          fogReload();
        },
      },
    );
  };
  // fog keys: R reveal brush, H hide brush, [ and ] size, Ctrl+Z undo, Esc put the brush down
  useEffect(() => {
    if (!fogTools || !dmMode) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoRef.current();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'r') setBrushMode(m => (m === 'reveal' ? null : 'reveal'));
      else if (key === 'h') setBrushMode(m => (m === 'hide' ? null : 'hide'));
      else if (e.key === '[') setBrushRadius(r => Math.max(BRUSH_MIN, Math.round(r / 1.25)));
      else if (e.key === ']') setBrushRadius(r => Math.min(BRUSH_MAX, Math.round(r * 1.25)));
      else if (e.key === 'Escape') setBrushMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fogTools, dmMode]);

  const tokensHere = groupList.filter(g => g.mapId === mapId);
  const groupTokens: GroupTokenView[] = showTokens
    ? tokensHere.map((g, i) => ({
        id: g.id,
        name: g.name,
        color: g.color,
        count: g.memberCount,
        ...(moving[g.id] ??
          tokenPoint(g, regionList, { width: map.data?.width ?? 0, height: map.data?.height ?? 0 }, i)),
      }))
    : [];

  const campaignName = campaign.data?.name ?? 'Campaign';
  const breadcrumb = (
    <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
      <IconLink to={`/campaigns/${campaignId}/maps`} icon={Swords}>
        {campaignName}
      </IconLink>
      {steps.map(step => (
        <span key={step.mapId} className={styles.crumb}>
          <ChevronRight {...ICON_PROPS} className={styles.crumbSep} />
          <IconLink to={`/campaigns/${campaignId}/maps/${step.mapId}`} icon={MapIcon}>
            {step.name}
          </IconLink>
        </span>
      ))}
      <ChevronRight {...ICON_PROPS} className={styles.crumbSep} />
      <span aria-current="page">{map.data?.name ?? 'Map'}</span>
    </nav>
  );

  if (map.isPending) {
    return (
      <main className={styles.page}>
        {breadcrumb}
        <p role="status" className={styles.status}>
          Unrolling the map…
        </p>
      </main>
    );
  }
  if (map.isError) {
    return (
      <main className={styles.page}>
        {breadcrumb}
        <ErrorNotice error={map.error} onRetry={() => map.refetch()} />
      </main>
    );
  }

  const current = map.data;
  const toggleFogTools = () => {
    setFogTools(v => !v);
    setBrushMode(null);
  };
  const tracker = table && (
    <GroupTracker
      groups={groupList}
      vitals={vitals.data ?? NO_VITALS}
      mapId={mapId}
      regions={regionList}
      selectedGroupId={selectedGroupId}
      spotlight={spotlight.data ?? null}
      sharePositions={campaign.data?.shareGroupPositions === true}
      busy={placeGroup.isPending || setSpotlight.isPending || createGroup.isPending || share.isPending}
      onSelect={setSelectedGroupId}
      onJump={target => navigate(`/campaigns/${campaignId}/maps/${target}`)}
      onBringHere={group => commitToken(group, { x: current.width / 2, y: current.height / 2 })}
      onMoveToRegion={(group, regionId) => {
        const region = regionList.find(r => r.id === regionId);
        if (!region) return;
        const move = group.mapId !== mapId || group.regionId !== regionId ? { mapId, regionId } : null;
        placeGroup.mutate(
          { group, point: { x: region.cx, y: region.cy }, move },
          { onSuccess: () => trapCheck.mutate(group) },
        );
      }}
      onSpotlight={(groupId, summary) => setSpotlight.mutate({ groupId, summary })}
      onNewGroup={() => createGroup.mutate(nextGroup(groupList))}
      onShare={on => share.mutate(on)}
    />
  );
  const size = { width: current.width, height: current.height };
  const cell = gridCellPx(size, current.tools);
  // P6-10: the light layer, drawn once the map has a scale; described in words either way
  const lightList = lights.data ?? NO_LIGHTS;
  const ambient = ambientNow(current.ambientLight, campaign.data?.gameSeconds ?? 0);
  const ftPerPx = feetPerPixel(current.tools, current.width);
  const canvasLight =
    ftPerPx && (ambient.level !== 'bright' || (lighting && lightList.length > 0))
      ? { lights: lightList, ambient: ambient.level, ftPerPx, showSources: lighting }
      : null;
  const showLightSummary = lightList.length > 0 || current.ambientLight !== 'bright';
  // P6-9: journeys under way are drawn for the DM, and every route while planning; players see what is shared
  const canvasRoutes = (routes.data ?? []).flatMap((r): CanvasTravelRoute[] => {
    if (dmMode && !planning && r.status !== 'active') return [];
    const plan = planFor(r.points, regionList, size, current.tools, r.pace, r.hoursPerDay);
    return [
      { id: r.id, name: r.name, points: r.points, stops: plan?.days.map(d => d.stop) ?? [], daysDone: r.dayIndex },
    ];
  });
  const actionError =
    createPin.error ??
    updatePin.error ??
    createRegion.error ??
    updateRegion.error ??
    setVisible.error ??
    pins.error ??
    regions.error ??
    subMaps.error ??
    spawnPins.error ??
    createSpawnPin.error ??
    updateSpawnPin.error ??
    placeGroup.error ??
    setSpotlight.error ??
    createGroup.error ??
    addStroke.error ??
    clearFogM.error ??
    replaceFogM.error ??
    setMapFog.error;
  return (
    <PageGrid className={`${styles.mapGrid} ${table ? styles.live : ''} ${shell ? styles.phoneShell : ''}`}>
      {/* the red band: where you are in the layers, and the way up */}
      <Cell className={styles.topBar}>
        {breadcrumb}
        {up && (
          <IconLink
            to={`/campaigns/${campaignId}/maps/${up.mapId}`}
            icon={ArrowUp}
            aria-keyshortcuts="Alt+ArrowUp"
            title="Up one level (Alt+Up)"
          >
            Up one level
          </IconLink>
        )}
        {isDm && dmMode && (
          <ModeSwitch
            mode={mode}
            onChange={next => {
              setMode(next);
              setTool(null);
              setSelection(null);
            }}
          />
        )}
        {isDm && <Toggle checked={dmMode} onChange={setDmMode} label="DM mode" />}
      </Cell>

      {/* the tool rail: DM tools, then the view tools; a row of its own on narrower screens */}
      <Cell span={table ? 12 : 2} spanMd={6} className={`${styles.rail} ${table ? styles.railRow : ''}`}>
        {dmMode && !table && (
          <div role="toolbar" aria-label="Map tools" className={styles.tools}>
            <Button
              variant={placing ? 'primary' : 'ghost'}
              aria-pressed={placing}
              className={iconClasses.host}
              onClick={() => {
                setLayers(l => ({ ...l, pins: true }));
                toggleTool('pin');
              }}
            >
              <MapPinPlus {...ICON_PROPS} className={iconClasses.icon} />
              {placing ? 'Click the map to place it' : 'Add pin'}
            </Button>
            <Button
              variant={drawing ? 'primary' : 'ghost'}
              aria-pressed={drawing}
              className={iconClasses.host}
              onClick={() => {
                setLayers(l => ({ ...l, regions: true }));
                toggleTool('region');
              }}
            >
              <CircleDashed {...ICON_PROPS} className={iconClasses.icon} />
              {drawing ? 'Click the centre, then the edge' : 'Add region'}
            </Button>
            <Button
              variant={spawning ? 'primary' : 'ghost'}
              aria-pressed={spawning}
              className={iconClasses.host}
              onClick={() => toggleTool('spawn')}
            >
              <PawPrint {...ICON_PROPS} className={iconClasses.icon} />
              {spawning ? 'Click the map to place it' : 'Add spawn pin'}
            </Button>
            <Button
              variant={drawingZone ? 'primary' : 'ghost'}
              aria-pressed={drawingZone}
              className={iconClasses.host}
              onClick={() => toggleTool('weather')}
            >
              <CloudSun {...ICON_PROPS} className={iconClasses.icon} />
              {drawingZone ? 'Click the centre, then the edge' : 'Draw weather zone'}
            </Button>
            <Button
              variant={selection?.kind === 'weather' ? 'primary' : 'ghost'}
              aria-pressed={selection?.kind === 'weather'}
              className={iconClasses.host}
              onClick={() => setSelection(s => (s?.kind === 'weather' ? null : { kind: 'weather' }))}
            >
              <Thermometer {...ICON_PROPS} className={iconClasses.icon} />
              Weather
            </Button>
            <Button
              variant={fogTools ? 'primary' : 'ghost'}
              aria-pressed={fogTools}
              className={iconClasses.host}
              onClick={() => {
                setFogTools(v => !v);
                setBrushMode(null);
                setTool(null);
              }}
            >
              <EyeOff {...ICON_PROPS} className={iconClasses.icon} />
              Fog of war
            </Button>
            <Button
              variant={selection?.kind === 'settings' ? 'primary' : 'ghost'}
              aria-pressed={selection?.kind === 'settings'}
              className={iconClasses.host}
              onClick={() => setSelection(s => (s?.kind === 'settings' ? null : { kind: 'settings' }))}
            >
              <Settings2 {...ICON_PROPS} className={iconClasses.icon} />
              Map settings
            </Button>
            <Button
              variant="ghost"
              className={iconClasses.host}
              disabled={setVisible.isPending}
              onClick={() => setVisible.mutate({ mapId: current.id, visible: !current.visibleToPlayers })}
            >
              {current.visibleToPlayers ? (
                <Eye {...ICON_PROPS} className={iconClasses.icon} />
              ) : (
                <EyeOff {...ICON_PROPS} className={iconClasses.icon} />
              )}
              {current.visibleToPlayers ? 'Map visible to players' : 'Map hidden from players'}
            </Button>
            {!current.visibleToPlayers && <Tag>Players cannot see this map</Tag>}
          </div>
        )}

        <div role="toolbar" aria-label="View" className={toolStyles.viewBar}>
          <Button
            variant={measuring ? 'primary' : 'ghost'}
            aria-pressed={measuring}
            className={iconClasses.host}
            onClick={() => {
              if (measuring) setRoute([]);
              toggleTool('measure');
            }}
          >
            <Ruler {...ICON_PROPS} className={iconClasses.icon} />
            {measuring ? 'Stop measuring' : 'Measure'}
          </Button>
          {dmMode && !table && (
            <Button
              variant={calibrating ? 'primary' : 'ghost'}
              aria-pressed={calibrating}
              className={iconClasses.host}
              onClick={() => toggleTool('calibrate')}
            >
              <Scaling {...ICON_PROPS} className={iconClasses.icon} />
              {calibrating ? 'Stop calibrating' : 'Calibrate scale'}
            </Button>
          )}
          {dmMode && (
            <Button
              variant={planning ? 'primary' : 'ghost'}
              aria-pressed={planning}
              className={iconClasses.host}
              onClick={() => toggleTool('travel')}
            >
              <Footprints {...ICON_PROPS} className={iconClasses.icon} />
              {planning ? 'Close travel' : 'Travel'}
            </Button>
          )}
          {dmMode && (
            <Button
              variant={lighting ? 'primary' : 'ghost'}
              aria-pressed={lighting}
              className={iconClasses.host}
              onClick={() => toggleTool('lights')}
            >
              <Lightbulb {...ICON_PROPS} className={iconClasses.icon} />
              {lighting ? 'Close light' : 'Light'}
            </Button>
          )}
          {dmMode && (
            <Button
              variant={trapping ? 'primary' : 'ghost'}
              aria-pressed={trapping}
              className={iconClasses.host}
              onClick={() => toggleTool('traps')}
            >
              <ShieldAlert {...ICON_PROPS} className={iconClasses.icon} />
              {trapping ? 'Close traps' : waitingTraps > 0 ? `Traps (${waitingTraps} waiting)` : 'Traps'}
            </Button>
          )}
          {canPing && !shell && (
            <Button
              variant={pinging ? 'primary' : 'ghost'}
              aria-pressed={pinging}
              className={iconClasses.host}
              onClick={() => {
                setPingNote(null);
                toggleTool('ping');
              }}
            >
              <Radio {...ICON_PROPS} className={iconClasses.icon} />
              {pinging ? 'Stop pinging' : 'Ping'}
            </Button>
          )}
          {mutedMe && <p className={toolStyles.pingNote}>The DM has muted your pings for this session.</p>}
          {dmMode && (
            <PingMenu
              players={memberList.filter(m => m.role === 'player')}
              mutes={muteList}
              pingsEnabled={pingsEnabled}
              busy={mutePlayer.isPending}
              error={mutePlayer.error}
              onMute={(userId, muted) => mutePlayer.mutate({ userId, muted })}
            />
          )}
          {table && (
            <>
              <Button
                variant={showTokens ? 'primary' : 'ghost'}
                aria-pressed={showTokens}
                className={iconClasses.host}
                onClick={() => setShowTokens(v => !v)}
              >
                <Shield {...ICON_PROPS} className={iconClasses.icon} />
                Group tokens
              </Button>
            </>
          )}
          {!table && (
            <LayersMenu
              layers={layers}
              onChange={next => {
                setLayers(next);
                if (!next.regions && tool === 'region') setTool(null);
                if (!next.pins && tool === 'pin') setTool(null);
              }}
              gridAvailable={cell !== null}
              regions={regions.data ?? NO_REGIONS}
            />
          )}
          {!table && layers.pins && (pins.data?.length ?? 0) > 0 && (
            <PinSearch
              pins={pins.data ?? NO_PINS}
              onPick={pin => {
                selectPin(pin.id);
                setFocus({ x: pin.x, y: pin.y, key: Date.now() });
              }}
            />
          )}
        </div>
      </Cell>

      <Cell span={table ? 12 : 10} spanMd={6} className={styles.body}>
        {measuring && (
          <MeasureBar
            points={route}
            size={size}
            tools={current.tools}
            regions={regions.data ?? NO_REGIONS}
            isDm={dmMode}
            onUndo={() => setRoute(r => r.slice(0, -1))}
            onClear={() => setRoute([])}
          />
        )}
        {calibrating && (
          <CalibrateBar
            points={route}
            size={size}
            tools={current.tools}
            busy={setScale.isPending}
            error={setScale.error}
            onClear={() => setRoute([])}
            onSave={(scaleWidth, scaleUnit) =>
              setScale.mutate(
                { mapId: current.id, tools: { ...current.tools, scaleWidth, scaleUnit } },
                {
                  onSuccess: () => {
                    setRoute([]);
                    setTool(null);
                  },
                },
              )
            }
          />
        )}
        {planning && (
          <>
            <TravelPlanner
              campaignId={campaignId}
              mapId={current.id}
              points={route}
              size={size}
              tools={current.tools}
              regions={regionList}
              groups={groupList}
              onUndo={() => setRoute(r => r.slice(0, -1))}
              onClear={() => setRoute([])}
            />
            <JourneyPanel
              campaignId={campaignId}
              mapId={current.id}
              size={size}
              tools={current.tools}
              regions={regionList}
              groups={groupList}
            />
          </>
        )}
        {lighting && (
          <LightPanel
            ambient={current.ambientLight}
            ambientText={ambient.text}
            lights={lightList}
            form={lightForm}
            onForm={setLightForm}
            onAmbient={value => lightAction.mutate({ kind: 'ambient', ambient: value })}
            onUpdate={(lightId, changes) => lightAction.mutate({ kind: 'update', lightId, changes })}
            onRemove={lightId => lightAction.mutate({ kind: 'remove', lightId })}
            busy={lightAction.isPending}
            error={lightAction.error}
            scaleMissing={!ftPerPx}
          />
        )}
        {trapping && (
          <TrapPanel
            traps={mapTraps.data ?? NO_MAP_TRAPS}
            prompts={trapPrompts.data ?? NO_TRAP_PROMPTS}
            log={trapLog.data ?? NO_TRAP_LOG}
            characters={characters.data ?? []}
            edit={trapEdit}
            onEdit={setTrapEdit}
            ftPerPx={ftPerPx ?? null}
            onAction={a => trapAction.mutate(a)}
            onApply={(promptId, characterIds) => resolveTrap.mutate({ promptId, characterIds })}
            resolution={resolveTrap.data ?? null}
            busy={trapAction.isPending || resolveTrap.isPending}
            error={trapAction.error ?? resolveTrap.error}
          />
        )}
        {!dmMode && (
          <FoundTraps
            traps={foundTraps.data ?? NO_FOUND_TRAPS}
            characters={(characters.data ?? []).filter(c => c.ownerId === myId)}
            onDisarm={(trapId, characterId) =>
              requestDisarm.mutate({ trapId, characterId }, { onSuccess: () => setDisarmSent(trapId) })
            }
            busy={requestDisarm.isPending}
            error={requestDisarm.error}
            sentFor={disarmSent}
          />
        )}
        {showLightSummary && <LightSummary ambientText={ambient.text} lights={lightList} scaleMissing={!ftPerPx} />}
        {!dmMode && (
          <JourneyProgress
            routes={routes.data ?? []}
            groups={groupList}
            size={size}
            tools={current.tools}
            regions={regionList}
          />
        )}

        {dmMode && fogTools && (
          <FogToolbar
            enabled={fogOn}
            compact={table}
            perGroup={perGroup}
            brush={brushMode}
            radius={brushRadius}
            strokeCount={editingStrokes.length}
            canUndo={undoStack.length > 0}
            groups={groupList}
            groupId={fogGroupId}
            busy={addStroke.isPending || clearFogM.isPending || replaceFogM.isPending || setMapFog.isPending}
            onBrush={mode => {
              setBrushMode(mode);
              setTool(null);
            }}
            onRadius={setBrushRadius}
            onRevealAll={() => clearAll('reveal')}
            onHideAll={() => clearAll('hide')}
            onUndo={undoFog}
            onSimplify={simplifyNow}
            onGroup={g => {
              setFogGroupChoice(g);
              setUndoStack([]);
            }}
            onTurnOn={() =>
              setMapFog.mutate(
                { mapId, enabled: true, mode: map.data?.fogMode ?? 'shared' },
                { onSuccess: () => fogReload() },
              )
            }
          />
        )}
        {fogText && (
          <p className="visually-hidden" aria-live="polite">
            {fogText}
          </p>
        )}
        {(pinging || pingNote) && (
          <p role="status" className={toolStyles.pingNote}>
            {pingNote ?? 'Click a spot to ping it for everyone on this map. Pressing and holding still pings too.'}
          </p>
        )}
        <p className="visually-hidden" aria-live="polite">
          {livePings.announcement}
        </p>

        {actionError && (
          <p role="alert" className={styles.alertOnDesk}>
            {friendlyMessage(actionError)}
          </p>
        )}

        <div className={styles.layout} data-panes={table ? panes : undefined} data-fog-tools={fogTools || undefined}>
          {/* first in the document where it is first on screen, so Tab goes left to right */}
          {panes === 'three' && tracker}
          <section
            aria-label="Map"
            className={styles.frame}
            // the frame takes the image's own shape, so it hugs the map
            style={{ '--map-ratio': current.width / current.height } as CSSProperties}
          >
            {image.data ? (
              <MapCanvas
                imageUrl={image.data}
                size={size}
                pins={layers.pins ? (pins.data ?? NO_PINS) : NO_PINS}
                selectedPinId={selected?.id ?? null}
                onSelectPin={selectPin}
                addMode={placing}
                label={current.name}
                subMapPinIds={subMapPinIds}
                onEnterSubMap={pinId => {
                  const sub = subMaps.data?.byPin.get(pinId);
                  if (sub) navigate(`/campaigns/${campaignId}/maps/${sub.id}`);
                }}
                subMapRegionIds={subMapRegionIds}
                onEnterRegionMap={regionId => {
                  const sub = subMaps.data?.byRegion.get(regionId);
                  if (sub) navigate(`/campaigns/${campaignId}/maps/${sub.id}`);
                }}
                regions={layers.regions ? (regions.data ?? NO_REGIONS) : NO_REGIONS}
                selectedRegionId={selectedRegion?.id ?? null}
                onSelectRegion={id => setSelection({ kind: 'region', id })}
                drawMode={drawing}
                onDrawRegion={circle =>
                  createRegion.mutate(
                    { circle },
                    {
                      onSuccess: region => {
                        setSelection({ kind: 'region', id: region.id });
                        setTool(null);
                      },
                    },
                  )
                }
                canEditRegions={dmMode && !table}
                onChangeRegion={(regionId, changes) => updateRegion.mutate({ regionId, changes })}
                canMovePins={dmMode && !table}
                onMovePin={(pinId, point) => updatePin.mutate({ pinId, changes: point })}
                onPlace={point =>
                  createPin.mutate(
                    { at: point },
                    {
                      onSuccess: pin => {
                        selectPin(pin.id);
                        setTool(null);
                      },
                    },
                  )
                }
                measuring={measuring || calibrating || planning}
                measurePoints={route}
                // calibrating keeps the last two points: the two a known distance apart
                onMeasurePoint={point => setRoute(r => (calibrating ? [...r, point].slice(-2) : [...r, point]))}
                travelRoutes={canvasRoutes.length > 0 ? canvasRoutes : NO_ROUTES}
                light={canvasLight}
                lightMode={lighting}
                onPlaceLight={point =>
                  lightAction.mutate({
                    kind: 'add',
                    draft: {
                      x: point.x,
                      y: point.y,
                      label: lightForm.label,
                      brightFt: lightForm.brightFt,
                      dimFt: lightForm.dimFt,
                      color: lightForm.color,
                    },
                  })
                }
                traps={canvasTraps}
                selectedTrapId={trapping ? trapEdit.id : null}
                trapMode={trapping}
                onTrapClick={point => {
                  const next = clickTrap(trapEdit, point);
                  setTrapEdit(next.edit);
                  if (next.place) trapAction.mutate({ kind: 'add', draft: next.edit.draft });
                }}
                gridCellPx={layers.grid ? cell : null}
                focus={focus}
                spawnPins={dmMode && !table ? (spawnPins.data ?? NO_SPAWN_PINS) : NO_SPAWN_PINS}
                selectedSpawnPinId={selectedSpawn?.id ?? null}
                onSelectSpawnPin={id => setSelection({ kind: 'spawn', id })}
                onMoveSpawnPin={(id, point) => updateSpawnPin.mutate({ id, changes: point })}
                groupTokens={groupTokens}
                selectedGroupId={selectedGroupId}
                onSelectGroup={setSelectedGroupId}
                canMoveGroups={table}
                onMoveGroup={(id, point, final) => {
                  setSelectedGroupId(id);
                  moveToken(id, point, final);
                }}
                entranceCounts={entranceCounts.data}
                fog={fogOn ? { strokes: shownStrokes, dm: dmMode } : null}
                brush={brushing ? { radius: brushRadius } : null}
                onBrushStroke={onBrushStroke}
                pings={livePings.pings}
                pingMode={pinging}
                onPing={canPing ? pingAt : undefined}
                weatherZones={canvasZones}
                canEditZones={dmMode && !table}
                zoneDrawMode={drawingZone}
                onDrawZone={circle => {
                  setZoneDraft(circle);
                  setTool(null);
                  setSelection({ kind: 'weather' });
                }}
                onChangeZone={(id, changes) => updateZone.mutate({ id, changes })}
                onSelectZone={() => setSelection({ kind: 'weather' })}
                spawnMode={spawning}
                onPlaceSpawnPin={point =>
                  createSpawnPin.mutate(
                    { at: point, kind: 'creature' },
                    {
                      onSuccess: sp => {
                        setSelection({ kind: 'spawn', id: sp.id });
                        setTool(null);
                      },
                    },
                  )
                }
              />
            ) : image.isError ? (
              <ErrorNotice error={image.error} onRetry={() => image.refetch()} />
            ) : (
              <p role="status" className={styles.status}>
                Fetching the map image…
              </p>
            )}
            {layers.compass && image.data && <Compass northDegrees={current.tools.northDegrees} />}
            {reducedMotion && livePings.pings.length > 0 && (
              // the same words the screen reader hears, for anyone who turned animation down
              <ul className={toolStyles.pingWords} aria-hidden="true">
                {livePings.pings.map(p => (
                  <li key={p.key} style={{ '--ping-color': pingColourValue(p.colour) } as CSSProperties}>
                    {pingAnnouncement(p.name, nearestPinName(p, pingPins, size))}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {panes !== 'three' && tracker}
          {table && <LiveTools campaignId={campaignId} />}
          {selected && (
            <PinPanel
              pin={selected}
              mapId={current.id}
              campaignId={campaignId}
              mapSize={size}
              subMap={subMaps.data?.byPin.get(selected.id)}
              canEdit={dmMode}
              excludeMapIds={excludeMapIds}
              onClose={() => setSelection(null)}
            />
          )}
          {selectedRegion && (
            <RegionPanel
              region={selectedRegion}
              mapId={current.id}
              campaignId={campaignId}
              mapSize={size}
              subMap={subMaps.data?.byRegion.get(selectedRegion.id)}
              canEdit={dmMode}
              excludeMapIds={excludeMapIds}
              onClose={() => setSelection(null)}
            />
          )}
          {selectedSpawn && (
            <SpawnPinPanel
              key={selectedSpawn.id}
              pin={selectedSpawn}
              mapId={current.id}
              content={content.data ?? NO_CONTENT}
              regions={regions.data ?? NO_REGIONS}
              onClose={() => setSelection(null)}
            />
          )}
          {selection?.kind === 'weather' && dmMode && !table && (
            <WeatherPanel
              campaignId={campaignId}
              map={current}
              draft={zoneDraft}
              onDraftDone={() => setZoneDraft(null)}
              onClose={() => {
                setZoneDraft(null);
                setSelection(null);
              }}
            />
          )}
          {selection?.kind === 'settings' && dmMode && !table && (
            <MapSettingsPanel map={current} onClose={() => setSelection(null)} onFogChanged={fogReload} />
          )}
        </div>
        {table && (
          <GroupStrip
            groups={groupList}
            vitals={vitals.data ?? NO_VITALS}
            mapId={mapId}
            onJump={target => navigate(`/campaigns/${campaignId}/maps/${target}`)}
          />
        )}
      </Cell>
      {table && (
        <ActionBar
          campaignId={campaignId}
          groups={groupList}
          selectedGroupId={selectedGroupId}
          revealing={fogTools}
          onReveal={toggleFogTools}
        />
      )}
      {shell && canPing && (
        <button
          type="button"
          className={styles.pingButton}
          aria-pressed={pinging}
          onClick={() => {
            setPingNote(null);
            toggleTool('ping');
          }}
        >
          <Radio {...ICON_PROPS} />
          {pinging ? 'Stop pinging' : 'Ping'}
        </button>
      )}
      {shell && (
        <HerePanel
          sheet
          withRest
          campaignId={campaignId}
          characterId={shell.characterId}
          readOnly={me?.role === 'spectator'}
        />
      )}
    </PageGrid>
  );
}
