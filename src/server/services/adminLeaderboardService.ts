import {
  type AdminBattle,
  type AdminCheckedBattle,
  type AdminKeptOff,
  type AdminLeaderboardExclusions,
  LEADERBOARD_CHECKS_PAGE_SIZE,
} from '../../admin'
import type { LeaderboardExclusion } from '../../contracts/battleResults'
import type { BattlesCursor } from '../../contracts/battles'
import { leaderboardChecks } from '../../core/leaderboardCheck'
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
    if (this.held?.revision !== revision) {
      const entry = { revision, read: this.readChecks() }
      this.held = entry
      entry.read.catch(() => {
        if (this.held === entry) this.held = null
      })
    }
    const found = await this.held.read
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
    const exclusions = await this.latestExclusions()
    const ids = (kind: LeaderboardExclusion['kind']) => exclusions.flatMap((row) => (row.kind === kind ? [row.subjectId] : []))
    const [profiles, cards, keptOff] = await Promise.all([
      this.repository.profilesByIds(ids('player')),
      this.repository.battleCardsByIds(ids('battle').slice(0, CARDS_PER_READ)),
      this.keptOffBySubject(exclusions),
    ])
    return {
      players: ids('player').flatMap((id) => {
        const profile = profiles.get(id)
        return profile
          ? [{ id, name: profile.name, image: profile.image, colour: profile.colour ?? null, keptOff: keptOff('player', id)! }]
          : []
      }),
      battles: cards.map((card) => adminBattle(card, keptOff('battle', card.battle.id))),
    }
  }

  /** False when there is no such battle. */
  async rankBattle(token: string, counts: boolean, adminId: string) {
    const battle = await this.repository.battleByToken(token)
    if (!battle) return false
    await this.rank('battle', battle.battle.id, counts, adminId)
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

  private async latestExclusions() {
    return (await this.repository.leaderboardExclusions()).toSorted((one, other) => other.excludedAt - one.excludedAt)
  }

  private async adminBattles(cards: readonly BattleCard[]) {
    const keptOff = await this.keptOffBySubject(await this.latestExclusions())
    return cards.map((card) => adminBattle(card, keptOff('battle', card.battle.id)))
  }

  private async keptOffBySubject(exclusions: readonly LeaderboardExclusion[]) {
    const names = await this.repository.namesByIds(exclusions.flatMap((row) => row.excludedBy ?? []))
    const known = new Map<string, AdminKeptOff>(
      exclusions.map(({ kind, subjectId, excludedBy, excludedAt }) => [
        `${kind}:${subjectId}`,
        { by: (excludedBy && names.get(excludedBy)?.name) || null, at: excludedAt },
      ]),
    )
    return (kind: LeaderboardExclusion['kind'], subjectId: string) => known.get(`${kind}:${subjectId}`) ?? null
  }
}

function adminBattle({ battle, digest, players }: BattleCard, keptOff: AdminKeptOff | null): AdminBattle {
  return {
    token: battle.token,
    createdAt: battle.createdAt,
    lastActivity: digest.lastCommandAt ?? battle.createdAt,
    status: digest.status,
    round: digest.round,
    players: players.map(({ id, name, side }) => ({ id, name, side })),
    scoredByHand: digest.status === 'finished' && Boolean(digest.settings.manual),
    keptOff,
  }
}
