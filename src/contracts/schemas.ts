import { BATTLE_PARTS_VERSION } from '../core/battleParts'
import { MISSION_SUMMARIES, RULE_SUMMARIES } from './rules'
import { ADMIN_USER_ROLES, ADMIN_USER_SORTS } from '../admin'
import { z } from 'zod'
import { LIST_FILTER_SCOPES, listPreferencesSchema } from '../core/listFilter'
import { BATTLE_ORDERS, battleFilterSchema } from '../core/battleFilter'
import { BCP_ID } from '../core/bcpBattle'
import { battleChoicePicksSchema, battleChoiceScopeSchema } from '../core/battleChoicePicks'
import { REPLAY_BATCH_SIZE } from './battles'
import { TERRAIN_GEOMETRY_VERSION } from './terrainReference'
import { retiredTourTaskIds, tourTaskIds } from '../core/onboarding'
import { PLAYER_SEARCH_MAX_LENGTH } from '../core/playerSearch'
import { MAX_COLLECTION_DATASHEETS, MAX_COUNTS_AS } from '../core/collection'
import { collectionCount, collectionModels } from './collection'
import { PUSH_PLATFORMS } from '../core/notificationConfig'
import { sentLoadoutIds, unitLoadoutNameSchema, unitLoadoutSchema } from '../core/unitLoadouts'
import { pushTokenSchema, webPushSubscriptionSchema } from '../core/notifications'
import {
  customPointsBudget,
  FORMAT_RULE_IDS,
  isGameSize,
  isKotcLimit,
  OPTIONAL_RULE_IDS,
  DETACHMENTS_MAX,
  POINTS_BUDGET_MAX,
  POINTS_BUDGET_MIN,
  pointsBudgetError,
  ROSTER_NAME_MAX_LENGTH,
  SECONDARIES_MAX,
  STRATAGEMS_MAX,
} from '../core/battle'
import { clockLimitMinutes, ruleIdSchema } from '../core/commands'
import { abilityReminderSchema, rosterReminderSchema, ROSTER_REMINDERS_MAX } from '../core/reminders'
import { scoringDraftSchema } from '../core/scoringDraft'
import {
  commandSchema,
  detachmentIdSchema,
  idSchema as id,
  nameSchema,
  rosterLimitSchema as rosterLimit,
  rosterPickSchema,
  stratagemSchema,
} from '../core/commands'
import {
  currentBattleDetachmentIds,
  currentCatalogueId,
  currentEntryId,
  currentRosterIds,
  sentRosterIds,
  withCurrentFamily,
} from '../core/retiredCatalogueIds'
import { historyList } from '../core/historyIds'
import { ROSTER_SOURCES, ROSTER_VISIBILITIES } from '../core/savedRoster'
import { ROSTER_BATCH_ACTIONS, ROSTER_BATCH_MAX, ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { playedArmyFilterSchema, ROSTER_AUDIENCES, rosterDiscoveryCursorSchema, rosterDiscoveryFilterSchema } from '../core/rosterDiscovery'
import { ROSTER_PICKS_MAX } from '../core/roster'
import { ROSTER_SORTS } from '../core/rosterSort'
import { tournamentListIdSchema } from '../core/tournamentDiscovery'
import { isPlayerDefaults } from '../core/playerDefaults'
import { recentMatchupSchema } from '../core/recentMatchups'
import { simulatorPairing } from './simulatorState'
import { isPatrolList } from '../core/combatPatrol'
import {
  isTeamFormat,
  SEALED_EVENT_ADMISSIONS,
  sealedEventAllowancesSchema,
  SEALED_EVENT_DESCRIPTION_MAX_LENGTH,
  SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
  SEALED_EVENT_ADMIN_MAX,
  SEALED_EVENT_MEMBER_MAX,
  SEALED_EVENT_MEMBER_MIN,
  SEALED_EVENT_NAME_MAX_LENGTH,
  SEALED_EVENT_TEAM_ROSTER_LIMITS,
  SEALED_EVENT_VISIBILITIES,
  sealedEventArmyPointsError,
  type SealedEventArmyPoints,
} from '../core/sealedEvent'
import { TABLE_SHAPES, type TableShape } from '../core/tableShape'
import {
  GROUP_ADMIN_MAX,
  GROUP_DESCRIPTION_MAX_LENGTH,
  HIDDEN_LIST_GAME_SIDES,
  GROUP_NAME_MAX_LENGTH,
  hiddenListGameTimeZoneSchema,
} from '../core/group'
import { SWISS_ROUNDS_MAX } from '../core/swiss'
import { SQUAD_NAME_MAX_LENGTH, squadRuleSchema, type SquadRule } from '../core/squad'
import { GROUP_LEAGUE_PLAYERS_MAX, GROUP_LEAGUE_SEED_MAX } from '../core/groupLeague'
import { PASSWORD_MIN_LENGTH, SOCIAL_PROVIDERS } from '../authConfig'
import { PROFILE_NAME_MAX_LENGTH } from '../core/profileName'

const token = id
// Ids a client sends may predate a retired source: a guest draft, an open tab, an agent's cache.
const catalogueId = id.transform(currentCatalogueId)
/**
 * The book of a list a client holds, read as the server reads a stored roster's (`currentRosterIds`): a device can still
 * hold a list saved under a retired or folded book, and the readers it is sent to compare current faction families.
 */
export const heldListBookSchema = z
  .string()
  .max(80)
  .overwrite((book) => withCurrentFamily(currentRosterIds({ catalogueId: book, detachmentIds: [] }).catalogueId))
const slug = z.string().min(1).max(160)
/**
 * A custom points budget beside the battle size. Absent is not the same as null: a client
 * built before budgets existed omits it, and its save keeps whatever budget is stored.
 */
const pointsBudget = z.number().int().min(POINTS_BUDGET_MIN).max(POINTS_BUDGET_MAX).nullable().optional()
function validatePointsBudget(value: { limit: number; pointsBudget?: number | null }, context: z.RefinementCtx) {
  const message = pointsBudgetError(value.limit, value.pointsBudget)
  if (message) context.addIssue({ code: 'custom', path: ['pointsBudget'], message })
}
const withStandardBudget = <T extends { limit: number; pointsBudget?: number | null }>(value: T): T =>
  value.pointsBudget === undefined ? value : { ...value, pointsBudget: customPointsBudget(value.limit, value.pointsBudget) }
const battlesCursor = z.object({ at: z.number().int().min(0), id })

export const tokenSchema = z.object({ token })
/**
 * What a page holds of a battle (`BattleSince`), to be answered with only what differs. Any other version, or marks too long
 * for a read's address, reads as nothing sent, which is answered in full.
 */
export const battleSinceSchema = z
  .object({
    v: z.literal(BATTLE_PARTS_VERSION),
    parts: z.string().max(4_000).optional(),
    log: z.union([z.literal(true), z.object({ seq: z.number().int().min(0), digest: z.string().max(64) })]).optional(),
  })
  .optional()
  .catch(undefined)
export const battleReplaySchema = z.object({ token, seq: z.number().int().min(1) })
export const battleReplayBatchSchema = z.object({ token, seqs: z.array(z.number().int().min(1)).min(1).max(REPLAY_BATCH_SIZE) })
const tournamentFields = {
  name: z.string().trim().min(1, 'add a name').max(SEALED_EVENT_NAME_MAX_LENGTH),
  description: z.string().trim().max(SEALED_EVENT_DESCRIPTION_MAX_LENGTH),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
  playerLimit: z.number().int().min(SEALED_EVENT_MEMBER_MIN).max(SEALED_EVENT_MEMBER_MAX).nullable(),
}
const sealedEventRuleFields = {
  format: z.enum(TABLE_SHAPES).default('1v1'),
  rosterLimit: z.number().int().refine(isGameSize).default(SEALED_EVENT_DEFAULT_ROSTER_LIMIT),
  allowances: sealedEventAllowancesSchema.default([]),
  // Absent from an older client: no Swiss rounds or own points total on a new event, and an edit leaves them as they stand.
  rounds: z.number().int().min(1).max(SWISS_ROUNDS_MAX).nullable().optional(),
  // Absent from an older client: no teams on a new event, and an edit leaves them as they stand.
  teams: squadRuleSchema.nullable().optional(),
  pointsBudget,
  soloPoints: z.number().int().min(1).max(POINTS_BUDGET_MAX).nullable().optional(),
  allyPoints: z.number().int().min(1).max(POINTS_BUDGET_MAX).nullable().optional(),
  sharedPoints: z.boolean().optional(),
}
/** When the event is played and the roster deadline, as instants; a deadline after the date would let lists in once play started. */
const sealedEventSchedule = z
  .object({ playsAt: z.number().int().min(0).nullable(), sealBy: z.number().int().min(0).nullable() })
  .refine(({ playsAt, sealBy }) => playsAt === null || sealBy === null || sealBy <= playsAt, {
    message: 'set the roster deadline before the date it is played',
    path: ['sealBy'],
  })
function validateSealedEventRule(
  value: { format: TableShape; rosterLimit: number; rounds?: number | null; teams?: SquadRule | null } & Partial<SealedEventArmyPoints>,
  context: z.RefinementCtx,
) {
  const armyPointsProblem = sealedEventArmyPointsError(value.format, value)
  if (armyPointsProblem) context.addIssue({ code: 'custom', path: ['allyPoints'], message: armyPointsProblem })
  if (isTeamFormat(value.format) && !SEALED_EVENT_TEAM_ROSTER_LIMITS.some((limit) => limit === value.rosterLimit)) {
    context.addIssue({ code: 'custom', path: ['rosterLimit'], message: `choose a supported ${value.format} roster size` })
  }
  if (value.rounds != null && value.format !== '1v1')
    context.addIssue({ code: 'custom', path: ['rounds'], message: 'Swiss rounds pair duels only' })
  if (value.teams && value.rounds == null) context.addIssue({ code: 'custom', path: ['teams'], message: 'teams meet in Swiss rounds' })
}
export const createSealedEventSchema = z
  .object({
    ...tournamentFields,
    description: tournamentFields.description.default(''),
    playerLimit: tournamentFields.playerLimit.default(null),
    ...sealedEventRuleFields,
    ownerPlays: z.boolean().default(false),
    schedule: sealedEventSchedule.optional(),
    clockLimitMinutes: clockLimitMinutes.nullable().default(null),
  })
  .superRefine(validateSealedEventRule)
/** A group's casual hidden-list game: no name, visibility, admission or limit of its own, and no Swiss rounds. */
export const createHiddenListGameSchema = z
  .object({
    groupToken: token,
    timeZone: hiddenListGameTimeZoneSchema.optional(),
    ...sealedEventRuleFields,
    rounds: z.null().optional(),
    teams: z.null().optional(),
    schedule: sealedEventSchedule.optional(),
    clockLimitMinutes: clockLimitMinutes.nullable().default(null),
  })
  .superRefine(validateSealedEventRule)
const tournamentDetailKeys = Object.keys(tournamentFields) as (keyof typeof tournamentFields)[]
export const updateSealedEventSchema = z
  .object({
    token,
    // A tournament's details, all or none; a group game has none, and an edit without them leaves a tournament's standing.
    ...z.object(tournamentFields).partial().shape,
    // An older client omits allowances, which must leave the event's house rules as they stand.
    rule: z
      .object({ ...sealedEventRuleFields, allowances: sealedEventAllowancesSchema.optional() })
      .superRefine(validateSealedEventRule)
      .optional(),
    schedule: sealedEventSchedule.optional(),
    clockLimitMinutes: clockLimitMinutes.nullable().optional(),
  })
  .refine((value) => new Set(tournamentDetailKeys.map((key) => value[key] === undefined)).size === 1, {
    message: 'send every tournament detail or none',
  })
/**
 * `token` is the event's host: a tournament's token, or a group game's, which is its event's. `eventToken` names the
 * event itself, as a client from before each event had its own host sends it beside its retired host's token.
 */
const sealedEvent = { token, eventToken: token.optional() }
export const sealedEventSchema = z.object(sealedEvent)
export const pairSealedEventRoundSchema = z.object(sealedEvent)
const eventTable = {
  ...sealedEvent,
  round: z.number().int().min(0).max(64),
  table: z.number().int().min(0).max(1024),
  missionPackId: id.nullable(),
}
export const tableBattlefieldsSchema = z.object(eventTable)
/** `minutes` null stops the clock; `fromEnd` adds to the time already running. */
export const setRoundTimerSchema = z.object({
  ...sealedEvent,
  minutes: z.number().int().min(1).max(600).nullable(),
  fromEnd: z.number().int().nonnegative().nullable(),
})
export const checkInSchema = z.object({ ...sealedEvent, userId: id, checkedIn: z.boolean() })
export const dropNoShowsSchema = z.object(sealedEvent)
export const setTiebreakSchema = z.object({ ...sealedEvent, scheduleFirst: z.boolean() })
/**
 * Two values of one schema, typed as a pair. A z.tuple publishes draft-07 `items: [a, b]`, which ChatGPT's tool
 * validator refuses, so agent tools publish one `items` schema with exactly two items instead.
 */
export const pair = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .length(2)
    .transform((value) => value as [z.output<T>, z.output<T>])
export const swapTableSeatsSchema = z.object({ ...sealedEvent, players: pair(id) })
/** Starts a team by name, joins one by id, or leaves the reader's team with null. */
export const setSquadSchema = z.object({
  ...sealedEvent,
  squad: z.union([
    z.object({ name: z.string().trim().min(1, 'name the team').max(SQUAD_NAME_MAX_LENGTH) }),
    z.object({ squadId: id }),
    z.null(),
  ]),
})
/** One team's choice at one step of its meeting's pairing process. */
export const pickSquadSchema = z.object({
  ...sealedEvent,
  round: z.number().int().min(1).max(SWISS_ROUNDS_MAX),
  table: z.number().int().min(1).max(1024),
  step: z.number().int().min(0).max(64),
  userIds: z.array(id).min(1).max(2),
  /** The team an organizer picks for when it can't pick for itself. */
  squadId: id.optional(),
})
/** Each seat's final score, by the pairing's two players in order. */
export const reportTableResultSchema = z.object({
  ...eventTable,
  vp: pair(z.number().int().min(0).max(999)),
})
/** A layout to fix, `roll` to draw one of the table's layouts, or null to let the players choose. */
export const setTableBattlefieldSchema = z.object({
  ...eventTable,
  battlefield: z.union([z.object({ patternId: ruleIdSchema, terrainLayoutId: ruleIdSchema }), z.literal('roll'), z.null()]),
})
export const reopenSwissTableSchema = z.object({ ...sealedEvent, battleToken: token })
export const openSealedEventSchema = z.object(sealedEvent)
export const moderateSealedEventEntrySchema = z.object({
  ...sealedEvent,
  userId: id,
  status: z.enum(['accepted', 'rejected']),
})
export const addSealedEventEntrantsSchema = z.object({
  ...sealedEvent,
  userIds: z.array(id).min(1).max(SEALED_EVENT_MEMBER_MAX),
})
export const admitSealedEventEntriesSchema = z.object({
  ...sealedEvent,
  userIds: z.array(id).min(1).max(SEALED_EVENT_MEMBER_MAX),
})
export const submitSealedEventRosterSchema = z.object({
  ...sealedEvent,
  rosterId: id,
  /** The card a list that plays alone seals; a pair chooses theirs together once both lists are in. */
  disposition: z.string().min(1).max(64).optional(),
})
export const setSealedEventTeamDispositionSchema = z.object({ ...sealedEvent, disposition: z.string().min(1).max(64) })
export const setSealedEventTeamWarlordSchema = z.object({ ...sealedEvent, userId: id })
export const assignSealedEventRosterRequirementSchema = z.object({
  ...sealedEvent,
  userId: id,
  requiredLimit: z.number().int(),
})
/** A group game's player takes a seat themselves; `null` steps out before the reveal. */
export const chooseSealedEventSideSchema = z.object({
  ...sealedEvent,
  side: z.enum(HIDDEN_LIST_GAME_SIDES).nullable(),
})
export type SealedEventSide = NonNullable<z.infer<typeof chooseSealedEventSideSchema>['side']>
export const assignSealedEventTeamSchema = z.object({
  ...sealedEvent,
  userIds: z
    .array(id)
    .min(1)
    .max(2)
    .refine((ids) => new Set(ids).size === ids.length, 'choose different entrants'),
})
export const sealedEventRosterSchema = z.object({ ...sealedEvent, userId: id })
export const sealedEventResultsSchema = z.object({ token, eventToken: token })
export const setSealedEventAdminsSchema = z.object({ token, userIds: z.array(id).max(SEALED_EVENT_ADMIN_MAX) })
const groupFields = {
  name: z.string().trim().min(1, 'name the group').max(GROUP_NAME_MAX_LENGTH),
  description: z.string().trim().max(GROUP_DESCRIPTION_MAX_LENGTH).default(''),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
}
export const createGroupSchema = z.object(groupFields)
export const updateGroupSchema = z.object({ token, ...groupFields })
export const groupMemberSchema = z.object({ token, userId: id })
export const moderateGroupMemberSchema = z.object({ token, userId: id, accept: z.boolean() })
export const setGroupAdminsSchema = z.object({ token, userIds: z.array(id).max(GROUP_ADMIN_MAX) })
/** The draw the organizer reviewed, so publishing refuses one that changed meanwhile. */
export const publishGroupLeagueSchema = z.object({
  token,
  seed: z.number().int().min(0).max(GROUP_LEAGUE_SEED_MAX),
  playerIds: z.array(id).max(GROUP_LEAGUE_PLAYERS_MAX),
})
export const startSealedGroupLeagueSchema = z
  .object({
    token,
    rosterLimit: sealedEventRuleFields.rosterLimit,
    pointsBudget: sealedEventRuleFields.pointsBudget,
    allowances: sealedEventRuleFields.allowances,
  })
  .superRefine((value, context) => validateSealedEventRule({ ...value, format: '1v1' }, context))
export const groupLeagueClockSchema = z.object({ token, minutes: clockLimitMinutes.nullable() })
/** Each player's final score, in the fixture's order. */
export const reportFixtureResultSchema = z.object({
  token,
  fixture: z.string().max(300),
  vp: pair(z.number().int().min(0).max(999)),
  missionPackId: id.nullable(),
})
export const groupLeagueRoundsSchema = z.object({
  token,
  order: z.array(z.number().int().min(1).max(GROUP_LEAGUE_PLAYERS_MAX)).min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
  /** One fixture's key for each round, in the order the page read them, so a save from a stale page is refused. */
  seen: z.array(z.string().max(256)).min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
})
export const groupLeagueDeadlineSchema = z.object({
  token,
  round: z.number().int().min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
  deadline: z.number().int().nonnegative().nullable(),
})
export const createSealedEventBattleSchema = z.object({
  ...sealedEvent,
  opponentId: id,
  allyId: id.optional(),
  secondOpponentId: id.optional(),
  missionPackId: id.nullable().default(null),
  /** The league fixture a league's sealed lists play. */
  fixtureKey: z.string().min(1).max(256).optional(),
})
const newBattlePlayers = {
  opponentId: id.optional(),
  opponentIds: z.array(id).min(1).max(2).optional(),
  allyId: id.optional(),
}
export const sealedEventBattleOptionsSchema = z.object(newBattlePlayers)
const opposingSeats = (value: { opponentId?: string; opponentIds?: string[] }) => value.opponentIds?.length ?? (value.opponentId ? 1 : 0)
/**
 * Who is in a new battle, and on which side.
 *
 * `allyId` sits with the creator and `opponentIds` face them, so the same 2v1 can be
 * opened by either player of the allied pair. A 2v2 adds one ally and two opponents,
 * and the combined seat count is bounded rather than either side on its own.
 */
export const createBattleSchema = z
  .object({
    ...newBattlePlayers,
    limit: z.number().int().refine(isGameSize).nullable().optional(),
    missionPackId: id.nullable().default(null),
    casual: z.boolean().default(false),
    manual: z.boolean().default(false),
    groupToken: token.optional(),
    fixture: z.string().max(300).optional(),
  })
  .refine((value) => !value.fixture || value.groupToken, 'a fixture is played from its group')
  .refine((value) => opposingSeats(value) <= 2, 'a side seats two players at most')
  .refine((value) => (value.allyId ? 1 : 0) + opposingSeats(value) <= 3, 'a battle seats four players at most')
  .refine((value) => !value.allyId || opposingSeats(value) > 0, 'an ally needs someone to play against')
export const deleteBattleSchema = z.object({ token })
/** A group organizer seats other members, one or two a side, and referees their game. */
export const refereeBattleSchema = z.object({
  groupToken: token,
  sides: z
    .tuple([z.array(id).min(1).max(2), z.array(id).min(1).max(2)])
    .refine((sides) => new Set(sides.flat()).size === sides.flat().length, 'choose each player once'),
  missionPackId: id.nullable().default(null),
})
export const saveScoringDraftSchema = z.object({ token, draft: scoringDraftSchema })
export const startDraftSchema = z.object({ missionPackId: id.nullable().default(null) })
export const battleInviteSchema = z.object({ invite: token })
export const joinBattleSchema = z.object({ invite: token, side: z.union([z.literal(0), z.literal(1)]) })
export const inviteToBattleSchema = z.object({ token, friendId: id })
export const removeBattlePlayerSchema = z.object({ token, playerId: id })
export const battlesPageSchema = z.object({
  before: battlesCursor.nullable().default(null),
})
export const battlesFeedSchema = battlesPageSchema.extend({
  filter: battleFilterSchema.optional(),
  order: z.enum(BATTLE_ORDERS).optional(),
})
export const playerBattlesSchema = battlesFeedSchema.extend({ userId: id })
export const groupBattlesSchema = battlesFeedSchema.extend({ token })
export const sealedEventBattlesSchema = battlesFeedSchema.extend({ token, eventToken: token })
/** The battle feed a filter's counts read: one of the battles page's three, or a player's, group's or tournament's battles. */
export const battleCountFeedSchema = z.discriminatedUnion('view', [
  z.object({ view: z.enum(['mine', 'friends', 'public']) }),
  z.object({ view: z.literal('player'), userId: id }),
  z.object({ view: z.literal('group'), token }),
  z.object({ view: z.literal('tournament'), token, eventToken: token }),
])
export type BattleCountFeed = z.infer<typeof battleCountFeedSchema>
export const battleCountsSchema = z.object({ feed: battleCountFeedSchema, filter: battleFilterSchema.optional() })
export const playerDefaultsSchema = z
  .object({ rosterVisibility: z.enum(ROSTER_VISIBILITIES), battleSize: z.number().int() })
  .refine(isPlayerDefaults, 'choose a supported battle size')
export const listFilterPreferencesSchema = z.object({ scope: z.enum(LIST_FILTER_SCOPES), preferences: listPreferencesSchema })
export const battleChoiceScopeInputSchema = z.object({ scope: battleChoiceScopeSchema })
export const battleChoicesInputSchema = battleChoiceScopeInputSchema.extend({ picks: battleChoicePicksSchema })
export const pushPreferenceSchema = z.object({ enabled: z.boolean() })
export const pushDeviceSchema = z.object({ token: pushTokenSchema, platform: z.enum(PUSH_PLATFORMS) })
/** Without a token, the device the session registered: a shell whose notifications are off can no longer read its token. */
export const pushDeviceForgetSchema = z.object({ token: pushTokenSchema.optional() })
export const webPushEndpointSchema = webPushSubscriptionSchema.pick({ endpoint: true })
export const userSchema = z.object({ userId: id })
export const playerSearchSchema = z.object({ query: z.string().trim().max(PLAYER_SEARCH_MAX_LENGTH) })
export const friendSchema = z.object({ userId: id })
/** Only a tour can be completed by saying so; every other task is folded from what the player did. */
export const onboardingUpdateSchema = z.object({ operation: z.literal('complete'), task: z.enum([...tourTaskIds, ...retiredTourTaskIds]) })
export const friendInviteSchema = z.object({ token })
/** A BattleBase username, as its profile URLs spell them. */
export const battlebaseUsernameSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,64}$/),
})
/** A BattleBase account to prove and import from, or none to import again from the one already linked. */
export const battlebaseImportSchema = battlebaseUsernameSchema.partial()

