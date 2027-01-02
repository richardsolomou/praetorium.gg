import { leagueComplete, leagueDraw, leagueFixtureOverdue, leagueFixtureStatus, leagueWinners } from '../../core/groupLeague'
import {
  eliminationComplete,
  eliminationFixtureWaits,
  eliminationTable,
  eliminationWinners,
  standingPicks,
} from '../../core/leagueElimination'
import { byId } from '../../core/collections'
import { hiddenFromViewer } from '../../core/group'
import { groupSummary } from '../../core/groupSummary'
import type { BattleFilter, BattleOrder } from '../../core/battleFilter'
import { leagueStandings, type LeagueMatch } from '../../core/leagueStandings'
import { battleOutcome, overallRatings, ranked, sideScore, type StandingBattle } from '../../core/standings'
import type { BattlesCursor } from '../../contracts/battles'
import type { BattleMissionRules } from '../../shared/rules'
import { battleSummary, type BattleFaction } from '../../shared/battleSummary'
import type { BattleCard, RepositoryPort } from '../productRepository'
import type { BattleFeedService, FeedPage } from './battleFeedService'
import { isSeated } from './battleHistory'
import type { GroupService } from './groupService'

const STANDINGS_PAGE = 500
/** Past this many pages, newest first, a group's table rates only those. */
const STANDINGS_PAGES = 20
/** Across every group, about 5 KB a battle; the group read longest ago is let go first. */
const GROUP_BATTLES_HELD = STANDINGS_PAGES * STANDINGS_PAGE
const GROUP_RECENT_BATTLES = 6

type HeldBattles = { battles: BattleCard[]; partial: boolean }

type VisibleGroup = NonNullable<Awaited<ReturnType<GroupService['groupWithLeague']>>>

const activePlayerIds = (league: { players: readonly { userId: string; withdrawn: boolean }[] }) =>
  new Set(league.players.filter((player) => !player.withdrawn).map((player) => player.userId))

/** Friends read a table by who has won more, so the rating only settles players level on that. */
const byRecord = (one: { won: number; lost: number }, other: { won: number; lost: number }) =>
  other.won - other.lost - (one.won - one.lost) || other.won - one.won

