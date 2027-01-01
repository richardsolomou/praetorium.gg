import { expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { combatUnitsFor } from '../shared/combatUnits'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import type { ReferenceCorpus } from './referenceCorpus'
import {
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  type VsOnlyRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

const knives = `${intercessorSquad.unit}.knives-and-fists`
const gun = { range: 24, attacks: 1, skill: 3, strength: 4, armourPenetration: 0, damage: 1 }
const blade = { ...gun, range: 'melee' }

/**
 * A one-model unit of the Space Marines under a saved entry ID the frozen maps name, carrying each of `weapons` and
 * holding each of `abilities`.
 */
const oneModel = (
  entryId: string,
  unit: string,
  line: { toughness: number; save: number; wounds: number },
  weapons: Record<string, { name: string } & Record<string, unknown>>,
  abilities: string[] = [],
) => ({
  entryId,
  unit,
  records: {
    definitions: {
      unit: {
        [unit]: record(unit, {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['INFANTRY', 'ADEPTUS ASTARTES'],
          sizes: [1],
          abilities,
        }),
      },
      model: {
        [`${unit}.model`]: record(unit, {
          unit,
          min: 1,
          max: 1,
          wargear: Object.fromEntries(Object.keys(weapons).map((id) => [`${unit}.${id}`, 1])),
        }),
      },
      wargear: Object.fromEntries(Object.entries(weapons).map(([id, weapon]) => [`${unit}.${id}`, record(weapon.name)])),
      'unit-profile': { [`${unit}.line`]: record(unit, { unit, movement: 6, leadership: 6, objectiveControl: 1, ...line }) },
      'weapon-profile': Object.fromEntries(
        Object.entries(weapons).map(([id, { name, ...profile }]) => [
          `${unit}.${id}`,
          record(name, { unit, wargear: `${unit}.${id}`, ...profile }),
        ]),
      ),
    },
  } satisfies VsOnlyRecords,
})
// A weapon keyword the simulator cannot calculate, and one whose effect lies outside the attacks.
const oddity = oneModel(
  '91e3-a419-8c58-98f5',
  'space-marines.captain',
  { toughness: 4, save: 4, wounds: 3 },
  {
    'warp-gun': { name: 'Warp gun', ...gun, keywords: ['Unheard Of'] },
  },
)
const whaler = oneModel(
  '9770-3a56-619e-f390',
  'space-marines.lieutenant',
  { toughness: 4, save: 4, wounds: 3 },
  {
    harpoon: { name: 'Harpoon', ...gun, range: 18, strength: 6, armourPenetration: -1, damage: 2, keywords: ['Harpooned'] },
  },
)
// VS Data's reading of Grace: a 4+ invulnerable save for the one phase it is used in, as The Emperor's Grace gives a Canoness.
const grace = 'space-marines.chaplain.grace'
const screen = {
  key: 'core.test-screen',
  name: 'Test Screen',
  cp: 1,
  limit: 'phase',
} as const
const empower = { key: 'core.test-empower', name: 'Test Empower', cp: 1, limit: 'battle' } as const
const sister = oneModel('dfb5-f763-308d-e0d9', 'space-marines.chaplain', { toughness: 4, save: 2, wounds: 3 }, {}, [grace])
const champion = oneModel(
  'a74c-27a6-a054-e13c',
  'space-marines.apothecary',
  { toughness: 4, save: 3, wounds: 4 },
  {
    lance: { name: 'Lance', ...blade, attacks: 2, strength: 9, armourPenetration: -4, damage: 3 },
    flail: { name: 'Flail', ...blade, attacks: 9, strength: 9, damage: 3 },
  },
)
const units = [oddity, whaler, sister, champion]
const released = vsOnlyLoaded(
  joinedRecords(
    squadProfileRecords,
    // The squad's fists, so it fights in melee too.
    {
      definitions: {
        'weapon-profile': { [knives]: record('Knives and Fists', { unit: intercessorSquad.unit, wargear: knives, ...blade, attacks: 3 }) },
      },
    },
    ...units.map((unit) => unit.records),
    {
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: units.map(({ unit }) => ({ id: unit, name: unit, tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] })),
        },
      ],
    },
  ),
)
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
const loaded = vsOnlyProfiled({
  ...released,
  vsRoster: {
    ...released.vsRoster!,
    facts: {
      [`ability:${grace}`]: textFactsOfVsData(graceFacts),
      [`ability:${empower.key}`]: textFactsOfVsData({
        combat: {
          readings: [
            {
              choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], rolls: { hitModifier: 1 } }] }],
              default: 1,
            },
          ],
          trees: [[{ reading: 0 }]],
          contexts: { 'stratagem-both.many.known': 0 },
        },
      }),
      [`ability:${screen.key}`]: textFactsOfVsData({
        stratagemCombat: { duration: 'phase', target: 'friendly' },
        combat: {
          readings: [
            {
              choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged'], invulnerable: 2 }] }],
              default: 1,
            },
          ],
          trees: [[{ reading: 0 }]],
          contexts: { 'stratagem-shooting.many.known': 0 },
        },
      }),
    },
    abilities: { records: { byId: {}, bySheet: {} }, names: { [grace]: 'Grace' } },
  },
})
const datasheets = [{ entryId: intercessorSquad.entryId, unit: intercessorSquad.unit }, ...units].map(({ entryId, unit }) => ({
  id: entryId,
  slug: unit.slice('space-marines.'.length),
  name: unit,
  catalogueId: spaceMarines.catalogueId,
  faction: 'Space Marines',
  referenceRoute: { catalogueId: 'space-marines', slug: unit.slice('space-marines.'.length) },
}))
const documents = datasheets.map((sheet) => ({
  id: `datasheet:space-marines:${sheet.slug}`,
  kind: 'datasheet' as const,
  title: sheet.name,
  faction: 'Space Marines',
  url: `/factions/space-marines/datasheets/${sheet.slug}`,
  sections: [],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
}))
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets,
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents,
  byId: new Map(documents.map((entry) => [entry.id, entry])),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}
