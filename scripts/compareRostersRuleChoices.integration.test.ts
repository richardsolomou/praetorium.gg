import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { resolveCombatRequest, type CombatRequest } from '../src/core/combatMatchup'
import { AgentTools } from '../src/server/agentTools'
import { registerRosterComparisonTools, type compareRosters } from '../src/server/rosterComparison'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// compare_rosters reads catalogues through the app and calculates in a worker pool; here the snapshot serves them inline.
const served = vi.hoisted(() => ({ source: null as ReturnType<typeof snapshotCombatSource> | null }))
vi.mock('../src/server/app', () => ({
  app: () => ({
    catalogueFor: (id: string) => served.source!.catalogues.catalogueFor(id),
    rulesFor: (id: string) => served.source!.catalogues.rulesFor(id),
  }),
}))
vi.mock('../src/server/servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/servedVsData')>()),
  servedVsDataUnits: (id: string) => served.source!.catalogues.vsDataUnits(id),
}))
vi.mock('../src/server/combatCalculationPool', () => ({
  combatCalculationPool: { calculate: async (request: CombatRequest) => resolveCombatRequest(request) },
}))

type Input = Parameters<typeof compareRosters>[0]
type Reach = { option?: string; units: number[]; noEffect?: number[] }
type Answer = {
  isError?: boolean
  content: { text: string }[]
  structuredContent?: { chosenRules?: { attacker: Reach[] }; shootingThenMelee: { cells: (number[] | null)[][] } }
}

// Cold Fervour reads Active on Destroyers and its stated condition on other Necrons, so no one number chooses it.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the keyword-dependent rules compare_rosters chooses', () => {
  let input: (rules: Input['attackerRules']) => Input
  let rule: string
  // Through the tool itself, so its published input schema takes each choice too.
  const tools = new AgentTools()
  registerRosterComparisonTools(tools)
  const comparedWith = async (rules: Input['attackerRules']) => (await tools.execute('compare_rosters', input(rules))) as Answer
  const compared = (choice: NonNullable<Input['attackerRules']>[string]) => comparedWith({ [rule]: choice })

  beforeAll(() => {
    const { catalogue, rules } = sharedSnapshot(directory)
    served.source = snapshotCombatSource(directory, catalogue, rules)
    const necrons = [...catalogue.index.catalogues.values()].find((book) => book.name === 'Xenos - Necrons')!.id
    const cursed = catalogue.detachments.get(necrons)!.options.find((option) => option.name === 'Cursed Legion')!.id
    rule = `detachment:${cursed}:Cold Fervour`
    const units = pickerUnitsFor(catalogue, rules, necrons, '')
    const roster = (names: string[]) => ({
      name: '',
      catalogueId: necrons,
      detachmentIds: [cursed],
      disposition: null,
      borrowedDetachmentId: null,
      limit: 2_000,
      pointsBudget: null,
      picks: names.map((name) => ({ entryId: units.find((unit) => unit.name === name)!.id })),
      waivedRules: [],
      optionalRules: [],
      prep: null,
      visibility: 'private' as const,
      source: 'editable' as const,
    })
    input = (attackerRules) => ({
      attacker: roster(['Necron Warriors', 'Lokhust Destroyers']),
      defender: roster(['Necron Warriors']),
      attackerRules,
      rankBy: 'expectedWoundsLost',
    })
  }, 300_000)

  it('still refuses a number that names a different option on each unit', { timeout: 120_000 }, async () => {
    const answer = await compared(1)
    expect(answer.isError).toBe(true)
    expect(answer.content[0]!.text).toMatch(/lists different options on Necron Warriors and Lokhust Destroyers/)
  })

  it('switches the rule on for each unit by the first label it lists', { timeout: 120_000 }, async () => {
    const chosen = (await compared(['Active', 'Condition the rule states'])).structuredContent!
    const both = chosen.chosenRules!.attacker[0]!
    expect(both).toMatchObject({ option: 'Condition the rule states, Active' })
    expect(both.units.toSorted((left, right) => left - right)).toEqual([0, 1])
    // The Warriors' condition, switched on, adds to what they do; with the rule off they do less.
    const off = (await comparedWith(undefined)).structuredContent!
    expect(chosen.shootingThenMelee.cells[0]![0]![1]).toBeGreaterThan(off.shootingThenMelee.cells[0]![0]![1]!)
    const destroyers = (await compared('Active')).structuredContent!.chosenRules!.attacker[0]!
    expect(destroyers).toMatchObject({ option: 'Active', units: [1], noEffect: [0] })
  })

  it('refuses a label no unit lists, naming the ones they do', { timeout: 120_000 }, async () => {
    const answer = await compared('Nope')
    expect(answer.isError).toBe(true)
    expect(answer.content[0]!.text).toMatch(/has no option named Nope; its units list Condition the rule states, Active\./)
  })
})
