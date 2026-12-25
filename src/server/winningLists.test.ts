import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import {
  fieldedDatasheets,
  finishedLists,
  importableLists,
  matchingLists,
  refreshWinningLists,
  unitCounts,
  winningListsStore,
  type WinningList,
} from './winningLists'
import { ROSTER_DISCOVERY_PAGE_SIZE } from '../core/rosterDiscovery'
import { tournamentDiscoveryPage } from './tournamentDiscoveryPage'
import { tournamentDiscoverySchema } from '../core/tournamentDiscovery'
import { factionPage } from './listhammerLists.fixtures'
import { vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

// The pauses between requests are real time the tests have no use for.
vi.mock(import('node:timers/promises'), async (original) => ({
  ...(await original()),
  setTimeout: (async () => undefined) as unknown as typeof import('node:timers/promises').setTimeout,
}))

const list = (
  id: string,
  catalogueId: string,
  datasheets: string[],
  {
    detachmentIds = [],
    limit = 2000,
    models = [5],
    problem = null,
  }: { detachmentIds?: string[]; limit?: number; models?: number[]; problem?: WinningList['problem'] } = {},
): WinningList => ({
  id,
  name: '',
  catalogueId,
  detachmentIds,
  disposition: null,
  limit,
  unitCount: datasheets.length,
  datasheets: datasheets.map((datasheet) => ({ id: datasheet, name: datasheet, models })),
  fielded: datasheets.flatMap((datasheet, at) =>
    models.map((count, copy) => ({ entryId: datasheet, models: count, wargear: {}, enhancements: [], unit: at * models.length + copy })),
  ),
  points: 2000,
  reportedPoints: 2000,
  problem,
  record: 'W5 L0 D0',
  event: { name: 'GT', url: null, date: '2026-11-07', rounds: 5, players: 40, source: '40kstats' },
})

it("counts a faction's lists across rules versions and leaves other factions out", () => {
  const lists = [
    list('a', 'mfm-1-7~470a-6daa-9014-12df', ['sammael', 'outriders']),
    list('b', '470a-6daa-9014-12df', ['outriders']),
    list('c', 'a55f-b7b3-6c65-a05f', ['outriders']),
  ]

  expect(unitCounts(lists, '470a-6daa-9014-12df')).toEqual({ lists: 2, units: { sammael: 1, outriders: 2 } })
})

it("counts only a battle size's lists when given one, so a small list is never set beside bigger lists' staples", () => {
  const lists = [list('a', '470a-6daa-9014-12df', ['sammael']), list('b', '470a-6daa-9014-12df', ['outriders'], { limit: 1000 })]

  expect(unitCounts(lists, '470a-6daa-9014-12df', 1000)).toEqual({ lists: 1, units: { outriders: 1 } })
})

it('counts only lists legal today, so a points rise never marks units from lists that can no longer be fielded', () => {
  const lists = [list('a', '470a-6daa-9014-12df', ['sammael']), list('b', '470a-6daa-9014-12df', ['outriders'], { problem: 'over-limit' })]

  expect(unitCounts(lists, '470a-6daa-9014-12df')).toEqual({ lists: 1, units: { sammael: 1 } })
})

it('shows every record in Discover, best first, while counting units in top finishes only', () => {
  const faction = '470a-6daa-9014-12df'
  const winner = list('winner', faction, ['outriders'])
  const beaten = { ...list('beaten', faction, ['sammael']), record: 'W1 L4 D0' }
  const smallEvent = { ...winner, id: 'small-event', event: { ...winner.event, players: 8 } }
  const lists = [beaten, winner, smallEvent]
  const ids = (asked: object) => tournamentDiscoveryPage(lists, new Map(), tournamentDiscoverySchema.parse(asked)).lists.map(({ id }) => id)

  expect(ids({})).toEqual(['small-event', 'winner', 'beaten'])
  expect(ids({ record: { in: ['more-losses'], out: [] } })).toEqual(['beaten'])
  expect(unitCounts(lists, faction)).toEqual({ lists: 1, units: { outriders: 1 } })
})

it('adds the lists only Listhammer has and keeps the existing link for one two sources published', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const event = { name: 'GT', date: new Date().toISOString().slice(0, 10), rounds: 5, player_count: 16 }
  const url = 'https://www.bestcoastpairings.com/event/aB1BPLPfmcjU'
  const text = 'Army (2000 points)\nNecrons\nAwakened Dynasty\nOverlord\n10x Immortals with gauss blasters\nDoomsday Ark'
  await fs.mkdir(path.join(directory, 'lists'))
  await fs.writeFile(path.join(directory, 'lists', `${id}.txt`), text)
  const row = (listId: string, listText: string) => ({
    eventId: 'aB1BPLPfmcjU',
    eventUid: 'a7ed08176ce69032fb',
    eventName: 'GT',
    startDate: event.date,
    numberOfRounds: 5,
    numberOfPlayers: 16,
    listId,
    listText,
    wins: 4,
    losses: 1,
    draws: 0,
  })
  const found = [row('same', text.replaceAll('\n', '\r\n\r\n')), row('new', 'Another player’s Orks, with the same record')]
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const requested = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (requested.pathname.endsWith('/topfour.json'))
      return Response.json([{ ...event, eventId: 'gt', url, players: [{ ranking: 4, record: 'W4 L1 D0', list: id }] }])
    if (requested.host === 'miniheadquarters.com') return new Response('<html></html>')
    if (requested.pathname.startsWith('/factions/')) return new Response(factionPage(found))
    throw new Error(`Unexpected request for ${requested.href}`)
  })
  try {
    await refreshWinningLists(directory)
    const files = await fs.readdir(path.join(directory, 'lists'))
    const { id: _, record: __, event: ___, ...verdict } = list(id, 'x', [])
    const verdicts = Object.fromEntries(files.map((file) => [file.slice(0, -4), verdict]))
    const sources = async (lists: object) => {
      await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists }))
      return (await finishedLists(directory))?.lists.map((entry) => entry.event.source).toSorted()
    }

    expect(files).toHaveLength(3)
    expect(await sources(verdicts)).toEqual(['40kstats', 'listhammer'])
    // The other source's copy stands in when the first no longer imports.
    expect(await sources({ ...verdicts, [id]: null })).toEqual(['listhammer', 'listhammer'])
  } finally {
    fetch.mockRestore()
  }
})

