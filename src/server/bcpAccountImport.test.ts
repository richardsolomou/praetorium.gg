import { beforeEach, expect, it, vi } from 'vitest'
import type { RepositoryPort } from './productRepository'

const { externalAccountsByUser, linkExternalAccount, claimImportedBattle, createBattle, bcpUser, bcpBattles, current } = vi.hoisted(() => ({
  externalAccountsByUser: vi.fn(),
  linkExternalAccount: vi.fn(),
  claimImportedBattle: vi.fn(),
  createBattle: vi.fn(),
  bcpUser: vi.fn(),
  bcpBattles: vi.fn(),
  current: {} as { service?: unknown },
}))
vi.mock('./app', () => ({
  app: () => ({
    repository: { externalAccountsByUser, linkExternalAccount },
    catalogue: () => ({ factions: [{ id: 'sm', name: 'Imperium - Space Marines', references: [] }], index: { revision: 'rev' } }),
    catalogueTranslations: () => new Map(),
    service: current.service,
  }),
}))
vi.mock('./bcp', async (original) => ({ ...(await original<typeof import('./bcp')>()), bcpUser, bcpBattles }))

import { BCP_40K } from '../core/bcpBattle'
import { bcpCode } from './bcp'
import { importBcpHistory } from './bcpAccountImport'
import { PraetoriumService } from './service'

current.service = new PraetoriumService(
  { claimImportedBattle, createBattle } as unknown as RepositoryPort,
  () => 0,
  () => 0,
)

const PROFILE = 'https://www.bestcoastpairings.com/user/bcp-me'
const event = { id: 'event1', eventDate: '2026-04-11T09:00:00.000Z', pointsValue: 2000, numberOfRounds: 3, gameSystemId: BCP_40K }
const table = (id: string) => ({
  event,
  pairing: {
    id,
    round: 1,
    isDone: true,
    updated_at: '2026-04-11T15:30:00.000Z',
    player1: { id: 'p1', faction: 'Space Marines', user: { id: 'bcp-me' } },
    player2: { id: 'p2', faction: 'Mystery Legion', user: { id: 'bcp-them' } },
    player1Game: { points: 72 },
    player2Game: { points: 60 },
  },
})
const verified = { id: 'bcp-me', nickname: 'Warboss', bio: `GT regular ${bcpCode('player-1', 'bcp-me')}` }

async function imported(profileUrl?: string) {
  const result = await importBcpHistory('player-1', profileUrl)
  if (result.outcome !== 'imported') throw new Error(result.outcome)
  return { ...result, outcomes: await Promise.all(result.outcomes), counts: await result.counts }
}

beforeEach(() => {
  vi.resetAllMocks()
  externalAccountsByUser.mockResolvedValue([])
  linkExternalAccount.mockResolvedValue(0)
  bcpBattles.mockResolvedValue({ battles: [], truncated: false })
})

it('finds no account a profile link names that BCP does not have', async () => {
  bcpUser.mockResolvedValueOnce(null)
  expect(await importBcpHistory('player-1', PROFILE)).toEqual({ outcome: 'not-found' })
})

it('leaves an account whose bio lacks this player’s code unlinked, and reads none of its games', async () => {
  bcpUser.mockResolvedValueOnce({ ...verified, bio: bcpCode('someone-else', 'bcp-me') })
  const result = await importBcpHistory('player-1', PROFILE)
  expect([result.outcome, linkExternalAccount.mock.calls.length, bcpBattles.mock.calls.length]).toEqual(['unverified', 0, 0])
})

it('links a verified account and imports its games with both scores on this app’s seats', async () => {
  bcpUser.mockResolvedValueOnce(verified)
  bcpBattles.mockResolvedValueOnce({ battles: [table('pairing1')], truncated: true })
  claimImportedBattle.mockResolvedValueOnce('absent')
  createBattle.mockResolvedValueOnce({})
  const result = await imported(PROFILE)
  expect(bcpUser).toHaveBeenCalledWith('bcp-me')
  expect(linkExternalAccount).toHaveBeenCalledWith({ source: 'bcp', playerId: 'bcp-me', userId: 'player-1', name: 'Warboss' })
  expect(result).toMatchObject({ accountName: 'Warboss', truncated: true, counts: { imported: 1 } })
  const [created] = createBattle.mock.calls[0]!
  expect(created).toMatchObject({
    userId: 'player-1',
    guestNames: ['BCP opponent'],
    imported: { source: 'bcp', sourceId: 'pairing1', players: ['bcp-me', 'bcp-them'] },
  })
  expect(created.initialCommands.at(-1)).toEqual({ kind: 'report-result', vp: { 'player-1': 72, [`guest:${created.id}:0`]: 60 } })
})

it('imports again from the linked account without a profile link or the code', async () => {
  externalAccountsByUser.mockResolvedValue([{ source: 'bcp', playerId: 'bcp-me', name: 'Warboss' }])
  bcpUser.mockResolvedValueOnce({ ...verified, bio: null })
  await imported()
  expect([bcpUser.mock.calls[0]![0], bcpBattles.mock.calls[0]![0], linkExternalAccount.mock.calls.length]).toEqual(['bcp-me', 'bcp-me', 0])
})

it('joins the battle an opponent’s import created first, and carries on with the next game', async () => {
  externalAccountsByUser.mockResolvedValue([{ source: 'bcp', playerId: 'bcp-me', name: 'Warboss' }])
  bcpUser.mockResolvedValueOnce(verified)
  bcpBattles.mockResolvedValueOnce({ battles: [table('raced'), table('later')], truncated: false })
  claimImportedBattle.mockResolvedValueOnce('absent').mockResolvedValueOnce('claimed').mockResolvedValueOnce('absent')
  createBattle.mockRejectedValueOnce(new Error('Product create_battle refused: Battle already imported')).mockResolvedValueOnce({})
  const result = await imported()
  expect(result.outcomes).toEqual(['joined', 'imported'])
  expect(claimImportedBattle.mock.calls.map(([claim]) => claim.sourceId)).toEqual(['raced', 'raced', 'later'])
})
