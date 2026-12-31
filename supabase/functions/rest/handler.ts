// P6-3: the rest Edge Function's logic, kept apart from the database (index.ts) so it can be tested.
//
// A rest goes: request_rest (a player, or the DM) -> approve_rest or decline_rest (the DM) -> for a short rest,
// submit_hit_dice_choices from each player -> complete_rest, or interrupt_rest. The DM can also start a rest
// without a request (approve_rest with startNow). When the campaign's playersMayShortRestFreely is on, a player's
// short rest starts without the DM, unless moving the clock would cut across another group (then the DM decides).
//
// What each character gets is worked out here with the rules engine (P6-1's shortRest and longRest, which follow
// the SRD 5.2.1); the dice are rolled here. public.rest_finish then writes it all in one step with the service role:
// the sheets, spell slots, feature uses, effects, the rest log, and the clock (1 hour for a short rest, 8 for a
// long one, unless the DM chose to rest without moving it).
//
// Guards: no rest for characters in a combat that has not ended; no Long Rest within 16 hours of the end of the last
// one (SRD 5.2.1, the user's decision over the ticket's 24); when the DM approves a rest that moves the clock while
// another group has the spotlight or a combat is under way, the DM must acknowledge it first, or rest without moving
// the clock.
import {
  canRest,
  dieFaces,
  isRestInterrupted,
  LONG_REST_HOURS,
  longRest,
  longRestBlocked,
  SHORT_REST_HOURS,
  shortRest,
  type RestKind,
  type RestState,
} from '../_shared/rules-engine/index.ts';
import { type Logger, reportError } from '../_shared/log.ts';

/** P4-10: a spectator reads what a player reads and changes nothing. */
export type MemberRole = 'dm' | 'player' | 'spectator';

export type RequestStatus =
  'pending' | 'approved' | 'declined' | 'cancelled' | 'awaiting_choices' | 'completed' | 'interrupted';

const UNDER_WAY: RequestStatus[] = ['approved', 'awaiting_choices'];

export interface StoredCharacter {
  id: string;
  campaignId: string;
  ownerId: string | null;
  name: string;
  sheet: unknown;
  exhaustion: number;
}

export interface RestGroup {
  id: string;
  campaignId: string;
  name: string;
  regionId: string | null;
  memberIds: string[];
}

export interface RestRequest {
  id: string;
  campaignId: string;
  groupId: string | null;
  characterId: string | null;
  kind: RestKind;
  requestedBy: string;
  status: RequestStatus;
  note: string;
  moveClock: boolean;
  members: string[];
  hitDiceChoices: Record<string, number>;
  startedAtSeconds: number | null;
  dueAt: string | null;
  createdAt: string;
}

export interface NewRequest {
  campaign_id: string;
  group_id: string | null;
  character_id: string | null;
  kind: RestKind;
  requested_by: string;
  status: RequestStatus;
  note: string;
  move_clock: boolean;
  members: string[];
  started_at_seconds: number | null;
  due_at: string | null;
}

export type RequestPatch = Partial<
  Pick<NewRequest, 'status' | 'note' | 'move_clock' | 'members' | 'started_at_seconds' | 'due_at'> & {
    hit_dice_choices: Record<string, number>;
    resolved_at: string;
  }
>;

export interface FinishArgs {
  p_request: string;
  p_actor: string;
  p_interrupted: boolean;
  p_rested_seconds: number;
  p_results: Record<string, CharacterResult>;
  p_encounter: unknown;
}

export interface DbError {
  code?: string;
  message: string;
}