/** One 40k Stats event, no Mini Headquarters events, and what each Listhammer page answers. */
function serveSites(id: string, listhammerPage: () => Response) {
  const pages: string[] = []
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const requested = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (requested.pathname.endsWith('/topfour.json')) {
      const date = new Date().toISOString().slice(0, 10)
      return Response.json([{ eventId: 'gt', name: 'GT', date, players: [{ record: 'W5 L0 D0', list: id }] }])
    }
    if (requested.host === 'miniheadquarters.com') return new Response('<html></html>')
    if (requested.host === 'listhammer.info') {
      pages.push(requested.pathname + requested.search)
      return listhammerPage()
    }
    return new Response('Roster text')
  })
  return { pages, restore: () => fetch.mockRestore() }
}

it('shows what the other sites added when a Listhammer page can’t be read, and still reports it', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'x', [])
  await fs.writeFile(path.join(directory, 'tournament-events.json'), '[]')
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [id]: verdict } }))
  const store = winningListsStore(
    directory,
    () => loadedCatalogue('r'),
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const sites = serveSites(id, () => new Response('<html>Redesigned</html>'))
  try {
    expect(store.lists().lists).toEqual([])
    await expect(store.refresh()).rejects.toThrow('Listhammer')
    await vi.waitFor(() => expect(store.lists().lists?.map((found) => found.id)).toEqual([id]))
  } finally {
    sites.restore()
  }
})

it('publishes the lists for a server to pull, which then leaves Listhammer alone', async () => {
  const remote = new Map<string, Uint8Array>()
  const objects = {
    get: async (key: string) => remote.get(key) ?? null,
    put: async (key: string, value: Uint8Array) => {
      remote.set(key, value)
    },
  }
  const [publisher, server] = await Promise.all(['a', 'b'].map((name) => fs.mkdtemp(path.join(os.tmpdir(), `winning-lists-${name}-`))))
  const today = new Date().toISOString().slice(0, 10)
  const full = Array.from({ length: 25 }, (_, index) => ({
    eventId: 'aB1BPLPfmcjU',
    eventUid: 'a7ed08176ce69032fb',
    eventName: 'GT',
    startDate: today,
    numberOfRounds: 3,
    numberOfPlayers: 16,
    listId: `list-${index}`,
    listText: `Roster ${index}`,
    wins: 3,
    losses: 0,
    draws: 0,
  }))
  const sites = serveSites(
    '79bd96d67c746de718c92002c798f0ce',
    () => new Response(factionPage(full, { detachmentNames: ['Gladius'], dispositionNames: [] })),
  )
  try {
    await refreshWinningLists(publisher!, objects, { publish: true })
    const read = sites.pages.length
    await refreshWinningLists(server!, objects)
    expect(sites.pages.some((page) => page.includes('detachment=Gladius'))).toBe(true)
    expect(sites.pages).toHaveLength(read)
    // The publisher always reads the newest pages, and a server with no copy to pull reads those alone.
    await refreshWinningLists(publisher!, objects, { publish: true })
    expect(sites.pages).toHaveLength(1.5 * read)
    await refreshWinningLists(await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-c-')))
    expect(sites.pages).toHaveLength(2 * read)
    const index = await fs.readFile(path.join(server!, 'tournament-events.json'), 'utf8')
    expect(index).toBe(await fs.readFile(path.join(publisher!, 'tournament-events.json'), 'utf8'))
  } finally {
    sites.restore()
  }
})

it('carries on an import of added lists that a restart cut short', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const [finished, added] = ['79bd96d67c746de718c92002c798f0ce', '0123456789abcdef0123456789abcdef'] as const
  const { id: _, record: __, event: ___, ...verdict } = list(finished, 'x', [])
  const players = [finished, added].map((id) => ({ record: 'W5 L0 D0', list: id }))
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [finished]: verdict } }))
  await fs.writeFile(path.join(directory, 'verdicts-checking.json'), JSON.stringify({ revision: 'r', lists: { [added]: verdict } }))

  await importableLists(directory, 'r')
  expect((await finishedLists(directory))?.lists.map(({ id }) => id).toSorted()).toEqual([added, finished])
})

