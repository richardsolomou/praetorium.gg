import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as functions from '../../../server/functions'
import { factionQuery, savedRosterPageQuery, savedRosterSummariesQuery } from '../../queries'
import { loadLibrary } from './libraryRouteData'

const roster = (id: string, facts: object = {}) => ({
  id,
  name: id,
  limit: 2000,
  createdAt: 1,
  updatedAt: 1,
  baseRosterId: null,
  catalogueId: 'necrons',
  ...facts,
})
const answers = (rosters: object[]) => {
  vi.spyOn(functions, 'savedRosterSummaries').mockResolvedValue(rosters as never)
  vi.spyOn(functions, 'rosterTags').mockResolvedValue({ tagged: {} })
  vi.spyOn(functions, 'factionIndex').mockResolvedValue({ factions: [{ id: 'necrons' }] } as never)
  vi.spyOn(functions, 'gameReferences').mockResolvedValue({ dispositions: [] } as never)
  return vi
    .spyOn(functions, 'savedRosterPage')
    .mockImplementation((({ data }: { data: { ids: string[] } }) =>
      Promise.resolve(data.ids.map((id) => ({ id, points: 100 })))) as unknown as typeof functions.savedRosterPage)
}
let client: QueryClient
beforeEach(() => {
  client = new QueryClient()
  vi.stubEnv('SSR', true)
})
afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

it('sends the library with the points of the rows its first screen shows, in the kept order', async () => {
  const listed = Array.from({ length: 25 }, (_, at) => roster(`list-${String(at).padStart(2, '0')}`))
  const priced = answers([
    ...listed.toReversed(),
    roster('archived', { name: 'a', archived: true }),
    roster('variant', { name: 'zz', baseRosterId: 'list-00' }),
  ])
  expect(await loadLibrary(client, 'name-asc')).toBe(true)
  expect(client.getQueryData(savedRosterSummariesQuery().queryKey)).toHaveLength(27)
  expect(priced.mock.calls[0]![0].data.ids).toEqual(['list-00', 'variant', ...listed.slice(1, 19).map(({ id }) => id)])
  expect(client.getQueryData(savedRosterPageQuery('list-18').queryKey)).toMatchObject({ points: 100 })
  expect(client.getQueryState(savedRosterPageQuery('list-19').queryKey)).toBeUndefined()
})

it('sends the book of a list the faction index leaves out, which names its army', async () => {
  answers([roster('listed'), roster('kept', { catalogueId: 'old-necrons' })])
  const read = vi.spyOn(functions, 'faction').mockResolvedValue({ id: 'old-necrons', displayName: 'Necrons' } as never)
  expect(await loadLibrary(client, 'updated-desc')).toBe(true)
  expect(client.getQueryData(factionQuery('old-necrons').queryKey)).toMatchObject({ displayName: 'Necrons' })
  expect(read).toHaveBeenCalledTimes(1)
})

it('sends the page without a library that takes too long, and leaves nothing pending in it', async () => {
  vi.useFakeTimers()
  answers([roster('list')])
  vi.mocked(functions.rosterTags).mockReturnValue(new Promise(() => {}) as never)
  const sent = loadLibrary(client, 'updated-desc')
  await vi.advanceTimersByTimeAsync(1_000)
  expect(await sent).toBe(false)
  expect(client.getQueryCache().getAll()).toEqual([])
})

it('leaves a library the server holds nothing of to the browser, whose device may hold a roster still to sync', async () => {
  answers([])
  expect(await loadLibrary(client, 'updated-desc')).toBe(false)
})