/**
 * A Best Coast Pairings user, by the id its profile link names. The browser reads the id out of
 * the link, so nothing else a pasted link carries reaches the server.
 */
export const bcpUserIdSchema = z.object({ bcpUserId: z.string().regex(BCP_ID) })
/** A BCP account to prove and import from, or none to import again from the one already linked. */
export const bcpImportSchema = bcpUserIdSchema.partial()

/**
 * A player's profile, and what to narrow their record by.
 *
 * Every filter is optional and absent means all of them, so an address that names
 * none of them is the whole record. Names are bounded because they arrive as text
 * from a link rather than from a control.
 */
const filterName = z.string().trim().min(1).max(120).optional()
export const playerProfileSchema = z.object({
  userId: id,
  faction: filterName,
  detachment: filterName,
  opponentFaction: filterName,
  opponentDetachment: filterName,
  opponentId: id.optional(),
  missionPackId: filterName,
  limit: z.number().int().positive().max(100_000).optional(),
})
export const setOwnPasswordSchema = z.object({ password: z.string().min(PASSWORD_MIN_LENGTH).max(128) })
export const unlinkOwnAccountSchema = z.object({ provider: z.enum(['credential', ...SOCIAL_PROVIDERS]) })
export const setAdminRoleSchema = z.object({ userId: id, role: z.enum(['admin', 'user']) })
export const adminSessionSchema = z.object({ userId: id, sessionId: z.string().min(1).max(128) })
export const adminRenameSchema = z.object({ userId: id, name: z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH) })
export const adminUnlinkSchema = z.object({ userId: id, provider: z.enum(['credential', ...SOCIAL_PROVIDERS]) })
export const adminConnectionSchema = z.object({ userId: id, connectionId: z.string().min(1).max(200) })
export const adminBattleSchema = z.object({ battle: token })
export const adminPlayerBattlesSchema = userSchema.extend({ before: battlesCursor.nullable().default(null) })
export const adminLeaderboardChecksSchema = z.object({ page: z.number().int().min(0).max(10_000).default(0) })
/** Whether the leaderboard counts a battle, or any battle of a player. */
export const adminBattleRankingSchema = z.object({ battle: token, counts: z.boolean() })
/** Judges a listed battle fine for the reasons it was listed for (`hintKey`), or with none has it checked again. */
export const adminBattleReviewSchema = z.object({ battle: token, reasons: z.array(z.string().max(200)).max(20) })
export const adminPlayerRankingSchema = userSchema.extend({ counts: z.boolean() })
export const adminUsersSchema = z.object({
  query: z.string().trim().max(100).default(''),
  sort: z.enum(ADMIN_USER_SORTS).default('joined'),
  descending: z.boolean().default(true),
  role: z.array(z.enum(ADMIN_USER_ROLES)).max(ADMIN_USER_ROLES.length).default([]),
  page: z.number().int().min(0).max(10_000).default(0),
  pageSize: z.number().int().min(1).max(100).default(25),
})