it('keeps lists no longer legal when asked for them', () => {
  const lists = [list('a', '470a-6daa-9014-12df', []), list('b', '470a-6daa-9014-12df', [], { problem: 'over-limit' })]

  expect(matchingLists(lists, '470a-6daa-9014-12df', { includeNoLongerLegal: true }).map(({ id }) => id)).toEqual(['a', 'b'])
})

it('filters tournament lists before paging and keeps equally dated results past the first page', () => {
  const lists = [
    ...Array.from({ length: ROSTER_DISCOVERY_PAGE_SIZE }, (_, index) => list(`other-${index}`, 'x', ['terminators'])),
    ...Array.from({ length: ROSTER_DISCOVERY_PAGE_SIZE + 1 }, (_, index) =>
      list(`match-${String(index).padStart(2, '0')}`, 'x', ['outriders']),
    ),
  ]
  const filter = { unit: { in: ['outriders'], out: [] } }
  const first = tournamentDiscoveryPage(lists, new Map(), { ...filter, before: null })
  const second = tournamentDiscoveryPage(lists, new Map(), { ...filter, before: first.nextCursor })
  expect([first.lists.length, second.lists.map(({ id }) => id), second.nextCursor]).toEqual([
    ROSTER_DISCOVERY_PAGE_SIZE,
    [`match-${ROSTER_DISCOVERY_PAGE_SIZE}`],
    null,
  ])
})

it("keeps a faction family's lists that took the detachment at the battle size", () => {
  const lists = [
    list('a', 'mfm-1-7~470a-6daa-9014-12df', [], { detachmentIds: ['gladius'] }),
    list('b', '470a-6daa-9014-12df', [], { detachmentIds: ['ironstorm'] }),
    list('c', '470a-6daa-9014-12df', [], { detachmentIds: ['gladius'], limit: 1000 }),
    list('d', 'a55f-b7b3-6c65-a05f', [], { detachmentIds: ['gladius'] }),
  ]

  expect(matchingLists(lists, '470a-6daa-9014-12df', { detachmentId: 'gladius', battleSize: 2000 }).map(({ id }) => id)).toEqual(['a'])
})

it('ranks datasheets by how many lists field them and sizes by how often they are taken', () => {
  const lists = [list('a', 'x', ['outriders', 'sammael'], { models: [3, 6, 6] }), list('b', 'x', ['outriders'], { models: [3] })]

  expect(fieldedDatasheets(lists)).toEqual([
    { entryId: 'outriders', name: 'outriders', lists: 2, models: [3, 6] },
    { entryId: 'sammael', name: 'sammael', lists: 1, models: [6, 3] },
  ])
})

it('shows a list placed at two events once, at the newer one', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const finish = (eventId: string, date: string, record: string) => ({
    eventId,
    name: eventId,
    date,
    players: [{ record, list: id }],
    source: '40kstats',
  })
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'x', [])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([finish('newer', '2026-11-14', 'W1 L4 D0'), finish('older', '2026-11-07', 'W4 L1 D0')]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [id]: verdict } }))

  const imported = await importableLists(directory, 'r')
  expect(imported?.lists.map(({ event }) => event.name)).toEqual(['newer'])
  expect(imported?.topFinishes.map(({ event }) => event.name)).toEqual(['older'])
})

