import { expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { bookWithFacts, categories } from './catalogue.fixtures'
import { combatUnitsFor } from '../shared/combatUnits'
import type { ReferenceCorpus } from './referenceCorpus'

const profile = (id: string, name: string, typeName: string, values: Record<string, string>) => ({
  id,
  name,
  typeName,
  characteristics: Object.entries(values).map(([characteristic, $text]) => ({ name: characteristic, $text })),
})
const sizes = (min: number, max: number) => [
  { id: 'min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
  { id: 'max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
]
const GRACE =
  'Once per battle, at the start of any phase, this model can use this ability. If it does, until the end of the phase, this model has a 4+ invulnerable save.'
// VS Data's reading of it: a 4+ invulnerable save for the one phase it is used in, as The Emperor's Grace gives a Canoness.
const graceFacts = {
  combat: {
    readings: [
      {
        choices: [
          {
            conditions: [{ kind: 'activated', lasts: 'phase' }],
            effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }],
          },
        ],
        default: 0,
      },
    ],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.one.known': 0, 'own.many.known': 0 },
  },
}
const shelf: Parameters<typeof bookWithFacts>[0] = {
  selectionEntries: [
    {
      id: 'squad',
      name: 'Squad',
      type: 'unit',
      categoryLinks: categories('Infantry'),
      selectionEntries: [
        {
          id: 'trooper',
          name: 'Trooper',
          type: 'model',
          constraints: sizes(5, 10),
          profiles: [
            profile('trooper-stats', 'Trooper', 'Unit', { T: '4', Sv: '3+', W: '2' }),
            profile('rifle', 'Rifle', 'Ranged Weapons', { Range: '24"', A: '2', BS: '3+', S: '4', AP: '-1', D: '1' }),
            profile('knife', 'Knife', 'Melee Weapons', { A: '1', WS: '3+', S: '4', AP: '0', D: '1' }),
          ],
        },
      ],
    },
    {
      id: 'oddity',
      name: 'Oddity',
      type: 'model',
      profiles: [
        profile('oddity-stats', 'Oddity', 'Unit', { T: '4', Sv: '4+', W: '3' }),
        profile('warp-gun', 'Warp gun', 'Ranged Weapons', { A: '1', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Unheard Of' }),
      ],
    },
    {
      id: 'whaler',
      name: 'Whaler',
      type: 'model',
      profiles: [
        profile('whaler-stats', 'Whaler', 'Unit', { T: '4', Sv: '4+', W: '3' }),
        profile('harpoon', 'Harpoon', 'Ranged Weapons', {
          Range: '18"',
          A: '1',
          BS: '3+',
          S: '6',
          AP: '-1',
          D: '2',
          Keywords: 'Harpooned',
        }),
      ],
    },
    {
      id: 'sister',
      name: 'Sister',
      type: 'model',
      profiles: [
        profile('sister-stats', 'Sister', 'Unit', { T: '4', Sv: '2+', W: '3' }),
        profile('grace', 'Grace', 'Abilities', { Description: GRACE }),
      ],
    },
    {
      id: 'champion',
      name: 'Champion',
      type: 'model',
      profiles: [
        profile('champion-stats', 'Champion', 'Unit', { T: '4', Sv: '3+', W: '4' }),
        profile('lance', 'Lance', 'Melee Weapons', { A: '2', WS: '3+', S: '9', AP: '-4', D: '3' }),
        profile('flail', 'Flail', 'Melee Weapons', { A: '9', WS: '3+', S: '9', AP: '0', D: '3' }),
      ],
    },
    {
      id: 'fencer',
      name: 'Fencer',
      type: 'model',
      profiles: [
        profile('fencer-stats', 'Fencer', 'Unit', { T: '4', Sv: '3+', W: '3' }),
        profile('sabre', 'Sabre', 'Melee Weapons', { A: '3', WS: '3+', S: '4', AP: '0', D: '1' }),
        profile('rapier', 'Rapier', 'Melee Weapons', { A: '3', WS: '3+', S: '4', AP: '-1', D: '1' }),
        profile('foil', 'Foil', 'Melee Weapons', { A: '3', WS: '3+', S: '5', AP: '0', D: '1' }),
      ],
    },
  ],
}
const loaded = bookWithFacts(shelf, { [GRACE]: graceFacts })
const canonical = (id: string, name: string) => ({
  id,
  slug: name.toLowerCase(),
  name,
  catalogueId: 'cat',
  faction: 'Test',
  referenceRoute: { catalogueId: 'test', slug: name.toLowerCase() },
})
const document = (name: string) => ({
  id: `datasheet:test:${name.toLowerCase()}`,
  kind: 'datasheet' as const,
  title: name,
  faction: 'Test',
  url: `/factions/test/datasheets/${name.toLowerCase()}`,
  sections: [],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
})
const documents = ['Squad', 'Oddity', 'Whaler', 'Sister', 'Champion', 'Fencer'].map(document)
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets: [
      canonical('squad', 'Squad'),
      canonical('oddity', 'Oddity'),
      canonical('whaler', 'Whaler'),
      canonical('sister', 'Sister'),
      canonical('champion', 'Champion'),
      canonical('fencer', 'Fencer'),
    ],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents,
  byId: new Map(documents.map((entry) => [entry.id, entry])),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => corpus,
  currentFactionIds: async () => new Set(['cat']),
}))
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => loaded,
    rulesFor: async () => null,
    combatUnitsFor: async () => combatUnitsFor(loaded, null),
  }),
}))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))
// The work one call may spend, which a test lowers so a small sequence runs out of it.
const budget = vi.hoisted(() => ({ work: undefined as number | undefined }))
vi.mock('./combatTools', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./combatTools')>()
  return {
    ...actual,
    get COMBAT_TOOL_MAX_WORK() {
      return budget.work ?? actual.COMBAT_TOOL_MAX_WORK
    },
  }
})

