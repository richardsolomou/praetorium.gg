import { hash, randomUUID } from 'node:crypto'
import { reduceBattle } from '../core/battle'
import { battleDigest } from '../core/battleDigest'
import { byId, remember } from '../core/collections'
import { battleFoldArgs } from '../core/offlineBattle'
import type { PlayedBattle } from '../core/rosterPlays'
import { counted, newcomer, OVERALL, rateBattle, shownRating, type Rated, type StandingBattle } from '../core/standings'
import { battleResultSchema, type BattleResult, type StandingStep, type StandingsVersions } from '../contracts/battleResults'
import { battleSummary, seatFaction, type BattleFaction } from '../shared/battleSummary'
import type { BattleHistory, RepositoryPort } from './productRepository'
import { rating } from 'openskill'

/** Raise when what a stored result holds changes: the next refresh rereads every battle's log. */
const RESULTS_VERSION = '3'
/** Raise when how a battle moves a rating, or which battles do, changes: the next refresh replays every rating. */
const RATINGS_VERSION = '4'
const BATCH = 500
const RESULT_PAGE = 5_000
const STEP_WRITE = 2_000

type StoredResult = { battleId: string; finishedAt: number; result: string }

export function storedBattle({ battleId, finishedAt, result }: StoredResult, factionsById: ReadonlyMap<string, BattleFaction>) {
  const stored = battleResultSchema.parse(JSON.parse(result))
  return {
    battleId,
    token: stored.token,
    status: 'finished',
    playerIds: stored.playerIds,
    players: stored.playerIds.map(() => ''),
    sides: stored.sides,
    scores: stored.scores,
    // A folded rules version names its army only through a copy, which finds it by the book ID alone, so none is stored.
    factions: stored.built.map((built) =>
      seatFaction({ built, copied: built && { catalogueId: built.catalogueId, detachmentIds: [] } }, factionsById),
    ),
    result: { concededBy: stored.concededBy, ...(stored.reported ? { reason: 'reported' } : {}) },
    lastActivity: finishedAt,
    settings: { manual: stored.manual },
  } satisfies StandingBattle & { battleId: string; token: string }
}

export function playedBattle({ finishedAt, result }: StoredResult): PlayedBattle {
  const { playerIds, sides, scores, concededBy, built, rosterIds, rosterNames, eventToken, sealedEventToken } = battleResultSchema.parse(
    JSON.parse(result),
  )
  return {
    playerIds,
    sides,
    scores,
    result: { concededBy },
    lastActivity: finishedAt,
    built,
    rosterIds,
    rosterNames,
    eventToken,
    sealedEventToken,
  }
}

/**
 * Keeps `battle_results` and the ratings caught up, reading only what `battle_changes` names; a change to an older
 * battle replays every rating from its finish on, and a server that finds another refreshing reads what is stored,
 * which that refresh's standings signal then refreshes.
 */
export class StandingsRefresh {
  private readonly holder = randomUUID()
  private running: Promise<string> | null = null
  private queued: Promise<string> | null = null

  constructor(
    private readonly repository: Pick<
      RepositoryPort,
      | 'claimStandingsRefresh'
      | 'battleChanges'
      | 'battlesByIds'
      | 'saveBattleResults'
      | 'battleResultsAfter'
      | 'ratingsBefore'
      | 'saveRatingSteps'
      | 'finishStandingsRefresh'
      | 'practiceOpponentIds'
    >,
    /**
     * Read here rather than from a caller, so ratings always derive from the same armies; a catalogue that names them
     * differently, or loads after a refresh without one, replays them.
     */
    private readonly factions: () => Promise<readonly BattleFaction[]>,
  ) {}

  async read<T>(current: (versions: StandingsVersions) => Promise<T | null>, stored: () => Promise<T>): Promise<T> {
    const answer = await current({ results: RESULTS_VERSION, ratings: ratingsVersion(await this.factions()) })
    if (answer !== null) return answer
    await this.refresh()
    return stored()
  }