export interface RestDeps {
  /** P7-2: this request's logger (index.ts gives one; tests may leave it out). */
  log?: Logger;
  userFromToken(token: string): Promise<string | null>;
  roleIn(campaignId: string, userId: string): Promise<MemberRole | null>;
  loadGroup(groupId: string): Promise<RestGroup | null>;
  /** The group a character is in, or null. */
  groupOf(characterId: string): Promise<string | null>;
  loadCharacters(ids: string[]): Promise<StoredCharacter[]>;
  loadRequest(id: string): Promise<RestRequest | null>;
  /** Which of these characters are in a combat that has not ended (setup or active). */
  inCombat(characterIds: string[]): Promise<string[]>;
  /**
   * What moving the clock would cut across: another group with the spotlight, a combat (setup or active) these
   * characters are not in. One sentence each.
   */
  busyElsewhere(campaignId: string, groupId: string | null, characterIds: string[]): Promise<string[]>;
  gameSeconds(campaignId: string): Promise<number>;
  /** Game seconds at which each character's last Long Rest ended (rest_log), for those who have had one. */
  lastLongRests(characterIds: string[]): Promise<Record<string, number>>;
  /** The campaign's playersMayShortRestFreely. */
  shortRestsFree(campaignId: string): Promise<boolean>;
  insertRequest(row: NewRequest): Promise<{ data: RestRequest | null; error: DbError | null }>;
  /** Changes a request only while its status is one of `from`; null when it has moved on. */
  updateRequest(id: string, from: RequestStatus[], patch: RequestPatch): Promise<RestRequest | null>;
  /** public.rest_finish, with the service role. */
  finish(args: FinishArgs): Promise<{ data: unknown; error: DbError | null }>;
  /** public.roll_random_encounter as the caller (it checks they are the DM). */
  rollEncounter(token: string, regionId: string): Promise<{ data: unknown; error: DbError | null }>;
  /** A fair whole number from 1 to sides. */
  randomInt(sides: number): number;
  now(): Date;
}

export interface CharacterResult {
  name: string;
  benefit: 'short' | 'long' | 'none';
  /** Why a character gained nothing. */
  reason?: string;
  hpBefore?: number;
  hp?: number;
  temp?: number;
  healed?: number;
  perDie?: { die: string; roll: number; healed: number }[];
  hitDiceSpent?: number;
  hitDiceUsed?: number;
  hitDiceRestored?: number;
  exhaustionBefore?: number;
  exhaustion?: number;
  tempLost?: number;
}

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DB_ERRORS: Record<string, number> = { '42501': 403, '22023': 409, '23505': 409 };
const HOUR = 3600;
/** App default: how long players have to choose their Hit Point Dice before a short rest ends without them. */
export const DEFAULT_CHOICE_MINUTES = 10;
const hoursOf = (kind: RestKind) => (kind === 'short' ? SHORT_REST_HOURS : LONG_REST_HOURS);

type Body = Record<string, unknown>;

const uuidOf = (body: Body, key: string, required = true): string | null => {
  const v = body[key];
  if (v === undefined || v === null) {
    if (required) throw new HttpError(400, `${key} is missing`);
    return null;
  }
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `${key} is not an id`);
  return v;
};

const kindOf = (body: Body): RestKind => {
  if (body.kind !== 'short' && body.kind !== 'long') throw new HttpError(400, 'kind is short or long');
  return body.kind;
};

const noteOf = (body: Body): string => {
  const v = body.note ?? '';
  if (typeof v !== 'string' || v.length > 200) throw new HttpError(400, 'A note has at most 200 characters');
  return v.trim();
};

const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// ---------------------------------------------------------------------------------------------------------------
// Reading a stored character for the rules engine

interface Readable {
  state: RestState;
  conMod: number;
  die: string;
}

/** The parts of a stored sheet a rest uses, or null when the sheet is damaged. */
function readSheet(c: StoredCharacter, lastLongRestAt: number | null): Readable | null {
  const s = (c.sheet ?? {}) as Record<string, unknown>;
  const hp = (s.hp ?? {}) as Record<string, unknown>;
  const dice = (s.hitDice ?? {}) as Record<string, unknown>;
  const con = ((s.abilityScores ?? {}) as Record<string, unknown>).con;
  const ints = [hp.max, hp.current, dice.total, dice.spent, con];
  if (!ints.every(v => Number.isInteger(v)) || typeof dice.die !== 'string' || !dieFaces(dice.die)) return null;
  const temp = Number.isInteger(hp.temp) ? (hp.temp as number) : 0;
  return {
    state: {
      hp: hp.current as number,
      maxHp: hp.max as number,
      maxHpReduction: 0,
      temp,
      hitDice: [{ die: dice.die, total: dice.total as number, spent: dice.spent as number }],
      exhaustion: c.exhaustion,
      effects: [],
      spellSlots: [],
      resources: [],
      concentration: null,
      lastLongRestAt,
    },
    conMod: Math.floor(((con as number) - 10) / 2),
    die: dice.die,
  };
}

