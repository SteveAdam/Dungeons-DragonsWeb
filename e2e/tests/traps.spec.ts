// P6-11: traps, end to end. The DM places a dart trap (the app's own template) in a corridor. At the table, a group
// whose best passive Perception meets its DC finds it from a few feet away; a group that cannot notice it walks past.
// Only the finder's player sees it, and no response to either player ever carries its effect or the DM's notes, or
// (for the other player) its name. The finders then walk into it: the DM is asked "Trap triggered: apply?", and
// applying it rolls the save and the damage on the server, applies them to the sheet and logs them.
import { expect, test, type Page } from '@playwright/test';
import { createCampaignWithPlayers, insert, person, rest, rows, rpc, stack, visibleMapBox } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A fighter as the wizard's last step sends it. Made up for the test. */
const fighter = (name: string, base: Record<string, number>, skills: string[]) => ({
  name,
  species: 'human',
  size: 'medium',
  class: 'fighter',
  background: 'soldier',
  abilities: { method: 'standard', base },
  backgroundBonus: { plus2: 'str', plus1: 'con' },
  skills,
  equipment: { class: 'A', background: 'A' },
  spells: { cantrips: [], prepared: [], spellbook: [] },
  alignment: 'Neutral good',
  details: { personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '' },
});

async function fn(name: string, token: string, body: object) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${stack.url}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.status < 500 || attempt === 12) return { status: r.status, body: await r.json().catch(() => null) };
    await r.text();
    await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

/** Every response body a page receives, to scan for what must never reach a player. */
function recordResponses(page: Page) {
  const bodies: string[] = [];
  page.on('response', r => {
    if (!r.url().startsWith(stack.url)) return;
    void r
      .text()
      .then(t => bodies.push(t))
      .catch(() => undefined);
  });
  return bodies;
}

// the dart template's own text, and the DM's notes, which only the DM may read
const EFFECT_TEXT = 'Darts fly from slits in the walls.';
const NOTES = 'Pressure plate under the third flagstone';

