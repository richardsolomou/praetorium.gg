import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { combatUnits } from '../functions'
import { setPublishedReference } from './runtime'
import { savedDownload } from './savedReference.fixtures'

const mocks = vi.hoisted(() => ({ server: vi.fn(), construction: vi.fn() }))
vi.mock('./construction', () => ({ localConstruction: mocks.construction }))
vi.mock('./referenceStore', async () => (await import('./savedReference.fixtures')).storedPartReader)
vi.mock('../../server/functions', () => ({ combatUnits: mocks.server }))
beforeEach(() => vi.stubGlobal('navigator', { onLine: true }))
afterEach(() => {
  setPublishedReference(null)
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('opens the downloaded combat picker without rebuilding every army', async () => {
  const shelves = [{ catalogueId: 'codex~army', name: 'Army', units: [{ id: 'unit', name: 'Unit', points: 120 }] }]
  vi.stubGlobal('navigator', { onLine: false })
  vi.stubGlobal('window', { PraetoriumOffline: savedDownload([{ key: ['combat-units'], data: shelves }]) })
  expect(await combatUnits()).toEqual(shelves)
})

it('uses the refreshed downloaded combat picker', async () => {
  const shelf = (name: string, points: number) => [
    { catalogueId: 'army', name: 'Army', units: [{ id: 'unit', slug: 'unit', name, points }] },
  ]
  const previousShelves = shelf('Previous', 120)
  const currentShelves = shelf('Current', 130)
  const previous = savedDownload([{ key: ['combat-units'], data: previousShelves }], { revision: 'previous' })
  const current = savedDownload([{ key: ['combat-units'], data: currentShelves }], { revision: 'current' })
  mocks.server.mockResolvedValue(shelf('Connected', 140))
  vi.stubGlobal('window', { PraetoriumReferenceCache: previous })
  setPublishedReference({ revision: 'previous' })
  expect(await combatUnits()).toEqual(previousShelves)
  window.PraetoriumReferenceCache = current
  setPublishedReference({ revision: 'current' })
  expect(await combatUnits()).toEqual(currentShelves)
})

it('uses current combat picker classifications when the online download is older', async () => {
  const unit = { id: 'unit', name: 'Unit', points: 120 }
  const book = { catalogueId: 'army', name: 'Army', units: [unit] }
  const fresh = [{ ...book, units: [{ ...unit, nonMatchedPlay: 'crucible' }] }]
  const saved = savedDownload([{ key: ['combat-units'], data: [book] }], { revision: 'previous' })
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  setPublishedReference({ revision: 'current' })
  mocks.server.mockResolvedValue(fresh)
  expect(await combatUnits()).toEqual(fresh)
})

it('loads the connected combat picker before a reference has downloaded', async () => {
  mocks.server.mockResolvedValue([{ name: 'Connected' }])
  expect(await combatUnits()).toEqual([{ name: 'Connected' }])
})