/**
 * The format restrictions this roster has switched off, by the ids `formatRules` names.
 *
 * Sent with every read that a restriction can change the answer of, so the picker and
 * the price agree about which rules are being played. Unknown ids are rejected rather
 * than ignored: a waiver this build cannot name would silently enforce a rule the
 * player believes they turned off.
 */
const waivedRules = z.array(z.enum(FORMAT_RULE_IDS)).max(FORMAT_RULE_IDS.length).optional()
const optionalRules = z.array(z.enum(OPTIONAL_RULE_IDS)).max(OPTIONAL_RULE_IDS.length).optional()

export const picksSchema = z.array(rosterPickSchema).max(ROSTER_PICKS_MAX)

/** Set for a list a battle or sealed event froze, which is read on the rules version it was fielded under rather than today's. */
export const fielded = z.boolean().optional()
/** When a battle took a fielded list, which dates one on a plain book ID to the rules version it was played on. */
export const fieldedAt = z.number().int().nonnegative().optional()
/**
 * The battle and seat whose fielded army a simulator read is for, and the attachment the reader shows (`rosterSeq`, the
 * seq of the command that fielded it), which the server answers from what the battle froze of it.
 */
/**
 * Whether a simulator read asks for its answer beside whether the battle's freeze of the army is still to come
 * (`{ combatants, pending }`); a tab older than that reads the bare units, so the server answers it as before.
 */