// ---------------------------------------------------------------------------------------------------------------

interface Ctx {
  deps: RestDeps;
  userId: string;
  token: string;
}

/** Who rests: a group, or a character in no group. */
interface Target {
  campaignId: string;
  groupId: string | null;
  characterId: string | null;
  group: RestGroup | null;
  members: string[];
}

async function targetOf(deps: RestDeps, body: Body): Promise<Target> {
  const groupId = uuidOf(body, 'groupId', false);
  const characterId = uuidOf(body, 'characterId', false);
  if (!groupId && !characterId) throw new HttpError(400, 'Name the group or the character who rests');
  const gid = groupId ?? (await deps.groupOf(characterId!));
  if (gid) {
    const group = await deps.loadGroup(gid);
    if (!group) throw new HttpError(404, 'We could not find that group');
    return { campaignId: group.campaignId, groupId: gid, characterId: null, group, members: group.memberIds };
  }
  const [c] = await deps.loadCharacters([characterId!]);
  if (!c) throw new HttpError(404, 'We could not find that character');
  return { campaignId: c.campaignId, groupId: null, characterId: c.id, group: null, members: [c.id] };
}

async function roleOrThrow(ctx: Ctx, campaignId: string): Promise<MemberRole> {
  const role = await ctx.deps.roleIn(campaignId, ctx.userId);
  if (!role) throw new HttpError(404, 'We could not find that rest');
  return role;
}

const requireDm = (role: MemberRole, what: string) => {
  if (role !== 'dm') throw new HttpError(403, `Only the DM can ${what}`);
};

/** The checks before a rest starts: nobody in a combat, nobody dying, and no Long Rest too soon. */
async function guard(deps: RestDeps, kind: RestKind, members: StoredCharacter[], now: number) {
  if (members.length === 0) throw new HttpError(422, 'There is nobody in this group to rest');
  const fighting = new Set(await deps.inCombat(members.map(m => m.id)));
  const check = canRest({
    combatActive: fighting.size > 0,
    members: members.map(m => ({ name: m.name, hp: readSheet(m, null)?.state.hp ?? 0 })),
  });
  if (!check.ok) {
    const names = members.filter(m => fighting.has(m.id)).map(m => m.name);
    const who = names.length ? `${listNames(names)} ${names.length === 1 ? 'is' : 'are'} in a combat: ` : '';
    throw new HttpError(409, `${who}a rest cannot start until the combat ends.`);
  }
  if (kind === 'long') {
    const last = await deps.lastLongRests(members.map(m => m.id));
    for (const m of members) {
      const blocked = longRestBlocked({ lastLongRestAt: last[m.id] ?? null }, now);
      if (blocked) throw new HttpError(409, `${m.name}: ${blocked}`);
    }
  }
}

async function loadOpen(ctx: Ctx, body: Body) {
  const id = uuidOf(body, 'requestId')!;
  const request = await ctx.deps.loadRequest(id);
  if (!request) throw new HttpError(404, 'We could not find that rest');
  const role = await roleOrThrow(ctx, request.campaignId);
  return { request, role };
}

const moved = (r: RestRequest | null): RestRequest => {
  if (!r) throw new HttpError(409, 'This rest has moved on: read it again');
  return r;
};

const dueIn = (deps: RestDeps, minutes: number | null) =>
  minutes === null ? null : new Date(deps.now().getTime() + minutes * 60_000).toISOString();

function minutesOf(body: Body, kind: RestKind): number | null {
  const v = body.minutes;
  if (v === undefined) return kind === 'short' ? DEFAULT_CHOICE_MINUTES : null;
  if (v === null) return null;
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 240) {
    throw new HttpError(400, 'minutes is a whole number from 1 to 240');
  }
  return v as number;
}

// ---------------------------------------------------------------------------------------------------------------
// The actions

