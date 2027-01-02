import { byId, chunks, groupBy } from '../../core/collections'
import { battleFacetCounts, battleFilterActive, matchesBattle, type BattleFilter, type BattleOrder } from '../../core/battleFilter'
import { periodBounds } from '../../core/listFilter'
import { playedArmies, playedCopy, type PlayedArmy } from '../../core/playedArmies'
import { battleDigest } from '../../core/battleDigest'
import { sideDisposition } from '../../core/battleSides'
import { isGuestSeat, isPracticeSeat } from '../../core/newBattle'
import type { RosterPick } from '../../core/roster'
import type { BattlesCursor } from '../../contracts/battles'
import { battleSummary, type BattleFaction } from '../../shared/battleSummary'
import type { BattleMissionRules } from '../../shared/rules'
import type { StandingsRefresh } from '../standingsRefresh'
import type { BattleCard, BattleHistory, RepositoryPort } from '../productRepository'
import { foldHistory, mayWatch } from './battleHistory'
import { HeldRead } from '../heldRead'

export const BATTLES_PAGE = 25
/** Small: every row costs a folded log, and the home page shows three feeds at once. */
const PUBLIC_BATTLES_PAGE = 10
const PLAYED_ARMY_BATTLES = 12
/** Enough to fill a page for most filters without tying up the product database. */
const FILTER_SCAN_BATTLES = 50
const FILTER_SCAN_PAGES = 6
/** In the feed's largest pages, since a count that missed some battles could refuse a choice that finds one. */
const COUNT_SCAN_BATTLES = 500
const COUNT_SCAN_PAGES = 4
/** The counts move only as battles finish. */
const PLAYED_COUNTS_HOLD_MS = 60_000
const PLAYED_COUNT_BATTLES = 500
/** `revision` is the battle's `battle_changes` revision, which every change to its log or seats moves. */
type FieldedArmy = PlayedArmy & { battleId: string; revision: number }
type WalkedBattle = {
  revision: number
  players: { id: string; name: string; colour: string | null }[]
  armies: { seated: readonly string[]; army: FieldedArmy }[]
}
type PlayedCountList = FieldedArmy['copied'] & {
  limit: number
  disposition: string | null
  result: FieldedArmy['outcome']['result']
  against: string[]
}
/** Everything pricing reads of a seat's army, from one fold of its battle's log. */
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
export type FeedPage = { limit: number; before?: BattlesCursor | null; order?: BattleOrder }
type FeedRead = (page: FeedPage) => Promise<{
  battles: BattleCard[]
  nextCursor: BattlesCursor | null
}>