export const freezeStatus = z.literal(true).optional()
export const battleArmy = z.object({ token, playerId: id, rosterSeq: z.int().positive() }).optional()
export const fieldedOrCurrentIds = <T extends Parameters<typeof currentRosterIds>[0] & { fielded?: boolean; fieldedAt?: number }>(
  roster: T,
): T => (roster.fielded ? historyList(roster) : currentRosterIds(roster))

export const unitsSchema = z.object({
  catalogueId,
  detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).optional(),
  query: z.string().max(80).default(''),
  battleSize: z
    .number()
    .int()
    .refine((value) => isGameSize(value) || isKotcLimit(value))
    .optional(),
  waivedRules,
})

/** A player's own roster books are few, so the bound is every faction rather than a page. */
export const datasheetOfferedBySchema = z.object({ entryId: id, catalogueIds: z.array(catalogueId).min(1).max(64) })

export const globalSearchSchema = z.object({ query: z.string().trim().min(2).max(80) })

/**
 * A list is sent as the entries the player picked and how many models they want
 * in each; the server expands every one to a legal selection.
 */
export const datasheetSchema = z
  .object({
    catalogueId: id,
    /** The list's own book, where the pick is read with another (`catalogueId`), as an allied pick is. */
    listCatalogueId: id.optional(),
    entryId: id,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).default([]),
    picks: picksSchema.default([]),
    pickIndex: z.number().int().min(0).max(99).nullable().default(null),
    /** Keep weapons the unit is not carrying, so options read as this list would make them. */
    everyWeapon: z.boolean().default(false),
    fielded,
    fieldedAt,
    battle: battleArmy,
  })
  .overwrite((data) => {
    const roster = fieldedOrCurrentIds(data)
    return { ...roster, entryId: currentEntryId(data.entryId, roster.catalogueId) }
  })
