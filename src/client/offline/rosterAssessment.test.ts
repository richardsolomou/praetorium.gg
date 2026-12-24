import { expect, it, vi } from 'vitest'
import {
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  squadPricedAt,
  vsOnlyCatalogue,
  vsOnlyLoaded,
} from '../../server/vsOnly.fixtures'
import { saveRosterSchema } from '../../contracts/schemas'
import { vsFirstPickOf } from '../../shared/vsDataPicks'
import { localRosterAssessment } from './rosterAssessment'
import type { LocalRoster } from './localRuntime'

const mocks = vi.hoisted(() => ({ construction: vi.fn() }))
vi.mock('./construction', () => ({ localConstruction: mocks.construction }))
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [gladiusTaskForce.detachmentId] }
/** The downloaded rules `revision`, which price a squad of five Intercessors at `cost`. */
function prepare(cost: number, revision: string) {
  const catalogue = vsOnlyCatalogue(vsOnlyLoaded(squadPricedAt(cost)), revision)
  mocks.construction.mockReturnValue({
    revision,
    catalogue,
    rules: { factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() },
  })
}
const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(vsOnlyLoaded(), list, intercessorSquad.entryId)! }
function roster(): LocalRoster {
  return {
    ...saveRosterSchema.parse({
      name: 'Army',
      ...list,
      disposition: null,
      limit: 1000,
      picks: [squad],
      prep: null,
    }),
    id: crypto.randomUUID(),
    createdAt: 1,
    updatedAt: 1,
    automaticName: false,
    baseRosterId: null,
    copiedFromRosterId: null,
    locked: false,
    archived: false,
    prep: null,
    waivedRules: ['warlord'],
    optionalRules: [],
    pointsBudget: null,
  }
}
it('reports real points and legality without full unit projections', async () => {
  prepare(1001, 'first')
  expect(await localRosterAssessment(roster(), 'alice')).toEqual({ points: 1001, problem: 'over-limit', label: 'Army' })
})
it('reuses an unchanged roster assessment across background refreshes', async () => {
  prepare(80, 'first')
  const saved = roster()
  const first = await localRosterAssessment(saved, 'alice')
  expect(await localRosterAssessment(structuredClone(saved), 'alice')).toBe(first)
})
it('reassesses a saved edit even with the same catalogue revision', async () => {
  prepare(80, 'first')
  const saved = roster()
  await localRosterAssessment(saved, 'alice')
  expect((await localRosterAssessment({ ...saved, updatedAt: 2, picks: [...saved.picks, ...saved.picks] }, 'alice')).points).toBe(160)
})
it('reassesses an unchanged roster when the downloaded catalogue changes', async () => {
  prepare(80, 'first')
  const saved = roster()
  await localRosterAssessment(saved, 'alice')
  prepare(1001, 'second')
  expect(await localRosterAssessment(saved, 'alice')).toEqual({ points: 1001, problem: 'over-limit', label: 'Army' })
})
it('judges a downloaded roster against its custom points budget rather than its battle size', async () => {
  prepare(1001, 'first')
  expect(await localRosterAssessment({ ...roster(), pointsBudget: 1200 }, 'alice')).toEqual({ points: 1001, problem: null, label: 'Army' })
})
