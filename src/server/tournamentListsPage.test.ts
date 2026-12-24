import { expect, it } from 'vitest'
import { tournamentListsPage, tournamentListsSchema } from './tournamentListsPage'
import type { WinningList } from './winningLists'

const faction = (id: string, detachment: string) => ({
  id,
  slug: id,
  name: id,
  displayName: id,
  isDefault: true,
  detachments: [{ id: `${id}-detachment`, name: detachment }],
})
const index = {
  revision: 'rules',
  factions: [faction('orks', 'War Horde'), faction('necrons', 'Awakened Dynasty')],
} as unknown as Parameters<typeof tournamentListsPage>[1]
const lists = Array.from({ length: 60 }, (_, at) => {
  const army = at % 3 ? 'orks' : 'necrons'
  return {
    id: `list-${at}`,
    name: `List ${at}`,
    catalogueId: army,
    detachmentIds: [`${army}-detachment`],
    disposition: null,
    limit: 2000,
    unitCount: 1,
    datasheets: [{ id: `${army}-unit`, name: `${army} unit`, models: [1] }],
    fielded: [{ entryId: `${army}-unit`, models: 1, wargear: {}, enhancements: [], unit: 1 }],
    points: 2000,
    reportedPoints: null,
    problem: null,
    placing: 1 + (at % 2),
    record: '5–0',
    event: { name: 'Open', url: null, date: '2026-12-01', rounds: 5, players: 40, source: '40kstats' },
  } satisfies WinningList
})
const page = (asked: object, held: Parameters<typeof tournamentListsPage>[0] = { lists, checking: false }) =>
  tournamentListsPage(held, index, tournamentListsSchema.parse(asked), Date.parse('2026-12-24'))

it('pages the lists a filter keeps in order, and counts them all with the first page', () => {
  const orks = { faction: { in: ['orks'], out: [] } }
  const first = page(orks)
  const second = page({ ...orks, start: first.next })
  expect(first).toMatchObject({ next: 24, total: 40 })
  expect(second.next).toBeNull()
  expect([...first.lists!, ...second.lists!].map(({ id }) => id)).toEqual(
    lists.filter(({ catalogueId }) => catalogueId === 'orks').map(({ id }) => id),
  )
  // The other faction's lists still count under the faction filter itself, and nowhere else.
  expect(first.tally?.counts).toMatchObject({ faction: { orks: 40, necrons: 20 }, placing: { 1: 20, 2: 20 }, unit: { 'orks-unit': 40 } })
  expect(first.choices).toEqual({ detachments: [['war-horde', 'War Horde']], units: [['orks-unit', 'orks unit', 0]], fielders: [['orks']] })
  expect(second.tally).toBeUndefined()
})

it('sends a list without the units only the filters read', () => {
  const [sent] = page({}).lists!
  expect(sent).not.toHaveProperty('fielded')
  expect(sent).not.toHaveProperty('datasheets')
})

it('shows the lists checked so far without counting them, as a choice would read as having none', () => {
  const checking = page({}, { lists: lists.slice(0, 3), checking: true })
  expect(checking).toMatchObject({ total: 3, checking: true })
  expect(checking.tally).toBeUndefined()
  expect(page({}, { lists: null, checking: true }).lists).toBeNull()
})
