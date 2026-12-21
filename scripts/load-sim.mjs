#!/usr/bin/env node
// P4-12 (NFR-3): a full table on the local stack, to measure how fast live events arrive. It joins N clients to one
// campaign (one DM, the rest players), each on its own connection and the same channels as the app. Players ping, the DM
// reveals pins and an NPC speaks. Then it prints how long each took, from the call to the moment each person had it.
//
//   pnpm load:sim [clients, default 25] [--pings=1] [--reveals=20] [--lines=10] [--rate=60]
//
//   --pings    how many times each player pings
//   --rate     the most messages a second, counting one for each person who gets it (the Free plan allows 100)
//
// Local stack only: it refuses any URL that is not 127.0.0.1 or localhost. The accounts are called
// load-sim-<number>@example.test, have no password, and are deleted with their campaign at the end. It exits with 1
// when an event is lost or the p95 of a reveal is not under a second.
import { parseArgs } from 'node:util';
import { admin as adminCall, createPeople, join, LABEL, localEnv } from './load-sim-client.mjs';
import { summary, TARGET_P95_MS } from './load-sim-stats.mjs';

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter(a => a !== '--'),
  allowPositionals: true,
  options: {
    pings: { type: 'string', default: '1' },
    reveals: { type: 'string', default: '20' },
    lines: { type: 'string', default: '10' },
    rate: { type: 'string', default: '60' },
  },
});
const whole = (name, text, min, max) => {
  const n = Number(text);
  if (Number.isInteger(n) && n >= min && n <= max) return n;
  console.error(`${name} must be a whole number from ${min} to ${max}; got ${text}.`);
  process.exit(2);
};
const CLIENTS = whole('clients', positionals[0] ?? '25', 2, 200);
const PINGS = whole('--pings', values.pings, 0, 20);
const REVEALS = whole('--reveals', values.reveals, 1, 200);
const LINES = whole('--lines', values.lines, 0, 200);
const RATE = whole('--rate', values.rate, 1, 5000);

