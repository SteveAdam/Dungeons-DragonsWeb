// P5-6: the combat screen, end to end. A combat is set up through the combat function (a wolf, a hidden lurker and two
// players' characters). On Aldric's turn his player moves and attacks from the screen; the DM's screen and the other
// player's screen show the attack within a second. Then a second turn on a 360 pixel phone. Brin cannot act out of
// turn, on the screen or by calling the function, and no hidden name or monster hit points reach a player's page or
// its network responses.
import { expect, test, type Page, type Response } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createCampaignWithPlayers, createCharacter, person, rows, rpc, stack } from './helpers';

const FIGHTER = {
  species: 'Dwarf',
  cls: 'Fighter',
  background: 'Soldier',
  scores: [
    ['Strength', '15'],
    ['Dexterity', '13'],
    ['Constitution', '14'],
    ['Intelligence', '8'],
    ['Wisdom', '12'],
    ['Charisma', '10'],
  ] as [string, string][],
  plus2: 'Constitution',
  plus1: 'Strength',
  skills: ['Perception', 'Survival'],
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

/** Every get_combat_view and combat function answer a page receives, as text. */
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

test('Phase 5: a player takes a turn on the combat screen; everyone sees it at once', async ({ browser }) => {
  test.setTimeout(240_000);
  const dm = await person(browser, 'dm-cbt');
  const a = await person(browser, 'player-cbt-a');
  const b = await person(browser, 'player-cbt-b');
  let campaignId = '';
  const combatId = randomUUID();
  const ids: Record<string, string> = {};
  const aSeen = recordResponses(a.page);
  const bSeen = recordResponses(b.page);

  /** The DM ends turns until it is this combatant's. */
  async function turnTo(name: string) {
    const token = await dm.token();
    for (let i = 0; i < 10; i++) {
      const view = await rpc(token, 'get_combat_view', { p_combat: combatId });
      const c = view.body.combat as { currentCombatantId: string | null; version: number };
      if (c.currentCombatantId === ids[name]) return;
      const next = await combat(token, { action: 'next_turn', campaignId, combatId, version: c.version });
      expect(next.status, JSON.stringify(next.body)).toBe(200);
    }
    throw new Error(`It never became ${name}'s turn`);
  }

  await test.step('0. A running combat: Aldric, Brin, a wolf, and a hidden lurker', async () => {
    campaignId = await createCampaignWithPlayers(dm, [a, b]);
    const aldric = await createCharacter(a, campaignId, { name: 'Aldric', ...FIGHTER });
    const brin = await createCharacter(b, campaignId, { name: 'Brin', ...FIGHTER });
    const token = await dm.token();
    const base = { campaignId, combatId };
    const steps = [
      {
        action: 'create_combat',
        version: 0,
        name: 'Mourning Wood',
        grid: { squareFt: 5, pxPerSquare: 70 },
        settings: { showMonsterOdds: true, groupedInitiative: false, diagonalRule: 'chebyshev' },
      },
      {
        action: 'add_combatants',
        version: 1,
        combatants: [
          { characterId: aldric, x: 2, y: 2, hidden: false },
          { characterId: brin, x: 2, y: 5, hidden: false },
          { monsterRef: 'srd:wolf', side: 'enemy', kind: 'monster', x: 4, y: 2, hidden: false },
          {
            monsterRef: 'srd:dire-wolf',
            name: 'Bog Lurker',
            side: 'enemy',
            kind: 'monster',
            x: 10,
            y: 8,
            hidden: true,
          },
        ],
      },
      { action: 'roll_initiative', version: 2 },
      { action: 'start', version: 3 },
    ];
    for (const s of steps) {
      const r = await combat(token, { ...base, ...s });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    for (const c of await rows(token, `combatants?combat_id=eq.${combatId}&select=id,name`)) {
      ids[c.name as string] = c.id as string;
    }
    expect(Object.keys(ids).sort()).toEqual(['Aldric', 'Bog Lurker', 'Brin', 'Wolf']);
    await turnTo('Aldric');
  });

  const url = () => `/campaigns/${campaignId}/combat/${combatId}`;

  await test.step('1. Everyone opens the screen; Brin cannot act out of turn', async () => {
    await dm.page.goto(url());
    await b.page.goto(url());
    await a.page.goto(url());
    await expect(a.page.getByText('Your turn, Aldric')).toBeVisible();
    await expect(b.page.getByRole('heading', { name: 'Aldric’s turn' })).toBeVisible();
    await expect(b.page.getByRole('button', { name: 'End turn' })).toHaveCount(0);
    // the function refuses Brin too
    const view = await rpc(await b.token(), 'get_combat_view', { p_combat: combatId });
    const version = (view.body.combat as { version: number }).version;
    const forged = await combat(await b.token(), { action: 'next_turn', campaignId, combatId, version });
    expect([403, 409]).toContain(forged.status);
    const attack = await combat(await b.token(), {
      action: 'attack',
      campaignId,
      combatId,
      version,
      targetId: ids.Wolf,
      weaponId: 'unarmed',
    });
    expect([403, 409]).toContain(attack.status);
  });

  await test.step('2. On the desktop: Aldric moves, attacks, and the others see it within a second', async () => {
    const page = a.page;
    const me = page.getByRole('button', { name: /^Aldric, party, at column 3, row 3/ });
    await me.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('group', { name: 'Move' })).toContainText('Move 5 ft to column 4, row 3');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/^Moved 5 ft\./)).toBeVisible();
    await expect(page.getByText('25 of 30 ft')).toBeVisible();

    await page.getByRole('button', { name: /^Wolf, enemy/ }).click();
    await page.getByRole('combobox', { name: 'Weapon' }).selectOption({ label: 'Unarmed Strike' });
    await expect(page.getByRole('tooltip')).toContainText('Hit chance');
    await page.getByRole('button', { name: 'Attack Wolf with Unarmed Strike' }).click();
    await expect(page.getByText(/^(A hit for \d+ damage|A critical hit for \d+ damage|A miss)\.$/)).toBeVisible();
    // the DM and Brin hear combat_updated and refetch: within a second
    for (const other of [dm.page, b.page]) {
      await expect(other.getByRole('log', { name: 'Combat log' })).toContainText('Aldric attacked Wolf', {
        timeout: 1000,
      });
    }
    await page.getByRole('button', { name: 'End turn' }).click();
    await expect(page.getByText('Your turn, Aldric')).toHaveCount(0);
    await expect(dm.page.getByRole('log', { name: 'Combat log' })).toContainText('Aldric moved 5 ft.');
  });

  await test.step('3. On a 360 pixel phone: the next turn, from the bottom bar', async () => {
    await turnTo('Aldric');
    const page = a.page;
    await page.setViewportSize({ width: 360, height: 740 });
    await page.reload();
    await expect(page.getByText('Your turn, Aldric')).toBeVisible();
    const me = page.getByRole('button', { name: /^Aldric, party, at column 4, row 3/ });
    await me.focus();
    await page.keyboard.press('ArrowDown');
    await page.getByRole('button', { name: 'Confirm the move' }).click();
    await expect(page.getByText(/^Moved 5 ft\./)).toBeVisible();
    // targets from the list view, the grid's alternative
    await page.getByRole('button', { name: 'Show as a list' }).click();
    await page.getByRole('button', { name: 'Target Wolf' }).click();
    await page.getByRole('combobox', { name: 'Weapon' }).selectOption({ label: 'Unarmed Strike' });
    const attack = page.getByRole('button', { name: 'Attack Wolf with Unarmed Strike' });
    const box = await attack.boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(44);
    await attack.click();
    await expect(page.getByText(/^(A hit for \d+ damage|A critical hit for \d+ damage|A miss)\.$/)).toBeVisible();
    await page.getByRole('button', { name: 'End turn' }).click();
    await expect(b.page.getByRole('log', { name: 'Combat log' })).toContainText('Round 2', { timeout: 1000 });
  });

  await test.step('4. Nothing hidden reached a player: no lurker, no monster hit points', async () => {
    for (const p of [a.page, b.page]) await expect(p.locator('body')).not.toContainText('Bog Lurker');
    const seen = [...aSeen, ...bSeen];
    expect(seen.length).toBeGreaterThan(4);
    for (const text of seen) {
      expect(text).not.toContain('Bog Lurker');
      expect(text).not.toContain(ids['Bog Lurker']);
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        continue;
      }
      const list = (body as { combatants?: { kind: string; hp?: number; hpMax?: number }[] })?.combatants ?? [];
      for (const c of list) if (c.kind !== 'character') expect(c.hp ?? c.hpMax).toBeUndefined();
    }
  });
});