/** A roster whose units' abilities its alerts are matched against. */
export const reminderAbilitiesSchema = z
  .object({
    catalogueId: id,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).default([]),
    picks: picksSchema,
  })
  .overwrite(currentRosterIds)
/** A roster pick whose weapon options the simulator compares. */
export const combatLoadoutSchema = z
  .object({
    catalogueId: id,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).default([]),
    picks: picksSchema.min(1),
    pickIndex: z.number().int().min(0).max(99),
    walk: z.object({ seed: z.number().int().min(0).max(2_147_483_647), steps: z.number().int().min(1).max(16) }).optional(),
    fielded,
    fieldedAt,
  })
  .overwrite(fieldedOrCurrentIds)
/**
 * A side no list holds, whose picks without a VS pick `vsOfferedPicksOf` offers one for, read under current IDs as the
 * side's other reads are, so a link naming a retired entry is offered its current unit's VS pick.
 */
export const offeredPicksSchema = z
  .object({
    catalogueId,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).default([]),
    picks: picksSchema.min(1),
  })
  .overwrite(currentRosterIds)
export const savedRosterDatasheetSchema = z.object({ id, pickIndex: z.number().int().min(0).max(99) })
export const datasheetSlugSchema = z.object({ catalogueId, slug })

/** The datasheets of one army, asked about together because a list is attached in one go. */
export const unitWoundsSchema = z
  .object({ catalogueId, entryIds: z.array(id).max(200) })
  .overwrite((data) => ({ ...data, entryIds: data.entryIds.map((entryId) => currentEntryId(entryId, data.catalogueId)) }))

