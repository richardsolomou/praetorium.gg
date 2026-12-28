import { battleFilterActive, type BattleFilter, type BattleOrder } from '../../core/battleFilter'
import type { BattlesCursor } from '../../contracts/battles'
import type { BattleFaction } from '../../shared/battleSummary'
import type { BattleMissionRules } from '../../shared/rules'
import type { RepositoryPort } from '../productRepository'
import type { BattleFeedService, FeedPage } from './battleFeedService'
import { mayWatch } from './battleHistory'

export class SealedEventBattlesService {
  constructor(
    private readonly repository: RepositoryPort,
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

  private eventFeed(sealedEventToken: string, eventToken: string, viewerId: string | null) {
    return async (read: FeedPage) => {
      const found = await this.repository.battlesBySealedEvent(sealedEventToken, eventToken, { ...read, viewerId })
      return { ...found, battles: found.battles.filter((history) => mayWatch(history)) }
    }
  }
}
