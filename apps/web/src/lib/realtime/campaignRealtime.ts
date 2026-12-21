// P4-1: one campaign's live connection: the channels this person may use, typed sending and receiving, presence, and
// the connection state. Everything outside the browser goes through the transport.
import { createBatcher, type Batcher, type BatchOptions } from './batch';
import { parseReceived, realtimeEventSchema, type EventMeta, type PayloadOf, type RealtimeEventType } from './events';
import {
  countConnections,
  createIdleTracker,
  summarizePresence,
  type IdleTracker,
  type PresenceEntry,
  type PresenceStatus,
} from './presence';
import { createRateMeter, type RateMeter } from './rateMeter';
import { createRateLimiter, SEND_INTERVALS, type RateLimiter } from './rateLimit';
import {
  campaignTopic,
  dmTopic,
  userTopic,
  type ChannelStatus,
  type RealtimeTransport,
  type SendTarget,
  type TransportChannel,
} from './transport';

export type ConnectionState = 'connected' | 'reconnecting' | 'offline';

export type SendResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'rate-limited'; retryInMs: number }
  | { ok: false; reason: 'failed'; error: unknown };

export interface CampaignRealtimeOptions {
  campaignId: string;
  userId: string;
  isDm: boolean;
  now?: () => number;
  /** How often presence may be announced; a test may turn the wait off. */
  presencePace?: PresencePace;
}

export interface PresenceIdentity {
  name: string;
  characterId: string | null;
  groupId: string | null;
}

/** P4-12: what the Diagnostics panel shows. */
export interface Diagnostics {
  connection: ConnectionState;
  channels: { topic: string; status: ChannelStatus | 'joining' }[];
  sentPerSecond: number;
  receivedPerSecond: number;
  sentTotal: number;
  receivedTotal: number;
}

interface BatchedEvent {
  target: SendTarget;
  type: RealtimeEventType;
  payload: PayloadOf<RealtimeEventType>;
}

type PresencePace = Pick<BatchOptions, 'intervalMs' | 'limit'>;

/**
 * Supabase allows five presence updates from a client in 30 seconds, and the sixth does not just fail: the server drops
 * the person's presence and it does not come back (tried on the local stack, 2026-12-20). Its window is measured where
 * the updates arrive, so this keeps a margin: four in any 32 seconds. Loading a campaign changes a person's entry
 * several times in a moment, so changes close together go out as one.
 */
export const PRESENCE_PACE: PresencePace = { intervalMs: 250, limit: { max: 4, perMs: 32_000 } };

