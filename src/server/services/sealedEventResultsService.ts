import { battleFilterActive, type BattleFilter, type BattleOrder } from '../../core/battleFilter'
import { battleOutcome, sideScore, type StandingBattle } from '../../core/standings'
import { swissPairings, swissStandings, type SwissTable } from '../../core/swiss'
import { squadSwissMatches } from '../../core/squad'
import { swissRound } from '../../core/sealedEvent'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT, sealedEventResults } from '../../core/sealedEventResults'
import type { BattlesCursor } from '../../contracts/battles'
import type { BattleFaction } from '../../shared/battleSummary'
import type { Notifier } from '../pushNotifier'
import type { BattleMissionRules } from '../../shared/rules'
import type { RepositoryPort } from '../productRepository'
import type { BattleFeedService, FeedPage } from './battleFeedService'
import { foldHistory, mayWatch, mustFindBattle, reportScore } from './battleHistory'
import type { SealedEventService } from './sealedEventService'

export class SealedEventResultsService {
  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly notifier: Notifier,
    private readonly sealedEventService: SealedEventService,
    private readonly battleFeedService: BattleFeedService,
  ) {}

  async sealedEventBattles(
    sealedEventToken: string,
    eventToken: string,
    page: { limit: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    rules?: BattleMissionRules | null,
    factions?: readonly BattleFaction[],
    viewerId: string | null = null,
  ) {
    if (battleFilterActive(page.filter))
      return this.battleFeedService.filteredFeed(this.eventFeed(sealedEventToken, eventToken, viewerId), page, viewerId, rules, factions)
    const { battles: histories, nextCursor } = await this.repository.battlesBySealedEvent(sealedEventToken, eventToken, {
      ...page,
      viewerId,
    })
    return {
      battles: this.battleFeedService.battleSummaries(
        histories.filter((history) => mayWatch(history)),
        viewerId,
        rules,
        factions,
      ),
      nextCursor,
    }
  }

  /** How many of a sealed event's battles this reader may watch each filter value would show; null past one count's walk. */
  sealedEventBattleCounts(
    sealedEventToken: string,
    eventToken: string,
    filter: BattleFilter,
    rules?: BattleMissionRules | null,
    factions?: readonly BattleFaction[],
    viewerId: string | null = null,
  ) {
    return this.battleFeedService.feedCounts(this.eventFeed(sealedEventToken, eventToken, viewerId), filter, viewerId, rules, factions)
  }

  /** A page of a sealed event's battles, those this reader may watch. */
  private eventFeed(sealedEventToken: string, eventToken: string, viewerId: string | null) {
    return async (read: FeedPage) => {
      const found = await this.repository.battlesBySealedEvent(sealedEventToken, eventToken, { ...read, viewerId })
      return { ...found, battles: found.battles.filter((history) => mayWatch(history)) }
    }
  }

  /** An event's players, teams and pairings, without the lists they sealed, which no table reads and most of an event's rows hold. */
  private tablesOf(token: string, viewerId: string | null, eventToken: string): Promise<SwissSnapshot | null> {
    return this.sealedEventService.sealedEvent(token, viewerId, eventToken, [], false)
  }

  /** A revealed event's results table and who has met whom, from the battles this reader may watch. */
  async sealedEventResults(
    sealedEventToken: string,
    eventToken: string,
    rules?: BattleMissionRules | null,
    factions?: readonly BattleFaction[],
    viewerId: string | null = null,
    includeTableBattles = false,
  ) {
    const first = await this.tablesOf(sealedEventToken, viewerId, eventToken)
    if (!first?.revealedAt) return null
    const readBattles = () =>
      this.sealedEventBattles(sealedEventToken, eventToken, { limit: SEALED_EVENT_RESULTS_BATTLE_LIMIT }, rules, factions, viewerId)
    let sealedEvent = first
    let read = await readBattles()
    // A withdrawal unlinks its player's battle, which can then finish: read between the event and its battles, that battle
    // would still sit at the old table and hand the withdrawn player a win. So a Swiss event reads its pairings again after
    // the battles, and trusts the battles only when nothing changed around them, retrying once before it gives no tables.
    let torn = false
    if (sealedEvent.rounds !== null)
      for (let attempt = 1; ; attempt++) {
        const after = await this.tablesOf(sealedEventToken, viewerId, eventToken)
        if (!after?.revealedAt) return null
        if (sameSwissSnapshot(sealedEvent, after)) break
        if (attempt === 2) {
          torn = true
          break
        }
        sealedEvent = after
        read = await readBattles()
      }
    const { battles, nextCursor } = read
    const entrantIds = sealedEvent.entries.filter((entry) => entry.status === 'accepted').map((entry) => entry.userId)
    const { teams } = sealedEvent
    // One read of every table serves the standings, the team meetings and the rounds export alike.
    const tables = swissMatches(sealedEvent.pairings, battles, nextCursor !== null)
    const meetings = teams ? squadSwissMatches(sealedEvent.squadMatches, tables, teams.size, teams.scoring) : []
    const swissRounds = sealedEvent.rounds !== null
    const exportable = swissRounds && !torn
    const teamName = (squadId: string | null | undefined) => sealedEvent.squads.find((squad) => squad.id === squadId)?.name ?? null
    return {
      ...sealedEventResults(entrantIds, battles),
      ...(includeTableBattles && sealedEvent.organizer ? { battles } : {}),
      teams: teams
        ? swissStandings(
            sealedEvent.squads.map((squad) => squad.id),
            meetings,
            new Set(),
            sealedEvent.scheduleFirst,
          )
        : null,
      meetings,
      swiss: swissRounds ? swissStandings(entrantIds, tables, droppedIds(sealedEvent.entries), sealedEvent.scheduleFirst) : null,
      tables: exportable ? tables : null,
      // Who sits at those tables and which teams sat out, from the same read, so a rounds export names every seat as the
      // tables stood: a second read could land either side of a withdrawal.
      entrants: exportable
        ? sealedEvent.entries.map((entry) => ({
            userId: entry.userId,
            name: entry.name,
            dropped: entry.dropped,
            team: teams ? teamName(entry.squadId) : null,
          }))
        : null,
      teamByes:
        exportable && teams
          ? sealedEvent.squadMatches
              .filter((match) => match.bId === null)
              .map((match) => ({ round: match.round, team: teamName(match.aId) }))
          : null,
      partial: nextCursor !== null,
    }
  }

  /** Pairs the next Swiss round from the results so far. */
  async pairSealedEventRound(sealedEventToken: string, eventToken: string | undefined, userId: string) {
    const sealedEvent = await this.sealedEventService.sealedEvent(sealedEventToken, userId, eventToken)
    if (!sealedEvent) throw new Response('no such tournament', { status: 404 })
    if (sealedEvent.rounds === null || !sealedEvent.revealedAt) throw new Response('pair rounds once the rosters are out', { status: 409 })
    const { battles, nextCursor } = await this.sealedEventBattles(
      sealedEventToken,
      sealedEvent.eventToken,
      { limit: SEALED_EVENT_RESULTS_BATTLE_LIMIT },
      null,
      [],
      userId,
    )
    // A battle past the read limit would read as unplayed and skew every score the pairing depends on.
    if (nextCursor !== null) throw new Response('this tournament has too many battles to pair its next round', { status: 409 })
    const players = sealedEvent.entries.filter((entry) => entry.status === 'accepted' && entry.submitted).map((entry) => entry.userId)
    const { teams } = sealedEvent
    // A team tournament pairs its teams, whose meetings then pair their own players.
    const pairs = teams
      ? swissPairings(
          sealedEvent.squads.map((squad) => squad.id),
          squadSwissMatches(sealedEvent.squadMatches, swissMatches(sealedEvent.pairings, battles, false), teams.size, teams.scoring),
          Math.random,
        )
      : swissPairings(players, swissMatches(sealedEvent.pairings, battles, false), Math.random, droppedIds(sealedEvent.entries))
    const round = swissRound(sealedEvent) + 1
    const result = await this.repository.pairSealedEventRound({
      token: sealedEventToken,
      eventToken: sealedEvent.eventToken,
      ownerId: userId,
      round,
      pairs,
    })
    if (result === 'paired') {
      this.notifier.notify([
        {
          kind: 'sealed-event-round-paired',
          actorId: userId,
          recipientIds: players,
          sealedEventToken,
          eventToken: sealedEvent.eventToken,
          round,
        },
      ])
      return { round }
    }
    if (result === 'forbidden') throw new Response('only the organizer pairs rounds', { status: 403 })
    if (result === 'not-ready') throw new Response('every table must finish its battle before the next round', { status: 409 })
    if (result === 'missing') throw new Response('no such tournament', { status: 404 })
    throw new Response('the round changed while it was being paired; try again', { status: 409 })
  }

  /**
   * Reopens a finished Swiss table for one of its event's organizers, who need not have played it, so its players can
   * correct the result. The standings follow the corrected result; no round is paired again.
   */
  async reopenSwissTable(sealedEventToken: string, eventToken: string | undefined, battleToken: string, userId: string) {
    const sealedEvent = await this.sealedEventService.sealedEvent(sealedEventToken, userId, eventToken)
    if (!sealedEvent) throw new Response('no such tournament', { status: 404 })
    if (!sealedEvent.organizer) throw new Response('only the organizer can reopen a result', { status: 403 })
    if (!sealedEvent.pairings.some((pairing) => pairing.battleToken === battleToken))
      throw new Response('no such table in this tournament', { status: 404 })
    const history = await mustFindBattle(this.repository, battleToken)
    const { result } = await this.repository.submit({
      battleId: history.battle.id,
      userId,
      expectedSeq: foldHistory(history).seq,
      command: { kind: 'reopen-battle' },
      now: this.clock(),
      snapshot: { seats: history.players, log: history.log },
      organizer: true,
    })
    return { battleId: history.battle.id, result }
  }

  /** Records a table's final score. A table nobody has started gets its battle now, seated as the pairing is. */
  async reportTableResult(
    sealedEventToken: string,
    eventToken: string | undefined,
    round: number,
    table: number,
    vp: [number, number],
    missionPackId: string | null,
    userId: string,
    { expectedPlayers, organizerOnly = false }: { expectedPlayers?: [string, string]; organizerOnly?: boolean } = {},
  ) {
    const sealedEvent = await this.sealedEventService.sealedEvent(sealedEventToken, userId, eventToken)
    if (!sealedEvent) throw new Response('no such tournament', { status: 404 })
    if (organizerOnly && !sealedEvent.organizer)
      throw new Response('Only a tournament organizer can report another table’s result.', { status: 403 })
    const pairing = sealedEvent.pairings.find((candidate) => candidate.round === round && candidate.table === table)
    if (!pairing?.bId) throw new Response('no such table in this tournament', { status: 404 })
    if (!sealedEvent.organizer && userId !== pairing.aId && userId !== pairing.bId)
      throw new Response('only the organizer or the table’s players can report its score', { status: 403 })
    if (expectedPlayers && (pairing.aId !== expectedPlayers[0] || pairing.bId !== expectedPlayers[1]))
      throw new Response('The table’s players changed. Read get_my_event again.', { status: 409 })
    const token =
      pairing.battleToken ??
      (
        await this.sealedEventService.createSealedEventBattle(
          pairing.aId,
          sealedEventToken,
          pairing.bId,
          missionPackId,
          sealedEvent.eventToken,
          undefined,
          undefined,
          undefined,
          undefined,
          true,
        )
      ).token
    await reportScore(this.repository, {
      token,
      players: [pairing.aId, pairing.bId],
      vp,
      userId,
      organizer: sealedEvent.organizer,
      now: this.clock(),
    })
  }
}