async function requestRest(ctx: Ctx, body: Body) {
  const kind = kindOf(body);
  const note = noteOf(body);
  const target = await targetOf(ctx.deps, body);
  const role = await roleOrThrow(ctx, target.campaignId);
  const members = await ctx.deps.loadCharacters(target.members);
  if (role === 'spectator') throw new HttpError(403, 'Spectators cannot ask for a rest');
  if (role === 'player' && !members.some(m => m.ownerId === ctx.userId)) {
    throw new HttpError(403, 'You can only ask for a rest for your own group');
  }
  const clock = await ctx.deps.gameSeconds(target.campaignId);
  await guard(ctx.deps, kind, members, clock);

  // a free short rest starts at once, unless moving the clock would cut across another group
  let free = false;
  if (role === 'player' && kind === 'short' && (await ctx.deps.shortRestsFree(target.campaignId))) {
    free = (await ctx.deps.busyElsewhere(target.campaignId, target.groupId, target.members)).length === 0;
  }
  const { data, error } = await ctx.deps.insertRequest({
    campaign_id: target.campaignId,
    group_id: target.groupId,
    character_id: target.characterId,
    kind,
    requested_by: ctx.userId,
    status: free ? 'awaiting_choices' : 'pending',
    note,
    move_clock: true,
    members: target.members,
    started_at_seconds: free ? clock : null,
    due_at: free ? dueIn(ctx.deps, DEFAULT_CHOICE_MINUTES) : null,
  });
  if (error?.code === '23505') throw new HttpError(409, 'A rest is already waiting for this group');
  if (error || !data) throw new HttpError(500, error?.message ?? 'The request was not saved');
  return { request: data, started: free };
}

async function cancelRequest(ctx: Ctx, body: Body) {
  const { request, role } = await loadOpen(ctx, body);
  if (request.requestedBy !== ctx.userId && role !== 'dm') {
    throw new HttpError(403, 'Only whoever asked for the rest can cancel it');
  }
  const r = await ctx.deps.updateRequest(request.id, ['pending'], {
    status: 'cancelled',
    resolved_at: ctx.deps.now().toISOString(),
  });
  if (!r) throw new HttpError(409, 'Only a rest that is still waiting for the DM can be cancelled');
  return { request: r };
}

async function declineRest(ctx: Ctx, body: Body) {
  const { request, role } = await loadOpen(ctx, body);
  requireDm(role, 'decline a rest');
  const note = noteOf(body);
  const r = await ctx.deps.updateRequest(request.id, ['pending'], {
    status: 'declined',
    resolved_at: ctx.deps.now().toISOString(),
    ...(note ? { note } : {}),
  });
  if (!r) throw new HttpError(409, 'Only a rest that is waiting for the DM can be declined');
  return { request: r };
}

async function approveRest(ctx: Ctx, body: Body) {
  const startNow = body.startNow === true;
  const moveClock = body.moveClock !== false;
  const acknowledged = body.acknowledgeWarnings === true;

  let request: RestRequest | null = null;
  let target: Target;
  let kind: RestKind;
  if (startNow) {
    kind = kindOf(body);
    target = await targetOf(ctx.deps, body);
  } else {
    const loaded = await loadOpen(ctx, body);
    request = loaded.request;
    kind = request.kind;
    if (request.status !== 'pending') throw new HttpError(409, 'This rest is not waiting for approval');
    target = request.groupId
      ? await targetOf(ctx.deps, { groupId: request.groupId })
      : await targetOf(ctx.deps, { characterId: request.characterId });
  }
  requireDm(await roleOrThrow(ctx, target.campaignId), startNow ? 'start a rest' : 'approve a rest');
  const minutes = minutesOf(body, kind);

  const members = await ctx.deps.loadCharacters(target.members);
  const clock = await ctx.deps.gameSeconds(target.campaignId);
  await guard(ctx.deps, kind, members, clock);
  if (moveClock && !acknowledged) {
    const warnings = await ctx.deps.busyElsewhere(target.campaignId, target.groupId, target.members);
    if (warnings.length) {
      throw new HttpError(409, 'Moving the clock now would cut across another group', {
        warnings,
        needsAcknowledgement: true,
      });
    }
  }

  const patch = {
    status: (kind === 'short' ? 'awaiting_choices' : 'approved') as RequestStatus,
    move_clock: moveClock,
    members: target.members,
    started_at_seconds: clock,
    due_at: dueIn(ctx.deps, minutes),
  };
  if (request) return { request: moved(await ctx.deps.updateRequest(request.id, ['pending'], patch)) };
  const { data, error } = await ctx.deps.insertRequest({
    campaign_id: target.campaignId,
    group_id: target.groupId,
    character_id: target.characterId,
    kind,
    requested_by: ctx.userId,
    note: noteOf(body),
    ...patch,
  });
  if (error?.code === '23505') {
    throw new HttpError(409, 'A rest is already waiting for this group: approve or decline it first');
  }
  if (error || !data) throw new HttpError(500, error?.message ?? 'The rest was not saved');
  return { request: data };
}

