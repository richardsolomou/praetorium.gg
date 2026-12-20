import { expect, it, vi } from 'vitest'
import { resolveCombatRequest, type CombatRequest } from '../core/combatMatchup'
import { bookOf } from './catalogue.fixtures'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

const characteristics = (values: Record<string, string>) => Object.entries(values).map(([name, $text]) => ({ name, $text }))
const model = (id: string, stats: Record<string, string>, weapon?: Record<string, string>) => ({
  id,
  name: id,
  type: 'model' as const,
  profiles: [
    { id: `${id}-stats`, name: id, typeName: 'Unit', characteristics: characteristics(stats) },
    ...(weapon ? [{ id: `${id}-gun`, name: 'Gun', typeName: 'Ranged Weapons', characteristics: characteristics(weapon) }] : []),
  ],
})
const book = bookOf({
  selectionEntries: [
    model('gunner', { T: '4', Sv: '3+', W: '2' }, { A: '2', BS: '3+', S: '4', AP: '0', D: '1' }),
    model('trooper', { T: '4', Sv: '3+', W: '2' }),
    model('beast', { T: '8', Sv: '3+', W: '12' }),
    model('brute', { T: '4', Sv: '3+', W: '6' }),
  ],
})
// Their invulnerable saves are the catalogue's, as these units have no VS Data unit.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async (id: string) => (id === 'cat' ? book : id === spaceMarines.catalogueId ? vsCatalogue : null),
    rulesFor: async () => null,
    factionsFor: async () => ({ factions: [] }),
    factionFor: async () => null,
    // One public saved roster whose owner saves it again between any two reads: a gunner and a trooper, then a trooper.
    service: {
      rosterService: {
        rosterAccess: async (id: string) =>
          id === 'saved-roster' ? { roster: roster(saves++ ? ['trooper'] : ['gunner', 'trooper']) } : null,
      },
    },
  }),
}))
let saves = 0
// A rules version read from VS Data alone, whose books hold no BSData tree.
const vsCatalogue = vsOnlyCatalogue()
// Calculations against the beast never finish, as a slow pairing would not before the table's time limit.
vi.mock('./combatCalculationPool', () => ({
  combatCalculationPool: {
    calculate: (request: CombatRequest, signal: AbortSignal) =>
      JSON.stringify(request).includes('"toughness":8')
        ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        : Promise.resolve(resolveCombatRequest(request)),
  },
}))

import { AgentTools } from './agentTools'
import { compareRosters, registerRosterComparisonTools } from './rosterComparison'

const roster = (entryIds: string[], catalogueId = 'cat') => ({
  name: '',
  catalogueId,
  detachmentIds: [],
  disposition: null,
  borrowedDetachmentId: null,
  limit: 2_000,
  pointsBudget: null,
  picks: entryIds.map((entryId) => ({ entryId })),
  waivedRules: [],
  optionalRules: [],
  prep: null,
  visibility: 'private' as const,
  source: 'editable' as const,
})

it('keeps the finished pairings when the table stops early and claims no best beside an unfinished one', async () => {
  const result = await compareRosters(
    { attacker: roster(['gunner']), defender: roster(['trooper', 'beast']), phases: ['shooting'], rankBy: 'expectedWoundsLost' },
    AbortSignal.timeout(200),
  )
  expect(result.structuredContent).toMatchObject({
    status: 'partial',
    stoppedBy: 'The table reached its time limit.',
    calculated: 1,
    shooting: { cells: [[expect.any(Array), null]], bestTargetOf: [[]], bestAttackerOf: [[0], []] },
    notCalculated: [{ phase: 'shooting', reason: 'Not finished before the table stopped.', pairings: [[0, 1]] }],
  })
})

it('ranks targets by the share of their wounds an attack removes, not the wounds alone', async () => {
  // The gunner does the same wounds to both, so the trooper, with a third of the brute's wounds, loses three times the share.
  const result = await compareRosters(
    { attacker: roster(['gunner']), defender: roster(['trooper', 'brute']), phases: ['shooting'], rankBy: 'woundsLostShare' },
    AbortSignal.timeout(1_000),
  )
  expect(result.structuredContent).toMatchObject({ shooting: { bestTargetOf: [[0]], bestAttackerOf: [[0], [0]] } })
})

it('names an unknown catalogueId instead of calling the army data unavailable', async () => {
  const result = await compareRosters(
    { attacker: roster(['gunner']), defender: roster(['trooper'], 'not-an-army'), rankBy: 'expectedWoundsLost' },
    AbortSignal.timeout(1_000),
  )
  expect(result.content[0]?.text).toBe(
    "No army uses the defending roster's catalogueId not-an-army. Take it from import_roster, get_my_roster or list_units.",
  )
})

it('compares a roster with its patch applied', async () => {
  const tools = new AgentTools()
  registerRosterComparisonTools(tools)
  const answer = await tools.execute('compare_rosters', {
    attacker: roster(['gunner', 'trooper']),
    attackerPatch: { remove: [1] },
    defender: roster(['trooper']),
    phases: ['shooting'],
  })
  const { attackers } = answer.structuredContent as { attackers: { name: string; entries: number[] }[] }
  expect(attackers.map(({ name, entries }) => ({ name, entries }))).toEqual([{ name: 'trooper', entries: [1] }])
})

it('reads a saved roster named by id on one side and by link on the other once, patching only its own side', async () => {
  const tools = new AgentTools()
  registerRosterComparisonTools(tools)
  const answer = await tools.execute('compare_rosters', {
    attacker: 'saved-roster',
    defender: 'https://praetorium.gg/r/saved-roster',
    defenderPatch: { remove: [1] },
    phases: ['shooting'],
  })
  const { attackers, defenders } = answer.structuredContent as { attackers: { name: string }[]; defenders: { name: string }[] }
  expect([attackers.map(({ name }) => name), defenders.map(({ name }) => name)]).toEqual([['gunner', 'trooper'], ['trooper']])
})

it('names a unit it cannot field from VS Data, with no BSData tree to read its name from', async () => {
  // The seed release prints the squad no stat lines, so no table fields it.
  const result = await compareRosters(
    { attacker: roster([intercessorSquad.entryId], spaceMarines.catalogueId), defender: roster(['trooper']), rankBy: 'expectedWoundsLost' },
    AbortSignal.timeout(1_000),
  )
  const { attackers } = result.structuredContent as { attackers: { name: string; entries: number[] }[] }
  expect(attackers.map(({ name, entries }) => ({ name, entries }))).toEqual([{ name: 'Intercessor Squad', entries: [1] }])
})
