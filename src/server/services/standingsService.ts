import { createHash } from 'node:crypto'
import { byId } from '../../core/collections'
import { routeSlug } from '../../core/slug'
import { OVERALL, type RatingPoint, type Standing, type StandingFaction } from '../../core/standings'
import { ACHIEVEMENTS, achievementPoints, achievements, type AchievementId, type EarnedAchievements } from '../../core/achievements'
import type { BattleFaction } from '../../shared/battleSummary'
import { keptOffBy, type StandingsRefresh, storedBattle } from '../standingsRefresh'
import type { RepositoryPort } from '../productRepository'
import type { SealedEventResultsService } from './sealedEventResultsService'

type StandingsTable = { faction: StandingFaction | null; players: number; rows: Standing[] }

type StandingsAnswer = { overall: StandingsTable; factions: (StandingsTable & { faction: StandingFaction })[] }

type PlayerRanking<T> = { faction: T; place: number; of: number; standing: Standing }
type PlayerRankings = {
  overall: PlayerRanking<null> | null
  factions: PlayerRanking<StandingFaction>[]
  history: readonly RatingPoint[]
}

const ACHIEVEMENT_IDS = new Set<string>(ACHIEVEMENTS.map((achievement) => achievement.id))
/** So a check against other medals, such as by a release still serving through a deploy, is not stored. */
const ACHIEVEMENT_DEFINITIONS = createHash('sha256')
  .update(JSON.stringify(ACHIEVEMENTS.map(({ id, metric, count }) => [id, metric, count])))
  .digest('hex')
  .slice(0, 16)
type AchievementRows = { achievementId: AchievementId; earnedAt: number | null; seen: boolean }[]

/** Serves repeated reads, such as a burst of tabs refetching after the same signal. */
const STANDINGS_HOLD_MS = 5_000

const STANDINGS_ROWS = 50