async function submitChoices(ctx: Ctx, body: Body) {
  const { request, role } = await loadOpen(ctx, body);
  const characterId = uuidOf(body, 'characterId')!;
  const dice = body.dice;
  if (request.status !== 'awaiting_choices') throw new HttpError(409, 'This rest is not waiting for choices');
  if (!request.members.includes(characterId)) throw new HttpError(422, 'That character is not resting');
  const [c] = await ctx.deps.loadCharacters([characterId]);
  if (!c) throw new HttpError(404, 'We could not find that character');
  if (role !== 'dm' && (role !== 'player' || c.ownerId !== ctx.userId)) {
    throw new HttpError(403, 'You can only choose for your own character');
  }
  const read = readSheet(c, null);
  const left = read ? read.state.hitDice[0].total - read.state.hitDice[0].spent : 0;
  if (!Number.isInteger(dice) || (dice as number) < 0 || (dice as number) > left) {
    throw new HttpError(422, `${c.name} can spend from 0 to ${left} Hit Point Dice`);
  }
  const choices = { ...request.hitDiceChoices, [characterId]: dice as number };
  const r = moved(await ctx.deps.updateRequest(request.id, ['awaiting_choices'], { hit_dice_choices: choices }));

  // the rest ends by itself once everyone who can gain from it has chosen
  const members = await ctx.deps.loadCharacters(r.members);
  const waiting = members.filter(m => (readSheet(m, null)?.state.hp ?? 0) >= 1 && !(m.id in choices));
  if (waiting.length > 0) return { request: r, waitingFor: waiting.map(m => m.name) };
  return { request: r, ...(await finishRest(ctx, r, null)) };
}

/** Rolls and works out each character's rest, and writes it. `interruptedAfter` is in hours. */
async function finishRest(ctx: Ctx, request: RestRequest, interruptedAfter: number | null, encounter: unknown = null) {
  const members = await ctx.deps.loadCharacters(request.members);
  const last = await ctx.deps.lastLongRests(request.members);
  const started = request.startedAtSeconds ?? (await ctx.deps.gameSeconds(request.campaignId));
  const interrupted = interruptedAfter !== null;
  const hours = interruptedAfter ?? hoursOf(request.kind);
  const outcome = interrupted ? isRestInterrupted(request.kind, [{ kind: 'initiative' }], hours) : null;
  // an interrupted Long Rest of at least an hour gives a Short Rest's benefits (no Hit Point Dice are spent: there
  // was no time to choose them, app rule); an interrupted Short Rest gives none
  const benefit: 'short' | 'long' | 'none' = !interrupted
    ? request.kind
    : outcome!.shortRestBenefits
      ? 'short'
      : 'none';

  const results: Record<string, CharacterResult> = {};
  for (const m of members) {
    const read = readSheet(m, last[m.id] ?? null);
    if (!read) {
      results[m.id] = { name: m.name, benefit: 'none', reason: 'This character sheet is damaged.' };
      continue;
    }
    const { state, conMod, die } = read;
    if (benefit === 'none') {
      results[m.id] = {
        name: m.name,
        benefit: 'none',
        reason:
          request.kind === 'short'
            ? 'An interrupted Short Rest gives no benefits.'
            : 'The Long Rest was interrupted within its first hour.',
      };
      continue;
    }
    if (benefit === 'short') {
      const count = interrupted ? 0 : (request.hitDiceChoices[m.id] ?? 0);
      const faces = dieFaces(die)!;
      const rolls = Array.from({ length: count }, () => ({ die, roll: ctx.deps.randomInt(faces) }));
      const r = shortRest(state, rolls, conMod);
      results[m.id] = r.refusedReason
        ? { name: m.name, benefit: 'none', reason: r.refusedReason }
        : {
            name: m.name,
            benefit: 'short',
            hpBefore: state.hp,
            hp: r.state.hp,
            temp: state.temp,
            healed: r.healed,
            perDie: r.perDie,
            hitDiceSpent: r.state.hitDice[0].spent,
            hitDiceUsed: count,
            exhaustionBefore: state.exhaustion,
            exhaustion: state.exhaustion,
          };
      continue;
    }
    const r = longRest(state, { hoursResting: LONG_REST_HOURS, startedWithAtLeastOneHp: state.hp >= 1, now: started });
    results[m.id] = r.refusedReason
      ? { name: m.name, benefit: 'none', reason: r.refusedReason }
      : {
          name: m.name,
          benefit: 'long',
          hpBefore: state.hp,
          hp: r.state.hp,
          temp: 0,
          healed: r.restored.hp,
          hitDiceSpent: 0,
          hitDiceRestored: r.restored.hitDice,
          exhaustionBefore: state.exhaustion,
          exhaustion: r.state.exhaustion,
          tempLost: r.restored.tempLost,
        };
  }

  const { data, error } = await ctx.deps.finish({
    p_request: request.id,
    p_actor: ctx.userId,
    p_interrupted: interrupted,
    p_rested_seconds: Math.round(hours * HOUR),
    p_results: results,
    p_encounter: encounter,
  });
  if (error) throw new HttpError(DB_ERRORS[error.code ?? ''] ?? 500, error.message);
  return { log: data };
}