type SealedEventRead = NonNullable<Awaited<ReturnType<SealedEventService['sealedEvent']>>>
type SwissSnapshot = Pick<
  SealedEventRead,
  'revealedAt' | 'rounds' | 'scheduleFirst' | 'organizer' | 'teams' | 'squads' | 'squadMatches' | 'pairings'
> & {
  entries: Pick<SealedEventRead['entries'][number], 'userId' | 'name' | 'status' | 'dropped' | 'squadId'>[]
}

/** Whether two lists hold the same rows, in order, by `keys`. */
const sameRows = <Row>(one: readonly Row[], other: readonly Row[], keys: readonly (keyof Row)[]) =>
  one.length === other.length && one.every((row, index) => keys.every((key) => row[key] === other[index]?.[key]))

/** Whether two reads of a Swiss event agree on everything its tables are built from: pairings, drops, teams and their byes. */
function sameSwissSnapshot(before: SwissSnapshot, after: SwissSnapshot) {
  return (
    before.rounds === after.rounds &&
    sameRows(before.pairings, after.pairings, ['round', 'table', 'aId', 'bId', 'battleToken']) &&
    sameRows(before.entries, after.entries, ['userId', 'status', 'dropped', 'squadId', 'name']) &&
    sameRows(before.squadMatches, after.squadMatches, ['round', 'aId', 'bId']) &&
    sameRows(before.squads, after.squads, ['id', 'name'])
  )
}