export class GroupResultsService {
  private readonly groupBattlesHeld = new Map<string, { revision: string; size: number; read: Promise<HeldBattles> }>()
  private readonly tallies = new WeakMap<HeldBattles, ReturnType<typeof tallyOf>>()

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly groupService: GroupService,
    private readonly battleFeedService: BattleFeedService,
  ) {}

  /**
   * Counts every battle tagged for the group but lists its current members only, so someone who leaves drops off and comes back
   * with their record if they rejoin.
   */
  async groupStandings(
    token: string,
    viewerId: string | null,
    factions: readonly BattleFaction[] = [],
    rules: BattleMissionRules | null = null,
  ) {
    const found = await this.visibleGroup(token, viewerId)
    return found && this.standingsOf(found, viewerId, factions, rules)
  }

  /** A league game already started is on the reader's battle list, so only their next unstarted one is given. */
  async homeGroups(tokens: readonly string[], viewerId: string, factions: readonly BattleFaction[] = []) {
    const now = this.clock()
    const read = async (token: string) => {
      const found = await this.visibleGroup(token, viewerId)
      if (!found) return null
      const { group, league } = found
      const { table, recent, active } = await this.standingsOf(found, viewerId, factions)
      const place = table.rows.findIndex((row) => row.id === viewerId)
      const playing = league ? activePlayerIds(league) : new Set<string>()
      const next = league?.publishedAt
        ? league.fixtures
            .filter((fixture) => (fixture.aId === viewerId || fixture.bId === viewerId) && fixture.battleToken === null)
            .filter((fixture) => leagueFixtureStatus({ ...fixture, battle: null }, (userId) => playing.has(userId)) === 'open')
            .toSorted((one, other) => one.round - other.round)[0]
        : undefined
      const opponentId = next ? (next.aId === viewerId ? next.bId : next.aId) : null
      const deadline = next ? (league?.deadlines[next.round - 1] ?? null) : null
      return {
        token,
        members: group.members
          .filter((member) => member.status === 'accepted')
          .map(({ userId, name, image, colour }) => ({ id: userId, name, image, colour })),
        latest: recent[0] ?? null,
        active: active[0] ?? null,
        place: place === -1 ? null : { place: place + 1, of: table.rows.length },
        fixture: next
          ? {
              round: next.round,
              opponent: group.members.find((member) => member.userId === opponentId)?.name ?? 'A former member',
              deadline,
              overdue: leagueFixtureOverdue('open', deadline, now),
            }
          : null,
      }
    }
    return (await Promise.all(tokens.map(read))).filter((entry) => entry !== null)
  }

  private async visibleGroup(token: string, viewerId: string | null) {
    const found = await this.groupService.groupWithLeague(token, viewerId)
    return found && !hiddenFromViewer(found.group, viewerId) ? found : null
  }

  private async standingsOf(
    { id, group, battlesRevision }: VisibleGroup,
    viewerId: string | null,
    factions: readonly BattleFaction[],
    rules: BattleMissionRules | null = null,
  ) {
    const [held, exclude] = await Promise.all([this.heldGroupBattles(group.token, battlesRevision), this.repository.practiceOpponentIds()])
    const { counted, gameOf, ratings, summaryAt, finished, playing } = this.tally(held, { ...group, id }, exclude, factions)
    const now = this.clock()
    const members = new Map(acceptedMembers(group).map((member) => [member.userId, member]))
    const rows = ranked(
      ratings.flatMap(({ skill, row }) => {
        const member = members.get(row.id)
        return member ? [{ skill, row: { ...row, name: member.name, image: member.image, colour: member.colour } }] : []
      }),
      now,
    ).toSorted(byRecord)
    const recent = counted.filter(({ digest }) => digest.status === 'finished').slice(0, GROUP_RECENT_BATTLES)
    const active = viewerId
      ? counted.filter(({ digest, players }) => digest.status !== 'finished' && players.some((player) => player.id === viewerId))
      : []
    const shown = this.battleFeedService.battleSummaries(await this.named([...recent, ...active]), viewerId, rules, factions)
    return {
      table: { faction: null, players: rows.length, rows },
      finished,
      summary: summaryAt(now),
      recent: shown.slice(0, recent.length),
      active: shown.slice(recent.length),
      games: Object.fromEntries(
        shown.flatMap((battle) => {
          const game = gameOf.get(battle.token)
          return game ? [[battle.token, game]] : []
        }),
      ),
      playing,
      partial: held.partial,
    }
  }

  /** Counted once for each change to the group's battles, members or games, and the armies' names. */
  private tally(
    held: HeldBattles,
    group: VisibleGroup['group'] & { id: string },
    exclude: readonly string[],
    factions: readonly BattleFaction[],
  ) {
    const key = tallyKey(group, exclude)
    const known = this.tallies.get(held)
    if (known?.key === key && known.factions === factions) return known
    const tally = tallyOf(key, held, group, exclude, factions)
    this.tallies.set(held, tally)
    return tally
  }

  /** Read again only once `revision` has moved, so its seats' names are as old as that; `named` names them afresh. */
  private async heldGroupBattles(token: string, revision: string) {
    let held = this.groupBattlesHeld.get(token)
    this.groupBattlesHeld.delete(token)
    if (held?.revision !== revision) {
      const entry = { revision, size: 0, read: this.readGroupBattles(token) }
      entry.read.then(
        ({ battles }) => (entry.size = battles.length),
        () => this.groupBattlesHeld.get(token) === entry && this.groupBattlesHeld.delete(token),
      )
      held = entry
    }
    // Reinserted last, so the first key is always the group read longest ago.
    this.groupBattlesHeld.set(token, held)
    const read = await held.read
    let size = 0
    for (const entry of this.groupBattlesHeld.values()) size += entry.size
    for (const [oldest, entry] of this.groupBattlesHeld) {
      if (size <= GROUP_BATTLES_HELD) break
      size -= entry.size
      this.groupBattlesHeld.delete(oldest)
    }
    return read
  }

  private async named(battles: readonly BattleCard[]): Promise<BattleCard[]> {
    const profiles = await this.repository.profilesByIds(battles.flatMap((battle) => battle.players.map((player) => player.id)))
    return battles.map((battle) => ({
      ...battle,
      players: battle.players.map((player) => {
        const profile = profiles.get(player.id)
        return profile ? { ...player, name: profile.name, image: profile.image, colour: profile.colour } : player
      }),
    }))
  }

  private async readGroupBattles(token: string): Promise<HeldBattles> {
    const battles: BattleCard[] = []
    let before: BattlesCursor | undefined
    for (let page = 0; page < STANDINGS_PAGES; page++) {
      const { battles: found, nextCursor } = await this.repository.battlesByGroup(token, {
        limit: STANDINGS_PAGE,
        before,
      })
      battles.push(...found)
      before = nextCursor ?? undefined
      if (!before) break
    }
    return { battles, partial: before !== undefined }
  }

  async groupBattles(
    token: string,
    viewerId: string | null,
    page: { before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions: readonly BattleFaction[] = [],
    rules: BattleMissionRules | null = null,
  ) {
    const visible = await this.visibleGroup(token, viewerId)
    if (!visible) return { battles: [], nextCursor: null, games: {} }
    const gameOf = new Map<string, string>()
    const found = await this.battleFeedService.filteredFeed(await this.groupFeed(visible, gameOf), page, viewerId, rules, factions)
    return {
      ...found,
      games: Object.fromEntries(
        found.battles.flatMap((battle) => (gameOf.has(battle.token) ? [[battle.token, gameOf.get(battle.token)!]] : [])),
      ),
    }
  }

  /** Null to a reader the group hides its battles from, or past one count's walk. */
  async groupBattleCounts(token: string, viewerId: string | null, filter: BattleFilter, factions: readonly BattleFaction[] = []) {
    const visible = await this.visibleGroup(token, viewerId)
    if (!visible) return null
    return this.battleFeedService.feedCounts(await this.groupFeed(visible, new Map()), filter, viewerId, null, factions)
  }

  /** From the group's held battles, unless it has more than are held. */
  private async groupFeed({ id, group, battlesRevision }: VisibleGroup, gameOf: Map<string, string>) {
    const held = await this.heldGroupBattles(group.token, battlesRevision)
    const stored = held.partial ? null : await this.named(held.battles)
    return async (read: FeedPage) => {
      const { battles, nextCursor } = stored ? pageOf(stored, read) : await this.repository.battlesByGroup(group.token, read)
      return { battles: groupBattlesOf({ ...group, id }, battles, gameOf), nextCursor }
    }
  }

  /** Only organizers see a draft's fixtures, which are theirs to review. */
  async groupLeague(token: string, viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const { group, league } = (await this.visibleGroup(token, viewerId)) ?? {}
    if (!group || !league) return null
    const published = league.publishedAt !== null
    const histories = published ? await this.repository.battlesByLeague(group.token) : []
    const battles = this.battleFeedService.battleSummaries(histories, viewerId, null, factions)
    const playing = activePlayerIds(league)
    // A list elimination league pairs its rounds as it goes, so its draft has none to review.
    const drawn = published
      ? league.fixtures
      : group.organizer && !league.elimination
        ? leagueDraw([...playing], league.seed).flatMap((tables, index) =>
            tables.map(([aId, bId], at) => ({ key: null, round: index + 1, table: at + 1, aId, bId, battleToken: null, lists: null })),
          )
        : []
    const elimination = league.elimination && this.eliminationOf(league, league.elimination, battles)
    const fixtures = playedFixtures<DrawnFixture>(drawn, battles, {
      playing,
      viewerId,
      elimination: elimination && { table: elimination.table, picks: league.elimination!.picks },
    })
    const table = published ? leagueTable(league.players, fixtures, battles) : []
    const complete = published && (elimination ? elimination.complete : leagueComplete(fixtures))
    return {
      published,
      complete,
      winnerIds: complete ? (elimination?.winnerIds ?? leagueWinners(table)) : [],
      elimination: elimination && {
        listsEach: elimination.listsEach,
        table: elimination.table,
        variety: league.elimination!.variety,
        games: league.elimination!.games,
      },
      // The seed decides the draw, so only the organizers reviewing a draft are given it.
      seed: group.organizer && !published ? league.seed : null,
      organizer: group.organizer,
      game: league.game,
      players: league.players,
      deadlines: league.deadlines,
      clockLimitMinutes: league.clockLimitMinutes,
      fixtures,
      table,
    }
  }

  /** The leagues' battles count for the group too, so the winners come from its held battles rather than a read per league. */
  async groupPastLeagues(token: string, viewerId: string | null) {
    const found = await this.visibleGroup(token, viewerId)
    if (!found) return null
    const { pastLeagues } = found.group
    const held = pastLeagues.length ? (await this.heldGroupBattles(found.group.token, found.battlesRevision)).battles : []
    return pastLeagues.map((league) => {
      const tokens = new Set(league.fixtures.map((fixture) => fixture.battleToken))
      const battles = held.filter((card) => tokens.has(card.battle.token))
      return {
        id: league.id,
        publishedAt: league.publishedAt,
        endedAt: league.endedAt,
        players: league.players.length,
        elimination: league.elimination !== null,
        // So the group's battle lists still call them league games once the league has ended.
        rounds: league.fixtures.flatMap((fixture) => (fixture.battleToken ? [[fixture.battleToken, fixture.round] as const] : [])),
        winners: this.pastLeagueWinners(league, battles, viewerId).map(
          (userId) => league.players.find((player) => player.userId === userId)?.name ?? 'A former member',
        ),
      }
    })
  }

  async groupPastLeague(token: string, leagueId: string, viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const { group } = (await this.visibleGroup(token, viewerId)) ?? {}
    const league = group?.pastLeagues.find((candidate) => candidate.id === leagueId)
    if (!group || !league) return null
    const battles = await this.repository.battlesByLeague(group.token, leagueId)
    const elimination =
      league.elimination &&
      this.eliminationOf(league, league.elimination, this.battleFeedService.battleSummaries(battles, viewerId, null, factions))
    return {
      players: league.players,
      game: league.game,
      elimination: elimination && { listsEach: elimination.listsEach, table: elimination.table, games: league.elimination!.games },
      ...this.pastLeagueResults(league, battles, viewerId, factions),
    }
  }

  private pastLeagueWinners(league: VisibleGroup['group']['pastLeagues'][number], histories: BattleCard[], viewerId: string | null) {
    if (!league.elimination) return leagueWinners(this.pastLeagueResults(league, histories, viewerId).table)
    return this.eliminationOf(league, league.elimination, this.battleFeedService.battleSummaries(histories, viewerId, null)).winnerIds
  }

  /** Who has which list left, folded from the fixtures' finished battles. */
  private eliminationOf(
    league: Pick<VisibleGroup['group']['pastLeagues'][number], 'players' | 'fixtures'>,
    { listsEach }: { listsEach: number },
    battles: ReturnType<BattleFeedService['battleSummaries']>,
  ) {
    const byToken = new Map(battles.map((battle) => [battle.token, battle]))
    const matches = league.fixtures.map((fixture) => leagueMatch(fixture, byToken))
    const table = eliminationTable(
      league.players,
      listsEach,
      league.fixtures.map((fixture, at) => ({ ...fixture, outcome: matches[at]?.outcome ?? null })),
    )
    const unfinished = league.fixtures.some((fixture, at) =>
      eliminationFixtureWaits(table, { ...fixture, started: fixture.battleToken !== null, finished: matches[at] !== null }),
    )
    return { listsEach, table, complete: eliminationComplete(table, league.fixtures, unfinished), winnerIds: eliminationWinners(table) }
  }

  private pastLeagueResults(
    league: VisibleGroup['group']['pastLeagues'][number],
    histories: BattleCard[],
    viewerId: string | null,
    factions: readonly BattleFaction[] = [],
  ) {
    const battles = this.battleFeedService.battleSummaries(histories, viewerId, null, factions)
    // An ended one keeps the lists each game was played with, not the choices still open when it ended.
    const elimination = league.elimination && { table: this.eliminationOf(league, league.elimination, battles).table, picks: [] }
    const fixtures = playedFixtures(league.fixtures, battles, { playing: activePlayerIds(league), viewerId, elimination })
    return { fixtures, table: leagueTable(league.players, fixtures, battles) }
  }

  /** A seated player also gets the groups the battle could count for; the group it counts for is named only to its members. */
  async battleGroups(token: string, viewerId: string | null) {
    const seats = await this.repository.battleByToken(token)
    if (!seats) throw new Response('no such battle', { status: 404 })
    const seated = viewerId !== null && isSeated(seats, viewerId)
    const { current, options, locked } = await this.repository.battleGroups(seats.battle.id, viewerId)
    const summary = (group: { token: string; name: string }) => ({ token: group.token, name: group.name })
    return {
      current: current && summary(current),
      options: seated ? options.map((group) => ({ id: group.id, ...summary(group) })) : [],
      /** A league's fixture counts for the league's group for good. */
      locked,
    }
  }
}