/** Keyed by `<battle token>:<player ID>`. */
function fieldedIn(history: BattleHistory & { revision: number }, state: ReturnType<typeof foldHistory>) {
  const fielded = new Map<string, FieldedPicks>()
  const { revision } = history
  const lastAt = history.log.at(-1)?.at
  for (const player of state.players) {
    const built = player.roster?.built
    const playedAt = player.roster?.fieldedAt ?? lastAt ?? history.battle.createdAt
    if (built?.picks)
      fielded.set(`${history.battle.token}:${player.id}`, {
        ...playedCopy({ ...built, picks: built.picks }, playedAt),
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

  private walked: { factions: readonly BattleFaction[]; battles: Map<string, WalkedBattle> } = { factions: [], battles: new Map() }

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly standingsRefresh: StandingsRefresh,
  ) {}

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

  async publicBattles(
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    page?: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    return this.feedPage((read) => this.repository.publicBattles({ ...read, viewerId }), viewerId, rules, page, factions)
  }

  private async feedPage(
    read: FeedRead,
    viewerId: string | null,
    rules?: BattleMissionRules | null,
    page?: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    const limit = page?.limit ?? PUBLIC_BATTLES_PAGE
    if (battleFilterActive(page?.filter)) return this.filteredFeed(read, { ...page, limit }, viewerId, rules, factions)
    const { battles: histories, nextCursor } = await read({ limit, before: page?.before, order: page?.order })
    return { battles: this.battleSummaries(histories, viewerId, rules, factions), nextCursor }
  }

  /**
   * Walks the feed in its stored order, since only a digest tells whether a battle matches; the walk is bounded, so a rare match
   * can return a short or empty page whose cursor continues from where it stopped.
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

  /** Null when the feed holds more than one count walks, so no choice is refused on a count that missed battles. */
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

  battleCounts(userId: string, filter: BattleFilter, rules?: BattleMissionRules | null, factions?: readonly BattleFaction[]) {
    return this.feedCounts((read) => this.repository.battlesByUser(userId, read), filter, userId, rules, factions)
  }

  publicBattleCounts(
    viewerId: string | null,
    filter: BattleFilter,
    rules?: BattleMissionRules | null,
    factions?: readonly BattleFaction[],
  ) {
    return this.feedCounts((read) => this.repository.publicBattles({ ...read, viewerId }), filter, viewerId, rules, factions)
  }

  friendBattleCounts(userId: string, filter: BattleFilter, rules?: BattleMissionRules | null, factions?: readonly BattleFaction[]) {
    return this.feedCounts((read) => this.repository.battlesByFriends(userId, read), filter, userId, rules, factions)
  }

  /**
   * A filtered read walks older battles, a page's worth and then all the rest at once, until it has a page of matches or reaches
   * the walk's limit; its cursor continues either way.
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
    for (const pages of accepts ? [1, FILTER_SCAN_PAGES - 1] : [1]) {
      const { battles, nextCursor } = await this.repository.publicBattles({
        limit: PLAYED_ARMY_BATTLES * pages,
        before: cursor,
        viewerId,
      })
      cursor = nextCursor ?? undefined
      if (!battles.length && !cursor) break
      const fielded = battles.flatMap((card) =>
        playedArmies(card, card.digest, battleSummary(card, card.digest, null, null, factionsById)).map((army) => ({
          ...army,
          battleId: card.battle.id,
          revision: card.revision,
          activityAt: card.at,
        })),
      )
      const accepted = groupBy(accepts ? await accepts(fielded) : fielded, ({ battleId }) => battleId)
      for (const [page, listed] of chunks(battles, PLAYED_ARMY_BATTLES).entries()) {
        armies.push(...listed.flatMap(({ battle }) => accepted.get(battle.id) ?? []))
        const last = listed.at(-1)!
        const more = (page + 1) * PLAYED_ARMY_BATTLES < battles.length
        cursor = more ? { at: last.at, id: last.battle.id } : (nextCursor ?? undefined)
        if (!cursor || armies.length >= PLAYED_ARMY_BATTLES) return { armies, nextCursor: cursor ?? null }
      }
    }
    return { armies, nextCursor: cursor ?? null }
  }

  /**
   * One walk of the whole feed serves every reader for a minute, less the battles they sat in; null when the walk this reader
   * joined finished after its minute.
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
   * Uncapped, since it reads digests and no battle log, and only those of battles changed since the last walk; an army whose
   * battle and player's name stay the same is the same object each time, so a reader can hold what it works out from it.
   */
  async *playedArmyPages(factions: readonly BattleFaction[]) {
    if (this.walked.factions !== factions) this.walked = { factions, battles: new Map() }
    const { battles: known } = this.walked
    const factionsById = byId(factions)
    const listed = await this.repository.playedBattleRevisions()
    const ids = new Set(listed.map(({ battleId }) => battleId))
    for (const battleId of known.keys()) if (!ids.has(battleId)) known.delete(battleId)
    // Read every time, as a player can change their name without touching a battle.
    const profiles = await this.repository.profilesByIds([...known.values()].flatMap(({ players }) => players.map(({ id }) => id)))
    const named = ({ id, name, colour }: WalkedBattle['players'][number]) => {
      const profile = profiles.get(id)
      return profile ? profile.name === name && profile.colour === colour : isGuestSeat(id)
    }
    for (const page of chunks(listed, PLAYED_COUNT_BATTLES)) {
      const walked = new Map<string, WalkedBattle>()
      for (const { battleId, revision } of page) {
        const held = known.get(battleId)
        if (held?.revision === revision && held.players.every(named)) walked.set(battleId, held)
      }
      const changed = page.flatMap(({ battleId }) => (walked.has(battleId) ? [] : [battleId]))
      for (const card of changed.length ? await this.repository.playedBattleCards(changed) : []) {
        const seated = card.players.map((player) => player.id)
        const battle = {
          revision: card.revision,
          players: card.players.map(({ id, name, colour }) => ({ id, name, colour })),
          armies: playedArmies(card, card.digest, battleSummary(card, card.digest, null, null, factionsById)).map((army) => ({
            seated,
            army: { ...army, battleId: card.battle.id, revision: card.revision },
          })),
        }
        walked.set(card.battle.id, battle)
        known.set(card.battle.id, battle)
      }
      yield { armies: page.flatMap(({ battleId }) => walked.get(battleId)?.armies ?? []) }
    }
  }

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
   * Null where the public feed no longer shows `viewerId` that battle as played or its log no longer seats the player; the
   * revision differs from the army's when the battle changed since its digest was read.
   */
  async playedArmyPicks(armies: readonly FieldedArmy[], viewerId: string | null) {
    if (!armies.length) return []
    const ids = [...new Set(armies.map((army) => army.battleId))]
    const histories = await this.repository.playedBattlesByIds(ids, viewerId)
    const fielded = new Map(histories.flatMap((history) => [...fieldedIn(history, foldHistory(history))]))
    return armies.map((army) => fielded.get(`${army.battle}:${army.player.id}`) ?? null)
  }

  /** One read and fold of each log; at most 500 battles. */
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

  async friendBattles(
    userId: string,
    rules?: BattleMissionRules | null,
    page?: { limit?: number; before?: BattlesCursor | null; filter?: BattleFilter; order?: BattleOrder },
    factions?: readonly BattleFaction[],
  ) {
    return this.feedPage((read) => this.repository.battlesByFriends(userId, read), userId, rules, page, factions)
  }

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
