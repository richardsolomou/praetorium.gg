import { byId, chunks } from '../../core/collections'
import { battleFacetCounts, battleFilterActive, matchesBattle, type BattleFilter, type BattleOrder } from '../../core/battleFilter'
import { periodBounds } from '../../core/listFilter'
import { playedArmies, playedCopy, type PlayedArmy } from '../../core/playedArmies'
import { battleDigest } from '../../core/battleDigest'
import { sideDisposition } from '../../core/battleSides'
import { isPracticeSeat } from '../../core/newBattle'
import type { RosterPick } from '../../core/roster'
import type { BattlesCursor } from '../../contracts/battles'
import { battleSummary, type BattleFaction } from '../../shared/battleSummary'
import type { BattleMissionRules } from '../../shared/rules'
import type { StandingsRefresh } from '../standingsRefresh'
import type { BattleCard, BattleHistory, RepositoryPort } from '../productRepository'
import { foldHistory, mayWatch } from './battleHistory'
import { HeldRead } from '../heldRead'

/** A page of the battle list. History grows for an account's lifetime; a page does not. */
export const BATTLES_PAGE = 25
/** A page of a home-page feed. Small: every row on it costs a folded log, and the page shows three at once. */
const PUBLIC_BATTLES_PAGE = 10
const PLAYED_ARMY_BATTLES = 12
/** How far one filtered read walks a feed: enough to fill a page for most filters without tying up the product database. */
const FILTER_SCAN_BATTLES = 50
const FILTER_SCAN_PAGES = 6
/**
 * How far a feed's filter counts walk it, in the feed's largest pages: every battle a feed holds in its period, up to
 * this many, since a count that missed some battles could refuse a choice that finds one.
 */
const COUNT_SCAN_BATTLES = 500
const COUNT_SCAN_PAGES = 4
/** How long one walk of the played armies serves every reader's counts; they move only as battles finish. */
const PLAYED_COUNTS_HOLD_MS = 60_000
/** The public battles the Played walk reads at once, in the feed's largest pages. */
const PLAYED_COUNT_BATTLES = 500
/** `revision` is its battle's `battle_changes` revision when the army was read, which every change to the log or seats moves. */
type FieldedArmy = PlayedArmy & { battleId: string; revision: number }
/** What the Played tab counts of one army (`discoveryCounts`). */
type PlayedCountList = FieldedArmy['copied'] & {
  limit: number
  disposition: string | null
  result: FieldedArmy['outcome']['result']
  against: string[]
}
/** Everything pricing reads of a seat's army, from one fold of its battle's log, with the battle's revision read with it. */
export type FieldedPicks = {
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  pointsBudget: number | null
  waivedRules: NonNullable<PlayedArmy['waivedRules']>
  picks: RosterPick[]
  playedAt: number
  revision: number
}
type ListedArmy = FieldedArmy & { activityAt: number }
/** Which page of a battle feed to read: up to `limit` battles older than `before`. */
export type FeedPage = { limit: number; before?: BattlesCursor | null; order?: BattleOrder }
/** One page of a battle feed, older than `before`. */
type FeedRead = (page: FeedPage) => Promise<{
  battles: BattleCard[]
  nextCursor: BattlesCursor | null
}>

/** What each seat of a battle fielded, by `<battle token>:<player ID>`, from `state`, the fold of its log. */
function fieldedIn(history: BattleHistory & { revision: number }, state: ReturnType<typeof foldHistory>) {
  const fielded = new Map<string, FieldedPicks>()
  const { revision } = history
  const lastAt = history.log.at(-1)?.at
  for (const player of state.players) {
    const built = player.roster?.built
    const playedAt = player.roster?.fieldedAt ?? lastAt ?? history.battle.createdAt
    if (built?.picks)
      fielded.set(`${history.battle.token}:${player.id}`, {
        // The Unit filter and pricing read the same copy of what the log fielded.
        ...playedCopy({ ...built, picks: built.picks }, playedAt),
        // The card the side played, as the digest lists it.
        disposition: sideDisposition(state, player.side) ?? built.disposition,
        limit: built.limit,
        pointsBudget: built.pointsBudget ?? null,
        waivedRules: built.waivedRules ?? [],
        playedAt,
        revision,
      })
  }
  return fielded
}