/** A draft's have no key yet. */
type DrawnFixture = {
  key: string | null
  round: number
  table: number
  aId: string
  bId: string | null
  battleToken: string | null
}
type FixtureBattle = { aId: string; bId: string | null; battleToken: string | null }
type TokenBattle = StandingBattle & { token: string }

/** Each fixture with where it stands, the lists chosen for it and the battle that settled it. */
function playedFixtures<Fixture extends FixtureBattle & { key: string | null }>(
  fixtures: readonly Fixture[],
  battles: readonly TokenBattle[],
  {
    playing,
    viewerId,
    elimination,
  }: {
    playing: ReadonlySet<string>
    viewerId: string | null
    elimination: {
      table: ReturnType<typeof eliminationTable>
      picks: readonly { key: string; userId: string; list: number }[]
    } | null
  },
) {
  const byToken = new Map(battles.map((battle) => [battle.token, battle]))
  return fixtures.map((fixture) => {
    const battle = fixture.battleToken ? (byToken.get(fixture.battleToken) ?? null) : null
    const sideOf = (userId: string) => battle?.sides[battle.playerIds.indexOf(userId)] ?? -1
    const score = (userId: string | null) => (battle && userId ? sideScore(battle, sideOf(userId)) : 0)
    const pickOf = (userId: string | null) =>
      elimination?.picks.find((pick) => pick.key === fixture.key && pick.userId === userId)?.list ?? null
    const given = [pickOf(fixture.aId), pickOf(fixture.bId)]
    const [aList, bList] = elimination && !battle ? standingPicks(elimination.table, fixture, given) : given
    const picks = [
      { userId: fixture.aId, list: aList ?? null },
      { userId: fixture.bId, list: bList ?? null },
    ].filter((pick) => pick.list !== null)
    // A player a corrected result leaves without a list has nothing to play this game with.
    const outOfLists = (userId: string) => !battle && elimination?.table.some((row) => row.userId === userId && row.remaining === 0)
    return {
      ...fixture,
      lists: fixture.bId !== null && picks.length === 2 ? ([aList!, bList!] as const) : null,
      status: leagueFixtureStatus({ ...fixture, battle }, (userId) => playing.has(userId) && !outOfLists(userId)),
      // Everyone sees who has chosen; what they chose shows only to themselves until both have.
      pickedIds: picks.flatMap((pick) => pick.userId ?? []),
      ownList: picks.find((pick) => pick.userId === viewerId)?.list ?? null,
      battle: battle && {
        token: battle.token,
        status: battle.status,
        scores: [score(fixture.aId), score(fixture.bId)] as const,
        // For the first player. Optional, as an answer saved by an older release has none.
        outcome: battle.status === 'finished' ? battleOutcome(battle, sideOf(fixture.aId)) : undefined,
      },
    }
  })
}