const prepSchema = z.object({
  stratagems: z.array(stratagemSchema).max(STRATAGEMS_MAX),
  secondaries: z.array(z.object({ key: id, name: nameSchema })).max(SECONDARIES_MAX),
  /** Per-unit alerts from older builds, which the server moves to the owner's account on save; none is no field. */
  reminders: z
    .array(rosterReminderSchema)
    .max(ROSTER_REMINDERS_MAX)
    .transform((reminders) => (reminders.length ? reminders : undefined))
    .optional(),
  remindersEnabled: z.boolean().default(true),
})

/** Validates already-resolved roster content without inferring its rules version again. */
export const rosterContentSchema = z
  .object({
    id: id.optional(),
    name: z
      .string()
      .trim()
      .max(ROSTER_NAME_MAX_LENGTH)
      .describe(
        'The roster title, or empty to have one generated from the army and kept current. Send a name only when the player chooses one.',
      ),
    catalogueId: id.describe('Faction catalogue id, as get_unit_options gives it under roster.'),
    detachmentIds: z
      .array(detachmentIdSchema)
      .max(DETACHMENTS_MAX)
      .describe('Detachment ids, as get_unit_options gives them under roster.'),
    disposition: id
      .nullable()
      .describe("Force disposition id from get_unit_options' roster.dispositions, or null to leave the choice to each battle."),
    borrowedDetachmentId: detachmentIdSchema.nullable().default(null),
    limit: rosterLimit.describe('Battle size in points: 1000, 2000 or 3000, or 600 for King of the Colosseum.'),
    pointsBudget,
    picks: picksSchema.describe('The units in list order; attachedTo and embarkedIn point at indexes in this list.'),
    waivedRules,
    optionalRules,
    prep: prepSchema.nullable().describe('Chosen stratagems and secondaries; null for none.'),
    visibility: z.enum(ROSTER_VISIBILITIES).default('private'),
    source: z.enum(ROSTER_SOURCES).default('editable'),
  })
  .superRefine(validatePointsBudget)
  .overwrite(withStandardBudget)

