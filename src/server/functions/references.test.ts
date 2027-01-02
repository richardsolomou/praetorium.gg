import { beforeEach, expect, it, vi } from 'vitest'
import { datasheetBySlug } from './references'

const mocks = vi.hoisted(() => ({
  canonicalCatalogueFor: vi.fn(),
  catalogueFor: vi.fn(),
  factionFor: vi.fn(),
  rulesFor: vi.fn(),
  vsDataSummaries: vi.fn(),
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../app', () => ({ app: () => mocks }))
vi.mock('../snapshotCache', () => ({ cacheUntilSnapshotChanges: (work: () => unknown) => work() }))
vi.mock('../snapshotMemo', () => ({ memoUntilSnapshotChanges: (_scope: string, _data: unknown, work: () => unknown) => work() }))

const invoke = datasheetBySlug as unknown as (input: { data: { catalogueId: string; slug: string } }) => Promise<unknown>
beforeEach(() => vi.resetAllMocks())

it('serves a prepared reference without loading the construction catalogue or rules', async () => {
  const sheet = { catalogueId: 'cat', id: 'unit-id', slug: 'unit', name: 'Unit', abilities: [], keywordRules: [] }
  mocks.canonicalCatalogueFor.mockResolvedValue({ datasheets: [sheet] })
  mocks.catalogueFor.mockImplementation(() => {
    throw new Error('construction catalogue read')
  })
  mocks.rulesFor.mockImplementation(() => {
    throw new Error('construction rules read')
  })
  expect(await invoke({ data: { catalogueId: 'cat', slug: 'unit' } })).toEqual({ ...sheet, abilitySummaries: {} })
})

it('names the page a unit’s lists show it by on the page of another of its entry IDs', async () => {
  const sheet = (id: string, slug: string) => ({
    catalogueId: 'cat',
    id,
    slug,
    name: 'Unit',
    abilities: [],
    keywordRules: [],
    referenceRoute: { catalogueId: 'cat', slug },
  })
  mocks.canonicalCatalogueFor.mockResolvedValue({ datasheets: [sheet('listed', 'unit'), sheet('other', 'unit-anointed')] })
  mocks.factionFor.mockResolvedValue({ listedAs: { other: 'listed' } })
  expect(await invoke({ data: { catalogueId: 'cat', slug: 'unit-anointed' } })).toMatchObject({ slug: 'unit-anointed', listedSlug: 'unit' })
  expect(await invoke({ data: { catalogueId: 'cat', slug: 'unit' } })).not.toHaveProperty('listedSlug')
})

it('keeps a missing prepared datasheet authoritative', async () => {
  mocks.canonicalCatalogueFor.mockResolvedValue({ datasheets: [] })
  mocks.catalogueFor.mockImplementation(() => {
    throw new Error('construction catalogue read')
  })
  expect(await invoke({ data: { catalogueId: 'cat', slug: 'missing' } })).toBeNull()
})

it('opens the page a unit’s lists show it by at the plain name its two pages share, and none where two units share it', async () => {
  const sheet = (id: string, slug: string) => ({
    catalogueId: 'cat',
    id,
    slug,
    name: 'Unit',
    abilities: [],
    keywordRules: [],
    referenceRoute: { catalogueId: 'cat', slug },
  })
  mocks.canonicalCatalogueFor.mockResolvedValue({
    datasheets: [sheet('other', 'unit-other'), sheet('listed', 'unit-listed'), sheet('one', 'pair-one'), sheet('two', 'pair-two')],
  })
  mocks.factionFor.mockResolvedValue({ listedAs: { other: 'listed' } })
  const opened = async (slug: string) => ((await invoke({ data: { catalogueId: 'cat', slug } })) as { id: string } | null)?.id ?? null
  expect(await Promise.all(['unit', 'unit-listed', 'unit-other', 'pair'].map(opened))).toEqual(['listed', 'listed', 'other', null])
})