test('traps: a dart trap found by a sharp eye, missed by others, then set off and applied', async ({ browser }) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'trap-dm');
  const keen = await person(browser, 'trap-keen');
  const dull = await person(browser, 'trap-dull');
  const keenSaw = recordResponses(keen.page);
  const dullSaw = recordResponses(dull.page);
  let campaignId = '';
  let mapId = '';
  let trapId = '';
  const chars: Record<string, string> = {};
  const groups: Record<string, string> = {};

  await test.step('1. Two fighters, one sharp-eyed, each in a group, and a corridor map', async () => {
    campaignId = await createCampaignWithPlayers(dm, [keen, dull]);
    // passive Perception: 10 + Wisdom 15 (+2) + proficiency (+2) = 14, and 10 + Wisdom 8 (-1) = 9
    for (const [p, name, base, skills] of [
      [keen, 'Keen Eye', { str: 13, dex: 14, con: 12, int: 8, wis: 15, cha: 10 }, ['perception', 'survival']],
      [dull, 'Dull Eye', { str: 15, dex: 13, con: 14, int: 12, wis: 8, cha: 10 }, ['history', 'insight']],
    ] as const) {
      const made = await fn('create-character', await p.token(), {
        campaignId,
        choices: fighter(name, base, [...skills]),
      });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      chars[name] = (made.body as { characterId: string }).characterId;
    }
    const token = await dm.token();
    const image = `${campaignId}/corridor.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    // 1,400 pixels across 700 feet: half a foot a pixel
    mapId = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'The Corridor',
        image_path: image,
        width: 1400,
        height: 840,
        visible_to_players: true,
        scale_width: 700,
        scale_unit: 'ft',
      })
    ).id as string;
    await insert(token, 'regions', {
      map_id: mapId,
      name: 'Dart corridor',
      cx: 750,
      cy: 420,
      radius: 60,
      visible_to_players: true,
    });
    for (const [group, name] of [
      ['Scouts', 'Keen Eye'],
      ['Stragglers', 'Dull Eye'],
    ]) {
      const made = await rpc(token, 'create_group', { p_campaign: campaignId, p_name: group });
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      groups[group] = made.body as string;
      const put = await rpc(token, 'assign_character', { p_character: chars[name], p_group: groups[group] });
      expect(put.status, JSON.stringify(put.body)).toBe(204);
    }
  });

  await test.step('2. The DM places a dart trap from the template, with notes, in the corridor', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await page.getByRole('button', { name: 'Traps', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Traps' });
    await expect(panel.getByLabel(/app default templates/)).toHaveValue('darts');
    await panel.getByLabel('Notes').fill(NOTES);
    await expect(panel.getByRole('status')).toContainText('Click the map to place it.');
    const box = await visibleMapBox(page);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(panel.getByRole('list', { name: 'Traps on this map' })).toContainText('Dart trap');
    await expect(panel.getByRole('list', { name: 'Traps on this map' })).toContainText('armed, not found');
    const [trap] = await rows(await dm.token(), `traps?map_id=eq.${mapId}&select=id,state,detect`);
    trapId = trap.id as string;
    expect(trap).toMatchObject({ state: 'armed', detect: { skill: 'perception', dc: 14, passive: true } });
    const [secret] = await rows(await dm.token(), `trap_secrets?trap_id=eq.${trapId}&select=notes,effect`);
    expect(secret.notes).toBe(NOTES);
    // the click landed wherever the map is drawn: put the trap exactly in the corridor, one square at (750, 420)
    const moved = await rest(await dm.token(), `traps?id=eq.${trapId}`, {
      method: 'PATCH',
      body: JSON.stringify({ x: 750, y: 420 }),
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    // players read neither the trap nor its secrets
    expect(await rows(await keen.token(), `traps?map_id=eq.${mapId}&select=id`)).toHaveLength(0);
    expect(await rows(await keen.token(), `trap_secrets?select=trap_id`)).toHaveLength(0);
  });

  await test.step('3. At the table, both groups come to the corridor: only the Scouts notice the trap', async () => {
    const page = dm.page;
    await page.getByRole('button', { name: 'Close traps' }).click();
    await page.getByRole('button', { name: 'Table' }).click();
    const tracker = page.getByRole('complementary', { name: 'Party groups' });
    // the middle of the map (700, 420) is 15 pixels (7.5 feet) from the trap's square: near, not in it
    for (const group of ['Stragglers', 'Scouts']) {
      await tracker.getByRole('button', { name: `Bring ${group} here` }).click();
      await expect(tracker.getByRole('button', { name: `${group} is on this map` })).toBeVisible({ timeout: 30_000 });
    }
    await expect(page.getByText('Scouts found a trap: Dart trap.')).toBeVisible({ timeout: 30_000 });
    const found = await rows(await dm.token(), `trap_detections?trap_id=eq.${trapId}&select=group_id,how`);
    expect(found).toEqual([{ group_id: groups.Scouts, how: 'passive' }]);
    const [trap] = await rows(await dm.token(), `traps?id=eq.${trapId}&select=state`);
    expect(trap.state).toBe('detected');
    const log = await rows(await dm.token(), `trap_log?trap_id=eq.${trapId}&event=eq.detected&select=details`);
    expect(log[0].details).toMatchObject({ how: 'passive', score: 14 });
  });

  await test.step('4. The Scouts’ player sees the trap and how to disarm it; the other player sees nothing', async () => {
    await keen.page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    const list = keen.page.getByRole('region', { name: 'Traps you have found' });
    await expect(list).toContainText('Dart trap');
    await expect(list).toContainText("Disarm: Sleight of Hand with Thieves' Tools");
    await expect(list.getByRole('button', { name: 'Disarm Dart trap' })).toBeVisible();
    const seen = await rpc(await keen.token(), 'get_traps_for_player', { p_map: mapId });
    expect(seen.status).toBe(200);
    expect(JSON.stringify(seen.body)).not.toMatch(/"dc"|perception|piercing|Darts fly|flagstone/);

    await dull.page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await expect(dull.page.locator('.leaflet-container')).toBeVisible();
    await expect(dull.page.getByText('Traps you have found')).toHaveCount(0);
    expect((await rpc(await dull.token(), 'get_traps_for_player', { p_map: mapId })).body).toEqual([]);
  });

  await test.step('5. The Scouts walk into it: the DM applies it, the server rolls the save and the damage', async () => {
    const page = dm.page;
    const [before] = await rows(await dm.token(), `characters?id=eq.${chars['Keen Eye']}&select=sheet`);
    const hpBefore = (before.sheet as { hp: { current: number } }).hp.current;
    const tracker = page.getByRole('complementary', { name: 'Party groups' });
    await tracker.getByLabel('Move Scouts to a region').selectOption({ label: 'Dart corridor' });
    await expect(page.getByText('Trap triggered: Dart trap. Apply it from the Traps tool.')).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Traps (1 waiting)' }).click();
    const panel = page.getByRole('region', { name: 'Traps' });
    await expect(panel.getByText(/Trap triggered: apply\? Dart trap/)).toBeVisible();
    await expect(panel.getByRole('checkbox', { name: 'Keen Eye' })).toBeChecked();
    await panel.getByRole('button', { name: 'Apply to 1 character' }).click();
    const said = panel.getByRole('status', { name: 'What the trap did' });
    await expect(said).toContainText(/Keen Eye: save \d+ against DC 13, (made it|failed): \d+ damage/, {
      timeout: 60_000,
    });

    const [applied] = await rows(
      await dm.token(),
      `trap_log?trap_id=eq.${trapId}&event=eq.applied&select=details,character_id`,
    );
    const d = applied.details as {
      damage: number;
      hpBefore: number;
      hpAfter: number;
      save: { success: boolean; dc: number; dice: number[] };
      rolled: { rolls: number[]; total: number }[];
    };
    expect(applied.character_id).toBe(chars['Keen Eye']);
    expect(d.save.dc).toBe(13);
    const rolled = d.rolled[0];
    expect(rolled.rolls).toHaveLength(2);
    for (const r of rolled.rolls) expect(r).toBeGreaterThanOrEqual(1);
    for (const r of rolled.rolls) expect(r).toBeLessThanOrEqual(4);
    // half (rounded down) on a made save, all of it on a failed one
    expect(d.damage).toBe(d.save.success ? Math.floor(rolled.total / 2) : rolled.total);
    expect(d.hpBefore).toBe(hpBefore);
    const [after] = await rows(await dm.token(), `characters?id=eq.${chars['Keen Eye']}&select=sheet`);
    expect((after.sheet as { hp: { current: number } }).hp.current).toBe(d.hpAfter);
    const [trap] = await rows(await dm.token(), `traps?id=eq.${trapId}&select=state`);
    expect(trap.state).toBe('triggered');
    const prompts = await rows(await dm.token(), `trap_prompts?trap_id=eq.${trapId}&select=status`);
    expect(prompts).toEqual([{ status: 'resolved' }]);
  });

  await test.step('6. No response to a player ever carried the effect or notes; the other never saw its name', async () => {
    // a last read on each player's map, then scan everything they received
    await keen.page.reload();
    await dull.page.reload();
    await expect(keen.page.locator('.leaflet-container')).toBeVisible();
    await expect(dull.page.locator('.leaflet-container')).toBeVisible();
    await keen.page.waitForLoadState('networkidle');
    await dull.page.waitForLoadState('networkidle');
    expect(keenSaw.length).toBeGreaterThan(10);
    for (const body of [...keenSaw, ...dullSaw]) {
      expect(body).not.toContain(EFFECT_TEXT);
      expect(body).not.toContain(NOTES);
    }
    for (const body of dullSaw) expect(body).not.toContain('Dart trap');
  });
});