const savedRosterId = 'two-squads'
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }
const savedPick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }
const savedRoster = { ...list, name: 'Two squads', disposition: null, limit: 2000, picks: [savedPick, savedPick], prep: null }

vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => corpus,
  currentFactionIds: async () => new Set([spaceMarines.catalogueId]),
}))
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => loaded,
    rulesFor: async () => ({
      core: [screen, empower],
      byDetachment: new Map(),
      detachmentDetails: new Map(),
      detachmentReferences: new Map(),
      factionKeys: new Map(),
      factionNames: new Map(),
    }),
    combatUnitsFor: async () => combatUnitsFor(loaded, null),
    service: { rosterService: { rosterAccess: async (id: string) => (id === savedRosterId ? { roster: savedRoster } : null) } },
  }),
}))
// Served VS Data's units are read from the release on disk, which this rules version is not.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

import { simulateCombat } from './combatTools'
import { simulateFocusFire } from './focusFireTools'
import { record } from '../core/vsRecord.fixtures'

const side = (unit: { entryId: string }) => ({ faction: 'Space Marines', unit: unit.entryId })
const squad = side(intercessorSquad)
// Five models of two wounds, which the same squad can destroy.
const target = side(intercessorSquad)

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

it('keeps one battle-limited Stratagem use when the same roster entry shoots and fights', async () => {
  const field = (entry: number) => ({ roster: savedRosterId, entry, rules: { [`stratagem:${empower.key}`]: 1 } })
  const attack = { attacker: field(1), phase: 'shooting' } as const
  const fight = { attacker: field(1), phase: 'melee' } as const
  const shared = await focusFire({ attackers: [attack, fight], defender: target })
  expect(shared.steps.map((step) => step.status)).toEqual(['estimated', 'estimated'])

  const duplicate = await simulateFocusFire({ attackers: [attack, { ...fight, attacker: field(2) }], defender: target })
  expect(duplicate).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('Test Empower is used once per battle') }] })
})