import { simulateCombat } from './combatTools'
import { simulateFocusFire } from './focusFireTools'

const squad = { faction: 'test', unit: 'squad', models: 10 }
// Five models of two wounds, which ten of the same can destroy.
const target = { faction: 'test', unit: 'squad' }
type Answer = {
  status: string
  destroyedChance?: number
  expectedWoundsLost?: number
  woundsLostChance?: number[]
  defender: { rules: { id: string; name: string; options: { choice: number; label: string }[] }[] }
  steps: Step[]
}
type Step = {
  status: string
  reasons?: string[]
  sofar?: { destroyedChance: number; expectedWoundsLost: number }
  notModelled?: string[]
  weapons: { name: string }[]
}
const focusFire = async (input: Parameters<typeof simulateFocusFire>[0]) => (await simulateFocusFire(input)).structuredContent as Answer

it('gives one attacker the result simulate_combat gives its phase', async () => {
  const alone = (await simulateCombat({ attacker: squad, defender: target })).structuredContent as {
    shooting: { destroyedChance: number; expectedWoundsLost: number }
  }
  const answer = await focusFire({ attackers: [{ attacker: squad, phase: 'shooting' }], defender: target })
  expect(answer).toMatchObject({
    status: 'estimated',
    destroyedChance: alone.shooting.destroyedChance,
    expectedWoundsLost: alone.shooting.expectedWoundsLost,
  })
})

// The exact joint distribution: a later attacker meets every state the earlier one can leave, not its average.
it('carries the defender between attackers as simulate_combat carries shooting into melee', async () => {
  const combined = (await simulateCombat({ attacker: squad, defender: target })).structuredContent as {
    shooting: { expectedWoundsLost: number }
    shootingThenMelee: { destroyedChance: number; expectedWoundsLost: number; atLeastModelsDestroyedChance: number[] }
  }
  const answer = await focusFire({
    attackers: [
      { attacker: squad, phase: 'shooting' },
      { attacker: squad, phase: 'melee' },
    ],
    defender: target,
  })
  expect(answer).toMatchObject({
    status: 'estimated',
    destroyedChance: combined.shootingThenMelee.destroyedChance,
    expectedWoundsLost: combined.shootingThenMelee.expectedWoundsLost,
    atLeastModelsDestroyedChance: combined.shootingThenMelee.atLeastModelsDestroyedChance,
  })
  expect(answer.steps[0]!.sofar!.expectedWoundsLost).toBe(combined.shooting.expectedWoundsLost)
  expect(answer.woundsLostChance!.reduce((total, chance) => total + chance, 0)).toBeCloseTo(1, 2)
})

it('keeps the steps before a refused one and leaves the whole sequence out', async () => {
  const answer = await focusFire({
    attackers: [
      { attacker: squad, phase: 'shooting' },
      { attacker: { faction: 'test', unit: 'oddity' }, phase: 'shooting' },
      { attacker: squad, phase: 'melee' },
    ],
    defender: target,
  })
  expect(answer.status).toBe('refused')
  expect(answer).not.toHaveProperty('destroyedChance')
  expect(answer.steps.map((step) => step.status)).toEqual(['estimated', 'refused', 'not reached'])
  expect(answer.steps[1]!.reasons).toEqual(['Warp gun: Unsupported: Unheard Of.'])
})

