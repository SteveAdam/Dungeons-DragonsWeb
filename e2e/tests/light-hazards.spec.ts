// P6-10: light, vision and hazards, end to end. The DM darkens a map and places a torch in a far corner, then drops
// a character 30 feet from the Hazards panel: the server rolls 3d6, takes it off the sheet and logs it. In a fight on
// that map, a human without Darkvision attacking a wolf in the dark has Disadvantage, with the reason on the attack
// tooltip; an elf with Darkvision within range does not.
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, insert, person, rest, rows, rpc, stack, visibleMapBox } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A fighter as the wizard's last step sends it, of the given species. */
const fighter = (name: string, species: 'human' | 'elf') => ({
  name,
  species,
  size: 'medium',
  class: 'fighter',
  background: 'soldier',
  abilities: { method: 'standard', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
  backgroundBonus: { plus2: 'str', plus1: 'con' },
  skills: ['perception', 'survival'],
  equipment: { class: 'A', background: 'A' },
  spells: { cantrips: [], prepared: [], spellbook: [] },
  alignment: 'Neutral good',
  details: { personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '' },
});

/** One call of an Edge Function, retried while the local functions server wakes up or restarts a worker. */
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

test('light and hazards: a dark map, a torch, a 30-foot fall, and darkness in a fight', async ({ browser }) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'light-dm');
  const human = await person(browser, 'light-human');
  const elf = await person(browser, 'light-elf');
  let campaignId = '';
  let mapId = '';
  const chars: Record<string, string> = {};

  await test.step('1. Two fighters, a human and an elf, and a map', async () => {
    campaignId = await createCampaignWithPlayers(dm, [human, elf]);
    for (const [p, name, species] of [
      [human, 'Lamplighter', 'human'],
      [elf, 'Nightwatch', 'elf'],
    ] as const) {
      const made = await fn('create-character', await p.token(), { campaignId, choices: fighter(name, species) });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      chars[name] = (made.body as { characterId: string }).characterId;
    }
    // the elf's sheet records the species' Darkvision; the human's records none
    const [nightwatch] = await rows(await dm.token(), `characters?id=eq.${chars.Nightwatch}&select=sheet`);
    expect((nightwatch.sheet as { senses?: object }).senses).toEqual({ darkvision: 60 });
    const token = await dm.token();
    const image = `${campaignId}/crypt.png`;
    const upload = await fetch(`${stack.url}/storage/v1/object/maps/${image}`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: PNG,
    });
    expect(upload.status, await upload.clone().text()).toBe(200);
    mapId = (
      await insert(token, 'maps', {
        campaign_id: campaignId,
        name: 'The Crypt',
        image_path: image,
        width: 1400,
        height: 840,
        visible_to_players: true,
      })
    ).id as string;
  });

  await test.step('2. The DM darkens the map and places a torch in the far corner', async () => {
    const page = dm.page;
    await page.goto(`/campaigns/${campaignId}/maps/${mapId}`);
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Light' });
    await panel.getByLabel('Where no light reaches').selectOption('dark');
    await expect
      .poll(async () => (await rows(await dm.token(), `maps?id=eq.${mapId}&select=ambient_light`))[0].ambient_light)
      .toBe('dark');
    await expect(panel.getByRole('status')).toContainText('Click the map to place it: Torch');
    const box = await visibleMapBox(page);
    await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.9);
    await expect(panel.getByRole('list', { name: 'Lights on this map' })).toContainText('Torch: Bright Light 20 ft.');
    const lights = await rows(await dm.token(), `map_lights?map_id=eq.${mapId}&select=label,bright_ft,dim_ft,x,y`);
    expect(lights).toHaveLength(1);
    expect(lights[0]).toMatchObject({ label: 'Torch', bright_ft: 20, dim_ft: 20 });
    expect(Number(lights[0].x)).toBeGreaterThan(1000);
    // the players read it too, and the map says so in words
    expect(await rows(await human.token(), `map_lights?map_id=eq.${mapId}&select=id`)).toHaveLength(1);
    await page.getByText('Light on this map').click();
    await expect(page.getByText(/Where no light reaches: Darkness\. 1 light source: Torch/)).toBeVisible();
  });

  await test.step('3. A 30-foot fall from the Hazards panel: 3d6, applied to the sheet and logged', async () => {
    const page = dm.page;
    const [before] = await rows(await dm.token(), `characters?id=eq.${chars.Lamplighter}&select=sheet`);
    const hp = before.sheet as { hp: { current: number; temp: number } };
    await page.goto(`/campaigns/${campaignId}`);
    await page.getByText('Hazards: falls, suffocation, cold, heat, thirst and hunger').click();
    const panel = page.getByRole('region', { name: 'Hazards' });
    await panel.getByLabel('Hazard', { exact: true }).selectOption('fall');
    await panel.getByLabel('Height (ft.)').fill('30');
    await panel.getByRole('checkbox', { name: /Lamplighter/ }).check();
    await expect(panel).toContainText('3d6 Bludgeoning damage, landing Prone');
    await panel.getByRole('button', { name: 'Roll the damage and apply' }).click();
    const said = panel.getByLabel('What the hazard did');
    await expect(said).toContainText(/Lamplighter: \d+ damage \(\d, \d, \d\)/, { timeout: 60_000 });

    const [entry] = await rows(
      await dm.token(),
      `hazard_log?character_id=eq.${chars.Lamplighter}&select=hazard,damage,hp_before,hp_after,conditions_added,details`,
    );
    const rolls = (entry.details as { rolls: number[] }).rolls;
    expect(entry.hazard).toBe('fall');
    expect(rolls).toHaveLength(3);
    for (const r of rolls) expect(r).toBeGreaterThanOrEqual(1);
    for (const r of rolls) expect(r).toBeLessThanOrEqual(6);
    expect(entry.damage).toBe(rolls.reduce((n, r) => n + r, 0));
    expect(entry.hp_before).toBe(hp.hp.current);
    expect(entry.hp_after).toBe(Math.max(0, hp.hp.current - Math.max(0, (entry.damage as number) - hp.hp.temp)));
    // a fall that takes the last Hit Point also leaves him Unconscious
    expect(entry.conditions_added).toEqual(entry.hp_after === 0 ? ['prone', 'unconscious'] : ['prone']);
    const [after] = await rows(await dm.token(), `characters?id=eq.${chars.Lamplighter}&select=sheet,conditions`);
    expect((after.sheet as { hp: { current: number } }).hp.current).toBe(entry.hp_after);
    expect(after.conditions).toContain('prone');
    // the player reads their own character's hazard log; the other player does not
    expect(await rows(await human.token(), `hazard_log?campaign_id=eq.${campaignId}&select=id`)).toHaveLength(1);
    expect(await rows(await elf.token(), `hazard_log?campaign_id=eq.${campaignId}&select=id`)).toHaveLength(0);
    // the DM helps Lamplighter up and heals him before the fight, so the fall plays no part in it
    const sheet = after.sheet as { hp: { current: number; max: number } };
    const up = await rest(await dm.token(), `characters?id=eq.${chars.Lamplighter}`, {
      method: 'PATCH',
      body: JSON.stringify({ conditions: [], sheet: { ...sheet, hp: { ...sheet.hp, current: sheet.hp.max } } }),
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
  });

  const combatId = randomUUID();
  await test.step('4. In the dark, the human attacks a wolf with Disadvantage; the elf sees it', async () => {
    const token = await dm.token();
    const base = { campaignId, combatId };
    const steps = [
      {
        action: 'create_combat',
        version: 0,
        name: 'In the crypt',
        mapId,
        grid: { squareFt: 5, pxPerSquare: 70 },
        settings: { showMonsterOdds: true, groupedInitiative: false, diagonalRule: 'chebyshev' },
      },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: chars.Lamplighter, x: 2, y: 2 },
          { characterId: chars.Nightwatch, x: 4, y: 2 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 3, y: 2 },
        ],
      },
      { action: 'roll_initiative', version: 2 },
      { action: 'start', version: 3 },
    ];
    for (const s of steps) {
      const r = await fn('combat', token, { idempotencyKey: randomUUID(), ...base, ...s });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const ids: Record<string, string> = {};
    for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
      ids[c.name as string] = c.id as string;
    }
    const preview = async (who: 'Lamplighter' | 'Nightwatch', p: typeof human) =>
      fn('combat', await p.token(), {
        action: 'preview_attack',
        campaignId,
        combatId,
        attackerId: ids[who],
        targetId: ids.Wolf,
        weaponId: 'unarmed',
      });
    const dark = await preview('Lamplighter', human);
    expect(dark.status, JSON.stringify(dark.body)).toBe(200);
    expect(dark.body.mode.mode).toBe('disadvantage');
    expect(dark.body.mode.reasons.map((r: { text: string }) => r.text)).toContain(
      'You cannot see the target in darkness',
    );
    const seen = await preview('Nightwatch', elf);
    expect(seen.status, JSON.stringify(seen.body)).toBe(200);
    expect(seen.body.mode.mode).toBe('normal');
    expect(seen.body.mode.reasons.map((r: { text: string }) => r.text)).not.toContain(
      'You cannot see the target in darkness',
    );

    // on the human's turn, the attack tooltip gives the reason
    for (let i = 0; i < 6; i++) {
      const view = await rpc(await dm.token(), 'get_combat_view', { p_combat: combatId });
      const c = view.body.combat as { currentCombatantId: string | null; version: number };
      if (c.currentCombatantId === ids.Lamplighter) break;
      const next = await fn('combat', await dm.token(), {
        idempotencyKey: randomUUID(),
        action: 'next_turn',
        campaignId,
        combatId,
        version: c.version,
      });
      expect(next.status, JSON.stringify(next.body)).toBe(200);
    }
    const page = human.page;
    await page.goto(`/campaigns/${campaignId}/combat/${combatId}`);
    await expect(page.getByText('Your turn, Lamplighter')).toBeVisible();
    await expect(page.getByTestId('light-layer')).toBeAttached();
    await page.getByRole('button', { name: /^Wolf, enemy/ }).click();
    await page.getByRole('combobox', { name: 'Weapon' }).selectOption({ label: 'Unarmed Strike' });
    await expect(page.getByRole('tooltip')).toContainText('You cannot see the target in darkness');
  });
});