it("reads the last finished import's lists while a newer revision's import is part way through", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'x', [])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'old', lists: { [id]: verdict } }))
  await fs.writeFile(path.join(directory, 'verdicts-checking.json'), JSON.stringify({ revision: 'new', lists: {} }))

  expect((await finishedLists(directory))?.lists.map((found) => found.id)).toEqual([id])
})

const loadedCatalogue = (revision: string): LoadedCatalogue => ({
  revision,
  factions: [],
  detachments: new Map(),
})

it('serves an older verdict shape as a stand-in until the current shape finishes importing', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, fielded: ____, ...legacy } = list(id, 'x', [])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [id]: legacy } }))

  const finished = await finishedLists(directory)
  expect(finished?.current).toBe(false)
  expect(finished?.lists.map((found) => ({ id: found.id, fielded: found.fielded }))).toEqual([{ id, fielded: [] }])

  const store = winningListsStore(
    directory,
    () => loadedCatalogue('r'),
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const initial = store.lists()
  expect(initial.checking).toBe(false)
  expect(initial.lists?.map((found) => found.id)).toEqual([id])

  await vi.waitFor(async () => expect((await finishedLists(directory))?.current).toBe(true))
})

it('serves a cached verdict on a rules version folded since with the current book and datasheets', async () => {
  // Marneus Calgar on the early MFM 1.5 Ultramarines book: edition-migrations.json folds the book into the current one,
  // and retired-ids.json replaces the book and datasheet IDs with the current ones.
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const calgar = 'profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9'
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'legacy-profiles~a603-5039-f08d-e841', [calgar])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [id]: verdict } }))

  const store = winningListsStore(
    directory,
    () => loadedCatalogue('r'),
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const [served] = store.lists().lists ?? []
  expect({
    catalogueId: served?.catalogueId,
    datasheets: served?.datasheets.map((datasheet) => datasheet.id),
    fielded: served?.fielded.map((unit) => unit.entryId),
  }).toEqual({ catalogueId: '4029-9237-e8db-af55', datasheets: ['984d-c25b-86dd-9970'], fielded: ['984d-c25b-86dd-9970'] })
})

it('counts a cached verdict on a frozen book no fold covers towards its current faction, keeping its book', async () => {
  // The Space Marines book of the early MFM 1.5 snapshot: no fold covers it, and retired-ids.json replaces its family.
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'legacy-profiles~e0af-67df-9d63-8fb8', ['captain'])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: 'r', lists: { [id]: verdict } }))

  const store = winningListsStore(
    directory,
    () => loadedCatalogue('r'),
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const [served] = store.lists().lists ?? []
  expect({ book: served?.catalogueId, counts: store.unitCounts('e0af-67df-9d63-8fb7') }).toEqual({
    book: 'legacy-profiles~e0af-67df-9d63-8fb8',
    counts: { lists: 1, units: { captain: 1 } },
  })
})

