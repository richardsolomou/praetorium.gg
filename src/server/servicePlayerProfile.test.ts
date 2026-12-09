import { expect, it, vi } from 'vitest'
import { battleCard } from './battleCard.fixtures'
import { ALICE, NAMES, log, roster, started } from '../core/battle.fixtures'
import { guestSeatId } from '../core/newBattle'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

it('shows a player’s battles in their profile to an anonymous reader', async () => {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
  }
  const repository = {
    battlesSeatedBy: vi.fn().mockResolvedValue([battleCard(history)]),
    currentStandingsView: vi.fn().mockResolvedValue(null),
    claimStandingsRefresh: vi.fn().mockResolvedValue({ state: 'fresh', standings: '1' }),
    ratingChanges: vi.fn().mockResolvedValue([]),
    profilesByIds: vi.fn().mockResolvedValue(new Map()),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  expect((await service.profileService.playerProfile(ALICE, null)).played).toBe(1)
})

it('shows how far the leaderboard says each profile battle moved each player’s rating', async () => {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
  }
  const repository = {
    battlesSeatedBy: vi.fn().mockResolvedValue([battleCard(history)]),
    currentStandingsView: vi.fn().mockResolvedValue(null),
    claimStandingsRefresh: vi.fn().mockResolvedValue({ state: 'fresh', standings: '1' }),
    ratingChanges: vi.fn().mockResolvedValue([{ token: 'token', changes: { [ALICE]: -12, bob: 12 } }]),
    profilesByIds: vi.fn().mockResolvedValue(new Map()),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  const [battle] = (await service.profileService.playerProfile(ALICE, null)).battles

  expect(battle?.ratingChanges).toEqual({ [ALICE]: -12, bob: 12 })
})

function recordAgainst(opponent: { id: string; name: string }) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: [
      { id: ALICE, name: 'Alice', image: null, side: 0, automated: false },
      { ...opponent, image: null, side: 1, automated: true },
    ],
    log: log(
      [ALICE, roster('Ultramarines')],
      [ALICE, { kind: 'attach-roster', playerId: opponent.id, roster: { name: 'Death Guard', text: '10 Plague Marines' } }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: opponent.id }],
    ),
  }
  const repository = {
    battlesSeatedBy: vi.fn().mockResolvedValue([battleCard(history)]),
    currentStandingsView: vi.fn().mockResolvedValue(null),
    claimStandingsRefresh: vi.fn().mockResolvedValue({ state: 'fresh', standings: '1' }),
    ratingChanges: vi.fn().mockResolvedValue([]),
    profilesByIds: vi.fn().mockResolvedValue(new Map()),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  return service.profileService.playerProfile(ALICE, null)
}

it('counts a battle against a guest in the host’s record', async () => {
  expect((await recordAgainst({ id: guestSeatId('battle', 0), name: 'Alex' })).record.battles).toBe(1)
})

it('leaves a battle against a practice opponent out of the record', async () => {
  expect((await recordAgainst({ id: 'practice', name: 'Practice Opponent' })).record.battles).toBe(0)
})

it('reads a profile battle’s result from its player’s seat, not the reader’s', async () => {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    at: 5,
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
  }
  const repository = {
    battlesInProfile: vi.fn().mockResolvedValue({ battles: [battleCard(history)], nextCursor: null }),
    currentStandingsView: vi.fn().mockResolvedValue(null),
    claimStandingsRefresh: vi.fn().mockResolvedValue({ state: 'fresh', standings: '1' }),
    ratingChanges: vi.fn().mockResolvedValue([]),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  const { battles } = await service.profileService.playerBattles(ALICE, null, { filter: { result: { in: ['lost'], out: [] } } })

  expect(battles.map((battle) => battle.token)).toEqual(['token'])
})

const profileCounts = (nextCursor: { at: number; id: string } | null) => {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    at: 5,
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
  }
  const repository = {
    battlesInProfile: vi.fn().mockResolvedValue({ battles: [battleCard(history)], nextCursor }),
  } as unknown as RepositoryPort
  return new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  ).profileService.playerBattleCounts(ALICE, null, {})
}

it('counts a profile’s battles from its player’s seat, not the reader’s', async () => {
  expect((await profileCounts(null))?.result).toEqual({ lost: 1 })
})

it('gives no counts for a profile with more battles than one count reads', async () => {
  expect(await profileCounts({ at: 0, id: 'older' })).toBeNull()
})