export class StandingsService {
  private standingsHeld: { key: string; until: number; answer: Promise<StandingsAnswer> } | null = null
  private readonly achievementChecks = new Map<string, Promise<AchievementRows>>()
  private definitionsSynced: Promise<boolean> | null = null

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly battleFactions: () => Promise<readonly BattleFaction[]>,
    private readonly standingsRefresh: StandingsRefresh,
    private readonly sealedEventResultsService: SealedEventResultsService,
  ) {}

  /** Reads call it first, so they never serve ratings older than a battle they could see. */
  refreshStandings() {
    return this.standingsRefresh.refresh()
  }

  private async armyTables() {
    const factions = await this.battleFactions()
    return new Map(
      factions.map(({ displayName, icon }) => {
        const slug = routeSlug(displayName)
        return [slug, { slug, displayName, icon }]
      }),
    )
  }

  private async namedRows<T extends { id: string }>(
    rows: readonly T[],
  ): Promise<(T & { name: string; image: string | null; colour: string | null })[]> {
    const profiles = await this.repository.profilesByIds([...new Set(rows.map((row) => row.id))])
    return rows.map((row) => {
      const profile = profiles.get(row.id)
      return { ...row, name: profile?.name ?? 'Unknown player', image: profile?.image ?? null, colour: profile?.colour ?? null }
    })
  }

  async standings(): Promise<StandingsAnswer> {
    const now = this.clock()
    const key = await this.refreshStandings()
    if (this.standingsHeld?.key === key && this.standingsHeld.until > now) return this.standingsHeld.answer
    const read = async (): Promise<StandingsAnswer> => {
      const armies = await this.armyTables()
      const tables = await Promise.all(
        (await this.repository.leaderboard(0, STANDINGS_ROWS)).map(async (table) => ({ ...table, rows: await this.namedRows(table.rows) })),
      )
      const overall = tables.find((table) => table.table === OVERALL)
      return {
        overall: { faction: null, players: overall?.players ?? 0, rows: overall?.rows ?? [] },
        factions: tables
          .flatMap((table) => {
            const faction = table.table === OVERALL ? undefined : armies.get(table.table)
            return faction ? [{ faction, seats: table.seats, players: table.players, rows: table.rows }] : []
          })
          .sort((one, other) => other.seats - one.seats || one.faction.displayName.localeCompare(other.faction.displayName))
          .map(({ seats: _seats, ...table }) => table),
      }
    }
    const answer = read()
    this.standingsHeld = { key, until: now + STANDINGS_HOLD_MS, answer }
    answer.catch(() => {
      if (this.standingsHeld?.answer === answer) this.standingsHeld = null
    })
    return answer
  }

  async playerRankings(userId: string): Promise<PlayerRankings> {
    const [{ places, history }, [named], armies] = await Promise.all([
      this.standingsRefresh.read(
        (versions) => this.repository.currentStandingsView('player', { userId, activeSince: 0 }, versions),
        () => this.repository.playerStandings(userId, 0),
      ),
      this.namedRows([{ id: userId }]),
      this.armyTables(),
    ])
    const ranking = <T>(faction: T, place: (typeof places)[number]) => ({
      faction,
      place: place.place,
      of: place.of,
      standing: { ...place.standing, name: named!.name, image: named!.image },
    })
    const overall = places.find((place) => place.table === OVERALL)
    return {
      overall: overall ? ranking(null, overall) : null,
      // The leaderboard's order is how much everybody plays an army, which on a profile puts one brought once above the player's
      // usual one.
      factions: places
        .flatMap((place) => {
          const faction = place.table === OVERALL ? undefined : armies.get(place.table)
          return faction ? [ranking(faction, place)] : []
        })
        .toSorted((one, other) => other.standing.battles - one.standing.battles || one.place - other.place),
      history,
    }
  }

  /** A write that could change it has the player checked again on their next read, rather than every player on every write. */
  async playerAchievements(userId: string): Promise<EarnedAchievements> {
    const earned: Partial<Record<AchievementId, number | null>> = {}
    for (const row of await this.checkedAchievements(userId)) earned[row.achievementId] = row.earnedAt
    return { earned, points: achievementPoints(earned) }
  }

  async newAchievements(userId: string) {
    return (await this.checkedAchievements(userId)).flatMap((row) => (row.seen ? [] : [{ id: row.achievementId, earnedAt: row.earnedAt }]))
  }

  /** Runs once per process and before any check, since a check ahead of it would announce every medal a player already held. */
  syncAchievementDefinitions() {
    this.definitionsSynced ??= this.repository.syncAchievementDefinitions(ACHIEVEMENT_DEFINITIONS).catch((error: unknown) => {
      this.definitionsSynced = null
      throw error
    })
    return this.definitionsSynced
  }

  private checkedAchievements(userId: string) {
    const running = this.achievementChecks.get(userId)
    if (running) return running
    const check = this.checkAchievements(userId).finally(() => this.achievementChecks.delete(userId))
    this.achievementChecks.set(userId, check)
    return check
  }

  private async checkAchievements(userId: string): Promise<AchievementRows> {
    await this.syncAchievementDefinitions()
    // A finished battle reaches a player's revision only once the refresh stores its result.
    const status = await this.standingsRefresh.read(
      (versions) => this.repository.currentStandingsView('achievements', { userId }, versions),
      () => this.repository.achievementStatus(userId),
    )
    const known = (rows: typeof status.earned) =>
      rows.filter((row): row is AchievementRows[number] => ACHIEVEMENT_IDS.has(row.achievementId))
    if (status.revision === status.checked) return known(status.earned)
    // Read after the revision, so a write landing during the check leaves the player to be checked again.
    const { earned } = await this.earnedAchievements(userId)
    const saved = await this.repository.saveAchievements({
      userId,
      revision: status.revision,
      definitions: ACHIEVEMENT_DEFINITIONS,
      earned: Object.entries(earned).map(([achievementId, earnedAt]) => ({ achievementId, earnedAt: earnedAt ?? null })),
    })
    return known(saved ? (await this.repository.achievementStatus(userId)).earned : status.earned)
  }

  /** A tournament's winner is the top of the table its results page shows, read as an entrant so a private one counts. */
  private async earnedAchievements(userId: string) {
    const [factions, stored, practice, exclusions, facts] = await Promise.all([
      this.battleFactions(),
      this.repository.battleResultsByUser(userId),
      this.repository.practiceOpponentIds(),
      this.repository.leaderboardExclusions(),
      this.repository.achievementFacts(userId),
    ])
    const signups = new Map(
      await Promise.all(
        [...new Set(facts.recruits.map((claim) => claim.userId))].map(
          async (id) => [id, (await this.repository.userById(id))?.createdAt.getTime()] as const,
        ),
      ),
    )
    const recruits = facts.recruits.flatMap((claim) => {
      const signedUpAt = signups.get(claim.userId)
      return signedUpAt === undefined ? [] : [{ ...claim, signedUpAt }]
    })
    const tournaments = await Promise.all(
      facts.tournaments.map(async ({ token, eventToken, ...tournament }) => {
        const table = tournament.played
          ? await this.sealedEventResultsService.sealedEventResults(token, eventToken, undefined, [], userId)
          : null
        return { ...tournament, won: Boolean(table && !table.partial && table.swiss?.[0]?.userId === userId) }
      }),
    )
    const factionsById = byId(factions)
    const keptOff = keptOffBy(exclusions)
    return achievements(
      userId,
      { ...facts, battles: stored.map((row) => storedBattle(row, factionsById, keptOff)), recruits, tournaments },
      practice,
    )
  }

  /** Null when the leaderboard does not count the battle. */
  async battleRatingChanges(token: string) {
    const [battle] = await this.standingsRefresh.read(
      (versions) => this.repository.currentStandingsView('changes', { tokens: [token] }, versions),
      () => this.repository.ratingChanges([token]),
    )
    return battle?.changes ?? null
  }
}
