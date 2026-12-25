import { expect, it } from 'vitest'
import { type TournamentList, tournamentListsPage } from './tournamentListsPage'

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
    datasheets: [{ id: `${army}-unit`, name: `${army} unit` }],
    points: 2000,
    reportedPoints: null,
    problem: null,
    record: `W5 L${at % 2} D0`,
    event: { name: 'Open', url: null, date: '2026-12-01', rounds: 5, players: 40, source: '40kstats' },
  } satisfies TournamentList
})
const page = (asked: object, held: Parameters<typeof tournamentListsPage>[0] = { lists, checking: false }) =>
  tournamentListsPage(held, index, { after: null, ...asked }, Date.parse('2026-12-24'))

it('pages the lists a filter keeps in order, and counts them all with the first page', () => {
  const orks = { faction: { in: ['orks'], out: [] } }
  const first = page(orks)
  const second = page({ ...orks, after: first.next })
  expect(first).toMatchObject({ next: first.lists!.at(-1)!.id, total: 40 })
  expect(second.next).toBeNull()
  expect([...first.lists!, ...second.lists!].map(({ id }) => id)).toEqual(
    lists.filter(({ catalogueId }) => catalogueId === 'orks').map(({ id }) => id),
  )
  // The other faction's lists still count under the faction filter itself, and nowhere else.
  expect(first.tally?.counts).toMatchObject({
    faction: { orks: 40, necrons: 20 },
    record: { undefeated: 20, 'one-loss': 20 },
    unit: { 'orks-unit': 40 },
  })
  expect(first.choices).toEqual({
    detachments: [['war-horde', 'War Horde', ['orks']]],
    units: [['orks-unit', 'orks unit', ['orks']]],
  })
  expect(second.tally).toBeUndefined()
})

it('narrows the lists and every count by the search and the period', () => {
  expect(page({ q: 'AWAKENED' })).toMatchObject({ total: 20, tally: { counts: { faction: { necrons: 20 } }, totals: { faction: 20 } } })
  expect(page({ q: 'orks unit', period: '30d' }).total).toBe(40)
  expect(page({ to: '2026-11-30' })).toMatchObject({ total: 0, tally: { counts: { faction: {} } } })
  expect(page({ from: '2026-12-01', to: '2026-12-01' }).total).toBe(60)
})

it('counts a Detachment among the lists of its own factions, and beside one chosen unit counts the lists that take both', () => {
  const plain = page({})
  expect(plain.tally?.offering).toEqual({ 'war-horde': 40, 'awakened-dynasty': 20 })
  expect(plain.lines).toBeUndefined()
  const unit = page({ unit: { in: ['orks-unit'], out: [] } })
  expect(unit.tally?.counts.unit).toEqual({ 'orks-unit': 40, 'necrons-unit': 20 })
  expect(unit.lines?.counts.unit).toEqual({ 'orks-unit': 40 })
})

it('starts over where an import dropped the list a page starts after, so none is skipped', () => {
  const { next } = page({})
  const left = lists.filter(({ id }) => id !== next)
  expect(page({ after: next }, { lists: left, checking: false }).lists!.map(({ id }) => id)).toEqual(left.slice(0, 24).map(({ id }) => id))
})

it('sends a list without the units only the filters read', () => {
  // The server's own lists hold their units' loadouts too.
  const held = lists.map((list) => ({ ...list, fielded: [{ entryId: 'boyz' }] }))
  const [sent] = page({}, { lists: held, checking: false }).lists!
  expect(sent).not.toHaveProperty('fielded')
  expect(sent).not.toHaveProperty('datasheets')
})

it('shows the lists checked so far without counting them, as a choice would read as having none', () => {
  const checking = page({}, { lists: lists.slice(0, 3), checking: true })
  expect(checking).toMatchObject({ total: 3, checking: true })
  expect(checking.tally).toBeUndefined()
  expect(page({}, { lists: null, checking: true }).lists).toBeNull()
})
