import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AgentTools } from '../src/server/agentTools'
import { combatCalculationPool } from '../src/server/combatCalculationPool'
import { registerRosterComparisonTools, type compareRosters } from '../src/server/rosterComparison'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// compare_rosters reads catalogues through the app, which the snapshot serves here; its worker pool runs as it does live.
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

type Input = Parameters<typeof compareRosters>[0]
type Reach = { option?: string; units: number[]; noEffect?: number[] }
type Answer = {
  isError?: boolean
  content: { text: string }[]
  structuredContent?: { chosenRules?: { attacker: Reach[] }; shootingThenMelee: { cells: (number[] | null)[][] } }
}

// Cold Fervour reads Active on Destroyers and its stated condition on other Necrons, so no one number chooses it.
describe.skipIf(!holdsVsData(directory))('the keyword-dependent rules compare_rosters chooses', () => {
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
    const necrons = bookNamed(catalogue, 'Xenos - Necrons')
    const cursed = catalogue.detachments.get(necrons)!.options.find((option) => option.name === 'Cursed Legion')!.id
    rule = `detachment:${cursed}:Cold Fervour`
    const roster = (names: string[]) => ({
      name: '',
      catalogueId: necrons,
      detachmentIds: [cursed],
      disposition: null,
      borrowedDetachmentId: null,
      limit: 2_000,
      pointsBudget: null,
      picks: names.map((name) =>
        firstPick(catalogue, { catalogueId: necrons, detachmentIds: [cursed] }, unitNamed(catalogue, necrons, name)),
      ),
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
  afterAll(() => combatCalculationPool.close())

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
