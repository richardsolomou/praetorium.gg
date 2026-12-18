import { expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { categories, shelfOf } from './catalogue.fixtures'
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
const loaded = shelfOf({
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
  ],
})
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
const documents = ['Squad', 'Oddity', 'Whaler'].map(document)
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets: [canonical('squad', 'Squad'), canonical('oddity', 'Oddity'), canonical('whaler', 'Whaler')],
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

import { simulateCombat } from './combatTools'
import { simulateFocusFire } from './focusFireTools'

const squad = { faction: 'test', unit: 'squad', models: 10 }
// Five models of two wounds, which ten of the same can destroy.
const target = { faction: 'test', unit: 'squad' }
type Answer = { status: string; destroyedChance?: number; expectedWoundsLost?: number; woundsLostChance?: number[]; steps: Step[] }
type Step = {
  status: string
  reasons?: string[]
  sofar?: { destroyedChance: number; expectedWoundsLost: number }
  notModelled?: string[]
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
