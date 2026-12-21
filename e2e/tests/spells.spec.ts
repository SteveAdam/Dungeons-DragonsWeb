// P5-9: spells in combat, end to end. A level 1 wizard made through the character wizard faces a wolf, a goblin and a
// skeleton (each with a different Constitution save) and a zombie further off. From the player's screen only, she
// points Thunderwave (a 15-foot Cube from herself) at the three: each one's save and damage is logged. Next turn she
// places Sleep (a Sphere, by column and row) on the zombie and holds it with Concentration. The DM gives her a ward of
// temporary hit points and deals heavy damage through it: the Constitution save is DC 30, which she cannot make; she
// rolls it from her screen, and Sleep ends. Nothing the player's browser received carries a monster's stat block.
import { expect, test, type Page, type Response } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, createCharacter, person, rows, rpc, stack } from './helpers';

const WIZARD = {
  species: 'Elf',
  cls: 'Wizard',
  background: 'Sage',
  scores: [
    ['Strength', '8'],
    ['Dexterity', '13'],
    ['Constitution', '14'],
    ['Intelligence', '15'],
    ['Wisdom', '12'],
    ['Charisma', '10'],
  ] as [string, string][],
  plus2: 'Intelligence',
  plus1: 'Constitution',
  skills: ['Investigation', 'Medicine'],
  spells: {
    cantrips: ['Fire Bolt', 'Light', 'Mage Hand'],
    spellbook: ['Detect Magic', 'Feather Fall', 'Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
    prepared: ['Mage Armor', 'Magic Missile', 'Sleep', 'Thunderwave'],
  },
};

/** One call of the combat function with a person's own token, retried while the local functions server wakes up. */
async function combat(token: string, body: Record<string, unknown>) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${stack.url}/functions/v1/combat`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: randomUUID(), ...body }),
    });
    if (r.status < 500 || attempt === 12) return { status: r.status, body: await r.json().catch(() => null) };
    await r.text();
    await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

/** Every combat view and combat function answer the page receives. */
function recordResponses(page: Page): string[] {
  const seen: string[] = [];
  page.on('response', (r: Response) => {
    if (!/rpc\/get_combat_view|functions\/v1\/combat/.test(r.url())) return;
    void r
      .text()
      .then(t => seen.push(t))
      .catch(() => {});
  });
  return seen;
}

test('Phase 5: a wizard casts an area spell at three monsters, and loses Concentration on a failed save', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const dm = await person(browser, 'dm-spl');
  const a = await person(browser, 'player-spl');
  const seen = recordResponses(a.page);
  let campaignId = '';
  const combatId = randomUUID();
  const ids: Record<string, string> = {};
  let seraId = '';
  const base = () => ({ campaignId, combatId });
  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;

  /** The DM ends turns until it is this combatant's. */
  async function turnTo(name: string) {
    const token = await dm.token();
    for (let i = 0; i < 12; i++) {
      const view = await rpc(token, 'get_combat_view', { p_combat: combatId });
      const c = view.body.combat as { currentCombatantId: string | null; version: number };
      if (c.currentCombatantId === ids[name]) return;
      const next = await combat(token, { ...base(), action: 'next_turn', version: c.version });
      expect(next.status, JSON.stringify(next.body)).toBe(200);
    }
    throw new Error(`It never became ${name}'s turn`);
  }
  const version = async () => {
    const view = await rpc(await dm.token(), 'get_combat_view', { p_combat: combatId });
    return (view.body.combat as { version: number }).version;
  };
  const currentIsSera = async () => {
    const view = await rpc(await dm.token(), 'get_combat_view', { p_combat: combatId });
    return (view.body.combat as { currentCombatantId: string | null }).currentCombatantId === ids.Sera;
  };
  const log = () => a.page.getByRole('log', { name: 'Combat log' });

  await test.step('0. A running combat: Sera the wizard, three monsters beside her and a zombie further off', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a]);
    const sera = await createCharacter(a, campaignId, { name: 'Sera', ...WIZARD });
    seraId = sera;
    const token = await dm.token();
    const steps = [
      { action: 'create_combat', version: 0, name: 'Barrow', grid: { squareFt: 5, pxPerSquare: 70 } },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: sera, x: 2, y: 2 },
          { monsterRef: 'srd:wolf', side: 'enemy', x: 3, y: 1 },
          { monsterRef: 'srd:goblin-warrior', side: 'enemy', x: 3, y: 2 },
          { monsterRef: 'srd:skeleton', side: 'enemy', x: 3, y: 3 },
          { monsterRef: 'srd:zombie', side: 'enemy', x: 10, y: 2 },
        ],
      },
      { action: 'roll_initiative', version: 2 },
      { action: 'start', version: 3 },
    ];
    for (const s of steps) {
      const r = await combat(token, { ...base(), ...s });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
      ids[c.name as string] = c.id as string;
    }
    expect(Object.keys(ids).sort()).toEqual(['Goblin Warrior', 'Sera', 'Skeleton', 'Wolf', 'Zombie']);
    await turnTo('Sera');
  });

  await test.step('1. Sera points Thunderwave at the three monsters; each save and its damage is logged', async () => {
    const page = a.page;
    await page.goto(url());
    await expect(page.getByText('Your turn, Sera')).toBeVisible();
    await page.getByRole('combobox', { name: 'Spell' }).selectOption('Thunderwave');
    await expect(page.getByRole('combobox', { name: 'Spell slot' })).toContainText('Level 1 (2 left)');
    // a click on the map to the east of her points the Cube that way
    const token = await page.getByRole('button', { name: /^Sera, party/ }).boundingBox();
    expect(token).not.toBeNull();
    await page.mouse.click(token!.x + token!.width * 3.5, token!.y + token!.height / 2);
    await expect(page.getByRole('status').filter({ hasText: 'A 15-foot cube.' })).toContainText(
      'Pointing east (0°) from you.',
    );
    await expect(page.getByText(/^In the area: /)).toContainText('Wolf');
    await expect(page.getByText(/^In the area: /)).toContainText('Goblin Warrior');
    await expect(page.getByText(/^In the area: /)).toContainText('Skeleton');
    await expect(page.getByText(/^In the area: /)).not.toContainText('Zombie');
    await expect(page.getByRole('button', { name: /^Wolf, enemy, .*In the spell’s area$/ })).toBeVisible();
    await expect(page.getByText(/^DC 13 Constitution save, 2d8 damage\.$/)).toBeVisible();
    await page.getByRole('button', { name: 'Cast Thunderwave' }).click();
    const results = page.getByRole('list', { name: 'Results of Thunderwave' });
    await expect(results.getByRole('listitem')).toHaveCount(3);
    for (const name of ['Wolf', 'Goblin Warrior', 'Skeleton']) {
      await expect(log()).toContainText(new RegExp(`${name} (saved|failed the save), took \\d+ damage`));
    }
    await expect(log()).toContainText('Sera cast Thunderwave with a level 1 slot.');
    // the slot is spent through public.cast_spell
    const [state] = await rows(await a.token(), `character_spell_state?character_id=eq.${seraId}&select=slots_used`);
    expect((state.slots_used as number[])[0]).toBe(1);
  });

  await test.step('2. Next turn she places Sleep on the zombie by column and row, and holds it', async () => {
    // one spell slot a turn: a second one now is refused
    const again = await combat(await a.token(), {
      ...base(),
      action: 'preview_spell',
      casterId: ids.Sera,
      spell: 'Sleep',
      area: { origin: { x: 10, y: 2 }, direction: 0 },
    });
    expect(again.body).toMatchObject({
      allowed: false,
      refusal: 'On a turn, you can expend only one spell slot to cast a spell.',
    });
    await a.page.getByRole('button', { name: 'End turn' }).click();
    await expect.poll(async () => (await version()) > 0 && (await currentIsSera())).toBe(false);
    await turnTo('Sera');
    const page = a.page;
    await expect(page.getByText('Your turn, Sera')).toBeVisible();
    await page.getByRole('combobox', { name: 'Spell' }).selectOption('Sleep');
    await page.getByRole('textbox', { name: 'Column' }).fill('11');
    await page.getByRole('textbox', { name: 'Row' }).fill('3');
    await page.getByRole('button', { name: /Place at that square/ }).click();
    await expect(page.getByText('In the area: Zombie.')).toBeVisible();
    await page.getByRole('button', { name: 'Cast Sleep' }).click();
    await expect(page.getByRole('list', { name: 'Results of Sleep' })).toBeVisible();
    await expect(log()).toContainText('Sera began concentrating on Sleep.');
    await expect(page.getByRole('region', { name: 'Sera’s Concentration' })).toContainText(
      'Sera is concentrating on Sleep.',
    );
  });

  await test.step('3. The DM deals heavy damage through a ward; the DC 30 save fails and Sleep ends', async () => {
    const token = await dm.token();
    const ward = await combat(token, {
      ...base(),
      action: 'set_temp_hp',
      version: await version(),
      combatantId: ids.Sera,
      amount: 80,
    });
    expect(ward.status, JSON.stringify(ward.body)).toBe(200);
    const hit = await combat(token, {
      ...base(),
      action: 'apply_damage',
      version: await version(),
      combatantId: ids.Sera,
      parts: [{ amount: 70, type: 'force' }],
    });
    expect(hit.status, JSON.stringify(hit.body)).toBe(200);
    const page = a.page;
    const banner = page.getByRole('region', { name: 'Sera’s Concentration' });
    await expect(banner).toContainText('A DC 30 Constitution save is due to keep it (0% chance to succeed).');
    await banner.getByRole('button', { name: 'Roll Sera’s Concentration save' }).click();
    await expect(log()).toContainText('Sera lost Concentration (DC 30).');
    await expect(log()).toContainText('Sera’s Sleep ended');
    await expect(banner).toHaveCount(0);
    const [row] = await rows(token, `combatants?id=eq.${ids.Sera}&select=concentration`);
    expect(row.concentration).toBeNull();
  });

  await test.step('4. Nothing the player received carries a monster’s stat block or its save totals', async () => {
    expect(seen.length).toBeGreaterThan(4);
    for (const text of seen) {
      expect(text).not.toContain('abilityScores');
      expect(text).not.toContain('statBlock');
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        continue;
      }
      const b = body as {
        targets?: Record<string, unknown>[];
        outcomes?: Record<string, unknown>[];
        combatants?: { kind: string; hp?: number; hpMax?: number }[];
      };
      for (const t of b.targets ?? []) expect(Object.keys(t).sort()).toEqual(['id', 'name', 'side']);
      for (const o of b.outcomes ?? []) if (o.combatantId !== ids.Sera) expect(o.total).toBeUndefined();
      for (const c of b.combatants ?? []) if (c.kind !== 'character') expect(c.hp ?? c.hpMax).toBeUndefined();
    }
  });
});