const droppedIds = (entries: readonly { userId: string; dropped: boolean }[]) =>
  new Set(entries.filter((entry) => entry.dropped).map((entry) => entry.userId))

/**
 * Each paired table as a Swiss result, read from the battle it started, and how far that battle has got; a table still
 * playing has no outcome yet. When the read of `battles` was `capped`, a linked battle it left out is `unavailable` rather
 * than unplayed; an uncapped read holds every battle, so one missing from it was deleted and the table is not started.
 */
export function swissMatches(
  pairings: readonly { round: number; table: number; aId: string; bId: string | null; battleToken: string | null }[],
  battles: readonly (StandingBattle & { token: string })[],
  capped: boolean,
): SwissTable[] {
  const byToken = new Map(battles.map((battle) => [battle.token, battle]))
  return pairings.map((pairing): SwissTable => {
    const seats = { round: pairing.round, table: pairing.table, a: pairing.aId, b: pairing.bId }
    const unscored = { outcome: null, vp: [0, 0] as const }
    if (!pairing.battleToken || !pairing.bId) return { ...seats, ...unscored, status: 'not-started' }
    const battle = byToken.get(pairing.battleToken)
    if (!battle) return { ...seats, ...unscored, status: capped ? 'unavailable' : 'not-started' }
    if (battle.status !== 'finished') return { ...seats, ...unscored, status: battle.status }
    const sideA = battle.sides[battle.playerIds.indexOf(pairing.aId)] ?? 0
    const sideB = battle.sides[battle.playerIds.indexOf(pairing.bId)] ?? 1
    const outcome = battleOutcome(battle, sideA)
    return {
      ...seats,
      status: 'finished',
      outcome: outcome === 'won' ? 'a' : outcome === 'lost' ? 'b' : 'draw',
      vp: [sideScore(battle, sideA), sideScore(battle, sideB)],
    }
  })
}