it("names each step's weapon keywords the calculation leaves out, as simulate_combat names them", async () => {
  const whaler = { faction: 'test', unit: 'whaler' }
  const alone = (await simulateCombat({ attacker: whaler, defender: target })).structuredContent as { shooting: { notModelled: string[] } }
  const answer = await focusFire({
    attackers: [
      { attacker: squad, phase: 'shooting' },
      { attacker: whaler, phase: 'shooting' },
    ],
    defender: target,
  })
  expect(alone.shooting.notModelled).toHaveLength(1)
  expect(answer.steps.map((step) => step.notModelled)).toEqual([undefined, alone.shooting.notModelled])
})

it('refuses shooting after the fight and a Command Re-roll spent twice in a phase', async () => {
  const out = await simulateFocusFire({
    attackers: [
      { attacker: squad, phase: 'melee' },
      { attacker: squad, phase: 'shooting' },
    ],
    defender: target,
  })
  expect(out).toMatchObject({ isError: true })
  const twice = await simulateFocusFire({
    attackers: [
      { attacker: squad, phase: 'shooting', modifiers: { all: { commandReroll: 'hit' } } },
      { attacker: squad, phase: 'shooting', modifiers: { ranged: { commandReroll: 'wound' } } },
    ],
    defender: target,
  })
  expect(twice).toMatchObject({ isError: true })
  // The sides share simulate_combat's schema, but the sequence would fire an excluded weapon anyway.
  const excluded = await simulateFocusFire({
    attackers: [{ attacker: { ...squad, excludedWeapons: ['Rifle'] }, phase: 'shooting' }],
    defender: target,
  })
  expect(excluded).toMatchObject({ isError: true })
  // The phase's own choice replaces the shared one, so the first attacker spends the defender's re-roll on a save.
  const overridden = await simulateFocusFire({
    attackers: [
      { attacker: squad, phase: 'shooting', modifiers: { all: { commandReroll: 'hit' }, ranged: { commandReroll: 'save' } } },
      { attacker: squad, phase: 'shooting', modifiers: { ranged: { commandReroll: 'hit' } } },
    ],
    defender: target,
  })
  expect(overridden).not.toHaveProperty('isError')
})

it('picks a weapon against the defence its own phase meets, once-per-battle defences included', async () => {
  const sister = { faction: 'test', unit: 'sister' }
  const champion = { attacker: { faction: 'test', unit: 'champion' }, phase: 'melee' as const }
  const offered = await focusFire({ attackers: [champion], defender: sister })
  const grace = offered.defender.rules.find((rule) => rule.name === 'Grace')!
  const usedIn = (phase: string) => grace.options.find((option) => option.label.includes(phase))!.choice
  const fightsWith = async (choice: number) =>
    (await focusFire({ attackers: [champion], defender: { ...sister, rules: { [grace.id]: choice } } })).steps[0]!.weapons.map(
      (weapon) => weapon.name,
    )
  // Against the 2+ save alone, the Lance's two AP -4 blows destroy the Sister more often than the Flail's nine AP 0 ones;
  // behind the 4+ invulnerable save, the Flail does. Used in shooting, the save is spent before the fight.
  expect([await fightsWith(usedIn('shooting')), await fightsWith(usedIn('fight'))]).toEqual([['Lance'], ['Flail']])
})

it('refuses a call whose weapon searches and steps together spend more than its one work budget', async () => {
  const fencer = { attacker: { faction: 'test', unit: 'fencer' }, phase: 'melee' as const }
  // A fencer's search tries each of its three weapons against the squad, each trial as much work as its step: five
  // trials' work holds one fencer's search and step, or each of two fencers' searches alone, but not both searches;
  // three and a half hold one fencer's search but not its step as well.
  const trial = 372
  const spending = (trials: number, attackers: (typeof fencer)[]) => {
    budget.work = trials * trial
    return simulateFocusFire({ attackers, defender: target })
  }
  const refused = { isError: true, structuredContent: { refused: [expect.stringContaining('more work than one call may spend')] } }
  try {
    expect(await spending(5, [fencer])).not.toHaveProperty('isError')
    expect(await spending(3.5, [fencer])).toMatchObject(refused)
    expect(await spending(5, [fencer, fencer])).toMatchObject(refused)
  } finally {
    budget.work = undefined
  }
})