export const saveRosterSchema = rosterContentSchema
  .extend({
    tournamentListId: tournamentListIdSchema.optional(),
    // Kept out of the content a review compares, as a stored row reads back without it.
    printedDefaults: z
      .literal(true)
      .optional()
      .describe('Sent by code that starts a choice on its printed default; a save without it keeps each unit on its cheapest.'),
    // Kept out of the content a review compares too.
    removedAbilities: z
      .literal(true)
      .optional()
      .describe('Sent by code that reads the printed abilities a customisation takes away; a save without it keeps the stored ones.'),
    // Kept out of the content a review compares too.
    customUnits: z
      .literal(true)
      .optional()
      .describe("Sent by code that reads a unit's customisation; a save without it keeps each unit's stored one."),
    // Kept out of the content a review compares too.
    combatPatrols: z
      .literal(true)
      .optional()
      .describe('Sent by code that reads Combat Patrol lists; a save without it changes nothing a stored one fields.'),
  })
  .overwrite(sentRosterIds)

const attachSavedRosterSchema = z.object({ kind: z.literal('attach-saved-roster'), rosterId: id, playerId: id.optional() }).strict()
/**
 * An army for a place the battle's creator plays, from its faction and Detachments alone: the server builds it with no
 * units and saves it nowhere (`factionOnlyArmy`). The table sets its size where it has one (`factionOnlyFormat`), else
 * `limit` names it; the Mission step sets its Force Disposition.
 */
const attachArmyOnlySchema = z
  .object({
    kind: z.literal('attach-army-only'),
    playerId: id,
    catalogueId: id,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX),
    limit: z.number().int().refine(isGameSize).optional(),
  })
  .strict()
  .overwrite(sentRosterIds)
/**
 * `expectedSeq` is the client's claim about the history it has already seen.
 * Sending it is what makes a command conditional on nothing having happened since.
 */
export const submitSchema = z.object({
  token,
  expectedSeq: z.number().int().min(0),
  command: z.union([commandSchema, attachSavedRosterSchema, attachArmyOnlySchema]),
})

/** A Praetorium, BattleBase or New Recruit text export, which no roster comes close to filling. */
export const importRosterSchema = z.object({ file: z.string().min(1).max(200_000) })
/** Where to look for lists to import: a player's public BattleBase rosters, or New Recruit share links. */
export const importableRostersSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('battlebase'), username: battlebaseUsernameSchema.shape.username }),
  z.object({ source: z.literal('newrecruit'), links: z.array(z.string().trim().min(1).max(200)).min(1).max(20) }),
])
export type ImportRosterInput = z.infer<typeof importRosterSchema>

/**
 * A battle army's Stratagem pool: the Detachments it bought, by the names it was fielded with, and the list's stored
 * selections (`built.detachmentIds`, which can hold one it doesn't buy), read under the book's current IDs. An older
 * client, and the print pack, name the Detachments alone.
 */
export const detachmentRulesSchema = z
  .object({
    catalogueId: id,
    /** None for an army that takes no Detachment, as a Titan Legions one, which still has the core Stratagems. */
    detachmentNames: z.array(z.string().min(1).max(120)).max(DETACHMENTS_MAX),
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).optional(),
  })
  .overwrite(({ detachmentIds, ...data }) => {
    const current = currentBattleDetachmentIds({ catalogueId: data.catalogueId, detachmentIds })
    return { ...data, catalogueId: current.catalogueId, ...(detachmentIds ? { detachmentIds: current.detachmentIds } : {}) }
  })
export const detachmentDetailSchema = z.object({ catalogueId, slug })
export const combatPatrolSchema = z.object({ catalogueId, patrolId: detachmentIdSchema })
/** The summaries the app asks for whole: the mission pack's or the rules documents'. */
export const textFileSchema = z.object({ file: z.union([z.literal(MISSION_SUMMARIES), z.literal(RULE_SUMMARIES)]) })

export const rosterIdSchema = z.object({ id })
/** A roster whose variant group is compared, and the list of the group it is compared with, always among those read. */
export const rosterComparisonSchema = z.object({ id, against: id.optional() })
/** `setup` saves a reviewed rules-version conversion as a variant, leaving the original as it was. */
export const copyRosterSchema = z
  .object({ id, variant: z.boolean(), setup: saveRosterSchema.optional() })
  .refine((data) => !data.setup || data.variant, 'Only a variant can take a converted setup.')
