// P5-7: made-up combatants for the DM's combat controls' tests (no SRD creature: these are invented).
import type { CombatDmView, CombatStatBlock, DmCombatant } from '../data/combat';

export const MIREHOUND_BLOCK: CombatStatBlock = {
  name: 'Mirehound',
  actions: [
    { name: 'Multiattack', description: 'The mirehound makes two Bite attacks.' },
    { name: 'Bite', description: 'Melee Attack Roll: +4, reach 5 ft. Hit: 6 (1d8 + 2) Piercing damage.' },
    {
      name: 'Bog Breath',
      description:
        'Constitution Saving Throw: DC 12, each creature in a 15-foot Cone. Failure: 7 (2d6) Poison damage, and the target has the Poisoned condition. Success: Half damage only.',
    },
  ],
  bonusActions: [{ name: 'Slink', description: 'The mirehound takes the Hide action.' }],
  reactions: [{ name: 'Snap', description: 'The mirehound bites a creature that hits it.' }],
  legendaryActions: [],
  traits: [],
  attacks: [
    { name: 'Bite', attackBonus: 4, reachOrRange: 'reach 5 ft.', damage: [{ dice: '1d8 + 2', type: 'piercing' }] },
    { name: 'Bog Breath', damage: [{ dice: '2d6', type: 'poison' }], saveDc: 12, saveAbility: 'con' },
  ],
};

const base = {
  size: 'medium' as const,
  conditions: [] as string[],
  defeated: false,
  characterId: null,
  mine: false,
  hidden: false,
  hpTemp: 0,
  speed: 30,
  monsterRef: null,
  statBlock: null,
  notes: '',
  concentration: null,
  resources: { actions: 1, bonusActions: 1, reactions: 1, movementRemainingFt: 30, attacksRemaining: 0, speedFt: 30 },
};

export const TAMSIN: DmCombatant = {
  ...base,
  id: 't',
  kind: 'character',
  name: 'Tamsin',
  side: 'party',
  x: 1,
  y: 1,
  initiative: 16,
  characterId: 'ch-t',
  hp: 20,
  hpMax: 24,
  ac: 15,
};

export const HOUND: DmCombatant = {
  ...base,
  id: 'h1',
  kind: 'monster',
  name: 'Mirehound',
  side: 'enemy',
  x: 2,
  y: 1,
  initiative: 12,
  hp: 13,
  hpMax: 13,
  ac: 12,
  monsterRef: 'custom:hound',
  statBlock: MIREHOUND_BLOCK,
};

export const LURKER: DmCombatant = {
  ...HOUND,
  id: 'h2',
  name: 'Mirehound 2',
  x: 5,
  y: 5,
  initiative: 9,
  hidden: true,
};

export const dmView = (
  over: Partial<CombatDmView> = {},
  combat: Partial<CombatDmView['combat']> = {},
): CombatDmView => ({
  combat: {
    id: 'k1',
    name: 'The Mire',
    status: 'active',
    round: 1,
    version: 10,
    mapId: null,
    grid: { squareFt: 5, pxPerSquare: 70 },
    settings: { showMonsterOdds: true, diagonalRule: 'chebyshev' },
    currentCombatantId: 'h1',
    marks: [],
    ...combat,
  },
  combatants: [TAMSIN, HOUND, LURKER],
  log: [
    { seq: 1, kind: 'turn', payload: { round: 1, name: 'Mirehound' }, createdAt: '', roll: null, visibility: 'public' },
  ],
  canUndo: true,
  ...over,
});