export class BattleFeedService {
  private readonly playedCounted = new HeldRead<{ seated: readonly string[]; list: PlayedCountList }[]>(PLAYED_COUNTS_HOLD_MS, () =>
    this.clock(),
  )

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly standingsRefresh: StandingsRefresh,
  ) {}

  /**
   * A user's battles with their current state, read from each one's digest.
   *
   * The digests arrive with the seats, so the cost of this page does not grow by a
   * round trip for every battle the player has ever opened.
   */
  async battles(
    userId: string,
    rules?: BattleMissionRules | null,
    page?: { limit: number; before?: BattlesCursor | null; withUserId?: string; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    if (battleFilterActive(page?.filter)) {
      const found = await this.filteredFeed((read) => this.repository.battlesByUser(userId, read), page, userId, rules, factions)
      return { ...found, battles: await this.withRatingChanges(found.battles) }
    }
    const { battles: histories, nextCursor } = await this.repository.battlesByUser(userId, page)
    return { battles: await this.withRatingChanges(this.battleSummaries(histories, userId, rules, factions)), nextCursor }
  }

  /**
   * The battles anyone may watch, for the home page.
   *
   * Read with no viewer, the same as a sealed event's list: a reader with no
   * seat is told what a spectator of any one of these would be told, and nothing
   * in a summary is hidden from a spectator anyway.
   */
  async publicBattles(
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    page?: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    const limit = page?.limit ?? PUBLIC_BATTLES_PAGE
    if (battleFilterActive(page?.filter))
      return this.filteredFeed(
        (read) => this.repository.publicBattles({ ...read, viewerId }),
        { ...page, limit },
        viewerId,
        rules,
        factions,
      )
    const { battles: histories, nextCursor } = await this.repository.publicBattles({
      limit,
      before: page?.before,
      order: page?.order,
      viewerId,
    })
    return { battles: this.battleSummaries(histories, viewerId, rules, factions), nextCursor }
  }

  /**
   * One page of a feed's matches, walking its stored order because whether a battle matches is only known from its digest.
   *
   * The walk is bounded, so a rare match can return a short or empty page; its cursor continues from where the walk stopped.
   * `perspective` is whose seat a result or "their army" is read from, which on a profile is its player's rather than the reader's.
   */
  async filteredFeed(
    read: FeedRead,
    page: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder } | undefined,
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    factions: readonly BattleFaction[] = [],
    perspective: string | null = viewerId,
  ) {
    const filter = page?.filter ?? {}
    const wanted = page!.limit ?? BATTLES_PAGE
    const now = this.clock()
    const bounds = periodBounds(filter, now)
    const factionsById = byId(factions)
    const kept: ReturnType<typeof battleSummary>[] = []
    const order = page!.order
    const edge = order === 'oldest' ? bounds.from : bounds.to
    let cursor = page!.before ?? (edge === undefined ? undefined : { at: edge, id: '' })
    const pastPeriod = (at: number) =>
      order === 'oldest' ? bounds.to !== undefined && at >= bounds.to : bounds.from !== undefined && at < bounds.from
    for (let walked = 0; walked < FILTER_SCAN_PAGES; walked++) {
      const { battles, nextCursor } = await read({ limit: FILTER_SCAN_BATTLES, before: cursor, order })
      for (const [index, history] of battles.entries()) {
        const summary = battleSummary(history, history.digest, viewerId, rules, factionsById)
        if (!matchesBattle(summary, filter, perspective, history.at, now)) continue
        kept.push(summary)
        if (kept.length === wanted)
          return { battles: kept, nextCursor: index < battles.length - 1 || nextCursor ? { at: history.at, id: history.battle.id } : null }
      }
      if (!nextCursor || pastPeriod(nextCursor.at)) return { battles: kept, nextCursor: null }
      cursor = nextCursor
    }
    return { battles: kept, nextCursor: cursor ?? null }
  }

  /**
   * How many battles of a feed each filter value would show beside the rest of `filter`, read from `perspective`'s seat
   * as `filteredFeed` reads them, over every battle the feed holds in the filter's period. Null when the feed holds more
   * than one count walks, so no choice is refused on a count that missed battles.
   */
  async feedCounts(
    read: FeedRead,
    filter: BattleFilter,
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    factions: readonly BattleFaction[] = [],
    perspective: string | null = viewerId,
  ) {
    const now = this.clock()
    const bounds = periodBounds(filter, now)
    const factionsById = byId(factions)
    const battles: { battle: ReturnType<typeof battleSummary>; at: number }[] = []
    let cursor: BattlesCursor | undefined = bounds.to === undefined ? undefined : { at: bounds.to, id: '' }
    for (let walked = 0; walked < COUNT_SCAN_PAGES; walked++) {
      const { battles: page, nextCursor } = await read({ limit: COUNT_SCAN_BATTLES, before: cursor })
      for (const history of page)
        battles.push({ battle: battleSummary(history, history.digest, viewerId, rules, factionsById), at: history.at })
      if (!nextCursor || (bounds.from !== undefined && nextCursor.at < bounds.from))
        return battleFacetCounts(battles, filter, perspective, now)
      cursor = nextCursor
    }
    return null
  }

  /** `feedCounts` of a user's own battles. */
  battleCounts(userId: string, filter: BattleFilter, rules?: BattleMissionRules | null, factions?: readonly BattleFaction[]) {
    return this.feedCounts((read) => this.repository.battlesByUser(userId, read), filter, userId, rules, factions)
  }

  /** `feedCounts` of the battles anyone may watch, less the reader's own, as `publicBattles` lists them. */
  publicBattleCounts(
    viewerId: string | null,
    filter: BattleFilter,
    rules?: BattleMissionRules | null,
    factions?: readonly BattleFaction[],
  ) {
    return this.feedCounts((read) => this.repository.publicBattles({ ...read, viewerId }), filter, viewerId, rules, factions)
  }

  /** `feedCounts` of the battles a user's friends are in and they are not. */
  friendBattleCounts(userId: string, filter: BattleFilter, rules?: BattleMissionRules | null, factions?: readonly BattleFaction[]) {
    return this.feedCounts((read) => this.repository.battlesByFriends(userId, read), filter, userId, rules, factions)
  }

  /**
   * The armies finished public battles fielded, read without the feed's hold. A filtered read keeps walking older
   * battles until it has a page of matches or reaches the walk's limit; its cursor continues either way.
   */
  async playedArmies(
    viewerId: string | null,
    before?: BattlesCursor | null,
    factions: readonly BattleFaction[] = [],
    accepts?: (armies: ListedArmy[]) => ListedArmy[] | Promise<ListedArmy[]>,
  ) {
    const armies: ListedArmy[] = []
    const factionsById = byId(factions)
    let cursor = before
    for (let walked = 0; walked < (accepts ? FILTER_SCAN_PAGES : 1); walked++) {
      const { battles: histories, nextCursor } = await this.repository.publicBattles({
        limit: PLAYED_ARMY_BATTLES,
        before: cursor,
        viewerId,
      })
      const fielded = histories.flatMap((card) =>
        playedArmies(card, card.digest, battleSummary(card, card.digest, null, null, factionsById)).map((army) => ({
          ...army,
          battleId: card.battle.id,
          revision: card.revision,
          activityAt: card.at,
        })),
      )
      armies.push(...(accepts ? await accepts(fielded) : fielded))
      cursor = nextCursor ?? undefined
      if (!cursor || armies.length >= PLAYED_ARMY_BATTLES) break
    }
    return { armies, nextCursor: cursor ?? null }
  }

  /**
   * What the Played tab counts of every army the public battles fielded, less the battles this reader sat in, which their
   * own feed leaves out. One walk of the whole feed keeps only these few fields of each army and serves every reader for a
   * minute; null when the walk this reader joined finished after its minute.
   */
  async playedCountLists(viewerId: string | null, factions: readonly BattleFaction[] = []) {
    const held = await this.playedCounted.read(() => this.countPlayedArmies(factions))
    return held && held.value.flatMap(({ seated, list }) => (viewerId && seated.includes(viewerId) ? [] : [list]))
  }

  private async countPlayedArmies(factions: readonly BattleFaction[]) {
    const lists: { seated: readonly string[]; list: PlayedCountList }[] = []
    for await (const { armies } of this.playedArmyPages(factions))
      for (const { seated, army } of armies)
        lists.push({
          seated,
          list: {
            ...army.copied,
            limit: army.limit,
            disposition: army.disposition,
            result: army.outcome.result,
            against: army.against,
          },
        })
    return lists
  }

  /**
   * Every army the public battles fielded, read from their digests a page of battles at a time with who sat in each;
   * uncapped, since it reads no battle log. `shared: false` reads every page past the shared answer cache, which can
   * briefly hold one from before a battle finished.
   */
  async *playedArmyPages(factions: readonly BattleFaction[], shared = true) {
    const factionsById = byId(factions)
    let before: BattlesCursor | undefined
    do {
      const { battles, nextCursor } = await this.repository.publicBattles({ limit: PLAYED_COUNT_BATTLES, before, viewerId: null }, shared)
      const armies: { seated: readonly string[]; army: FieldedArmy }[] = []
      for (const card of battles) {
        const seated = card.players.map((player) => player.id)
        for (const army of playedArmies(card, card.digest, battleSummary(card, card.digest, null, null, factionsById)))
          armies.push({ seated, army: { ...army, battleId: card.battle.id, revision: card.revision } })
      }
      yield { armies }
      before = nextCursor ?? undefined
    } while (before)
  }

  /** One army from a finished battle with the picks it fielded, or nothing. */
  async playedArmy(token: string, playerId: string, discover?: { viewerId: string | null; factions?: ReadonlyMap<string, BattleFaction> }) {
    const history = await this.repository.battleHistoryByToken(token)
    if (!history || !mayWatch(history)) return null
    if (discover?.viewerId && history.players.some((player) => player.id === discover.viewerId)) return null
    const state = foldHistory(history)
    const digest = battleDigest(state, history.log)
    if (discover && history.players.some(isPracticeSeat)) return null
    const army = playedArmies(history, digest, battleSummary(history, digest, null, null, discover?.factions ?? new Map())).find(
      (played) => played.player.id === playerId,
    )
    const roster = state.players.find((player) => player.id === playerId)?.roster
    const built = roster?.built
    // Copied as the rules version it was fielded under, not the one when the battle ended.
    return army && built?.picks ? { ...army, copy: playedCopy({ ...built, picks: built.picks }, roster?.fieldedAt ?? army.playedAt) } : null
  }

  /**
   * Each army as its battle's log builds it now, or null when the public feed no longer shows `viewerId` that battle as
   * played or its log no longer seats the player; a caller drops those armies. The revision differs from the army's own
   * when the battle changed since its digest was read.
   */
  async playedArmyPicks(armies: readonly FieldedArmy[], viewerId: string | null) {
    if (!armies.length) return []
    const ids = [...new Set(armies.map((army) => army.battleId))]
    const histories = await this.repository.playedBattlesByIds(ids, viewerId)
    const fielded = new Map(histories.flatMap((history) => [...fieldedIn(history, foldHistory(history))]))
    return armies.map((army) => fielded.get(`${army.battle}:${army.player.id}`) ?? null)
  }

  /**
   * Every army those of these battles the public feed shows as played fielded, as their digests list them, each with
   * what its log built, from one read and fold of each log; at most 500 battles.
   */
  async playedArmiesIn(battleIds: readonly string[]) {
    const histories = await this.repository.playedBattlesByIds(battleIds, null)
    return histories.flatMap((history) => {
      const state = foldHistory(history)
      const digest = battleDigest(state, history.log)
      const fielded = fieldedIn(history, state)
      // No factions: they name the outcome's sides for display only, never what an army fielded or its key.
      return playedArmies(history, digest, battleSummary(history, digest, null, null, new Map())).flatMap((army) => {
        const picks = fielded.get(`${army.battle}:${army.player.id}`)
        return picks ? [{ army: { ...army, battleId: history.battle.id, revision: history.revision }, fielded: picks }] : []
      })
    })
  }

  /** The battles this player's friends are in and they are not. */
  async friendBattles(
    userId: string,
    rules?: BattleMissionRules | null,
    page?: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    const limit = page?.limit ?? PUBLIC_BATTLES_PAGE
    if (battleFilterActive(page?.filter))
      return this.filteredFeed((read) => this.repository.battlesByFriends(userId, read), { ...page, limit }, userId, rules, factions)
    const { battles: histories, nextCursor } = await this.repository.battlesByFriends(userId, {
      limit,
      before: page?.before,
      order: page?.order,
    })
    return { battles: this.battleSummaries(histories, userId, rules, factions), nextCursor }
  }

  /** Each battle with how far it moved each player's overall rating, from the leaderboard's stored ratings. */
  async withRatingChanges<T extends { token: string; status: string }>(
    battles: T[],
  ): Promise<(T & { ratingChanges?: Readonly<Record<string, number>> })[]> {
    const finished = battles.flatMap((battle) => (battle.status === 'finished' ? [battle.token] : []))
    const changes = new Map<string, Readonly<Record<string, number>>>()
    for (const batch of chunks(finished, 500))
      for (const row of await this.standingsRefresh.read(
        (versions) => this.repository.currentStandingsView('changes', { tokens: batch }, versions),
        () => this.repository.ratingChanges(batch),
      ))
        changes.set(row.token, row.changes)
    return battles.map((battle) => {
      const ratingChanges = changes.get(battle.token)
      return ratingChanges ? { ...battle, ratingChanges } : battle
    })
  }

  battleSummaries(
    histories: readonly BattleCard[],
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    factions: readonly BattleFaction[] = [],
  ) {
    const factionsById = byId(factions)
    return histories.map((history) => battleSummary(history, history.digest, viewerId, rules, factionsById))
  }
}