it('serves verdicts imported under BSData on a catalogue read from VS Data alone, counting them by the same IDs', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const ultramarines = { book: '4029-9237-e8db-af55', calgar: '984d-c25b-86dd-9970' }
  // BSData's Emperor's Champion (Anointed) and Emperor's Champion are both VS Data's Emperor's Champion.
  const blackTemplars = { book: '36d3-36bc-68dd-40ac', anointed: '6026-02a5-3a68-b768' }
  const record = (name: string, faction?: string) => ({ name, data: { formatVersion: 2, ...(faction ? { faction } : {}) } })
  const vsOnly = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        faction: { ultramarines: record('Ultramarines'), 'black-templars': record('Black Templars') },
        unit: {
          'space-marines.marneus-calgar': record('Marneus Calgar', 'space-marines'),
          'black-templars.emperors-champion': record("Emperor's Champion", 'black-templars'),
          // No datasheet stands for it, so it is held under its own ID, which has no frozen name.
          'space-marines.vs-only-unit': record('VS Only Unit', 'space-marines'),
        },
      },
    }),
  )
  const catalogue: LoadedCatalogue = vsOnly
  const verdictOf = (catalogueId: string, datasheets: string[]) => {
    const { id: _, record: __, event: ___, ...verdict } = list('', catalogueId, datasheets)
    return verdict
  }
  const calgarList = '79bd96d67c746de718c92002c798f0ce'
  const championList = '0123456789abcdef0123456789abcdef'
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([
      { eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: calgarList }] },
      { eventId: 'rtt', name: 'rtt', date: '2026-11-07', players: [{ record: 'W4 L1 D0', list: championList }] },
    ]),
  )
  await fs.writeFile(
    path.join(directory, 'verdicts.json'),
    JSON.stringify({
      revision: catalogue.revision,
      lists: {
        // Marneus Calgar on the early MFM 1.5 Ultramarines book, which folds into the current one.
        [calgarList]: verdictOf('legacy-profiles~a603-5039-f08d-e841', ['profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9']),
        [championList]: verdictOf(blackTemplars.book, [blackTemplars.anointed, 'retired-datasheet']),
      },
    }),
  )

  const store = winningListsStore(
    directory,
    () => catalogue,
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const served = store.lists().lists ?? []
  const names = (id: string) => served.find((found) => found.id === id)?.datasheets.map(({ id: entryId, name }) => [entryId, name])
  expect({ calgar: names(calgarList), champion: names(championList) }).toEqual({
    calgar: [[ultramarines.calgar, 'Marneus Calgar']],
    // A name VS Data gives two datasheets, and a datasheet it has no record for, keep the names their verdict stored.
    champion: [
      [blackTemplars.anointed, blackTemplars.anointed],
      ['retired-datasheet', 'retired-datasheet'],
    ],
  })
  // The catalogue's books are VS Data's, under the IDs the served lists are counted and filtered by.
  expect(catalogue.factions.map(({ id }) => id)).toEqual(expect.arrayContaining([ultramarines.book, blackTemplars.book]))
  expect({
    ultramarines: store.unitCounts(ultramarines.book),
    blackTemplars: store.unitCounts(blackTemplars.book),
    discovered: tournamentDiscoveryPage(
      served,
      new Map(),
      tournamentDiscoverySchema.parse({ faction: { in: [ultramarines.book] }, unit: { in: [ultramarines.calgar] }, q: 'Marneus Calgar' }),
    ).lists.map(({ id }) => id),
  }).toEqual({
    ultramarines: { lists: 1, units: { [ultramarines.calgar]: 1 } },
    blackTemplars: { lists: 1, units: { [blackTemplars.anointed]: 1, 'retired-datasheet': 1 } },
    discovered: [calgarList],
  })
})

it('surfaces partial lists already saved in verdicts-checking before importing more', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, ...verdict } = list(id, 'x', [])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts-checking.json'), JSON.stringify({ revision: 'r', lists: { [id]: verdict } }))

  const progress: WinningList[][] = []
  await importableLists(directory, 'r', (found) => progress.push(found.lists))
  expect(progress.map((found) => found.map((entry) => entry.id))).toEqual([[id]])
})

it('counts a list once towards a unit it holds under two entry IDs, and finds it by either', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'winning-lists-'))
  const book = '36d3-36bc-68dd-40ac'
  const champion = { unit: 'black-templars.emperors-champion', entryId: 'ce18-4cb9-c844-c869', anointed: '6026-02a5-3a68-b768' }
  const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
  const catalogue: LoadedCatalogue = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        faction: { 'black-templars': record('Black Templars', { parent: 'space-marines' }) },
        unit: { [champion.unit]: record("Emperor's Champion", { faction: 'black-templars', keywords: ['INFANTRY'], sizes: [1] }) },
        model: { [`${champion.unit}.model`]: record("Emperor's Champion", { unit: champion.unit, min: 1, max: 1, wargear: {} }) },
      },
      factions: [
        {
          id: 'black-templars',
          detachments: [],
          units: [{ id: champion.unit, name: "Emperor's Champion", tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 100 }] }] }],
        },
      ],
    }),
  )
  const id = '79bd96d67c746de718c92002c798f0ce'
  const { id: _, record: __, event: ___, ...verdict } = list(id, book, [champion.anointed, champion.entryId])
  await fs.writeFile(
    path.join(directory, 'tournament-events.json'),
    JSON.stringify([{ eventId: 'gt', name: 'gt', date: '2026-11-14', players: [{ record: 'W5 L0 D0', list: id }] }]),
  )
  await fs.writeFile(path.join(directory, 'verdicts.json'), JSON.stringify({ revision: catalogue.revision, lists: { [id]: verdict } }))
  const store = winningListsStore(
    directory,
    () => catalogue,
    (error) => {
      throw error
    },
  )
  await store.prepare()
  const taking = (entryId: string) => store.unitLists(book, entryId)?.lists.map(({ id: found, models }) => ({ found, models }))
  expect({ counts: store.unitCounts(book), listed: taking(champion.entryId), other: taking(champion.anointed) }).toEqual({
    counts: { lists: 1, units: { [champion.entryId]: 1 } },
    listed: [{ found: id, models: [5, 5] }],
    other: [{ found: id, models: [5, 5] }],
  })
})
