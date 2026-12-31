import { expect, it } from 'vitest'
import { catalogueOf, discoverRows } from './discoverRows'

type Feeds = Parameters<typeof discoverRows>[0]
const roster = (catalogueId: string, updatedAt: number) => ({ roster: { id: catalogueId, catalogueId, updatedAt } })
const community = (nextAt: number | null, ...rosters: ReturnType<typeof roster>[]) =>
  ({ data: { pages: [{ rosters, nextCursor: nextAt === null ? null : { at: nextAt } }] } }) as unknown as Feeds['community']
const ranked = (hasNextPage: boolean, catalogueId: string) =>
  ({
    data: { pages: [{ rows: [{ source: 'community', key: `community:${catalogueId}`, at: 1, entry: roster(catalogueId, 1) }] }] },
    isPending: false,
    hasNextPage,
  }) as unknown as Feeds['ranked']
const armies = (feeds: Partial<Feeds>) =>
  discoverRows({ community: null, battles: null, tournament: null, ranked: null, ...feeds }).rows.map(catalogueOf)

it('lists recent rosters behind the trending ones only once every trending page is read', () => {
  const recent = community(null, roster('necrons', 9), roster('orks', 1))
  expect(armies({ ranked: ranked(true, 'orks'), community: recent })).toEqual(['orks'])
  expect(armies({ ranked: ranked(false, 'orks'), community: recent })).toEqual(['orks', 'necrons'])
})

it('holds back a row that another source could still list something newer than', () => {
  const battles = { data: { pages: [{ armies: [], nextCursor: { at: 5 } }] } } as unknown as Feeds['battles']
  expect(armies({ community: community(null, roster('necrons', 9), roster('orks', 1)), battles })).toEqual(['necrons'])
})