type Handler<T extends RealtimeEventType> = (payload: PayloadOf<T>, meta: EventMeta) => void;
type AnyHandler = (payload: never, meta: EventMeta) => void;

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export class CampaignRealtime {
  readonly campaignId: string;
  readonly userId: string;
  readonly isDm: boolean;

  private readonly transport: RealtimeTransport;
  private readonly now: () => number;
  private readonly limiter: RateLimiter<RealtimeEventType>;
  private readonly channels = new Map<string, TransportChannel>();
  private readonly statuses = new Map<string, ChannelStatus>();
  private readonly handlers = new Map<RealtimeEventType, Set<AnyHandler>>();
  private readonly connectionListeners = new Set<() => void>();
  private readonly presenceListeners = new Set<() => void>();
  private readonly reconnectListeners = new Set<() => void>();
  private readonly strangerListeners = new Set<() => void>();
  private readonly strangers = new Set<string>();

  private readonly batcher: Batcher<BatchedEvent>;
  private readonly presencePacer: Batcher<null>;
  private readonly sentMeter: RateMeter;
  private readonly receivedMeter: RateMeter;

  private stopped = false;
  private everConnected = false;
  private connection: ConnectionState = 'reconnecting';
  private online = typeof navigator === 'undefined' ? true : navigator.onLine;
  private idle: IdleTracker | null = null;

  private identity: PresenceIdentity = { name: 'Adventurer', characterId: null, groupId: null };
  private baseStatus: Exclude<PresenceStatus, 'away'> = 'active';
  private away = false;
  private nowPlaying: string | null = null;
  private mapId: string | null = null;
  private lastPublished = '';
  private since: string;
  private rawPresence: Record<string, unknown[]> = {};
  private memberIds: ReadonlySet<string> = new Set();
  private people: PresenceEntry[] = [];
  private connections = 0;

  constructor(transport: RealtimeTransport, options: CampaignRealtimeOptions) {
    this.transport = transport;
    this.campaignId = options.campaignId;
    this.userId = options.userId;
    this.isDm = options.isDm;
    this.now = options.now ?? Date.now;
    this.limiter = createRateLimiter(SEND_INTERVALS, this.now);
    this.since = new Date(this.now()).toISOString();
    this.sentMeter = createRateMeter(this.now);
    this.receivedMeter = createRateMeter(this.now);
    this.batcher = createBatcher(({ target, type, payload }) => this.send(target, type, payload), { now: this.now });
    this.presencePacer = createBatcher(() => this.trackNow(), {
      ...(options.presencePace ?? PRESENCE_PACE),
      now: this.now,
    });
  }

  /** Opens the channels this person may use. */
  async start(): Promise<void> {
    await this.transport.ready();
    if (this.stopped) return;
    this.open(campaignTopic(this.campaignId), this.userId);
    this.open(userTopic(this.campaignId, this.userId));
    if (this.isDm) this.open(dmTopic(this.campaignId));
    this.refreshConnection();

    this.idle = createIdleTracker(
      idle => {
        this.away = idle;
        this.since = new Date(this.now()).toISOString();
        this.publishPresence();
      },
      undefined,
      this.now,
    );
    if (typeof window !== 'undefined') {
      for (const name of ACTIVITY_EVENTS) window.addEventListener(name, this.touch, { passive: true });
      window.addEventListener('online', this.goOnline);
      window.addEventListener('offline', this.goOffline);
    }
  }

  stop(): void {
    this.stopped = true;
    this.batcher.flush(); // the last place of a token still counts
    this.presencePacer.cancel();
    this.idle?.stop();
    if (typeof window !== 'undefined') {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, this.touch);
      window.removeEventListener('online', this.goOnline);
      window.removeEventListener('offline', this.goOffline);
    }
    for (const channel of this.channels.values()) channel.close();
    this.channels.clear();
    this.statuses.clear();
  }

  /** Listens for one event type on every channel this person is on. Returns the function that stops. */
  on<T extends RealtimeEventType>(type: T, handler: Handler<T>): () => void {
    const set = this.handlers.get(type) ?? new Set<AnyHandler>();
    this.handlers.set(type, set);
    set.add(handler as AnyHandler);
    return () => set.delete(handler as AnyHandler);
  }

  /** Validates, applies the rate limit, then asks the database to send. The database decides who may. */
  async send<T extends RealtimeEventType>(target: SendTarget, type: T, payload: PayloadOf<T>): Promise<SendResult> {
    const parsed = realtimeEventSchema.safeParse({ type, payload });
    if (!parsed.success) return { ok: false, reason: 'invalid' };
    const rate = this.limiter.take(type);
    if (!rate.ok) return { ok: false, reason: 'rate-limited', retryInMs: rate.retryInMs };
    this.sentMeter.tick();
    try {
      await this.transport.send({ campaignId: this.campaignId, target, type, payload: parsed.data.payload });
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: 'failed', error };
    }
  }

  /**
   * For something that changes many times a second: at most one message in 100 ms about each `key`, and always the last.
   * The first goes out at once.
   */
  sendBatched<T extends RealtimeEventType>(target: SendTarget, type: T, key: string, payload: PayloadOf<T>): void {
    const to = typeof target === 'string' ? target : target.user;
    this.batcher.push(`${to} ${type} ${key}`, { target, type, payload });
  }

  /** P4-12: the state of this connection, for the Diagnostics panel. */
  diagnostics(): Diagnostics {
    return {
      connection: this.connection,
      channels: [...this.channels.keys()].map(topic => ({ topic, status: this.statuses.get(topic) ?? 'joining' })),
      sentPerSecond: this.sentMeter.perSecond(),
      receivedPerSecond: this.receivedMeter.perSecond(),
      sentTotal: this.sentMeter.total(),
      receivedTotal: this.receivedMeter.total(),
    };
  }

  // PRESENCE ---------------------------------------------------------------------------------------------------------

  getPresence = (): PresenceEntry[] => this.people;

  /** P4-12: how many connections the campaign has open, counting every tab. */
  getConnectionCount = (): number => this.connections;

  subscribePresence = (listener: () => void): (() => void) => {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  };

  /** Who this person is, as others see it. */
  setIdentity(identity: PresenceIdentity): void {
    this.identity = identity;
    this.publishPresence();
  }

  /** Who belongs in the list: anyone else in the presence state is left out. */
  setMembers(memberIds: ReadonlySet<string>): void {
    this.memberIds = memberIds;
    this.refreshPeople();
  }

  /** For screens that put someone in a scene. An idle person still shows as away. */
  setStatus(status: Exclude<PresenceStatus, 'away'>): void {
    if (status === this.baseStatus) return;
    this.baseStatus = status;
    this.since = new Date(this.now()).toISOString();
    this.publishPresence();
  }

  /** P4-9: what the DM's music player shows the table; null when nothing is shared. */
  setNowPlaying(title: string | null): void {
    if (title === this.nowPlaying) return;
    this.nowPlaying = title;
    this.publishPresence();
  }

  /** P4-12: the map this DM has open, for telling who is elsewhere. Pass only a map that players may see. */
  setMap(mapId: string | null): void {
    if (mapId === this.mapId) return;
    this.mapId = mapId;
    this.publishPresence();
  }

  // CONNECTION -------------------------------------------------------------------------------------------------------

  getConnection = (): ConnectionState => this.connection;

  subscribeConnection = (listener: () => void): (() => void) => {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  };

  /** Called each time the connection comes back after being lost. Broadcasts are not replayed: refetch here. */
  onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => this.reconnectListeners.delete(listener);
  }

  /** Called when someone appears who is not in the member list: they may just have joined, so reload it. */
  onStranger(listener: () => void): () => void {
    this.strangerListeners.add(listener);
    return () => this.strangerListeners.delete(listener);
  }

  // INSIDE -----------------------------------------------------------------------------------------------------------

  private touch = () => this.idle?.touch();

  private goOnline = () => {
    this.online = true;
    this.refreshConnection();
  };

  private goOffline = () => {
    this.online = false;
    this.refreshConnection();
  };

  private open(topic: string, presenceKey?: string) {
    const channel = this.transport.openChannel(topic, presenceKey ? { presenceKey } : undefined);
    this.channels.set(topic, channel);
    channel.onBroadcast((type, body) => this.receive(type, body));
    if (presenceKey) {
      channel.onPresence(state => {
        this.receivedMeter.tick();
        this.rawPresence = state;
        this.refreshPeople();
      });
    }
    channel.subscribe(status => {
      if (this.stopped) return;
      this.statuses.set(topic, status);
      // the server forgets presence when a channel drops, so each join announces it again
      if (presenceKey && status === 'subscribed') {
        this.lastPublished = '';
        this.publishPresence();
      }
      this.refreshConnection();
    });
  }

  private receive(type: string, body: unknown) {
    this.receivedMeter.tick();
    const received = parseReceived(type, body);
    if (!received) return;
    const set = this.handlers.get(received.event.type);
    if (!set) return;
    for (const handler of set) (handler as Handler<RealtimeEventType>)(received.event.payload as never, received.meta);
  }

  private publishPresence() {
    // nothing to say before the channel has joined; joining calls this again
    if (this.statuses.get(campaignTopic(this.campaignId)) !== 'subscribed') return;
    this.presencePacer.push('me', null);
  }

  private trackNow() {
    const topic = campaignTopic(this.campaignId);
    if (this.statuses.get(topic) !== 'subscribed') return;
    const state: PresenceEntry = {
      userId: this.userId,
      ...this.identity,
      status: this.away ? 'away' : this.baseStatus,
      since: this.since,
      ...(this.nowPlaying ? { nowPlaying: this.nowPlaying.slice(0, 200) } : {}),
      ...(this.mapId ? { mapId: this.mapId } : {}),
    };
    const text = JSON.stringify(state);
    if (text === this.lastPublished) return;
    this.lastPublished = text;
    this.sentMeter.tick();
    void this.channels
      .get(topic)
      ?.track(state as unknown as Record<string, unknown>)
      .catch(() => {
        this.lastPublished = '';
      });
  }

  private refreshPeople() {
    const fresh = Object.keys(this.rawPresence).filter(k => !this.memberIds.has(k) && !this.strangers.has(k));
    if (this.memberIds.size > 0 && fresh.length > 0) {
      fresh.forEach(k => this.strangers.add(k));
      for (const listener of this.strangerListeners) listener();
    }
    this.connections = countConnections(this.rawPresence);
    this.people = summarizePresence(this.rawPresence, this.memberIds);
    for (const listener of this.presenceListeners) listener();
  }

  private refreshConnection() {
    const allJoined =
      this.channels.size > 0 && [...this.channels.keys()].every(t => this.statuses.get(t) === 'subscribed');
    const next: ConnectionState = !this.online ? 'offline' : allJoined ? 'connected' : 'reconnecting';
    if (next === this.connection) return;
    this.connection = next;
    for (const listener of this.connectionListeners) listener();
    if (next === 'connected') {
      if (this.everConnected) for (const listener of this.reconnectListeners) listener();
      this.everConnected = true;
    }
  }
}
