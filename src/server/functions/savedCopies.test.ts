import { beforeEach, expect, it, vi } from 'vitest'
import { openSealedEventRoster } from './sealedEvents'
import { rosterAccess } from './rosters'
import { savedCopies } from './savedCopies'

const mocks = vi.hoisted(() => ({ viewerId: null as string | null }))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({
  rpc: (work: () => unknown) => work(),
  mutationRpc: (work: () => unknown) => work(),
  inTurn: (items: unknown[], work: (item: unknown) => unknown) => items.map(work),
}))
vi.mock('../playerSession', () => ({ currentUserId: async () => mocks.viewerId }))
// Each service answers its owner and refuses anyone else, as the real ones do.
vi.mock('../app', () => ({
  app: () => ({
    factionFor: async () => null,
    // An owner's read asks for the list's version first.
    repository: { headRosterRevision: async () => null },
    service: {
      rosterService: {
        rosterAccess: async (id: string, viewer: string | null) => {
          if (id === 'broken') throw new Error('Not now')
          return viewer === 'owner' ? { roster: { id, catalogueId: 'cat' }, editable: false } : null
        },
      },
      sealedEventService: {
        sealedEventRoster: async (_token: string, userId: string, _eventToken: string, viewer: string | null) =>
          viewer === userId ? { name: 'Sealed list' } : null,
      },
    },
  }),
}))

type Read = { read: string; data: object }
const reads: Read[] = [
  { read: 'rosterAccess', data: { id: 'list' } },
  { read: 'openSealedEventRoster', data: { token: 'event', eventToken: 'round', userId: 'owner' } },
]
const together = async (asked: Read[]) => {
  const ask = savedCopies as unknown as (input: { data: { reads: string } }) => Promise<unknown[]>
  return ask({ data: { reads: JSON.stringify(asked.map(({ read, data }) => [read, data])) } })
}
const alone = async () =>
  Promise.all(
    [rosterAccess, openSealedEventRoster].map(async (read, at) => ({
      answer: await (read as unknown as (input: { data: object }) => Promise<unknown>)({ data: reads[at]!.data }),
    })),
  )

beforeEach(() => {
  mocks.viewerId = null
})

it('answers each read as it is answered alone', async () => {
  mocks.viewerId = 'owner'
  const answers = await together(reads)
  expect(answers).toEqual(await alone())
  expect(answers).toMatchObject([{ answer: { roster: { id: 'list' } } }, { answer: { name: 'Sealed list' } }])
})

it.each(['stranger', null])('gives %s nothing of another player’s lists', async (viewer) => {
  mocks.viewerId = viewer
  expect(await together(reads)).toEqual([{ answer: null }, { answer: null }])
})

it('still answers the reads beside one that fails', async () => {
  mocks.viewerId = 'owner'
  expect(await together([{ read: 'rosterAccess', data: { id: 'broken' } }, reads[1]!])).toEqual([
    { failed: 'Not now' },
    { answer: { name: 'Sealed list' } },
  ])
})