const leagueTable = (
  players: readonly { userId: string }[],
  fixtures: readonly (FixtureBattle & { status: ReturnType<typeof leagueFixtureStatus> })[],
  battles: readonly TokenBattle[],
) =>
  leagueStandings(
    players.map((player) => player.userId),
    leagueMatches(
      fixtures.filter((fixture) => fixture.status !== 'void' && fixture.status !== 'bye'),
      battles,
    ),
  )

function leagueMatches(fixtures: readonly FixtureBattle[], battles: readonly TokenBattle[]): LeagueMatch[] {
  const byToken = new Map(battles.map((battle) => [battle.token, battle]))
  return fixtures.flatMap((fixture) => leagueMatch(fixture, byToken) ?? [])
}

/** Null until the fixture's battle has finished. */
function leagueMatch({ aId, bId, battleToken }: FixtureBattle, byToken: ReadonlyMap<string, TokenBattle>): LeagueMatch | null {
  const battle = battleToken ? byToken.get(battleToken) : undefined
  if (!bId || battle?.status !== 'finished') return null
  const sideA = battle.sides[battle.playerIds.indexOf(aId)] ?? 0
  const sideB = battle.sides[battle.playerIds.indexOf(bId)] ?? 1
  const outcome = battleOutcome(battle, sideA)
  return {
    a: aId,
    b: bId,
    outcome: outcome === 'won' ? 'a' : outcome === 'lost' ? 'b' : 'draw',
    vp: [sideScore(battle, sideA), sideScore(battle, sideB)],
  }
}

