import { leagueComplete, leagueDraw, leagueFixtureOverdue, leagueFixtureStatus, leagueWinners } from '../../core/groupLeague'
import { hiddenFromViewer } from '../../core/group'
import { groupSummary } from '../../core/groupSummary'
import type { BattleFilter, BattleOrder } from '../../core/battleFilter'
import { armyOf, isKeptOff, sideScore, standings, type StandingFaction } from '../../core/standings'
import { swissStandings } from '../../core/swiss'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT } from '../../core/sealedEventResults'
import type { BattlesCursor } from '../../contracts/battles'
import type { BattleFaction } from '../../shared/battleSummary'
import type { BattleCard, RepositoryPort } from '../productRepository'
import { keptOffBy } from '../standingsRefresh'
import type { BattleFeedService, FeedPage } from './battleFeedService'
import { isSeated } from './battleHistory'
import type { GroupService } from './groupService'
import { swissMatches } from './sealedEventResultsService'

/** How many of the latest games' armies a group's line in a list of groups shows faint behind it. */
const GROUP_ARMIES_SHOWN = 3

/** Pages of 500 battles a group's table reads, newest first, before it rates only those. */
const STANDINGS_PAGES = 20
/** How many battles the group tables hold across every group, about 5 KB each; the group read longest ago is let go first. */
const GROUP_BATTLES_HELD = STANDINGS_PAGES * SEALED_EVENT_RESULTS_BATTLE_LIMIT
const GROUP_RECENT_BATTLES = 6