let env;
try {
  env = localEnv();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
/** Sets the campaign up and takes it away. Everything measured goes through the clients. */
const admin = (method, path, body) => adminCall(env, method, path, body);

const CAMPAIGN_NAME = 'Load simulation (safe to delete)';
const sleep = ms => new Promise(done => setTimeout(done, ms));

async function cleanUp() {
  const { users } = await admin('GET', '/auth/v1/admin/users?per_page=1000');
  const ours = users.filter(u => u.email?.startsWith(LABEL) && u.email.endsWith('@example.test'));
  for (let i = 0; i < ours.length; i += 50) {
    const ids = ours.slice(i, i + 50).map(u => u.id);
    await admin('DELETE', `/rest/v1/campaigns?owner_id=in.(${ids.join(',')})`);
  }
  for (const u of ours) await admin('DELETE', `/auth/v1/admin/users/${u.id}`);
  return ours.length;
}

async function setUp() {
  const people = await createPeople(
    env,
    Array.from({ length: CLIENTS }, (_, i) => (i === 0 ? 'Load DM' : `Load player ${i}`)),
  );
  const [dm, ...players] = people;
  const [campaign] = await admin('POST', '/rest/v1/campaigns', { name: CAMPAIGN_NAME, owner_id: dm.id });
  const c = campaign.id;
  await admin(
    'POST',
    '/rest/v1/members',
    players.map(p => ({ campaign_id: c, user_id: p.id, role: 'player' })),
  );
  const characters = await admin(
    'POST',
    '/rest/v1/characters',
    players.map(p => ({ campaign_id: c, owner_id: p.id, name: p.name })),
  );
  const [group] = await admin('POST', '/rest/v1/party_groups', { campaign_id: c, name: 'Load group' });
  const ids = characters.map(ch => ch.id).join(',');
  await admin('DELETE', `/rest/v1/party_group_members?character_id=in.(${ids})`);
  await admin(
    'POST',
    '/rest/v1/party_group_members',
    characters.map(ch => ({ group_id: group.id, character_id: ch.id, campaign_id: c })),
  );
  const [map] = await admin('POST', '/rest/v1/maps', {
    campaign_id: c,
    name: 'Load map',
    image_path: `${c}/load-sim.webp`,
    width: 1000,
    height: 1000,
    visible_to_players: true,
  });
  const pins = await admin(
    'POST',
    '/rest/v1/pins',
    Array.from({ length: REVEALS }, (_, i) => ({ map_id: map.id, title: `Load pin ${i + 1}`, x: i, y: i })),
  );
  const [npc] = await admin('POST', '/rest/v1/entities', { campaign_id: c, type: 'npc', name: 'Load NPC' });
  return { people, campaignId: c, groupId: group.id, mapId: map.id, pins, npcId: npc.id };
}

async function run() {
  const { people, campaignId, groupId, mapId, pins, npcId } = await setUp();
  const waiting = new Map(); // key -> { kind, at, left: the people who have not had it yet }
  const times = { ping: [], reveal: [], dialogue: [] };
  const lost = { ping: 0, reveal: 0, dialogue: 0 };
  const keyOf = { ping: d => d.x, reveal: d => d.id, dialogue: d => d.text };
  const heard = (userId, event, data) => {
    const entry = data && keyOf[event] && waiting.get(`${event} ${keyOf[event](data)}`);
    if (entry?.left.delete(userId)) times[event].push(performance.now() - entry.at);
  };

  const started = performance.now();
  const clients = [];
  try {
    // ten at a time: everyone arriving in the same instant is not what a table does
    for (let i = 0; i < people.length; i += 10) {
      const some = people.slice(i, i + 10);
      clients.push(...(await Promise.all(some.map((p, j) => join(env, p, { campaignId, isDm: i + j === 0, heard })))));
    }
    const joinedMs = performance.now() - started;
    const [dm, ...players] = clients;
    for (let i = 0; i < 50 && dm.seen() < CLIENTS; i++) await sleep(200);
    console.log(`${CLIENTS} clients joined in ${(joinedMs / 1000).toFixed(1)} s; the DM sees ${dm.seen()} present.`);

    const everyone = clients.map(c => c.id);
    const send = async (kind, key, to, call) => {
      waiting.set(`${kind} ${key}`, { kind, at: performance.now(), left: new Set(to) });
      const { error } = await call();
      if (error) throw new Error(`${kind}: ${error.message}`);
    };
    const event = (from, type, payload) => () =>
      from.client.rpc('send_realtime_event', {
        p_campaign: campaignId,
        p_channel: 'campaign',
        p_event: type,
        p_payload: payload,
      });

    // reveals and lines are spread among the pings, as they would be at a table
    const jobs = [];
    for (let i = 0; i < PINGS * players.length; i++) {
      const p = players[i % players.length];
      const payload = { mapId, x: i, y: i, colour: 'var(--wax-red)', name: p.name };
      jobs.push({
        at: i / (PINGS * players.length),
        to: CLIENTS,
        go: () => send('ping', i, everyone, event(p, 'ping', payload)),
      });
    }
    pins.forEach((pin, i) => {
      const reveal = async () => {
        const shown = await dm.client.from('pins').update({ visible_to_players: true }).eq('id', pin.id);
        if (shown.error) return shown;
        return event(dm, 'reveal', { kind: 'pin', id: pin.id, mapId })();
      };
      jobs.push({ at: i / REVEALS, to: CLIENTS, go: () => send('reveal', pin.id, everyone, reveal) });
    });
    for (let i = 0; i < LINES; i++) {
      const text = `Load line ${i + 1}`;
      const say = () =>
        dm.client.rpc('say_line', { p_npc: npcId, p_text: text, p_options: [], p_group_ids: [groupId] });
      const ids = players.map(p => p.id);
      jobs.push({ at: i / LINES, to: ids.length, go: () => send('dialogue', text, ids, say) });
    }
    jobs.sort((a, b) => a.at - b.at);

    const sendStart = performance.now();
    const sending = [];
    let due = 0;
    for (const job of jobs) {
      const wait = due - (performance.now() - sendStart);
      if (wait > 0) await sleep(wait);
      sending.push(job.go());
      due += (job.to / RATE) * 1000;
    }
    const failed = (await Promise.allSettled(sending)).filter(r => r.status === 'rejected');
    const open = () => [...waiting.values()].some(e => e.left.size > 0);
    for (let i = 0; i < 50 && open(); i++) await sleep(200);
    for (const e of waiting.values()) lost[e.kind] += e.left.size;

    const seconds = (performance.now() - sendStart) / 1000;
    const total = Object.values(times).reduce((n, t) => n + t.length, 0);
    console.log(
      `${jobs.length} events, ${total} deliveries in ${seconds.toFixed(0)} s (${(total / seconds).toFixed(0)} a second).\n`,
    );
    console.table(
      Object.fromEntries(Object.entries(times).map(([kind, t]) => [kind, { ...summary(t), lost: lost[kind] }])),
    );
    for (const f of failed.slice(0, 5)) console.error(String(f.reason));

    const { p95 } = summary(times.reveal);
    const missing = Object.values(lost).reduce((a, b) => a + b, 0);
    const ok = failed.length === 0 && missing === 0 && p95 !== null && p95 < TARGET_P95_MS;
    console.log(
      `${ok ? 'PASS' : 'FAIL'}: reveal p95 ${p95 ?? '-'} ms (target under ${TARGET_P95_MS} ms), ${missing} lost.`,
    );
    return ok;
  } finally {
    await Promise.all(clients.map(c => c.leave()));
  }
}

await cleanUp(); // what a run that was stopped half-way left behind
let ok = false;
try {
  console.log(`Simulating ${CLIENTS} clients (1 DM, ${CLIENTS - 1} players) on ${env.API_URL}.`);
  ok = await run();
} finally {
  console.log(`Removed the campaign and ${await cleanUp()} test accounts.`);
}
process.exit(ok ? 0 : 1);