const acceptedMembers = (group: VisibleGroup['group']) => group.members.filter((member) => member.status === 'accepted')

/** Everything `tallyOf` reads besides the battles and the armies' names. */
const tallyKey = (group: VisibleGroup['group'] & { id: string }, exclude: readonly string[]) =>
  JSON.stringify([
    group.id,
    group.token,
    group.formerToken,
    group.games.map((game) => game.token),
    acceptedMembers(group).map((member) => member.userId),
    exclude,
  ])

/** What a group's page counts from its battles whoever reads it and whenever, so it names no player. */
function tallyOf(
  key: string,
  held: HeldBattles,
  group: VisibleGroup['group'] & { id: string },
  exclude: readonly string[],
  factions: readonly BattleFaction[],
) {
  const gameOf = new Map<string, string>()
  const counted = groupBattlesOf(group, held.battles, gameOf)
  const factionsById = byId(factions)
  const battles = counted.map((card) => battleSummary(card, card.digest, null, null, factionsById))
  const members = new Set(acceptedMembers(group).map((member) => member.userId))
  return {
    key,
    factions,
    counted,
    gameOf,
    ratings: overallRatings(battles, exclude),
    summaryAt: groupSummary(battles, { members, exclude }),
    finished: battles.filter((battle) => battle.status === 'finished').length,
    playing: [...new Set(battles.flatMap((battle) => (battle.status === 'finished' ? [] : (gameOf.get(battle.token) ?? []))))],
  }
}

