import type { BattleCountFeed, PriceInput } from '../../contracts/schemas'
import type { BattleFilter } from '../../core/battleFilter'
import type { PlayerProfileFilter } from './battles'

export const meKey = () => ['me']
/** The rule summaries a page was sent with, by VS Data id, or `kind:id` for a core rule, in one rules version. */
export const sentRulesKey = (edition: string | null) => ['sent-rules', edition]
/** Where the live channels stood as the server began rendering this page; only the page itself carries it. */
export const livePositionsKey = () => ['live-positions']
export const onboardingKey = () => ['onboarding']
export const favouriteFactionsKey = () => ['favourite-factions']
export const favouriteDetachmentsKey = () => ['favourite-detachments']
export const favouriteDatasheetsKey = () => ['favourite-datasheets']
export const recentMatchupsKey = () => ['recent-matchups']
export const abilityRemindersKey = () => ['ability-reminders']
export const battleChoicesKey = (scope: string) => ['battle-choices', scope]
export const localWorkKey = () => ['local-work']
export const unitLoadoutsKey = () => ['unit-loadouts']
/** Discover lists the player keeps under Saved, as their sources show them now. */
export const savedListsKey = () => ['saved-lists']
export const savedListKeysKey = () => ['saved-list-keys']
/** The player's deployment plans for a roster on a planned layout, the layout it was last planned on, and one plan. */
export const deploymentPlansKey = (rosterId: string, layoutId: string) => ['deployment-plans', rosterId, layoutId]
export const lastPlannedLayoutKey = (rosterId: string) => ['deployment-plans', 'last', rosterId]
export const deploymentPlanKey = (id: string) => ['deployment-plan', id]
/** A roster's units fingerprint as the planner read it on opening, kept apart from the plan reads a save refreshes. */
export const deploymentPlanUnitsKey = (rosterId: string) => ['deployment-plan-units', rosterId]
export const rosterAccessKey = (id: string) => ['roster-access', id]
export const rosterBootstrapKey = (id: string) => ['roster-bootstrap', id]
export const sharedRosterKey = (id: string) => ['shared-roster', id]
export const savedRosterSummariesKey = () => ['saved-roster-summaries']
export const savedRosterPageKey = (id: string) => ['saved-roster-page', id]
export const rosterVariantComparisonKey = (id: string, against: string) => ['roster-variant-comparison', id, against]
export const homeRostersKey = () => ['home-rosters']
export const rosterChangesKey = (id: string) => ['roster-changes', id]
export const rosterConversionKey = (id: string) => ['roster-conversion', id]
export const savedRosterChangedIdsKey = () => ['saved-roster-changed-ids']
export const savedRosterPlaysKey = () => ['saved-roster-plays']
export const factionIndexKey = () => ['faction-index']
export const importTranslationsKey = () => ['import-translations']
export const factionKeys = () => ['faction']
export const factionKey = (catalogueId: string) => [...factionKeys(), catalogueId]
export const factionDatasheetsKey = (catalogueId: string, query: string) => ['faction-datasheets', catalogueId, query]
export const combatUnitsKey = () => ['combat-units']
export const collectionUnitsKey = () => ['collection-units']
export const catalogueChangesKey = (faction?: string | null, before?: string | null) => [
  'catalogue-changes',
  faction ?? null,
  before ?? null,
]

export const collectionKey = () => ['collection']
export const collectionCountsKey = () => ['collection-counts']
export const collectionProgressKey = () => ['collection-progress']
export const collectionWishesKey = () => ['collection-wishes']
export const collectionCountsAsKey = () => ['collection-counts-as']
export const fieldedDatasheetsKey = () => ['fielded-datasheets']
export const wishlistSuggestionsKey = () => ['wishlist-suggestions']
export const ownRosterSuggestionsKey = () => ['own-roster-suggestions']
/** Every administration read sits under one key, so an administrator's change refreshes all of them. */
export const adminKey = () => ['admin']
/** Every Support read sits under one key, so a change of identity resets all of them. */
export const supportKey = () => ['support']
export const supportTicketsKey = () => ['support', 'tickets']
/** Without a conversation, every conversation's messages. */
export const supportMessagesKey = (ticketId?: string) =>
  ticketId === undefined ? ['support', 'messages'] : ['support', 'messages', ticketId]
