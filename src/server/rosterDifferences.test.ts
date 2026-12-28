import { expect, it, vi } from 'vitest'
import { RETIRED_DATASHEET_NAME } from '../shared/pricing'
import { UNNAMED_UNIT } from '../shared/variantNames'
import type { RosterPick, VsPick } from '../core/roster'
import { app } from './app'
import { madeFromDifferences, namedDifferences } from './rosterDifferences'
import { servedRoster } from './savedPicks'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))
// As stored, unless a test serves a translation.
vi.mock('./savedPicks', () => ({ servedRoster: vi.fn(<T>(roster: T) => roster) }))

// A unit no catalogue datasheet stands for, which a list holds by its `vs:` entry.
const reivers = 'space-marines.fixture-reivers'
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: { unit: { [reivers]: { name: 'Fixture Reivers', data: { formatVersion: 2, faction: spaceMarines.faction } } } },
  }),
)
const list = { ...gladiusList, disposition: null }
/** What emptying a list of `picks` took out of it. */
const emptied = (picks: readonly { entryId: string }[]) =>
  namedDifferences({ ...list, id: 'before', name: 'Before', picks }, { ...list, id: 'after', name: 'After', picks: [] })

it('names the units a version adds and removes from VS Data, where the catalogue defines none of them', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => null } as never)
  const before = { ...list, id: 'before', name: 'Before', picks: [{ entryId: intercessorSquad.entryId }] }
  const after = { ...list, id: 'after', name: 'After', picks: [{ entryId: `vs:${reivers}` }] }
  const differences = await namedDifferences(before, after)
  expect(differences).toMatchObject({
    added: [{ name: 'Fixture Reivers', count: 1 }],
    removed: [{ name: 'Intercessor Squad', count: 1 }],
  })
})

it('names a datasheet nothing defines any more as BSData last named it, else as retired, never by its ID', async () => {
  const datasheetNames = new Map([['dead-beef-0001', ['Old Name', 'Fixture Veterans']]])
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded, rulesFor: async () => ({ importNames: { datasheetNames } }) } as never)
  const differences = await emptied([{ entryId: 'dead-beef-0001' }, { entryId: 'dead-beef-0002' }])
  expect(differences.removed).toEqual([
    { name: 'Fixture Veterans', count: 1 },
    { name: RETIRED_DATASHEET_NAME, count: 1 },
  ])
})