async function completeRest(ctx: Ctx, body: Body) {
  const { request, role } = await loadOpen(ctx, body);
  if (!UNDER_WAY.includes(request.status)) throw new HttpError(409, 'This rest is not under way');
  if (role !== 'dm') {
    // a member may end it once its time has passed (that is how it ends by itself when the DM is away)
    const members = await ctx.deps.loadCharacters(request.members);
    const due = request.dueAt !== null && new Date(request.dueAt).getTime() <= ctx.deps.now().getTime();
    if (role !== 'player' || !due || !members.some(m => m.ownerId === ctx.userId)) {
      throw new HttpError(403, 'Only the DM can end a rest before its time');
    }
  }
  return finishRest(ctx, request, null);
}

async function interruptRest(ctx: Ctx, body: Body) {
  const { request, role } = await loadOpen(ctx, body);
  requireDm(role, 'interrupt a rest');
  if (!UNDER_WAY.includes(request.status)) throw new HttpError(409, 'This rest is not under way');
  const hours = body.hours;
  const full = hoursOf(request.kind);
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours >= full) {
    throw new HttpError(400, `hours is how long they rested before the interruption: at least 0, less than ${full}`);
  }
  let encounter: unknown = null;
  if (body.rollEncounter === true) {
    const group = request.groupId ? await ctx.deps.loadGroup(request.groupId) : null;
    if (!group?.regionId) throw new HttpError(409, 'The resting group is in no region, so there is nothing to roll');
    const rolled = await ctx.deps.rollEncounter(ctx.token, group.regionId);
    if (rolled.error) throw new HttpError(DB_ERRORS[rolled.error.code ?? ''] ?? 500, rolled.error.message);
    encounter = rolled.data;
  }
  return { ...(await finishRest(ctx, request, hours, encounter)), encounter };
}

const ACTIONS: Record<string, (ctx: Ctx, body: Body) => Promise<unknown>> = {
  request_rest: requestRest,
  cancel_request: cancelRequest,
  decline_rest: declineRest,
  approve_rest: approveRest,
  submit_hit_dice_choices: submitChoices,
  complete_rest: completeRest,
  interrupt_rest: interruptRest,
};

export async function handle(req: Request, deps: RestDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const userId = token ? await deps.userFromToken(token) : null;
    if (!userId) throw new HttpError(401, 'Sign in first');
    const body = (await req.json().catch(() => null)) as Body | null;
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Send a JSON object');
    const action = typeof body.action === 'string' ? ACTIONS[body.action] : undefined;
    if (!action) throw new HttpError(400, `action is one of ${Object.keys(ACTIONS).join(', ')}`);
    return json(200, await action({ deps, userId, token }, body));
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message, ...e.extra });
    reportError(deps.log, 'unhandled error', e);
    return json(500, { error: 'Something went wrong on the server' });
  }
}