  /**
   * Shares a refresh already running and answers the standings revision, which rises whenever the leaderboard may have
   * changed.
   */
  refresh(): Promise<string> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null
      })
      return this.running
    }
    // A run already going may have read the changes before this caller's, so the caller waits for one more after it.
    this.queued ??= this.running
      .catch(() => undefined)
      .then(() => {
        this.queued = null
        return this.refresh()
      })
    return this.queued
  }

  private async run() {
    const factions = await this.factions()
    const ratings = ratingsVersion(factions)
    const claim = await this.repository.claimStandingsRefresh(this.holder, RESULTS_VERSION, ratings)
    if (claim.state !== 'claimed') return String(claim.standings)
    let { ratingsFrom, replays } = claim
    let changed = false
    const { cursor, battleIds } = await this.repository.battleChanges(claim.cursor)
    for (let at = 0; at < battleIds.length; at += BATCH) {
      const ids = battleIds.slice(at, at + BATCH)
      const results = (await this.repository.battlesByIds(ids)).flatMap((history) => storedResult(history) ?? [])
      const found = new Set(results.map((row) => row.battleId))
      const saved = await this.repository.saveBattleResults({ holder: this.holder, results, removed: ids.filter((id) => !found.has(id)) })
      ;({ ratingsFrom, replays } = saved)
      changed ||= saved.changed
    }
    if (ratingsFrom !== null) await this.replay(ratingsFrom, factions)
    return this.repository.finishStandingsRefresh({
      holder: this.holder,
      cursor,
      seen: claim.standings,
      results: RESULTS_VERSION,
      ratings,
      replayed: ratingsFrom !== null,
      replays,
      changed,
    })
  }

  private async replay(from: number, factions: readonly BattleFaction[]) {
    const factionsById = byId(factions)
    const stored: StoredResult[] = []
    for (let after = { at: from, id: '' }; ;) {
      const page = await this.repository.battleResultsAfter(after.at, after.id, RESULT_PAGE)
      stored.push(...page)
      const last = page.at(-1)
      if (!last || page.length < RESULT_PAGE) break
      after = { at: last.finishedAt, id: last.battleId }
    }
    const battles = counted(
      stored.map((row) => storedBattle(row, factionsById)),
      await this.repository.practiceOpponentIds(),
    )
    const held = new Map<string, Rated>()
    const playerIds = [...new Set(battles.flatMap((battle) => battle.playerIds))]
    for (let at = 0; at < playerIds.length; at += BATCH)
      for (const step of await this.repository.ratingsBefore(from, playerIds.slice(at, at + BATCH)))
        held.set(JSON.stringify([step.table, step.playerId]), {
          skill: rating({ mu: step.mu, sigma: step.sigma }),
          row: { ...newcomer(step.playerId).row, ...step, id: step.playerId, lastPlayed: step.finishedAt },
        })
    const steps: StandingStep[] = []
    for (const battle of battles) {
      const moved = new Map<string, { table: string; seat: number; rated: Rated }>()
      const changes = rateBattle(battle, (table, seat) => {
        const key = JSON.stringify([table, battle.playerIds[seat]])
        const rated = held.get(key) ?? newcomer(battle.playerIds[seat]!)
        held.set(key, rated)
        moved.set(key, { table, seat, rated })
        return rated
      })
      for (const { table, seat, rated } of moved.values()) {
        const { battles: played, won, lost, drawn, points } = rated.row
        steps.push({
          table,
          playerId: rated.row.id,
          battleId: battle.battleId,
          finishedAt: battle.lastActivity,
          mu: rated.skill.mu,
          sigma: rated.skill.sigma,
          rating: shownRating(rated.skill),
          change: table === OVERALL ? changes[seat]! : 0,
          battles: played,
          won,
          lost,
          drawn,
          points,
        })
      }
    }
    for (let at = 0; at === 0 || at < steps.length; at += STEP_WRITE)
      await this.repository.saveRatingSteps({ holder: this.holder, from, first: at === 0, steps: steps.slice(at, at + STEP_WRITE) })
  }
}

const ratingsVersions = new WeakMap<readonly BattleFaction[], string>()
/** Every read of a rating asks for it, and the armies stay one array until the catalogue changes. */
const ratingsVersion = (factions: readonly BattleFaction[]) =>
  remember(ratingsVersions, factions, () => {
    if (!factions.length) return `${RATINGS_VERSION}:`
    const armies = factions.map(({ id, displayName }) => [id, displayName]).toSorted(([one], [other]) => one!.localeCompare(other!))
    return `${RATINGS_VERSION}:${hash('sha256', JSON.stringify(armies)).slice(0, 16)}`
  })

function storedResult(history: BattleHistory) {
  const state = reduceBattle(...battleFoldArgs(history.players, history.log))
  if (state.status !== 'finished') return null
  const digest = battleDigest(state, history.log)
  const summary = battleSummary(history, digest, null, null, new Map())
  const result: BattleResult = {
    token: summary.token,
    playerIds: summary.playerIds,
    sides: summary.sides,
    scores: summary.scores,
    concededBy: summary.result?.concededBy ?? null,
    manual: Boolean(summary.settings.manual),
    // Only where it is one, so storing it changes no other result.
    ...(state.result?.reason === 'reported' ? { reported: true } : {}),
    built: state.players.map((player) =>
      player.roster?.built ? { catalogueId: player.roster.built.catalogueId, edition: player.roster.built.edition } : null,
    ),
    rosterIds: state.players.map((player) => player.roster?.id ?? null),
    rosterNames: state.players.map((player) => player.roster?.name ?? null),
    eventToken: digest.eventToken ?? null,
    sealedEventToken: digest.sealedEventToken ?? null,
  }
  return {
    battleId: history.battle.id,
    finishedAt: summary.lastActivity,
    result: JSON.stringify(result),
  }
}
