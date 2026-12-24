import { expect, it } from 'vitest'
import { commandSchema } from '../core/commands'
import { decodeRosterExchange, encodeRosterExchange } from '../core/rosterExchange'
import { rosterSnapshot } from '../core/rosterSnapshot'
import type { RosterPick } from '../core/roster'
import { calculateRosterPrice } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { agentSavedRosterSchema } from './rosterSources'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'

// The seam every custom-unit reader shares: a custom pick travels through an exchange code and a battle's frozen army,
// and its points change prices it.
const champion = {
  points: 15,
  abilities: [{ name: 'Crucible Champion', description: 'Fights first.', grants: { lethal: true } }],
  units: { 'space-marines.intercessor-squad.intercessor': { wounds: 3 } },
}

const squadPick = (custom?: RosterPick['custom']): RosterPick => {
  const loaded = vsOnlyCatalogue()
  const vs = vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)!
  return { entryId: intercessorSquad.entryId, vs, ...(custom ? { custom } : {}) }
}

const priceOf = (picks: RosterPick[]) =>
  calculateRosterPrice(
    { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units: picks },
    vsOnlyCatalogue(),
    null,
  )

it('round-trips a custom unit through an exchange code and a battle, priced with its points change', async () => {
  const picks = [squadPick(champion), squadPick()]
  const code = await encodeRosterExchange({ name: 'Crusade', ...gladiusList, disposition: null, picks })
  expect(code.startsWith('PR3.')).toBe(true)
  const decoded = await decodeRosterExchange(code)
  expect(decoded.picks.map((pick) => pick.custom)).toEqual([champion, undefined])

  const plain = priceOf([squadPick(), squadPick()])!
  const priced = priceOf(decoded.picks)!
  expect(priced.units.map((unit) => unit.points)).toEqual([plain.units[0]!.points + 15, plain.units[1]!.points])
  expect(priced.points).toBe(plain.points + 15)
  // The points stepper totals against the price without the change, which every priced pick carries.
  expect(priced.units.map((unit) => unit.printedPoints)).toEqual(plain.units.map((unit) => unit.points))

  const roster = rosterSnapshot(
    { id: 'list', name: 'Crusade', ...gladiusList, disposition: null, waivedRules: [], picks: decoded.picks },
    priced,
    [],
  )
  const attached = commandSchema.parse({ kind: 'attach-roster', roster })
  expect(attached.kind === 'attach-roster' && attached.roster.built?.picks?.map((pick) => pick.custom)).toEqual([champion, undefined])
  expect(attached.kind === 'attach-roster' && attached.roster.built?.units.map((unit) => unit.custom)).toEqual([true, undefined])
})

it('keeps a unit with no customisation in an older exchange format and unmarked in a battle', async () => {
  const picks = [squadPick({ points: 0, abilities: [], units: {} })]
  expect((await encodeRosterExchange({ name: 'Plain', ...gladiusList, disposition: null, picks })).startsWith('PR1.')).toBe(true)
  const priced = priceOf(picks)!
  const roster = rosterSnapshot({ id: 'list', name: 'Plain', ...gladiusList, disposition: null, waivedRules: [], picks }, priced, [])
  expect(roster.built?.units[0]?.custom).toBeUndefined()
})

it('never prices a custom unit below nothing, and keeps the price it takes the change from', () => {
  const printed = priceOf([squadPick()])!.units[0]!.points
  expect(priceOf([squadPick({ points: -200 })])?.units.map((unit) => [unit.points, unit.printedPoints])).toEqual([[0, printed]])
})

// An agent's save refuses a field it doesn't take rather than strip it and report success, at every level of `custom`.
const agentPick = agentSavedRosterSchema.shape.picks.element
it.each([
  ['the customisation', { point: 20 }],
  ['an ability', { abilities: [{ name: 'Champion', description: '', grant: { lethal: true } }] }],
  ["an ability's grants", { abilities: [{ name: 'Champion', description: '', grants: { lethalHits: true } }] }],
  ['a unit line', { units: { 'space-marines.intercessor-squad.intercessor': { T: 5 } } }],
  ['an ability taken away', { removed: [{ id: 'core-ability:deep-strike', name: 'Deep Strike', gone: true }] }],
  ['a weapon line', { weapons: { 'space-marines.bolt-rifle': { skil: 3 } } }],
])("refuses an agent's unknown key in %s", (_where, custom) => {
  expect(agentPick.safeParse({ entryId: intercessorSquad.entryId, custom }).success).toBe(false)
})

it("takes an agent's customisation that holds only what it takes", () => {
  expect(agentPick.parse({ entryId: intercessorSquad.entryId, custom: champion }).custom).toEqual(champion)
})
