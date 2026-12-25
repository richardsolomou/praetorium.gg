import { expect, it, vi } from 'vitest'
import { battleCard } from './battleCard.fixtures'
import { ALICE, NAMES, log, roster, started } from '../core/battle.fixtures'
import { guestSeatId } from '../core/newBattle'
import type { RepositoryPort } from './productRepository'
import type { FeedPage } from './services/battleFeedService'
import type { BattleFilter } from '../core/battleFilter'
import { PraetoriumService } from './service'

/** A battle Alice conceded to Bob. */
const conceded = battleCard({
  battle: { id: 'battle', token: 'token', createdAt: 0 },
  players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
  log: log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
})

/** A profile service over a repository answering these reads. */
const profileOver = (reads: object) =>
  new PraetoriumService(
    {
      currentStandingsView: vi.fn().mockResolvedValue(null),
      claimStandingsRefresh: vi.fn().mockResolvedValue({ state: 'fresh', standings: '1' }),
      ratingChanges: vi.fn().mockResolvedValue([]),
      profilesByIds: vi.fn().mockResolvedValue(new Map()),
      ...reads,
    } as unknown as RepositoryPort,
    () => 10,
    () => 0,
  ).profileService

/** Alice's profile, read signed out, holding only `card`. */
const profileWith = (card: ReturnType<typeof battleCard>, reads: object = {}) =>
  profileOver({ battlesSeatedBy: vi.fn().mockResolvedValue([card]), ...reads }).playerProfile(ALICE, null)

it('shows a player’s battles in their profile to an anonymous reader', async () => {
  expect((await profileWith(conceded)).played).toBe(1)
})

it('shows how far the leaderboard says each profile battle moved each player’s rating', async () => {
  const changes = { [ALICE]: -12, bob: 12 }
  const { battles } = await profileWith(conceded, { ratingChanges: vi.fn().mockResolvedValue([{ token: 'token', changes }]) })
  expect(battles[0]?.ratingChanges).toEqual(changes)
})

function recordAgainst(opponent: { id: string; name: string }) {
  const card = battleCard({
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
  })
  return profileWith(card)
}

it('counts a battle against a guest in the host’s record', async () => {
  expect((await recordAgainst({ id: guestSeatId('battle', 0), name: 'Alex' })).record.battles).toBe(1)
})

it('leaves a battle against a practice opponent out of the record', async () => {
  expect((await recordAgainst({ id: 'practice', name: 'Practice Opponent' })).record.battles).toBe(0)
})

it('reads a profile battle’s result from its player’s seat, not the reader’s', async () => {
  const profile = profileOver({ battlesInProfile: vi.fn().mockResolvedValue({ battles: [{ ...conceded, at: 5 }], nextCursor: null }) })
  const { battles } = await profile.playerBattles(ALICE, null, { filter: { result: { in: ['lost'], out: [] } } })

  expect(battles.map((battle) => battle.token)).toEqual(['token'])
})

const DAY = 86_400_000
const range = (count: number, first: number) => Array.from({ length: count }, (_, index) => first + index)

/** Counts over a profile feed of a battle Alice conceded at each of `ats`, paged newest first as the repository pages it. */
const profileCounts = (ats: readonly number[], filter: BattleFilter = {}) => {
  const cards = ats
    .toSorted((a, b) => b - a)
    .map((at, index) => ({ ...conceded, battle: { ...conceded.battle, id: `battle-${index}`, token: `token-${index}` }, at }))
  return profileOver({
    battlesInProfile: vi.fn(async (_userId: string, _viewerId: string | null, read: FeedPage) => {
      const older = cards.filter(
        ({ at, battle }) => !read.before || at < read.before.at || (at === read.before.at && battle.id < read.before.id),
      )
      const page = older.slice(0, read.limit)
      return { battles: page, nextCursor: older.length > page.length ? { at: page.at(-1)!.at, id: page.at(-1)!.battle.id } : null }
    }),
  }).playerBattleCounts(ALICE, null, filter)
}

it('counts a profile’s battles from its player’s seat, not the reader’s', async () => {
  expect((await profileCounts([5]))?.result).toEqual({ lost: 1 })
})

it('counts every battle of a profile up to 2,000, and gives no counts past that', async () => {
  expect((await profileCounts(range(2_000, 1)))?.result).toEqual({ lost: 2_000 })
  expect(await profileCounts(range(2_001, 1))).toBeNull()
})

it('counts a period’s battles however many the profile holds before and after it', async () => {
  const counts = await profileCounts([...range(2_000, 4 * DAY), ...range(3, 2 * DAY), ...range(2_000, 0)], {
    from: '1970-01-02',
    to: '1970-01-03',
  })

  expect(counts?.result).toEqual({ lost: 3 })
})
