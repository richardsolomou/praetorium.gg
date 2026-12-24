import {
  type AdminBattle,
  type AdminCheckedBattle,
  type AdminDecision,
  type AdminLeaderboardExclusions,
  LEADERBOARD_CHECKS_PAGE_SIZE,
} from '../../admin'
import type { LeaderboardExclusion } from '../../contracts/battleResults'
import type { BattlesCursor } from '../../contracts/battles'
import { leaderboardChecks, newlyUnusual } from '../../core/leaderboardCheck'
import type { BattleCard, RepositoryPort } from '../productRepository'
import { type StandingsRefresh, storedBattle } from '../standingsRefresh'

const PLAYER_BATTLES_PAGE = 10
/** As many battles as one read of their cards carries. */
const CARDS_PER_READ = 500

/** What administrators see of the battles behind the leaderboard, and what they keep off it. Callers check the administrator. */
export class AdminLeaderboardService {
  /** The checks as last worked out, until the standings revision says a result, a rating or an exclusion changed. */
  private held: { revision: string; read: ReturnType<AdminLeaderboardService['readChecks']> } | null = null

  constructor(
    private readonly repository: RepositoryPort,
    private readonly standingsRefresh: StandingsRefresh,
  ) {}

  /** One page of a player's battles, latest first. The battles themselves still open through `mayWatch`. */
  async playerBattles(userId: string, before: BattlesCursor | null) {
    const { battles, nextCursor } = await this.repository.battlesByUser(userId, { limit: PLAYER_BATTLES_PAGE, before })
    return { battles: await this.adminBattles(battles), nextCursor }
  }

  /** One page of the battles that count for the leaderboard and look unusual, the most suspicious first. */
  async checks(page: number): Promise<{ checks: AdminCheckedBattle[]; total: number }> {
    const revision = await this.standingsRefresh.refresh()
    // Kept here too, as a failed read lets go of the held one while the reviews are still loading.
    let checks = this.held
    if (checks?.revision !== revision) {
      const entry = { revision, read: this.readChecks() }
      this.held = checks = entry
      entry.read.catch(() => {
        if (this.held === entry) this.held = null
      })
    }
    // Read apart from the held checks, as judging a battle changes no rating.
    const judged = new Map((await this.repository.leaderboardReviews()).map((review) => [review.battleId, review.reasons]))
    const found = (await checks.read).filter(({ battleId, hints }) => newlyUnusual(hints, judged.get(battleId)))
    const shown = found.slice(page * LEADERBOARD_CHECKS_PAGE_SIZE, (page + 1) * LEADERBOARD_CHECKS_PAGE_SIZE)
    const cards = await this.repository.battleCardsByIds(shown.map((check) => check.battleId))
    const battles = new Map((await this.adminBattles(cards)).map((battle, at) => [cards[at]!.battle.id, battle]))
    return {
      checks: shown.flatMap(({ battleId, hints }) => {
        const battle = battles.get(battleId)
        return battle ? [{ battle, hints }] : []
      }),
      total: found.length,
    }
  }

  private async readChecks() {
    const { battles, pairs, climbers } = await this.repository.leaderboardCheckFacts()
    const noFactions = new Map()
    return leaderboardChecks({ battles, climbers, pairs: pairs.map((pair) => pair.map((row) => storedBattle(row, noFactions))) })
  }

  async exclusions(): Promise<AdminLeaderboardExclusions> {
    const { exclusions, keptOff } = await this.decisions()
    const latest = exclusions.toSorted((one, other) => other.excludedAt - one.excludedAt)
    const ids = (kind: LeaderboardExclusion['kind']) => latest.flatMap((row) => (row.kind === kind ? [row.subjectId] : []))
    const [profiles, cards] = await Promise.all([
      this.repository.profilesByIds(ids('player')),
      this.repository.battleCardsByIds(ids('battle').slice(0, CARDS_PER_READ)),
    ])
    return {
      players: ids('player').flatMap((id) => {
        const profile = profiles.get(id)
        return profile
          ? [{ id, name: profile.name, image: profile.image, colour: profile.colour ?? null, keptOff: keptOff('player', id)! }]
          : []
      }),
      battles: await this.adminBattles(cards),
    }
  }

  /** False when there is no such battle. */
  async rankBattle(token: string, counts: boolean, adminId: string) {
    const battle = await this.repository.battleByToken(token)
    if (!battle) return false
    await this.rank('battle', battle.battle.id, counts, adminId)
    return true
  }

  /** Judges a battle fine for the reasons it was listed for, or with none has it checked again; false when there is no such battle. */
  async reviewBattle(token: string, reasons: readonly string[], adminId: string) {
    const battle = await this.repository.battleByToken(token)
    if (!battle) return false
    await (reasons.length
      ? this.repository.reviewLeaderboardBattle(battle.battle.id, reasons, adminId)
      : this.repository.dropLeaderboardReview(battle.battle.id))
    return true
  }

  /** False when there is no such player. */
  async rankPlayer(userId: string, counts: boolean, adminId: string) {
    if (!(await this.repository.userById(userId))) return false
    await this.rank('player', userId, counts, adminId)
    return true
  }

  private rank(kind: LeaderboardExclusion['kind'], subjectId: string, counts: boolean, adminId: string) {
    return counts ? this.repository.putBackOnLeaderboard(kind, subjectId) : this.repository.keepOffLeaderboard(kind, subjectId, adminId)
  }

  private async adminBattles(cards: readonly BattleCard[]): Promise<AdminBattle[]> {
    const { keptOff, judgedFine } = await this.decisions()
    return cards.map(({ battle, digest, players }) => ({
      token: battle.token,
      createdAt: battle.createdAt,
      lastActivity: digest.lastCommandAt ?? battle.createdAt,
      status: digest.status,
      round: digest.round,
      players: players.map(({ id, name, side }) => ({ id, name, side })),
      byHand:
        digest.status !== 'finished'
          ? null
          : digest.result?.reason === 'reported'
            ? 'afterwards'
            : digest.settings.manual
              ? 'as-played'
              : null,
      keptOff: keptOff('battle', battle.id),
      judgedFine: judgedFine(battle.id),
    }))
  }

  /** Every decision administrators made about the leaderboard, with who made it named. */
  private async decisions() {
    const [exclusions, reviews] = await Promise.all([this.repository.leaderboardExclusions(), this.repository.leaderboardReviews()])
    const names = await this.repository.namesByIds([
      ...exclusions.flatMap((row) => row.excludedBy ?? []),
      ...reviews.flatMap((row) => row.reviewedBy ?? []),
    ])
    const decision = (by: string | null, at: number): AdminDecision => ({ by: (by && names.get(by)?.name) || null, at })
    const excluded = new Map(exclusions.map((row) => [`${row.kind}:${row.subjectId}`, decision(row.excludedBy, row.excludedAt)]))
    const reviewed = new Map(reviews.map((row) => [row.battleId, decision(row.reviewedBy, row.reviewedAt)]))
    return {
      exclusions,
      keptOff: (kind: LeaderboardExclusion['kind'], subjectId: string) => excluded.get(`${kind}:${subjectId}`) ?? null,
      judgedFine: (battleId: string) => reviewed.get(battleId) ?? null,
    }
  }
}