export class GroupResultsService {
  private readonly groupBattlesHeld = new Map<
    string,
    { revision: string; size: number; read: Promise<{ battles: BattleCard[]; partial: boolean }> }
  >()

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly groupService: GroupService,
    private readonly battleFeedService: BattleFeedService,
  ) {}

  /**
   * A group's standing table: every battle tagged for it, rated together, with rows for its current members only, so
   * someone who leaves drops off and comes back with their record if they rejoin. A private group shows it to members alone.
   */
  async groupStandings(token: string, viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const found = await this.groupService.groupWithLeague(token, viewerId)
    if (!found || hiddenFromViewer(found.group, viewerId)) return null
    return this.standingsOf(token, found, viewerId, factions)
  }

  /**
   * Each of the reader's groups as their home page sums it up: their place on its table, if they are placed, and their
   * next league game nobody has started yet. A game already started is on their battle list, so it is not repeated here.
   */
  async homeGroups(tokens: readonly string[], viewerId: string, factions: readonly BattleFaction[] = []) {
    const now = this.clock()
    const read = async (token: string) => {
      const found = await this.groupService.groupWithLeague(token, viewerId)
      if (!found || hiddenFromViewer(found.group, viewerId)) return null
      const { group, league } = found
      const { table, recent } = await this.standingsOf(token, found, viewerId, factions)
      const place = table.rows.findIndex((row) => row.id === viewerId)
      const playing = new Set(league?.players.filter((player) => !player.withdrawn).map((player) => player.userId))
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
        armies: latestArmies(recent),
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

  /**
   * The armies of the latest games in each group a list of groups shows, for groups the reader doesn't belong to, or
   * reads signed out, whose lines `homeGroups` doesn't sum up. A private group shows them to members alone.
   */
  async groupArmies(tokens: readonly string[], viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const read = async (token: string) => {
      const found = await this.groupService.groupWithLeague(token, viewerId)
      if (!found || hiddenFromViewer(found.group, viewerId)) return null
      const { recent } = await this.standingsOf(token, found, viewerId, factions)
      return { token, armies: latestArmies(recent) }
    }
    return (await Promise.all(tokens.map(read))).filter((entry) => entry !== null)
  }

  private async standingsOf(
    token: string,
    { id, group, battlesRevision }: NonNullable<Awaited<ReturnType<GroupService['groupWithLeague']>>>,
    viewerId: string | null,
    factions: readonly BattleFaction[],
  ) {
    const memberIds = new Set(group.members.filter((member) => member.status === 'accepted').map((member) => member.userId))
    const [{ battles: histories, partial }, practice, exclusions] = await Promise.all([
      this.heldGroupBattles(token, battlesRevision),
      this.repository.practiceOpponents(),
      this.repository.leaderboardExclusions(),
    ])
    // Which hidden-list game each battle came from, so the page can name it and leave a game's battles inside its card.
    const gameOf = new Map<string, string>()
    const counted = this.battleFeedService.battleSummaries(groupBattlesOf({ ...group, id }, histories, gameOf), viewerId, null, factions)
    const exclude = practice.map((opponent) => opponent.id)
    // A group rates its battles as the site-wide leaderboard does, so what is kept off one is kept off both.
    const keptOff = keptOffBy(exclusions)
    const idOf = new Map(histories.map((history) => [history.battle.token, history.battle.id]))
    const rated = counted.map((battle) => ({ ...battle, keptOff: isKeptOff(keptOff, idOf.get(battle.token)!, battle.playerIds) }))
    const tables = standings(rated, { exclude, now: this.clock() })
    const rows = tables.overall.filter((row) => memberIds.has(row.id))
    const recent = counted.filter((battle) => battle.status === 'finished').slice(0, GROUP_RECENT_BATTLES)
    // The reader's own group battles still being set up or played, which is what they most likely came back for.
    const active = viewerId ? counted.filter((battle) => battle.status !== 'finished' && battle.playerIds.includes(viewerId)) : []
    return {
      table: { faction: null, players: rows.length, rows },
      finished: counted.filter((battle) => battle.status === 'finished').length,
      summary: groupSummary(rated, { members: memberIds, exclude, now: this.clock() }),
      recent,
      active,
      games: Object.fromEntries(
        [...recent, ...active].flatMap((battle) => {
          const game = gameOf.get(battle.token)
          return game ? [[battle.token, game]] : []
        }),
      ),
      // Hidden-list games with a battle still being set up or played, which stay current until it ends.
      playing: [...new Set(counted.flatMap((battle) => (battle.status === 'finished' ? [] : (gameOf.get(battle.token) ?? []))))],
      partial,
    }
  }

  /**
   * Every battle a group's table counts, read again only once `revision`, which the group read hands out, has moved; the
   * seats are named afresh each time, so a renamed player shows under their new name.
   */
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
    const { battles, partial } = await held.read
    let size = 0
    for (const entry of this.groupBattlesHeld.values()) size += entry.size
    for (const [oldest, entry] of this.groupBattlesHeld) {
      if (size <= GROUP_BATTLES_HELD) break
      size -= entry.size
      this.groupBattlesHeld.delete(oldest)
    }
    const profiles = await this.repository.profilesByIds(battles.flatMap((battle) => battle.players.map((player) => player.id)))
    return {
      battles: battles.map((battle) => ({
        ...battle,
        players: battle.players.map((player) => {
          const profile = profiles.get(player.id)
          return profile ? { ...player, name: profile.name, image: profile.image, colour: profile.colour } : player
        }),
      })),
      partial,
    }
  }

  private async readGroupBattles(token: string) {
    const battles: BattleCard[] = []
    let before: BattlesCursor | undefined
    for (let page = 0; page < STANDINGS_PAGES; page++) {
      const { battles: found, nextCursor } = await this.repository.battlesByGroup(token, {
        limit: SEALED_EVENT_RESULTS_BATTLE_LIMIT,
        before,
      })
      battles.push(...found)
      before = nextCursor ?? undefined
      if (!before) break
    }
    return { battles, partial: before !== undefined }
  }

  /** One page of every battle played for a group, with the hidden-list game each came from; a private group shows them to members alone. */
  async groupBattles(
    token: string,
    viewerId: string | null,
    page: { before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions: readonly BattleFaction[] = [],
  ) {
    const { id, group } = (await this.groupService.groupWithLeague(token, viewerId)) ?? {}
    if (!id || !group || hiddenFromViewer(group, viewerId)) return { battles: [], nextCursor: null, games: {} }
    const gameOf = new Map<string, string>()
    const found = await this.battleFeedService.filteredFeed(
      (read) => this.groupFeed({ ...group, id }, read, gameOf),
      page,
      viewerId,
      null,
      factions,
    )
    return {
      ...found,
      games: Object.fromEntries(
        found.battles.flatMap((battle) => (gameOf.has(battle.token) ? [[battle.token, gameOf.get(battle.token)!]] : [])),
      ),
    }
  }

  /** How many of a group's battles each filter value would show; null to a reader the group hides them from, or past one count's walk. */
  async groupBattleCounts(token: string, viewerId: string | null, filter: BattleFilter, factions: readonly BattleFaction[] = []) {
    const { id, group } = (await this.groupService.groupWithLeague(token, viewerId)) ?? {}
    if (!id || !group || hiddenFromViewer(group, viewerId)) return null
    return this.battleFeedService.feedCounts((read) => this.groupFeed({ ...group, id }, read, new Map()), filter, viewerId, null, factions)
  }

  /** A page of the battles played for a group, noting in `gameOf` the hidden-list game each came from. */
  private async groupFeed(group: Parameters<typeof groupBattlesOf>[0], read: FeedPage, gameOf: Map<string, string>) {
    const { battles, nextCursor } = await this.repository.battlesByGroup(group.token, read)
    return { battles: groupBattlesOf(group, battles, gameOf), nextCursor }
  }

  /**
   * A group's league: who plays, each round's fixtures and the table, read from the battles its fixtures started. A
   * draft's fixtures are its organizers' to review; a private group shows the league to members alone.
   */
  async groupLeague(token: string, viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const { group, league } = (await this.groupService.groupWithLeague(token, viewerId)) ?? {}
    if (!group || !league || hiddenFromViewer(group, viewerId)) return null
    const published = league.publishedAt !== null
    const histories = published ? await this.repository.battlesByLeague(token) : []
    const battles = this.battleFeedService.battleSummaries(histories, viewerId, null, factions)
    const byToken = new Map(battles.map((battle) => [battle.token, battle]))
    const playing = new Set(league.players.filter((player) => !player.withdrawn).map((player) => player.userId))
    const drawn = published
      ? league.fixtures
      : group.organizer
        ? leagueDraw([...playing], league.seed).flatMap((tables, index) =>
            tables.map(([aId, bId], at) => ({ key: null, round: index + 1, table: at + 1, aId, bId, battleToken: null })),
          )
        : []
    const fixtures = drawn.map((fixture) => {
      const battle = fixture.battleToken ? (byToken.get(fixture.battleToken) ?? null) : null
      const score = (userId: string | null) =>
        battle && userId ? sideScore(battle, battle.sides[battle.playerIds.indexOf(userId)] ?? -1) : 0
      return {
        ...fixture,
        status: leagueFixtureStatus({ ...fixture, battle }, (userId) => playing.has(userId)),
        battle: battle && { token: battle.token, status: battle.status, scores: [score(fixture.aId), score(fixture.bId)] as const },
      }
    })
    const table = published
      ? swissStandings(
          league.players.map((player) => player.userId),
          swissMatches(
            fixtures.filter((fixture) => fixture.status !== 'void' && fixture.status !== 'bye'),
            battles,
            false,
          ),
        )
      : []
    const complete = published && leagueComplete(fixtures)
    return {
      published,
      complete,
      winnerIds: complete ? leagueWinners(table) : [],
      // The seed decides the draw, so only the organizers reviewing a draft are given it.
      seed: group.organizer && !published ? league.seed : null,
      organizer: group.organizer,
      // A league that seals lists: its terms and who has sealed, with the lists themselves read from its game once revealed.
      game: league.game,
      players: league.players,
      deadlines: league.deadlines,
      clockLimitMinutes: league.clockLimitMinutes,
      fixtures,
      table,
    }
  }

  /** A group's ended leagues as stored, which a private group shows to members alone. */
  private async visiblePastLeagues(token: string, viewerId: string | null) {
    const found = await this.groupService.groupWithLeague(token, viewerId)
    if (!found || hiddenFromViewer(found.group, viewerId)) return null
    return { leagues: found.group.pastLeagues, battlesRevision: found.battlesRevision }
  }

  /**
   * A group's ended leagues, newest first, each with who topped its final table. Their battles count for the group too,
   * so the winners come from the group's held battles rather than a read per league.
   */
  async groupPastLeagues(token: string, viewerId: string | null) {
    const found = await this.visiblePastLeagues(token, viewerId)
    if (!found) return null
    const held = found.leagues.length ? (await this.heldGroupBattles(token, found.battlesRevision)).battles : []
    return found.leagues.map((league) => {
      const tokens = new Set(league.fixtures.map((fixture) => fixture.battleToken))
      const battles = held.filter((card) => tokens.has(card.battle.token))
      return {
        id: league.id,
        publishedAt: league.publishedAt,
        endedAt: league.endedAt,
        players: league.players.length,
        // Its battles' rounds, so the group's battle lists still call them league games once it has ended.
        rounds: league.fixtures.flatMap((fixture) => (fixture.battleToken ? [[fixture.battleToken, fixture.round] as const] : [])),
        winners: leagueWinners(this.pastLeagueTable(league, battles, viewerId)).map(
          (userId) => league.players.find((player) => player.userId === userId)?.name ?? 'A former member',
        ),
      }
    })
  }

  /** One ended league's table, read from the battles its fixtures started, as a running league's is. */
  async groupPastLeague(token: string, leagueId: string, viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const league = (await this.visiblePastLeagues(token, viewerId))?.leagues.find((candidate) => candidate.id === leagueId)
    if (!league) return null
    const battles = await this.repository.battlesByLeague(token, leagueId)
    return { players: league.players, game: league.game, table: this.pastLeagueTable(league, battles, viewerId, factions) }
  }

  private pastLeagueTable(
    league: NonNullable<Awaited<ReturnType<GroupResultsService['visiblePastLeagues']>>>['leagues'][number],
    histories: BattleCard[],
    viewerId: string | null,
    factions: readonly BattleFaction[] = [],
  ) {
    const battles = this.battleFeedService.battleSummaries(histories, viewerId, null, factions)
    const byToken = new Map(battles.map((battle) => [battle.token, battle]))
    const playing = new Set(league.players.filter((player) => !player.withdrawn).map((player) => player.userId))
    const fixtures = league.fixtures.filter((fixture) => {
      const battle = fixture.battleToken ? (byToken.get(fixture.battleToken) ?? null) : null
      return !['void', 'bye'].includes(leagueFixtureStatus({ ...fixture, battle }, (userId) => playing.has(userId)))
    })
    return swissStandings(
      league.players.map((player) => player.userId),
      swissMatches(fixtures, battles, false),
    )
  }

  /** The group a battle counts for, and for a seated player during setup the groups it could; a private group's name stays with its players. */
  async battleGroups(token: string, viewerId: string | null) {
    const seats = await this.repository.battleByToken(token)
    if (!seats) throw new Response('no such battle', { status: 404 })
    const seated = viewerId !== null && isSeated(seats, viewerId)
    const { current, options, locked } = await this.repository.battleGroups(seats.battle.id)
    const summary = (group: { token: string; name: string }) => ({ token: group.token, name: group.name })
    return {
      current: current && (seated || current.visibility === 'public') ? summary(current) : null,
      options: seated ? options.map((group) => ({ id: group.id, ...summary(group) })) : [],
      /** A league's fixture counts for the league's group for good. */
      locked,
    }
  }
}

/** The armies brought to a group's latest games, newest first and each once, so a list of groups shows what each one plays. */
function latestArmies(recent: readonly { factions: readonly (StandingFaction | null)[] }[]) {
  const armies = new Map<string, StandingFaction>()
  for (const faction of recent.flatMap((battle) => battle.factions)) {
    if (faction && armies.size < GROUP_ARMIES_SHOWN && !armies.has(armyOf(faction))) armies.set(armyOf(faction), faction)
  }
  return [...armies.values()]
}

/**
 * The battles a group feed read that count for the group, noting in `gameOf` the hidden-list game each came from.
 * A game's battles name its event; one from before events were recorded on battles names only its sealed event, now this group.
 */
function groupBattlesOf<History extends BattleCard>(
  group: { id: string; token: string; games: readonly { token: string }[] },
  histories: readonly History[],
  gameOf: Map<string, string>,
) {
  const gameEvents = new Set(group.games.map((game) => game.token))
  return histories.filter((history) => {
    const state = history.digest
    const fromGame = state.eventToken !== null && gameEvents.has(state.eventToken)
    if (fromGame) gameOf.set(history.battle.token, state.eventToken!)
    return state.groupId === group.id || fromGame || (state.eventToken === null && state.sealedEventToken === group.token)
  })
}