export const supportOpeningKey = (ticketId: string) => ['support', 'opening', ticketId]
export const supportIdentityKey = (userId: string | undefined) => ['support-identity', userId]
/** Without an entry, every datasheet's photos. */
export const datasheetPhotosKey = (entryId?: string) => (entryId === undefined ? ['datasheet-photos'] : ['datasheet-photos', entryId])
/** Without a player, every player's collection. */
export const collectionProfileKey = (userId?: string) => (userId === undefined ? ['collection-profile'] : ['collection-profile', userId])
export const playerDefaultsKey = () => ['player-defaults']
export const rosterTagsKey = () => ['roster-tags']
export const listFilterPreferencesKey = () => ['list-filter-preferences']
export const notificationSettingsKey = () => ['notification-settings']
export const friendshipsKey = () => ['friendships']
export const opponentsKey = () => ['opponents']
/** `'active'` names the signed-in player's own open invite. */
export const friendInviteKey = (token: string) => ['friend-invite', token]
export const userProfileKey = (userId?: string) => (userId === undefined ? ['user-profile'] : ['user-profile', userId])
export const playerRostersKey = (userId: string) => ['player-rosters', userId]
export const playerRankingsKey = (userId: string) => ['player-rankings', userId]
export const playerAchievementsKey = (userId: string) => ['player-achievements', userId]
export const newAchievementsKey = () => ['achievement-news']
export const noticesKey = () => ['notifications']
/** Without a player, every player's profile. */
export const playerBattlesKey = (userId: string) => ['player-battles', userId]
export const playerProfileKey = (...player: [userId: string, filter: PlayerProfileFilter] | []) => ['player-profile', ...player]
/** Without a query, every search. */
export const playerSearchKey = (query?: string) => (query === undefined ? ['player-search'] : ['player-search', query])
export const standingsKey = () => ['standings']

export const battlesKey = () => ['battles']
export const battlebaseAccountKey = () => ['battlebase-account']
export const bcpAccountKey = () => ['bcp-account']
export const publicBattlesKey = () => ['public-battles']
export const friendBattlesKey = () => ['friend-battles']
export const battleCountsKey = (feed: BattleCountFeed, filter: BattleFilter) => ['battle-counts', feed, filter]
export const battleKey = (token: string) => ['battle', token]
export const battleRatingChangesKey = (token: string) => ['battle-rating-changes', token]
export const battleInvitationKey = (invite: string) => ['battle-invitation', invite]
export const myDraftsKey = () => ['my-drafts']
export const battleDraftKey = (token: string) => ['battle-draft', token]
export const reportKey = (token: string) => ['report', token]
export const scoringDraftsKey = (token: string) => ['scoring-drafts', token]
/** Without a sequence, every replayed point of the battle. */
export const battleReplayKey = (token: string, seq?: number) =>
  seq === undefined ? ['battle-replay', token] : ['battle-replay', token, seq]

export const groupsKey = () => ['groups']
export const groupKey = (token: string) => ['group', token]
export const groupStandingsKeys = () => ['group-standings']
export const groupStandingsKey = (token: string) => [...groupStandingsKeys(), token]
/** Under the group's standings, so whatever refreshes its table refreshes its battle list. */
export const groupBattlesKey = (token: string) => [...groupStandingsKey(token), 'battles']
export const groupLeagueKey = (token: string) => ['group-league', token]
export const battleGroupsKey = (token: string) => ['battle-groups', token]
export const sealedEventsKey = () => ['sealed-events']
/** Every read under the sealed event, including its results. */
export const sealedEventReadsKey = (token: string) => ['sealed-event', token]
export const sealedEventKey = (token: string, eventToken?: string) => [...sealedEventReadsKey(token), eventToken ?? 'current']
export const sealedEventResultsKey = (token: string, eventToken: string) => [...sealedEventReadsKey(token), 'results', eventToken]
export const sealedEventRosterSharingKey = (token: string, eventToken: string, userId: string) => [
  'sealed-event-roster-sharing',
  token,
  eventToken,
  userId,
]
export const sealedEventRosterKey = (token: string, eventToken: string | undefined, userId: string) => [
  'sealed-event-roster',
  token,
  eventToken,
  userId,
]
export const friendSealedEventRostersKey = () => ['friend-sealed-event-rosters']
export const sealedEventBattlesKey = (token: string, eventToken: string) => ['sealed-event-battles', token, eventToken]
/** Without a roster, every roster's outdated entries. */
export const outdatedSealedEventEntriesKey = (rosterId?: string) =>
  rosterId === undefined ? ['outdated-sealed-event-entries'] : ['outdated-sealed-event-entries', rosterId]

export function rosterPriceKey(data: PriceInput) {
  return [
    'price',
    data.catalogueId,
    data.detachmentIds,
    data.disposition,
    data.limit,
    data.waivedRules ?? [],
    data.borrowedDetachmentId ?? null,
    data.optionalRules ?? [],
    ...(data.includeUnitLimits ? ['unit-limits'] : []),
    ...(data.fielded ? ['fielded', data.fieldedAt ?? null] : []),
    data.units,
  ]
}
