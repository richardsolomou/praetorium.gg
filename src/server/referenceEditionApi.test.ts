import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { shelfOf, points } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import type { CatalogueEdition } from '../core/catalogueEdition'
import type { CanonicalDetachment } from '../contracts/catalogue'
import { routeSlug } from '../core/slug'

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
    factionFor: vi.fn(),
    canonicalCatalogueFor: vi.fn(),
    vsDataSummaries: async () => null,
  },
}))
vi.mock('./app', () => ({ app: () => reads }))

import {
  referenceDatasheetHome,
  referenceDatasheetResponse,
  referenceDetachmentResponse,
  referenceDocumentFor,
  referenceRecordFor,
} from './referenceApi'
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

// Assistants copy the example id's plain faction slug, datasheet:necrons:necron-warriors, for every army, so an id that
// names a page by the address the site serves it at reads that page's record, as the address opens it.
describe('a datasheet or Detachment named by its faction’s address', () => {
  const [full] = compileCanonicalCatalogue(vsOnlyCatalogue(), {}).datasheets
  const sheet = (catalogueId: string, slug: string) => ({
    ...full!,
    catalogueId,
    faction: catalogueId,
    slug,
    referenceRoute: { catalogueId, slug },
  })
  const named = (catalogueId: string, id: string, slug: string, name: string) => ({ ...sheet(catalogueId, slug), id, name })
  const host = {
    catalogueId: 'codex~child',
    faction: 'Chapter',
    factionSlug: 'codex~child',
    id: 'host',
    slug: 'host',
    name: 'Host',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: 'Community data',
  } satisfies CanonicalDetachment
  // The chapter lists its own Detachment by its rules version's ID, and the successor the same one by the chapter's address.
  // VS Data's id needn't spell the faction's address, as `imperial-agents.imperialis-fleet` doesn't Agents of the Imperium's.
  // An accented letter's slug holds a dash in its place, and two names can share a plain spelling, as Vôid and Voíd do.
  const accented = ['Dêlve Host', 'Vôid Host', 'Voíd Host'].map((name) => ({ ...host, id: routeSlug(name), slug: routeSlug(name), name }))
  const listed = (catalogueId: string) => [
    { id: 'host', vsDataId: 'first-chapter.host', slug: 'host', name: 'Host', referenceRoute: { catalogueId, slug: 'host' } },
    ...accented.map(({ id, slug, name }) => ({ id, slug, name, referenceRoute: { catalogueId, slug } })),
  ]
  const faction = (id: string, displayName: string, detachments = listed('chapter')) => ({
    id,
    slug: id,
    displayName,
    isDefault: true,
    detachments,
    referenceDetachmentIds: [],
    armyRules: [],
  })
  // The current chapter is served under its rules version's ID, its successor and the armies they ally under plain ones.
  const factions = [
    faction('codex~child', 'Chapter', listed('codex~child')),
    faction('successors', 'Successors'),
    faction('agents', 'Agents'),
    faction('allies', 'Allies'),
  ]
  // A rule's clarifications are sections of its document, each at the anchor of its own number.
  const entry = { id: 'units', code: '01.02', anchor: '01.02', formerAnchors: [], title: 'Units', cost: null }
  const clarification = { id: 'units.revived', code: '01.02.03', anchor: '01.02.03', title: 'Revived' }
  const coreRules = {
    id: 'core-rules',
    slug: 'core-rules',
    title: 'Core Rules',
    provenance: { summaries: { revision: 'summaries' } },
    sections: [
      { id: 'units', slug: 'units-and-models', title: 'Units and Models', entries: [{ ...entry, clarifications: [clarification] }] },
    ],
  }
  const successors = shelfOf({
    id: 'successors',
    name: 'Successors',
    selectionEntries: [{ id: 'scout', name: 'Scout', type: 'unit', costs: points(70) }],
  })

  beforeAll(() => {
    reads.factionsFor.mockResolvedValue({ factions })
    // As the site reads an address: a faction's ID, or the current faction whose name it spells.
    reads.factionFor.mockImplementation(
      async (catalogueId: string) =>
        factions.find((one) => one.id === catalogueId) ?? factions.find((one) => routeSlug(one.displayName) === catalogueId) ?? null,
    )
    reads.catalogueFor.mockImplementation(async (id: string) =>
      id === 'successors' ? successors : loaded.factions.some((one) => one.id === id) ? loaded : null,
    )
    reads.canonicalCatalogue.mockReturnValue({
      ...advertised,
      // The chapter's page, and one two allies print alike, which no address can choose between.
      datasheets: [
        sheet('codex~child', 'squad'),
        sheet('agents', 'relic'),
        sheet('allies', 'relic'),
        named('codex~child', 'kharn-id', 'kh-rn', 'Khârn'),
        named('codex~child', 'kahl-one', 'k-hl-kahl-one', 'Kâhl'),
        named('codex~child', 'kahl-two', 'k-hl-kahl-two', 'Kåhl'),
      ],
      detachments: [host, ...accented],
      ruleDocuments: [coreRules],
    })
  })
  afterAll(() => {
    reads.factionsFor.mockResolvedValue(null)
    reads.factionFor.mockReset()
    reads.canonicalCatalogue.mockReturnValue(advertised)
  })

  const read = async (id: string) => {
    const [record, document] = await Promise.all([referenceRecordFor(id), referenceDocumentFor(id)])
    return [record?.record?.document, document?.document].map((found) => (found ? { id: found.id, url: found.url } : null))
  }

  it.each([
    ['datasheet:chapter:squad', 'datasheet:codex~child:squad', '/factions/chapter/datasheets/squad'],
    ['detachment:chapter:host', 'detachment:codex~child:host', '/factions/chapter/detachments/host'],
    // The successor's address leads to the page its codex prints, as the site's does.
    ['datasheet:successors:squad', 'datasheet:codex~child:squad', '/factions/chapter/datasheets/squad'],
    ['detachment:successors:host', 'detachment:codex~child:host', '/factions/chapter/detachments/host'],
    // VS Data's id of the Detachment, which its rules' and Enhancements' ids begin with.
    ['first-chapter.host', 'detachment:codex~child:host', '/factions/chapter/detachments/host'],
    ['detachment:first-chapter.host', 'detachment:codex~child:host', '/factions/chapter/detachments/host'],
    // A clarification's number, which its rule's page holds as a section.
    ['rule:core-rules:01.02.03', 'rule:core-rules:01.02', '/rules/core-rules/units-and-models#01.02'],
    // The plain spelling of an accented name, whose address holds a dash for the letter.
    ['datasheet:chapter:kharn', 'datasheet:codex~child:kh-rn', '/factions/chapter/datasheets/kh-rn'],
    ['datasheet:codex~child:kharn', 'datasheet:codex~child:kh-rn', '/factions/chapter/datasheets/kh-rn'],
    ['detachment:chapter:delve-host', 'detachment:codex~child:d-lve-host', '/factions/chapter/detachments/d-lve-host'],
  ])('reads %s as the record of the page its address opens', async (asked, id, url) => {
    expect(await read(asked)).toEqual([
      { id, url },
      { id, url },
    ])
  })

  it.each([
    'datasheet:chapter:nobody',
    'detachment:chapter:nothing',
    'datasheet:successors:relic',
    'datasheet:nowhere:squad',
    'first-chapter.nothing',
    'nowhere.host',
    'first-chapter.host.oath',
    'rule:core-rules:01.02.04',
    'datasheet:chapter:kahl',
    'detachment:chapter:void-host',
    'datasheet:chapter:chapter-rhino',
  ])('still refuses %s, which no one page answers', async (asked) => {
    expect(await read(asked)).toEqual([null, null])
  })

  it.each([
    [referenceDatasheetResponse, 'chapter', 'squad', '/factions/chapter/datasheets/squad'],
    [referenceDetachmentResponse, 'chapter', 'host', '/factions/chapter/detachments/host'],
    [referenceDatasheetResponse, 'successors', 'squad', '/factions/chapter/datasheets/squad'],
    [referenceDatasheetResponse, 'chapter', 'kharn', '/factions/chapter/datasheets/kh-rn'],
    [referenceDetachmentResponse, 'chapter', 'delve-host', '/factions/chapter/detachments/d-lve-host'],
  ])('answers the HTTP reference at a faction’s address too', async (respond, catalogueId, slug, url) => {
    const response = await respond(request(), catalogueId, slug)
    expect([response.status, (await response.json()).canonicalUrl]).toEqual([200, url])
  })
})