it('names a unit only as a unit where the list has no catalogue, since that says nothing of whether it is retired', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => null, rulesFor: async () => null } as never)
  const differences = await emptied([{ entryId: intercessorSquad.entryId }])
  expect(differences.removed).toEqual([{ name: UNNAMED_UNIT, count: 1 }])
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
  const differences = await emptied(picks)
  expect(differences.removed.map(({ name }) => name).sort()).toEqual([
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

it('compares each list with the one it was made from when the player can read that one, else with nothing', async () => {
  const squad = [{ entryId: intercessorSquad.entryId }]
  const held = [
    { ...list, id: 'base', name: 'Base', picks: [], copiedFromRosterId: null },
    { ...list, id: 'copy', name: 'Copy', picks: squad, copiedFromRosterId: 'base' },
    { ...list, id: 'unlisted', name: 'Unlisted', picks: squad, copiedFromRosterId: null },
    { ...list, id: 'from-unlisted', name: 'From unlisted', picks: [], copiedFromRosterId: 'unlisted' },
    { ...list, id: 'from-theirs', name: 'From theirs', picks: squad, copiedFromRosterId: 'theirs' },
  ]
  // Only the player's own lists come back, so another player's or a deleted one is never read.
  const savedRostersByIds = vi.fn(async (_userId: string, ids: string[]) => held.filter((roster) => ids.includes(roster.id)))
  vi.mocked(app).mockReturnValue({
    catalogueFor: async () => loaded,
    rulesFor: async () => null,
    factionFor: async () => null,
    service: { rosterService: { savedRostersByIds } },
  } as never)
  const differences = await madeFromDifferences('player', ['base', 'copy', 'from-unlisted', 'from-theirs'])
  expect(differences.map(({ id, differences: found }) => [id, found?.baseId ?? null, found?.added.length ?? null])).toEqual([
    ['base', null, null],
    ['copy', 'base', 1],
    ['from-unlisted', 'unlisted', 0],
    ['from-theirs', null, null],
  ])
  expect(savedRostersByIds.mock.calls.map(([, ids]) => ids)).toEqual([
    ['base', 'copy', 'from-unlisted', 'from-theirs'],
    ['unlisted', 'theirs'],
  ])
})

it('reads a copy and the list it was made from alike where one holds as its own the translation the other is served', async () => {
  const translated: VsPick = { models: { 'squad.sergeant': 1, 'squad.trooper': 4 }, options: {} }
  const resized: VsPick = { models: { 'squad.sergeant': 1, 'squad.trooper': 9 }, options: {} }
  const unit = { entryId: intercessorSquad.entryId }
  const held = [
    // Saved before a rules version, so its owner is served the translation, which a copy keeps as its own.
    { ...list, id: 'base', name: 'Base', updatedAt: 1, picks: [unit], copiedFromRosterId: null },
    { ...list, id: 'copy', name: 'Copy', updatedAt: 2, picks: [{ ...unit, vs: translated }], copiedFromRosterId: 'base' },
    { ...list, id: 'resized', name: 'Resized', updatedAt: 2, picks: [{ ...unit, vs: resized }], copiedFromRosterId: 'base' },
    // Saved since, so it holds the translation, while a copy made before it was saved is still served it.
    { ...list, id: 'edited', name: 'Edited', updatedAt: 3, picks: [{ ...unit, vs: translated }], copiedFromRosterId: null },
    { ...list, id: 'old-copy', name: 'Old copy', updatedAt: 1, picks: [unit], copiedFromRosterId: 'edited' },
  ]
  vi.mocked(servedRoster).mockImplementation(<T>(roster: T) => {
    const { picks } = roster as { picks: RosterPick[] }
    return { ...roster, picks: picks.map((pick) => (pick.vs ? pick : { ...pick, translatedVs: translated })) }
  })
  vi.mocked(app).mockReturnValue({
    catalogueFor: async () => loaded,
    rulesFor: async () => null,
    factionFor: async () => null,
    service: { rosterService: { savedRostersByIds: async (_userId: string, ids: string[]) => held.filter(({ id }) => ids.includes(id)) } },
  } as never)
  // Only the copies are asked for, so each list they were made from is read in the second batch.
  const differences = await madeFromDifferences('player', ['copy', 'resized', 'old-copy'])
  expect(differences.map(({ id, differences: found }) => [id, found?.baseId ?? null, found?.changed?.length ?? null])).toEqual([
    ['copy', 'base', 0],
    ['resized', 'base', 1],
    ['old-copy', 'edited', 0],
  ])
})

it('reads a list and the one it was made from alike when translations finish loading while the second is read', async () => {
  const translated: VsPick = { models: { 'squad.sergeant': 1, 'squad.trooper': 4 }, options: {} }
  const unit = { entryId: intercessorSquad.entryId }
  // Both saved before a rules version, so neither holds a translation.
  const held = [
    { ...list, id: 'root', name: 'Root', updatedAt: 1, picks: [unit], copiedFromRosterId: null },
    { ...list, id: 'variant', name: 'Variant', updatedAt: 1, picks: [unit], copiedFromRosterId: 'root' },
  ]
  let reads = 0
  vi.mocked(servedRoster).mockImplementation(<T>(roster: T) => {
    const { picks } = roster as { picks: RosterPick[] }
    // None served until the second read starts, as when the set lands mid-request.
    return reads < 2 ? roster : { ...roster, picks: picks.map((pick) => ({ ...pick, translatedVs: translated })) }
  })
  vi.mocked(app).mockReturnValue({
    catalogueFor: async () => loaded,
    rulesFor: async () => null,
    factionFor: async () => null,
    service: {
      rosterService: {
        savedRostersByIds: async (_userId: string, ids: string[]) => {
          reads += 1
          return held.filter(({ id }) => ids.includes(id))
        },
      },
    },
  } as never)
  const [variant] = await madeFromDifferences('player', ['variant'])
  expect(variant?.differences).toMatchObject({ baseId: 'root', changed: [] })
})
