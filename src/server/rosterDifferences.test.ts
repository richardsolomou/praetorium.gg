import { expect, it, vi } from 'vitest'
import { RETIRED_DATASHEET_NAME } from '../shared/retiredDatasheet'
import { UNNAMED_UNIT } from '../shared/variantNames'
import { app } from './app'
import { namedDifferences, variantDifferences } from './rosterDifferences'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))

// A unit no catalogue datasheet stands for, which a list holds by its `vs:` entry.
const reivers = 'space-marines.fixture-reivers'
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: { unit: { [reivers]: { name: 'Fixture Reivers', data: { formatVersion: 2, faction: spaceMarines.faction } } } },
  }),
)
const list = { ...gladiusList, disposition: null, baseRosterId: null }
const compared = (picks: readonly { entryId: string }[]) => {
  const base = { ...list, id: 'base', name: 'Base', picks }
  const variant = { ...list, id: 'variant', name: 'Variant', baseRosterId: 'base', picks: [] }
  return [base, variant]
}

it('names the units a variant adds and removes from VS Data, where the catalogue defines none of them', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => null } as never)
  const base = { ...list, id: 'base', name: 'Base', picks: [{ entryId: intercessorSquad.entryId }] }
  const variant = { ...list, id: 'variant', name: 'Variant', baseRosterId: 'base', picks: [{ entryId: `vs:${reivers}` }] }
  const differences = (await variantDifferences('alice', [base, variant])).get('variant')
  expect(differences).toMatchObject({
    added: [{ name: 'Fixture Reivers', count: 1 }],
    removed: [{ name: 'Intercessor Squad', count: 1 }],
  })
})

it('names a datasheet nothing defines any more as BSData last named it, else as retired, never by its ID', async () => {
  const datasheetNames = new Map([['dead-beef-0001', ['Old Name', 'Fixture Veterans']]])
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => ({ importNames: { datasheetNames } }) } as never)
  const differences = (await variantDifferences('alice', compared([{ entryId: 'dead-beef-0001' }, { entryId: 'dead-beef-0002' }]))).get(
    'variant',
  )
  expect(differences?.removed).toEqual([
    { name: 'Fixture Veterans', count: 1 },
    { name: RETIRED_DATASHEET_NAME, count: 1 },
  ])
})

it('names a unit only as a unit where the list has no catalogue, since that says nothing of whether it is retired', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => null, rulesFor: async () => null } as never)
  const differences = (await variantDifferences('alice', compared([{ entryId: intercessorSquad.entryId }]))).get('variant')
  expect(differences?.removed).toEqual([{ name: UNNAMED_UNIT, count: 1 }])
})

it('names a datasheet by VS Data where it names that one alone, else as BSData last named each one sharing its name', async () => {
  // Two datasheets read as the fixture's one Intercessor Squad; another reads as the Reivers alone, whatever BSData called it.
  const units = { ...loaded.vsRoster!.units, 'dead-beef-0003': intercessorSquad.unit, 'dead-beef-0004': reivers }
  const datasheetNames = new Map([
    [intercessorSquad.entryId, ['Intercessor Squad']],
    ['dead-beef-0003', ['Old Name', 'Fixture Assault Intercessors']],
    ['dead-beef-0004', ['Old Reivers']],
  ])
  const shared = { ...loaded, vsRoster: { ...loaded.vsRoster!, units } }
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => shared, rulesFor: async () => ({ importNames: { datasheetNames } }) } as never)
  const picks = [{ entryId: intercessorSquad.entryId }, { entryId: 'dead-beef-0003' }, { entryId: 'dead-beef-0004' }]
  const differences = (await variantDifferences('alice', compared(picks))).get('variant')
  expect(differences?.removed.map(({ name }) => name).sort()).toEqual([
    'Fixture Assault Intercessors',
    'Fixture Reivers',
    'Intercessor Squad',
  ])
})

it("names a detachment a list left behind with its faction from that faction, which the list being edited can't name", async () => {
  const necrons = 'fixture-necrons-book'
  const detachments: Record<string, { id: string; name: string }[]> = {
    [spaceMarines.catalogueId]: [{ id: list.detachmentIds[0], name: 'Gladius Task Force' }],
    [necrons]: [{ id: 'fixture-awakened-dynasty', name: 'Awakened Dynasty' }],
  }
  vi.mocked(app).mockReturnValue({
    catalogueFor: async () => loaded,
    rulesFor: async () => null,
    factionFor: async (catalogueId: string) => ({ detachments: detachments[catalogueId] ?? [] }),
  } as never)
  const after = { ...list, id: 'after', name: 'After', catalogueId: necrons, detachmentIds: ['fixture-awakened-dynasty'], picks: [] }
  const differences = await namedDifferences({ ...list, id: 'before', name: 'Before', picks: [] }, after)
  expect(differences.detachmentNames).toEqual({
    [list.detachmentIds[0]]: 'Gladius Task Force',
    'fixture-awakened-dynasty': 'Awakened Dynasty',
  })
})
