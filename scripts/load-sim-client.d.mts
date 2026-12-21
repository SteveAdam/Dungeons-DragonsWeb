export type LocalEnv = Record<string, string>;
export interface SimPerson {
  id: string;
  email: string;
  name: string;
  token: string;
}
export interface SimClient extends SimPerson {
  /** The supabase-js client; only what the tests use is typed here. */
  client: { rpc(fn: string, args: object): PromiseLike<{ error: { message: string } | null }> };
  seen(): number;
  leave(): Promise<void>;
}
export const LABEL: string;
export function localEnv(): LocalEnv;
export function admin(env: LocalEnv, method: string, path: string, body?: unknown): Promise<Record<string, unknown>[]>;
export function createPeople(env: LocalEnv, names: readonly string[], tag?: string): Promise<SimPerson[]>;
export function join(
  env: LocalEnv,
  person: SimPerson,
  options: {
    campaignId: string;
    isDm?: boolean;
    heard: (userId: string, event: string, data: Record<string, unknown> | undefined) => void;
  },
): Promise<SimClient>;
export function trySubscribe(env: LocalEnv, token: string, topic: string): Promise<'allowed' | 'refused'>;
