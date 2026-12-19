import { expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import { ALICE, log } from '../core/battle.fixtures'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

const draft: Command = {
  kind: 'configure-battle',
  limit: null,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  clockLimitMinutes: null,
  teamBattle: true,
  playerCount: 3,
  places: [2, 1],
}

/**
 * Plays every side of a 2v1 draft its creator sits in alone, with `automated` accounts free to seat, and says who was
 * seated where and whether it was refused.
 */
async function seatedBy(automated: string[], places?: number) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: [{ id: ALICE, name: 'Alice', side: 0, automated: false }],
    log: log([ALICE, draft]),
  }
  const seatBattlePlayer = vi.fn().mockResolvedValue('joined')
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
    practiceOpponentIds: vi.fn().mockResolvedValue(automated),
    seatBattlePlayer,
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  const refusal = await service.playBothSides('token', ALICE, places).then(
    () => null,
    (error: Response) => error.status,
  )
  return { refusal, seated: seatBattlePlayer.mock.calls.map(([seat]) => [seat.userId, seat.side]) }
}

it('fills the ally place beside its creator as well as the place across the table', async () => {
  expect(await seatedBy(['first', 'second'])).toEqual({
    refusal: null,
    seated: [
      ['first', 0],
      ['second', 1],
    ],
  })
})

it('refuses when there are too few accounts to fill every place', async () => {
  expect((await seatedBy(['first'])).refusal).toBe(409)
})

it('seats nobody when a quick start checked one place and an ally place was added since', async () => {
  expect(await seatedBy(['first', 'second'], 1)).toEqual({ refusal: 409, seated: [] })
})
