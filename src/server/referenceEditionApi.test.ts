import { expect, it, vi } from 'vitest'
import { shelfOf, points } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import type { CatalogueEdition } from '../core/catalogueEdition'

const { reads } = vi.hoisted(() => ({
  reads: {
    sync: () => ({ status: 'ready' }),
    catalogueGeneration: {},
    catalogue: vi.fn(),
    rules: () => null,
    canonicalCatalogue: vi.fn(),
    catalogueFor: vi.fn(),
    rulesFor: async () => null,
    factionsFor: vi.fn(),
    canonicalCatalogueFor: vi.fn(),
    vsDataSummaries: async () => null,
  },
}))
vi.mock('./app', () => ({ app: () => reads }))

import { referenceDatasheetHome, referenceDatasheetResponse, referenceDetachmentResponse } from './referenceApi'
import { vsOnlyCatalogue } from './vsOnly.fixtures'

const loaded = shelfOf(
  {
    id: 'codex~parent',
    name: 'Marines',
    selectionEntries: [{ id: 'captain', name: 'Captain', type: 'unit', costs: points(85) }],
  },
  {
    id: 'codex~child',
    name: 'Chapter',
    selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', costs: points(100) }],
  },
)
loaded.edition = {
  id: 'codex',
  name: 'Chapter preview',
  status: 'preview',
  default: false,
  catalogueIds: ['child'],
  releases: [{ at: 1, status: 'preview' }],
} satisfies CatalogueEdition
const scoped = compileCanonicalCatalogue(loaded, { definitions: 'edition' })
const advertised = { ...scoped, datasheets: scoped.datasheets.filter((sheet) => sheet.catalogueId === 'codex~child') }
reads.factionsFor.mockResolvedValue(null)
reads.catalogue.mockReturnValue(loaded)
reads.canonicalCatalogue.mockReturnValue(advertised)
reads.catalogueFor.mockImplementation(async (id: string) => (loaded.factions.some((faction) => faction.id === id) ? loaded : null))
reads.canonicalCatalogueFor.mockImplementation(async (id: string) => (loaded.factions.some((faction) => faction.id === id) ? scoped : null))

const request = () => new Request('https://praetorium.gg/api/reference/v1/test')

it.each([referenceDatasheetResponse, referenceDetachmentResponse])(
  'answers not found for a qualified support book that is absent from the edition',
  async (read) => {
    expect((await read(request(), 'codex~missing', 'captain')).status).toBe(404)
  },
)

it.each([referenceDatasheetResponse, referenceDetachmentResponse])(
  'stays unavailable when catalogue refreshes overtake the reads of a qualified book',
  async (read) => {
    const overtaken = async (id: string) => {
      reads.catalogueGeneration = {}
      return loaded.factions.some((faction) => faction.id === id) ? loaded : null
    }
    reads.catalogueFor.mockImplementationOnce(overtaken).mockImplementationOnce(overtaken)
    expect((await read(request(), 'codex~parent', 'captain')).status).toBe(503)
  },
)

it.each([referenceDatasheetResponse, referenceDetachmentResponse])(
  'stays unavailable for a qualified book while the catalogue is not ready',
  async (read) => {
    const sync = vi.spyOn(reads, 'sync').mockReturnValue({ status: 'working' })
    try {
      expect((await read(request(), 'codex~missing', 'captain')).status).toBe(503)
    } finally {
      sync.mockRestore()
    }
  },
)

// The current rules serve Space Marines under a rules version's ID and the armies they ally under plain ones, and only the
// shared reference holds the pages of both.
it('leads a current faction served under a rules version’s ID to the page another current army prints', async () => {
  const [squad] = compileCanonicalCatalogue(vsOnlyCatalogue(), {}).datasheets
  const ally = {
    ...squad!,
    catalogueId: 'agents',
    faction: 'Agents',
    slug: 'assassin',
    referenceRoute: { catalogueId: 'agents', slug: 'assassin' },
  }
  const faction = (id: string) => ({
    id,
    slug: id,
    displayName: id,
    isDefault: true,
    detachments: [],
    referenceDetachmentIds: [],
    armyRules: [],
  })
  reads.factionsFor.mockResolvedValue({ factions: [faction('codex~child'), faction('agents')] })
  reads.canonicalCatalogue.mockReturnValue({ ...advertised, datasheets: [...advertised.datasheets, ally] })
  try {
    expect(await referenceDatasheetHome('codex~child', 'assassin')).toBe('/factions/agents/datasheets/assassin')
  } finally {
    reads.factionsFor.mockResolvedValue(null)
    reads.canonicalCatalogue.mockReturnValue(advertised)
  }
})