it('stops at the next shooter when a defensive Stratagem has no attacker scope', async () => {
  const attack = { attacker: squad, phase: 'shooting' } as const
  const attackers = [attack, attack]
  const base = await focusFire({ attackers, defender: target })
  const option = base.defender.rules.find((rule) => rule.id === `stratagem:${screen.key}`)?.options[0]
  expect(option?.choice).toBe(1)
  const screened = await focusFire({ attackers, defender: { ...target, rules: { [`stratagem:${screen.key}`]: 1 } } })
  expect(screened.status).toBe('refused')
  expect(screened.steps.map((step) => step.status)).toEqual(['estimated', 'refused'])
  expect(screened.steps[0]?.sofar?.expectedWoundsLost).toBeLessThan(base.steps[0]!.sofar!.expectedWoundsLost)
  expect(screened.steps[1]?.reasons).toEqual([expect.stringContaining('whether Test Screen still applies')])
})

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

it('gives a brief simulate_combat answer the odds of the full one', async () => {
  type Phases = Record<'shooting' | 'melee' | 'shootingThenMelee', Record<string, unknown>>
  const pair = { attacker: squad, defender: target }
  const full = (await simulateCombat(pair)).structuredContent as Phases
  const brief = (await simulateCombat({ ...pair, brief: true })).structuredContent as Phases

  for (const phase of ['shooting', 'melee', 'shootingThenMelee'] as const) {
    const { status, expectedModelsDestroyed, expectedWoundsLost, destroyedChance } = full[phase]
    expect(status).toBe('estimated')
    expect(brief[phase]).toEqual({ status, expectedModelsDestroyed, expectedWoundsLost, destroyedChance })
  }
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
      { attacker: side(oddity), phase: 'shooting' },
      { attacker: squad, phase: 'melee' },
    ],
    defender: target,
  })
  expect(answer.status).toBe('refused')
  expect(answer).not.toHaveProperty('destroyedChance')
  expect(answer.steps.map((step) => step.status)).toEqual(['estimated', 'refused', 'not reached'])
  expect(answer.steps[1]!.reasons).toEqual([expect.stringContaining('Unheard Of')])
})

it("names each step's weapon keywords the calculation leaves out, as simulate_combat names them", async () => {
  const alone = (await simulateCombat({ attacker: side(whaler), defender: target })).structuredContent as {
    shooting: { notModelled: string[] }
  }
  const answer = await focusFire({
    attackers: [
      { attacker: squad, phase: 'shooting' },
      { attacker: side(whaler), phase: 'shooting' },
    ],
    defender: target,
  })
  expect(alone.shooting.notModelled).toHaveLength(1)
  expect(answer.steps.map((step) => step.notModelled)).toEqual([undefined, alone.shooting.notModelled])
})

it('keeps the ignored modifiers and keyword effects of the full simulate_combat answer in a brief one', async () => {
  type Warned = { ignoredModifiers: unknown[]; shooting: { notModelled: string[] } }
  const pair = { attacker: side(whaler), defender: target, modifiers: { melee: { charged: true } } }
  const full = (await simulateCombat(pair)).structuredContent as Warned
  const brief = (await simulateCombat({ ...pair, brief: true })).structuredContent as Warned

  expect(full.ignoredModifiers).toHaveLength(1)
  expect(brief.ignoredModifiers).toEqual(full.ignoredModifiers)
  expect(full.shooting.notModelled).toHaveLength(1)
  expect(brief.shooting.notModelled).toEqual(full.shooting.notModelled)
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
    attackers: [{ attacker: { ...squad, excludedWeapons: ['Bolt Rifle'] }, phase: 'shooting' }],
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
  const charge = { attacker: side(champion), phase: 'melee' as const }
  const offered = await focusFire({ attackers: [charge], defender: side(sister) })
  const rule = offered.defender.rules.find((candidate) => candidate.name === 'Grace')!
  const usedIn = (phase: string) => rule.options.find((option) => option.label.includes(phase))!.choice
  const fightsWith = async (choice: number) =>
    (await focusFire({ attackers: [charge], defender: { ...side(sister), rules: { [rule.id]: choice } } })).steps[0]!.weapons.map(
      (weapon) => weapon.name,
    )
  // Against the 2+ save alone, the Lance's two AP -4 blows destroy the model more often than the Flail's nine AP 0 ones;
  // behind the 4+ invulnerable save, the Flail does. Used in shooting, the save is spent before the fight.
  expect([await fightsWith(usedIn('shooting')), await fightsWith(usedIn('fight'))]).toEqual([['Lance'], ['Flail']])
})
