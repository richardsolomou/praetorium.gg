import { beforeEach, expect, it, vi } from 'vitest'
import { copied } from './copying'
import { openBattle, opponents, publicBattles, rosterAccess } from './sharedReads'

const mocks = vi.hoisted(() => ({
  savedCopies: vi.fn(),
  rosterAccess: vi.fn(),
  openBattle: vi.fn(),
  opponents: vi.fn(),
  publicBattles: vi.fn(),
}))
vi.mock('../../server/functions', () => mocks)

const askedFor = ({ data }: { data: { reads: string } }) => JSON.parse(data.reads) as [string, { id?: string } | null][]

beforeEach(() => {
  vi.resetAllMocks()
  mocks.savedCopies.mockImplementation(async (request: { data: { reads: string } }) =>
    askedFor(request).map(([read, input]) => (input?.id === 'broken' ? { failed: 'Not now' } : { answer: `${read} ${input?.id}` })),
  )
})

const copy = (id: string) => copied('rosterAccess', { id }, () => rosterAccess({ data: { id } }))

it('asks for the offline copy’s reads together and hands each its own answer', async () => {
  expect(await Promise.all([copy('one'), copied('opponents', undefined, () => opponents()), copy('two')])).toEqual([
    'rosterAccess one',
    'opponents undefined',
    'rosterAccess two',
  ])
  expect(mocks.savedCopies).toHaveBeenCalledOnce()
})

it('fails only the read that failed', async () => {
  const results = await Promise.allSettled([copy('one'), copy('broken')])
  expect(results).toEqual([
    { status: 'fulfilled', value: 'rosterAccess one' },
    { status: 'rejected', reason: new Error('Not now') },
  ])
})

it('sends a read a player waits on alone, even while the copy refreshes others', async () => {
  mocks.openBattle.mockResolvedValue('at once')
  const copying = copied('openBattle', { token: 'other' }, () => openBattle({ data: { token: 'other' } }))
  expect(await openBattle({ data: { token: 'open' } })).toBe('at once')
  await copying
  expect(askedFor(mocks.savedCopies.mock.calls[0]![0])).toEqual([['openBattle', { token: 'other' }]])
})

it('lets a filtered feed go at once while the copy refreshes the whole feed', async () => {
  mocks.publicBattles.mockResolvedValue('filtered')
  const copying = copied('publicBattles', undefined, () => publicBattles({ data: { before: null } }))
  expect(await publicBattles({ data: { before: null, filter: { status: 'finished' } } })).toBe('filtered')
  await copying
  expect(askedFor(mocks.savedCopies.mock.calls[0]![0])).toHaveLength(1)
})

it('sends a read too long for a shared address alone', async () => {
  mocks.openBattle.mockResolvedValue('alone')
  const data = { token: 'open', since: { v: 1, parts: 'x'.repeat(4_000) } } as Parameters<typeof openBattle>[0]['data']
  expect(await copied('openBattle', data, () => openBattle({ data }))).toBe('alone')
  expect(mocks.savedCopies).not.toHaveBeenCalled()
})

it('fails every read of a batch whose connection drops, and one whose time runs out', async () => {
  mocks.savedCopies.mockRejectedValueOnce(new Error('Connection lost'))
  expect(await Promise.allSettled([copy('one'), copy('two')])).toMatchObject([{ status: 'rejected' }, { status: 'rejected' }])
  mocks.savedCopies.mockReturnValueOnce(new Promise(() => {}))
  const limit = new AbortController()
  const waiting = copied('rosterAccess', { id: 'slow' }, () => rosterAccess({ data: { id: 'slow' }, signal: limit.signal }))
  setTimeout(() => limit.abort(new Error('Too slow')), 60)
  await expect(waiting).rejects.toThrow('Too slow')
})
