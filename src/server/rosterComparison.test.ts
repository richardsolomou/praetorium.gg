import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import type { CustomUnit } from '../core/customUnits'
import { rosterPairing } from '../core/rosterPairing'
import type { RosterTableMessage } from './combatCalculationPool'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { bookOf } from './catalogue.fixtures'
import { intercessorSquad, spaceMarines, squadProfileRecords, vsOnlyCatalogue, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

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
let vsCatalogue = vsOnlyCatalogue()
// Each worker a table starts answers its pairings, unless the next of `workers` says it hangs or stops by itself.
const { workers } = vi.hoisted(() => ({ workers: [] as ('answers' | 'hangs' | 'stops')[] }))
vi.mock('./combatCalculationPool', () => ({
  createCombatWorker: () => {
    const behaviour = workers.shift() ?? 'answers'
    const worker = Object.assign(new EventEmitter(), {
      terminate: async () => worker.emit('exit', 1),
      postMessage: async ({ attackers, defenders, adjustments, cells }: RosterTableMessage) => {
        if (behaviour === 'stops') worker.emit('exit', 1)
        if (behaviour === 'answers')
          for (const cell of cells)
            worker.emit('message', { cell, pairing: await rosterPairing(attackers[cell[0]]!, defenders[cell[1]]!, adjustments) })
      },
    })
    return worker
  },
}))

import { compareRosters } from './rosterComparison'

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

it('names an unknown catalogueId instead of calling the army data unavailable', async () => {
  const result = await compareRosters(
    { attacker: roster(['gunner']), defender: roster(['trooper'], 'not-an-army'), rankBy: 'expectedWoundsLost' },
    AbortSignal.timeout(1_000),
  )
  expect(result.content[0]?.text).toBe(
    "No army uses the defending roster's catalogueId not-an-army. Take it from import_roster, get_my_roster or list_units.",
  )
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

it('refuses a custom ability’s id that names more than one unit’s, and compares such a list that names none', async () => {
  // The squad's stat lines and Bolt Rifle, so it fields as a custom unit.
  vsCatalogue = vsOnlyProfiled(vsOnlyLoaded(squadProfileRecords))
  try {
    const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }
    const squadOf = (custom?: CustomUnit) => ({
      entryId: intercessorSquad.entryId,
      vs: vsFirstPickOf(vsCatalogue, list, intercessorSquad.entryId)!,
      ...(custom ? { custom } : {}),
    })
    const lethal: CustomUnit = { abilities: [{ name: 'Veterans', description: 'Steady.', grants: { lethal: true } }] }
    const sustained: CustomUnit = { abilities: [{ name: 'Zealots', description: 'Furious.', grants: { sustained: 1 } }] }
    const compare = (customs: CustomUnit[], attackerRules?: Record<string, number>) =>
      compareRosters(
        {
          attacker: { ...roster([], spaceMarines.catalogueId), picks: customs.map(squadOf) },
          defender: { ...roster([], spaceMarines.catalogueId), picks: [squadOf()] },
          rankBy: 'expectedWoundsLost',
          ...(attackerRules ? { attackerRules } : {}),
        },
        AbortSignal.timeout(10_000),
      )
    // Each squad's ability is its own, one copy of the datasheet in its unit: a squad and its duplicate, or two squads
    // whose players wrote different abilities.
    const id = `custom:${intercessorSquad.entryId}#0:0`
    for (const customs of [
      [lethal, lethal],
      [lethal, sustained],
    ]) {
      const refused = await compare(customs, { [id]: 0 })
      expect(['isError' in refused, refused.content[0]?.text]).toEqual([true, expect.stringContaining('compare those units one at a time')])
      const compared = await compare(customs)
      const { shooting } = compared.structuredContent as { shooting: { cells: (unknown[] | null)[][] } }
      expect(['isError' in compared, shooting.cells.flat().every((cell) => cell !== null)]).toEqual([false, true])
    }
  } finally {
    vsCatalogue = vsOnlyCatalogue()
  }
})

it.each([
  { second: 'hangs', status: 'partial', reason: 'Not finished before the table stopped.' },
  { second: 'stops', status: 'complete', reason: 'The calculation worker stopped.' },
] as const)('keeps the pairings one worker answered when the other $second', async ({ second, status, reason }) => {
  vsCatalogue = vsOnlyProfiled(vsOnlyLoaded(squadProfileRecords))
  workers.push('answers', second)
  try {
    const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }
    const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(vsCatalogue, list, intercessorSquad.entryId)! }
    const veterans: CustomUnit = { abilities: [{ name: 'Veterans', description: 'Steady.', grants: { lethal: true } }] }
    const compared = await compareRosters(
      {
        attacker: { ...roster([], spaceMarines.catalogueId), picks: [squad] },
        defender: { ...roster([], spaceMarines.catalogueId), picks: [squad, { ...squad, custom: veterans }] },
        phases: ['shooting'],
        rankBy: 'expectedWoundsLost',
      },
      AbortSignal.timeout(second === 'hangs' ? 500 : 10_000),
    )
    expect(compared.structuredContent).toMatchObject({
      status,
      shooting: { cells: [[expect.any(Array), null]] },
      notCalculated: [{ phase: 'shooting', reason, pairings: [[0, 1]] }],
    })
  } finally {
    vsCatalogue = vsOnlyCatalogue()
  }
})