export const rosterIdsSchema = z.object({
  ids: z
    .array(id)
    .min(1)
    .max(ROSTER_LIBRARY_BATCH_SIZE)
    .refine((ids) => new Set(ids).size === ids.length),
})
/** The lists the data update notice showed when the player pressed Got it. */
export const clearRosterUpdatesSchema = z.object({ ids: z.array(id).max(5_000) })
export const rosterDiscoverySchema = rosterDiscoveryFilterSchema.extend({
  audience: z.enum(ROSTER_AUDIENCES).default('public'),
  sort: z.enum(ROSTER_SORTS).default('updated-desc'),
  before: rosterDiscoveryCursorSchema.nullable().default(null),
  includeEngagement: z.boolean().optional(),
  /** The Discover tab's read, which shows only lists that spend their points; other readers of public rosters see them all. */
  discover: z.literal(true).optional(),
})
export const discoveryCountsSchema = z.object({ view: z.enum([...ROSTER_AUDIENCES, 'played']) })
export const rosterVisibilitySchema = z.object({ id, visibility: z.enum(ROSTER_VISIBILITIES) })
export const rosterLockSchema = z.object({ id, locked: z.boolean() })
export const rosterArchiveSchema = z.object({ id, archived: z.boolean() })
export const rosterSplitSchema = z.object({ id })
export const rosterBatchSchema = z.object({
  ids: z
    .array(id)
    .min(1)
    .max(ROSTER_BATCH_MAX)
    .refine((ids) => new Set(ids).size === ids.length),
  action: z.enum(ROSTER_BATCH_ACTIONS),
})
export const rosterLoanSchema = z.object({ id, borrowerId: id })
export const playedArmiesSchema = playedArmyFilterSchema.extend({
  before: battlesCursor.nullable().default(null),
  includeEngagement: z.boolean().optional(),
})
export const playedArmySchema = z.object({ token, playerId: id })
export const saveUnitLoadoutSchema = unitLoadoutSchema.extend({ id: z.uuid() }).overwrite(sentLoadoutIds)
export const unitLoadoutIdSchema = z.object({ id: z.uuid() })
export const renameUnitLoadoutSchema = unitLoadoutIdSchema.extend({ name: unitLoadoutNameSchema })

export const ownedSchema = z.object({ entryId: id, owned: z.boolean() })
export const collectionModelsSchema = z.object({ entryId: id, models: collectionModels })
export const collectionProgressSchema = z
  .object({ entryId: id, built: collectionCount, painted: collectionCount })
  .refine((input) => input.painted <= input.built, 'Painted models must be built')
export const collectionWantedSchema = z.object({ entryId: id, wanted: collectionCount })
export const collectionWishMoveSchema = z.object({ entryId: id, models: collectionModels })
const countsAs = z.array(id).max(MAX_COUNTS_AS)
export const collectionCountsAsSchema = z.object({ entryId: id, countsAs })
export const collectionImportSchema = z.object({
  rows: z
    .array(
      z.object({
        entryId: id,
        models: collectionCount,
        built: collectionCount,
        painted: collectionCount,
        wanted: collectionCount,
        countsAs: countsAs.optional(),
      }),
    )
    .min(1)
    .max(MAX_COLLECTION_DATASHEETS),
  replace: z.boolean(),
})
export const favouriteFactionSchema = z.object({ catalogueId: id, favourite: z.boolean() })
export const favouriteDatasheetSchema = z.object({ entryId: id, favourite: z.boolean() })
export const rememberMatchupSchema = recentMatchupSchema.refine((entry) => simulatorPairing(entry.shared) !== null, 'choose both units')
export const forgetMatchupSchema = recentMatchupSchema.pick({ shared: true })
export const setAbilityReminderSchema = abilityReminderSchema
export const removeAbilityReminderSchema = abilityReminderSchema.pick({ key: true })
export const favouriteDetachmentSchema = z.object({ catalogueId: id, detachmentId: detachmentIdSchema, favourite: z.boolean() })
export const terrainReferencesSchema = z.object({
  matchupIds: z.array(slug).min(1).max(2),
  geometryVersion: z
    .union([z.literal(2), z.literal(3), z.literal(6), z.literal(7), z.literal(8), z.literal(9), z.literal(TERRAIN_GEOMETRY_VERSION)])
    .optional(),
})
/** One section of one rules document, which is as much as a rules page reads. */
export const ruleSectionSchema = z.object({ documentId: slug, sectionId: slug })
export const dispositionSchema = z.object({ dispositionId: slug })
/** A faction page addresses its faction by route slug, older links by catalogue id. */
export const factionSchema = z.object({ catalogueId: slug.transform(currentCatalogueId) })

/** Saved rows are read back through these, so a hand-edited one fails loudly. */
export const savedPrepSchema = prepSchema

export const priceSchema = z
  .object({
    includeUnitLimits: z.boolean().optional(),
    catalogueId: id,
    detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX),
    disposition: id.nullable(),
    borrowedDetachmentId: detachmentIdSchema.nullable().optional(),
    limit: rosterLimit,
    units: picksSchema,
    waivedRules,
    optionalRules,
    fielded,
    fieldedAt,
  })
  .overwrite(fieldedOrCurrentIds)

export type PriceInput = z.infer<typeof priceSchema>

/** Exports whatever the builder is showing, so it works before a list is attached. */
export const exportRosterSchema = priceSchema
  .safeExtend({ name: z.string().trim().min(1).max(120), pointsBudget, format: z.enum(['readable', 'ros']).optional() })
  .superRefine(validatePointsBudget)
  .superRefine(({ format, detachmentIds }, context) => {
    // Tabletop Simulator files are built from datasheets, and a patrol's units have none.
    if (format === 'ros' && isPatrolList({ detachmentIds }))
      context.addIssue({ code: 'custom', path: ['format'], message: 'A Combat Patrol has no Tabletop Simulator file. Export it as text.' })
  })
  .overwrite(withStandardBudget)
export type ExportRosterInput = z.infer<typeof exportRosterSchema>