/** The page `battle_feed` would answer from battles already read newest first. */
function pageOf(battles: readonly BattleCard[], { limit, before, order }: FeedPage) {
  const oldest = order === 'oldest'
  const ordered = oldest ? battles.toReversed() : battles
  const past = ({ at, battle: { id } }: BattleCard) =>
    !before || (oldest ? at > before.at || (at === before.at && id > before.id) : at < before.at || (at === before.at && id < before.id))
  const found = ordered.filter(past)
  const page = found.slice(0, limit)
  const last = page.at(-1)
  return { battles: page, nextCursor: found.length > limit && last ? { at: last.at, id: last.battle.id } : null }
}

/** A game's battles name its event; one from before battles recorded events names only its sealed event, now this group. */
function groupBattlesOf<History extends BattleCard>(
  group: { id: string; token: string; formerToken: string | null; games: readonly { token: string }[] },
  histories: readonly History[],
  gameOf: Map<string, string>,
) {
  const gameEvents = new Set(group.games.map((game) => game.token))
  return histories.filter((history) => {
    const state = history.digest
    const fromGame = state.eventToken !== null && gameEvents.has(state.eventToken)
    if (fromGame) gameOf.set(history.battle.token, state.eventToken!)
    const fromLeague =
      state.eventToken === null && state.sealedEventToken !== null && [group.token, group.formerToken].includes(state.sealedEventToken)
    return state.groupId === group.id || fromGame || fromLeague
  })
}
