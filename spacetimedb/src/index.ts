import { ScheduleAt } from 'spacetimedb'
import { SenderError, schema, table, t, type InferSchema, type ProcedureCtx, type ReducerCtx, type ViewCtx } from 'spacetimedb/server'
import {
  discoverListSchema,
  rankRosterEngagement,
  ROSTER_ACTIVITY_BATCH_SIZE,
  ROSTER_ENGAGEMENT_WINDOW,
  trendingCursor,
} from '../../src/core/rosterTrending'
import { detachmentIds, ROSTER_SOURCES, ROSTER_VISIBILITIES } from '../../src/core/savedRoster'
import { migrateStoredRoster } from '../../src/core/savedRosterMigrations'
import { lockedRosterRefusal, storedRosterContent } from '../../src/core/rosterLock'
import { listUnitCount } from '../../src/core/attachedUnits'
import { ROSTER_BATCH_ACTIONS, ROSTER_BATCH_CHANGES, ROSTER_BATCH_MAX, ROSTER_LIBRARY_BATCH_SIZE } from '../../src/core/rosterLibrary'
import { orderVariantGroup } from '../../src/core/rosterVariants'
import { discoveryPage, rosterDiscoveryQuerySchema } from '../../src/core/rosterDiscovery'
import { MAX_DATASHEET_PHOTOS, rankCollectionPhotos } from '../../src/core/collectionPhotos'
import {
  DEFAULT_PUSH_NOTIFICATIONS,
  NOTICE_ID,
  NOTICE_RETENTION_MS,
  NOTICES_PER_USER,
  PUSH_TOKENS_PER_USER,
  PUSH_PLATFORMS,
} from '../../src/core/notificationConfig'
import { noticeRecipients, type NoticeSubject, noticeSubjectSchema, type StoredNotice } from '../../src/core/notifications'
import { rosterPointsMarksSchema } from '../../src/core/rosterPointsMarks'
import { rosterConversionsSchema } from '../../src/core/rosterConversions'
import {
  customPointsBudget,
  POINTS_BUDGET_MAX,
  POINTS_BUDGET_MIN,
  pointsBudgetError,
  pointsBudgetOf,
  pointsSpent,
  withinArmyPoints,
  importedCommandRefusal,
  applyEntry,
  openPlaces,
  stillFilling,
  reduceBattle,
  validate,
  type FormatRuleId,
  type BattleState,
  type Command,
  type LoggedCommand,
} from '../../src/core/battle'
import { BATTLE_DIGEST_VERSION, battleDigest, type BattleDigest } from '../../src/core/battleDigest'
import { scoringDraftSchema, scoringMoment } from '../../src/core/scoringDraft'
import { teamDispositionChoices } from '../../src/core/teamDisposition'
import { DEFAULT_PLAYER_DEFAULTS, isPlayerDefaults } from '../../src/core/playerDefaults'
import {
  applyRosterFolderChange,
  NO_ROSTER_FOLDERS,
  rosterFolderChangeSchema,
  rosterFoldersSchema,
  type RosterFolders,
} from '../../src/core/rosterFolders'
import { BATTLE_ORDERS } from '../../src/core/battleFilter'
import { LIST_FILTER_SCOPES, LIST_PREFERENCES_MAX_LENGTH, listPreferencesSchema } from '../../src/core/listFilter'
import {
  BATTLE_CHOICE_PICKS_MAX_LENGTH,
  BATTLE_CHOICE_SCOPE_LIMIT,
  battleChoicePicksSchema,
  battleChoiceScopeSchema,
} from '../../src/core/battleChoicePicks'
import { matchupPairingSchema, RECENT_MATCHUP_LIMIT, recentMatchupSchema } from '../../src/core/recentMatchups'
import { onboardingTaskIds, tourTaskIds } from '../../src/core/onboarding'
import {
  alliedSealedEventRosterLimit,
  sealedEventAllowancesSchema,
  sealedEventArmyPointsError,
  sealedEventEntryPoints,
  sealedEventSeatRefusal,
  sealedEventSharesPoints,
  parseSealedEventAllowances,
  sealedEventAllowanceRefusal,
  sealedEventPlacesSeat,
  sealedEventWarlordValid,
  sealedEventWarlordWaived,
  sealedEventRegistrationFull,
  sealedEventRevealChecklist,
  sealedEventTitle,
  sealedEventSealingClosed,
  sealedEventTeams,
  sealedEventReminderRecipients,
  mayRemindSealedEvent,
  mayRevealSealedEvent,
  SEALED_EVENT_ADMIN_MAX,
  SEALED_EVENT_ADMISSIONS,
  SEALED_EVENT_MEMBER_MAX,
  SEALED_EVENT_MEMBER_MIN,
  SEALED_EVENT_VISIBILITIES,
  type SealedEventAdmission,
  type SealedEventEntryStatus,
  matchesSealedRoster,
  requiredSealedEventRosterLimit,
} from '../../src/core/sealedEvent'
import {
  clockLimitMinutes,
  commandSchema,
  frozenArmyRulesSchema,
  parseRosterSnapshot,
  rosterPickSchema,
  rosterSnapshotOrNull,
} from '../../src/core/commands'
import { SWISS_ROUNDS_MAX, swissResultLocked } from '../../src/core/swiss'
import {
  SQUAD_NAME_MAX_LENGTH,
  revealedSquadPicks,
  squadPairing,
  squadPickRefusal,
  squadRuleSchema,
  squadTables,
} from '../../src/core/squad'
import { standingsViewQuery, compareStandings, currentRating } from '../../src/core/standings'
import type { SyncProductActionName } from '../../src/core/syncProductActions'
import {
  hiddenListGameOpen,
  hiddenListGamePastAt,
  hiddenListGameTimeZoneSchema,
  GROUP_ADMIN_MAX,
  GROUP_DESCRIPTION_MAX_LENGTH,
  HIDDEN_LIST_GAME_SIDES,
  GROUP_MEMBER_MAX,
  GROUP_NAME_MAX_LENGTH,
  isGroupOrganizer,
  type GroupMemberStatus,
  type GroupRole,
} from '../../src/core/group'
import {
  GROUP_LEAGUE_PLAYERS_MAX,
  GROUP_LEAGUE_PLAYERS_MIN,
  GROUP_LEAGUE_SEED_MAX,
  leagueDeadlineReminderDue,
  leagueDraw,
  leagueFixtureStatus,
  leagueFixtureUnfinished,
} from '../../src/core/groupLeague'
import { admitConnection, authConfiguration, isLocalIssuer } from './admission'
import {
  ABILITY_REMINDERS_MAX,
  abilityReminderSchema,
  abilityRemindersFromRosters,
  currentAbilityReminder,
  legacyAbilityKey,
  ROSTER_REMINDERS_MAX,
  rosterReminderSchema,
} from '../../src/core/reminders'
import { boundedProgress, countsAsList, MAX_COLLECTION_MODELS, MAX_COLLECTION_DATASHEETS, MAX_COUNTS_AS } from '../../src/core/collection'
import { TABLE_SHAPES, type TableShape } from '../../src/core/tableShape'
import { guestSeatId, isGuestSeat } from '../../src/core/newBattle'
import { externalPlayerKey, IMPORT_SOURCES } from '../../src/core/importSources'
import { claimedLog, guestClaimRefusal, guestDeviceSubject, guestSessionCurrent } from '../../src/core/guestSession'
import { PROFILE_NAME_MAX_LENGTH } from '../../src/core/profileName'
import type { Roster } from '../../src/core/battle'
import { z } from 'zod'
import { productTables } from './productSchema'
import { UNIT_LOADOUTS_MAX, unitLoadoutNameSchema, unitLoadoutSchema } from '../../src/core/unitLoadouts'
import { productSyncRefusal } from './syncOutcome'

// Auth settings live in the module environment; the issuer, audience and operator columns stay
// because automatic migration cannot remove columns.
const settings = table(
  { name: 'settings' },
  {
    id: t.u8().primaryKey(),
    owner: t.identity(),
    operator: t.string(),
    issuer: t.string(),
    audience: t.string(),
  },
)

const sessionAccess = table(
  { name: 'session_access' },
  {
    subject: t.string().primaryKey(),
    identity: t.identity().index('btree'),
    userId: t.string().index('btree'),
    expiresAt: t.u64(),
  },
)

const adminSessions = table(
  { name: 'admin_sessions' },
  {
    subject: t.string().primaryKey(),
  },
)

const adminRevisions = table(
  { name: 'admin_revisions' },
  {
    scope: t.string().primaryKey(),
    revision: t.u64(),
  },
)

const revokedSession = table(
  { name: 'revoked_session' },
  {
    subject: t.string().primaryKey(),
  },
)

const accessExpiry = table(
  { name: 'access_expiry' },
  {
    scheduledId: t.u64().primaryKey().autoInc(),
    subject: t.string(),
    scheduledAt: t.scheduleAt(),
  },
)

const revocationExpiry = table(
  { name: 'revocation_expiry' },
  {
    scheduledId: t.u64().primaryKey().autoInc(),
    subject: t.string(),
    scheduledAt: t.scheduleAt(),
  },
)

const watchedBattles = table(
  { name: 'watched_battles' },
  {
    key: t.string().primaryKey(),
    subject: t.string().index('btree'),
    battleId: t.string().index('btree'),
  },
)

const rosterEngagementExpiry = table({ name: 'roster_engagement_expiry' }, { hour: t.u64().primaryKey(), scheduledAt: t.scheduleAt() })

const spacetime = schema(
  {
    settings,
    sessionAccess,
    adminSessions,
    adminRevisions,
    revokedSession,
    accessExpiry,
    revocationExpiry,
    watchedBattles,
    rosterEngagementExpiry,
    ...productTables,
  },
  { env: { AUTH_ISSUER: t.string(), AUTH_AUDIENCE: t.string(), OPERATOR_IDENTITY: t.string() } },
)
export default spacetime

type Context = ReducerCtx<InferSchema<typeof spacetime>>

const MAX_TOKEN_SECONDS = 600n
const MAX_ID_LENGTH = 128

const idInput = z.string().min(1).max(MAX_ID_LENGTH)

function validId(value: string) {
  return idInput.safeParse(value).success
}

/** The last row of the page before, newest first. */
const pageCursorInput = z.strictObject({ at: z.number().int().nonnegative(), id: z.string().max(MAX_ID_LENGTH) }).nullable()

/** Parses caller JSON against `inputSchema`, refusing malformed or invalid input with `message`. */
function decodePayload<S extends z.ZodType>(inputSchema: S, text: string, message: string): z.output<S> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new SenderError(message)
  }
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success) throw new SenderError(message)
  return parsed.data
}

function nowSeconds(ctx: Context) {
  return ctx.timestamp.microsSinceUnixEpoch / 1_000_000n
}

function revoke(ctx: Context, subject: string) {
  if (!validId(subject)) throw new SenderError('Invalid session')
  if (ctx.db.revokedSession.subject.find(subject)) return
  ctx.db.revokedSession.insert({ subject })
  ctx.db.sessionAccess.subject.delete(subject)
  ctx.db.adminSessions.subject.delete(subject)
  for (const row of Array.from(ctx.db.watchedBattles.subject.filter(subject))) ctx.db.watchedBattles.key.delete(row.key)
  ctx.db.revocationExpiry.insert({
    scheduledId: 0n,
    subject,
    scheduledAt: ScheduleAt.time((nowSeconds(ctx) + MAX_TOKEN_SECONDS) * 1_000_000n),
  })
}

function activeSession(ctx: Context) {
  const current = ctx.db.sessionAccess.identity.filter(ctx.sender).next().value
  if (!current || current.expiresAt <= nowSeconds(ctx) || ctx.db.revokedSession.subject.find(current.subject)) {
    throw new SenderError('Session expired')
  }
  return current
}

function auth(ctx: Context) {
  try {
    return authConfiguration(ctx.env)
  } catch {
    throw new SenderError('Invalid auth configuration')
  }
}

function requireOperator(ctx: Context) {
  if (ctx.sender.toHexString() !== auth(ctx).operator) throw new SenderError('Operator required')
}

function operatorTx<T>(ctx: ProcedureCtx<InferSchema<typeof spacetime>>, run: (tx: Context) => T) {
  return ctx.withTx((tx) => {
    requireOperator(tx)
    return run(tx)
  })
}

const ROSTER_LOANS_PER_ROSTER = 100

type ProductScope =
  | 'rosters'
  | 'collection'
  | 'favourites'
  | 'friends'
  | 'invites'
  | 'onboarding'
  | 'settings'
  | 'sealed-events'
  | 'groups'
  | 'battles'
  | 'simulator'
  | 'achievements'
  | 'notifications'

/** Scopes whose writes can change a player's medals. Battles move them through their stored results instead. */
const ACHIEVEMENT_SCOPES = new Set<ProductScope>([
  'rosters',
  'collection',
  'favourites',
  'friends',
  'settings',
  'sealed-events',
  'groups',
  'simulator',
])

function touchProduct(ctx: Context, userId: string, ...scopes: ProductScope[]) {
  // Nobody signs in as a guest, so nobody would ever read its revisions or delete them with an account.
  if (isGuestSeat(userId)) return
  for (const scope of scopes) {
    const key = JSON.stringify([userId, scope])
    const current = ctx.db.productRevisions.key.find(key)
    if (current) ctx.db.productRevisions.key.update({ ...current, revision: current.revision + 1n })
    else ctx.db.productRevisions.insert({ key, userId, scope, revision: 1n })
  }
  if (scopes.some((scope) => ACHIEVEMENT_SCOPES.has(scope))) recheckAchievements(ctx, userId)
}

type PublicScope =
  | 'collection'
  | 'battles'
  | 'rosters'
  | 'sealed-events'
  | 'groups'
  | 'invites'
  | 'standings'
  | 'opponents'
  | 'discover-activity'

type ScopeRevision = { scope: string; revision: bigint }

function bumpRevision(
  revisions: {
    scope: { find(scope: string): ScopeRevision | null; update(row: ScopeRevision): unknown }
    insert(row: ScopeRevision): unknown
  },
  scope: string,
) {
  const current = revisions.scope.find(scope)
  if (current) revisions.scope.update({ ...current, revision: current.revision + 1n })
  else revisions.insert({ scope, revision: 1n })
}

function touchPublic(ctx: Context, scope: PublicScope) {
  bumpRevision(ctx.db.publicRevisions, scope)
}

const engagementKey = z.string().regex(/^[0-9a-f]{64}$/)
const engagementWindow = BigInt(ROSTER_ENGAGEMENT_WINDOW)
const hourMs = 3_600_000n

export const recordRosterEngagement = spacetime.reducer(
  { listKey: t.string(), reader: t.string(), list: t.string(), kept: t.bool() },
  (ctx, { listKey, reader, list, kept }) => {
    requireOperator(ctx)
    if (!engagementKey.safeParse(listKey).success || !engagementKey.safeParse(reader).success || list.length > 400)
      throw new SenderError('Invalid roster engagement')
    decodePayload(discoverListSchema, list, 'Invalid discovery list')
    const at = nowMs(ctx)
    const key = JSON.stringify([listKey, reader, kept])
    const held = ctx.db.rosterEngagement.key.find(key)
    if (held) ctx.db.rosterEngagement.key.update({ ...held, at })
    else ctx.db.rosterEngagement.insert({ key, listKey, reader, list, kept, at })
    if (!held || held.at <= at - engagementWindow) touchPublic(ctx, 'discover-activity')
    const hour = (at + engagementWindow + hourMs - 1n) / hourMs
    if (!ctx.db.rosterEngagementExpiry.hour.find(hour))
      ctx.db.rosterEngagementExpiry.insert({ hour, scheduledAt: ScheduleAt.time(hour * hourMs * 1_000n) })
  },
)

export const deleteRosterEngagement = spacetime.reducer({ reader: t.string() }, (ctx, { reader }) => {
  requireOperator(ctx)
  if (ctx.db.rosterEngagement.reader.delete(reader)) touchPublic(ctx, 'discover-activity')
})

export const expireRosterEngagement = spacetime.reducer(
  { onSchedule: rosterEngagementExpiry },
  { timer: rosterEngagementExpiry.rowType },
  (ctx) => {
    const cutoff = nowMs(ctx) - engagementWindow
    const expired = Array.from(ctx.db.rosterEngagement.iter()).filter((row) => row.at <= cutoff)
    for (const row of expired) ctx.db.rosterEngagement.key.delete(row.key)
    if (expired.length) touchPublic(ctx, 'discover-activity')
  },
)

export const rosterEngagementCounts = spacetime.procedure({ keys: t.array(t.string()) }, t.string(), (ctx, { keys }) =>
  operatorTx(ctx, (tx) => {
    if (keys.length > ROSTER_ACTIVITY_BATCH_SIZE || keys.some((key) => !engagementKey.safeParse(key).success))
      throw new SenderError('Invalid roster engagement keys')
    const cutoff = nowMs(tx) - engagementWindow
    return productJson(
      keys.map((key) => {
        let keeps = 0
        let opens = 0
        for (const row of tx.db.rosterEngagement.listKey.filter(key)) {
          if (row.at <= cutoff) continue
          if (row.kept) keeps++
          else opens++
        }
        return keeps || opens ? { keeps, opens } : null
      }),
    )
  }),
)

export const rankedRosterActivity = spacetime.procedure({ before: t.string() }, t.string(), (ctx, { before }) =>
  operatorTx(ctx, (tx) => {
    const cursor = decodePayload(trendingCursor.nullable(), before, 'Invalid roster activity cursor')
    const at = nowMs(tx)
    const asOf = cursor ? Math.min(cursor.asOf, safeNumber(at)) : safeNumber(at)
    // The table holds little beyond the window, as expired rows are deleted hourly, so a scan costs about what a range would.
    const since = BigInt(asOf) - engagementWindow
    return productJson(
      rankRosterEngagement(
        Array.from(tx.db.rosterEngagement.iter()).filter((row) => row.at > since),
        asOf,
        cursor,
      ),
    )
  }),
)

/** A battle's log or seats changed: its feeds refetch, and `battleChanges` hands it to the leaderboard again. */
function touchBattle(ctx: Context, battleId: string) {
  touchPublic(ctx, 'battles')
  const revision = ctx.db.publicRevisions.scope.find('battles')!.revision
  ctx.db.battleChanges.battleId.delete(battleId)
  ctx.db.battleChanges.insert({ battleId, revision })
  ctx.db.battleActivity.battleId.delete(battleId)
  ctx.db.battleFinishes.battleId.delete(battleId)
  ctx.db.battleStarts.battleId.delete(battleId)
}

/** Files every battle whose log or seats changed since the last sync under the UTC day of its last activity. */
function syncFeedOrder(ctx: Context) {
  const revision = ctx.db.publicRevisions.scope.find('battles')?.revision ?? 0n
  const state = ctx.db.battleFeedState.scope.find('public')
  if (state?.revision === revision) return state
  const changed = !state
    ? Array.from(ctx.db.battles.iter(), (battle) => battle.id)
    : revision - state.revision > BigInt(CHANGES_SCANNED_BY_REVISION)
      ? Array.from(ctx.db.battleChanges.iter()).flatMap((row) => (row.revision > state.revision ? [row.battleId] : []))
      : Array.from({ length: Number(revision - state.revision) }, (_, at) =>
          Array.from(ctx.db.battleChanges.revision.filter(state.revision + 1n + BigInt(at)), (row) => row.battleId),
        ).flat()
  const synced = { scope: 'public', revision, firstDay: state?.firstDay ?? 0xffff_ffff, lastDay: state?.lastDay ?? 0 }
  for (const battleId of changed) {
    ctx.db.battleFeedOrder.battleId.delete(battleId)
    const battle = ctx.db.battles.id.find(battleId)
    if (!battle) continue
    const at = lastActivity(ctx, battle)
    const day = finishedDay(at)
    synced.firstDay = Math.min(synced.firstDay, day)
    synced.lastDay = Math.max(synced.lastDay, day)
    ctx.db.battleFeedOrder.insert({ battleId, at, day })
  }
  if (state) ctx.db.battleFeedState.scope.update(synced)
  else ctx.db.battleFeedState.insert(synced)
  return synced
}

/** When a battle last had a command, read from its log only the first time after the log changed. */
function lastActivity(ctx: Context, battle: { id: string; createdAt: bigint }) {
  const stored = ctx.db.battleActivity.battleId.find(battle.id)
  if (stored) return stored.at
  let at = battle.createdAt
  for (const command of ctx.db.commands.battleId.filter(battle.id)) if (command.at > at) at = command.at
  ctx.db.battleActivity.insert({ battleId: battle.id, at })
  return at
}

function touchAdmin(ctx: Context) {
  bumpRevision(ctx.db.adminRevisions, 'admin-users')
}

function touchFriends(ctx: Context, leftId: string, rightId: string) {
  touchProduct(ctx, leftId, 'friends', 'onboarding')
  touchProduct(ctx, rightId, 'friends', 'onboarding')
}

type RosterLoan = NonNullable<ReturnType<Context['db']['rosterLoans']['key']['find']>>

function endLoan(ctx: Context, loan: RosterLoan) {
  ctx.db.rosterLoans.key.delete(loan.key)
  touchProduct(ctx, loan.ownerId, 'rosters')
  touchProduct(ctx, loan.borrowerId, 'rosters')
}

function endLoans(ctx: Context, rosterId: string) {
  for (const loan of Array.from(ctx.db.rosterLoans.rosterId.filter(rosterId))) endLoan(ctx, loan)
}

function touchBorrowers(ctx: Context, rosterId: string) {
  for (const loan of ctx.db.rosterLoans.rosterId.filter(rosterId)) touchProduct(ctx, loan.borrowerId, 'rosters')
}

/** A loan lasts only while the two players stay friends, so a removed friendship also ends it at the next read. */
function activeLoan(ctx: Context, rosterId: string, borrowerId: string) {
  const loan = ctx.db.rosterLoans.key.find(JSON.stringify([rosterId, borrowerId]))
  return loan && friendshipBetween(ctx, loan.ownerId, borrowerId)?.acceptedAt !== undefined ? loan : undefined
}

type SealedEventRow = NonNullable<ReturnType<Context['db']['sealedEvents']['id']['find']>>
type TournamentRow = NonNullable<ReturnType<Context['db']['tournaments']['id']['find']>>
type HiddenListGameRow = NonNullable<ReturnType<Context['db']['hiddenListGames']['eventId']['find']>>
type GroupRow = NonNullable<ReturnType<Context['db']['groups']['id']['find']>>

/** Who runs a sealed event and on what terms: a tournament, or the group whose game it is. */
type EventHost =
  | { kind: 'tournament'; tournament: TournamentRow; event: SealedEventRow }
  | { kind: 'group'; game: HiddenListGameRow; group: GroupRow; event: SealedEventRow }

function hostOfEvent(ctx: Context, event: SealedEventRow): EventHost | undefined {
  const tournament = ctx.db.tournaments.eventId.find(event.id)
  if (tournament) return { kind: 'tournament', tournament, event }
  const game = ctx.db.hiddenListGames.eventId.find(event.id)
  const group = game && ctx.db.groups.id.find(game.groupId)
  return game && group ? { kind: 'group', game, group, event } : undefined
}

/** The event a tournament's token or an event's own token names; a hidden-list game's address is its event's token. */
function eventHost(ctx: Context, token: string) {
  const tournament = ctx.db.tournaments.token.find(token)
  const event = tournament ? ctx.db.sealedEvents.id.find(tournament.eventId) : ctx.db.sealedEvents.token.find(token)
  return event && hostOfEvent(ctx, event)
}

/**
 * The event a command or read names. One queued before each event had its own host may name its old league, now its
 * group, beside the event's own token.
 */
function namedHost(ctx: Context, token: string, eventToken: string) {
  if (!eventToken) return eventHost(ctx, token)
  const event = ctx.db.sealedEvents.token.find(eventToken)
  const host = event && hostOfEvent(ctx, event)
  return host && [hostToken(host), host.event.token, host.kind === 'group' ? host.group.token : null].includes(token) ? host : undefined
}

/** The address an event's page and its battles' logs name it by. */
const hostToken = (host: EventHost) => (host.kind === 'tournament' ? host.tournament.token : host.event.token)

function tournamentAdminIds(ctx: Context, tournamentId: string) {
  return Array.from(ctx.db.tournamentAdmins.tournamentId.filter(tournamentId), (row) => row.userId)
}

/** Everyone who runs an event: a tournament's owner and admins, or the organizers of the group whose game it is. */
function hostOrganizerIds(ctx: Context, host: EventHost) {
  if (host.kind === 'tournament') return [host.tournament.ownerId, ...tournamentAdminIds(ctx, host.tournament.id)]
  return groupOrganizerIds(ctx, host.group)
}

function groupOrganizerIds(ctx: Context, group: GroupRow) {
  const members = groupMemberRows(ctx, group)
  return members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId)
}

/** A tournament's own entry rules; a hidden-list game lets its group's members in outright, with no limit beyond the group's. */
function hostEntryRules(host: EventHost) {
  return host.kind === 'tournament'
    ? { admission: host.tournament.admission as SealedEventAdmission, playerLimit: host.tournament.playerLimit ?? null }
    : { admission: 'automatic' as const, playerLimit: null }
}

/** What an event is called wherever it is named on its own, as `sealedEventTitle` reads it. */
function eventTitle(host: EventHost) {
  return sealedEventTitle({
    tournament: host.kind === 'tournament' ? host.tournament : null,
    group: host.kind === 'group' ? host.group : null,
    ...eventPoints(host.event),
    pointsBudget: host.event.pointsBudget,
  })
}

function touchEvent(ctx: Context, host: EventHost) {
  const users = new Set(hostOrganizerIds(ctx, host))
  for (const entry of ctx.db.sealedEventEntries.eventId.filter(host.event.id)) users.add(entry.userId)
  for (const userId of users) touchProduct(ctx, userId, 'sealed-events', 'onboarding')
  touchPublic(ctx, 'sealed-events')
  if (host.kind === 'group') touchGroup(ctx, host.group.id)
}

function touchEventById(ctx: Context, eventId: string) {
  const event = ctx.db.sealedEvents.id.find(eventId)
  const host = event && hostOfEvent(ctx, event)
  if (host) touchEvent(ctx, host)
}

function deleteBattle(ctx: Context, battleId: string) {
  const seats = Array.from(ctx.db.battleUsers.battleId.filter(battleId))
  const eventBattle = ctx.db.eventBattles.battleId.find(battleId)
  for (const seat of seats) touchProduct(ctx, seat.userId, 'battles', 'onboarding', 'notifications')
  resolveBattleNotices(ctx, battleId, [...seats.map((seat) => seat.userId), ...battleInvitees(ctx, battleId)])
  touchBattle(ctx, battleId)
  touchPublic(ctx, 'standings')
  touchAdmin(ctx)
  if (eventBattle) touchEventById(ctx, eventBattle.eventId)
  for (const row of Array.from(ctx.db.watchedBattles.battleId.filter(battleId))) ctx.db.watchedBattles.key.delete(row.key)
  dropScoringDrafts(ctx, battleId)
  for (const row of Array.from(ctx.db.commands.battleId.filter(battleId))) ctx.db.commands.key.delete(row.key)
  for (const seat of seats) ctx.db.battleUsers.key.delete(seat.key)
  for (const row of Array.from(ctx.db.guestSeats.battleId.filter(battleId))) ctx.db.guestSeats.seatId.delete(row.seatId)
  // A deleted table battle frees its pairing, so the two players can start it again.
  if (eventBattle)
    for (const pairing of Array.from(ctx.db.roundPairings.eventId.filter(eventBattle.eventId)))
      if (pairing.battleId === battleId) ctx.db.roundPairings.key.update({ ...pairing, battleId: undefined })
  ctx.db.eventBattles.battleId.delete(battleId)
  ctx.db.groupBattles.battleId.delete(battleId)
  ctx.db.battleImports.battleId.delete(battleId)
  for (const row of Array.from(ctx.db.importedSeats.battleId.filter(battleId))) ctx.db.importedSeats.key.delete(row.key)
  ctx.db.battleDrafts.battleId.delete(battleId)
  ctx.db.battleInvites.battleId.delete(battleId)
  ctx.db.battles.id.delete(battleId)
}

/** Removes an event and its host with everything sealed, chosen and paired in it; its battles stay. */
function deleteHost(ctx: Context, host: EventHost) {
  touchEvent(ctx, host)
  const eventId = host.event.id
  for (const row of Array.from(ctx.db.sealedEventRosterSharing.eventId.filter(eventId))) ctx.db.sealedEventRosterSharing.key.delete(row.key)
  for (const row of Array.from(ctx.db.sealedEventEntries.eventId.filter(eventId))) ctx.db.sealedEventEntries.key.delete(row.key)
  clearTeamPicks(ctx, eventId)
  for (const row of Array.from(ctx.db.eventBattles.eventId.filter(eventId))) ctx.db.eventBattles.battleId.delete(row.battleId)
  for (const row of Array.from(ctx.db.roundPairings.eventId.filter(eventId))) ctx.db.roundPairings.key.delete(row.key)
  clearSquads(ctx, eventId)
  ctx.db.sealedEvents.id.delete(eventId)
  if (host.kind === 'group') {
    ctx.db.hiddenListGames.eventId.delete(eventId)
    return
  }
  for (const row of Array.from(ctx.db.tournamentAdmins.tournamentId.filter(host.tournament.id))) ctx.db.tournamentAdmins.key.delete(row.key)
  ctx.db.tournaments.id.delete(host.tournament.id)
}

function touchGroup(ctx: Context, groupId: string) {
  const group = ctx.db.groups.id.find(groupId)
  if (!group) return
  touchProduct(ctx, group.ownerId, 'groups')
  for (const member of ctx.db.groupMembers.groupId.filter(groupId)) touchProduct(ctx, member.userId, 'groups')
  touchPublic(ctx, 'groups')
}

const GROUP_MEMBERS_ONLY = 'every player must be a member of the group'
const SWISS_RESULT_LOCKED = 'a later round is paired on this result, so only the organizer can reopen it'

/** A Swiss table's round, the latest round paired in its event, and who runs that event, or null for any other battle. */
function swissTable(ctx: Context, battleId: string) {
  const link = ctx.db.eventBattles.battleId.find(battleId)
  if (!link) return null
  const pairings = Array.from(ctx.db.roundPairings.eventId.filter(link.eventId))
  const paired = pairings.find((pairing) => pairing.battleId === battleId)
  if (!paired) return null
  const event = ctx.db.sealedEvents.id.find(link.eventId)
  const host = event && hostOfEvent(ctx, event)
  // A running league's fixtures key on the league as an event's tables do on the event; an ended league's are nobody's to change.
  const league = !event ? ctx.db.groupLeagues.id.find(link.eventId) : undefined
  const group = league && ctx.db.groups.id.find(league.groupId)
  return {
    battleRound: paired.round,
    latestPairedRound: Math.max(
      ...pairings.map((pairing) => pairing.round),
      ...Array.from(ctx.db.squadMatches.eventId.filter(link.eventId), (match) => match.round),
    ),
    organizerIds: host ? hostOrganizerIds(ctx, host) : group ? groupOrganizerIds(ctx, group) : [],
  }
}

function isGroupMember(ctx: Context, groupId: string, userId: string) {
  return ctx.db.groupMembers.key.find(JSON.stringify([groupId, userId]))?.status === 'accepted'
}

/** A group's hidden-list games, newest first; a league's sealed lists are its own, never one of these. */
function hiddenListGameHosts(ctx: Context, group: GroupRow) {
  return Array.from(ctx.db.hiddenListGames.groupId.filter(group.id))
    .flatMap((game) => {
      if (game.leagueId !== undefined) return []
      const event = ctx.db.sealedEvents.id.find(game.eventId)
      return event ? [{ kind: 'group' as const, game, group, event }] : []
    })
    .sort(
      (a, b) =>
        Number(b.game.createdAt - a.game.createdAt) ||
        Number(a.game.supersededAt !== undefined) - Number(b.game.supersededAt !== undefined),
    )
}

/** The game holding a league's sealed lists, if the league seals them. */
function leagueGameHost(ctx: Context, group: GroupRow, leagueId: string) {
  const game = Array.from(ctx.db.hiddenListGames.groupId.filter(group.id)).find((row) => row.leagueId === leagueId)
  const event = game && ctx.db.sealedEvents.id.find(game.eventId)
  return game && event ? { kind: 'group' as const, game, group, event } : undefined
}

/** Operations on a league's sealed lists; joining, revealing and playing go through the league itself. */
const LEAGUE_GAME_OPERATIONS = new Set(['update', 'submit', 'unseal', 'share-roster', 'dismiss-roster-sharing', 'create-battle'])

function gamePastAt(ctx: Context, { game, event }: Extract<EventHost, { kind: 'group' }>) {
  // A league's lists stay open while it runs and close when it ends.
  if (game.leagueId !== undefined) {
    if (ctx.db.groupLeagues.id.find(game.leagueId)) return null
    return safeNumber(ctx.db.pastGroupLeagues.id.find(game.leagueId)?.endedAt ?? game.createdAt)
  }
  return hiddenListGamePastAt({
    playsAt: event.playsAt === undefined ? null : Number(event.playsAt),
    revealedAt: event.revealedAt === undefined ? null : Number(event.revealedAt),
    supersededAt: game.supersededAt === undefined ? null : Number(game.supersededAt),
    timeZone: game.timeZone ?? 'UTC',
  })
}

function pastHiddenListGame(ctx: Context, host: EventHost) {
  return host.kind === 'group' && !hiddenListGameOpen({ pastAt: gamePastAt(ctx, host) }, safeNumber(nowMs(ctx)))
}

/** How many battles a group has and when the latest began, for its card. */
function groupActivity(ctx: Context, groupId: string) {
  const ids = new Set(groupBattleIds(ctx, groupId))
  let lastBattleAt: bigint | null = null
  for (const id of ids) {
    const createdAt = ctx.db.battles.id.find(id)?.createdAt
    if (createdAt !== undefined && (lastBattleAt === null || createdAt > lastBattleAt)) lastBattleAt = createdAt
  }
  return { battleCount: ids.size, lastBattleAt }
}

/** Battles that count for a group: those tagged for it, and those its games started. */
function* groupBattleIds(ctx: Context, groupId: string) {
  for (const row of ctx.db.groupBattles.groupId.filter(groupId)) yield row.battleId
  for (const game of ctx.db.hiddenListGames.groupId.filter(groupId))
    for (const row of ctx.db.eventBattles.eventId.filter(game.eventId)) yield row.battleId
}

/**
 * Moves whenever a battle counting for the group changes, joins it or leaves it: any change touches the battle at a new
 * highest revision, and one leaving without a change elsewhere lowers the count.
 */
function groupBattlesRevision(ctx: Context, groupId: string) {
  const ids = new Set(groupBattleIds(ctx, groupId))
  let latest = 0n
  for (const id of ids) {
    const revision = ctx.db.battleChanges.battleId.find(id)?.revision ?? 0n
    if (revision > latest) latest = revision
  }
  return `${ids.size}:${latest}`
}

/** Whether `groupBattleIds` yields this battle for any group. */
function isGroupBattle(ctx: Context, battleId: string) {
  const game = ctx.db.eventBattles.battleId.find(battleId)
  return Boolean(ctx.db.groupBattles.battleId.find(battleId) ?? (game && ctx.db.hiddenListGames.eventId.find(game.eventId)))
}

/** Groups every seat belongs to, none of them a guest or practice opponent: the groups this battle may count for. */
function battleGroupIds(ctx: Context, seats: readonly { id: string; automated: boolean }[]) {
  if (seats.some((seat) => seat.automated || isGuestSeat(seat.id))) return []
  const [first, ...rest] = seats
  if (!first) return []
  return Array.from(ctx.db.groupMembers.userId.filter(first.id))
    .filter((row) => row.status === 'accepted')
    .map((row) => row.groupId)
    .filter((groupId) => rest.every((seat) => isGroupMember(ctx, groupId, seat.id)))
}

/** Rewrites a battle's group index row from its log, so a choice and its undo both land in the index. */
function indexGroupBattle(ctx: Context, battleId: string) {
  const { groupId } = battleState(ctx, battleId).state
  ctx.db.groupBattles.battleId.delete(battleId)
  if (groupId) ctx.db.groupBattles.insert({ battleId, groupId })
}

/** A group takes its games with it; their battles stay. */
function deleteGroup(ctx: Context, group: GroupRow) {
  for (const host of hiddenListGameHosts(ctx, group)) deleteHost(ctx, host)
  const league = ctx.db.groupLeagues.groupId.find(group.id)
  if (league) deleteLeague(ctx, league)
  for (const past of Array.from(ctx.db.pastGroupLeagues.groupId.filter(group.id))) {
    const game = leagueGameHost(ctx, group, past.id)
    if (game) deleteHost(ctx, game)
    deleteLeagueFixtures(ctx, past.id)
    ctx.db.pastGroupLeagues.id.delete(past.id)
  }
  touchGroup(ctx, group.id)
  for (const row of Array.from(ctx.db.groupMembers.groupId.filter(group.id))) ctx.db.groupMembers.key.delete(row.key)
  for (const row of Array.from(ctx.db.groupBattles.groupId.filter(group.id))) ctx.db.groupBattles.battleId.delete(row.battleId)
  ctx.db.groups.id.delete(group.id)
}

type LeagueRow = NonNullable<ReturnType<Context['db']['groupLeagues']['id']['find']>>

const leaguePlayerKey = (leagueId: string, userId: string) => JSON.stringify([leagueId, userId])

const byJoined = (a: { joinedAt: bigint; userId: string }, b: { joinedAt: bigint; userId: string }) =>
  a.joinedAt < b.joinedAt ? -1 : a.joinedAt > b.joinedAt ? 1 : a.userId.localeCompare(b.userId)

function leaguePlayers(ctx: Context, leagueId: string) {
  return Array.from(ctx.db.groupLeaguePlayers.leagueId.filter(leagueId)).sort(byJoined)
}

function deleteLeagueFixtures(ctx: Context, leagueId: string) {
  for (const row of Array.from(ctx.db.eventBattles.eventId.filter(leagueId))) ctx.db.eventBattles.battleId.delete(row.battleId)
  for (const row of Array.from(ctx.db.roundPairings.eventId.filter(leagueId))) ctx.db.roundPairings.key.delete(row.key)
}

/** A published league that ends is kept with its fixtures so its table can still be read; a draft has nothing to keep. */
function endLeague(ctx: Context, league: LeagueRow) {
  if (league.publishedAt === undefined) return deleteLeague(ctx, league)
  ctx.db.pastGroupLeagues.insert({
    id: league.id,
    groupId: league.groupId,
    publishedAt: league.publishedAt,
    endedAt: nowMs(ctx),
    players: JSON.stringify(leaguePlayers(ctx, league.id).map((row) => ({ userId: row.userId, withdrawn: row.withdrawn }))),
  })
  for (const row of Array.from(ctx.db.groupLeaguePlayers.leagueId.filter(league.id))) ctx.db.groupLeaguePlayers.key.delete(row.key)
  ctx.db.groupLeagues.id.delete(league.id)
}

/** A league takes its players, sealed lists and fixtures with it; its battles stay. */
function deleteLeague(ctx: Context, league: LeagueRow) {
  const group = ctx.db.groups.id.find(league.groupId)
  const game = group && leagueGameHost(ctx, group, league.id)
  if (game) deleteHost(ctx, game)
  for (const row of Array.from(ctx.db.groupLeaguePlayers.leagueId.filter(league.id))) ctx.db.groupLeaguePlayers.key.delete(row.key)
  deleteLeagueFixtures(ctx, league.id)
  ctx.db.groupLeagues.id.delete(league.id)
}

/**
 * Takes a player out of their group's league: out of a draft altogether, or withdrawn from a published one, whose
 * unfinished fixtures become void. A battle still being played leaves its fixture and counts for the group alone.
 */
function leaveLeague(ctx: Context, groupId: string, userId: string) {
  const league = ctx.db.groupLeagues.groupId.find(groupId)
  const row = league && ctx.db.groupLeaguePlayers.key.find(leaguePlayerKey(league.id, userId))
  if (!league || !row || row.withdrawn) return false
  if (league.publishedAt === undefined) {
    ctx.db.groupLeaguePlayers.key.delete(row.key)
    // In a league that seals lists, a list is how a player is in its draft, so leaving takes it back.
    const group = ctx.db.groups.id.find(groupId)
    const game = group && leagueGameHost(ctx, group, league.id)
    if (game) {
      ctx.db.sealedEventEntries.key.delete(JSON.stringify([game.event.id, userId]))
      touchEvent(ctx, game)
    }
    return true
  }
  ctx.db.groupLeaguePlayers.key.update({ ...row, withdrawn: true })
  for (const fixture of roundPairings(ctx, league.id))
    if ((fixture.aId === userId || fixture.bId === userId) && fixture.battleId !== undefined && !pairingFinished(ctx, fixture)) {
      ctx.db.eventBattles.battleId.delete(fixture.battleId)
      ctx.db.roundPairings.key.update({ ...fixture, battleId: undefined })
    }
  return true
}

/** Takes a player who left the group out of its games still sealing lists; a revealed game keeps its record of them. */
function leaveHiddenListGames(ctx: Context, group: GroupRow, userId: string) {
  for (const host of hiddenListGameHosts(ctx, group)) {
    const { event } = host
    const entry = ctx.db.sealedEventEntries.key.find(JSON.stringify([event.id, userId]))
    if (!entry || event.revealedAt !== undefined) continue
    holdToSide(ctx, event, entry)
    if (entry.teamId) clearTeamPicks(ctx, event.id, new Set([entry.teamId]))
    ctx.db.sealedEventEntries.key.delete(entry.key)
    touchEvent(ctx, host)
  }
}

const NOT_A_FIXTURE = 'this battle is not an open fixture of the league'

/** The open fixture a new battle plays: its two players only, both still in the league, counted for its group. */
function openFixture(
  ctx: Context,
  key: string,
  battle: Pick<z.infer<typeof newBattle>, 'userId' | 'allyIds' | 'opponentIds' | 'guestNames' | 'initialCommands'>,
) {
  const fixture = ctx.db.roundPairings.key.find(key)
  const league = fixture && ctx.db.groupLeagues.id.find(fixture.eventId)
  if (!fixture || !league || league.publishedAt === undefined || fixture.bId === undefined || fixture.battleId !== undefined)
    throw new SenderError(NOT_A_FIXTURE)
  const playing = (userId: string) => ctx.db.groupLeaguePlayers.key.find(leaguePlayerKey(league.id, userId))?.withdrawn === false
  const players = new Set([fixture.aId, fixture.bId])
  if (
    battle.allyIds.length ||
    battle.guestNames.length ||
    battle.opponentIds.length !== 1 ||
    !players.has(battle.userId) ||
    !players.has(battle.opponentIds[0]!) ||
    !playing(fixture.aId) ||
    !playing(fixture.bId) ||
    !battle.initialCommands.some((command) => command.kind === 'set-battle-group' && command.groupId === league.groupId)
  )
    throw new SenderError(NOT_A_FIXTURE)
  return { fixture, league }
}

/** A league's sealed lists as its page reads them: their terms and who has sealed, never the lists themselves. */
function leagueGameView(ctx: Context, group: GroupRow, leagueId: string) {
  const host = leagueGameHost(ctx, group, leagueId)
  if (!host) return null
  const { event } = host
  return {
    token: event.token,
    rosterLimit: event.rosterLimit ?? null,
    pointsBudget: event.pointsBudget ?? null,
    revealedAt: event.revealedAt ?? null,
    sealedIds: sealedEventEntriesFor(ctx, event.id).flatMap((entry) =>
      entry.status === 'accepted' && entry.rosterSnapshot !== undefined ? [entry.userId] : [],
    ),
  }
}

const leagueRounds = (json: string | undefined) => (json === undefined ? [] : (JSON.parse(json) as (number | null)[]))
const leagueDeadlines = (league: LeagueRow) => leagueRounds(league.deadlines)

/** A group's league as every reader sees it; a draft's fixtures are drawn from its seed by whoever reads it. */
function leagueRecord(ctx: Context, group: GroupRow) {
  const league = ctx.db.groupLeagues.groupId.find(group.id)
  if (!league) return null
  return {
    game: leagueGameView(ctx, group, league.id),
    seed: league.seed,
    createdAt: league.createdAt,
    publishedAt: league.publishedAt ?? null,
    deadlines: leagueDeadlines(league),
    clockLimitMinutes: league.clockLimitMinutes ?? null,
    players: leaguePlayers(ctx, league.id).map((row) => ({ userId: row.userId, withdrawn: row.withdrawn })),
    fixtures: roundPairings(ctx, league.id).map((pairing) => pairingView(ctx, pairing)),
  }
}

export const init = spacetime.init((ctx) => {
  auth(ctx)
  ctx.db.settings.insert({ id: 0, owner: ctx.sender, operator: '', issuer: '', audience: '' })
})

export const onConnect = spacetime.clientConnected((ctx) => {
  const { issuer, audience, operator } = auth(ctx)
  const admission = admitConnection({
    trusted: ctx.db.settings.id.find(0)?.owner.isEqual(ctx.sender) || operator === ctx.sender.toHexString(),
    senderHex: ctx.sender.toHexString(),
    jwt: ctx.senderAuth.jwt,
    issuer,
    audience,
    now: nowSeconds(ctx),
    maxTokenSeconds: MAX_TOKEN_SECONDS,
    isRevoked: (subject) => Boolean(ctx.db.revokedSession.subject.find(subject)),
    holdsGuestSeat: (seatId, subject) => {
      const device = ctx.db.guestSeats.seatId.find(seatId)
      return (
        device?.deviceHash !== undefined &&
        device.joinedAt !== undefined &&
        guestDeviceSubject(device.deviceHash) === subject &&
        guestSessionCurrent(safeNumber(device.joinedAt), safeNumber(nowMs(ctx)))
      )
    },
  })
  if (admission.kind === 'refused') throw new SenderError('Invalid auth token')
  if (admission.kind !== 'player') return
  const { subject, userId, expiresAt, isAdmin } = admission
  const current = ctx.db.sessionAccess.subject.find(subject)
  if (current && (!current.identity.isEqual(ctx.sender) || current.userId !== userId)) throw new SenderError('Session identity changed')
  if (current) ctx.db.sessionAccess.subject.update({ ...current, expiresAt })
  else
    ctx.db.sessionAccess.insert({
      subject,
      identity: ctx.sender,
      userId,
      expiresAt,
    })
  if (isAdmin && !ctx.db.adminSessions.subject.find(subject)) ctx.db.adminSessions.insert({ subject })
  if (!isAdmin) ctx.db.adminSessions.subject.delete(subject)
  ctx.db.accessExpiry.insert({ scheduledId: 0n, subject, scheduledAt: ScheduleAt.time(expiresAt * 1_000_000n) })
})

export const revokeSession = spacetime.reducer({ subject: t.string() }, (ctx, { subject }) => {
  requireOperator(ctx)
  revoke(ctx, subject)
})

export const deleteUserData = spacetime.reducer({ userId: t.string() }, (ctx, { userId }) => {
  requireOperator(ctx)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  for (const row of Array.from(ctx.db.sessionAccess.userId.filter(userId))) revoke(ctx, row.subject)
  for (const row of Array.from(ctx.db.battleUsers.userId.filter(userId))) deleteBattle(ctx, row.battleId)
  for (const row of Array.from(ctx.db.tournaments.ownerId.filter(userId))) {
    const host = eventHost(ctx, row.token)
    if (host) deleteHost(ctx, host)
  }
  for (const row of Array.from(ctx.db.groups.ownerId.filter(userId))) deleteGroup(ctx, row)
  for (const row of Array.from(ctx.db.groupMembers.userId.filter(userId))) {
    ctx.db.groupMembers.key.delete(row.key)
    touchGroup(ctx, row.groupId)
  }
  for (const row of Array.from(ctx.db.groupLeaguePlayers.userId.filter(userId))) ctx.db.groupLeaguePlayers.key.delete(row.key)
  for (const row of Array.from(ctx.db.tournamentAdmins.userId.filter(userId))) {
    const tournament = ctx.db.tournaments.id.find(row.tournamentId)
    if (tournament) touchEventById(ctx, tournament.eventId)
    ctx.db.tournamentAdmins.key.delete(row.key)
  }
  for (const row of Array.from(ctx.db.userOnboardingTasks.userId.filter(userId))) ctx.db.userOnboardingTasks.key.delete(row.key)
  for (const row of Array.from(ctx.db.externalAccounts.userId.filter(userId))) ctx.db.externalAccounts.key.delete(row.key)
  ctx.db.userOnboarding.userId.delete(userId)
  ctx.db.pushPreferences.userId.delete(userId)
  for (const row of Array.from(ctx.db.notices.userId.filter(userId))) ctx.db.notices.id.delete(row.id)
  ctx.db.playerDefaults.userId.delete(userId)
  ctx.db.rosterFolders.userId.delete(userId)
  for (const row of Array.from(ctx.db.listFilterPreferences.userId.filter(userId))) ctx.db.listFilterPreferences.id.delete(row.id)
  for (const row of Array.from(ctx.db.battleChoices.userId.filter(userId))) ctx.db.battleChoices.key.delete(row.key)
  for (const row of Array.from(ctx.db.sealedEventRosterSharing.userId.filter(userId))) ctx.db.sealedEventRosterSharing.key.delete(row.key)
  touchPublic(ctx, 'collection')
  for (const row of Array.from(ctx.db.pushTokens.userId.filter(userId))) ctx.db.pushTokens.token.delete(row.token)
  const feed = ctx.db.calendarFeeds.userId.find(userId)
  if (feed) ctx.db.calendarFeeds.token.delete(feed.token)
  for (const row of Array.from(ctx.db.webPushSubscriptions.userId.filter(userId))) ctx.db.webPushSubscriptions.endpoint.delete(row.endpoint)
  for (const row of Array.from(ctx.db.rosterPointsMarks.userId.filter(userId))) ctx.db.rosterPointsMarks.rosterId.delete(row.rosterId)
  for (const row of Array.from(ctx.db.rosterConversions.userId.filter(userId))) ctx.db.rosterConversions.rosterId.delete(row.rosterId)
  for (const row of Array.from(ctx.db.friendships.requesterId.filter(userId))) {
    touchFriends(ctx, row.requesterId, row.addresseeId)
    ctx.db.friendships.key.delete(row.key)
  }
  for (const row of Array.from(ctx.db.friendships.addresseeId.filter(userId))) {
    touchFriends(ctx, row.requesterId, row.addresseeId)
    ctx.db.friendships.key.delete(row.key)
  }
  const invite = ctx.db.friendInvites.inviterId.find(userId)
  if (invite) {
    ctx.db.friendInvites.token.delete(invite.token)
    touchPublic(ctx, 'invites')
  }
  for (const row of Array.from(ctx.db.commands.userId.filter(userId))) {
    ctx.db.commands.key.delete(row.key)
    touchBattle(ctx, row.battleId)
    touchPublic(ctx, 'standings')
  }
  for (const row of Array.from(ctx.db.rosterLoans.borrowerId.filter(userId))) endLoan(ctx, row)
  const ownedRosters = Array.from(ctx.db.rosters.userId.filter(userId))
  for (const row of ownedRosters) {
    if (row.visibility !== 'private') touchPublic(ctx, 'rosters')
    endLoans(ctx, row.id)
    ctx.db.rosters.id.delete(row.id)
  }
  if (ownedRosters.length) touchAdmin(ctx)
  const affectedEvents = new Set<string>()
  for (const row of Array.from(ctx.db.sealedEventEntries.userId.filter(userId))) {
    affectedEvents.add(row.eventId)
    ctx.db.sealedEventEntries.key.delete(row.key)
  }
  for (const eventId of affectedEvents) touchEventById(ctx, eventId)
  for (const row of Array.from(ctx.db.collectionPhotos.userId.filter(userId))) dropCollectionPhoto(ctx, row)
  for (const row of Array.from(ctx.db.collectionPhotoLikes.userId.filter(userId))) setLike(ctx, row.photoId, userId, false, 0n)
  for (const row of Array.from(ctx.db.collection.userId.filter(userId))) ctx.db.collection.key.delete(row.key)
  for (const row of Array.from(ctx.db.collectionWishes.userId.filter(userId))) ctx.db.collectionWishes.key.delete(row.key)
  for (const row of Array.from(ctx.db.collectionStock.userId.filter(userId))) ctx.db.collectionStock.key.delete(row.key)
  for (const row of Array.from(ctx.db.favouriteFactions.userId.filter(userId))) ctx.db.favouriteFactions.key.delete(row.key)
  for (const row of Array.from(ctx.db.favouriteDetachments.userId.filter(userId))) ctx.db.favouriteDetachments.key.delete(row.key)
  for (const row of Array.from(ctx.db.favouriteDatasheets.userId.filter(userId))) ctx.db.favouriteDatasheets.key.delete(row.key)
  for (const row of Array.from(ctx.db.unitLoadouts.userId.filter(userId))) ctx.db.unitLoadouts.id.delete(row.id)
  for (const row of Array.from(ctx.db.recentMatchups.userId.filter(userId))) ctx.db.recentMatchups.key.delete(row.key)
  for (const row of Array.from(ctx.db.abilityReminders.userId.filter(userId))) ctx.db.abilityReminders.key.delete(row.key)
  if (ctx.db.practiceOpponents.userId.delete(userId)) {
    practiceChanged(ctx, userId)
    touchPublic(ctx, 'opponents')
    touchAdmin(ctx)
  }
  for (const row of Array.from(ctx.db.syncReceipts.owner.filter(userId))) ctx.db.syncReceipts.id.delete(row.id)
  for (const row of Array.from(ctx.db.rosterSync.userId.filter(userId))) ctx.db.rosterSync.id.delete(row.id)
  for (const row of Array.from(ctx.db.productRevisions.userId.filter(userId))) ctx.db.productRevisions.key.delete(row.key)
  for (const row of Array.from(ctx.db.earnedAchievements.userId.filter(userId))) ctx.db.earnedAchievements.key.delete(row.key)
  ctx.db.achievementChecks.userId.delete(userId)
})

export const expireAccess = spacetime.reducer({ onSchedule: accessExpiry }, { timer: accessExpiry.rowType }, (ctx, { timer }) => {
  const current = ctx.db.sessionAccess.subject.find(timer.subject)
  if (current && current.expiresAt <= nowSeconds(ctx)) {
    ctx.db.sessionAccess.subject.delete(timer.subject)
    ctx.db.adminSessions.subject.delete(timer.subject)
    for (const row of Array.from(ctx.db.watchedBattles.subject.filter(timer.subject))) ctx.db.watchedBattles.key.delete(row.key)
  }
})

export const expireRevocation = spacetime.reducer(
  { onSchedule: revocationExpiry },
  { timer: revocationExpiry.rowType },
  (ctx, { timer }) => {
    ctx.db.revokedSession.subject.delete(timer.subject)
  },
)

/** The reader's session unless revoked; its expiry timer removes it once it lapses. */
function viewerSession(ctx: ViewCtx<InferSchema<typeof spacetime>>) {
  const session = ctx.db.sessionAccess.identity.filter(ctx.sender).next().value
  return session && !ctx.db.revokedSession.subject.find(session.subject) ? session : undefined
}

export const mySession = spacetime.view({ name: 'my_session', public: true }, t.option(sessionAccess.rowType), (ctx) => {
  return viewerSession(ctx)
})

export const myProductSignals = spacetime.view(
  { name: 'my_product_signals', public: true },
  t.array(t.row('MyProductSignal', { scope: t.string().primaryKey(), revision: t.u64() })),
  (ctx) => {
    const session = viewerSession(ctx)
    if (!session) return []
    return Array.from(ctx.db.productRevisions.userId.filter(session.userId), ({ scope, revision }) => ({ scope, revision }))
  },
)

export const myAdminSignals = spacetime.view(
  { name: 'my_admin_signals', public: true },
  t.array(t.row('MyAdminSignal', { scope: t.string().primaryKey(), revision: t.u64() })),
  (ctx) => {
    const session = viewerSession(ctx)
    if (!session || !ctx.db.adminSessions.subject.find(session.subject)) return []
    return Array.from(ctx.db.adminRevisions.iter(), ({ scope, revision }) => ({ scope, revision }))
  },
)

export const publicProductSignals = spacetime.view(
  { name: 'public_product_signals', public: true },
  t.array(t.row('PublicProductSignal', { scope: t.string().primaryKey(), revision: t.u64() })),
  (ctx) => Array.from(ctx.db.publicRevisions.iter()).filter(({ scope }) => scope !== 'discover-activity'),
)

export const discoverActivitySignal = spacetime.view(
  { name: 'discover_activity_signal', public: true },
  t.array(t.row('DiscoverActivityRevision', { scope: t.string().primaryKey(), revision: t.u64() })),
  (ctx) => {
    const row = ctx.db.publicRevisions.scope.find('discover-activity')
    return row ? [row] : []
  },
)

export const watchBattle = spacetime.reducer({ battleId: t.string() }, (ctx, { battleId }) => {
  const session = activeSession(ctx)
  if (!ctx.db.battleUsers.key.find(JSON.stringify([battleId, session.userId]))) throw new SenderError('Battle unavailable')
  const key = JSON.stringify([session.subject, battleId])
  if (ctx.db.watchedBattles.key.find(key)) return
  if (Array.from(ctx.db.watchedBattles.subject.filter(session.subject)).length >= 8) throw new SenderError('Too many watched battles')
  ctx.db.watchedBattles.insert({ key, subject: session.subject, battleId })
})

export const unwatchBattle = spacetime.reducer({ battleId: t.string() }, (ctx, { battleId }) => {
  const session = activeSession(ctx)
  ctx.db.watchedBattles.key.delete(JSON.stringify([session.subject, battleId]))
})

export const myBattleSignals = spacetime.view(
  { name: 'my_battle_signals', public: true },
  t.array(t.row('BattleSignal', { battleId: t.string().primaryKey(), seq: t.u32() })),
  (ctx) => {
    const session = viewerSession(ctx)
    if (!session) return []
    return Array.from(ctx.db.watchedBattles.subject.filter(session.subject)).flatMap(({ battleId }) => {
      if (!ctx.db.battleUsers.key.find(JSON.stringify([battleId, session.userId]))) return []
      let seq = 0
      for (const command of ctx.db.commands.battleId.filter(battleId)) seq = Math.max(seq, command.seq)
      return [{ battleId, seq }]
    })
  },
)

/**
 * When each watched battle's scoring drafts last changed. A view of its own, because a bundle decodes a view's rows by
 * the shape it was built with, so a column added to `my_battle_signals` would break every tab opened before a deploy.
 * Drafts are only dropped by a command, which `my_battle_signals` already reports.
 */
export const myScoringDraftSignals = spacetime.view(
  { name: 'my_scoring_draft_signals', public: true },
  t.array(t.row('ScoringDraftSignal', { battleId: t.string().primaryKey(), updatedAt: t.u64() })),
  (ctx) => {
    const session = viewerSession(ctx)
    if (!session) return []
    return Array.from(ctx.db.watchedBattles.subject.filter(session.subject)).flatMap(({ battleId }) => {
      if (!ctx.db.battleUsers.key.find(JSON.stringify([battleId, session.userId]))) return []
      let updatedAt = 0n
      for (const draft of ctx.db.scoringDrafts.battleId.filter(battleId)) if (draft.updatedAt > updatedAt) updatedAt = draft.updatedAt
      return [{ battleId, updatedAt }]
    })
  },
)

/**
 * How many of each watched battle's armies are frozen. A view of its own, as `my_scoring_draft_signals` is: a freeze
 * rewrites a stored army in place and adds no command, so `my_battle_signals` never moves for it.
 */
export const myBattleRuleSignals = spacetime.view(
  { name: 'my_battle_rule_signals', public: true },
  t.array(t.row('BattleRuleSignal', { battleId: t.string().primaryKey(), frozen: t.u32() })),
  (ctx) => {
    const session = viewerSession(ctx)
    if (!session) return []
    return Array.from(ctx.db.watchedBattles.subject.filter(session.subject)).flatMap(({ battleId }) => {
      if (!ctx.db.battleUsers.key.find(JSON.stringify([battleId, session.userId]))) return []
      let frozen = 0
      // Only a key is written with bare quotes, and only the operator's freeze writes this one.
      for (const command of ctx.db.commands.battleId.filter(battleId)) if (command.body.includes('"frozenRules":')) frozen++
      return [{ battleId, frozen }]
    })
  },
)

/** What an offline command carries so its retry lands once; the stored body keeps it under `$sync`. */
const battleSyncSchema = z.object({
  operationId: z.uuid(),
  fingerprint: z.string().length(64),
  at: z.number().int().nonnegative(),
  reportApplied: z.boolean().optional(),
})
type BattleSync = z.infer<typeof battleSyncSchema>

/** A battle and its seats in seating order, as every product read names them. */
function battleSeats(ctx: Context, battleId: string) {
  const battle = ctx.db.battles.id.find(battleId)
  if (!battle) throw new SenderError('Battle unavailable')
  const rows = Array.from(ctx.db.battleUsers.battleId.filter(battleId)).sort(
    (left, right) => left.side - right.side || (left.joinedAt > right.joinedAt ? 1 : left.joinedAt < right.joinedAt ? -1 : 0),
  )
  return {
    battle,
    rows,
    seats: rows.map((seat) => ({
      id: seat.userId,
      side: seat.side,
      // Nobody signs in to a guest seat any more, so the table plays it, even one a guest's device once joined.
      automated: seat.guestName !== undefined || Boolean(ctx.db.practiceOpponents.userId.find(seat.userId)),
      ...(seat.guestName !== undefined ? { guestName: seat.guestName } : {}),
    })),
  }
}

function battleData(ctx: Context, battleId: string, { battle, rows, seats } = battleSeats(ctx, battleId)) {
  const written = Array.from(ctx.db.commands.battleId.filter(battleId))
    .sort((left, right) => left.seq - right.seq)
    .flatMap((row): LoggedCommand[] => {
      const body: unknown = JSON.parse(row.body)
      const command = commandSchema.safeParse(body)
      const metadata = (body as { $sync?: Partial<BattleSync> }).$sync
      return command.success
        ? [
            {
              seq: row.seq,
              by: row.userId,
              at: safeNumber(row.at),
              command: command.data,
              ...(metadata?.operationId ? { operationId: metadata.operationId } : {}),
            },
          ]
        : []
    })
  // Every product read of a battle passes through here, so no reader sees a claimed guest seat by its old name.
  const log = claimedLog(
    written,
    rows.flatMap((seat) => (seat.claimedSeat === undefined ? [] : [{ seatId: seat.claimedSeat, userId: seat.userId }])),
  )
  return { battle, seats, log }
}

/** A battle's seats and log with the state they fold to. */
function battleState(ctx: Context, battleId: string, seated?: ReturnType<typeof battleSeats>) {
  const { seats, log } = battleData(ctx, battleId, seated)
  const state = reduceBattle(
    seats.map((seat) => seat.id),
    log,
    seats.map((seat) => seat.side),
    seats.filter((seat) => seat.automated).map((seat) => seat.id),
  )
  return { seats, log, state }
}

/** Drops every scoring draft of the battle, except those written for `keep`, so a draft never outlives its prompt. */
function dropScoringDrafts(ctx: Context, battleId: string, keep: string | null = null) {
  for (const draft of Array.from(ctx.db.scoringDrafts.battleId.filter(battleId)))
    if (keep === null || scoringDraftSchema.safeParse(JSON.parse(draft.body)).data?.moment !== keep)
      ctx.db.scoringDrafts.key.delete(draft.key)
}

const hasScoringDrafts = (ctx: Context, battleId: string) => !ctx.db.scoringDrafts.battleId.filter(battleId).next().done

/** Appends a command an event's organizer sends to one of its battles, as `commandRefusal`'s `organizer` allows. */
function appendOrganizerCommand(
  ctx: Context,
  { battleId, seats, state }: { battleId: string } & ReturnType<typeof battleState>,
  by: string,
  command: Command,
) {
  const seq = state.seq + 1
  ctx.db.commands.insert({ key: JSON.stringify([battleId, seq]), battleId, seq, userId: by, at: nowMs(ctx), body: JSON.stringify(command) })
  for (const seat of seats) touchProduct(ctx, seat.id, 'battles')
  touchBattle(ctx, battleId)
  dropScoringDrafts(ctx, battleId)
}

/** Brings a battle still in setup to its event's chess clock limit; one already begun keeps the clock it started with. */
function fixClock(ctx: Context, battleId: string, minutes: number | null, by: string) {
  if (hasBegun(ctx, battleId)) return
  const battle = { battleId, ...battleState(ctx, battleId) }
  const fixed = battle.state.clockFixed ? (battle.state.settings.clockLimitMinutes ?? null) : null
  if (fixed !== minutes) appendOrganizerCommand(ctx, battle, by, { kind: 'fix-clock', minutes })
}

function fixClocks(ctx: Context, eventId: string, minutes: number | null, by: string) {
  for (const { battleId } of Array.from(ctx.db.eventBattles.eventId.filter(eventId))) fixClock(ctx, battleId, minutes, by)
}

/**
 * A battle's digest, folded only when its seats, its log or the reading server's release changed since the stored one.
 *
 * The key is read without parsing a command, and it names everything the fold reads, so no write has to remember to
 * drop it: a guest's device joining, a claimed seat, a removed player's commands and an appended one each change it.
 * `revision` is the release the reading server and this module were published from, so a release that changes the
 * fold refolds each battle once instead of serving what the previous one folded.
 */
function battleDigestOf(ctx: Context, battleId: string, revision: string, seated = battleSeats(ctx, battleId)) {
  const { rows, seats } = seated
  let commands = 0
  let lastSeq = 0
  for (const command of ctx.db.commands.battleId.filter(battleId)) {
    commands += 1
    if (command.seq > lastSeq) lastSeq = command.seq
  }
  const key = JSON.stringify([BATTLE_DIGEST_VERSION, revision, seats, rows.map((seat) => seat.claimedSeat ?? null), commands, lastSeq])
  const stored = ctx.db.battleDigests.battleId.find(battleId)
  if (stored?.key === key) return JSON.parse(stored.digest) as BattleDigest
  const { log, state } = battleState(ctx, battleId, seated)
  const digest = battleDigest(state, log)
  const row = { battleId, key, digest: JSON.stringify(digest) }
  if (stored) ctx.db.battleDigests.battleId.update(row)
  else ctx.db.battleDigests.insert(row)
  return digest
}

/** A battle as a list reads it: its seats and digest, without its log. */
function battleCard(ctx: Context, battleId: string, revision: string) {
  const seated = battleSeats(ctx, battleId)
  return { battle: seated.battle, seats: seated.seats, digest: battleDigestOf(ctx, battleId, revision, seated) }
}

export const battleForOperator = spacetime.procedure({ battleId: t.string() }, t.string(), (ctx, { battleId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(battleData(tx, battleId))
  }),
)

const newBattle = z.strictObject({
  id: idInput,
  token: idInput,
  userId: idInput,
  allyIds: z.array(idInput).max(3),
  opponentIds: z.array(idInput).max(3),
  guestNames: z.array(z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH)).max(2).default([]),
  initialCommands: z.array(commandSchema).max(1_000),
  now: z.number().int().nonnegative(),
  /** A finished battle copied from another tracker, with when each of its commands happened there. */
  imported: z
    .strictObject({
      source: z.enum(IMPORT_SOURCES),
      sourceId: idInput,
      times: z.array(z.number().int().nonnegative()).max(1_000),
      /** Each seat's player in the source, the importing account's first and then the guest's. */
      players: z.tuple([idInput, idInput]),
    })
    .optional(),
  /** Started by its creator alone, with the other places open for players to join. */
  draft: z.boolean().optional(),
  /** The group league fixture this battle plays, which it is linked to as it starts. */
  fixtureKey: z
    .string()
    .max(MAX_ID_LENGTH * 2)
    .optional(),
})

export const createBattle = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => createBattleIn(tx, [payload])),
)

export const seatBattlePlayer = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => seatPlayerIn(tx, [payload])),
)

export const removeBattlePlayer = spacetime.procedure(
  { battleId: t.string(), by: t.string(), userId: t.string() },
  t.bool(),
  (ctx, input) => operatorTx(ctx, (tx) => removeBattlePlayerIn(tx, [input.battleId, input.by, input.userId])),
)

export const battleInvite = spacetime.procedure(
  { battleId: t.string(), by: t.string(), invite: t.string(), inviteeId: t.string() },
  t.string(),
  // An empty invitee shares the link without inviting anyone through it.
  (ctx, input) => operatorTx(ctx, (tx) => battleInviteIn(tx, [input.battleId, input.by, input.invite, input.inviteeId || undefined])),
)

export const stopBattleInvite = spacetime.procedure({ battleId: t.string(), by: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => stopBattleInviteIn(tx, [input.battleId, input.by])),
)

/**
 * Keeps the answers to the scoring prompt open now for `draft.playerId`'s side, from whichever seated phone pressed
 * last. Answers written for a moment the battle has already left, such as ones a device kept while offline after the
 * scoring landed, answer `stale` and leave the stored draft alone.
 */
export const saveScoringDraft = spacetime.procedure(
  { battleId: t.string(), userId: t.string(), body: t.string() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (input.body.length > 16_000) throw new SenderError('Scoring draft is too large')
      const draft = decodePayload(scoringDraftSchema, input.body, 'Invalid scoring draft')
      if (!tx.db.battleUsers.key.find(JSON.stringify([input.battleId, input.userId]))) throw new SenderError('Battle unavailable')
      const { state } = battleState(tx, input.battleId)
      if (!state.players.some((player) => player.id === draft.playerId)) throw new SenderError('Battle unavailable')
      if (scoringMoment(state) !== draft.moment) return productJson({ outcome: 'stale' })
      const key = JSON.stringify([input.battleId, draft.playerId])
      const row = {
        key,
        battleId: input.battleId,
        playerId: draft.playerId,
        body: JSON.stringify(draft),
        updatedAt: tx.timestamp.microsSinceUnixEpoch,
      }
      if (tx.db.scoringDrafts.key.find(key)) tx.db.scoringDrafts.key.update(row)
      else tx.db.scoringDrafts.insert(row)
      return productJson({ outcome: 'saved', updatedAt: safeNumber(row.updatedAt) })
    }),
)

/** The unconfirmed scoring answers in a battle, one draft per side's prompt, with when each was last written. */
export const scoringDrafts = spacetime.procedure({ battleId: t.string() }, t.string(), (ctx, { battleId }) =>
  operatorTx(ctx, (tx) =>
    productJson(
      Array.from(tx.db.scoringDrafts.battleId.filter(battleId)).flatMap((row) => {
        const draft = scoringDraftSchema.safeParse(JSON.parse(row.body))
        return draft.success ? [{ ...draft.data, updatedAt: safeNumber(row.updatedAt) }] : []
      }),
    ),
  ),
)

/** Whether a battle is a draft, and the link and invitations that fill it. */
export const battleDraftState = spacetime.procedure({ battleId: t.string() }, t.string(), (ctx, { battleId }) =>
  operatorTx(ctx, (tx) => {
    const invite = tx.db.battleInvites.battleId.find(battleId)
    return productJson({
      draft: Boolean(tx.db.battleDrafts.battleId.find(battleId)),
      invite: invite ? { invite: invite.invite, invitedIds: invite.invitedIds } : null,
    })
  }),
)

/** The battle a link joins, as a seated player reads it, or null once the link is retired. */
export const battleByInvite = spacetime.procedure({ invite: t.string() }, t.string(), (ctx, { invite }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.battleInvites.invite.find(invite)
    return productJson(row && tx.db.battles.id.find(row.battleId) ? battleData(tx, row.battleId) : null)
  }),
)

/** The drafts a player sits in, most recently changed first, as a list reads them. */
export const draftsByUser = spacetime.procedure({ userId: t.string(), revision: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const drafts = Array.from(tx.db.battleUsers.userId.filter(input.userId)).flatMap((seat) => {
      const battle = tx.db.battleDrafts.battleId.find(seat.battleId) && tx.db.battles.id.find(seat.battleId)
      return battle ? [{ battle, at: lastActivity(tx, battle) }] : []
    })
    return productJson(
      drafts
        .sort((left, right) => (left.at > right.at ? -1 : left.at < right.at ? 1 : 0))
        .slice(0, 10)
        .map(({ battle, at }) => ({ ...battleCard(tx, battle.id, input.revision), at: safeNumber(at) })),
    )
  }),
)

/** Deletes drafts nobody has changed since `before`, and says how many. */
export const sweepDrafts = spacetime.procedure({ before: t.u64() }, t.u32(), (ctx, { before }) =>
  operatorTx(ctx, (tx) => {
    let swept = 0
    for (const { battleId } of Array.from(tx.db.battleDrafts.iter())) {
      const battle = tx.db.battles.id.find(battleId)
      // Someone joining is activity too, though it appends no command.
      const joined = Array.from(tx.db.battleUsers.battleId.filter(battleId)).some((seat) => seat.joinedAt >= before)
      if (battle && (joined || lastActivity(tx, battle) >= before)) continue
      if (battle) deleteBattle(tx, battleId)
      else tx.db.battleDrafts.battleId.delete(battleId)
      swept += 1
    }
    return swept
  }),
)

export const battleByToken = spacetime.procedure({ token: t.string() }, t.string(), (ctx, { token }) =>
  operatorTx(ctx, (tx) => {
    const battle = tx.db.battles.token.find(token)
    return productJson(battle ? battleData(tx, battle.id) : null)
  }),
)

/** How long a battle nobody has started stays in the public and friends feeds after its last command; its players and its event still list it. */
const UNSTARTED_FEED_MS = 48 * 60 * 60 * 1_000

const battleFeedQuery = z.strictObject({
  scope: z.enum(['user', 'sealed-event', 'group', 'group-league', 'public', 'friends', 'profile']),
  userId: z.string().max(MAX_ID_LENGTH).nullable(),
  viewerId: z.string().max(MAX_ID_LENGTH).nullable(),
  withUserId: z.string().max(MAX_ID_LENGTH).nullable(),
  hostToken: z.string().max(MAX_ID_LENGTH).nullable(),
  eventToken: z.string().max(MAX_ID_LENGTH).nullable(),
  // Sent only with the group and group league scopes, so a server older than groups still reads every other feed.
  groupToken: z.string().max(MAX_ID_LENGTH).optional(),
  since: z.number().int().nonnegative().nullable(),
  before: pageCursorInput,
  // Absent from a web build older than this order; every feed reads newest first without it.
  order: z.enum(BATTLE_ORDERS).optional(),
  limit: z.number().int().min(1).max(500),
  // Sent by a server that reads digests, naming its release; one that reads logs leaves it out.
  digests: z.string().min(1).max(100).optional(),
})

export const battleFeed = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    if (payload.length > 2_000) throw new SenderError('Invalid battle feed')
    const input = decodePayload(battleFeedQuery, payload, 'Invalid battle feed')
    if (
      ((input.scope === 'user' || input.scope === 'friends' || input.scope === 'profile') && !input.userId) ||
      (input.scope === 'sealed-event' && (!input.hostToken || !input.eventToken)) ||
      ((input.scope === 'group' || input.scope === 'group-league') && !input.groupToken)
    ) {
      throw new SenderError('Invalid battle feed scope')
    }

    const event = input.scope === 'sealed-event' ? namedHost(tx, input.hostToken!, input.eventToken!)?.event : undefined
    if (input.scope === 'sealed-event' && event?.revealedAt === undefined) return productJson({ battles: [], nextCursor: null })
    const group = input.groupToken ? tx.db.groups.token.find(input.groupToken) : undefined
    if ((input.scope === 'group' || input.scope === 'group-league') && !group) return productJson({ battles: [], nextCursor: null })
    const pastLeague = input.scope === 'group-league' && input.eventToken ? tx.db.pastGroupLeagues.id.find(input.eventToken) : undefined
    const league =
      input.scope === 'group-league'
        ? input.eventToken
          ? pastLeague?.groupId === group!.id
            ? pastLeague
            : undefined
          : tx.db.groupLeagues.groupId.find(group!.id)
        : undefined
    const friendIds = input.scope === 'friends' ? acceptedFriendIds(tx, input.userId!) : new Set<string>()

    const now = safeNumber(nowMs(tx))
    const direction = input.order === 'oldest' ? -1 : 1
    const inOrder = (left: { at: number; id: string }, right: { at: number; id: string }) =>
      direction * (right.at - left.at || right.id.localeCompare(left.id))
    const rows: { id: string; token: string; createdAt: number; at: number }[] = []
    const existing = function* (battleIds: Iterable<string>) {
      for (const battleId of battleIds) {
        const battle = tx.db.battles.id.find(battleId)
        if (battle) yield battle
      }
    }
    const idsOf = function* (entries: Iterable<{ battleId: string }>) {
      for (const entry of entries) yield entry.battleId
    }
    const candidates = function* () {
      if (input.scope === 'user' || input.scope === 'profile') yield* existing(idsOf(tx.db.battleUsers.userId.filter(input.userId!)))
      else if (input.scope === 'sealed-event') yield* existing(idsOf(tx.db.eventBattles.eventId.filter(event!.id)))
      else if (input.scope === 'group') yield* existing(groupBattleIds(tx, group!.id))
      else if (input.scope === 'group-league') yield* existing(idsOf(league ? tx.db.eventBattles.eventId.filter(league.id) : []))
      else if (input.scope === 'friends') {
        const seen = new Set<string>()
        for (const friendId of friendIds)
          for (const seat of tx.db.battleUsers.userId.filter(friendId)) {
            if (seen.has(seat.battleId)) continue
            seen.add(seat.battleId)
            const battle = tx.db.battles.id.find(seat.battleId)
            if (battle) yield battle
          }
      } else {
        const { firstDay, lastDay } = syncFeedOrder(tx)
        const cursorDay = input.before ? finishedDay(BigInt(input.before.at)) : undefined
        for (
          let day = direction === 1 ? Math.min(cursorDay ?? lastDay, lastDay) : Math.max(cursorDay ?? firstDay, firstDay);
          day >= firstDay && day <= lastDay;
          day -= direction
        ) {
          const filed = Array.from(tx.db.battleFeedOrder.day.filter(day), (row) => ({ id: row.battleId, at: safeNumber(row.at) }))
          yield* existing(filed.sort(inOrder).map((row) => row.id))
        }
      }
    }
    for (const battle of candidates()) {
      // The public feed's candidates arrive in feed order, so the page is whole once it holds one more than it shows.
      if (input.scope === 'public' && rows.length > input.limit) break
      if (tx.db.battleDrafts.battleId.find(battle.id)) continue
      if (input.scope === 'user' && input.withUserId && !tx.db.battleUsers.key.find(JSON.stringify([battle.id, input.withUserId]))) continue
      if (input.scope === 'public' || input.scope === 'friends') {
        const excluded = input.scope === 'public' ? input.viewerId : input.userId
        const seats = Array.from(tx.db.battleUsers.battleId.filter(battle.id))
        if (seats.some(({ userId }) => userId === excluded || Boolean(tx.db.practiceOpponents.userId.find(userId)))) continue
      }
      const at = safeNumber(lastActivity(tx, battle))
      if (
        (input.scope === 'public' || input.scope === 'friends') &&
        now - at > UNSTARTED_FEED_MS &&
        !tx.db.eventBattles.battleId.find(battle.id) &&
        !hasBegun(tx, battle.id)
      )
        continue
      const row = { id: battle.id, token: battle.token, createdAt: safeNumber(battle.createdAt), at }
      if (input.before && inOrder(row, input.before) <= 0) continue
      rows.push(row)
    }
    if (input.scope !== 'public') rows.sort(inOrder)
    const shown = rows.slice(0, input.limit)
    const last = shown.at(-1)
    return productJson({
      battles: shown.map((row) => ({
        ...(input.digests === undefined ? battleData(tx, row.id) : battleCard(tx, row.id, input.digests)),
        at: row.at,
      })),
      nextCursor: rows.length > input.limit && last ? { at: last.at, id: last.id } : null,
    })
  }),
)

/**
 * The battles whose log or seats changed after revision `after`, deleted ones included after a nonzero cursor, and the
 * revision read up to.
 * Read from zero, it first indexes the battles older than `battle_changes`.
 */
export const battleChanges = spacetime.procedure({ after: t.u64() }, t.string(), (ctx, { after }) =>
  operatorTx(ctx, (tx) => {
    if (after === 0n)
      for (const battle of Array.from(tx.db.battles.iter())) if (!tx.db.battleChanges.battleId.find(battle.id)) touchBattle(tx, battle.id)
    const battleIds: string[] = []
    // A reader from zero holds nothing to evict, so it skips the markers deleted battles leave.
    const revision = tx.db.publicRevisions.scope.find('battles')?.revision ?? 0n
    // A battle's row holds the revision it last changed at, so a short way behind reads each revision since; far behind, the whole table.
    const rows =
      revision - after > BigInt(CHANGES_SCANNED_BY_REVISION)
        ? Array.from(tx.db.battleChanges.iter()).filter((row) => row.revision > after)
        : Array.from({ length: Number(revision - after) }, (_, at) =>
            Array.from(tx.db.battleChanges.revision.filter(after + 1n + BigInt(at))),
          ).flat()
    for (const row of rows) if (after > 0n || tx.db.battles.id.find(row.battleId)) battleIds.push(row.battleId)
    return productJson({ cursor: revision, battleIds })
  }),
)

/** The battles still held among these ids. */
export const battlesForOperator = spacetime.procedure({ battleIds: t.array(t.string()) }, t.string(), (ctx, { battleIds }) =>
  operatorTx(ctx, (tx) => {
    if (battleIds.length > 500) throw new SenderError('Too many battles')
    return productJson(battleIds.flatMap((battleId) => (tx.db.battles.id.find(battleId) ? [battleData(tx, battleId)] : [])))
  }),
)

const STANDINGS = 'standings'
const ACHIEVEMENTS = 'achievements'
/** How long one server holds the standings refresh before another may take it over. */
const STANDINGS_HOLD_MS = 120_000n
/** How long ratings another catalogue's armies named are left alone, so two releases serving through a deploy do not take turns replaying. */
const VERSIONS_SETTLE_MS = 600_000n
const DAY_MS = 86_400_000n
/** Past this many revisions or days, reading a table whole is cheaper than looking each one up. */
const CHANGES_SCANNED_BY_REVISION = 5_000
const DAYS_SCANNED_BY_DAY = 400

const finishedDay = (at: bigint) => Number(at / DAY_MS)

/**
 * Rows that finished at or after `from`, read day by day from its day to tomorrow's, or the whole table when that is
 * further back than `DAYS_SCANNED_BY_DAY`. A range scan would read them in one go, but the module test host cannot run one.
 */
function finishedSince<T extends { finishedAt: bigint }>(
  ctx: Context,
  byDay: { filter(day: number): Iterable<T> },
  all: () => Iterable<T>,
  from: bigint,
) {
  const first = finishedDay(from)
  const last = finishedDay(nowMs(ctx)) + 1
  const rows =
    last - first > DAYS_SCANNED_BY_DAY
      ? Array.from(all())
      : Array.from({ length: Math.max(0, last - first + 1) }, (_, at) => Array.from(byDay.filter(first + at))).flat()
  return rows.filter((row) => row.finishedAt >= from)
}
const RESULTS_PER_WRITE = 500
const STEPS_PER_WRITE = 2_000

function derivedState(ctx: Context, name: string) {
  const current = ctx.db.derivedState.name.find(name)
  if (current) return current
  const created = {
    name,
    cursor: 0n,
    seen: 0n,
    version: '',
    ratings: '',
    versionsAt: 0n,
    ratingsFrom: undefined,
    replays: 0n,
    holder: '',
    heldUntil: 0n,
  }
  ctx.db.derivedState.insert(created)
  return created
}

function nowMs(ctx: Context) {
  return ctx.timestamp.microsSinceUnixEpoch / 1_000n
}

/** The standings state, refusing a server that no longer holds the refresh, and holding it a while longer for one that does. */
function heldStandings(ctx: Context, holder: string) {
  const state = derivedState(ctx, STANDINGS)
  if (!holder || state.holder !== holder) throw new SenderError('Standings refresh not held')
  const held = { ...state, heldUntil: nowMs(ctx) + STANDINGS_HOLD_MS }
  ctx.db.derivedState.name.update(held)
  return held
}

/**
 * Rises with every write that can change a stored result or rating, and with every refresh that changed one, so a refresh
 * is needed only once it has moved and a server can hold one leaderboard read until it does.
 */
const standingsRevision = (ctx: Context) => ctx.db.publicRevisions.scope.find('standings')?.revision ?? 0n

/** Ratings must be replayed from this finish on; the count tells a refresh that read an earlier ask that another came since. */
function replayRatingsFrom(ctx: Context, from: bigint) {
  const state = derivedState(ctx, STANDINGS)
  ctx.db.derivedState.name.update({
    ...state,
    ratingsFrom: state.ratingsFrom === undefined || from < state.ratingsFrom ? from : state.ratingsFrom,
    replays: state.replays + 1n,
  })
}

/** Whether a battle counts for the leaderboard turns on who is a practice opponent, so every rating replays and their opponents' medals are checked again. */
function practiceChanged(ctx: Context, userId: string) {
  replayRatingsFrom(ctx, 0n)
  for (const seat of ctx.db.battleUsers.userId.filter(userId))
    for (const other of ctx.db.battleUsers.battleId.filter(seat.battleId)) recheckAchievements(ctx, other.userId, true)
}

/**
 * A write that could change what this player has earned; `signal` tells their devices to look, for writes no other signal
 * reports. A player with no revisions is a guest or a deleted account, which nobody reads medals for.
 */
function recheckAchievements(ctx: Context, userId: string, signal = false) {
  if (isGuestSeat(userId) || !ctx.db.productRevisions.userId.filter(userId).next().value) return
  const check = ctx.db.achievementChecks.userId.find(userId)
  if (check) ctx.db.achievementChecks.userId.update({ ...check, revision: check.revision + 1n })
  else ctx.db.achievementChecks.insert({ userId, revision: 1n, checked: 0n, quiet: false })
  if (signal) touchProduct(ctx, userId, 'achievements')
}

/** Everyone whose medals a battle's result can move: its seats, its group's members and its event's players and organizers. */
function battleAchievers(ctx: Context, battleId: string, seats: readonly string[]) {
  const users = new Set(seats)
  const link = ctx.db.eventBattles.battleId.find(battleId)
  const event = link && ctx.db.sealedEvents.id.find(link.eventId)
  const host = event && hostOfEvent(ctx, event)
  if (host) {
    for (const userId of hostOrganizerIds(ctx, host)) users.add(userId)
    for (const entry of ctx.db.sealedEventEntries.eventId.filter(host.event.id)) users.add(entry.userId)
  }
  const groupId = ctx.db.groupBattles.battleId.find(battleId)?.groupId ?? (host?.kind === 'group' ? host.group.id : undefined)
  const group = groupId === undefined ? undefined : ctx.db.groups.id.find(groupId)
  if (group) {
    users.add(group.ownerId)
    for (const member of ctx.db.groupMembers.groupId.filter(group.id)) users.add(member.userId)
  }
  return users
}

const storedResult = z.looseObject({ playerIds: z.array(z.string()) })
const resultWrite = z.object({
  holder: z.string(),
  results: z
    .array(z.object({ battleId: z.string(), finishedAt: z.number().int().nonnegative(), result: z.string() }))
    .max(RESULTS_PER_WRITE),
  removed: z.array(z.string()).max(RESULTS_PER_WRITE),
})
const stepWrite = z.object({
  holder: z.string(),
  from: z.number().int().nonnegative(),
  first: z.boolean(),
  steps: z
    .array(
      z.object({
        table: z.string(),
        playerId: z.string(),
        battleId: z.string(),
        finishedAt: z.number().int().nonnegative(),
        mu: z.number(),
        sigma: z.number(),
        rating: z.number().int(),
        change: z.number().int(),
        battles: z.number().int().nonnegative(),
        won: z.number().int().nonnegative(),
        lost: z.number().int().nonnegative(),
        drawn: z.number().int().nonnegative(),
        points: z.number(),
      }),
    )
    .max(STEPS_PER_WRITE),
})

type RatingStep = NonNullable<ReturnType<Context['db']['ratingSteps']['key']['find']>>

const laterStep = (one: { finishedAt: bigint; battleId: string }, other: { finishedAt: bigint; battleId: string }) =>
  one.finishedAt > other.finishedAt || (one.finishedAt === other.finishedAt && one.battleId > other.battleId)

/** Points a player's row in one table at their latest step in it, or removes the row once they have none. */
function settleStanding(ctx: Context, holder: string) {
  let latest: RatingStep | undefined
  for (const step of ctx.db.ratingSteps.holder.filter(holder)) if (!latest || laterStep(step, latest)) latest = step
  ctx.db.standings.holder.delete(holder)
  if (latest) ctx.db.standings.insert(standingOf(latest))
}

function standingOf({ key: _key, change: _change, finishedDay: _day, ...step }: RatingStep) {
  return step
}

function standingsAreFresh(state: ReturnType<typeof derivedState>, revision: bigint, versions: { results: string; ratings: string }) {
  return (
    state.version === versions.results && state.ratings === versions.ratings && state.ratingsFrom === undefined && state.seen === revision
  )
}

/**
 * Takes the standings refresh for `holder` unless nothing that could change a result or rating has happened since the last
 * one with these versions, or another server holds it. A new results version rereads every battle; a new ratings version
 * replays every rating. During a deploy two releases can hold different versions, so an older one, one without a catalogue,
 * or one whose catalogue names armies differently from ratings written in the last few minutes reads what is stored
 * rather than undo the other's work.
 */
export const claimStandingsRefresh = spacetime.procedure(
  { holder: t.string(), results: t.string(), ratings: t.string() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      const state = derivedState(tx, STANDINGS)
      const standings = standingsRevision(tx)
      if (standingsAreFresh(state, standings, input)) return productJson({ state: 'fresh', standings })
      const now = nowMs(tx)
      const generation = (version: string) => Number(version.split(':')[0]) || 0
      const armies = (version: string) => version.split(':')[1] ?? ''
      const outdated =
        generation(input.results) < generation(state.version) ||
        generation(input.ratings) < generation(state.ratings) ||
        // A server without a catalogue names no armies, which would drop every army's table.
        (armies(input.ratings) === '' && armies(state.ratings) !== '') ||
        (generation(input.ratings) === generation(state.ratings) &&
          armies(input.ratings) !== armies(state.ratings) &&
          armies(state.ratings) !== '' &&
          state.versionsAt + VERSIONS_SETTLE_MS > now)
      if ((state.holder !== input.holder && state.heldUntil > now) || outdated) return productJson({ state: 'busy', standings })
      const claimed = { ...state, holder: input.holder, heldUntil: now + STANDINGS_HOLD_MS }
      if (state.version !== input.results) {
        claimed.cursor = 0n
        // Read from zero, battle_changes leaves out deleted battles, so their results go here.
        for (const row of Array.from(tx.db.battleResults.iter()))
          if (!tx.db.battles.id.find(row.battleId)) {
            tx.db.battleResults.battleId.delete(row.battleId)
            if (claimed.ratingsFrom === undefined || row.finishedAt < claimed.ratingsFrom) claimed.ratingsFrom = row.finishedAt
          }
      }
      if (state.ratings !== input.ratings) {
        claimed.ratingsFrom = 0n
        claimed.replays += 1n
      }
      tx.db.derivedState.name.update(claimed)
      return productJson({
        state: 'claimed',
        cursor: claimed.cursor,
        ratingsFrom: claimed.ratingsFrom ?? null,
        replays: claimed.replays,
        standings,
      })
    }),
)

/**
 * Stores the results the refresh folded and drops those of battles no longer finished. Each result that changed moves
 * the replay point back to its finish and has everyone whose medals it can move checked again. Answers the replay point,
 * how often a replay was asked for, and whether any result changed.
 */
export const saveBattleResults = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(resultWrite, payload, 'Invalid battle results')
    heldStandings(tx, input.holder)
    let moved = false
    const changed = (
      battleId: string,
      before: { finishedAt: bigint; result: string } | null,
      after: { finishedAt: bigint; result: string } | null,
    ) => {
      if (before?.result === after?.result && before?.finishedAt === after?.finishedAt) return
      moved = true
      for (const row of [before, after]) if (row) replayRatingsFrom(tx, row.finishedAt)
      const seats = [before, after].flatMap((row) => (row ? storedResult.parse(JSON.parse(row.result)).playerIds : []))
      for (const userId of battleAchievers(tx, battleId, seats)) recheckAchievements(tx, userId, true)
    }
    for (const { battleId, finishedAt: at, result } of input.results) {
      const before = tx.db.battleResults.battleId.find(battleId) ?? null
      const after = { battleId, finishedAt: BigInt(at), finishedDay: finishedDay(BigInt(at)), result }
      if (before) tx.db.battleResults.battleId.update(after)
      else tx.db.battleResults.insert(after)
      changed(battleId, before, after)
    }
    for (const battleId of input.removed) {
      const before = tx.db.battleResults.battleId.find(battleId)
      if (!before) continue
      tx.db.battleResults.battleId.delete(battleId)
      changed(battleId, before, null)
    }
    const state = derivedState(tx, STANDINGS)
    return productJson({ ratingsFrom: state.ratingsFrom ?? null, replays: state.replays, changed: moved })
  }),
)

/** Stored results that finished after the one named, oldest first, a page at a time; an empty id starts at `afterAt` itself. */
export const battleResultsAfter = spacetime.procedure({ afterAt: t.u64(), afterId: t.string(), limit: t.u32() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const after = { finishedAt: input.afterAt, battleId: input.afterId }
    const rows = finishedSince(tx, tx.db.battleResults.finishedDay, () => tx.db.battleResults.iter(), input.afterAt)
      .filter((row) => laterStep(row, after))
      .sort((one, other) => (laterStep(one, other) ? 1 : -1))
      .slice(0, Math.min(input.limit, 5_000))
    return productJson(rows)
  }),
)

/** Each of these players' latest step in each table before `from`, which a replay from there starts them on. */
export const ratingsBefore = spacetime.procedure({ from: t.u64(), playerIds: t.array(t.string()) }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (input.playerIds.length > 500) throw new SenderError('Too many players')
    const latest = new Map<string, RatingStep>()
    for (const playerId of input.playerIds)
      for (const step of tx.db.ratingSteps.playerId.filter(playerId)) {
        if (step.finishedAt >= input.from) continue
        const known = latest.get(step.holder)
        if (!known || laterStep(step, known)) latest.set(step.holder, step)
      }
    return productJson([...latest.values()].map(standingOf))
  }),
)

/**
 * Writes replayed steps in the order their battles finished. The first write of a replay drops every step from `from` on,
 * and each write points the players it moves at their latest step.
 */
export const saveRatingSteps = spacetime.procedure({ payload: t.string() }, t.bool(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(stepWrite, payload, 'Invalid rating steps')
    heldStandings(tx, input.holder)
    if (input.first) {
      const holders = new Set<string>()
      for (const step of finishedSince(tx, tx.db.ratingSteps.finishedDay, () => tx.db.ratingSteps.iter(), BigInt(input.from))) {
        tx.db.ratingSteps.key.delete(step.key)
        holders.add(step.holder)
      }
      for (const holder of holders) settleStanding(tx, holder)
    }
    for (const step of input.steps) {
      const holder = JSON.stringify([step.table, step.playerId])
      const at = BigInt(step.finishedAt)
      const row = {
        ...step,
        key: JSON.stringify([step.table, step.playerId, step.battleId]),
        holder,
        finishedAt: at,
        finishedDay: finishedDay(at),
      }
      tx.db.ratingSteps.key.delete(row.key)
      tx.db.ratingSteps.insert(row)
      const current = tx.db.standings.holder.find(holder)
      if (!current || !laterStep(current, row)) {
        tx.db.standings.holder.delete(holder)
        tx.db.standings.insert(standingOf(row))
      }
    }
    return true
  }),
)

/**
 * Records how far the refresh read, the standings revision it claimed at and its versions, then lets go of it. The replay
 * point clears only if nothing asked for another replay since the refresh last read it. A refresh that changed anything
 * raises the standings signal, so readers that found it busy, and their clients, read again.
 */
export const finishStandingsRefresh = spacetime.procedure(
  {
    holder: t.string(),
    cursor: t.u64(),
    seen: t.u64(),
    results: t.string(),
    ratings: t.string(),
    replayed: t.bool(),
    replays: t.u64(),
    changed: t.bool(),
  },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      const state = heldStandings(tx, input.holder)
      const versioned = state.version !== input.results || state.ratings !== input.ratings
      tx.db.derivedState.name.update({
        ...state,
        cursor: input.cursor,
        seen: input.seen,
        version: input.results,
        ratings: input.ratings,
        versionsAt: versioned ? nowMs(tx) : state.versionsAt,
        ratingsFrom: input.replayed && state.replays === input.replays ? undefined : state.ratingsFrom,
        holder: '',
        heldUntil: 0n,
      })
      if (input.replayed || input.changed) touchPublic(tx, 'standings')
      return standingsRevision(tx).toString()
    }),
)

/** A stored standing as a table lists it at `now`. */
const standingRow = (
  row: {
    playerId: string
    mu: number
    sigma: number
    battles: number
    won: number
    lost: number
    drawn: number
    points: number
    finishedAt: bigint
  },
  now: number,
) => ({
  id: row.playerId,
  name: '',
  image: null,
  rating: currentRating(row, safeNumber(row.finishedAt), now),
  battles: row.battles,
  won: row.won,
  lost: row.lost,
  drawn: row.drawn,
  points: row.points,
  lastPlayed: safeNumber(row.finishedAt),
})

/** Every table's players who played since `activeSince`, best first, the first `limit` of each, and how many seats each table has rated. */
export const leaderboard = spacetime.procedure({ activeSince: t.u64(), limit: t.u32() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const tables = new Map<string, { seats: number; rows: ReturnType<typeof standingRow>[] }>()
    const now = safeNumber(nowMs(tx))
    for (const row of tx.db.standings.iter()) {
      const held = tables.get(row.table) ?? { seats: 0, rows: [] }
      tables.set(row.table, held)
      held.seats += row.battles
      if (row.finishedAt >= input.activeSince) held.rows.push(standingRow(row, now))
    }
    return productJson(
      [...tables].flatMap(([name, { seats, rows }]) =>
        rows.length ? [{ table: name, seats, players: rows.length, rows: rows.sort(compareStandings).slice(0, input.limit) }] : [],
      ),
    )
  }),
)

/** Where one player sits in each table they are ranked in and played in since `activeSince`, and their overall rating after each counted battle. */
export const playerStandings = spacetime.procedure({ userId: t.string(), activeSince: t.u64() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => productJson(playerStandingsFor(tx, input))),
)

function playerStandingsFor(tx: Context, input: { userId: string; activeSince: bigint }) {
  const now = safeNumber(nowMs(tx))
  const places = Array.from(tx.db.standings.playerId.filter(input.userId)).flatMap((own) => {
    if (own.finishedAt < input.activeSince) return []
    const standing = standingRow(own, now)
    let place = 1
    let of = 0
    for (const row of tx.db.standings.table.filter(own.table)) {
      if (row.finishedAt < input.activeSince) continue
      of += 1
      if (row.playerId !== own.playerId && compareStandings(standingRow(row, now), standing) < 0) place += 1
    }
    return [{ table: own.table, place, of, standing }]
  })
  const history = Array.from(tx.db.ratingSteps.playerId.filter(input.userId))
    .filter((step) => step.table === '')
    .sort((one, other) => (laterStep(one, other) ? 1 : -1))
    .map((step) => ({ at: safeNumber(step.finishedAt), rating: step.rating }))
  return { places, history }
}

/** How far each of these battles moved each seat's overall rating, for the battles the leaderboard counts. */
export const ratingChanges = spacetime.procedure({ tokens: t.array(t.string()) }, t.string(), (ctx, { tokens }) =>
  operatorTx(ctx, (tx) => productJson(ratingChangesFor(tx, tokens))),
)

function ratingChangesFor(tx: Context, tokens: readonly string[]) {
  if (tokens.length > 500) throw new SenderError('Too many battles')
  return tokens.flatMap((token) => {
    const battle = tx.db.battles.token.find(token)
    const steps = battle ? Array.from(tx.db.ratingSteps.battleId.filter(battle.id)).filter((step) => step.table === '') : []
    return steps.length ? [{ token, changes: Object.fromEntries(steps.map((step) => [step.playerId, step.change])) }] : []
  })
}

/** The stored results of every finished battle this player sits in. */
export const battleResultsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) =>
    productJson(
      Array.from(tx.db.battleUsers.userId.filter(userId)).flatMap((seat) => {
        const row = tx.db.battleResults.battleId.find(seat.battleId)
        return row ? [row] : []
      }),
    ),
  ),
)

/** A player's stored medals, and whether a write since their last check could have changed them. */
export const achievementStatus = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => productJson(achievementStatusFor(tx, userId))),
)

function achievementStatusFor(tx: Context, userId: string) {
  const check = tx.db.achievementChecks.userId.find(userId)
  return {
    revision: check?.revision ?? 0n,
    checked: check?.checked ?? 0n,
    earned: Array.from(tx.db.earnedAchievements.userId.filter(userId)).flatMap(({ achievementId, earnedAt, held, seen }) =>
      held ? [{ achievementId, earnedAt: earnedAt ?? null, seen }] : [],
    ),
  }
}

/** Reads a view with the freshness check in the same transaction; a miss leaves the refresh to the caller. */
export const currentStandingsView = spacetime.procedure(
  { results: t.string(), ratings: t.string(), payload: t.string() },
  t.string(),
  (ctx, { payload, ...versions }) =>
    operatorTx(ctx, (tx) => {
      const view = decodePayload(standingsViewQuery, payload, 'Invalid standings view')
      const state = tx.db.derivedState.name.find(STANDINGS)
      if (!state || !standingsAreFresh(state, standingsRevision(tx), versions)) return productJson(null)
      if (view.kind === 'achievements') return productJson(achievementStatusFor(tx, view.userId))
      if (view.kind === 'changes') return productJson(ratingChangesFor(tx, view.tokens))
      return productJson(playerStandingsFor(tx, { userId: view.userId, activeSince: BigInt(view.activeSince) }))
    }),
)

const achievementWrite = z.object({
  userId: z.string(),
  revision: z.number().int().nonnegative(),
  definitions: z.string(),
  earned: z.array(z.object({ achievementId: z.string(), earnedAt: z.number().int().nonnegative().nullable() })).max(500),
})

/**
 * Stores what a check found, unless a write since the revision it started from could have changed it, or it checked
 * against other medals than the ones every player was last checked against. A medal new to the player is unseen unless
 * the check is quiet, and one they no longer hold goes without a word.
 */
export const saveAchievements = spacetime.procedure({ payload: t.string() }, t.bool(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(achievementWrite, payload, 'Invalid achievements')
    const check = tx.db.achievementChecks.userId.find(input.userId)
    if (!check || check.revision !== BigInt(input.revision) || derivedState(tx, ACHIEVEMENTS).version !== input.definitions) return false
    const stored = new Map(Array.from(tx.db.earnedAchievements.userId.filter(input.userId), (row) => [row.achievementId, row]))
    let moved = false
    for (const { achievementId, earnedAt } of input.earned) {
      const at = earnedAt === null ? undefined : BigInt(earnedAt)
      const known = stored.get(achievementId)
      stored.delete(achievementId)
      if (known?.held && known.earnedAt === at) continue
      if (known) tx.db.earnedAchievements.key.update({ ...known, earnedAt: at, held: true })
      else
        tx.db.earnedAchievements.insert({
          key: JSON.stringify([input.userId, achievementId]),
          userId: input.userId,
          achievementId,
          earnedAt: at,
          held: true,
          seen: check.quiet,
        })
      moved = true
    }
    for (const row of stored.values())
      if (row.held) {
        tx.db.earnedAchievements.key.update({ ...row, held: false })
        moved = true
      }
    tx.db.achievementChecks.userId.update({ ...check, checked: check.revision, quiet: false })
    if (moved) touchProduct(tx, input.userId, 'achievements')
    return true
  }),
)

export const markAchievementsSeen = spacetime.procedure(
  { userId: t.string(), achievementIds: t.array(t.string()) },
  t.bool(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (input.achievementIds.length > 500) throw new SenderError('Too many achievements')
      let moved = false
      for (const achievementId of input.achievementIds) {
        const row = tx.db.earnedAchievements.key.find(JSON.stringify([input.userId, achievementId]))
        if (!row?.held || row.seen) continue
        tx.db.earnedAchievements.key.update({ ...row, seen: true })
        moved = true
      }
      if (moved) touchProduct(tx, input.userId, 'achievements')
      return moved
    }),
)

/**
 * Has every player checked again, quietly, when the medals on offer change, and answers whether they had. Every player
 * who has done anything has a revision row, so those are the players to check.
 */
export const syncAchievementDefinitions = spacetime.procedure({ version: t.string() }, t.bool(), (ctx, { version }) =>
  operatorTx(ctx, (tx) => {
    const state = derivedState(tx, ACHIEVEMENTS)
    if (state.version === version) return false
    const users = new Set(Array.from(tx.db.productRevisions.iter(), (row) => row.userId))
    for (const check of tx.db.achievementChecks.iter()) users.add(check.userId)
    for (const userId of users) {
      recheckAchievements(tx, userId)
      tx.db.achievementChecks.userId.update({ ...tx.db.achievementChecks.userId.find(userId)!, quiet: true })
    }
    tx.db.derivedState.name.update({ ...state, version })
    return true
  }),
)

export const removeBattle = spacetime.procedure({ battleId: t.string(), userId: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => removeBattleIn(tx, [input.battleId, input.userId])),
)

export const deleteBattleForOperator = spacetime.procedure({ battleId: t.string() }, t.bool(), (ctx, { battleId }) =>
  operatorTx(ctx, (tx) => {
    if (!tx.db.battles.id.find(battleId)) return false
    deleteBattle(tx, battleId)
    return true
  }),
)

export const submitBattle = spacetime.procedure(
  { battleId: t.string(), userId: t.string(), expectedSeq: t.u32(), body: t.string(), now: t.u64(), externalRefusal: t.string() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (input.body.length > 1_000_000) throw new SenderError('Battle command is too large')
      const raw = decodePayload(z.looseObject({ $sync: battleSyncSchema.optional() }), input.body, 'Invalid battle command')
      const sync = raw.$sync
      const parsed = commandSchema.safeParse(raw)
      if (!parsed.success) throw new SenderError('Invalid battle command')
      const { seats, log, state } = battleState(tx, input.battleId)
      const appliedReport = sync?.reportApplied ? { applied: false } : {}
      if (sync) {
        const previous = log.find((entry) => entry.operationId === sync.operationId)
        if (previous) {
          const stored = tx.db.commands.key.find(JSON.stringify([input.battleId, previous.seq]))!
          const metadata = (JSON.parse(stored.body) as { $sync: BattleSync }).$sync
          if (previous.by !== input.userId || metadata.fingerprint !== sync.fingerprint)
            throw new SenderError('Operation ID reused for a different action')
          return productJson({ result: { outcome: 'appended', seq: previous.seq }, log, ...appliedReport })
        }
      }
      if (input.expectedSeq !== state.seq) return productJson({ result: { outcome: 'stale', seq: state.seq }, log, ...appliedReport })
      // Only reopening a finished result, directly or by undoing its end, depends on who runs a Swiss table.
      const swiss =
        parsed.data.kind === 'report-result' ||
        (state.status === 'finished' && (parsed.data.kind === 'reopen-battle' || parsed.data.kind === 'undo'))
          ? swissTable(tx, input.battleId)
          : null
      const isOrganizer = Boolean(swiss?.organizerIds.includes(input.userId))
      const refusal =
        validate(state, input.userId, parsed.data, isOrganizer) ??
        (parsed.data.kind === 'set-battle-group' && parsed.data.groupId && !battleGroupIds(tx, seats).includes(parsed.data.groupId)
          ? GROUP_MEMBERS_ONLY
          : null) ??
        (swiss && swissResultLocked({ ...swiss, isOrganizer }) ? SWISS_RESULT_LOCKED : null)
      if (refusal) return productJson({ result: { outcome: 'refused', reason: refusal }, log, ...appliedReport })
      if (input.externalRefusal) {
        if (input.externalRefusal.length > 1_000) throw new SenderError('Invalid battle refusal')
        return productJson({ result: { outcome: 'refused', reason: input.externalRefusal }, log, ...appliedReport })
      }
      const seq = state.seq + 1
      const at = sync ? BigInt(Math.max(log.at(-1)?.at ?? 0, Math.min(sync.at, safeNumber(input.now)))) : input.now
      tx.db.commands.insert({
        key: JSON.stringify([input.battleId, seq]),
        battleId: input.battleId,
        seq,
        userId: input.userId,
        at,
        body: JSON.stringify({ ...parsed.data, ...(sync ? { $sync: sync } : {}) }),
      })
      for (const seat of seats) touchProduct(tx, seat.id, 'battles')
      touchBattle(tx, input.battleId)
      // A result can change only on a finished battle or one this command finishes; an undo is not refolded here, so it always counts.
      const wasFinished = state.status === 'finished'
      if (!wasFinished && parsed.data.kind !== 'undo')
        applyEntry(state, { seq, by: input.userId, at: safeNumber(at), command: parsed.data })
      if (wasFinished || parsed.data.kind === 'undo' || state.status === 'finished') touchPublic(tx, 'standings')
      if (parsed.data.kind === 'set-battle-group' || parsed.data.kind === 'undo') indexGroupBattle(tx, input.battleId)
      if (hasScoringDrafts(tx, input.battleId)) {
        const folded = wasFinished || parsed.data.kind === 'undo' ? battleState(tx, input.battleId).state : state
        // Scoring that lands, even at the same moment, answers the prompt the drafts were for; a missed score recorded
        // for an earlier moment does not.
        const command = parsed.data
        const answered =
          command.kind === 'acknowledge-scoring' ||
          command.kind === 'settle-opponent-turn' ||
          (command.kind === 'score-settlement' && !command.missed)
        dropScoringDrafts(tx, input.battleId, answered ? null : scoringMoment(folded))
      }
      const listed = settleDraft(tx, input.battleId)
      return productJson({
        result: { outcome: 'appended', seq },
        ...(listed ? { listed: true } : {}),
        ...(sync?.reportApplied ? { applied: true } : {}),
        log: [
          ...log,
          {
            seq,
            by: input.userId,
            at: safeNumber(at),
            command: parsed.data,
            ...(sync ? { operationId: sync.operationId } : {}),
          },
        ],
      })
    }),
)

function guestSeatIn(ctx: Context, battleId: string, seatId: string) {
  const seat = ctx.db.battleUsers.key.find(JSON.stringify([battleId, seatId]))
  if (seat?.guestName === undefined) throw new SenderError('Invalid guest seat')
  return seat
}

/** The link a host shares for a guest seat, made the first time it is asked for and kept until the host replaces it. */
export const guestInvite = spacetime.procedure({ battleId: t.string(), seatId: t.string(), invite: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    guestSeatIn(tx, input.battleId, input.seatId)
    const current = tx.db.guestSeats.seatId.find(input.seatId)
    if (current) return productJson(current.invite)
    if (!validId(input.invite)) throw new SenderError('Invalid invite')
    tx.db.guestSeats.insert({
      seatId: input.seatId,
      battleId: input.battleId,
      invite: input.invite,
      deviceHash: undefined,
      joinedAt: undefined,
    })
    return productJson(input.invite)
  }),
)

/** A new link that retires the old one and any device that joined through it, so the table plays the seat again. */
export const replaceGuestInvite = spacetime.procedure(
  { battleId: t.string(), seatId: t.string(), invite: t.string() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      guestSeatIn(tx, input.battleId, input.seatId)
      if (!validId(input.invite)) throw new SenderError('Invalid invite')
      tx.db.guestSeats.seatId.delete(input.seatId)
      tx.db.guestSeats.insert({
        seatId: input.seatId,
        battleId: input.battleId,
        invite: input.invite,
        deviceHash: undefined,
        joinedAt: undefined,
      })
      endGuestSessions(tx, input.seatId)
      touchBattleSeats(tx, input.battleId)
      return productJson(input.invite)
    }),
)

export const guestSeatByInvite = spacetime.procedure({ invite: t.string() }, t.string(), (ctx, { invite }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.guestSeats.invite.find(invite)
    const battle = row && tx.db.battles.id.find(row.battleId)
    if (!row || !battle) return productJson(null)
    const seats = Array.from(tx.db.battleUsers.battleId.filter(row.battleId))
    return productJson({
      battleId: battle.id,
      token: battle.token,
      seatId: row.seatId,
      guestName: seats.find((seat) => seat.userId === row.seatId)?.guestName ?? '',
      hostId: seats.find((seat) => seat.side === 0 && seat.guestName === undefined)?.userId ?? null,
      joined: row.deviceHash !== undefined,
    })
  }),
)

/** The first device to open a link takes the seat; a second device finds it taken until the host shares a new link. */
export const joinGuestSeat = spacetime.procedure({ invite: t.string(), deviceHash: t.string(), now: t.u64() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (!/^[0-9a-f]{64}$/.test(input.deviceHash)) throw new SenderError('Invalid guest device')
    const row = tx.db.guestSeats.invite.find(input.invite)
    const battle = row && tx.db.battles.id.find(row.battleId)
    if (!row || !battle) return productJson('missing')
    if (row.deviceHash !== undefined) return productJson('taken')
    tx.db.guestSeats.seatId.update({ ...row, deviceHash: input.deviceHash, joinedAt: input.now })
    touchBattleSeats(tx, row.battleId)
    return productJson({ battleId: battle.id, token: battle.token, seatId: row.seatId })
  }),
)

export const guestDevice = spacetime.procedure({ seatId: t.string() }, t.string(), (ctx, { seatId }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.guestSeats.seatId.find(seatId)
    const battle = row && tx.db.battles.id.find(row.battleId)
    if (!row?.deviceHash || row.joinedAt === undefined || !battle) return productJson(null)
    return productJson({ battleId: battle.id, token: battle.token, deviceHash: row.deviceHash, joinedAt: safeNumber(row.joinedAt) })
  }),
)

/**
 * Seats the account the guest signed up with in a finished battle's guest seat. The log keeps the seat it was written
 * with and `battleData` reads it as the account, so the battle folds as one between accounts. The device must still
 * hold the seat, so only the guest can claim it.
 */
export const claimGuestSeat = spacetime.procedure(
  { battleId: t.string(), seatId: t.string(), userId: t.string(), deviceHash: t.string(), now: t.u64() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (!validId(input.userId) || isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
      const seat = guestSeatIn(tx, input.battleId, input.seatId)
      const device = tx.db.guestSeats.seatId.find(input.seatId)
      if (
        !device?.deviceHash ||
        device.deviceHash !== input.deviceHash ||
        device.joinedAt === undefined ||
        !guestSessionCurrent(safeNumber(device.joinedAt), safeNumber(input.now))
      )
        return productJson('this device is not playing that seat')
      const { seats, state } = battleState(tx, input.battleId)
      const refusal = guestClaimRefusal(
        state,
        seats.map((one) => one.id),
        input.userId,
      )
      if (refusal) return productJson(refusal)
      claimSeat(tx, seat, input.userId, seats)
      return productJson('claimed')
    }),
)

/** Puts an account on a guest seat for good: the log keeps the seat, which every read names as the account. */
function claimSeat(ctx: Context, seat: ReturnType<typeof guestSeatIn>, userId: string, seats: readonly { id: string }[]) {
  ctx.db.battleUsers.key.delete(seat.key)
  ctx.db.battleUsers.insert({
    ...seat,
    key: JSON.stringify([seat.battleId, userId]),
    userId,
    guestName: undefined,
    claimedSeat: seat.userId,
  })
  ctx.db.guestSeats.seatId.delete(seat.userId)
  endGuestSessions(ctx, seat.userId)
  for (const one of [...seats.map((other) => other.id), userId]) touchProduct(ctx, one, 'battles', 'onboarding')
  touchBattle(ctx, seat.battleId)
  touchPublic(ctx, 'standings')
  touchAdmin(ctx)
}

/** Disconnects the device that held a guest seat, which its next token can no longer reconnect. */
function endGuestSessions(ctx: Context, seatId: string) {
  for (const row of Array.from(ctx.db.sessionAccess.userId.filter(seatId))) revoke(ctx, row.subject)
}

function touchBattleSeats(ctx: Context, battleId: string) {
  for (const seat of ctx.db.battleUsers.battleId.filter(battleId)) touchProduct(ctx, seat.userId, 'battles')
}

function friendshipKey(requesterId: string, addresseeId: string) {
  if (
    !validId(requesterId) ||
    !validId(addresseeId) ||
    requesterId === addresseeId ||
    isGuestSeat(addresseeId) ||
    isGuestSeat(requesterId)
  ) {
    throw new SenderError('Invalid friendship')
  }
  return JSON.stringify([requesterId, addresseeId])
}

function acceptedFriendIds(ctx: Context, userId: string) {
  const ids = new Set<string>()
  for (const row of ctx.db.friendships.requesterId.filter(userId)) if (row.acceptedAt !== undefined) ids.add(row.addresseeId)
  for (const row of ctx.db.friendships.addresseeId.filter(userId)) if (row.acceptedAt !== undefined) ids.add(row.requesterId)
  return ids
}

function friendshipBetween(ctx: Context, leftId: string, rightId: string) {
  return ctx.db.friendships.key.find(friendshipKey(leftId, rightId)) ?? ctx.db.friendships.key.find(friendshipKey(rightId, leftId))
}

export const friendshipsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid user ID')
    const rows = [...Array.from(tx.db.friendships.requesterId.filter(userId)), ...Array.from(tx.db.friendships.addresseeId.filter(userId))]
    if (rows.length > 1_000) throw new SenderError('Too many friendships')
    return productJson(
      rows.map(({ requesterId, addresseeId, acceptedAt }) => ({ requesterId, addresseeId, acceptedAt: acceptedAt ?? null })),
    )
  }),
)

export const productStats = spacetime.procedure({ userIds: t.array(t.string()) }, t.string(), (ctx, { userIds }) =>
  operatorTx(ctx, (tx) => {
    if (userIds.length > 100 || userIds.some((id) => !validId(id))) throw new SenderError('Invalid product stats query')
    return productJson(
      [...new Set(userIds)].map((userId) => ({
        userId,
        rosterCount: Array.from(tx.db.rosters.userId.filter(userId)).length,
        battleCount: Array.from(tx.db.battleUsers.userId.filter(userId)).filter((seat) => !tx.db.battleDrafts.battleId.find(seat.battleId))
          .length,
        tournamentCount: Array.from(tx.db.tournaments.ownerId.filter(userId)).length,
        friendCount: [...tx.db.friendships.requesterId.filter(userId), ...tx.db.friendships.addresseeId.filter(userId)].filter(
          (row) => row.acceptedAt !== undefined,
        ).length,
        practiceOpponent: Boolean(tx.db.practiceOpponents.userId.find(userId)),
      })),
    )
  }),
)

const PRACTICE_OPPONENTS_MAX = 100

const externalPlayer = { source: z.enum(IMPORT_SOURCES), playerId: idInput }
const claimImportedInput = z.strictObject({ ...externalPlayer, sourceId: idInput, userId: idInput })
const linkExternalInput = z.strictObject({
  ...externalPlayer,
  userId: idInput,
  name: z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH),
})

/**
 * Seats an account in every copied battle its player sat in as a guest. A seat it cannot take is
 * left as it is: a battle it already sits in, or one still being played. Returns how many it took.
 */
function seatExternalPlayer(ctx: Context, player: string, userId: string, battleId?: string) {
  let seated = 0
  for (const row of Array.from(ctx.db.importedSeats.player.filter(player))) {
    if (battleId !== undefined && row.battleId !== battleId) continue
    const [, seatId] = JSON.parse(row.key) as [string, string]
    const seat = ctx.db.battleUsers.key.find(JSON.stringify([row.battleId, seatId]))
    if (seat?.guestName === undefined) continue
    const { seats, state } = battleState(ctx, row.battleId)
    if (
      guestClaimRefusal(
        state,
        seats.map((one) => one.id),
        userId,
      )
    )
      continue
    claimSeat(ctx, seat, userId, seats)
    seated++
  }
  return seated
}

/**
 * Seats an account in a battle another of its players already copied, on the seat its source
 * player sat in: `absent` when nobody has copied it, `seated` when the account already sits there,
 * `unavailable` when that seat is taken, and `claimed` once the account sits there.
 */
export const claimImportedBattle = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(claimImportedInput, payload, 'Invalid imported battle')
    if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
    const row = tx.db.battleImports.key.find(JSON.stringify([input.source, input.sourceId]))
    if (!row) return productJson('absent')
    if (tx.db.battleUsers.key.find(JSON.stringify([row.battleId, input.userId]))) return productJson('seated')
    const seated = seatExternalPlayer(tx, externalPlayerKey(input.source, input.playerId), input.userId, row.battleId)
    return productJson(seated ? 'claimed' : 'unavailable')
  }),
)

/**
 * Records that an account on another tracker is this player's, once they proved it, and seats them
 * in every battle already copied from it where they sat as a guest. A later proof moves the
 * account to whoever gave it; battles the earlier owner was already seated in stay theirs.
 */
export const linkExternalAccount = spacetime.procedure({ payload: t.string() }, t.u32(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(linkExternalInput, payload, 'Invalid external account')
    if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
    const key = externalPlayerKey(input.source, input.playerId)
    tx.db.externalAccounts.key.delete(key)
    tx.db.externalAccounts.insert({ key, userId: input.userId, name: input.name })
    return seatExternalPlayer(tx, key, input.userId)
  }),
)

/** The accounts on other trackers a player proved are theirs. */
export const externalAccountsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) =>
    productJson(
      Array.from(tx.db.externalAccounts.userId.filter(userId), (row) => {
        const [source, playerId] = JSON.parse(row.key) as [string, string]
        return { source, playerId, name: row.name }
      }),
    ),
  ),
)

export const practiceOpponentIds = spacetime.procedure({}, t.string(), (ctx) =>
  operatorTx(ctx, (tx) => {
    const ids = Array.from(tx.db.practiceOpponents.iter(), (row) => row.userId)
    if (ids.length > PRACTICE_OPPONENTS_MAX) throw new SenderError('Too many practice opponents')
    return productJson(ids.sort())
  }),
)

export const registerPracticeOpponent = spacetime.reducer({ userId: t.string() }, (ctx, { userId }) => {
  requireOperator(ctx)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  if (ctx.db.practiceOpponents.userId.find(userId)) return
  if (Array.from(ctx.db.practiceOpponents.iter()).length >= PRACTICE_OPPONENTS_MAX) throw new SenderError('Too many practice opponents')
  ctx.db.practiceOpponents.insert({ userId })
  practiceChanged(ctx, userId)
  touchPublic(ctx, 'opponents')
  touchAdmin(ctx)
})

export const requestFriend = spacetime.procedure(
  { requesterId: t.string(), addresseeId: t.string(), now: t.u64() },
  t.bool(),
  (ctx, input) => operatorTx(ctx, (tx) => requestFriendIn(tx, [input.requesterId, input.addresseeId, input.now])),
)

export const acceptFriend = spacetime.procedure(
  { requesterId: t.string(), addresseeId: t.string(), now: t.u64() },
  t.bool(),
  (ctx, input) => operatorTx(ctx, (tx) => acceptFriendIn(tx, [input.requesterId, input.addresseeId, input.now])),
)

export const rejectFriend = spacetime.procedure({ requesterId: t.string(), addresseeId: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => rejectFriendIn(tx, [input.requesterId, input.addresseeId])),
)

export const removeFriend = spacetime.procedure({ leftId: t.string(), rightId: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => removeFriendIn(tx, [input.leftId, input.rightId])),
)

export const friendInviteByInviter = spacetime.procedure({ inviterId: t.string() }, t.string(), (ctx, { inviterId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(tx.db.friendInvites.inviterId.find(inviterId)?.token)
  }),
)

export const friendInviteByToken = spacetime.procedure({ token: t.string() }, t.string(), (ctx, { token }) =>
  operatorTx(ctx, (tx) => {
    const invite = tx.db.friendInvites.token.find(token)
    return productJson(invite ? { token: invite.token, inviterId: invite.inviterId } : null)
  }),
)

export const replaceFriendInvite = spacetime.reducer({ inviterId: t.string(), token: t.string(), now: t.u64() }, (ctx, input) => {
  requireOperator(ctx)
  replaceFriendInviteIn(ctx, [input.inviterId, input.token, input.now])
})

export const cancelFriendInvite = spacetime.procedure({ inviterId: t.string() }, t.bool(), (ctx, { inviterId }) =>
  operatorTx(ctx, (tx) => cancelFriendInviteIn(tx, [inviterId])),
)

export const calendarFeedByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => productJson(tx.db.calendarFeeds.userId.find(userId)?.token)),
)

export const replaceCalendarFeed = spacetime.reducer({ userId: t.string(), token: t.string(), now: t.u64() }, (ctx, input) => {
  requireOperator(ctx)
  if (!validId(input.userId) || !validId(input.token)) throw new SenderError('Invalid calendar feed')
  const current = ctx.db.calendarFeeds.userId.find(input.userId)
  if (current) ctx.db.calendarFeeds.token.delete(current.token)
  ctx.db.calendarFeeds.insert({ token: input.token, userId: input.userId, createdAt: input.now })
})

export const removeCalendarFeed = spacetime.procedure({ userId: t.string() }, t.bool(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    const current = tx.db.calendarFeeds.userId.find(userId)
    return current ? tx.db.calendarFeeds.token.delete(current.token) : false
  }),
)

/**
 * The dates a calendar feed lists for its player: each round deadline of a published league they still play in, and the
 * play day and roster deadline of each tournament they run or entered and still play in. Only these dates and the names
 * the player already sees leave the module, never another player's entry or availability.
 */
export const calendarFeed = spacetime.procedure({ token: t.string() }, t.string(), (ctx, { token }) =>
  operatorTx(ctx, (tx) => {
    if (token.length > MAX_ID_LENGTH) throw new SenderError('Invalid calendar feed')
    const feed = tx.db.calendarFeeds.token.find(token)
    if (!feed) return productJson(null)
    const { userId } = feed
    const leagues = []
    for (const player of tx.db.groupLeaguePlayers.userId.filter(userId)) {
      if (player.withdrawn) continue
      const league = tx.db.groupLeagues.id.find(player.leagueId)
      if (league?.publishedAt === undefined) continue
      const group = tx.db.groups.id.find(league.groupId)
      if (!group || tx.db.groupMembers.key.find(JSON.stringify([group.id, userId]))?.status !== 'accepted') continue
      leagues.push({ groupToken: group.token, groupName: group.name, publishedAt: league.publishedAt, deadlines: leagueDeadlines(league) })
    }
    const tournamentIds = new Set<string>()
    for (const row of tx.db.tournaments.ownerId.filter(userId)) tournamentIds.add(row.id)
    for (const row of tx.db.tournamentAdmins.userId.filter(userId)) tournamentIds.add(row.tournamentId)
    for (const entry of tx.db.sealedEventEntries.userId.filter(userId)) {
      if (entry.status !== 'accepted' || entry.droppedAt !== undefined) continue
      const tournament = tx.db.tournaments.eventId.find(entry.eventId)
      if (tournament) tournamentIds.add(tournament.id)
    }
    const tournaments = []
    for (const id of tournamentIds) {
      const tournament = tx.db.tournaments.id.find(id)
      const event = tournament && tx.db.sealedEvents.id.find(tournament.eventId)
      if (!event) continue
      tournaments.push({ token: tournament.token, name: tournament.name, playsAt: event.playsAt ?? null, sealBy: event.sealBy ?? null })
    }
    return productJson({ leagues, tournaments })
  }),
)

export const acceptFriendInvite = spacetime.procedure(
  { token: t.string(), recipientId: t.string(), now: t.u64() },
  t.string(),
  (ctx, input) => operatorTx(ctx, (tx) => acceptFriendInviteIn(tx, [input.token, input.recipientId, input.now])),
)

export const shareBattle = spacetime.procedure({ userId: t.string(), otherId: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    for (const seat of tx.db.battleUsers.userId.filter(input.userId)) {
      if (tx.db.battleUsers.key.find(JSON.stringify([seat.battleId, input.otherId]))) return true
    }
    return false
  }),
)

function onboardingData(ctx: Context, userId: string) {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const tasks = Array.from(ctx.db.userOnboardingTasks.userId.filter(userId)).map(({ task, state }) => ({ task, state }))
  if (tasks.length > 100) throw new SenderError('Too many onboarding tasks')
  const roster = Array.from(ctx.db.rosters.userId.filter(userId)).some((row) => row.picks !== '[]')
  const friend = acceptedFriendIds(ctx, userId).size > 0
  const tournament = Boolean(
    ctx.db.tournaments.ownerId.filter(userId).next().value || ctx.db.sealedEventEntries.userId.filter(userId).next().value,
  )
  return {
    welcomed: ctx.db.userOnboarding.userId.find(userId)?.welcomed ?? false,
    tasks,
    facts: {
      roster,
      friend,
      battle: Array.from(ctx.db.battleUsers.userId.filter(userId)).some((seat) => !ctx.db.battleDrafts.battleId.find(seat.battleId)),
      tournament,
    },
  }
}

export const onboardingByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(onboardingData(tx, userId))
  }),
)

export const updateOnboarding = spacetime.procedure(
  { userId: t.string(), operation: t.string(), task: t.string() },
  t.string(),
  (ctx, input) => operatorTx(ctx, (tx) => updateOnboardingIn(tx, [input.userId, input.operation, input.task])),
)

function safeNumber(value: bigint) {
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new Error('Product timestamp is outside the supported range')
  return number
}

function productJson(value: unknown) {
  return JSON.stringify(value, (_key, field: unknown) => {
    if (typeof field !== 'bigint') return field === undefined ? null : field
    return safeNumber(field)
  })
}

type ProductTable = keyof typeof productTables
const PRODUCT_TABLES = Object.keys(productTables) as ProductTable[]
/** Kept well under what one HTTP call carries; no single row comes near it. */
const COPY_PAGE_CHARACTERS = 4_000_000

function productTable(name: string) {
  if (!(PRODUCT_TABLES as string[]).includes(name)) throw new SenderError('Unknown product table')
  return name as ProductTable
}

// JSON has no 64-bit integers or absent values, so u64 columns travel tagged and options travel as missing keys.
const copiedRowText = (row: object) =>
  JSON.stringify(row, (_key, field: unknown) => (typeof field === 'bigint' ? { $u64: field.toString() } : field))
const copiedRows = (text: string) =>
  JSON.parse(text, (_key, field: unknown) =>
    field !== null && typeof field === 'object' && '$u64' in field ? BigInt((field as { $u64: string }).$u64) : field,
  ) as unknown
const copyPage = z.array(z.record(z.string(), z.unknown())).max(1_000_000)

/**
 * One page of a product table's rows, in storage order, for a copy of the whole database; an empty `table` names the tables.
 *
 * Pages are positional, so only a database nothing writes to, such as a backup restored offline, reads back exactly.
 */
export const exportProductRows = spacetime.procedure({ table: t.string(), offset: t.u32() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (!input.table) return JSON.stringify({ tables: PRODUCT_TABLES })
    const rows: string[] = []
    let characters = 0
    let position = 0
    for (const row of tx.db[productTable(input.table)].iter()) {
      if (position++ < input.offset) continue
      const text = copiedRowText(row)
      if (rows.length && characters + text.length > COPY_PAGE_CHARACTERS)
        return `{"rows":[${rows.join(',')}],"next":${input.offset + rows.length}}`
      rows.push(text)
      characters += text.length
    }
    return `{"rows":[${rows.join(',')}],"next":null}`
  }),
)

/**
 * Stores copied rows in a product table, emptying it first when `replace` is set. Only a database whose auth issuer is
 * on this machine takes them, so no deployed database can be overwritten through its operator. A column the copy's
 * older schema lacked takes its declared default, as the migration that added it would have given it, and
 * auto-incremented columns are numbered afresh, since a copied value would collide with the next one the sequence hands out.
 */
export const importProductRows = spacetime.procedure({ table: t.string(), rows: t.string(), replace: t.bool() }, t.u32(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (!isLocalIssuer(auth(tx).issuer)) throw new SenderError('Only a local development database takes copied rows')
    const name = productTable(input.table)
    const parsed = copyPage.safeParse(copiedRows(input.rows))
    if (!parsed.success) throw new SenderError('Invalid copied rows')
    const columns = Object.entries(
      productTables[name].rowType.row as Record<string, { columnMetadata: { isAutoIncrement?: boolean; defaultValue?: unknown } }>,
    )
    const defaults = Object.fromEntries(
      columns.flatMap(([column, { columnMetadata }]) => ('defaultValue' in columnMetadata ? [[column, columnMetadata.defaultValue]] : [])),
    )
    const renumbered = Object.fromEntries(
      columns.flatMap(([column, { columnMetadata }]) => (columnMetadata.isAutoIncrement ? [[column, 0n]] : [])),
    )
    // Each table is typed by its own row; the copy carries rows this module's schema wrote, so they insert as read.
    const target = tx.db[name] as unknown as { clear(): void; insert(row: object): unknown }
    if (input.replace) target.clear()
    for (const row of parsed.data) target.insert({ ...defaults, ...row, ...renumbered })
    return parsed.data.length
  }),
)

/**
 * Whether the owner answered an event's sharing prompt for this roster before answers moved onto the roster. Either
 * answer counts: a list published there and since made private again was taken back on purpose.
 */
function answeredInSealedEvent(tx: Context, roster: StoredRoster) {
  for (const answer of tx.db.sealedEventRosterSharing.userId.filter(roster.userId))
    if (tx.db.sealedEventEntries.key.find(answer.key)?.rosterId === roster.id) return true
  return false
}

export const migrateProductData = spacetime.procedure({ table: t.string(), keys: t.array(t.string()) }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const { table: entity, keys } = z
      .object({ table: z.enum(['rosters', 'collection', 'ability_reminders']), keys: z.array(z.string().min(1).max(512)).max(20) })
      .parse(input)
    let changed = 0
    for (const key of keys) {
      if (entity === 'rosters') {
        const row = tx.db.rosters.id.find(key)
        if (!row) continue
        const stored = migrateStoredRoster(row)
        const migrated = {
          ...stored,
          prep: adoptRosterReminders(tx, row.userId, stored.prep, row.updatedAt, 'migrate'),
          sharingDeclined: row.sharingDeclined || answeredInSealedEvent(tx, row) || undefined,
        }
        if (productJson(migrated) === productJson(row)) continue
        tx.db.rosters.id.update(migrated)
        touchProduct(tx, row.userId, 'rosters')
        changed++
      } else if (entity === 'ability_reminders') {
        if (migrateAbilityReminder(tx, key)) changed++
      } else {
        const row = tx.db.collection.key.find(key)
        if (!row || !migrateCollectionHeart(tx, row)) continue
        touchProduct(tx, row.userId, 'collection', 'favourites')
        changed++
      }
    }
    return productJson({ changed })
  }),
)

/**
 * Keeps on an army fielded on a retiring rules version what its battle reads of that version, before its catalogue
 * goes. Only `freezeBattleRules.ts` sends it, once per army, and an army already frozen keeps what it has.
 */
export const freezeArmyRules = spacetime.procedure(
  { battleId: t.string(), seq: t.u32(), frozenRules: t.string() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      const row = tx.db.commands.key.find(JSON.stringify([input.battleId, input.seq]))
      if (!row) throw new SenderError('No such battle command')
      const body = JSON.parse(row.body) as { kind?: unknown; roster?: { frozenRules?: unknown } }
      if (body.kind !== 'attach-roster' || !body.roster) throw new SenderError('Only a fielded army is frozen')
      if (body.roster.frozenRules) return productJson({ changed: false })
      const frozenRules = decodePayload(frozenArmyRulesSchema, input.frozenRules, 'Invalid frozen rules')
      const frozen = { ...body, roster: { ...body.roster, frozenRules } }
      // A stored command the schema refuses drops out of its battle's log, so one that would is never written.
      if (!commandSchema.safeParse(frozen).success) throw new SenderError('Frozen army does not fit its battle')
      tx.db.commands.key.update({ ...row, body: JSON.stringify(frozen) })
      touchBattleSeats(tx, input.battleId)
      touchBattle(tx, input.battleId)
      return productJson({ changed: true })
    }),
)

const rosterInput = z
  .object({
    id: idInput,
    userId: idInput,
    name: z.string().max(80),
    automaticName: z
      .unknown()
      .optional()
      .transform((value) => value === true),
    catalogueId: idInput,
    detachmentId: z.string().max(1_000).nullable(),
    disposition: z.string().max(MAX_ID_LENGTH).nullable(),
    limit: z.number().int().min(0).max(10_000),
    pointsBudget: z.number().nullish(),
    picks: z.string().max(1_000_000),
    prep: z.string().max(100_000).nullable(),
    tags: z.string().max(10_000),
    waivedRules: z.string().max(10_000),
    optionalRules: z.string().max(10_000),
    borrowedDetachmentId: z.string().max(MAX_ID_LENGTH).nullable(),
    baseRosterId: z
      .string()
      .max(MAX_ID_LENGTH)
      .nullish()
      .transform((value) => value ?? null),
    copiedFromRosterId: z
      .string()
      .max(MAX_ID_LENGTH)
      .nullish()
      .transform((value) => value ?? null),
    visibility: z.enum(ROSTER_VISIBILITIES),
    source: z.enum(ROSTER_SOURCES),
    // Sent by servers that start a choice on its printed default; a save from an older one keeps its units' cheapest.
    printedDefaults: z.literal(true).optional(),
    now: z.number().int().nonnegative(),
  })
  .refine(({ limit, pointsBudget }) => !pointsBudgetError(limit, pointsBudget))

function parseRoster(payload: string) {
  const row = decodePayload(rosterInput, payload, 'Invalid roster')
  return migrateStoredRoster({
    ...row,
    /** Undefined when the client predates custom budgets, so its save keeps the stored one. */
    pointsBudget: row.pointsBudget === undefined ? undefined : customPointsBudget(row.limit, row.pointsBudget),
  })
}

export const rosterById = spacetime.procedure({ id: t.string() }, t.string(), (ctx, { id }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(id)) throw new SenderError('Invalid roster ID')
    return productJson(tx.db.rosters.id.find(id))
  }),
)

export const rostersByUser = spacetime.procedure(
  { userId: t.string(), publicOnly: t.bool(), limit: t.u32() },
  t.string(),
  (ctx, { userId, publicOnly, limit }) =>
    operatorTx(ctx, (tx) => {
      if (!validId(userId) || limit < 1 || limit > 1_000) throw new SenderError('Invalid roster query')
      const rows = Array.from(tx.db.rosters.userId.filter(userId))
        .filter((row) => !publicOnly || row.visibility === 'public')
        .sort((left, right) => (right.createdAt > left.createdAt ? 1 : right.createdAt < left.createdAt ? -1 : 0))
      if (!publicOnly && rows.length > limit) throw new SenderError('Roster list exceeds the supported limit')
      return productJson(rows.slice(0, limit))
    }),
)

export const discoverRosters = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    if (payload.length > 200_000) throw new SenderError('Invalid roster discovery')
    const query = decodePayload(rosterDiscoveryQuerySchema, payload, 'Invalid roster discovery')
    const { audience, viewerId } = query
    if (audience === 'friends' && !viewerId) throw new SenderError('Invalid roster discovery')
    const rows = function* () {
      for (const row of tx.db.rosters.visibility.filter('public'))
        yield { ...row, createdAt: safeNumber(row.createdAt), updatedAt: safeNumber(row.updatedAt) }
    }
    return productJson(discoveryPage(rows(), query, audience === 'friends' ? acceptedFriendIds(tx, viewerId!) : undefined))
  }),
)

function rosterSummary(row: StoredRoster) {
  const picks = JSON.parse(row.picks) as { attachedTo?: number }[]
  return {
    id: row.id,
    name: row.name,
    automaticName: row.automaticName,
    catalogueId: row.catalogueId,
    detachmentId: row.detachmentId,
    disposition: row.disposition,
    limit: row.limit,
    pointsBudget: row.pointsBudget,
    waivedRules: row.waivedRules,
    optionalRules: row.optionalRules,
    borrowedDetachmentId: row.borrowedDetachmentId,
    baseRosterId: row.baseRosterId,
    locked: row.locked,
    archived: row.archived,
    sharingDeclined: row.sharingDeclined,
    visibility: row.visibility,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    unitCount: listUnitCount(picks),
  }
}

export const rosterSummariesByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid roster query')
    const rows = Array.from(tx.db.rosters.userId.filter(userId))
    if (rows.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
    rows.sort((left, right) => (right.createdAt > left.createdAt ? 1 : right.createdAt < left.createdAt ? -1 : 0))
    return productJson(rows.map(rosterSummary))
  }),
)

export const rosterGroupByUser = spacetime.procedure(
  { userId: t.string(), baseRosterId: t.string() },
  t.string(),
  (ctx, { userId, baseRosterId }) =>
    operatorTx(ctx, (tx) => {
      if (!validId(userId) || !validId(baseRosterId)) throw new SenderError('Invalid roster query')
      const rows = Array.from(tx.db.rosters.userId.filter(userId))
      if (rows.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
      return productJson(
        orderVariantGroup(
          rows.filter((row) => (row.baseRosterId ?? row.id) === baseRosterId),
          baseRosterId,
        ).map(({ id, name, automaticName }) => ({ id, name, automaticName })),
      )
    }),
)

export const rostersByIds = spacetime.procedure({ userId: t.string(), ids: t.array(t.string()) }, t.string(), (ctx, { userId, ids }) =>
  operatorTx(ctx, (tx) => {
    if (
      !validId(userId) ||
      !ids.length ||
      ids.length > ROSTER_LIBRARY_BATCH_SIZE ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !validId(id))
    )
      throw new SenderError('Invalid roster query')
    return productJson(
      ids.flatMap((id) => {
        const row = tx.db.rosters.id.find(id)
        return row?.userId === userId ? [row] : []
      }),
    )
  }),
)

export const homeRostersByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid roster query')
    const rows: NonNullable<ReturnType<typeof tx.db.rosters.id.find>>[] = []
    let scanned = 0
    let count = 0
    const compare = (left: (typeof rows)[number], right: (typeof rows)[number]) => {
      if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt ? -1 : 1
      return left.name.localeCompare(right.name) || left.id.localeCompare(right.id)
    }
    for (const row of tx.db.rosters.userId.filter(userId)) {
      if (++scanned > 1_000) throw new SenderError('Roster list exceeds the supported limit')
      if (row.archived) continue
      count++
      rows.push(row)
      rows.sort(compare)
      if (rows.length > 5) rows.pop()
    }
    return productJson({ count, rows })
  }),
)

type StoredRoster = NonNullable<ReturnType<Context['db']['rosters']['id']['find']>>

function ownedRoster(ctx: Context, id: string, userId: string) {
  const roster = ctx.db.rosters.id.find(id)
  return roster?.userId === userId ? roster : null
}

/** Always past the stored version, so every device sees an edit even when clocks disagree. */
function nextVersion(current: StoredRoster | null, now: bigint) {
  return current && current.updatedAt >= now ? current.updatedAt + 1n : now
}

function deleteRosterRow(ctx: Context, roster: StoredRoster) {
  endLoans(ctx, roster.id)
  ctx.db.rosterPointsMarks.rosterId.delete(roster.id)
  ctx.db.rosterConversions.rosterId.delete(roster.id)
  ctx.db.rosters.id.delete(roster.id)
  touchProduct(ctx, roster.userId, 'rosters', 'onboarding')
  if (roster.visibility !== 'private') touchPublic(ctx, 'rosters')
  touchAdmin(ctx)
}

function updateOwnedRoster(
  ctx: Context,
  id: string,
  userId: string,
  now: bigint,
  patch: Partial<Pick<StoredRoster, 'visibility' | 'locked' | 'archived'>>,
) {
  const current = ownedRoster(ctx, id, userId)
  if (!current) return false
  const next = { ...current, ...patch, updatedAt: nextVersion(current, now) }
  ctx.db.rosters.id.update(next)
  touchProduct(ctx, userId, 'rosters')
  if (current.visibility !== 'private' || next.visibility !== 'private') touchPublic(ctx, 'rosters')
  return true
}

/** A save that does not state a budget keeps the stored one where its battle size still allows it. */
function savedPointsBudget(current: StoredRoster | null, input: ReturnType<typeof parseRoster>) {
  if (input.pointsBudget !== undefined) return input.pointsBudget
  const stored = current?.pointsBudget ?? null
  return pointsBudgetError(input.limit, stored) ? null : customPointsBudget(input.limit, stored)
}

function lockedEdit(current: StoredRoster | null, input: ReturnType<typeof parseRoster>) {
  return current?.locked
    ? lockedRosterRefusal(
        { ...storedRosterContent(migrateStoredRoster(current)), locked: current.locked },
        storedRosterContent({ ...input, pointsBudget: savedPointsBudget(current, input) }),
      )
    : null
}

/**
 * The group a new variant joins, so variants of variants stay one flat group. A group outlives
 * its deleted base, so a device may still name it by the id its remaining members store.
 */
function variantGroupOf(tx: Context, userId: string, baseRosterId: string) {
  const base = tx.db.rosters.id.find(baseRosterId)
  if (base) return base.userId === userId ? (base.baseRosterId ?? base.id) : null
  return Array.from(tx.db.rosters.userId.filter(userId)).some((row) => row.baseRosterId === baseRosterId) ? baseRosterId : null
}

function saveRosterIn(tx: Context, input: ReturnType<typeof parseRoster>) {
  const current = tx.db.rosters.id.find(input.id)
  if (current?.userId !== undefined && current.userId !== input.userId) return 'forbidden'
  if (lockedEdit(current, input)) return 'locked'
  const now = BigInt(input.now)
  const fields = {
    name: input.name,
    automaticName: input.automaticName,
    catalogueId: input.catalogueId,
    detachmentId: input.detachmentId ?? undefined,
    disposition: input.disposition ?? undefined,
    limit: input.limit,
    pointsBudget: savedPointsBudget(current, input) ?? undefined,
    picks: input.picks,
    prep: adoptRosterReminders(tx, input.userId, input.prep, now, 'save') ?? undefined,
    tags: input.tags,
    waivedRules: input.waivedRules,
    optionalRules: input.optionalRules,
    borrowedDetachmentId: input.borrowedDetachmentId ?? undefined,
    visibility: input.visibility,
    source: input.source,
    printedDefaults: input.printedDefaults,
    updatedAt: nextVersion(current, now),
  }
  if (current) {
    tx.db.rosters.id.update({ ...current, ...fields })
    touchProduct(tx, input.userId, 'rosters', 'onboarding')
    touchBorrowers(tx, input.id)
    if (current.visibility !== 'private' || input.visibility !== 'private') touchPublic(tx, 'rosters')
    return 'updated'
  }
  const baseRosterId = input.baseRosterId ? variantGroupOf(tx, input.userId, input.baseRosterId) : undefined
  if (baseRosterId === null) return 'forbidden'
  tx.db.rosters.insert({
    id: input.id,
    userId: input.userId,
    createdAt: BigInt(input.now),
    baseRosterId,
    // Where a copy came from, recorded once; readers resolve it through their own access.
    copiedFromRosterId: input.copiedFromRosterId ?? undefined,
    locked: false,
    archived: false,
    sharingDeclined: undefined,
    ...fields,
  })
  touchProduct(tx, input.userId, 'rosters', 'onboarding')
  if (input.visibility !== 'private') touchPublic(tx, 'rosters')
  touchAdmin(tx)
  return 'inserted'
}

export const saveRoster = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) => {
  if (payload.length > 1_200_000) throw new SenderError('Roster is too large')
  const input = parseRoster(payload)
  return operatorTx(ctx, (tx) => {
    return saveRosterIn(tx, input)
  })
})

export const syncRoster = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) => {
  if (payload.length > 1_250_000) throw new SenderError('Roster is too large')
  const parsed = decodePayload(
    z.object({
      row: z.string().max(1_200_000),
      operationId: z.uuid(),
      fingerprint: z.string().length(64),
      expectedVersion: z.number().int().nonnegative().nullable(),
      deleted: z.boolean(),
    }),
    payload,
    'Invalid roster',
  )
  const input = parseRoster(parsed.row)
  return operatorTx(ctx, (tx) => {
    const current = tx.db.rosters.id.find(input.id)
    const receipt = tx.db.rosterSync.id.find(input.id)
    if ((current && current.userId !== input.userId) || (receipt && receipt.userId !== input.userId))
      return productJson({ outcome: 'refused', cause: 'not-owned', message: 'You do not own this roster.' })
    if (receipt?.operationId === parsed.operationId) {
      if (receipt.fingerprint !== parsed.fingerprint) throw new SenderError('Operation ID reused for a different edit')
      return productJson({ outcome: 'applied', version: safeNumber(receipt.version), deleted: receipt.deleted, lifecycle: null })
    }
    const refusal = parsed.deleted ? null : lockedEdit(current, input)
    if (refusal) return productJson({ outcome: 'refused', cause: 'locked', message: refusal })
    if ((current ? safeNumber(current.updatedAt) : null) !== parsed.expectedVersion || (!current && receipt))
      return productJson(
        current
          ? {
              outcome: 'conflict',
              cause: parsed.expectedVersion === null ? 'exists' : 'stale',
              message: 'This roster changed on another device.',
            }
          : { outcome: 'conflict', cause: 'deleted', message: 'This roster was deleted on another device.' },
      )
    let lifecycle: 'created' | 'deleted' | null = null
    if (parsed.deleted) {
      if (current) {
        deleteRosterRow(tx, current)
        lifecycle = 'deleted'
      }
    } else {
      const saved = saveRosterIn(tx, input)
      if (saved === 'forbidden') return productJson({ outcome: 'refused', cause: 'not-owned', message: 'You do not own this roster.' })
      if (saved === 'inserted') lifecycle = 'created'
    }
    const version = parsed.deleted ? BigInt(input.now) : tx.db.rosters.id.find(input.id)!.updatedAt
    const next = {
      id: input.id,
      userId: input.userId,
      operationId: parsed.operationId,
      fingerprint: parsed.fingerprint,
      version,
      deleted: parsed.deleted,
    }
    if (receipt) tx.db.rosterSync.id.update(next)
    else tx.db.rosterSync.insert(next)
    return productJson({ outcome: 'applied', version: safeNumber(version), deleted: parsed.deleted, lifecycle })
  })
})

export const setRosterVisibility = spacetime.procedure(
  { id: t.string(), userId: t.string(), visibility: t.string(), now: t.u64() },
  t.bool(),
  (ctx, { id, userId, visibility, now }) =>
    operatorTx(ctx, (tx) => {
      if (!(ROSTER_VISIBILITIES as readonly string[]).includes(visibility)) throw new SenderError('Invalid roster visibility')
      return updateOwnedRoster(tx, id, userId, now, { visibility })
    }),
)

export const setRosterLocked = spacetime.procedure(
  { id: t.string(), userId: t.string(), locked: t.bool(), now: t.u64() },
  t.bool(),
  (ctx, { id, userId, locked, now }) => operatorTx(ctx, (tx) => updateOwnedRoster(tx, id, userId, now, { locked })),
)

export const setRosterArchived = spacetime.procedure(
  { id: t.string(), userId: t.string(), archived: t.bool(), now: t.u64() },
  t.bool(),
  (ctx, { id, userId, archived, now }) => operatorTx(ctx, (tx) => updateOwnedRoster(tx, id, userId, now, { archived })),
)

/** Records the owner's No thanks to making a roster public; it is not an edit, so the roster keeps its version. */
export const declineRosterSharing = spacetime.procedure({ id: t.string(), userId: t.string() }, t.bool(), (ctx, { id, userId }) =>
  operatorTx(ctx, (tx) => {
    const current = ownedRoster(tx, id, userId)
    if (!current) return false
    if (!current.sharingDeclined) {
      tx.db.rosters.id.update({ ...current, sharingDeclined: true })
      touchProduct(tx, userId, 'rosters')
    }
    return true
  }),
)

/**
 * Stores the frozen translations the server serves a roster saved before them as its picks' own `vs`, before a write
 * moves its version past them: the same loadout, so not an edit, and the roster keeps its version and its lock. Nothing
 * changes when the roster moved on since the server read it, a migration's rewrite of its picks included, which keeps
 * the version.
 */
export const keepRosterTranslations = spacetime.procedure(
  { id: t.string(), userId: t.string(), picks: t.string(), read: t.string(), updatedAt: t.u64() },
  t.bool(),
  (ctx, { id, userId, picks, read, updatedAt }) =>
    operatorTx(ctx, (tx) => {
      if (picks.length > 1_000_000) throw new SenderError('Roster is too large')
      const current = ownedRoster(tx, id, userId)
      if (!current || current.updatedAt !== updatedAt || current.picks !== read) return false
      tx.db.rosters.id.update({ ...current, picks })
      touchProduct(tx, userId, 'rosters')
      return true
    }),
)

/**
 * Takes a roster out of its variant group so it stands on its own. A base that leaves hands the group to its oldest
 * remaining member, which every other variant then points at, since the group is keyed by the base's id.
 */
export const splitRosterVariant = spacetime.procedure(
  { id: t.string(), userId: t.string(), now: t.u64() },
  t.bool(),
  (ctx, { id, userId, now }) =>
    operatorTx(ctx, (tx) => {
      const roster = ownedRoster(tx, id, userId)
      if (!roster) return false
      const group = roster.baseRosterId ?? roster.id
      const others = orderVariantGroup(
        Array.from(tx.db.rosters.userId.filter(userId)).filter((row) => row.id !== id && (row.baseRosterId ?? row.id) === group),
        group,
      )
      if (!others.length) return true
      const moved = roster.baseRosterId ? [] : others.map((row, at) => ({ ...row, baseRosterId: at ? others[0]!.id : undefined }))
      for (const row of [...moved, { ...roster, baseRosterId: undefined }])
        tx.db.rosters.id.update({ ...row, updatedAt: nextVersion(tx.db.rosters.id.find(row.id) ?? null, now) })
      keepVariantsFiled(tx, userId, group, roster.baseRosterId ? [id] : [others[0]!.id], now)
      touchProduct(tx, userId, 'rosters')
      if ([roster, ...others].some((row) => row.visibility !== 'private')) touchPublic(tx, 'rosters')
      return true
    }),
)

/**
 * Applies one library action to every roster in the batch, or to none when one is not the player's. Each roster goes
 * through the same write as its single action; the answer is each roster's new version.
 */
export const changeRosters = spacetime.procedure(
  { ids: t.array(t.string()), userId: t.string(), action: t.string(), now: t.u64() },
  t.string(),
  (ctx, { ids, userId, action, now }) =>
    operatorTx(ctx, (tx) => {
      const known = ROSTER_BATCH_ACTIONS.find((candidate) => candidate === action)
      if (!known || !ids.length || ids.length > ROSTER_BATCH_MAX || new Set(ids).size !== ids.length || !ids.every(validId))
        throw new SenderError('Invalid roster batch')
      const rosters = ids.flatMap((id) => ownedRoster(tx, id, userId) ?? [])
      if (rosters.length !== ids.length) return productJson(null)
      return productJson(
        rosters.map((roster) => {
          if (known === 'delete') {
            deleteRosterRow(tx, roster)
            return { id: roster.id, updatedAt: nextVersion(roster, now) }
          }
          updateOwnedRoster(tx, roster.id, userId, now, ROSTER_BATCH_CHANGES[known])
          return { id: roster.id, updatedAt: tx.db.rosters.id.find(roster.id)!.updatedAt }
        }),
      )
    }),
)

export const deleteRoster = spacetime.reducer({ id: t.string(), userId: t.string() }, (ctx, { id, userId }) => {
  requireOperator(ctx)
  const current = ownedRoster(ctx, id, userId)
  if (current) deleteRosterRow(ctx, current)
})

export const lendRoster = spacetime.procedure(
  { rosterId: t.string(), ownerId: t.string(), borrowerId: t.string(), now: t.u64() },
  t.string(),
  (ctx, { rosterId, ownerId, borrowerId, now }) =>
    operatorTx(ctx, (tx) => {
      if (!ownedRoster(tx, rosterId, ownerId)) return 'forbidden'
      if (!validId(borrowerId) || borrowerId === ownerId) return 'not-friends'
      if (friendshipBetween(tx, ownerId, borrowerId)?.acceptedAt === undefined) return 'not-friends'
      const key = JSON.stringify([rosterId, borrowerId])
      if (tx.db.rosterLoans.key.find(key)) return 'lent'
      if (Array.from(tx.db.rosterLoans.rosterId.filter(rosterId)).length >= ROSTER_LOANS_PER_ROSTER) return 'too-many'
      tx.db.rosterLoans.insert({ key, rosterId, ownerId, borrowerId, lentAt: now })
      touchProduct(tx, ownerId, 'rosters')
      touchProduct(tx, borrowerId, 'rosters')
      return 'lent'
    }),
)

/** The owner revokes a loan, or the borrower hands it back. */
export const endRosterLoan = spacetime.procedure(
  { rosterId: t.string(), userId: t.string(), borrowerId: t.string() },
  t.bool(),
  (ctx, { rosterId, userId, borrowerId }) =>
    operatorTx(ctx, (tx) => {
      const loan = tx.db.rosterLoans.key.find(JSON.stringify([rosterId, borrowerId]))
      if (!loan || (userId !== loan.ownerId && userId !== loan.borrowerId)) return false
      endLoan(tx, loan)
      return true
    }),
)

export const rosterLoansByRoster = spacetime.procedure({ rosterId: t.string(), ownerId: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (!ownedRoster(tx, input.rosterId, input.ownerId)) return productJson([])
    return productJson(
      Array.from(tx.db.rosterLoans.rosterId.filter(input.rosterId))
        .filter((loan) => activeLoan(tx, loan.rosterId, loan.borrowerId))
        .map((loan) => ({ borrowerId: loan.borrowerId, lentAt: safeNumber(loan.lentAt) })),
    )
  }),
)

/** A roster its owner may field, or a friend may field through an active loan. */
export const usableRoster = spacetime.procedure({ id: t.string(), userId: t.string() }, t.string(), (ctx, { id, userId }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.rosters.id.find(id)
    if (!row || !userId) return productJson(null)
    if (row.userId === userId) return productJson({ roster: row, lentBy: null })
    return productJson(activeLoan(tx, id, userId) ? { roster: row, lentBy: row.userId } : null)
  }),
)

export const rostersLentTo = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid roster query')
    const loans = Array.from(tx.db.rosterLoans.borrowerId.filter(userId))
    if (loans.length > 1_000) throw new SenderError('Roster list exceeds the supported limit')
    return productJson(
      loans
        .filter((loan) => activeLoan(tx, loan.rosterId, userId))
        .flatMap((loan) => {
          const row = tx.db.rosters.id.find(loan.rosterId)
          return row ? [{ ...rosterSummary(row), ownerId: row.userId, lentAt: safeNumber(loan.lentAt), picks: row.picks }] : []
        })
        .sort((left, right) => right.lentAt - left.lentAt || left.id.localeCompare(right.id)),
    )
  }),
)

export const collectionByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    moveHeartsToFavourites(tx, userId)
    return productJson(
      Array.from(tx.db.collection.userId.filter(userId)).map(({ key, userId: ownerId, entryId, at, models, built, painted, countsAs }) => ({
        userId: ownerId,
        entryId,
        at,
        models,
        built: built ?? 0,
        painted: painted ?? 0,
        countsAs: countsAs ?? [],
        ...collectionPhotoField(tx, { key, entryId }),
      })),
    )
  }),
)

export const collectionWishesByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(collectionWishes(tx, userId))
  }),
)

function collectionWishes(ctx: Context, userId: string) {
  return Array.from(ctx.db.collectionWishes.userId.filter(userId)).map(({ entryId, wanted }) => ({ entryId, wanted }))
}

export const collectionProfile = spacetime.procedure(
  { userId: t.string(), viewerId: t.option(t.string()) },
  t.string(),
  (ctx, { userId, viewerId }) =>
    operatorTx(ctx, (tx) => {
      moveHeartsToFavourites(tx, userId)
      const entries = []
      for (const row of tx.db.collection.userId.filter(userId)) {
        if (entries.length >= MAX_COLLECTION_DATASHEETS) throw new SenderError('Collection exceeds the supported limit')
        entries.push({
          entryId: row.entryId,
          models: row.models,
          built: row.built ?? 0,
          painted: row.painted ?? 0,
          ...collectionPhotoField(tx, row, viewerId === userId),
        })
      }
      return productJson({ entries, wishes: collectionWishes(tx, userId) })
    }),
)

function touchCollection(ctx: Context, userId: string) {
  touchProduct(ctx, userId, 'collection')
  touchPublic(ctx, 'collection')
}

export const addToCollection = spacetime.reducer({ userId: t.string(), entryId: t.string(), at: t.u64() }, (ctx, input) => {
  requireOperator(ctx)
  addToCollectionIn(ctx, [input.userId, input.entryId, input.at])
})

export const removeFromCollection = spacetime.reducer({ userId: t.string(), entryId: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  removeFromCollectionIn(ctx, [input.userId, input.entryId])
})

export const setCollectionModels = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), models: t.u32(), at: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    setCollectionModelsIn(ctx, [input.userId, input.entryId, input.models, input.at])
  },
)

export const setCollectionProgress = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), built: t.u32(), painted: t.u32() },
  (ctx, input) => {
    requireOperator(ctx)
    setCollectionProgressIn(ctx, [input.userId, input.entryId, input.built, input.painted])
  },
)

export const setCollectionCountsAs = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), countsAs: t.array(t.string()) },
  (ctx, input) => {
    requireOperator(ctx)
    setCollectionCountsAsIn(ctx, [input.userId, input.entryId, input.countsAs])
  },
)

export const setCollectionWanted = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), wanted: t.u32(), at: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    setCollectionWantedIn(ctx, [input.userId, input.entryId, input.wanted, input.at])
  },
)

const countsAsId = z.string().min(1).max(64)
const importedCollectionRow = z.object({
  entryId: countsAsId,
  models: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  built: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  painted: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  wanted: z.number().int().min(0).max(MAX_COLLECTION_MODELS),
  countsAs: z.array(countsAsId).max(MAX_COUNTS_AS).optional(),
})

/** Adds what each row lists; saved counts change only when `replace` is set, and nothing is removed. */
export const importCollection = spacetime.procedure(
  { userId: t.string(), rows: t.string(), replace: t.bool(), at: t.u64() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (!validId(input.userId)) throw new SenderError('Invalid user ID')
      const rows = decodePayload(z.array(importedCollectionRow).max(MAX_COLLECTION_DATASHEETS), input.rows, 'Invalid collection import')
      if (new Set(rows.map((row) => row.entryId)).size !== rows.length) throw new SenderError('Each datasheet can appear once')
      moveHeartsToFavourites(tx, input.userId)
      let owned = Array.from(tx.db.collection.userId.filter(input.userId)).length
      const result = { added: 0, replaced: 0, kept: 0 }
      for (const row of rows) {
        const key = JSON.stringify([input.userId, row.entryId])
        if (row.models) {
          const current = tx.db.collection.key.find(key)
          const progress = boundedProgress(row.models, row)
          const links = countsAsList(row.entryId, row.countsAs ?? [])
          const countsAs = links.length ? links : undefined
          if (!current) {
            if (++owned > MAX_COLLECTION_DATASHEETS)
              throw new SenderError(`A collection holds up to ${MAX_COLLECTION_DATASHEETS} datasheets`)
            tx.db.collection.insert({
              key,
              userId: input.userId,
              entryId: row.entryId,
              at: input.at,
              models: row.models,
              ...progress,
              countsAs,
            })
            result.added++
          } else {
            const relinked = links.length > 0 && JSON.stringify(links) !== JSON.stringify(current.countsAs ?? [])
            if (
              current.models !== row.models ||
              (current.built ?? 0) !== progress.built ||
              (current.painted ?? 0) !== progress.painted ||
              (relinked && current.countsAs?.length)
            ) {
              if (input.replace) {
                tx.db.collection.key.update({ ...current, models: row.models, ...progress, countsAs: countsAs ?? current.countsAs })
                result.replaced++
              } else result.kept++
            } else if (relinked) {
              tx.db.collection.key.update({ ...current, countsAs })
              result.added++
            }
          }
        }
        if (row.wanted) {
          const current = tx.db.collectionWishes.key.find(key)
          if (!current) {
            tx.db.collectionWishes.insert({ key, userId: input.userId, entryId: row.entryId, wanted: row.wanted, at: input.at })
            result.added++
          } else if (current.wanted !== row.wanted) {
            if (input.replace) {
              tx.db.collectionWishes.key.update({ ...current, wanted: row.wanted })
              result.replaced++
            } else result.kept++
          }
        }
      }
      if (result.added || result.replaced) touchCollection(tx, input.userId)
      return productJson(result)
    }),
)

export const setCollectionPhoto = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), photoId: t.string(), at: t.u64() },
  (ctx, input) => addCollectionPhoto(ctx, { ...input, shows: input.entryId }),
)

/** A photo kept with one collection row but filed under a datasheet its models also count as, so that datasheet's gallery shows it. */
export const setCollectionPhotoAs = spacetime.reducer(
  { userId: t.string(), entryId: t.string(), shows: t.string(), photoId: t.string(), at: t.u64() },
  (ctx, input) => addCollectionPhoto(ctx, input),
)

function addCollectionPhoto(ctx: Context, input: { userId: string; entryId: string; shows: string; photoId: string; at: bigint }) {
  requireOperator(ctx)
  const { userId, entryId, shows, photoId } = z
    .object({ userId: idInput, entryId: z.string().min(1).max(2_000_000), shows: z.string().min(1).max(64), photoId: z.uuid() })
    .parse(input)
  const key = JSON.stringify([userId, entryId])
  if (shows !== entryId && !ctx.db.collection.key.find(key)?.countsAs?.includes(shows))
    throw new SenderError('Choose a datasheet these models can also be')
  addToCollectionIn(ctx, [userId, entryId, input.at])
  if (Array.from(ctx.db.collectionPhotos.row.filter(key)).length >= MAX_DATASHEET_PHOTOS)
    throw new SenderError(`You can add up to ${MAX_DATASHEET_PHOTOS} photos of a datasheet`)
  ctx.db.collectionPhotos.insert({ photoId, key, userId, entryId: shows, at: input.at, likes: 0, review: undefined })
  touchCollection(ctx, userId)
  touchAdmin(ctx)
}

/** The owner's removal of one of their photos; another player's photo is left alone. */
export const removeCollectionPhoto = spacetime.reducer({ userId: t.string(), photoId: t.string() }, (ctx, { userId, photoId }) => {
  requireOperator(ctx)
  const photo = ctx.db.collectionPhotos.photoId.find(photoId)
  if (photo?.userId !== userId) return
  dropCollectionPhoto(ctx, photo)
  touchCollection(ctx, userId)
})

/** The photo's owner while it may be shown to `viewerId`. */
export const collectionPhoto = spacetime.procedure(
  { photoId: t.string(), viewerId: t.option(t.string()) },
  t.string(),
  (ctx, { photoId, viewerId }) =>
    operatorTx(ctx, (tx) => {
      const row = tx.db.collectionPhotos.photoId.find(photoId)
      return productJson(row && photoShown(row, viewerId) ? { userId: row.userId, entryId: row.entryId } : null)
    }),
)

/** The photo's owner whatever its visibility, for an administrator reviewing it. */
export const collectionPhotoForAdmin = spacetime.procedure({ photoId: t.string() }, t.string(), (ctx, { photoId }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.collectionPhotos.photoId.find(photoId)
    return productJson(row ? { userId: row.userId, entryId: row.entryId } : null)
  }),
)

/** Always shown to its owner; to anyone else while no report holds it. */
function photoShown(row: { userId: string; review?: string }, viewerId: string | undefined) {
  return row.userId === viewerId || row.review !== 'held'
}

/** The photos of a datasheet its viewer may see, in gallery order. */
export const datasheetPhotos = spacetime.procedure(
  { entryId: t.string(), viewerId: t.option(t.string()), limit: t.u32() },
  t.string(),
  (ctx, { entryId, viewerId, limit }) =>
    operatorTx(ctx, (tx) => {
      const visible = Array.from(tx.db.collectionPhotos.entryId.filter(entryId)).filter((row) => photoShown(row, viewerId))
      return productJson(
        rankCollectionPhotos(visible.map((row) => ({ ...row, likes: row.likes ?? 0 })))
          .slice(0, Math.min(limit, 100))
          .map(({ photoId, userId, at, likes }) => ({
            photoId,
            userId,
            at,
            likes,
            liked: viewerId !== undefined && Boolean(tx.db.collectionPhotoLikes.key.find(JSON.stringify([photoId, viewerId]))),
          })),
      )
    }),
)

/** A reader's like of a photo they may see; liking twice, or taking back a like never given, changes nothing. */
export const setCollectionPhotoLike = spacetime.reducer(
  { userId: t.string(), photoId: t.string(), liked: t.bool(), at: t.u64() },
  (ctx, { userId, photoId, liked, at }) => {
    requireOperator(ctx)
    const photo = ctx.db.collectionPhotos.photoId.find(photoId)
    if (!photo || !photoShown(photo, userId)) throw new SenderError('That photo is no longer shown')
    if (photo.userId === userId) throw new SenderError('You cannot like your own photo')
    setLike(ctx, photoId, userId, liked, at)
  },
)

/** A reader's report, which holds the photo for review; a photo an administrator kept stays shown and is flagged for another look. */
export const reportCollectionPhoto = spacetime.reducer({ userId: t.string(), photoId: t.string() }, (ctx, { userId, photoId }) => {
  requireOperator(ctx)
  const photo = ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo || !photoShown(photo, userId)) throw new SenderError('That photo is no longer shown')
  if (photo.userId === userId) throw new SenderError('You cannot report your own photo')
  if (photo.review === 'kept') {
    ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'flagged' })
    touchAdmin(ctx)
    return
  }
  if (photo.review) return
  ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'held' })
  touchCollection(ctx, photo.userId)
  touchAdmin(ctx)
})

/** An administrator's decision to show a reported photo, after which a report only flags it. */
export const keepCollectionPhoto = spacetime.reducer({ photoId: t.string() }, (ctx, { photoId }) => {
  requireOperator(ctx)
  const photo = ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo || photo.review === 'kept') return
  ctx.db.collectionPhotos.photoId.update({ ...photo, review: 'kept' })
  touchCollection(ctx, photo.userId)
  touchAdmin(ctx)
})

/** Reported photos awaiting an administrator's decision, oldest first, and whether each is still shown. */
export const heldCollectionPhotos = spacetime.procedure({ limit: t.u32() }, t.string(), (ctx, { limit }) =>
  operatorTx(ctx, (tx) => {
    const held = []
    for (const row of tx.db.collectionPhotos.iter()) if (awaitsReview(row)) held.push(row)
    return productJson(
      held
        .sort((left, right) => Number(left.at - right.at) || left.photoId.localeCompare(right.photoId))
        .slice(0, Math.min(limit, 100))
        .map(({ photoId, userId, entryId, at, review }) => ({ photoId, userId, entryId, at, shown: review === 'flagged' })),
    )
  }),
)

const adminCollectionPhotosQuery = z.strictObject({
  before: pageCursorInput,
  limit: z.number().int().min(1).max(100),
})

/** Photos awaiting no review, newest first, a page at a time for administrators, with whether others can see each and its likes. */
export const adminCollectionPhotos = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    if (payload.length > 1_000) throw new SenderError('Invalid photo list')
    const input = decodePayload(adminCollectionPhotosQuery, payload, 'Invalid photo list')
    const rows = []
    for (const row of tx.db.collectionPhotos.iter()) {
      if (awaitsReview(row)) continue
      const at = safeNumber(row.at)
      if (input.before && (at > input.before.at || (at === input.before.at && row.photoId >= input.before.id))) continue
      rows.push({ row, at })
    }
    rows.sort((left, right) => right.at - left.at || right.row.photoId.localeCompare(left.row.photoId))
    const photos = rows.slice(0, input.limit).map(({ row, at }) => ({
      photoId: row.photoId,
      userId: row.userId,
      entryId: row.entryId,
      at,
      likes: row.likes ?? 0,
      kept: row.review === 'kept',
    }))
    const last = photos.at(-1)
    return productJson({ photos, nextCursor: rows.length > input.limit && last ? { at: last.at, id: last.photoId } : null })
  }),
)

function awaitsReview(row: { review?: string }) {
  return row.review === 'held' || row.review === 'flagged'
}

function setLike(ctx: Context, photoId: string, userId: string, liked: boolean, at: bigint) {
  const key = JSON.stringify([photoId, userId])
  if (Boolean(ctx.db.collectionPhotoLikes.key.find(key)) === liked) return
  if (liked) ctx.db.collectionPhotoLikes.insert({ key, photoId, userId, at })
  else ctx.db.collectionPhotoLikes.key.delete(key)
  const photo = ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo) return
  ctx.db.collectionPhotos.photoId.update({ ...photo, likes: Math.max(0, (photo.likes ?? 0) + (liked ? 1 : -1)) })
  touchCollection(ctx, photo.userId)
  recheckAchievements(ctx, userId, true)
}

/** An administrator's removal, by the photo a reader reported. */
export const removeCollectionPhotoById = spacetime.reducer({ photoId: t.string() }, (ctx, { photoId }) => {
  requireOperator(ctx)
  const photo = ctx.db.collectionPhotos.photoId.find(photoId)
  if (!photo) return
  dropCollectionPhoto(ctx, photo)
  touchCollection(ctx, photo.userId)
})

export const collectionPhotoIds = spacetime.procedure(
  { after: t.option(t.string()), limit: t.u32() },
  t.string(),
  (ctx, { after, limit }) =>
    operatorTx(ctx, (tx) => {
      return productJson(
        Array.from(tx.db.collectionPhotos.iter(), (photo) => photo.photoId)
          .filter((photoId) => after === undefined || photoId > after)
          .sort()
          .slice(0, Math.min(limit, 100)),
      )
    }),
)

export const collectionPhotoDeletions = spacetime.procedure({ limit: t.u32() }, t.string(), (ctx, { limit }) =>
  operatorTx(ctx, (tx) => {
    const ids: string[] = []
    for (const row of tx.db.collectionPhotoDeletions.iter()) {
      if (ids.length >= Math.min(limit, 1_000)) break
      ids.push(row.photoId)
    }
    return productJson(ids)
  }),
)

export const queueCollectionPhotoDeletion = spacetime.reducer({ photoId: t.string() }, (ctx, { photoId }) => {
  requireOperator(ctx)
  z.uuid().parse(photoId)
  if (!ctx.db.collectionPhotos.photoId.find(photoId) && !ctx.db.collectionPhotoDeletions.photoId.find(photoId))
    ctx.db.collectionPhotoDeletions.insert({ photoId })
})

export const clearCollectionPhotoDeletions = spacetime.reducer({ photoIds: t.array(t.string()) }, (ctx, { photoIds }) => {
  requireOperator(ctx)
  for (const photoId of photoIds.slice(0, 1_000)) ctx.db.collectionPhotoDeletions.photoId.delete(photoId)
})

/**
 * A collection row's photos, oldest first; absent rather than empty when there are none, because `productJson` writes
 * undefined fields as null. Only the owner sees a held photo.
 */
function collectionPhotoField(ctx: Context, row: { key: string; entryId: string }, owner = true) {
  const photos = Array.from(ctx.db.collectionPhotos.row.filter(row.key))
    .filter((photo) => owner || photo.review !== 'held')
    .toSorted((left, right) => Number(left.at - right.at) || left.photoId.localeCompare(right.photoId))
  const shows = photos.filter((photo) => photo.entryId !== row.entryId).map((photo) => [photo.photoId, photo.entryId])
  return photos.length
    ? { photoIds: photos.map((photo) => photo.photoId), ...(shows.length ? { photoShows: Object.fromEntries(shows) } : {}) }
    : {}
}

/** Drops a photo and its likes, leaving its id for the web server to delete the stored object. */
function dropCollectionPhoto(ctx: Context, photo: { photoId: string }) {
  ctx.db.collectionPhotos.photoId.delete(photo.photoId)
  for (const like of Array.from(ctx.db.collectionPhotoLikes.photoId.filter(photo.photoId))) ctx.db.collectionPhotoLikes.key.delete(like.key)
  ctx.db.collectionPhotoDeletions.insert({ photoId: photo.photoId })
  touchAdmin(ctx)
}

function dropCollectionRowPhotos(ctx: Context, key: string) {
  for (const photo of Array.from(ctx.db.collectionPhotos.row.filter(key))) dropCollectionPhoto(ctx, photo)
}

export const favouriteFactionsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(
      Array.from(tx.db.favouriteFactions.userId.filter(userId)).map(({ userId: ownerId, catalogueId, at }) => ({
        userId: ownerId,
        catalogueId,
        at,
      })),
    )
  }),
)

export const favouriteDatasheetsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    moveHeartsToFavourites(tx, userId)
    return productJson(
      Array.from(tx.db.favouriteDatasheets.userId.filter(userId)).map(({ userId: ownerId, entryId, at }) => ({
        userId: ownerId,
        entryId,
        at,
      })),
    )
  }),
)

export const addFavouriteDatasheet = spacetime.reducer({ userId: t.string(), entryId: t.string(), at: t.u64() }, (ctx, input) => {
  requireOperator(ctx)
  addFavouriteDatasheetIn(ctx, [input.userId, input.entryId, input.at])
})

export const removeFavouriteDatasheet = spacetime.reducer({ userId: t.string(), entryId: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  removeFavouriteDatasheetIn(ctx, [input.userId, input.entryId])
})

export const recentMatchupsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(recentMatchupsOf(tx, userId).map(({ shared, attacker, defender, at }) => ({ shared, attacker, defender, at })))
  }),
)

export const rememberMatchup = spacetime.reducer(
  { userId: t.string(), pairing: t.string(), shared: t.string(), attacker: t.string(), defender: t.string(), at: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    rememberMatchupIn(ctx, [input.userId, input.pairing, input.shared, input.attacker, input.defender, input.at])
  },
)

export const forgetMatchup = spacetime.reducer({ userId: t.string(), pairing: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  forgetMatchupIn(ctx, [input.userId, input.pairing])
})

export const abilityRemindersByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(
      Array.from(tx.db.abilityReminders.userId.filter(userId))
        .toSorted((left, right) => left.key.localeCompare(right.key))
        .map((row) => JSON.parse(row.reminder) as unknown),
    )
  }),
)

/** `full` changes nothing; replacing an alert the player already has never counts against the limit. */
export const saveAbilityReminder = spacetime.procedure({ userId: t.string(), payload: t.string(), at: t.u64() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => saveAbilityReminderIn(tx, [input.userId, input.payload, input.at])),
)

export const deleteAbilityReminder = spacetime.reducer({ userId: t.string(), key: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  deleteAbilityReminderIn(ctx, [input.userId, input.key])
})

function saveAbilityReminderIn(tx: Context, args: unknown[]) {
  const [userId, payload, at] = z.tuple([idInput, z.string().max(20_000), timestampArg]).parse(args)
  const reminder = decodePayload(abilityReminderSchema.strict(), payload, 'Invalid reminder')
  return productJson(writeAbilityReminder(tx, userId, reminder, at) ? 'saved' : 'full')
}

function deleteAbilityReminderIn(tx: Context, args: unknown[]) {
  const [userId, key] = z.tuple([idInput, z.string().max(240)]).parse(args)
  if (tx.db.abilityReminders.key.delete(JSON.stringify([userId, key]))) touchProduct(tx, userId, 'settings')
}

function writeAbilityReminder(tx: Context, userId: string, reminder: z.infer<typeof abilityReminderSchema>, at: bigint) {
  const key = JSON.stringify([userId, reminder.key])
  const current = tx.db.abilityReminders.key.find(key)
  const row = { key, userId, reminder: JSON.stringify(reminder), updatedAt: at }
  if (current) tx.db.abilityReminders.key.update(row)
  else if (Array.from(tx.db.abilityReminders.userId.filter(userId)).length >= ABILITY_REMINDERS_MAX) return false
  else tx.db.abilityReminders.insert(row)
  touchProduct(tx, userId, 'settings')
  return true
}

/** An alert the player has since set again under its current key keeps that newer one. */
function migrateAbilityReminder(tx: Context, key: string) {
  const row = tx.db.abilityReminders.key.find(key)
  const parsed = row && abilityReminderSchema.safeParse(JSON.parse(row.reminder))
  if (!row || !parsed?.success) return false
  const reminder = currentAbilityReminder(parsed.data)
  if (reminder === parsed.data) return false
  tx.db.abilityReminders.key.delete(key)
  const current = JSON.stringify([row.userId, reminder.key])
  if (!tx.db.abilityReminders.key.find(current)) tx.db.abilityReminders.insert({ ...row, key: current, reminder: JSON.stringify(reminder) })
  touchProduct(tx, row.userId, 'settings')
  return true
}

/**
 * A roster's prep without the per-unit alerts older builds kept in it, which become the owner's ability alerts. A
 * migration also replaces an account alert set before the roster was saved at `savedAt`; a save only adds alerts the
 * account lacks, since an older tab or a queued offline save can carry alerts the player has since changed. Alerts the
 * full account refuses stay in the prep for a later save or migration to adopt.
 */
function adoptRosterReminders(tx: Context, userId: string, prep: string | null | undefined, savedAt: bigint, mode: 'migrate' | 'save') {
  if (!prep) return undefined
  const { reminders, ...rest } = z.record(z.string(), z.unknown()).parse(JSON.parse(prep))
  if (reminders === undefined) return prep
  const kept = rosterReminderSchema.array().max(ROSTER_REMINDERS_MAX).safeParse(reminders)
  if (!kept.success) return JSON.stringify(rest)
  const refused = new Set<string>()
  for (const reminder of abilityRemindersFromRosters([{ updatedAt: 0, reminders: kept.data }])) {
    const current = tx.db.abilityReminders.key.find(JSON.stringify([userId, reminder.key]))
    if (current && (mode === 'save' || current.updatedAt >= savedAt)) continue
    if (!writeAbilityReminder(tx, userId, reminder, savedAt)) refused.add(reminder.key)
  }
  const left = kept.data.filter((reminder) => refused.has(legacyAbilityKey(reminder)))
  return JSON.stringify(left.length ? { ...rest, reminders: left } : rest)
}

export const addFavouriteFaction = spacetime.reducer({ userId: t.string(), catalogueId: t.string(), at: t.u64() }, (ctx, input) => {
  requireOperator(ctx)
  addFavouriteFactionIn(ctx, [input.userId, input.catalogueId, input.at])
})

export const removeFavouriteFaction = spacetime.reducer({ userId: t.string(), catalogueId: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  removeFavouriteFactionIn(ctx, [input.userId, input.catalogueId])
})

export const unitLoadoutsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(
      Array.from(tx.db.unitLoadouts.userId.filter(userId))
        .toSorted((left, right) => Number(right.createdAt - left.createdAt) || left.id.localeCompare(right.id))
        .map(({ id, name, catalogueId, pick, joined, createdAt }) => ({
          id,
          name,
          catalogueId,
          pick: JSON.parse(pick) as unknown,
          ...(joined ? { joined: JSON.parse(joined) as unknown } : {}),
          createdAt,
        })),
    )
  }),
)

/** `saved` also answers a retried save; `full` and `refused` change nothing. */
export const saveUnitLoadout = spacetime.procedure(
  { id: t.string(), userId: t.string(), payload: t.string(), at: t.u64() },
  t.string(),
  (ctx, { id, userId, payload, at }) =>
    operatorTx(ctx, (tx) => {
      if (!validId(id) || !validId(userId)) throw new SenderError('Invalid loadout')
      const loadout = decodePayload(unitLoadoutSchema.strict(), payload, 'Invalid loadout')
      const current = tx.db.unitLoadouts.id.find(id)
      if (current) return current.userId === userId ? 'saved' : 'refused'
      if (Array.from(tx.db.unitLoadouts.userId.filter(userId)).length >= UNIT_LOADOUTS_MAX) return 'full'
      tx.db.unitLoadouts.insert({
        id,
        userId,
        name: loadout.name,
        catalogueId: loadout.catalogueId,
        pick: JSON.stringify(loadout.pick),
        createdAt: at,
        joined: loadout.joined && JSON.stringify(loadout.joined),
      })
      touchProduct(tx, userId, 'rosters')
      return 'saved'
    }),
)

/** Only the name changes, so rosters and searches keep finding the same loadout. */
export const renameUnitLoadout = spacetime.procedure({ id: t.string(), userId: t.string(), name: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const name = unitLoadoutNameSchema.safeParse(input.name)
    if (!name.success) throw new SenderError('Invalid loadout')
    const current = tx.db.unitLoadouts.id.find(input.id)
    if (current?.userId !== input.userId) return false
    tx.db.unitLoadouts.id.update({ ...current, name: name.data })
    touchProduct(tx, input.userId, 'rosters')
    return true
  }),
)

export const deleteUnitLoadout = spacetime.procedure({ id: t.string(), userId: t.string() }, t.bool(), (ctx, { id, userId }) =>
  operatorTx(ctx, (tx) => {
    if (tx.db.unitLoadouts.id.find(id)?.userId !== userId) return false
    tx.db.unitLoadouts.id.delete(id)
    touchProduct(tx, userId, 'rosters')
    return true
  }),
)

export const favouriteDetachmentsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return productJson(
      Array.from(tx.db.favouriteDetachments.userId.filter(userId)).map(({ userId: ownerId, catalogueId, detachmentId, at }) => ({
        userId: ownerId,
        catalogueId,
        detachmentId,
        at,
      })),
    )
  }),
)

export const addFavouriteDetachment = spacetime.reducer(
  { userId: t.string(), catalogueId: t.string(), detachmentId: t.string(), at: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    addFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId, input.at])
  },
)

export const removeFavouriteDetachment = spacetime.reducer(
  { userId: t.string(), catalogueId: t.string(), detachmentId: t.string() },
  (ctx, input) => {
    requireOperator(ctx)
    removeFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId])
  },
)

export const pushEnabled = spacetime.procedure({ userId: t.string() }, t.bool(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    return tx.db.pushPreferences.userId.find(userId)?.enabled ?? DEFAULT_PUSH_NOTIFICATIONS
  }),
)

export const setPushEnabled = spacetime.procedure({ userId: t.string(), enabled: t.bool(), now: t.u64() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => setPushEnabledIn(tx, [input.userId, input.enabled, input.now])),
)

export const playerDefaults = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.playerDefaults.userId.find(userId)
    return productJson(row ? { rosterVisibility: row.rosterVisibility, battleSize: row.battleSize } : DEFAULT_PLAYER_DEFAULTS)
  }),
)

export const rosterFoldersByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => tx.db.rosterFolders.userId.find(userId)?.folders ?? productJson(NO_ROSTER_FOLDERS)),
)

export const changeRosterFolders = spacetime.procedure({ userId: t.string(), change: t.string(), now: t.u64() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => changeRosterFoldersIn(tx, [input.userId, input.change, input.now])),
)

export const setPlayerDefaults = spacetime.procedure(
  { userId: t.string(), rosterVisibility: t.string(), battleSize: t.u32(), now: t.u64() },
  t.string(),
  (ctx, input) => operatorTx(ctx, (tx) => setPlayerDefaultsIn(tx, [input.userId, input.rosterVisibility, input.battleSize, input.now])),
)

export const listFilterPreferences = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) =>
    productJson(
      Object.fromEntries(Array.from(tx.db.listFilterPreferences.userId.filter(userId), (row) => [row.scope, JSON.parse(row.preferences)])),
    ),
  ),
)

export const setListFilterPreferences = spacetime.procedure(
  { userId: t.string(), scope: t.string(), preferences: t.string(), now: t.u64() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, (tx) => {
      if (
        !validId(input.userId) ||
        !(LIST_FILTER_SCOPES as readonly string[]).includes(input.scope) ||
        input.preferences.length > LIST_PREFERENCES_MAX_LENGTH
      )
        throw new SenderError('Invalid list preferences')
      const preferences = JSON.stringify(decodePayload(listPreferencesSchema, input.preferences, 'Invalid list preferences'))
      const id = `${input.userId}:${input.scope}`
      const row = { id, userId: input.userId, scope: input.scope, preferences, at: input.now }
      if (tx.db.listFilterPreferences.id.find(id)) tx.db.listFilterPreferences.id.update(row)
      else tx.db.listFilterPreferences.insert(row)
      return productJson(true)
    }),
)

export const battleChoices = spacetime.procedure({ userId: t.string(), scope: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.battleChoices.key.find(JSON.stringify([input.userId, input.scope]))
    return productJson(row ? (JSON.parse(row.picks) as unknown) : null)
  }),
)

export const setBattleChoices = spacetime.reducer(
  { userId: t.string(), scope: t.string(), picks: t.string(), at: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    const [userId, scope, at] = z.tuple([idInput, battleChoiceScopeSchema, timestampArg]).parse([input.userId, input.scope, input.at])
    if (input.picks.length > BATTLE_CHOICE_PICKS_MAX_LENGTH) throw new SenderError('Invalid battle choices')
    const picks = JSON.stringify(decodePayload(battleChoicePicksSchema, input.picks, 'Invalid battle choices'))
    const key = JSON.stringify([userId, scope])
    const row = { key, userId, scope, picks, at }
    if (ctx.db.battleChoices.key.find(key)) ctx.db.battleChoices.key.update(row)
    else ctx.db.battleChoices.insert(row)
    const kept = Array.from(ctx.db.battleChoices.userId.filter(userId)).sort((a, b) => (a.at === b.at ? 0 : a.at > b.at ? -1 : 1))
    for (const old of kept.slice(BATTLE_CHOICE_SCOPE_LIMIT)) ctx.db.battleChoices.key.delete(old.key)
  },
)

export const registerPushToken = spacetime.reducer(
  { userId: t.string(), token: t.string(), platform: t.string(), now: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    if (
      !validId(input.userId) ||
      !input.token ||
      input.token.length > 256 ||
      !(PUSH_PLATFORMS as readonly string[]).includes(input.platform)
    ) {
      throw new SenderError('Invalid push device')
    }
    const current = ctx.db.pushTokens.token.find(input.token)
    const row = {
      token: input.token,
      userId: input.userId,
      platform: input.platform,
      createdAt: current?.createdAt ?? input.now,
      lastSeenAt: input.now,
    }
    if (current) ctx.db.pushTokens.token.update(row)
    else {
      ctx.db.pushTokens.insert(row)
      recheckAchievements(ctx, input.userId, true)
    }
    const devices = Array.from(ctx.db.pushTokens.userId.filter(input.userId)).sort(
      (left, right) =>
        (right.lastSeenAt > left.lastSeenAt ? 1 : right.lastSeenAt < left.lastSeenAt ? -1 : 0) || right.token.localeCompare(left.token),
    )
    for (const device of devices.slice(PUSH_TOKENS_PER_USER)) ctx.db.pushTokens.token.delete(device.token)
  },
)

export const unregisterPushToken = spacetime.reducer({ userId: t.string(), token: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  const row = ctx.db.pushTokens.token.find(input.token)
  if (row?.userId !== input.userId) return
  ctx.db.pushTokens.token.delete(input.token)
  recheckAchievements(ctx, input.userId, true)
})

export const deletePushTokens = spacetime.reducer({ tokens: t.array(t.string()) }, (ctx, { tokens }) => {
  requireOperator(ctx)
  if (tokens.length > 1_000) throw new SenderError('Too many push devices')
  for (const token of new Set(tokens)) {
    const row = ctx.db.pushTokens.token.find(token)
    if (!row) continue
    ctx.db.pushTokens.token.delete(token)
    recheckAchievements(ctx, row.userId, true)
  }
})

export const pushTargets = spacetime.procedure({ userIds: t.array(t.string()) }, t.string(), (ctx, { userIds }) =>
  operatorTx(ctx, (tx) => {
    if (userIds.length > 100) throw new SenderError('Too many notification recipients')
    const targets: { userId: string; token: string }[] = []
    for (const userId of new Set(userIds)) {
      if (tx.db.practiceOpponents.userId.find(userId)) continue
      for (const device of tx.db.pushTokens.userId.filter(userId)) targets.push({ userId, token: device.token })
    }
    return productJson(targets)
  }),
)

/**
 * The active lists of a page of players a notice can reach, after `after` in id order: they have a device, have not
 * turned notifications off, and are not a practice opponent.
 */
export const pushRosters = spacetime.procedure({ after: t.string(), limit: t.u32() }, t.string(), (ctx, { after, limit }) =>
  operatorTx(ctx, (tx) => {
    if (limit < 1 || limit > 100) throw new SenderError('Invalid push roster page')
    const userIds = [...new Set(Array.from(tx.db.pushTokens.iter(), (device) => device.userId))]
      .filter((userId) => userId > after)
      .filter((userId) => !tx.db.practiceOpponents.userId.find(userId))
      .filter((userId) => tx.db.pushPreferences.userId.find(userId)?.enabled ?? DEFAULT_PUSH_NOTIFICATIONS)
      .sort()
    const page = userIds.slice(0, limit)
    const rosters = page.flatMap((userId) => Array.from(tx.db.rosters.userId.filter(userId)).filter((row) => !row.archived))
    return productJson({ rosters, next: userIds.length > limit ? page.at(-1)! : null })
  }),
)

/** Whether `revision` is the newest that priced lists, recording it as such when it has never priced any. */
function newestPointsRevision(ctx: Context, revision: string) {
  const revisions = Array.from(ctx.db.rosterPointsRevisions.iter())
  const newest = revisions.reduce<(typeof revisions)[number] | undefined>(
    (last, row) => (last && last.order > row.order ? last : row),
    undefined,
  )
  if (newest?.revision === revision) return true
  if (revisions.some((row) => row.revision === revision)) return false
  ctx.db.rosterPointsRevisions.insert({ revision, order: (newest?.order ?? 0) + 1 })
  return true
}

/**
 * Stores each list's total as `revision` prices it and returns the marks it replaced, in one transaction, so the
 * same update is compared, and its notice sent, at most once. A revision a newer one has replaced, as after a rollback
 * or on a server a deploy is retiring, changes nothing, so its players never hear the update reversed and then again.
 */
export const replaceRosterPointsMarks = spacetime.procedure({ revision: t.string(), marks: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (!input.revision || input.revision.length > 200) throw new SenderError('Invalid points revision')
    const marks = decodePayload(rosterPointsMarksSchema, input.marks, 'Invalid points marks')
    if (!newestPointsRevision(tx, input.revision)) return productJson([])
    const previous = []
    for (const mark of marks) {
      const roster = tx.db.rosters.id.find(mark.rosterId)
      // A list archived or edited since the run read it is left for the next run, which reads it as it is now.
      if (roster?.userId !== mark.userId || roster.updatedAt !== BigInt(mark.updatedAt)) continue
      const current = tx.db.rosterPointsMarks.rosterId.find(mark.rosterId)
      const row = { ...mark, revision: input.revision, updatedAt: BigInt(mark.updatedAt) }
      if (current) {
        previous.push(current)
        tx.db.rosterPointsMarks.rosterId.update(row)
      } else tx.db.rosterPointsMarks.insert(row)
    }
    return productJson(previous)
  }),
)

/**
 * Writes lists a script moved from a retired rules version to the current one, each with what its notice names. A list
 * edited, moved or deleted since the script read it is skipped, for a later run to convert as it is then, and so is one
 * converted before, whose notice keeps what its first move changed; a batch commits as one transaction, so one sent again
 * changes nothing.
 */
export const convertRetiredRosters = spacetime.procedure({ rows: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const rows = decodePayload(rosterConversionsSchema, input.rows, 'Invalid roster conversions')
    let converted = 0
    for (const row of rows) {
      const current = tx.db.rosters.id.find(row.rosterId)
      if (current?.userId !== row.userId || current.updatedAt !== BigInt(row.updatedAt)) continue
      if (tx.db.rosterConversions.rosterId.find(row.rosterId)) continue
      const now = nowMs(tx)
      // A new version also stops the save date reading the plain book ID as the retired rules it was saved under.
      tx.db.rosters.id.update({
        ...current,
        catalogueId: row.catalogueId,
        detachmentId: JSON.stringify(row.detachmentIds),
        borrowedDetachmentId: row.borrowedDetachmentId ?? undefined,
        disposition: row.disposition ?? undefined,
        picks: row.picks,
        updatedAt: nextVersion(current, now),
      })
      const { record } = row
      tx.db.rosterConversions.insert({
        rosterId: row.rosterId,
        userId: row.userId,
        convertedAt: now,
        pointsBefore: record.pointsBefore,
        pointsAfter: record.pointsAfter,
        dispositionBefore: record.dispositionBefore ?? undefined,
        dispositionAfter: record.dispositionAfter ?? undefined,
        repick: JSON.stringify(record.repick),
        points: JSON.stringify(record.points),
        carried: JSON.stringify(record.carried),
      })
      touchProduct(tx, row.userId, 'rosters')
      touchBorrowers(tx, row.rosterId)
      if (current.visibility !== 'private') touchPublic(tx, 'rosters')
      converted++
    }
    return productJson({ converted, skipped: rows.length - converted })
  }),
)

/** What moving a list from a retired rules version changed, for its owner alone. */
export const rosterConversionFor = spacetime.procedure({ rosterId: t.string(), userId: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const row = tx.db.rosterConversions.rosterId.find(input.rosterId)
    if (!row || row.userId !== input.userId) return productJson(null)
    const { rosterId: _rosterId, userId: _userId, repick, points, carried, ...record } = row
    const parsed = { repick: JSON.parse(repick) as unknown, points: JSON.parse(points) as unknown, carried: JSON.parse(carried) as unknown }
    return productJson({ ...record, ...parsed })
  }),
)

/** A browser subscription; its endpoint was checked against the browser push services before it got here. */
export const registerWebPushSubscription = spacetime.reducer(
  { userId: t.string(), endpoint: t.string(), p256dh: t.string(), auth: t.string(), now: t.u64() },
  (ctx, input) => {
    requireOperator(ctx)
    if (
      !validId(input.userId) ||
      !input.endpoint.startsWith('https://') ||
      input.endpoint.length > 1_024 ||
      input.p256dh.length !== 87 ||
      input.auth.length !== 22
    ) {
      throw new SenderError('Invalid web push subscription')
    }
    const current = ctx.db.webPushSubscriptions.endpoint.find(input.endpoint)
    const row = {
      endpoint: input.endpoint,
      userId: input.userId,
      p256dh: input.p256dh,
      auth: input.auth,
      createdAt: current?.createdAt ?? input.now,
      lastSeenAt: input.now,
    }
    if (current) ctx.db.webPushSubscriptions.endpoint.update(row)
    else ctx.db.webPushSubscriptions.insert(row)
    const browsers = Array.from(ctx.db.webPushSubscriptions.userId.filter(input.userId)).sort(
      (left, right) =>
        (right.lastSeenAt > left.lastSeenAt ? 1 : right.lastSeenAt < left.lastSeenAt ? -1 : 0) ||
        right.endpoint.localeCompare(left.endpoint),
    )
    for (const browser of browsers.slice(PUSH_TOKENS_PER_USER)) ctx.db.webPushSubscriptions.endpoint.delete(browser.endpoint)
  },
)

export const unregisterWebPushSubscription = spacetime.reducer({ userId: t.string(), endpoint: t.string() }, (ctx, input) => {
  requireOperator(ctx)
  if (ctx.db.webPushSubscriptions.endpoint.find(input.endpoint)?.userId === input.userId)
    ctx.db.webPushSubscriptions.endpoint.delete(input.endpoint)
})

export const deleteWebPushSubscriptions = spacetime.reducer({ endpoints: t.array(t.string()) }, (ctx, { endpoints }) => {
  requireOperator(ctx)
  if (endpoints.length > 1_000) throw new SenderError('Too many web push subscriptions')
  for (const endpoint of new Set(endpoints)) ctx.db.webPushSubscriptions.endpoint.delete(endpoint)
})

export const webPushTargets = spacetime.procedure({ userIds: t.array(t.string()) }, t.string(), (ctx, { userIds }) =>
  operatorTx(ctx, (tx) => {
    if (userIds.length > 100) throw new SenderError('Too many notification recipients')
    const targets: { userId: string; endpoint: string; p256dh: string; auth: string }[] = []
    for (const userId of new Set(userIds)) {
      if (tx.db.practiceOpponents.userId.find(userId)) continue
      for (const browser of tx.db.webPushSubscriptions.userId.filter(userId))
        targets.push({ userId, endpoint: browser.endpoint, p256dh: browser.p256dh, auth: browser.auth })
    }
    return productJson(targets)
  }),
)

/** Rows one write may add: a reveal tells every entrant of a large tournament at once. */
const NOTICE_ROWS_PER_WRITE = 1_000

const noticeWrite = z.object({
  now: z.number().int().nonnegative(),
  notices: z
    .array(
      noticeSubjectSchema.and(
        z.object({
          actorId: z.string().max(128),
          recipientIds: z.array(z.string().max(128)).max(NOTICE_ROWS_PER_WRITE),
          subjectName: z.string().max(200).optional(),
        }),
      ),
    )
    .max(100),
})

type NoticeRow = { id: bigint; at: bigint }

function newestNoticeFirst(left: NoticeRow, right: NoticeRow) {
  return right.at > left.at ? 1 : right.at < left.at ? -1 : right.id > left.id ? 1 : right.id < left.id ? -1 : 0
}

/** Keeps a player's newest notices within the limit and the retention, so the table never grows past what a list shows. */
function pruneNotices(ctx: Context, userId: string, now: bigint) {
  const cutoff = now - BigInt(NOTICE_RETENTION_MS)
  Array.from(ctx.db.notices.userId.filter(userId))
    .sort(newestNoticeFirst)
    .forEach((row, index) => {
      if (index >= NOTICES_PER_USER || row.at < cutoff) ctx.db.notices.id.delete(row.id)
    })
}

/** Keeps each notice for its recipients, who see it on every device they sign in on; answers each notice's stored id by recipient. */
export const storeNotices = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    const input = decodePayload(noticeWrite, payload, 'Invalid notices')
    const now = BigInt(input.now)
    const recipients = new Set<string>()
    let rows = 0
    const ids = input.notices.map(({ recipientIds, ...notice }) => {
      const stored = JSON.stringify(notice)
      const byRecipient: Record<string, string> = {}
      for (const userId of noticeRecipients({ ...notice, recipientIds })) {
        if (isGuestSeat(userId) || tx.db.practiceOpponents.userId.find(userId)) continue
        if (++rows > NOTICE_ROWS_PER_WRITE) throw new SenderError('Too many notices')
        byRecipient[userId] = String(tx.db.notices.insert({ id: 0n, userId, notice: stored, at: now, readAt: undefined }).id)
        recipients.add(userId)
      }
      return byRecipient
    })
    for (const userId of recipients) {
      pruneNotices(tx, userId, now)
      touchProduct(tx, userId, 'notifications')
    }
    return productJson(ids)
  }),
)

/** Whether the battle, sealed event or group a notice is about still exists. */
function noticeSubjectExists(ctx: Context, notice: NoticeSubject) {
  if (notice.kind === 'battle-created') return Boolean(ctx.db.battles.token.find(notice.battleToken))
  if ('sealedEventToken' in notice) return Boolean(eventHost(ctx, notice.sealedEventToken))
  if ('groupToken' in notice) return Boolean(ctx.db.groups.token.find(notice.groupToken))
  return true
}

/** A player's notices, newest first, without those whose subject has gone; reading also drops the expired ones. */
export const noticesByUser = spacetime.procedure({ userId: t.string(), now: t.u64() }, t.string(), (ctx, { userId, now }) =>
  operatorTx(ctx, (tx) => {
    pruneNotices(tx, userId, now)
    return productJson(
      Array.from(tx.db.notices.userId.filter(userId))
        .sort(newestNoticeFirst)
        .flatMap((row) => {
          const notice = JSON.parse(row.notice) as NoticeSubject
          return noticeSubjectExists(tx, notice) ? [{ ...notice, id: String(row.id), at: row.at, readAt: row.readAt }] : []
        }),
    )
  }),
)

/** Marks read each of these players' unread notices that match, on every device: doing what a notice asks answers it. */
function resolveNotices(ctx: Context, userIds: Iterable<string>, matches: (notice: StoredNotice) => boolean) {
  for (const userId of new Set(userIds)) {
    let moved = false
    for (const row of Array.from(ctx.db.notices.userId.filter(userId))) {
      if (row.readAt !== undefined || !matches(JSON.parse(row.notice) as StoredNotice)) continue
      ctx.db.notices.id.update({ ...row, readAt: nowMs(ctx) })
      moved = true
    }
    if (moved) touchProduct(ctx, userId, 'notifications')
  }
}

/** Answers a friend request either player sent the other. */
function resolveFriendRequests(ctx: Context, leftId: string, rightId: string) {
  for (const [userId, actorId] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const)
    resolveNotices(ctx, [userId], (notice) => notice.kind === 'friend-requested' && notice.actorId === actorId)
}

/** Answers these players' notices about a battle, such as an invitation they joined or can no longer use. */
function resolveBattleNotices(ctx: Context, battleId: string, userIds: Iterable<string>) {
  const token = ctx.db.battles.id.find(battleId)?.token
  if (token) resolveNotices(ctx, userIds, (notice) => notice.kind === 'battle-created' && notice.battleToken === token)
}

const battleInvitees = (ctx: Context, battleId: string) => ctx.db.battleInvites.battleId.find(battleId)?.invitedIds ?? []

/** Retires a battle's link, answering the invitations sent through it. */
function retireBattleInvite(ctx: Context, battleId: string) {
  resolveBattleNotices(ctx, battleId, battleInvitees(ctx, battleId))
  return ctx.db.battleInvites.battleId.delete(battleId)
}

/** Answers, for every organizer, these players' requests to join the group. */
function resolveGroupRequests(ctx: Context, group: GroupRow, requesterIds: readonly string[]) {
  const members = groupMemberRows(ctx, group)
  const organizers = members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId)
  resolveNotices(
    ctx,
    organizers,
    (notice) => notice.kind === 'group-member-requested' && notice.groupToken === group.token && requesterIds.includes(notice.actorId),
  )
}

const noticeAboutEvent = (ctx: Context, notice: StoredNotice, host: EventHost) =>
  'sealedEventToken' in notice && namedHost(ctx, notice.sealedEventToken, notice.eventToken ?? '')?.event.id === host.event.id

/** Answers, for every organizer, these players' requests to enter the event. */
function resolveEntryRequests(ctx: Context, host: EventHost, requesterIds: readonly string[]) {
  resolveNotices(
    ctx,
    hostOrganizerIds(ctx, host),
    (notice) =>
      notice.kind === 'sealed-event-entry-requested' && requesterIds.includes(notice.actorId) && noticeAboutEvent(ctx, notice, host),
  )
}

/** Notices answered by sealing a list. */
const SEAL_NOTICE_KINDS = new Set<StoredNotice['kind']>([
  'sealed-event-entry-added',
  'sealed-event-roster-reseal',
  'sealed-event-roster-unsealed',
  'sealed-event-roster-reminder',
])

export const markNoticesRead = spacetime.procedure({ userId: t.string(), ids: t.array(t.string()), now: t.u64() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    if (input.ids.length > NOTICES_PER_USER) throw new SenderError('Too many notices')
    let moved = false
    for (const id of input.ids) {
      if (!NOTICE_ID.test(id)) continue
      const row = tx.db.notices.id.find(BigInt(id))
      if (row?.userId !== input.userId || row.readAt !== undefined) continue
      tx.db.notices.id.update({ ...row, readAt: input.now })
      moved = true
    }
    if (moved) touchProduct(tx, input.userId, 'notifications')
    return moved
  }),
)

export const sealedEventNames = spacetime.procedure({ tokens: t.array(t.string()) }, t.string(), (ctx, { tokens }) =>
  operatorTx(ctx, (tx) => {
    if (tokens.length > 100) throw new SenderError('Too many sealed event names')
    return productJson(
      [...new Set(tokens)].flatMap((token) => {
        const host = eventHost(tx, token)
        return host ? [[token, eventTitle(host)]] : []
      }),
    )
  }),
)

export const groupNames = spacetime.procedure({ tokens: t.array(t.string()) }, t.string(), (ctx, { tokens }) =>
  operatorTx(ctx, (tx) => {
    if (tokens.length > 100) throw new SenderError('Too many group names')
    return productJson(
      [...new Set(tokens)].flatMap((token) => {
        const group = tx.db.groups.token.find(token)
        return group ? [[group.token, group.name]] : []
      }),
    )
  }),
)

export const operatorHealth = spacetime.procedure({}, t.bool(), (ctx) => operatorTx(ctx, () => true))

function sealedEventEntriesFor(ctx: Context, eventId: string) {
  return Array.from(ctx.db.sealedEventEntries.eventId.filter(eventId)).sort(byJoined)
}

function droppedFrom(ctx: Context, eventId: string, userId: string) {
  return ctx.db.sealedEventEntries.key.find(JSON.stringify([eventId, userId]))?.droppedAt !== undefined
}

function roundPairings(ctx: Context, eventId: string) {
  return Array.from(ctx.db.roundPairings.eventId.filter(eventId)).sort((a, b) => a.round - b.round || a.table - b.table)
}

function squadMatchRows(ctx: Context, eventId: string) {
  return Array.from(ctx.db.squadMatches.eventId.filter(eventId)).sort((a, b) => a.round - b.round || a.table - b.table)
}

/** The latest Swiss round paired, of teams at a team tournament or of players otherwise. */
function latestSwissRound(ctx: Context, event: SealedEventRow) {
  const rows = event.teamSize === undefined ? roundPairings(ctx, event.id) : squadMatchRows(ctx, event.id)
  return Math.max(0, ...rows.map((row) => row.round))
}

/** Each team's players at a team tournament, in the order they joined; only an accepted entrant plays for one. */
function squadMembers(ctx: Context, eventId: string) {
  const entries = sealedEventEntriesFor(ctx, eventId)
  return new Map(
    Array.from(ctx.db.eventSquads.eventId.filter(eventId), (squad): [string, string[]] => [
      squad.id,
      entries.filter((entry) => entry.status === 'accepted' && entry.squadId === squad.id).map((entry) => entry.userId),
    ]),
  )
}

/** Takes an entrant off their team; a team nobody plays for any more is gone, so its name is free again. */
function leaveSquad(ctx: Context, entry: SealedEventEntryRow) {
  if (entry.squadId === undefined) return entry
  const left = { ...entry, squadId: undefined }
  ctx.db.sealedEventEntries.key.update(left)
  if (!squadMembers(ctx, entry.eventId).get(entry.squadId)?.length) ctx.db.eventSquads.id.delete(entry.squadId)
  return left
}

/** An event's picks, or only one meeting's when `at` names it. */
function squadPickRows(ctx: Context, eventId: string, at?: { round: number; table: number }) {
  return Array.from(ctx.db.squadPicks.eventId.filter(eventId))
    .filter((row) => !at || (row.round === at.round && row.table === at.table))
    .map((row) => ({ ...row, userIds: z.array(z.string()).parse(JSON.parse(row.userIds)) }))
}

/** Whether every team meeting of a round has its games paired; a bye has none to pair. */
function squadRoundPaired(ctx: Context, event: SealedEventRow & { teamSize: number }, round: number) {
  const tables = new Set(
    roundPairings(ctx, event.id)
      .filter((pairing) => pairing.round === round)
      .map((pairing) => pairing.table),
  )
  return squadMatchRows(ctx, event.id).every(
    (match) => match.round !== round || match.bId === undefined || tables.has(squadTables(match.table, event.teamSize).first),
  )
}

function clearSquads(ctx: Context, eventId: string) {
  for (const row of Array.from(ctx.db.eventSquads.eventId.filter(eventId))) ctx.db.eventSquads.id.delete(row.id)
  for (const row of Array.from(ctx.db.squadMatches.eventId.filter(eventId))) ctx.db.squadMatches.key.delete(row.key)
  for (const row of Array.from(ctx.db.squadPicks.eventId.filter(eventId))) ctx.db.squadPicks.key.delete(row.key)
}

/** A bye is done as soon as it is paired; a table once its battle has ended or a player at it has dropped. */
function pairingFinished(ctx: Context, pairing: { eventId: string; aId: string; bId: string | undefined; battleId: string | undefined }) {
  if (pairing.bId === undefined || droppedFrom(ctx, pairing.eventId, pairing.aId) || droppedFrom(ctx, pairing.eventId, pairing.bId))
    return true
  if (pairing.battleId === undefined || !ctx.db.battles.id.find(pairing.battleId)) return false
  return finishedAt(ctx, pairing.battleId) !== null
}

/** A Swiss event is over once its final round is paired and every table has finished. */
function swissFinished(ctx: Context, event: SealedEventRow) {
  if (event.rounds === undefined || latestSwissRound(ctx, event) !== event.rounds) return false
  if (event.teamSize !== undefined && !squadRoundPaired(ctx, { ...event, teamSize: event.teamSize }, event.rounds)) return false
  return roundPairings(ctx, event.id).every((pairing) => pairingFinished(ctx, pairing))
}

/**
 * Whether an event is still on: a hidden-list game while it is open or a battle it started is still going, as its group page
 * shows it, and a Swiss tournament until it is over. Other tournaments have no end, so they stay on.
 */
function eventOn(ctx: Context, host: EventHost) {
  if (host.kind === 'tournament') return !swissFinished(ctx, host.event)
  if (!pastHiddenListGame(ctx, host)) return true
  for (const row of ctx.db.eventBattles.eventId.filter(host.event.id))
    if (ctx.db.battles.id.find(row.battleId) && finishedAt(ctx, row.battleId) === null) return true
  return false
}

/** Who hosts an event, as every read names it: a tournament with its admins, or the group whose game it is. */
function hostFields(ctx: Context, host: EventHost) {
  return {
    kind: host.kind,
    token: hostToken(host),
    tournament: host.kind === 'tournament' ? { ...host.tournament, adminIds: tournamentAdminIds(ctx, host.tournament.id) } : null,
    group: host.kind === 'group' ? { token: host.group.token, name: host.group.name } : null,
    event: host.event,
  }
}

function eventRecord(ctx: Context, host: EventHost) {
  const { event } = host
  return {
    ...hostFields(ctx, host),
    organizerIds: hostOrganizerIds(ctx, host),
    entries: sealedEventEntriesFor(ctx, event.id),
    teams: Array.from(ctx.db.sealedEventTeams.eventId.filter(event.id), ({ teamId, disposition }) => ({ teamId, disposition })),
    teamWarlords: Array.from(ctx.db.sealedEventTeamWarlords.eventId.filter(event.id), ({ teamId, userId }) => ({ teamId, userId })),
    pairings: roundPairings(ctx, event.id).map((pairing) => pairingView(ctx, pairing)),
    squads: Array.from(squadMembers(ctx, event.id), ([id, memberIds]) => ({ id, name: ctx.db.eventSquads.id.find(id)!.name, memberIds })),
    squadMatches: squadMatchRows(ctx, event.id).map((match) => ({
      round: match.round,
      table: match.table,
      aId: match.aId,
      bId: match.bId ?? null,
    })),
    // Every pick, chosen or revealed: the server shows a team its own and everyone only what both teams have revealed.
    squadPicks: squadPickRows(ctx, event.id).map(({ key: _key, eventId: _eventId, ...pick }) => pick),
    battlefields: Array.from(ctx.db.eventBattlefields.eventId.filter(event.id)).map((row) => ({
      round: row.round,
      table: row.table,
      patternId: row.patternId,
      terrainLayoutId: row.terrainLayoutId,
    })),
    privateTo: privateReaders(ctx, host),
  }
}

/** The only readers of a private group's game, its accepted members, since a public battle names the game it was played in; null when anyone may read. */
function privateReaders(ctx: Context, host: EventHost) {
  if (host.kind !== 'group' || host.group.visibility !== 'private') return null
  return Array.from(ctx.db.groupMembers.groupId.filter(host.group.id))
    .filter((member) => member.status === 'accepted')
    .map((member) => member.userId)
}

function pairingView(ctx: Context, pairing: ReturnType<typeof roundPairings>[number]) {
  return {
    key: pairing.key,
    round: pairing.round,
    table: pairing.table,
    aId: pairing.aId,
    bId: pairing.bId ?? null,
    battleToken: pairing.battleId ? (ctx.db.battles.id.find(pairing.battleId)?.token ?? null) : null,
  }
}

export const sealedEventByToken = spacetime.procedure(
  { token: t.string(), eventToken: t.string() },
  t.string(),
  (ctx, { token, eventToken }) =>
    operatorTx(ctx, (tx) => {
      if (token.length > MAX_ID_LENGTH || eventToken.length > MAX_ID_LENGTH) throw new SenderError('Invalid sealed event token')
      const host = namedHost(tx, token, eventToken)
      return productJson(host ? eventRecord(tx, host) : null)
    }),
)

/**
 * Where an old link lands: the event its `?event=` names, a tournament, a group (once a league), or a hidden-list game by its
 * event's token, in that order.
 */
export const sealedEventAddress = spacetime.procedure(
  { token: t.string(), eventToken: t.string() },
  t.string(),
  (ctx, { token, eventToken }) =>
    operatorTx(ctx, (tx) => {
      if (token.length > MAX_ID_LENGTH || eventToken.length > MAX_ID_LENGTH) throw new SenderError('Invalid sealed event token')
      const address = (host: EventHost | undefined) =>
        host?.kind === 'tournament'
          ? { kind: 'tournament', token: host.tournament.token }
          : host?.game.leagueId !== undefined
            ? { kind: 'league', groupToken: host.group.token }
            : host
              ? { kind: 'hidden-list-game', groupToken: host.group.token, token: host.event.token }
              : null
      const named = eventToken ? tx.db.sealedEvents.token.find(eventToken) : undefined
      if (named) return productJson(address(hostOfEvent(tx, named)))
      const tournament = tx.db.tournaments.token.find(token)
      if (tournament) return productJson({ kind: 'tournament', token })
      const group = tx.db.groups.token.find(token)
      if (group) return productJson({ kind: 'group', groupToken: group.token })
      const event = tx.db.sealedEvents.token.find(token)
      return productJson(event ? address(hostOfEvent(tx, event)) : null)
    }),
)

/** Tournaments a player owns, helps run or entered, and the hidden-list games they entered or whose group they help run. */
function personalEventIds(ctx: Context, userId: string) {
  const ids = new Set<string>()
  for (const row of ctx.db.tournaments.ownerId.filter(userId)) ids.add(row.eventId)
  for (const row of ctx.db.tournamentAdmins.userId.filter(userId)) {
    const tournament = ctx.db.tournaments.id.find(row.tournamentId)
    if (tournament) ids.add(tournament.eventId)
  }
  for (const entry of ctx.db.sealedEventEntries.userId.filter(userId)) ids.add(entry.eventId)
  for (const member of ctx.db.groupMembers.userId.filter(userId)) {
    const group = ctx.db.groups.id.find(member.groupId)
    if (group && isGroupOrganizer(group, groupMemberRows(ctx, group), userId))
      for (const game of ctx.db.hiddenListGames.groupId.filter(group.id)) ids.add(game.eventId)
  }
  // A league's sealed lists show on its group's league, not among events.
  for (const id of ids) if (ctx.db.hiddenListGames.eventId.find(id)?.leagueId !== undefined) ids.delete(id)
  return ids
}

/** When a battle's last command was written, or null while it is still being played, folded only the first time after the log changed. */
function finishedAt(ctx: Context, battleId: string) {
  const stored = ctx.db.battleFinishes.battleId.find(battleId)
  if (stored) return stored.at === undefined ? null : safeNumber(stored.at)
  const { log, state } = battleState(ctx, battleId)
  const at = state.status === 'finished' ? (log.at(-1)?.at ?? null) : null
  ctx.db.battleFinishes.insert({ battleId, at: at === null ? undefined : BigInt(at) })
  return at
}

/** Whether a battle has left setup, folded only the first time after the log changed. */
function hasBegun(ctx: Context, battleId: string) {
  const stored = ctx.db.battleStarts.battleId.find(battleId)
  if (stored) return stored.begun
  const begun = battleState(ctx, battleId).state.status !== 'setup'
  ctx.db.battleStarts.insert({ battleId, begun })
  return begun
}

/** Each group league fixture's finish, null while one is unplayed; a bye or a fixture a player withdrew from has none. */
function leagueFinishes(ctx: Context, leagueId: string, test: (pairing: { aId: string; bId: string | undefined }) => boolean) {
  const withdrawn = new Set(leaguePlayers(ctx, leagueId).flatMap((row) => (row.withdrawn ? [row.userId] : [])))
  return Array.from(ctx.db.roundPairings.eventId.filter(leagueId))
    .filter(test)
    .map((pairing) =>
      pairing.bId === undefined || withdrawn.has(pairing.aId) || withdrawn.has(pairing.bId)
        ? 0
        : pairing.battleId === undefined
          ? null
          : finishedAt(ctx, pairing.battleId),
    )
}

/** When every one of these finished, or null while any has not. */
const allFinished = (finishes: readonly (number | null)[]) =>
  finishes.length && finishes.every((at) => at !== null) ? Math.max(...(finishes as number[])) : null

/** Everything but battle results that `src/core/achievements.ts` reads for one player, each as the time it happened. */
export const achievementFactsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid user ID')
    const recruits = []
    for (const seat of tx.db.battleUsers.userId.filter(userId)) {
      // A copied battle's seats are claimed by whoever links the source account, so nobody was recruited there.
      if (seat.claimedSeat !== undefined || tx.db.battleImports.battleId.find(seat.battleId)) continue
      const claimants = Array.from(tx.db.battleUsers.battleId.filter(seat.battleId)).filter(
        (other) => other.userId !== userId && other.claimedSeat !== undefined,
      )
      const battle = claimants.length ? tx.db.battles.id.find(seat.battleId) : undefined
      const at = battle ? finishedAt(tx, seat.battleId) : null
      if (!battle || at === null) continue
      for (const other of claimants) recruits.push({ userId: other.userId, startedAt: safeNumber(battle.createdAt), at })
    }
    const tournaments = []
    for (const eventId of personalEventIds(tx, userId)) {
      const event = tx.db.sealedEvents.id.find(eventId)
      const host = event && hostOfEvent(tx, event)
      if (!event || host?.kind !== 'tournament' || !swissFinished(tx, event)) continue
      const pairings = roundPairings(tx, eventId)
      const entries = sealedEventEntriesFor(tx, eventId).filter((entry) => entry.status === 'accepted')
      const own = entries.find((entry) => entry.userId === userId)
      const ends = pairings.flatMap((pairing) => (pairing.battleId ? [finishedAt(tx, pairing.battleId) ?? 0] : []))
      tournaments.push({
        token: host.tournament.token,
        eventToken: event.token,
        entrants: entries.length,
        finishedAt: Math.max(safeNumber(event.revealedAt ?? event.createdAt), ...ends),
        organised: host.tournament.ownerId === userId || tournamentAdminIds(tx, host.tournament.id).includes(userId),
        played: own !== undefined && own.droppedAt === undefined,
      })
    }
    const groups = Array.from(tx.db.groups.ownerId.filter(userId), (group) => ({
      members: groupMembersOf(tx, group.id).flatMap((row) => (row.status === 'accepted' ? [safeNumber(row.joinedAt)] : [])),
      battles: Array.from(groupBattleIds(tx, group.id)).flatMap((battleId) => {
        const at = finishedAt(tx, battleId)
        return at === null ? [] : [at]
      }),
    }))
    const photos = Array.from(tx.db.collectionPhotos.userId.filter(userId))
      .filter((photo) => photo.review !== 'held')
      .map((photo) => ({
        at: safeNumber(photo.at),
        likes: Array.from(tx.db.collectionPhotoLikes.photoId.filter(photo.photoId)).flatMap((like) =>
          like.userId === userId ? [] : [safeNumber(like.at)],
        ),
      }))
    const seats = Array.from(tx.db.battleUsers.userId.filter(userId), (seat) => seat.battleId)
    const finishedSeats = (test: (battleId: string) => boolean) =>
      seats.flatMap((battleId) => {
        const at = test(battleId) ? finishedAt(tx, battleId) : null
        return at === null ? [] : [at]
      })
    const leagues = []
    const leaguesRun = []
    for (const member of tx.db.groupMembers.userId.filter(userId)) {
      const group = tx.db.groups.id.find(member.groupId)
      const league = group && tx.db.groupLeagues.groupId.find(group.id)
      if (!group || league?.publishedAt === undefined || member.status !== 'accepted') continue
      const player = tx.db.groupLeaguePlayers.key.find(leaguePlayerKey(league.id, userId))
      const played =
        player &&
        !player.withdrawn &&
        allFinished(leagueFinishes(tx, league.id, (pairing) => pairing.aId === userId || pairing.bId === userId))
      if (played) leagues.push(played)
      const ran = isGroupOrganizer(group, groupMemberRows(tx, group), userId) && allFinished(leagueFinishes(tx, league.id, () => true))
      if (ran) leaguesRun.push(ran)
    }
    const rosters = Array.from(tx.db.rosters.userId.filter(userId))
    const collection = Array.from(tx.db.collection.userId.filter(userId))
    return productJson({
      recruits,
      tournaments,
      groups,
      photos,
      groupBattles: finishedSeats((battleId) => isGroupBattle(tx, battleId)),
      imports: finishedSeats((battleId) => Boolean(tx.db.battleImports.battleId.find(battleId))),
      leagues,
      leaguesRun,
      seals: Array.from(tx.db.sealedEventEntries.userId.filter(userId)).flatMap((entry) =>
        entry.submittedAt === undefined ? [] : [safeNumber(entry.submittedAt)],
      ),
      published: rosters.flatMap((roster) => (roster.visibility === 'public' ? [safeNumber(roster.createdAt)] : [])),
      collected: collection.map((row) => safeNumber(row.at)),
      painted: collection.reduce((sum, row) => sum + (row.painted ?? 0), 0),
      wishes: Array.from(tx.db.collectionWishes.userId.filter(userId), (row) => safeNumber(row.at)),
      rosters: rosters.map((roster) => safeNumber(roster.createdAt)),
      loans: rosters.flatMap((roster) => Array.from(tx.db.rosterLoans.rosterId.filter(roster.id), (loan) => safeNumber(loan.lentAt))),
      friends: [...tx.db.friendships.requesterId.filter(userId), ...tx.db.friendships.addresseeId.filter(userId)].flatMap((row) =>
        row.acceptedAt === undefined ? [] : [safeNumber(row.acceptedAt)],
      ),
      likesGiven: Array.from(tx.db.collectionPhotoLikes.userId.filter(userId)).flatMap((like) =>
        tx.db.collectionPhotos.photoId.find(like.photoId)?.userId === userId ? [] : [safeNumber(like.at)],
      ),
      simulations: Array.from(tx.db.recentMatchups.userId.filter(userId), (row) => safeNumber(row.at)),
      reminders: Array.from(tx.db.abilityReminders.userId.filter(userId), (row) => safeNumber(row.updatedAt)),
      loadouts: Array.from(tx.db.unitLoadouts.userId.filter(userId), (row) => safeNumber(row.createdAt)),
      favourites: [
        ...tx.db.favouriteFactions.userId.filter(userId),
        ...tx.db.favouriteDetachments.userId.filter(userId),
        ...tx.db.favouriteDatasheets.userId.filter(userId),
      ].map((row) => safeNumber(row.at)),
      app: Array.from(tx.db.pushTokens.userId.filter(userId), (row) => safeNumber(row.createdAt)),
    })
  }),
)

/** Public tournaments and every event of a player's own, their own first, then newest. */
export const sealedEventsVisibleTo = spacetime.procedure({ userId: t.string(), limit: t.u32() }, t.string(), (ctx, { userId, limit }) =>
  operatorTx(ctx, (tx) => {
    if (userId.length > MAX_ID_LENGTH || limit < 1 || limit > 100) throw new SenderError('Invalid sealed event list')
    const personal = userId ? personalEventIds(tx, userId) : new Set<string>()
    const hosts: EventHost[] = []
    let scanned = 0
    for (const tournament of tx.db.tournaments.iter()) {
      if (++scanned > 100_000) throw new SenderError('Sealed event list is too large')
      if (tournament.visibility !== 'public' && !personal.has(tournament.eventId)) continue
      const event = tx.db.sealedEvents.id.find(tournament.eventId)
      if (event) hosts.push({ kind: 'tournament', tournament, event })
    }
    for (const eventId of personal) {
      const event = tx.db.sealedEvents.id.find(eventId)
      const host = event && hostOfEvent(tx, event)
      if (host?.kind === 'group') hosts.push(host)
    }
    hosts.sort(
      (a, b) => Number(personal.has(b.event.id)) - Number(personal.has(a.event.id)) || Number(b.event.createdAt - a.event.createdAt),
    )
    return productJson(
      hosts.slice(0, limit).map((host) => {
        const entries = sealedEventEntriesFor(tx, host.event.id)
        return {
          ...hostFields(tx, host),
          personal: personal.has(host.event.id),
          joined: entries.length,
          accepted: entries.filter((entry) => entry.status === 'accepted').length,
          occupied: entries.filter((entry) => entry.status !== 'rejected').length,
          ownEntry: entries.find((entry) => entry.userId === userId) ?? null,
          pastAt: host.kind === 'group' ? gamePastAt(tx, host) : null,
        }
      }),
    )
  }),
)

/** The saved list behind each of a player's own sealed entries, by its event and by the host its battles name. */
export const sealedEntrySources = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(userId)) throw new SenderError('Invalid sealed entries')
    return productJson(
      Array.from(tx.db.sealedEventEntries.userId.filter(userId)).flatMap((entry) => {
        const event = tx.db.sealedEvents.id.find(entry.eventId)
        const host = event && hostOfEvent(tx, event)
        return host && entry.rosterId ? [{ hostToken: hostToken(host), eventToken: host.event.token, rosterId: entry.rosterId }] : []
      }),
    )
  }),
)

export const outdatedSealedEventEntriesForRoster = spacetime.procedure(
  { userId: t.string(), rosterId: t.string() },
  t.string(),
  (ctx, { userId, rosterId }) =>
    operatorTx(ctx, (tx) => {
      if (!validId(userId) || !validId(rosterId)) throw new SenderError('Invalid roster lookup')
      const saved = ownedRoster(tx, rosterId, userId)
      if (!saved) return productJson([])
      const prep = saved.prep ? (JSON.parse(saved.prep) as { remindersEnabled?: boolean }) : null
      const current = {
        name: saved.name,
        catalogueId: saved.catalogueId,
        detachmentIds: detachmentIds(saved.detachmentId),
        disposition: saved.disposition ?? null,
        limit: saved.limit,
        picks: rosterPickSchema.array().parse(JSON.parse(saved.picks)),
        waivedRules: JSON.parse(saved.waivedRules) as FormatRuleId[],
        remindersEnabled: prep?.remindersEnabled ?? true,
      }
      const matches = []
      let scanned = 0
      for (const entry of tx.db.sealedEventEntries.userId.filter(userId)) {
        if (++scanned > 1_000) throw new SenderError('Too many sealed event entries')
        if (entry.rosterId !== rosterId || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) continue
        const event = tx.db.sealedEvents.id.find(entry.eventId)
        if (!event || event.revealedAt !== undefined) continue
        const sealed = rosterSnapshotOrNull(entry.rosterSnapshot)
        if (sealed && matchesSealedRoster(current, sealed)) continue
        const host = hostOfEvent(tx, event)
        if (host)
          matches.push({
            token: hostToken(host),
            name: eventTitle(host),
            group: host.kind === 'group' ? { token: host.group.token } : null,
          })
      }
      return productJson(matches)
    }),
)

/** Whether a reader may find an event in lists: a public tournament or group, or one of their own. */
function listsEvent(ctx: Context, host: EventHost, readerId: string, personal: ReadonlySet<string>) {
  if (personal.has(host.event.id)) return true
  if (host.kind === 'tournament') return host.tournament.visibility === 'public'
  return host.group.visibility === 'public' || isGroupMember(ctx, host.group.id, readerId)
}

/** Friends' sealed lists from revealed events the viewer can list and that are still on, newest reveal first. */
export const friendSealedEventRosters = spacetime.procedure({ viewerId: t.string() }, t.string(), (ctx, { viewerId }) =>
  operatorTx(ctx, (tx) => {
    if (!validId(viewerId)) throw new SenderError('Invalid sealed event roster list')
    const personal = personalEventIds(tx, viewerId)
    const on = new Map<string, boolean>()
    const rosters = []
    let scanned = 0
    for (const friendId of acceptedFriendIds(tx, viewerId)) {
      for (const entry of tx.db.sealedEventEntries.userId.filter(friendId)) {
        if (++scanned > 10_000) throw new SenderError('Too many sealed event entries')
        if (entry.status !== 'accepted' || entry.rosterSnapshot === undefined) continue
        const event = tx.db.sealedEvents.id.find(entry.eventId)
        if (!event || event.revealedAt === undefined) continue
        const host = hostOfEvent(tx, event)
        if (!host || !listsEvent(tx, host, viewerId, personal)) continue
        if (!on.has(event.id)) on.set(event.id, eventOn(tx, host))
        if (!on.get(event.id)) continue
        const catalogueId = rosterSnapshotOrNull(entry.rosterSnapshot)?.built?.catalogueId
        if (!catalogueId) continue
        rosters.push({
          hostToken: hostToken(host),
          hostName: eventTitle(host),
          eventToken: event.token,
          userId: friendId,
          rosterName: entry.rosterName ?? '',
          catalogueId,
          revealedAt: event.revealedAt,
        })
      }
    }
    rosters.sort((a, b) => Number(b.revealedAt - a.revealedAt))
    return productJson(rosters.slice(0, 50))
  }),
)

export const sealedEventBattleCandidates = spacetime.procedure(
  { userId: t.string(), participantIds: t.array(t.string()) },
  t.string(),
  (ctx, { userId, participantIds }) =>
    operatorTx(ctx, (tx) => {
      if (
        !validId(userId) ||
        participantIds.length < 2 ||
        participantIds.length > 4 ||
        new Set(participantIds).size !== participantIds.length
      )
        throw new SenderError('Invalid sealed event participants')
      const candidates = []
      for (const own of tx.db.sealedEventEntries.userId.filter(userId)) {
        if (candidates.length >= 1_000) throw new SenderError('Too many sealed event candidates')
        if (own.status !== 'accepted' || own.rosterSnapshot === undefined) continue
        const event = tx.db.sealedEvents.id.find(own.eventId)
        if (!event || event.revealedAt === undefined) continue
        const host = hostOfEvent(tx, event)
        if (!host || pastHiddenListGame(tx, host)) continue
        const participants = sealedEventEntriesFor(tx, event.id).filter(
          (entry) => participantIds.includes(entry.userId) && entry.status === 'accepted' && entry.rosterSnapshot !== undefined,
        )
        if (participants.length !== participantIds.length) continue
        candidates.push({ token: hostToken(host), name: eventTitle(host), event, entries: participants })
      }
      candidates.sort((a, b) => Number(b.event.revealedAt! - a.event.revealedAt!))
      return productJson(candidates.slice(0, 50))
    }),
)

export const sealedEventRosters = spacetime.procedure(
  { token: t.string(), userId: t.string(), eventToken: t.string(), readerId: t.string() },
  t.string(),
  (ctx, { token, userId, eventToken, readerId }) =>
    operatorTx(ctx, (tx) => {
      const host = namedHost(tx, token, eventToken)
      if (!host || privateReaders(tx, host)?.includes(readerId) === false) return 'null'
      const { event } = host
      const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, userId]))
      if (!entry || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return 'null'
      const reader = readerId ? tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, readerId])) : undefined
      return productJson({ event, entry, reader: reader ?? null })
    }),
)

type SealedEventEntryRow = NonNullable<ReturnType<Context['db']['sealedEventEntries']['key']['find']>>

function sealedEventRosterSharingState(tx: Context, event: SealedEventRow, userId: string) {
  if (event.revealedAt === undefined) return null
  const key = JSON.stringify([event.id, userId])
  const entry = tx.db.sealedEventEntries.key.find(key)
  if (entry?.status !== 'accepted' || entry.rosterSnapshot === undefined || entry.submittedAt === undefined) return null
  const roster = entry.rosterId ? tx.db.rosters.id.find(entry.rosterId) : null
  if (!roster || roster.userId !== userId) return null
  return {
    entry,
    roster,
    state: {
      submittedAt: safeNumber(entry.submittedAt),
      // An earlier answer still in the event table counts until the deploy's migration has moved it onto the roster.
      prompt: !roster.sharingDeclined && !answeredInSealedEvent(tx, roster) && roster.visibility !== 'public',
      roster: {
        id: roster.id,
        name: roster.name || entry.rosterName || 'Your saved roster',
        visibility: roster.visibility,
        updatedAt: safeNumber(roster.updatedAt),
      },
    },
  }
}

export const sealedEventRosterSharing = spacetime.procedure(
  { token: t.string(), eventToken: t.string(), userId: t.string() },
  t.string(),
  (ctx, { token, eventToken, userId }) =>
    operatorTx(ctx, (tx) => {
      const event = namedHost(tx, token, eventToken)?.event
      return productJson(event ? sealedEventRosterSharingState(tx, event, userId)?.state : null)
    }),
)

/** Accepts waiting requests in `sealedEventEntriesFor` order, oldest first, until the event's places run out, returning who got in. */
function admitWaiting(
  ctx: Context,
  entries: SealedEventEntryRow[],
  playerLimit: number | null,
  include: (entry: SealedEventEntryRow) => boolean,
) {
  const accepted = entries.filter((entry) => entry.status === 'accepted').length
  const waiting = entries.filter((entry) => entry.status === 'pending' && include(entry))
  const places = playerLimit === null ? waiting.length : Math.max(0, playerLimit - accepted)
  return waiting.slice(0, places).map((entry) => {
    ctx.db.sealedEventEntries.key.update({ ...entry, status: 'accepted' })
    return entry.userId
  })
}

/** The fields an entry's sealed list fills, all cleared. */
const UNSEALED = { rosterId: undefined, rosterName: undefined, rosterSnapshot: undefined, submittedAt: undefined }

/**
 * Unseals the lists of the allies an organizer moves an entrant away from, and returns who has to seal again. The
 * entrant read them as an ally and may face them next, so a list stays sealed only among the allies who could read it.
 */
function unsealAllies(ctx: Context, entry: SealedEventEntryRow, cleared: Partial<SealedEventEntryRow>) {
  if (entry.teamId === undefined) return []
  // The team's Force Disposition and Warlord were chosen for the line-up it had.
  clearTeamPicks(ctx, entry.eventId, new Set([entry.teamId]))
  const allies = sealedEventEntriesFor(ctx, entry.eventId).filter((row) => row.teamId === entry.teamId && row.userId !== entry.userId)
  for (const ally of allies) ctx.db.sealedEventEntries.key.update({ ...ally, ...cleared, ...UNSEALED })
  return allies.filter((ally) => ally.rosterSnapshot !== undefined).map((ally) => ally.userId)
}

function insertSealedEventEntry(ctx: Context, eventId: string, userId: string, status: 'accepted' | 'pending', now: number) {
  ctx.db.sealedEventEntries.insert({
    key: JSON.stringify([eventId, userId]),
    eventId,
    userId,
    status,
    joinedAt: BigInt(now),
    ...UNSEALED,
    requiredLimit: undefined,
    teamId: undefined,
    droppedAt: undefined,
    checkedInAt: undefined,
    squadId: undefined,
    unsealedAt: undefined,
  })
}

function sealedEventCommandInput<S extends z.ZodType>(inputSchema: S, value: unknown): z.output<S> {
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success)
    throw new SenderError(
      `Invalid sealed event command: ${parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join(', ')}`,
    )
  return parsed.data
}

const sealedEventTimeInput = z.number().int().nonnegative()
const sealedEventRosterLimitInput = z.number().int().positive().max(10_000)
const sealedEventMemberLimitInput = z.number().int().min(SEALED_EVENT_MEMBER_MIN).max(SEALED_EVENT_MEMBER_MAX)
const sealedEventFormatInput = z.enum(TABLE_SHAPES)
const sealedEventRoundsInput = z.number().int().min(1).max(SWISS_ROUNDS_MAX).nullable()
/** A team tournament's team size and how a team match is won; null pairs players one by one. */
const sealedEventTeamsInput = squadRuleSchema.nullable()
const sealedEventPointsBudgetInput = z.number().int().min(POINTS_BUDGET_MIN).max(POINTS_BUDGET_MAX).nullable()
const sealedEventScheduleInput = z.object({ playsAt: sealedEventTimeInput.nullable(), sealBy: sealedEventTimeInput.nullable() })

/** A duel's own points total, or none when it matches the battle size or the format takes no override. */
function sealedEventPointsBudget(format: string | null, rosterLimit: number | null, budget: number | null) {
  if (budget === null || rosterLimit === null || budget === rosterLimit) return { budget: undefined }
  if (format !== '1v1' || pointsBudgetError(rosterLimit, budget)) return null
  return { budget }
}
const sealedEventArmyPointsInput = z.number().int().min(1).max(POINTS_BUDGET_MAX).nullable()
const sealedEventRuleInput = z.object({
  format: sealedEventFormatInput,
  rosterLimit: sealedEventRosterLimitInput,
  allowances: sealedEventAllowancesSchema.optional(),
  // Absent from an older client, which leaves the event's pairing and points as they stand.
  rounds: sealedEventRoundsInput.optional(),
  teams: sealedEventTeamsInput.optional(),
  pointsBudget: sealedEventPointsBudgetInput.optional(),
  soloPoints: sealedEventArmyPointsInput.optional(),
  allyPoints: sealedEventArmyPointsInput.optional(),
  sharedPoints: z.boolean().optional(),
})

/** An event's format, size and points per army, as the sealed event rules read them. */
const eventPoints = (event: SealedEventRow) => ({
  format: (event.format ?? null) as TableShape | null,
  rosterLimit: event.rosterLimit ?? null,
  soloPoints: event.soloPoints ?? null,
  allyPoints: event.allyPoints ?? null,
  sharedPoints: event.sharedPoints ?? false,
})

type SealedBuilt = NonNullable<Roster['built']>

/** Why a sealed list cannot take its team seat; a pair that shares points reads it beside the partner's sealed list. */
function teamSeatRefusal(event: SealedEventRow, entry: SealedEventEntryRow, built: SealedBuilt, partner: SealedBuilt | null) {
  const seat = { requiredLimit: entry.requiredLimit ?? null, teamId: entry.teamId ?? null }
  const points = sealedEventEntryPoints(eventPoints(event), seat)
  if (points === null) return { refusal: 'wrong-limit' as const, points: null }
  const pair = sealedEventSharesPoints(eventPoints(event), seat) ? { partner } : undefined
  const refusal = sealedEventSeatRefusal(built, event.rosterLimit!, points, pair)
  // What the list may spend: its seat's points, or what its pair has left beside the partner's list.
  return { refusal, points: pair ? points * 2 - (partner ? pointsSpent(partner) : 0) : points }
}

/** The sealed list of an entrant's partner in a fixed pair, or null before it has one. */
function partnerBuilt(entries: readonly SealedEventEntryRow[], entry: SealedEventEntryRow) {
  if (entry.teamId === undefined) return null
  const partner = entries.find(
    (row) => row.userId !== entry.userId && row.teamId === entry.teamId && row.status === 'accepted' && row.rosterSnapshot !== undefined,
  )
  return rosterSnapshotOrNull(partner?.rosterSnapshot)?.built ?? null
}

/** Whether every sealed list still meets the event's allowances and, once seated at a team event, its points. */
function sealedListsFit(event: SealedEventRow, entries: readonly SealedEventEntryRow[]) {
  const allowances = sealedEventAllowances(event)
  return entries.every((entry) => {
    if (entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return true
    const sealed = rosterSnapshotOrNull(entry.rosterSnapshot)
    if (!sealed?.built || sealedEventAllowanceRefusal(sealed, allowances)) return false
    if (!sealedEventWarlordWaived(sealed, allowances) && !sealedEventWarlordValid(sealed)) return false
    const seat = { requiredLimit: entry.requiredLimit ?? null, teamId: entry.teamId ?? null }
    if (sealedEventEntryPoints(eventPoints(event), seat) === null) return true
    return teamSeatRefusal(event, entry, sealed.built, partnerBuilt(entries, entry)).refusal === null
  })
}

/** Null for an event created before allowances were recorded. */
const sealedEventAllowances = (event: SealedEventRow) =>
  event.allowances === undefined ? null : parseSealedEventAllowances(event.allowances)
/** A tournament's own details; a hidden-list game has none. */
const sealedEventDetailsInput = z.object({
  name: z.string().max(100),
  description: z.string().max(2_000),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
  playerLimit: sealedEventMemberLimitInput.nullable(),
})

/** Opens every sealed list of an unrevealed event for `actorId`, or says why it cannot, checking the rosters themselves beyond the checklist. */
function revealSealedEvent(tx: Context, event: SealedEventRow, now: number, actorId: string) {
  const all = sealedEventEntriesFor(tx, event.id)
  const sealBy = event.sealBy === undefined ? null : safeNumber(event.sealBy)
  // Past the roster deadline only those who sealed in time play, so the rest neither hold up the reveal nor join it.
  const entries = all.filter(
    (entry) => entry.status === 'accepted' && (!sealedEventSealingClosed({ sealBy }, now) || entry.rosterSnapshot !== undefined),
  )
  const checks = sealedEventRevealChecklist(
    {
      format: (event.format ?? null) as TableShape | null,
      rosterLimit: event.rosterLimit ?? null,
      sealBy,
      teams: event.teamSize === undefined ? null : { size: event.teamSize },
    },
    sealedEventRevealEntries(tx, event.id, all),
    now,
  )
  if (!checks.every((check) => check.done)) return { outcome: 'not-ready' as const }
  let snapshots: Roster[] = []
  if (event.format !== undefined) {
    try {
      snapshots = entries.map((entry) => parseRosterSnapshot(entry.rosterSnapshot!))
    } catch {
      return { outcome: 'not-ready' as const }
    }
  }
  const allowances = sealedEventAllowances(event)
  if (
    event.format !== undefined &&
    snapshots.some((snapshot) => !sealedEventWarlordWaived(snapshot, allowances) && !sealedEventWarlordValid(snapshot, true))
  )
    return { outcome: 'invalid-warlords' as const, format: event.format }
  if (
    event.format !== undefined &&
    entries.some((entry, index) => {
      const format = event.format as TableShape
      const required = requiredSealedEventRosterLimit(format, event.rosterLimit ?? null, entry.requiredLimit ?? null, entry.teamId ?? null)
      const built = snapshots[index]!.built
      if (required === null || !built) return true
      if (format === '1v1') return built.limit !== required
      return teamSeatRefusal(event, entry, built, partnerBuilt(entries, entry)).refusal !== null
    })
  )
    return { outcome: 'not-ready' as const }
  for (const entry of all.filter((row) => row.status === 'pending')) tx.db.sealedEventEntries.key.update({ ...entry, status: 'rejected' })
  // The deadline left these out of play, so they leave their teams, and a team none of whose players sealed is never paired.
  // They leave the event too: an entry still accepted could seal now, against every list the reveal shows.
  for (const entry of all.filter((row) => row.status === 'accepted' && row.rosterSnapshot === undefined))
    tx.db.sealedEventEntries.key.update({ ...leaveSquad(tx, entry), status: 'rejected' })
  // Recorded outright, so the card a pair agreed on by default survives one of its lists being unsealed.
  for (const team of eventTeams(tx, event.id, all)) {
    if (team.disposition) setTeamPick(tx, event.id, team.id, team.disposition)
    if (team.warlord) setTeamWarlord(tx, event.id, team.id, team.warlord)
  }
  tx.db.sealedEvents.id.update({ ...event, revealedAt: BigInt(now), revealedBy: actorId })
  return { outcome: 'revealed' as const, entrantIds: entries.map((entry) => entry.userId) }
}

function sealedEventRevealEntries(ctx: Context, eventId: string, entries: SealedEventEntryRow[]) {
  const teams = eventTeams(ctx, eventId, entries)
  const owing = new Set(teams.flatMap((team) => (team.owed ? team.userIds : [])))
  const leaderless = new Set(teams.flatMap((team) => (team.warlordOwed ? team.userIds : [])))
  return entries.map((entry) => ({
    userId: entry.userId,
    status: entry.status as SealedEventEntryStatus,
    submitted: entry.rosterSnapshot !== undefined,
    requiredLimit: entry.requiredLimit ?? null,
    teamId: entry.teamId ?? null,
    squadId: entry.squadId ?? null,
    dispositionOwed: owing.has(entry.userId),
    warlordOwed: leaderless.has(entry.userId),
  }))
}

/** An event's fixed pairs with the card each plays, from their sealed lists and the picks recorded for them. */
function eventTeams(ctx: Context, eventId: string, entries: SealedEventEntryRow[]) {
  const picks = new Map(Array.from(ctx.db.sealedEventTeams.eventId.filter(eventId), (row) => [row.teamId, row.disposition]))
  const warlords = new Map(Array.from(ctx.db.sealedEventTeamWarlords.eventId.filter(eventId), (row) => [row.teamId, row.userId]))
  return sealedEventTeams(
    entries.map((entry) => ({
      userId: entry.userId,
      status: entry.status as SealedEventEntryStatus,
      teamId: entry.teamId ?? null,
      roster: entry.teamId ? rosterSnapshotOrNull(entry.rosterSnapshot) : null,
    })),
    picks,
    warlords,
  )
}

function setTeamPick(ctx: Context, eventId: string, teamId: string, disposition: string) {
  const key = JSON.stringify([eventId, teamId])
  const row = { key, eventId, teamId, disposition }
  if (ctx.db.sealedEventTeams.key.find(key)) ctx.db.sealedEventTeams.key.update(row)
  else ctx.db.sealedEventTeams.insert(row)
}

function setTeamWarlord(ctx: Context, eventId: string, teamId: string, userId: string) {
  const key = JSON.stringify([eventId, teamId])
  const row = { key, eventId, teamId, userId }
  if (ctx.db.sealedEventTeamWarlords.key.find(key)) ctx.db.sealedEventTeamWarlords.key.update(row)
  else ctx.db.sealedEventTeamWarlords.insert(row)
}

function clearTeamPicks(ctx: Context, eventId: string, teamIds?: ReadonlySet<string>) {
  for (const row of Array.from(ctx.db.sealedEventTeams.eventId.filter(eventId)))
    if (!teamIds || teamIds.has(row.teamId)) ctx.db.sealedEventTeams.key.delete(row.key)
  for (const row of Array.from(ctx.db.sealedEventTeamWarlords.eventId.filter(eventId)))
    if (!teamIds || teamIds.has(row.teamId)) ctx.db.sealedEventTeamWarlords.key.delete(row.key)
}

export const sealedEventCommand = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => sealedEventCommandIn(tx, [payload])),
)

const groupDetailsInput = z.object({
  name: z.string().min(1).max(GROUP_NAME_MAX_LENGTH),
  description: z.string().max(GROUP_DESCRIPTION_MAX_LENGTH),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
})

const leagueSeed = z.number().int().min(0).max(GROUP_LEAGUE_SEED_MAX)

const groupCommandInput = z.discriminatedUnion('op', [
  groupDetailsInput.extend({ op: z.literal('create'), id: idInput, token: idInput, ownerId: idInput, now: sealedEventTimeInput }),
  groupDetailsInput.extend({ op: z.literal('update'), token: idInput, actorId: idInput }),
  z.object({ op: z.literal('delete'), token: idInput, actorId: idInput }),
  z.object({ op: z.literal('join'), token: idInput, userId: idInput, now: sealedEventTimeInput }),
  z.object({ op: z.literal('leave'), token: idInput, userId: idInput }),
  z.object({ op: z.literal('moderate'), token: idInput, actorId: idInput, userId: idInput, accept: z.boolean() }),
  z.object({ op: z.literal('remove'), token: idInput, actorId: idInput, userId: idInput }),
  z.object({ op: z.literal('set-admins'), token: idInput, actorId: idInput, userIds: z.array(idInput).max(GROUP_ADMIN_MAX) }),
  z.object({ op: z.literal('league-join'), token: idInput, userId: idInput, now: sealedEventTimeInput }),
  z.object({ op: z.literal('league-leave'), token: idInput, userId: idInput }),
  z.object({
    op: z.literal('league-draw'),
    token: idInput,
    actorId: idInput,
    leagueId: idInput,
    seed: leagueSeed,
    now: sealedEventTimeInput,
  }),
  z.object({
    op: z.literal('league-publish'),
    token: idInput,
    actorId: idInput,
    seed: leagueSeed,
    playerIds: z.array(idInput).max(GROUP_LEAGUE_PLAYERS_MAX),
    now: sealedEventTimeInput,
  }),
  z.object({
    op: z.literal('league-deadline'),
    token: idInput,
    actorId: idInput,
    round: z.number().int().min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
    deadline: sealedEventTimeInput.nullable(),
  }),
  z.object({ op: z.literal('league-delete'), token: idInput, actorId: idInput }),
  z.object({
    op: z.literal('league-next'),
    token: idInput,
    actorId: idInput,
    leagueId: idInput,
    seed: leagueSeed,
    /** Where the next league seals its lists, used only when this one sealed them; absent from a server released before. */
    eventId: idInput.optional(),
    eventToken: idInput.optional(),
    now: sealedEventTimeInput,
  }),
  z.object({ op: z.literal('league-clock'), token: idInput, actorId: idInput, minutes: clockLimitMinutes.nullable() }),
])

function groupMembersOf(ctx: Context, groupId: string) {
  return Array.from(ctx.db.groupMembers.groupId.filter(groupId)).sort(byJoined)
}

function groupMemberRows(ctx: Context, group: GroupRow) {
  return groupMembersOf(ctx, group.id).map((row) => ({
    userId: row.userId,
    status: row.status as GroupMemberStatus,
    role: row.role as GroupRole,
    joinedAt: row.joinedAt,
  }))
}

function insertGroupMember(ctx: Context, groupId: string, userId: string, status: GroupMemberStatus, now: number) {
  ctx.db.groupMembers.insert({ key: JSON.stringify([groupId, userId]), groupId, userId, status, role: 'member', joinedAt: BigInt(now) })
}

function groupCommandIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const input = decodePayload(groupCommandInput, payload, 'Invalid group command')
  if (input.op === 'create') {
    tx.db.groups.insert({
      id: input.id,
      token: input.token,
      ownerId: input.ownerId,
      name: input.name,
      description: input.description,
      visibility: input.visibility,
      admission: input.admission,
      createdAt: BigInt(input.now),
    })
    insertGroupMember(tx, input.id, input.ownerId, 'accepted', input.now)
    touchGroup(tx, input.id)
    return productJson('created')
  }
  const group = tx.db.groups.token.find(input.token)
  if (!group) return productJson('missing')
  const members = groupMemberRows(tx, group)
  const memberKey = (userId: string) => JSON.stringify([group.id, userId])

  if (input.op === 'join') {
    const existing = tx.db.groupMembers.key.find(memberKey(input.userId))
    if (existing) return productJson({ status: existing.status, organizerIds: [] })
    if (members.length >= GROUP_MEMBER_MAX) return productJson('full')
    const status = group.admission === 'automatic' ? 'accepted' : 'pending'
    insertGroupMember(tx, group.id, input.userId, status, input.now)
    touchGroup(tx, group.id)
    const organizerIds =
      status === 'pending' ? members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId) : []
    return productJson({ status, organizerIds })
  }
  if (input.op === 'leave') {
    if (input.userId === group.ownerId) return productJson('owner')
    if (!tx.db.groupMembers.key.find(memberKey(input.userId))) return productJson('missing')
    touchGroup(tx, group.id)
    tx.db.groupMembers.key.delete(memberKey(input.userId))
    leaveLeague(tx, group.id, input.userId)
    leaveHiddenListGames(tx, group, input.userId)
    resolveGroupRequests(tx, group, [input.userId])
    return productJson('left')
  }
  const league = tx.db.groupLeagues.groupId.find(group.id)
  if (input.op === 'league-join') {
    if (!league) return productJson('missing')
    // Players joining after publication sit this league out.
    if (league.publishedAt !== undefined) return productJson('published')
    if (!isGroupMember(tx, group.id, input.userId)) return productJson('forbidden')
    // A league that seals lists takes its players in as they seal.
    if (leagueGameHost(tx, group, league.id)) return productJson('seal')
    const key = leaguePlayerKey(league.id, input.userId)
    if (tx.db.groupLeaguePlayers.key.find(key)) return productJson('joined')
    if (leaguePlayers(tx, league.id).length >= GROUP_LEAGUE_PLAYERS_MAX) return productJson('full')
    tx.db.groupLeaguePlayers.insert({ key, leagueId: league.id, userId: input.userId, joinedAt: BigInt(input.now), withdrawn: false })
    touchGroup(tx, group.id)
    return productJson('joined')
  }
  if (input.op === 'league-leave') {
    if (!leaveLeague(tx, group.id, input.userId)) return productJson('missing')
    touchGroup(tx, group.id)
    return productJson('left')
  }

  const owner = input.actorId === group.ownerId
  if (!(input.op === 'delete' || input.op === 'set-admins' ? owner : isGroupOrganizer(group, members, input.actorId)))
    return productJson('forbidden')

  if (input.op === 'update') {
    tx.db.groups.id.update({
      ...group,
      name: input.name,
      description: input.description,
      visibility: input.visibility,
      admission: input.admission,
    })
    // Opening the door lets in everyone already waiting at it.
    const admitted = input.admission === 'automatic' ? members.filter((member) => member.status === 'pending') : []
    for (const member of admitted) {
      const row = tx.db.groupMembers.key.find(memberKey(member.userId))
      if (row) tx.db.groupMembers.key.update({ ...row, status: 'accepted' })
    }
    touchGroup(tx, group.id)
    const admittedIds = admitted.map((member) => member.userId)
    resolveGroupRequests(tx, group, admittedIds)
    return productJson({ admitted: admittedIds })
  }
  if (input.op === 'delete') {
    deleteGroup(tx, group)
    return productJson('deleted')
  }
  if (input.op === 'moderate') {
    const row = tx.db.groupMembers.key.find(memberKey(input.userId))
    if (!row || row.status !== 'pending') return productJson('missing')
    if (input.accept) tx.db.groupMembers.key.update({ ...row, status: 'accepted' })
    else tx.db.groupMembers.key.delete(row.key)
    touchGroup(tx, group.id)
    touchProduct(tx, input.userId, 'groups')
    resolveGroupRequests(tx, group, [input.userId])
    return productJson(input.accept ? 'accepted' : 'rejected')
  }
  if (input.op === 'remove') {
    const row = tx.db.groupMembers.key.find(memberKey(input.userId))
    if (!row) return productJson('missing')
    // Only the owner removes an admin, so admins cannot remove each other.
    if (input.userId === group.ownerId || (row.role === 'admin' && !owner)) return productJson('forbidden')
    touchGroup(tx, group.id)
    tx.db.groupMembers.key.delete(row.key)
    leaveLeague(tx, group.id, input.userId)
    leaveHiddenListGames(tx, group, input.userId)
    return productJson('removed')
  }
  if (input.op === 'league-draw') {
    // A published draw is fixed, so no fixture already played is ever drawn again.
    if (league?.publishedAt !== undefined) return productJson('published')
    if (league) tx.db.groupLeagues.id.update({ ...league, seed: input.seed })
    else
      tx.db.groupLeagues.insert({
        id: input.leagueId,
        groupId: group.id,
        seed: input.seed,
        createdAt: BigInt(input.now),
        publishedAt: undefined,
        deadlines: undefined,
        remindedDeadlines: undefined,
        clockLimitMinutes: undefined,
      })
    touchGroup(tx, group.id)
    return productJson('drawn')
  }
  if (input.op === 'league-publish') {
    if (!league) return productJson('missing')
    if (league.publishedAt !== undefined) return productJson('published')
    const players = leaguePlayers(tx, league.id).map((row) => row.userId)
    // What is published is the draw the organizer reviewed, not one a later join or redraw changed.
    if (input.seed !== league.seed || JSON.stringify(players.toSorted()) !== JSON.stringify(input.playerIds.toSorted()))
      return productJson('stale')
    if (players.length < GROUP_LEAGUE_PLAYERS_MIN) return productJson('too-few')
    // Publishing reveals a league's sealed lists, so every player must have one sealed and the reveal must hold.
    const game = leagueGameHost(tx, group, league.id)
    if (game) {
      const sealed = new Set(
        sealedEventEntriesFor(tx, game.event.id).flatMap((entry) =>
          entry.status === 'accepted' && entry.rosterSnapshot !== undefined ? [entry.userId] : [],
        ),
      )
      if (players.some((userId) => !sealed.has(userId))) return productJson('unsealed')
      // Only the league's players are revealed: an entry left by a member who never got in, such as a refused seal, is dropped.
      for (const entry of sealedEventEntriesFor(tx, game.event.id))
        if (!players.includes(entry.userId)) tx.db.sealedEventEntries.key.delete(entry.key)
      if (revealSealedEvent(tx, game.event, input.now, input.actorId).outcome !== 'revealed') return productJson('unsealed')
      touchEvent(tx, game)
    }
    for (const [index, tables] of leagueDraw(players, league.seed).entries())
      for (const [at, [aId, bId]] of tables.entries())
        tx.db.roundPairings.insert({
          key: JSON.stringify([league.id, index + 1, at + 1]),
          eventId: league.id,
          round: index + 1,
          table: at + 1,
          aId,
          bId: bId ?? undefined,
          battleId: undefined,
        })
    tx.db.groupLeagues.id.update({ ...league, publishedAt: BigInt(input.now) })
    touchGroup(tx, group.id)
    return productJson('published')
  }
  if (input.op === 'league-deadline') {
    if (league?.publishedAt === undefined) return productJson('missing')
    const rounds = Math.max(0, ...roundPairings(tx, league.id).map((pairing) => pairing.round))
    if (input.round > rounds) return productJson('missing')
    const saved = leagueDeadlines(league)
    const deadlines = Array.from({ length: rounds }, (_, index) => saved[index] ?? null)
    deadlines[input.round - 1] = input.deadline
    tx.db.groupLeagues.id.update({ ...league, deadlines: JSON.stringify(deadlines) })
    touchGroup(tx, group.id)
    return productJson('set')
  }
  if (input.op === 'league-clock') {
    if (!league) return productJson('missing')
    tx.db.groupLeagues.id.update({ ...league, clockLimitMinutes: input.minutes ?? undefined })
    fixClocks(tx, league.id, input.minutes, input.actorId)
    touchGroup(tx, group.id)
    return productJson('set')
  }
  if (input.op === 'league-delete') {
    if (!league) return productJson('missing')
    endLeague(tx, league)
    touchGroup(tx, group.id)
    return productJson('deleted')
  }
  if (input.op === 'league-next') {
    if (league?.publishedAt === undefined) return productJson('missing')
    const rows = leaguePlayers(tx, league.id)
    const withdrawn = new Set(rows.filter((row) => row.withdrawn).map((row) => row.userId))
    // Only a complete league moves on, so a stale page cannot end one whose last game has been reopened.
    if (
      roundPairings(tx, league.id).some(
        (pairing) =>
          pairing.bId !== undefined && !withdrawn.has(pairing.aId) && !withdrawn.has(pairing.bId) && !pairingFinished(tx, pairing),
      )
    )
      return productJson('unfinished')
    // The next league opens as a draft, so nothing is played until an organizer reviews and publishes its draw.
    const players = rows.filter((row) => !row.withdrawn && isGroupMember(tx, group.id, row.userId))
    const sealed = leagueGameHost(tx, group, league.id)
    if (sealed && (input.eventId === undefined || input.eventToken === undefined)) return productJson('missing')
    endLeague(tx, league)
    tx.db.groupLeagues.insert({
      id: input.leagueId,
      groupId: group.id,
      seed: input.seed,
      createdAt: BigInt(input.now),
      publishedAt: undefined,
      deadlines: undefined,
      remindedDeadlines: undefined,
      clockLimitMinutes: league.clockLimitMinutes,
    })
    // A league that sealed lists seals again on the same terms, and its players join by sealing new ones.
    if (sealed && input.eventId !== undefined && input.eventToken !== undefined) {
      const createdAt = BigInt(input.now)
      tx.db.sealedEvents.insert({
        ...sealed.event,
        id: input.eventId,
        token: input.eventToken,
        createdAt,
        revealedAt: undefined,
        revealedBy: undefined,
        remindedAt: undefined,
        roundEndsAt: undefined,
      })
      tx.db.hiddenListGames.insert({
        ...sealed.game,
        eventId: input.eventId,
        creatorId: input.actorId,
        createdAt,
        supersededAt: undefined,
        leagueId: input.leagueId,
      })
    } else
      for (const row of players)
        tx.db.groupLeaguePlayers.insert({ ...row, key: leaguePlayerKey(input.leagueId, row.userId), leagueId: input.leagueId })
    touchGroup(tx, group.id)
    return productJson('drawn')
  }
  const userIds = new Set(input.userIds)
  if (
    [...userIds].some(
      (userId) => userId === group.ownerId || !members.some((member) => member.userId === userId && member.status === 'accepted'),
    )
  )
    return productJson('not-members')
  const added: string[] = []
  for (const member of members) {
    if (member.userId === group.ownerId) continue
    const role = userIds.has(member.userId) ? 'admin' : 'member'
    if (role === member.role) continue
    if (role === 'admin') added.push(member.userId)
    const row = tx.db.groupMembers.key.find(memberKey(member.userId))
    if (row) tx.db.groupMembers.key.update({ ...row, role })
  }
  touchGroup(tx, group.id)
  return productJson({ added })
}

export const groupCommand = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => groupCommandIn(tx, [payload])),
)

/**
 * Takes every league round whose deadline reminder is due and records it as sent in the same transaction, so a reminder
 * goes out once however many servers ask. Answers who to remind in each: both players of every game still open or being
 * played. A round with nobody left to remind is still recorded.
 */
export const claimLeagueDeadlineReminders = spacetime.procedure({}, t.string(), (ctx) =>
  operatorTx(ctx, (tx) => {
    const now = safeNumber(nowMs(tx))
    const reminders: { groupToken: string; round: number; recipientIds: string[] }[] = []
    for (const league of Array.from(tx.db.groupLeagues.iter())) {
      if (league.publishedAt === undefined || league.deadlines === undefined) continue
      const deadlines = leagueDeadlines(league)
      const reminded = leagueRounds(league.remindedDeadlines)
      const due = deadlines.map((deadline, index) => leagueDeadlineReminderDue(deadline, reminded[index] ?? null, now))
      if (!due.includes(true)) continue
      const group = tx.db.groups.id.find(league.groupId)
      if (!group) continue
      const playing = new Set(leaguePlayers(tx, league.id).flatMap((row) => (row.withdrawn ? [] : [row.userId])))
      const recipients = new Map<number, string[]>()
      for (const fixture of roundPairings(tx, league.id)) {
        if (!due[fixture.round - 1]) continue
        const battle = fixture.battleId === undefined ? null : ({ status: pairingFinished(tx, fixture) ? 'finished' : 'playing' } as const)
        const status = leagueFixtureStatus({ aId: fixture.aId, bId: fixture.bId ?? null, battle }, (userId) => playing.has(userId))
        if (leagueFixtureUnfinished(status))
          recipients.set(fixture.round, [...(recipients.get(fixture.round) ?? []), fixture.aId, fixture.bId!])
      }
      for (const [round, recipientIds] of recipients) reminders.push({ groupToken: group.token, round, recipientIds })
      tx.db.groupLeagues.id.update({
        ...league,
        remindedDeadlines: JSON.stringify(deadlines.map((deadline, index) => (due[index] ? deadline : (reminded[index] ?? null)))),
      })
    }
    return productJson(reminders)
  }),
)

export const groupByToken = spacetime.procedure({ token: t.string() }, t.string(), (ctx, { token }) =>
  operatorTx(ctx, (tx) => {
    if (token.length > MAX_ID_LENGTH) throw new SenderError('Invalid group token')
    const group = tx.db.groups.token.find(token)
    if (!group) return productJson(null)
    return productJson({
      group,
      members: groupMemberRows(tx, group),
      games: hiddenListGameHosts(tx, group).map((host) => {
        const { event } = host
        return {
          token: event.token,
          createdAt: event.createdAt,
          pastAt: gamePastAt(tx, host),
          revealedAt: event.revealedAt ?? null,
          playsAt: event.playsAt ?? null,
          sealBy: event.sealBy ?? null,
          format: event.format ?? null,
          rosterLimit: event.rosterLimit ?? null,
          pointsBudget: event.pointsBudget ?? null,
          soloPoints: event.soloPoints ?? null,
          allyPoints: event.allyPoints ?? null,
          sharedPoints: event.sharedPoints ?? false,
          players: sealedEventEntriesFor(tx, event.id)
            .filter((entry) => entry.status === 'accepted')
            .map((entry) => ({
              userId: entry.userId,
              sealed: entry.rosterSnapshot !== undefined,
              teamId: entry.teamId ?? null,
              requiredLimit: entry.requiredLimit ?? null,
            })),
          played: playedPairs(tx, event.id),
          battles: Array.from(tx.db.eventBattles.eventId.filter(event.id)).length,
          playing: unfinishedPlayers(tx, event.id),
        }
      }),
      league: leagueRecord(tx, group),
      battlesRevision: groupBattlesRevision(tx, group.id),
      pastLeagues: Array.from(tx.db.pastGroupLeagues.groupId.filter(group.id))
        .sort((one, other) => Number(other.endedAt - one.endedAt))
        .map((past) => ({
          id: past.id,
          publishedAt: past.publishedAt,
          endedAt: past.endedAt,
          players: JSON.parse(past.players) as { userId: string; withdrawn: boolean }[],
          game: leagueGameView(tx, group, past.id),
          fixtures: roundPairings(tx, past.id).map((pairing) => pairingView(tx, pairing)),
        })),
    })
  }),
)

/**
 * The side a player of a group's team game is held to: one they left, or the one they sit on, while an ally there had
 * a sealed list. They could read that list, so they play on that side or not at all.
 */
function heldSide(ctx: Context, event: SealedEventRow, userId: string, entry: SealedEventEntryRow | undefined) {
  const left = z.record(z.string(), z.string()).parse(JSON.parse(event.sideLocks ?? '{}'))[userId]
  if (left !== undefined || entry?.teamId === undefined) return left
  const beside = sealedEventEntriesFor(ctx, event.id).some(
    (row) => row.teamId === entry.teamId && row.userId !== userId && row.rosterSnapshot !== undefined,
  )
  return beside ? entry.teamId : undefined
}

/** Records the side a player leaving their seat is held to, so it outlasts the entry. */
function holdToSide(ctx: Context, event: SealedEventRow, entry: SealedEventEntryRow) {
  const held = heldSide(ctx, event, entry.userId, entry)
  if (held === undefined) return
  const locks = z.record(z.string(), z.string()).parse(JSON.parse(event.sideLocks ?? '{}'))
  ctx.db.sealedEvents.id.update({
    ...ctx.db.sealedEvents.id.find(event.id)!,
    sideLocks: JSON.stringify({ ...locks, [entry.userId]: held }),
  })
}

/** The seat a side of a group's team game names. */
function hiddenListGameSeat(format: string | undefined, rosterLimit: number | undefined, side: (typeof HIDDEN_LIST_GAME_SIDES)[number]) {
  if (rosterLimit === undefined) return null
  const allied = alliedSealedEventRosterLimit(rosterLimit)
  if (format === '2v1' && side === 'solo') return { teamId: undefined, requiredLimit: rosterLimit, places: 1 }
  if (format === '2v1' && side === 'pair') return { teamId: 'pair', requiredLimit: allied, places: 2 }
  if (format === '2v2' && (side === 'team-1' || side === 'team-2')) return { teamId: side, requiredLimit: allied, places: 2 }
  return null
}

/** Everyone seated at one of an event's battles that has not ended yet. */
function unfinishedPlayers(ctx: Context, eventId: string) {
  const players = new Set<string>()
  for (const row of ctx.db.eventBattles.eventId.filter(eventId)) {
    if (!ctx.db.battles.id.find(row.battleId) || finishedAt(ctx, row.battleId) !== null) continue
    for (const seat of ctx.db.battleUsers.battleId.filter(row.battleId)) players.add(seat.userId)
  }
  return [...players]
}

/** Which entrants have already started a battle against each other in an event, as sorted id pairs. */
function playedPairs(ctx: Context, eventId: string) {
  const pairs = new Set<string>()
  for (const row of ctx.db.eventBattles.eventId.filter(eventId)) {
    const seats = Array.from(ctx.db.battleUsers.battleId.filter(row.battleId))
    for (const one of seats)
      for (const other of seats)
        if (one.side !== other.side && one.userId < other.userId) pairs.add(JSON.stringify([one.userId, other.userId]))
  }
  return [...pairs].map((pair) => JSON.parse(pair) as [string, string])
}

/** Public groups and every group a player owns, belongs to, or has asked to join, their own first. */
export const groupsVisibleTo = spacetime.procedure({ userId: t.string(), limit: t.u32() }, t.string(), (ctx, { userId, limit }) =>
  operatorTx(ctx, (tx) => {
    if (userId.length > MAX_ID_LENGTH || limit < 1 || limit > 100) throw new SenderError('Invalid group list')
    const own = new Map(userId ? Array.from(tx.db.groupMembers.userId.filter(userId), (row) => [row.groupId, row] as const) : [])
    const groups = []
    let scanned = 0
    for (const group of tx.db.groups.iter()) {
      if (++scanned > 100_000) throw new SenderError('Group list is too large')
      if (group.visibility === 'public' || own.has(group.id)) groups.push(group)
    }
    groups.sort((a, b) => Number(own.has(b.id)) - Number(own.has(a.id)) || Number(b.createdAt - a.createdAt))
    return productJson(
      groups.slice(0, limit).map((group) => {
        const members = groupMemberRows(tx, group)
        const ownMember = own.get(group.id)
        return {
          group,
          adminIds: members.filter((member) => member.role === 'admin').map((member) => member.userId),
          memberCount: members.filter((member) => member.status === 'accepted').length,
          ...groupActivity(tx, group.id),
          ownMember: ownMember ? { status: ownMember.status, role: ownMember.role } : null,
        }
      }),
    )
  }),
)

/** The group a battle counts for, and the groups it could, for its setup. */
export const battleGroups = spacetime.procedure({ battleId: t.string() }, t.string(), (ctx, { battleId }) =>
  operatorTx(ctx, (tx) => {
    if (battleId.length > MAX_ID_LENGTH) throw new SenderError('Invalid battle')
    const summary = (group: GroupRow) => ({ id: group.id, token: group.token, name: group.name, visibility: group.visibility })
    const currentId = tx.db.groupBattles.battleId.find(battleId)?.groupId
    const current = currentId ? tx.db.groups.id.find(currentId) : undefined
    return productJson({
      current: current ? summary(current) : null,
      options: battleGroupIds(tx, battleData(tx, battleId).seats).flatMap((groupId) => {
        const group = tx.db.groups.id.find(groupId)
        return group ? [summary(group)] : []
      }),
    })
  }),
)

/** Saved actions replay through the same functions as live calls, so arguments arrive untyped. */
const textArg = z.string().max(2_000_000)
const timestampArg = z.preprocess(
  (value) => (typeof value === 'bigint' ? safeNumber(value) : value),
  z.number().int().nonnegative().transform(BigInt),
)

type BattleSeat = { id: string; side: number; guestName?: string }

/** Seats a new battle and writes its opening commands, each refused against the state those before it leave. */
function insertBattle(
  ctx: Context,
  { id, token, now, by, seats }: { id: string; token: string; now: number; by: string; seats: readonly BattleSeat[] },
  initialCommands: readonly Command[],
  refusal: (state: BattleState, command: Command) => string | null,
  times: readonly number[] = [],
) {
  ctx.db.battles.insert({ id, token, createdAt: BigInt(now) })
  for (const [index, seat] of seats.entries()) {
    ctx.db.battleUsers.insert({
      key: JSON.stringify([id, seat.id]),
      battleId: id,
      userId: seat.id,
      side: seat.side,
      joinedAt: BigInt(now + index),
      guestName: seat.guestName,
      claimedSeat: undefined,
    })
    touchProduct(ctx, seat.id, 'battles', 'onboarding')
  }
  touchBattle(ctx, id)
  // A copied battle arrives finished, so it can change the leaderboard.
  if (initialCommands.length) touchPublic(ctx, 'standings')
  touchAdmin(ctx)
  const log: LoggedCommand[] = []
  for (const [index, command] of initialCommands.entries()) {
    const refused = refusal(
      reduceBattle(
        seats.map((seat) => seat.id),
        log,
        seats.map((seat) => seat.side),
      ),
      command,
    )
    if (refused) throw new SenderError(`new battle command was refused: ${refused}`)
    const seq = index + 1
    const at = Math.max(now, times[index] ?? now, log.at(-1)?.at ?? now)
    ctx.db.commands.insert({
      key: JSON.stringify([id, seq]),
      battleId: id,
      seq,
      userId: by,
      at: BigInt(at),
      body: JSON.stringify(command),
    })
    log.push({ seq, by, at, command })
  }
}

function createBattleIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const battle = decodePayload(newBattle, payload, 'Invalid battle')
  const { id, token, userId, allyIds, opponentIds, guestNames, initialCommands, now, imported, draft } = battle
  if (draft) {
    if (allyIds.length || opponentIds.length || guestNames.length || imported || battle.fixtureKey !== undefined)
      throw new SenderError('Invalid battle seats')
    const untouched = untouchedDraft(tx, userId, initialCommands)
    if (untouched) return productJson(battleData(tx, untouched))
  }
  const seats: BattleSeat[] = [
    { id: userId, side: 0 },
    ...allyIds.map((seatId) => ({ id: seatId, side: 0 })),
    ...opponentIds.map((seatId) => ({ id: seatId, side: 1 })),
    ...guestNames.map((guestName, at) => ({ id: guestSeatId(id, at), side: 1, guestName })),
  ]
  if (
    seats.length > 4 ||
    (!draft && !seats.some((seat) => seat.side === 1)) ||
    [userId, ...allyIds, ...opponentIds].some(isGuestSeat) ||
    new Set(seats.map((seat) => seat.id)).size !== seats.length
  )
    throw new SenderError('Invalid battle seats')
  if (imported) {
    const [importer, opponent] = imported.players.map((player) => externalPlayerKey(imported.source, player))
    if (
      seats.length !== 2 ||
      !guestNames.length ||
      battle.fixtureKey !== undefined ||
      imported.times.length !== initialCommands.length ||
      tx.db.externalAccounts.key.find(importer!)?.userId !== userId
    )
      throw new SenderError('Invalid imported battle')
    const key = JSON.stringify([imported.source, imported.sourceId])
    if (tx.db.battleImports.key.find(key)) throw new SenderError('Battle already imported')
    insertBattle(
      tx,
      { id, token, now, by: userId, seats },
      initialCommands,
      (state, command) => importedCommandRefusal(state, userId, command),
      imported.times,
    )
    tx.db.battleImports.insert({ battleId: id, key })
    for (const [at, player] of [importer!, opponent!].entries())
      tx.db.importedSeats.insert({ key: JSON.stringify([id, seats[at]!.id]), battleId: id, player })
    // An opponent who proved the source account is theirs plays their own seat from the start.
    const linked = tx.db.externalAccounts.key.find(opponent!)?.userId
    if (linked && linked !== userId) seatExternalPlayer(tx, opponent!, linked, id)
    return productJson(battleData(tx, id))
  }
  const opened = battle.fixtureKey === undefined ? undefined : openFixture(tx, battle.fixtureKey, battle)
  const sealedLeague = opened && tx.db.groups.id.find(opened.league.groupId)
  // A league that sealed lists plays its fixtures with them, through its game's battles alone.
  if (sealedLeague && leagueGameHost(tx, sealedLeague, opened.league.id)) throw new SenderError(NOT_A_FIXTURE)
  // A hidden-list game started from its group is tagged at birth, for players who all belong to it.
  insertBattle(
    tx,
    { id, token, now, by: userId, seats },
    initialCommands,
    (state, command) =>
      validate(state, userId, command, command.kind === 'fix-clock' && opened !== undefined) ??
      (command.kind === 'set-battle-group' && command.groupId && !battleGroupIds(tx, battleData(tx, id).seats).includes(command.groupId)
        ? GROUP_MEMBERS_ONLY
        : null),
  )
  if (initialCommands.some((command) => command.kind === 'set-battle-group')) indexGroupBattle(tx, id)
  if (draft) tx.db.battleDrafts.insert({ battleId: id, userId, listed: false })
  if (opened) {
    const { fixture, league } = opened
    tx.db.roundPairings.key.update({ ...fixture, battleId: id })
    tx.db.eventBattles.insert({ battleId: id, eventId: league.id })
    // The server built the fixture's clock from an earlier read, so the league's limit now is the one that holds.
    fixClock(tx, id, league.clockLimitMinutes ?? null, userId)
    touchGroup(tx, league.groupId)
  }
  return productJson(battleData(tx, id))
}

function removeBattleIn(tx: Context, args: unknown[]) {
  const [battleId, userId] = z.tuple([textArg, textArg]).parse(args)
  const opener = Array.from(tx.db.battleUsers.battleId.filter(battleId))
    .filter((seat) => seat.side === 0)
    .sort((left, right) => (left.joinedAt > right.joinedAt ? 1 : left.joinedAt < right.joinedAt ? -1 : 0))[0]
  if (!opener || opener.userId !== userId) return false
  // Deleting a tournament result changes the standings as reopening it does, so the same lock holds once a later round
  // is paired. A league pairs every round at once, and its players replay a fixture by deleting it.
  const link = finishedAt(tx, battleId) === null ? undefined : tx.db.eventBattles.battleId.find(battleId)
  const swiss = link && tx.db.sealedEvents.id.find(link.eventId) ? swissTable(tx, battleId) : null
  if (swiss && swissResultLocked({ ...swiss, isOrganizer: swiss.organizerIds.includes(userId) })) return false
  deleteBattle(tx, battleId)
  return true
}

/** The player who opened a battle: the first to sit on its first side. */
function battleOpener(ctx: Context, battleId: string) {
  return Array.from(ctx.db.battleUsers.battleId.filter(battleId))
    .filter((seat) => seat.side === 0)
    .sort((left, right) => (left.joinedAt > right.joinedAt ? 1 : left.joinedAt < right.joinedAt ? -1 : 0))[0]?.userId
}

/** The draft a player opened with these same settings and has done nothing with yet, which starting another reuses rather than piling up. */
function untouchedDraft(ctx: Context, userId: string, initialCommands: readonly Command[]) {
  const opening = initialCommands.map((command) => JSON.stringify(command))
  for (const { battleId } of ctx.db.battleDrafts.userId.filter(userId)) {
    const seats = Array.from(ctx.db.battleUsers.battleId.filter(battleId))
    const commands = Array.from(ctx.db.commands.battleId.filter(battleId), (command) => command.body)
    if (seats.length === 1 && JSON.stringify(commands) === JSON.stringify(opening) && !ctx.db.battleInvites.battleId.find(battleId))
      return battleId
  }
  return undefined
}

/** Lists a draft once every place is filled and every army chosen, and says whether that is the first time it is listed. */
function settleDraft(ctx: Context, battleId: string) {
  const draft = ctx.db.battleDrafts.battleId.find(battleId)
  if (!draft || stillFilling(battleState(ctx, battleId).state)) return false
  ctx.db.battleDrafts.battleId.delete(battleId)
  retireBattleInvite(ctx, battleId)
  for (const seat of ctx.db.battleUsers.battleId.filter(battleId)) touchProduct(ctx, seat.userId, 'battles', 'onboarding')
  touchBattle(ctx, battleId)
  return !draft.listed
}

/** A seated account rather than a seat the table plays, which is who may share a battle's link. */
function seatedAccount(ctx: Context, battleId: string, userId: string) {
  const seat = ctx.db.battleUsers.key.find(JSON.stringify([battleId, userId]))
  return Boolean(seat && seat.guestName === undefined && !ctx.db.practiceOpponents.userId.find(userId))
}

const seatPlayer = z.strictObject({
  battleId: idInput,
  userId: idInput,
  side: z.union([z.literal(0), z.literal(1)]),
  /** Who seats them: the player themselves through the battle's link, or its opener seating a practice opponent they play. */
  by: idInput,
  invite: idInput.optional(),
  now: z.number().int().nonnegative(),
})

/** Seats an account in one of a battle's open places, or says why not. */
function seatPlayerIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const input = decodePayload(seatPlayer, payload, 'Invalid seat')
  if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
  if (!tx.db.battles.id.find(input.battleId)) return productJson('missing')
  if (input.by === input.userId) {
    const invite = tx.db.battleInvites.battleId.find(input.battleId)
    if (!invite || invite.invite !== input.invite) return productJson('missing')
  } else if (battleOpener(tx, input.battleId) !== input.by || !tx.db.practiceOpponents.userId.find(input.userId))
    return productJson('not-yours')
  const { seats, state } = battleState(tx, input.battleId)
  if (seats.some((seat) => seat.id === input.userId)) return productJson('seated')
  if (state.status !== 'setup') return productJson('started')
  if (!openPlaces(state)[input.side]) return productJson('full')
  tx.db.battleUsers.insert({
    key: JSON.stringify([input.battleId, input.userId]),
    battleId: input.battleId,
    userId: input.userId,
    side: input.side,
    joinedAt: BigInt(input.now),
    guestName: undefined,
    claimedSeat: undefined,
  })
  const invite = tx.db.battleInvites.battleId.find(input.battleId)
  if (invite?.invitedIds.includes(input.userId))
    tx.db.battleInvites.battleId.update({ ...invite, invitedIds: invite.invitedIds.filter((id) => id !== input.userId) })
  for (const seat of [...seats, { id: input.userId }]) touchProduct(tx, seat.id, 'battles', 'onboarding')
  resolveBattleNotices(tx, input.battleId, [input.userId])
  touchBattle(tx, input.battleId)
  settleDraft(tx, input.battleId)
  return productJson('joined')
}

/**
 * The opener takes a player back out of a battle that has not started, leaving their place open again. A battle
 * already listed goes back to being a draft until the place fills again.
 */
function removeBattlePlayerIn(tx: Context, args: unknown[]) {
  const [battleId, by, userId] = z.tuple([textArg, textArg, textArg]).parse(args)
  if (battleOpener(tx, battleId) !== by || by === userId) return false
  const seat = tx.db.battleUsers.key.find(JSON.stringify([battleId, userId]))
  if (!seat || seat.guestName !== undefined) return false
  // Only a battle started alone has places to reopen: one that named its players, such as a league fixture, keeps
  // them even if a later setup change counts places. One that has begun keeps its players too.
  const opening = tx.db.commands.key.find(JSON.stringify([battleId, 1]))
  if (!opening || !(JSON.parse(opening.body) as { places?: unknown }).places || battleState(tx, battleId).state.status !== 'setup')
    return false
  touchBattleSeats(tx, battleId)
  for (const player of tx.db.battleUsers.battleId.filter(battleId)) touchProduct(tx, player.userId, 'battles', 'onboarding')
  tx.db.battleUsers.key.delete(seat.key)
  // The link they joined through would let them straight back in, so the creator shares a new one.
  retireBattleInvite(tx, battleId)
  if (!tx.db.battleDrafts.battleId.find(battleId)) tx.db.battleDrafts.insert({ battleId, userId: by, listed: true })
  touchBattle(tx, battleId)
  return true
}

/** The battle's link, made the first time a seated player shares it, with any friend they invite through it. */
function battleInviteIn(tx: Context, args: unknown[]) {
  const [battleId, by, invite, inviteeId] = z.tuple([textArg, textArg, textArg, textArg.optional()]).parse(args)
  if (!seatedAccount(tx, battleId, by) || !validId(invite) || (inviteeId !== undefined && !validId(inviteeId))) return productJson(null)
  const current = tx.db.battleInvites.battleId.find(battleId)
  const invitedIds = [...new Set([...(current?.invitedIds ?? []), ...(inviteeId ? [inviteeId] : [])])].slice(-8)
  if (current) tx.db.battleInvites.battleId.update({ ...current, invitedIds })
  else tx.db.battleInvites.insert({ battleId, invite, invitedIds })
  touchBattleSeats(tx, battleId)
  return productJson({ invite: current?.invite ?? invite, invitedIds })
}

/** Retires a battle's link and its invitations, so nobody else can join through them. */
function stopBattleInviteIn(tx: Context, args: unknown[]) {
  const [battleId, by] = z.tuple([textArg, textArg]).parse(args)
  if (!seatedAccount(tx, battleId, by)) return false
  const removed = retireBattleInvite(tx, battleId)
  if (removed) touchBattleSeats(tx, battleId)
  return removed
}

function requestFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = friendshipKey(requesterId, addresseeId)
  if (friendshipBetween(tx, requesterId, addresseeId)) return false
  tx.db.friendships.insert({
    key,
    requesterId,
    addresseeId,
    requestedAt: now,
    acceptedAt: undefined,
  })
  touchFriends(tx, requesterId, addresseeId)
  return true
}

function acceptFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const current = tx.db.friendships.key.find(friendshipKey(requesterId, addresseeId))
  if (!current || current.acceptedAt !== undefined) return false
  tx.db.friendships.key.update({ ...current, acceptedAt: now })
  touchFriends(tx, requesterId, addresseeId)
  resolveFriendRequests(tx, requesterId, addresseeId)
  return true
}

function rejectFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId] = z.tuple([textArg, textArg]).parse(args)
  const current = tx.db.friendships.key.find(friendshipKey(requesterId, addresseeId))
  if (!current || current.acceptedAt !== undefined) return false
  const deleted = tx.db.friendships.key.delete(current.key)
  if (deleted) touchFriends(tx, requesterId, addresseeId)
  resolveFriendRequests(tx, requesterId, addresseeId)
  return deleted
}

function removeFriendIn(tx: Context, args: unknown[]) {
  const [leftId, rightId] = z.tuple([textArg, textArg]).parse(args)
  const current = friendshipBetween(tx, leftId, rightId)
  if (!current) return false
  const deleted = tx.db.friendships.key.delete(current.key)
  if (deleted) touchFriends(tx, current.requesterId, current.addresseeId)
  resolveFriendRequests(tx, leftId, rightId)
  for (const [ownerId, borrowerId] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const)
    for (const loan of Array.from(tx.db.rosterLoans.borrowerId.filter(borrowerId))) if (loan.ownerId === ownerId) endLoan(tx, loan)
  return deleted
}

function replaceFriendInviteIn(ctx: Context, args: unknown[]) {
  const [inviterId, token, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  if (!validId(inviterId) || !validId(token)) throw new SenderError('Invalid invite')
  const current = ctx.db.friendInvites.inviterId.find(inviterId)
  if (current) ctx.db.friendInvites.token.delete(current.token)
  ctx.db.friendInvites.insert({ inviterId, token, createdAt: now })
  touchProduct(ctx, inviterId, 'invites')
  touchPublic(ctx, 'invites')
}

function cancelFriendInviteIn(tx: Context, args: unknown[]) {
  const [inviterId] = z.tuple([textArg]).parse(args)
  const current = tx.db.friendInvites.inviterId.find(inviterId)
  if (!current) return false
  const deleted = tx.db.friendInvites.token.delete(current.token)
  if (deleted) {
    touchProduct(tx, inviterId, 'invites')
    touchPublic(tx, 'invites')
  }
  return deleted
}

function acceptFriendInviteIn(tx: Context, args: unknown[]) {
  const [token, recipientId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const invite = tx.db.friendInvites.token.find(token)
  if (!invite) return productJson('missing')
  if (invite.inviterId === recipientId) return productJson('self')
  const relationship = friendshipBetween(tx, invite.inviterId, recipientId)
  if (relationship?.acceptedAt !== undefined) return productJson('already-friends')
  if (relationship) tx.db.friendships.key.update({ ...relationship, acceptedAt: now })
  else {
    tx.db.friendships.insert({
      key: friendshipKey(invite.inviterId, recipientId),
      requesterId: invite.inviterId,
      addresseeId: recipientId,
      requestedAt: now,
      acceptedAt: now,
    })
  }
  tx.db.friendInvites.token.delete(token)
  touchFriends(tx, invite.inviterId, recipientId)
  resolveFriendRequests(tx, invite.inviterId, recipientId)
  touchProduct(tx, invite.inviterId, 'invites')
  touchPublic(tx, 'invites')
  return productJson({ inviterId: invite.inviterId })
}

function updateOnboardingIn(tx: Context, args: unknown[]) {
  const [userId, operation, task] = z.tuple([textArg, textArg, textArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  if (operation === 'welcome') {
    const current = tx.db.userOnboarding.userId.find(userId)
    if (current) tx.db.userOnboarding.userId.update({ ...current, welcomed: true })
    else tx.db.userOnboarding.insert({ userId, welcomed: true })
  } else {
    if (!(onboardingTaskIds as readonly string[]).includes(task)) throw new SenderError('Invalid onboarding task')
    if (operation === 'complete' && !(tourTaskIds as readonly string[]).includes(task)) {
      throw new SenderError('Invalid onboarding completion')
    }
    const key = JSON.stringify([userId, task])
    const current = tx.db.userOnboardingTasks.key.find(key)
    if (operation === 'restore') {
      if (current?.state === 'skipped') tx.db.userOnboardingTasks.key.delete(key)
    } else if (operation === 'skip' || operation === 'complete') {
      const row = { key, userId, task, state: operation === 'skip' ? 'skipped' : 'completed' }
      if (current) tx.db.userOnboardingTasks.key.update(row)
      else tx.db.userOnboardingTasks.insert(row)
    } else throw new SenderError('Invalid onboarding operation')
  }
  touchProduct(tx, userId, 'onboarding')
  return productJson(onboardingData(tx, userId))
}

function migrateCollectionHeart(ctx: Context, row: { key: string; userId: string; entryId: string; at: bigint; models?: number }) {
  if (row.models !== undefined) return false
  const key = JSON.stringify([row.userId, row.entryId])
  if (!ctx.db.favouriteDatasheets.key.find(key))
    ctx.db.favouriteDatasheets.insert({ key, userId: row.userId, entryId: row.entryId, at: row.at })
  dropCollectionRowPhotos(ctx, row.key)
  ctx.db.collection.key.delete(row.key)
  return true
}

function moveHeartsToFavourites(ctx: Context, userId: string) {
  const hearts = Array.from(ctx.db.collection.userId.filter(userId)).filter((row) => migrateCollectionHeart(ctx, row))
  if (hearts.length) touchProduct(ctx, userId, 'collection', 'favourites')
}

function addToCollectionIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  if (!ctx.db.collection.key.find(key)) {
    ctx.db.collection.insert({ key, userId, entryId, at, models: 1, built: undefined, painted: undefined, countsAs: undefined })
    touchCollection(ctx, userId)
  }
}

function removeFromCollectionIn(ctx: Context, args: unknown[]) {
  const [userId, entryId] = z.tuple([textArg, textArg]).parse(args)
  moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  dropCollectionRowPhotos(ctx, key)
  if (ctx.db.collection.key.delete(key)) touchCollection(ctx, userId)
}

function setCollectionModelsIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, models, at] = z
    .tuple([textArg, textArg, z.number().int().min(1).max(MAX_COLLECTION_MODELS), timestampArg])
    .parse(args)
  moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  const current = ctx.db.collection.key.find(key)
  if (current)
    ctx.db.collection.key.update({
      ...current,
      models,
      ...boundedProgress(models, { built: current.built ?? 0, painted: current.painted ?? 0 }),
    })
  else ctx.db.collection.insert({ key, userId, entryId, at, models, built: undefined, painted: undefined, countsAs: undefined })
  touchCollection(ctx, userId)
}

/** Counts above what is owned are lowered rather than refused, because another device may have lowered the owned count first. */
function setCollectionProgressIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, built, painted] = z
    .tuple([textArg, textArg, z.number().int().min(0).max(MAX_COLLECTION_MODELS), z.number().int().min(0).max(MAX_COLLECTION_MODELS)])
    .parse(args)
  moveHeartsToFavourites(ctx, userId)
  const current = ctx.db.collection.key.find(JSON.stringify([userId, entryId]))
  if (!current) throw new SenderError('Add this datasheet to your collection before counting built or painted models')
  ctx.db.collection.key.update({ ...current, ...boundedProgress(current.models ?? 1, { built, painted }) })
  touchCollection(ctx, userId)
}

function setCollectionCountsAsIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, countsAs] = z.tuple([textArg, textArg, z.array(countsAsId).max(MAX_COUNTS_AS)]).parse(args)
  moveHeartsToFavourites(ctx, userId)
  const current = ctx.db.collection.key.find(JSON.stringify([userId, entryId]))
  if (!current) throw new SenderError('Add this datasheet to your collection before choosing what else its models can be')
  const links = countsAsList(entryId, countsAs)
  ctx.db.collection.key.update({ ...current, countsAs: links.length ? links : undefined })
  touchCollection(ctx, userId)
}

function setCollectionWantedIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, wanted, at] = z
    .tuple([textArg, textArg, z.number().int().min(0).max(MAX_COLLECTION_MODELS), timestampArg])
    .parse(args)
  const key = JSON.stringify([userId, entryId])
  const current = ctx.db.collectionWishes.key.find(key)
  if (!wanted) {
    if (!ctx.db.collectionWishes.key.delete(key)) return
  } else if (current) ctx.db.collectionWishes.key.update({ ...current, wanted })
  else ctx.db.collectionWishes.insert({ key, userId, entryId, wanted, at })
  touchCollection(ctx, userId)
}

function addFavouriteFactionIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, catalogueId])
  if (!ctx.db.favouriteFactions.key.find(key)) {
    ctx.db.favouriteFactions.insert({ key, userId, catalogueId, at })
    touchProduct(ctx, userId, 'favourites')
  }
}

function removeFavouriteFactionIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId] = z.tuple([textArg, textArg]).parse(args)
  if (ctx.db.favouriteFactions.key.delete(JSON.stringify([userId, catalogueId]))) touchProduct(ctx, userId, 'favourites')
}

function addFavouriteDatasheetIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, entryId])
  if (!ctx.db.favouriteDatasheets.key.find(key)) {
    ctx.db.favouriteDatasheets.insert({ key, userId, entryId, at })
    touchProduct(ctx, userId, 'favourites')
  }
}

function removeFavouriteDatasheetIn(ctx: Context, args: unknown[]) {
  const [userId, entryId] = z.tuple([textArg, textArg]).parse(args)
  if (ctx.db.favouriteDatasheets.key.delete(JSON.stringify([userId, entryId]))) touchProduct(ctx, userId, 'favourites')
}

function recentMatchupsOf(ctx: Context, userId: string) {
  return Array.from(ctx.db.recentMatchups.userId.filter(userId)).sort((a, b) => (a.at === b.at ? 0 : a.at > b.at ? -1 : 1))
}

function rememberMatchupIn(ctx: Context, args: unknown[]) {
  const { shape } = recentMatchupSchema
  const [userId, pairing, shared, attacker, defender, at] = z
    .tuple([idInput, matchupPairingSchema, shape.shared, shape.attacker, shape.defender, timestampArg])
    .parse(args)
  const key = JSON.stringify([userId, pairing])
  const row = { key, userId, shared, attacker, defender, at }
  if (ctx.db.recentMatchups.key.find(key)) ctx.db.recentMatchups.key.update(row)
  else ctx.db.recentMatchups.insert(row)
  for (const old of recentMatchupsOf(ctx, userId).slice(RECENT_MATCHUP_LIMIT)) ctx.db.recentMatchups.key.delete(old.key)
  touchProduct(ctx, userId, 'simulator')
}

function forgetMatchupIn(ctx: Context, args: unknown[]) {
  const [userId, pairing] = z.tuple([idInput, matchupPairingSchema]).parse(args)
  if (ctx.db.recentMatchups.key.delete(JSON.stringify([userId, pairing]))) touchProduct(ctx, userId, 'simulator')
}

function addFavouriteDetachmentIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, detachmentId, at] = z.tuple([textArg, textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, catalogueId, detachmentId])
  if (!ctx.db.favouriteDetachments.key.find(key)) {
    ctx.db.favouriteDetachments.insert({ key, userId, catalogueId, detachmentId, at })
    touchProduct(ctx, userId, 'favourites')
  }
}

function removeFavouriteDetachmentIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, detachmentId] = z.tuple([textArg, textArg, textArg]).parse(args)
  if (ctx.db.favouriteDetachments.key.delete(JSON.stringify([userId, catalogueId, detachmentId]))) touchProduct(ctx, userId, 'favourites')
}

function setPushEnabledIn(tx: Context, args: unknown[]) {
  const [userId, enabled, now] = z.tuple([textArg, z.boolean(), timestampArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const current = tx.db.pushPreferences.userId.find(userId)
  const row = { userId, enabled, at: now }
  if (current) tx.db.pushPreferences.userId.update(row)
  else tx.db.pushPreferences.insert(row)
  touchProduct(tx, userId, 'settings')
  return enabled
}

const storedRosterFolders = (tx: Context, userId: string) => {
  const row = tx.db.rosterFolders.userId.find(userId)
  return row ? rosterFoldersSchema.parse(JSON.parse(row.folders)) : NO_ROSTER_FOLDERS
}

function saveRosterFolders(tx: Context, userId: string, folders: RosterFolders, now: bigint) {
  const row = { userId, folders: productJson(folders), at: now }
  if (tx.db.rosterFolders.userId.find(userId)) tx.db.rosterFolders.userId.update(row)
  else tx.db.rosterFolders.insert(row)
  touchProduct(tx, userId, 'settings')
  return row.folders
}

/** Applies one folder change to what is saved now, so a change queued offline never replaces another device's folders. */
function changeRosterFoldersIn(tx: Context, args: unknown[]) {
  const [userId, text, now] = z.tuple([textArg, z.string().max(20_000), timestampArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid roster folders')
  const change = decodePayload(rosterFolderChangeSchema, text, 'Invalid roster folders')
  const groups = new Set(Array.from(tx.db.rosters.userId.filter(userId), (row) => row.baseRosterId ?? row.id))
  return saveRosterFolders(tx, userId, applyRosterFolderChange(storedRosterFolders(tx, userId), change, groups), now)
}

/** A list taken out of its variant group stays in the group's folder, and so do the variants left behind when the base leaves. */
function keepVariantsFiled(tx: Context, userId: string, group: string, rosterIds: readonly string[], now: bigint) {
  const folders = storedRosterFolders(tx, userId)
  const folderId = folders.filed[group]
  if (!folderId) return
  saveRosterFolders(
    tx,
    userId,
    { ...folders, filed: { ...folders.filed, ...Object.fromEntries(rosterIds.map((id) => [id, folderId])) } },
    now,
  )
}

function setPlayerDefaultsIn(tx: Context, args: unknown[]) {
  const [userId, rosterVisibility, battleSize, now] = z
    .tuple([textArg, textArg, z.number().int().nonnegative().max(4_294_967_295), timestampArg])
    .parse(args)
  if (!validId(userId) || !isPlayerDefaults({ rosterVisibility, battleSize })) throw new SenderError('Invalid player defaults')
  const row = { userId, rosterVisibility, battleSize, at: now }
  if (tx.db.playerDefaults.userId.find(userId)) tx.db.playerDefaults.userId.update(row)
  else tx.db.playerDefaults.insert(row)
  touchProduct(tx, userId, 'settings')
  return productJson({ rosterVisibility: row.rosterVisibility, battleSize: row.battleSize })
}

function sealedEventCommandIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const value = decodePayload(z.unknown(), payload, 'Invalid sealed event command')
  const operation = sealedEventCommandInput(z.object({ op: z.string() }), value).op
  if (operation === 'create' || operation === 'create-hidden-list-game') {
    const input = sealedEventCommandInput(
      z.object({
        eventId: idInput,
        eventToken: idInput,
        ownerId: idInput,
        format: sealedEventFormatInput.nullable(),
        rosterLimit: sealedEventRosterLimitInput.nullable(),
        allowances: sealedEventAllowancesSchema.default([]),
        ownerPlays: z.boolean().default(false),
        rounds: sealedEventRoundsInput.default(null),
        teams: sealedEventTeamsInput.default(null),
        pointsBudget: sealedEventPointsBudgetInput.default(null),
        soloPoints: sealedEventArmyPointsInput.default(null),
        allyPoints: sealedEventArmyPointsInput.default(null),
        sharedPoints: z.boolean().default(false),
        schedule: sealedEventScheduleInput.default({ playsAt: null, sealBy: null }),
        clockLimitMinutes: clockLimitMinutes.nullable().default(null),
        now: sealedEventTimeInput,
      }),
      value,
    )
    const points = sealedEventPointsBudget(input.format ?? '1v1', input.rosterLimit, input.pointsBudget)
    if (
      !points ||
      (input.rounds !== null && (input.format ?? '1v1') !== '1v1') ||
      // Teams meet in Swiss rounds, so only a Swiss tournament has them.
      (input.teams !== null && (input.rounds === null || operation !== 'create')) ||
      sealedEventArmyPointsError(input.format ?? '1v1', input)
    )
      return productJson('forbidden')
    const createdAt = BigInt(input.now)
    if (operation === 'create') {
      const tournament = sealedEventCommandInput(sealedEventDetailsInput.extend({ id: idInput, token: idInput }), value)
      if (!tournament.name.trim()) return productJson('forbidden')
      if (!sealedEventPlacesSeat(input.format, tournament.playerLimit)) return productJson('too-small')
      tx.db.tournaments.insert({
        id: tournament.id,
        token: tournament.token,
        eventId: input.eventId,
        ownerId: input.ownerId,
        name: tournament.name,
        description: tournament.description,
        visibility: tournament.visibility,
        admission: tournament.admission,
        playerLimit: tournament.playerLimit ?? undefined,
        createdAt,
      })
    } else {
      const group = tx.db.groups.token.find(sealedEventCommandInput(z.object({ groupToken: idInput }), value).groupToken)
      // A group's game is casual, so Swiss rounds are a tournament's alone.
      if (!group || input.rounds !== null || !isGroupOrganizer(group, groupMemberRows(tx, group), input.ownerId))
        return productJson('forbidden')
      const { timeZone, league } = sealedEventCommandInput(
        z.object({
          timeZone: hiddenListGameTimeZoneSchema.default('UTC'),
          // Starts the group's league with these lists to seal, in place of a game of its own.
          league: z.object({ id: idInput, seed: leagueSeed }).optional(),
        }),
        value,
      )
      if (league) {
        // A league plays its fixtures one on one, and a group runs one league at a time.
        // Its chess clock and dates are the league's own.
        if (
          (input.format ?? '1v1') !== '1v1' ||
          input.ownerPlays ||
          input.clockLimitMinutes !== null ||
          input.schedule.playsAt !== null ||
          input.schedule.sealBy !== null ||
          tx.db.groupLeagues.groupId.find(group.id)
        )
          return productJson('forbidden')
        tx.db.groupLeagues.insert({
          id: league.id,
          groupId: group.id,
          seed: league.seed,
          createdAt,
          publishedAt: undefined,
          deadlines: undefined,
          remindedDeadlines: undefined,
          clockLimitMinutes: undefined,
        })
      } else
        for (const { game } of hiddenListGameHosts(tx, group))
          if (game.supersededAt === undefined) tx.db.hiddenListGames.eventId.update({ ...game, supersededAt: createdAt })
      tx.db.hiddenListGames.insert({
        eventId: input.eventId,
        groupId: group.id,
        creatorId: input.ownerId,
        createdAt,
        timeZone,
        supersededAt: undefined,
        leagueId: league?.id,
      })
    }
    tx.db.sealedEvents.insert({
      id: input.eventId,
      token: input.eventToken,
      format: input.format ?? undefined,
      rosterLimit: input.rosterLimit ?? undefined,
      allowances: JSON.stringify(input.allowances),
      rounds: input.rounds ?? undefined,
      pointsBudget: points.budget,
      playsAt: input.schedule.playsAt === null ? undefined : BigInt(input.schedule.playsAt),
      sealBy: input.schedule.sealBy === null ? undefined : BigInt(input.schedule.sealBy),
      createdAt,
      revealedAt: undefined,
      revealedBy: undefined,
      soloPoints: input.soloPoints ?? undefined,
      allyPoints: input.allyPoints ?? undefined,
      remindedAt: undefined,
      roundEndsAt: undefined,
      scheduleFirst: undefined,
      clockLimitMinutes: input.clockLimitMinutes ?? undefined,
      sharedPoints: input.sharedPoints || undefined,
      teamSize: input.teams?.size,
      teamScoring: input.teams?.scoring,
      sideLocks: undefined,
    })
    if (input.ownerPlays) insertSealedEventEntry(tx, input.eventId, input.ownerId, 'accepted', input.now)
    touchEventById(tx, input.eventId)
    return 'null'
  }
  const base = sealedEventCommandInput(z.object({ token: idInput, eventToken: z.string().max(MAX_ID_LENGTH).default('') }), value)
  const host = namedHost(tx, base.token, base.eventToken)
  if (operation === 'join') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('join'),
        userId: idInput,
        now: sealedEventTimeInput,
        memberLimit: sealedEventMemberLimitInput,
      }),
      value,
    )
    if (!host) return productJson('missing')
    if (pastHiddenListGame(tx, host)) return productJson('past')
    // A league's lists are joined by sealing one, which also enters the league.
    if (host.kind === 'group' && host.game.leagueId !== undefined) return productJson('closed')
    const { event } = host
    // Past the roster deadline a newcomer could never seal, so entry closes with it.
    if (event.revealedAt !== undefined || (event.sealBy !== undefined && BigInt(input.now) > event.sealBy)) return productJson('closed')
    const key = JSON.stringify([event.id, input.userId])
    const existing = tx.db.sealedEventEntries.key.find(key)
    if (existing && existing.status !== 'rejected') return productJson(existing.status)
    if (host.kind === 'group' && !isGroupMember(tx, host.group.id, input.userId)) return productJson('members-only')
    const entries = sealedEventEntriesFor(tx, event.id).filter((entry) => entry.status !== 'rejected')
    const accepted = entries.filter((entry) => entry.status === 'accepted').length
    const rules = hostEntryRules(host)
    if (sealedEventRegistrationFull(rules, accepted, entries.length, input.memberLimit)) return productJson('full')
    const organizers = hostOrganizerIds(tx, host)
    const status = rules.admission === 'automatic' || organizers.includes(input.userId) ? 'accepted' : 'pending'
    if (existing) tx.db.sealedEventEntries.key.update({ ...existing, status, joinedAt: BigInt(input.now), squadId: undefined })
    else insertSealedEventEntry(tx, event.id, input.userId, status, input.now)
    touchEvent(tx, host)
    return productJson(status === 'pending' ? { status, organizerIds: organizers } : status)
  }
  if (!host) return productJson(operation === 'reveal' ? { outcome: 'not-ready' } : 'missing')
  const { event } = host
  // `ownerId` names whoever acts: an organizer, or for sealing, revealing and battles, an entrant.
  const ownerId = sealedEventCommandInput(z.object({ ownerId: idInput }), value).ownerId
  const organizer = hostOrganizerIds(tx, host).includes(ownerId)
  // A tournament's owner alone deletes it or chooses its admins; a hidden-list game's organizers are the group's.
  const ownerOnly = host.kind === 'tournament' && (operation === 'delete' || operation === 'set-admins')
  if (
    ownerOnly
      ? host.tournament.ownerId !== ownerId
      : ![
          'submit',
          'set-side',
          'set-team-disposition',
          'set-team-warlord',
          'create-battle',
          'reveal',
          'share-roster',
          'dismiss-roster-sharing',
          'drop',
          'check-in',
          'set-squad',
          'pick-squad',
        ].includes(operation) && !organizer
  )
    return productJson('forbidden')

  if (pastHiddenListGame(tx, host) && !['delete', 'share-roster', 'dismiss-roster-sharing'].includes(operation)) return productJson('past')
  const leagueId = host.kind === 'group' ? host.game.leagueId : undefined
  if (leagueId !== undefined && !LEAGUE_GAME_OPERATIONS.has(operation)) return productJson('forbidden')

  if (operation === 'set-admins') {
    if (host.kind !== 'tournament') return productJson('forbidden')
    const { tournament } = host
    const input = sealedEventCommandInput(
      z.object({ op: z.literal('set-admins'), userIds: z.array(idInput).max(SEALED_EVENT_ADMIN_MAX), now: sealedEventTimeInput }),
      value,
    )
    const userIds = [...new Set(input.userIds)]
    if (
      userIds.some((userId) => userId === tournament.ownerId || friendshipBetween(tx, tournament.ownerId, userId)?.acceptedAt === undefined)
    )
      return productJson('not-friends')
    const current = Array.from(tx.db.tournamentAdmins.tournamentId.filter(tournament.id))
    for (const row of current) if (!userIds.includes(row.userId)) tx.db.tournamentAdmins.key.delete(row.key)
    for (const userId of userIds) {
      if (current.some((row) => row.userId === userId)) continue
      tx.db.tournamentAdmins.insert({
        key: JSON.stringify([tournament.id, userId]),
        tournamentId: tournament.id,
        userId,
        addedAt: BigInt(input.now),
      })
    }
    touchEvent(tx, host)
    for (const row of current) touchProduct(tx, row.userId, 'sealed-events')
    return productJson({ added: userIds.filter((userId) => !current.some((row) => row.userId === userId)) })
  }

  if (operation === 'update') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('update'),
        // Absent to leave a tournament's details as they stand; a hidden-list game has none.
        details: sealedEventDetailsInput.nullable().default(null),
        rule: sealedEventRuleInput.nullable().default(null),
        // Absent from an older client, which leaves the date and the roster deadline as they stand.
        schedule: sealedEventScheduleInput.optional(),
        // Absent from an older client, which leaves the chess clock as it stands.
        clockLimitMinutes: clockLimitMinutes.nullable().optional(),
      }),
      value,
    )
    const { details } = input
    if (details && (host.kind === 'group' || !details.name.trim())) return productJson('forbidden')
    if (
      leagueId !== undefined &&
      ((input.rule !== null && input.rule.format !== '1v1') ||
        (input.schedule && (input.schedule.playsAt !== null || input.schedule.sealBy !== null)) ||
        (input.clockLimitMinutes !== undefined && input.clockLimitMinutes !== null))
    )
      return productJson('forbidden')
    const entries = sealedEventEntriesFor(tx, event.id)
    const accepted = entries.filter((entry) => entry.status === 'accepted').length
    const shapeChanged = input.rule !== null && (input.rule.format !== event.format || input.rule.rosterLimit !== event.rosterLimit)
    const pointsChanged =
      input.rule !== null &&
      ((input.rule.soloPoints !== undefined && input.rule.soloPoints !== (event.soloPoints ?? null)) ||
        (input.rule.allyPoints !== undefined && input.rule.allyPoints !== (event.allyPoints ?? null)) ||
        (input.rule.sharedPoints !== undefined && input.rule.sharedPoints !== (event.sharedPoints ?? false)))
    const teams = event.teamSize === undefined ? null : { size: event.teamSize, scoring: event.teamScoring ?? 'games' }
    const teamsChanged = input.rule?.teams !== undefined && JSON.stringify(input.rule.teams) !== JSON.stringify(teams)
    const rule =
      input.rule &&
      (shapeChanged ||
        pointsChanged ||
        teamsChanged ||
        (input.rule.rounds !== undefined && (input.rule.rounds ?? undefined) !== event.rounds) ||
        (input.rule.pointsBudget !== undefined &&
          sealedEventPointsBudget(input.rule.format, input.rule.rosterLimit, input.rule.pointsBudget)?.budget !== event.pointsBudget) ||
        (input.rule.allowances !== undefined && JSON.stringify(input.rule.allowances) !== JSON.stringify(sealedEventAllowances(event))))
        ? input.rule
        : null
    // Points per army and allowances stay open after sealing, as long as every sealed list still meets them; the format,
    // size, pairing and a duel's own total lock, since changing them unseats or reprices every list.
    const openAfterSealing =
      rule !== null &&
      !shapeChanged &&
      !teamsChanged &&
      (rule.rounds === undefined || (rule.rounds ?? undefined) === event.rounds) &&
      (rule.pointsBudget === undefined || (rule.pointsBudget ?? undefined) === event.pointsBudget)
    if (rule) {
      if (event.revealedAt !== undefined) return productJson('closed')
      if (!openAfterSealing && entries.some((entry) => entry.rosterSnapshot !== undefined)) return productJson('sealed')
    }
    const format = (rule?.format ?? event.format ?? null) as TableShape | null
    const playerLimit = details ? details.playerLimit : hostEntryRules(host).playerLimit
    if ((rule || playerLimit !== hostEntryRules(host).playerLimit) && event.revealedAt === undefined) {
      if (!sealedEventPlacesSeat(format, playerLimit)) return productJson('team-minimum')
      if (playerLimit !== null && playerLimit < accepted) return productJson('below-accepted')
    }
    if (rule) {
      const rounds = rule.rounds === undefined ? event.rounds : (rule.rounds ?? undefined)
      // Swiss rounds pair duels, and a group's game never plays them.
      if (rounds !== undefined && (host.kind === 'group' || rule.format !== '1v1')) return productJson('forbidden')
      const nextTeams = rule.teams === undefined ? teams : rule.teams
      if (nextTeams !== null && rounds === undefined) return productJson('forbidden')
      const points =
        rule.pointsBudget === undefined
          ? { budget: rule.format === '1v1' && rule.rosterLimit === event.rosterLimit ? event.pointsBudget : undefined }
          : sealedEventPointsBudget(rule.format, rule.rosterLimit, rule.pointsBudget)
      // Points per army belong to the format and size they were set for, so changing either drops ones left unsaid.
      const kept = rule.format === event.format && rule.rosterLimit === event.rosterLimit
      const soloPoints = rule.soloPoints === undefined ? (kept ? event.soloPoints : undefined) : (rule.soloPoints ?? undefined)
      const allyPoints = rule.allyPoints === undefined ? (kept ? event.allyPoints : undefined) : (rule.allyPoints ?? undefined)
      const sharedPoints = rule.sharedPoints === undefined ? (kept ? event.sharedPoints : undefined) : rule.sharedPoints || undefined
      if (!points || sealedEventArmyPointsError(rule.format, { soloPoints, allyPoints, sharedPoints })) return productJson('forbidden')
      const next = {
        ...event,
        format: rule.format,
        rosterLimit: rule.rosterLimit,
        allowances: rule.allowances === undefined ? event.allowances : JSON.stringify(rule.allowances),
        rounds,
        pointsBudget: points.budget,
        soloPoints,
        allyPoints,
        sharedPoints,
        teamSize: nextTeams?.size,
        teamScoring: nextTeams?.scoring,
      }
      if (!sealedListsFit(next, entries)) return productJson('misfit')
      tx.db.sealedEvents.id.update(next)
      // Sizes and pairs follow the format and points; what lists may waive leaves them standing.
      if (rule.format !== event.format || rule.rosterLimit !== event.rosterLimit) {
        for (const entry of entries) tx.db.sealedEventEntries.key.update({ ...entry, requiredLimit: undefined, teamId: undefined })
        // The sides players were held to are gone with the format, and no list is sealed for a hold to protect.
        tx.db.sealedEvents.id.update({ ...next, sideLocks: undefined })
        clearTeamPicks(tx, event.id)
      }
      // Teams were formed for the size they had, so a new size or none forms them again.
      if (nextTeams?.size !== teams?.size) {
        clearSquads(tx, event.id)
        for (const { key } of entries) {
          const entry = tx.db.sealedEventEntries.key.find(key)!
          if (entry.squadId !== undefined) tx.db.sealedEventEntries.key.update({ ...entry, squadId: undefined })
        }
      }
    }
    if (input.schedule) {
      // Read again, so a rule saved above is not written back over.
      const current = tx.db.sealedEvents.id.find(event.id)!
      tx.db.sealedEvents.id.update({
        ...current,
        playsAt: input.schedule.playsAt === null ? undefined : BigInt(input.schedule.playsAt),
        sealBy: input.schedule.sealBy === null ? undefined : BigInt(input.schedule.sealBy),
      })
    }
    if (input.clockLimitMinutes !== undefined && input.clockLimitMinutes !== (event.clockLimitMinutes ?? null)) {
      tx.db.sealedEvents.id.update({ ...tx.db.sealedEvents.id.find(event.id)!, clockLimitMinutes: input.clockLimitMinutes ?? undefined })
      fixClocks(tx, event.id, input.clockLimitMinutes, ownerId)
    }
    let admitted: string[] = []
    if (details && host.kind === 'tournament') {
      tx.db.tournaments.id.update({
        ...host.tournament,
        name: details.name,
        description: details.description,
        visibility: details.visibility,
        admission: details.admission,
        playerLimit: details.playerLimit ?? undefined,
      })
      if (details.admission === 'automatic' && host.tournament.admission === 'approval' && event.revealedAt === undefined)
        admitted = admitWaiting(tx, entries, details.playerLimit, () => true)
    }
    resolveEntryRequests(tx, host, admitted)
    touchEvent(tx, host)
    return productJson({ admitted, ruleChanged: rule !== null })
  }
  if (operation === 'delete') {
    deleteHost(tx, host)
    return productJson('deleted')
  }
  if (operation === 'pair-round') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('pair-round'),
        round: z.number().int().min(1).max(SWISS_ROUNDS_MAX),
        pairs: z.array(z.tuple([idInput, idInput.nullable()])).max(128),
      }),
      value,
    )
    if (event.revealedAt === undefined || event.rounds === undefined) return productJson('not-ready')
    const pairings = roundPairings(tx, event.id)
    const latest = latestSwissRound(tx, event)
    if (input.round !== latest + 1 || input.round > event.rounds) return productJson('stale')
    if (pairings.some((pairing) => pairing.round === latest && !pairingFinished(tx, pairing))) return productJson('not-ready')
    if (event.teamSize !== undefined && !squadRoundPaired(tx, { ...event, teamSize: event.teamSize }, latest))
      return productJson('not-ready')
    // Every entrant who sealed a list and hasn't dropped sits at exactly one table, and at most one sits the round out; at
    // a team tournament every team does.
    const players =
      event.teamSize === undefined
        ? sealedEventEntriesFor(tx, event.id)
            .filter((entry) => entry.status === 'accepted' && entry.rosterSnapshot !== undefined && entry.droppedAt === undefined)
            .map((entry) => entry.userId)
        : [...squadMembers(tx, event.id).keys()]
    const seated = input.pairs.flatMap(([a, b]) => (b === null ? [a] : [a, b]))
    if (
      seated.length !== players.length ||
      new Set(seated).size !== seated.length ||
      seated.some((id) => !players.includes(id)) ||
      input.pairs.filter(([, b]) => b === null).length > 1
    )
      return productJson('stale')
    tx.db.sealedEvents.id.update({ ...event, roundEndsAt: undefined })
    for (const [index, [aId, bId]] of input.pairs.entries()) {
      const seat = { key: JSON.stringify([event.id, input.round, index + 1]), eventId: event.id, round: input.round, table: index + 1 }
      if (event.teamSize === undefined) tx.db.roundPairings.insert({ ...seat, aId, bId: bId ?? undefined, battleId: undefined })
      else tx.db.squadMatches.insert({ ...seat, aId, bId: bId ?? undefined })
    }
    touchEvent(tx, host)
    return productJson('paired')
  }
  if (operation === 'set-squad') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('set-squad'),
        squad: z.union([
          z.object({ create: z.object({ id: idInput, name: z.string().trim().min(1).max(SQUAD_NAME_MAX_LENGTH) }) }),
          z.object({ join: idInput }),
          z.null(),
        ]),
        now: sealedEventTimeInput,
      }),
      value,
    )
    if (event.teamSize === undefined) return productJson('forbidden')
    if (event.revealedAt !== undefined) return productJson('closed')
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (entry?.status !== 'accepted') return productJson('forbidden')
    const members = squadMembers(tx, event.id)
    const joining = input.squad && 'join' in input.squad ? tx.db.eventSquads.id.find(input.squad.join) : undefined
    if (input.squad && 'join' in input.squad) {
      if (joining?.eventId !== event.id) return productJson('missing')
      if (entry.squadId === joining.id) return productJson('set')
      if ((members.get(joining.id)?.length ?? 0) >= event.teamSize) return productJson('full')
    }
    const create = input.squad && 'create' in input.squad ? input.squad.create : null
    // Teams are told apart by name in every meeting and table, so two can't share one.
    const named = (name: string) => name.toLocaleLowerCase('en')
    if (create && Array.from(tx.db.eventSquads.eventId.filter(event.id)).some((squad) => named(squad.name) === named(create.name)))
      return productJson('taken')
    const left = leaveSquad(tx, entry)
    if (create) tx.db.eventSquads.insert({ id: create.id, eventId: event.id, name: create.name, createdAt: BigInt(input.now) })
    const squadId = create?.id ?? joining?.id
    if (squadId) tx.db.sealedEventEntries.key.update({ ...left, squadId })
    touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'pick-squad') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('pick-squad'),
        round: z.number().int().min(1).max(SWISS_ROUNDS_MAX),
        table: z.number().int().min(1).max(1024),
        step: z.number().int().min(0).max(64),
        userIds: z.array(idInput).min(1).max(2),
        // The team an organizer picks for when it can't, so one absent team never holds up the round.
        squadId: idInput.optional(),
      }),
      value,
    )
    const match = tx.db.squadMatches.key.find(JSON.stringify([event.id, input.round, input.table]))
    const own = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!match?.bId || event.teamSize === undefined) return productJson('missing')
    const inMatch = (id: string | undefined) => id === match.aId || id === match.bId
    const squadId =
      own?.status === 'accepted' && inMatch(own.squadId) ? own.squadId : organizer && inMatch(input.squadId) ? input.squadId : undefined
    if (squadId === undefined) return productJson('forbidden')
    const side = squadId === match.aId ? 0 : 1
    const members = squadMembers(tx, event.id)
    const teams = [members.get(match.aId) ?? [], members.get(match.bId) ?? []] as const
    const { revealed, chosen } = revealedSquadPicks({ ...match, bId: match.bId }, squadPickRows(tx, event.id, match))
    const state = squadPairing(teams, revealed)
    if (state.step?.index !== input.step) return productJson('stale')
    const refusal = squadPickRefusal(state, side, input.userIds)
    if (refusal) return productJson(refusal)
    const row = {
      key: JSON.stringify([event.id, match.round, match.table, squadId, input.step]),
      eventId: event.id,
      round: match.round,
      table: match.table,
      squadId,
      step: input.step,
      userIds: JSON.stringify(input.userIds),
    }
    // A team may change its mind until the other team has chosen too, which reveals both.
    if (chosen(row.squadId)) tx.db.squadPicks.key.update(row)
    else tx.db.squadPicks.insert(row)
    const other = chosen(side === 0 ? match.bId : match.aId)
    let seated = false
    if (other) {
      const paired = squadPairing(teams, [...revealed, side === 0 ? [input.userIds, other] : [other, input.userIds]])
      seated = !paired.step
      if (seated)
        for (const [index, [aId, bId]] of paired.games.entries()) {
          const seat = squadTables(match.table, event.teamSize).first + index
          tx.db.roundPairings.insert({
            key: JSON.stringify([event.id, match.round, seat]),
            eventId: event.id,
            round: match.round,
            table: seat,
            aId,
            bId,
            battleId: undefined,
          })
        }
    }
    touchEvent(tx, host)
    if (!other) return productJson('chosen')
    // Both teams hear that the step is out, so whoever chose first need not keep watching the page.
    return productJson({ outcome: seated ? 'seated' : 'revealed', recipientIds: [...teams[0], ...teams[1]] })
  }
  if (operation === 'set-tiebreak') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('set-tiebreak'), scheduleFirst: z.boolean() }), value)
    // Changing the order once results exist could hand a place to whoever asked for it.
    if (event.rounds === undefined || latestSwissRound(tx, event)) return productJson('closed')
    tx.db.sealedEvents.id.update({ ...event, scheduleFirst: input.scheduleFirst || undefined })
    touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'set-round-timer') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('set-round-timer'), endsAt: sealedEventTimeInput.nullable() }), value)
    if (event.rounds === undefined || event.revealedAt === undefined) return productJson('not-ready')
    tx.db.sealedEvents.id.update({
      ...event,
      roundEndsAt: input.endsAt === null ? undefined : BigInt(input.endsAt),
    })
    touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'swap-seats') {
    const tableNumber = z.number().int().min(1).max(1024)
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('swap-seats'),
        players: z.tuple([idInput, idInput]),
        expected: z
          .object({ round: z.number().int().min(1).max(SWISS_ROUNDS_MAX), tables: z.tuple([tableNumber, tableNumber]) })
          .optional(),
      }),
      value,
    )
    // A team tournament's tables come from its teams' pairing process, which nobody else overrides.
    if (event.teamSize !== undefined) return productJson('forbidden')
    const pairings = roundPairings(tx, event.id)
    const latest = Math.max(0, ...pairings.map((pairing) => pairing.round))
    const current = pairings.filter((pairing) => pairing.round === latest)
    const [one, two] = input.players.map((id) => current.find((pairing) => pairing.aId === id || pairing.bId === id))
    if (!one || !two || input.players[0] === input.players[1] || one === two) return productJson('stale')
    if (
      input.expected &&
      (input.expected.round !== latest || input.expected.tables[0] !== one.table || input.expected.tables[1] !== two.table)
    )
      return productJson('stale')
    if (one.battleId !== undefined || two.battleId !== undefined) return productJson('started')
    const swapped = (pairing: typeof one, from: string, to: string) => ({
      ...pairing,
      aId: pairing.aId === from ? to : pairing.aId,
      bId: pairing.bId === from ? to : pairing.bId,
    })
    tx.db.roundPairings.key.update(swapped(one, input.players[0], input.players[1]))
    tx.db.roundPairings.key.update(swapped(two, input.players[1], input.players[0]))
    // A table's layouts depend on its armies, so a new pair chooses again.
    for (const seat of [one, two]) tx.db.eventBattlefields.key.delete(JSON.stringify([event.id, seat.round, seat.table]))
    touchEvent(tx, host)
    return productJson('swapped')
  }
  if (operation === 'set-battlefield') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('set-battlefield'),
        round: z.number().int().min(0).max(SWISS_ROUNDS_MAX),
        table: z.number().int().min(0).max(1024),
        battlefield: z.object({ patternId: idInput, terrainLayoutId: idInput }).nullable(),
        expectedPlayers: z.array(idInput).max(2).optional(),
      }),
      value,
    )
    if (event.revealedAt === undefined) return productJson('not-ready')
    const pairing =
      event.rounds === undefined
        ? undefined
        : roundPairings(tx, event.id).find((row) => row.round === input.round && row.table === input.table)
    const hasTable = event.rounds === undefined ? input.round === 0 && input.table === 0 : pairing?.bId !== undefined
    if (!hasTable) return productJson('stale')
    if (
      input.expectedPlayers &&
      (!pairing?.bId ||
        input.expectedPlayers.length !== 2 ||
        !input.expectedPlayers.includes(pairing.aId) ||
        !input.expectedPlayers.includes(pairing.bId))
    )
      return productJson('stale')
    const battleIds =
      event.rounds === undefined
        ? Array.from(tx.db.eventBattles.eventId.filter(event.id)).map(({ battleId }) => battleId)
        : pairing?.battleId
          ? [pairing.battleId]
          : []
    const command = input.battlefield && { kind: 'fix-battlefield' as const, ...input.battlefield }
    const battles = battleIds.map((battleId) => ({ battleId, ...battleState(tx, battleId) }))
    // Clearing has no command to send a battle, so a table already sat down at keeps a battlefield.
    if (battles.some(({ state }) => state.status !== 'setup' || !command)) return productJson('started')
    if (command) for (const battle of battles) appendOrganizerCommand(tx, battle, ownerId, command)
    const key = JSON.stringify([event.id, input.round, input.table])
    const row = command && { key, eventId: event.id, round: input.round, table: input.table, ...input.battlefield! }
    if (!row) tx.db.eventBattlefields.key.delete(key)
    else if (tx.db.eventBattlefields.key.find(key)) tx.db.eventBattlefields.key.update(row)
    else tx.db.eventBattlefields.insert(row)
    touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'share-roster' || operation === 'dismiss-roster-sharing') {
    const current = sealedEventRosterSharingState(tx, event, ownerId)
    if (!current) return productJson('unavailable')
    if (operation === 'share-roster') {
      const input = sealedEventCommandInput(
        z.object({
          submittedAt: sealedEventTimeInput,
          now: sealedEventTimeInput,
          rosterId: idInput,
        }),
        value,
      )
      if (current.state.submittedAt !== input.submittedAt || current.roster.id !== input.rosterId) return productJson('stale')
      if (current.roster.visibility !== 'public')
        updateOwnedRoster(tx, current.roster.id, ownerId, BigInt(input.now), { visibility: 'public' })
    } else if (!current.roster.sharingDeclined) tx.db.rosters.id.update({ ...current.roster, sharingDeclined: true })
    touchProduct(tx, ownerId, 'sealed-events', 'rosters')
    return productJson(sealedEventRosterSharingState(tx, event, ownerId)!.state)
  }
  if (operation === 'admit') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('admit'), userIds: z.array(idInput).max(128) }), value)
    if (event.revealedAt !== undefined) return productJson('closed')
    const chosen = new Set(input.userIds)
    const admitted = admitWaiting(tx, sealedEventEntriesFor(tx, event.id), hostEntryRules(host).playerLimit, (entry) =>
      chosen.has(entry.userId),
    )
    if (admitted.length) touchEvent(tx, host)
    resolveEntryRequests(tx, host, admitted)
    return productJson({ admitted })
  }
  if (operation === 'add') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('add'),
        userIds: z.array(idInput).min(1).max(128),
        memberLimit: sealedEventMemberLimitInput,
        now: sealedEventTimeInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    const userIds = [...new Set(input.userIds)]
    // A tournament seats the organizer's friends, as a battle does; a hidden-list game, the group's members.
    if (
      userIds.some((userId) =>
        host.kind === 'group'
          ? !isGroupMember(tx, host.group.id, userId)
          : userId === ownerId || friendshipBetween(tx, ownerId, userId)?.acceptedAt === undefined,
      )
    )
      return productJson(host.kind === 'group' ? 'not-members' : 'not-friends')
    const entries = sealedEventEntriesFor(tx, event.id)
    const current = new Map(entries.map((entry) => [entry.userId, entry]))
    const added = userIds.filter((userId) => current.get(userId)?.status !== 'accepted')
    const accepted = entries.filter((entry) => entry.status === 'accepted').length + added.length
    const returning = added.filter((userId) => current.get(userId)?.status === 'pending').length
    const active = entries.filter((entry) => entry.status !== 'rejected').length + added.length - returning
    const { playerLimit } = hostEntryRules(host)
    if ((playerLimit !== null && accepted > playerLimit) || active > input.memberLimit) return productJson('full')
    for (const userId of added) {
      const existing = current.get(userId)
      if (existing) tx.db.sealedEventEntries.key.update({ ...existing, status: 'accepted', joinedAt: BigInt(input.now) })
      else insertSealedEventEntry(tx, event.id, userId, 'accepted', input.now)
    }
    if (added.length) touchEvent(tx, host)
    resolveEntryRequests(tx, host, added)
    return productJson({ added })
  }
  if (operation === 'moderate') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('moderate'),
        userId: idInput,
        status: z.enum(['accepted', 'rejected']),
        memberLimit: sealedEventMemberLimitInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry) return productJson('missing')
    const entries = sealedEventEntriesFor(tx, event.id)
    if (input.status === 'accepted' && entry.status !== 'accepted') {
      const { playerLimit } = hostEntryRules(host)
      if (playerLimit !== null && entries.filter((row) => row.status === 'accepted').length >= playerLimit) return productJson('full')
      if (entry.status === 'rejected' && entries.filter((row) => row.status !== 'rejected').length >= input.memberLimit)
        return productJson('full')
    }
    // Losing a member clears the partner's list, which the member read; a doubles partner also waits for a new size.
    const resealIds =
      input.status === 'rejected'
        ? unsealAllies(tx, entry, { teamId: undefined, ...(event.format === '2v2' ? { requiredLimit: undefined } : {}) })
        : []
    if (input.status === 'rejected')
      tx.db.sealedEventEntries.key.update({
        ...leaveSquad(tx, entry),
        status: input.status,
        teamId: undefined,
        requiredLimit: undefined,
        ...UNSEALED,
      })
    else tx.db.sealedEventEntries.key.update({ ...entry, status: input.status })
    touchEvent(tx, host)
    resolveEntryRequests(tx, host, [input.userId])
    if (input.status === 'rejected') return productJson({ rejected: entry.status !== 'rejected', resealIds })
    return productJson(entry.status !== 'accepted' ? 'admitted' : 'updated')
  }
  if (operation === 'assign-limit') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('assign-limit'),
        userId: idInput,
        requiredLimit: sealedEventRosterLimitInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    if (event.format !== '2v1') return productJson('wrong-format')
    if (input.requiredLimit !== event.rosterLimit && input.requiredLimit !== alliedSealedEventRosterLimit(event.rosterLimit ?? 0))
      return productJson('wrong-limit')
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted') return productJson('missing')
    const resealIds = entry.requiredLimit !== input.requiredLimit && entry.rosterSnapshot !== undefined ? [entry.userId] : []
    if (entry.requiredLimit !== input.requiredLimit) {
      // A new size takes the entrant out of any allied pair; the partner stays allied and waits for another.
      resealIds.push(...unsealAllies(tx, entry, { teamId: undefined }))
      tx.db.sealedEventEntries.key.update({
        ...entry,
        requiredLimit: input.requiredLimit,
        teamId: undefined,
        ...UNSEALED,
      })
      touchEvent(tx, host)
    }
    return productJson({ resealIds })
  }
  if (operation === 'assign-team') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('assign-team'),
        userIds: z.array(idInput).min(1).max(2),
        teamId: idInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    if ((event.format !== '2v2' && event.format !== '2v1') || event.rosterLimit === undefined) return productJson('wrong-format')
    const userIds = [...new Set(input.userIds)]
    const entries = sealedEventEntriesFor(tx, event.id)
    const targets = entries.filter((entry) => userIds.includes(entry.userId) && entry.status === 'accepted')
    if (targets.length !== userIds.length) return productJson('missing')
    const previousTeamId = targets[0]?.teamId
    if (userIds.length === 2 && previousTeamId && targets.every((entry) => entry.teamId === previousTeamId))
      return productJson({ resealIds: [] })
    const oldTeams = new Set(targets.map((entry) => entry.teamId).filter((id) => id !== undefined))
    const affected = entries.filter((entry) => userIds.includes(entry.userId) || (entry.teamId && oldTeams.has(entry.teamId)))
    clearTeamPicks(tx, event.id, oldTeams)
    if (event.format === '2v1') {
      // An allied list stands on its own, so pairing keeps it unless the entrant was solo and needs a smaller one, or
      // leaves an ally who has read it.
      const allied = alliedSealedEventRosterLimit(event.rosterLimit)
      const paired = userIds.length === 2 ? userIds : []
      const unsealed = affected.filter(
        (entry) => entry.teamId !== undefined || (paired.includes(entry.userId) && entry.requiredLimit !== allied),
      )
      for (const entry of affected) {
        const pairing = paired.includes(entry.userId)
        tx.db.sealedEventEntries.key.update({
          ...entry,
          teamId: pairing ? input.teamId : undefined,
          ...(pairing ? { requiredLimit: allied } : {}),
          ...(unsealed.includes(entry) ? UNSEALED : {}),
        })
      }
      touchEvent(tx, host)
      const resealIds = unsealed.filter((entry) => entry.rosterSnapshot !== undefined).map((entry) => entry.userId)
      return productJson({ resealIds })
    }
    const resealIds = affected.filter((entry) => entry.rosterSnapshot !== undefined).map((entry) => entry.userId)
    for (const entry of affected)
      tx.db.sealedEventEntries.key.update({
        ...entry,
        teamId: undefined,
        requiredLimit: undefined,
        ...UNSEALED,
      })
    if (userIds.length === 2)
      for (const entry of targets)
        tx.db.sealedEventEntries.key.update({
          ...entry,
          teamId: input.teamId,
          requiredLimit: alliedSealedEventRosterLimit(event.rosterLimit),
          ...UNSEALED,
        })
    touchEvent(tx, host)
    return productJson({ resealIds })
  }
  if (operation === 'set-side') {
    const input = sealedEventCommandInput(
      z.object({ op: z.literal('set-side'), side: z.enum(HIDDEN_LIST_GAME_SIDES).nullable(), now: sealedEventTimeInput }),
      value,
    )
    // A group's players take their own seats; a tournament's organizer sizes and pairs its entrants.
    if (host.kind !== 'group') return productJson('forbidden')
    if (event.revealedAt !== undefined || (event.sealBy !== undefined && BigInt(input.now) > event.sealBy)) return productJson('closed')
    if (!isGroupMember(tx, host.group.id, ownerId)) return productJson('members-only')
    const key = JSON.stringify([event.id, ownerId])
    const entry = tx.db.sealedEventEntries.key.find(key)
    if (input.side === null) {
      if (!entry) return productJson('updated')
      holdToSide(tx, event, entry)
      if (entry.teamId) clearTeamPicks(tx, event.id, new Set([entry.teamId]))
      tx.db.sealedEventEntries.key.delete(key)
      touchEvent(tx, host)
      return productJson('updated')
    }
    const seat = hiddenListGameSeat(event.format, event.rosterLimit, input.side)
    if (!seat) return productJson('wrong-format')
    if (entry && entry.teamId === seat.teamId && entry.requiredLimit === seat.requiredLimit) return productJson('updated')
    const held = heldSide(tx, event, ownerId, entry ?? undefined)
    if (held !== undefined && held !== seat.teamId) return productJson('side-locked')
    const taken = sealedEventEntriesFor(tx, event.id).filter(
      (row) =>
        row.userId !== ownerId && row.status === 'accepted' && row.teamId === seat.teamId && row.requiredLimit === seat.requiredLimit,
    ).length
    if (taken >= seat.places) return productJson('full')
    // Both sides' Force Disposition and Warlord picks were made for the old line-up, so each side chooses again.
    clearTeamPicks(tx, event.id, new Set([entry?.teamId, seat.teamId].filter((id): id is string => id !== undefined)))
    if (!entry) insertSealedEventEntry(tx, event.id, ownerId, 'accepted', input.now)
    const current = tx.db.sealedEventEntries.key.find(key)!
    tx.db.sealedEventEntries.key.update({
      ...current,
      status: 'accepted',
      teamId: seat.teamId,
      requiredLimit: seat.requiredLimit,
      // A list sealed for another seat may not fit this one, so it is sealed again.
      ...UNSEALED,
    })
    touchEvent(tx, host)
    return productJson('updated')
  }
  if (operation === 'submit') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('submit'),
        userId: idInput,
        rosterId: idInput,
        rosterName: z.string().max(100),
        rosterLimit: z.number().int().nonnegative().max(10_000).nullable(),
        rosterUpdatedAt: sealedEventTimeInput,
        snapshot: z.string().min(1).max(1_000_000),
        now: sealedEventTimeInput,
      }),
      value,
    )
    // In a hidden-list game sealing a list is how a member takes part, so the first seal also enters them.
    if (
      host.kind === 'group' &&
      event.revealedAt === undefined &&
      !tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId])) &&
      isGroupMember(tx, host.group.id, input.userId)
    )
      insertSealedEventEntry(tx, event.id, input.userId, 'accepted', input.now)
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    // After the reveal only a list an organizer unsealed is replaced; one never sealed would answer every list it shows.
    if (
      !entry ||
      entry.status !== 'accepted' ||
      (event.revealedAt !== undefined && (entry.rosterSnapshot !== undefined || entry.unsealedAt === undefined))
    )
      return productJson({ outcome: 'missing' })
    // The deadline closes sealing until the reveal.
    if (event.revealedAt === undefined && event.sealBy !== undefined && BigInt(input.now) > event.sealBy)
      return productJson({ outcome: 'past-deadline' })
    const requiredLimit = requiredSealedEventRosterLimit(
      (event.format ?? null) as TableShape | null,
      event.rosterLimit ?? null,
      entry.requiredLimit ?? null,
      entry.teamId ?? null,
    )
    const team = event.format === '2v1' || event.format === '2v2'
    if (team && requiredLimit === null) return productJson({ outcome: 'unassigned' })
    if (!team && requiredLimit !== null && input.rosterLimit !== requiredLimit) return productJson({ outcome: 'wrong-limit' })
    const submitted = rosterSnapshotOrNull(input.snapshot)
    if (!submitted) return productJson({ outcome: 'missing' })
    const allowances = sealedEventAllowances(event)
    if (!sealedEventWarlordWaived(submitted, allowances) && !sealedEventWarlordValid(submitted))
      return productJson({ outcome: 'invalid-warlords', format: event.format ?? null })
    const refusal = sealedEventAllowanceRefusal(submitted, allowances)
    if (refusal) return productJson({ outcome: 'disallowed', message: refusal })
    if (event.pointsBudget !== undefined && (submitted.built?.pointsBudget ?? submitted.built?.limit) !== event.pointsBudget)
      return productJson({ outcome: 'wrong-budget', pointsBudget: event.pointsBudget })
    if (!team && submitted.built && !withinArmyPoints(submitted.built, pointsBudgetOf(submitted.built)))
      return productJson({ outcome: 'over-points', points: pointsBudgetOf(submitted.built) })
    const teammate =
      entry.teamId === undefined
        ? undefined
        : sealedEventEntriesFor(tx, event.id).find(
            (row) => row.userId !== input.userId && row.teamId === entry.teamId && row.status === 'accepted',
          )
    if (team) {
      if (!submitted.built) return productJson({ outcome: 'wrong-limit' })
      const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)?.built ?? null
      const seat = teamSeatRefusal(event, entry, submitted.built, partner)
      if (seat.refusal === 'wrong-limit') return productJson({ outcome: 'wrong-limit' })
      if (seat.refusal === 'over-points') return productJson({ outcome: 'over-points', points: seat.points })
      // Allies bring lists saved to the same points total, so the first to seal sets it for the other, unless they share points.
      if (
        partner &&
        !sealedEventSharesPoints(eventPoints(event), { requiredLimit: entry.requiredLimit ?? null }) &&
        pointsBudgetOf(partner) !== pointsBudgetOf(submitted.built)
      )
        return productJson({ outcome: 'ally-mismatch', pointsBudget: pointsBudgetOf(partner) })
    }
    if (event.format === '2v2' && !teammate) return productJson({ outcome: 'unassigned' })
    // After reveal the pair's card is fixed, so a replacement list must leave it one the pair still offers.
    const pick =
      event.revealedAt !== undefined && entry.teamId ? tx.db.sealedEventTeams.key.find(JSON.stringify([event.id, entry.teamId])) : undefined
    if (pick) {
      const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)
      if (partner && !teamDispositionChoices([submitted, partner]).includes(pick.disposition))
        return productJson({ outcome: 'disposition-dropped', disposition: pick.disposition })
    }
    const saved = tx.db.rosters.id.find(input.rosterId)
    if (
      !saved ||
      (saved.userId !== input.userId && !activeLoan(tx, saved.id, input.userId)) ||
      saved.updatedAt !== BigInt(input.rosterUpdatedAt) ||
      (requiredLimit !== null && saved.limit !== (team ? submitted.built?.limit : requiredLimit))
    )
      return productJson({ outcome: 'missing' })
    // Sealing a list for a league's draft is how a member joins it.
    if (leagueId !== undefined && event.revealedAt === undefined) {
      const key = leaguePlayerKey(leagueId, input.userId)
      if (!tx.db.groupLeaguePlayers.key.find(key)) {
        if (leaguePlayers(tx, leagueId).length >= GROUP_LEAGUE_PLAYERS_MAX) return productJson({ outcome: 'full' })
        tx.db.groupLeaguePlayers.insert({ key, leagueId, userId: input.userId, joinedAt: BigInt(input.now), withdrawn: false })
      }
    }
    tx.db.sealedEventEntries.key.update({
      ...entry,
      rosterId: input.rosterId,
      rosterName: input.rosterName,
      rosterSnapshot: input.snapshot,
      submittedAt: BigInt(input.now),
      unsealedAt: undefined,
    })
    touchEvent(tx, host)
    resolveNotices(tx, [input.userId], (notice) => SEAL_NOTICE_KINDS.has(notice.kind) && noticeAboutEvent(tx, notice, host))
    return productJson({ outcome: 'sealed', format: event.format ?? null, requiredLimit })
  }
  if (operation === 'set-team-disposition' || operation === 'set-team-warlord') {
    const warlord = operation === 'set-team-warlord'
    const choice = warlord
      ? sealedEventCommandInput(z.object({ op: z.literal(operation), userId: idInput, now: sealedEventTimeInput }), value).userId
      : sealedEventCommandInput(
          z.object({ op: z.literal(operation), disposition: z.string().min(1).max(64), now: sealedEventTimeInput }),
          value,
        ).disposition
    if (event.revealedAt !== undefined) return productJson({ outcome: 'closed' })
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!entry || entry.status !== 'accepted' || !entry.teamId) return productJson({ outcome: 'missing' })
    const team = eventTeams(tx, event.id, sealedEventEntriesFor(tx, event.id)).find((candidate) => candidate.id === entry.teamId)
    if (!team || !(warlord ? team.warlordChoices : team.choices).includes(choice)) return productJson({ outcome: 'not-offered' })
    if (warlord) setTeamWarlord(tx, event.id, team.id, choice)
    else setTeamPick(tx, event.id, team.id, choice)
    touchEvent(tx, host)
    return productJson({ outcome: 'chosen' })
  }
  if (operation === 'reveal') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('reveal'), now: sealedEventTimeInput }), value)
    if (event.revealedAt !== undefined) return productJson({ outcome: 'not-ready' })
    const actor = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!mayRevealSealedEvent(organizer, actor ? { status: actor.status as SealedEventEntryStatus } : null, host.kind === 'tournament'))
      return productJson({ outcome: 'forbidden' })
    const revealed = revealSealedEvent(tx, event, input.now, ownerId)
    if (revealed.outcome === 'revealed') touchEvent(tx, host)
    return productJson(revealed)
  }
  if (operation === 'unseal') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('unseal'), userId: idInput }), value)
    if (event.revealedAt === undefined) return productJson('not-revealed')
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return productJson('missing')
    tx.db.sealedEventEntries.key.update({ ...entry, ...UNSEALED, unsealedAt: nowMs(tx) })
    // A table's layouts depend on its armies, so a table yet to sit down chooses again around the replacement.
    const tables =
      event.rounds === undefined
        ? [{ round: 0, table: 0 }]
        : roundPairings(tx, event.id).filter(({ aId, bId, battleId }) => !battleId && (aId === input.userId || bId === input.userId))
    for (const seat of tables) tx.db.eventBattlefields.key.delete(JSON.stringify([event.id, seat.round, seat.table]))
    touchEvent(tx, host)
    return productJson('unsealed')
  }
  if (operation === 'remind') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('remind'), now: sealedEventTimeInput }), value)
    const remindedAt = event.remindedAt === undefined ? null : safeNumber(event.remindedAt)
    if (!mayRemindSealedEvent(remindedAt, input.now)) return productJson({ outcome: 'too-soon', remindedAt })
    const recipientIds = sealedEventReminderRecipients(
      {
        revealedAt: event.revealedAt === undefined ? null : safeNumber(event.revealedAt),
        sealBy: event.sealBy === undefined ? null : safeNumber(event.sealBy),
      },
      sealedEventEntriesFor(tx, event.id).map((entry) => ({
        userId: entry.userId,
        status: entry.status as SealedEventEntryStatus,
        submitted: entry.rosterSnapshot !== undefined,
      })),
      input.now,
    ).filter((userId) => userId !== ownerId)
    if (!recipientIds.length) return productJson({ outcome: 'nobody' })
    tx.db.sealedEvents.id.update({ ...event, remindedAt: BigInt(input.now) })
    touchEvent(tx, host)
    return productJson({ outcome: 'reminded', recipientIds })
  }
  if (operation === 'check-in' || operation === 'drop-no-shows') {
    if (event.revealedAt === undefined || event.rounds === undefined || latestSwissRound(tx, event)) return productJson('closed')
    if (operation === 'check-in') {
      const input = sealedEventCommandInput(
        z.object({ op: z.literal('check-in'), userId: idInput, checkedIn: z.boolean(), now: sealedEventTimeInput }),
        value,
      )
      if (input.userId !== ownerId && !organizer) return productJson('forbidden')
      const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
      if (!entry || entry.status !== 'accepted' || entry.droppedAt !== undefined) return productJson('missing')
      tx.db.sealedEventEntries.key.update({ ...entry, checkedInAt: input.checkedIn ? BigInt(input.now) : undefined })
    } else {
      // A team plays with every player it formed with, so nobody drops out of one.
      if (event.teamSize !== undefined) return productJson('closed')
      const input = sealedEventCommandInput(
        z.object({
          op: z.literal('drop-no-shows'),
          now: sealedEventTimeInput,
          expectedUserIds: z.array(idInput).max(SEALED_EVENT_MEMBER_MAX).optional(),
        }),
        value,
      )
      const noShows = sealedEventEntriesFor(tx, event.id).filter(
        (entry) =>
          entry.status === 'accepted' &&
          entry.rosterSnapshot !== undefined &&
          entry.droppedAt === undefined &&
          entry.checkedInAt === undefined,
      )
      const expected = input.expectedUserIds?.sort()
      if (expected) {
        const actual = noShows.map(({ userId }) => userId).sort()
        if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) return productJson('stale')
      }
      for (const entry of noShows) tx.db.sealedEventEntries.key.update({ ...entry, droppedAt: BigInt(input.now) })
    }
    touchEvent(tx, host)
    return productJson('ok')
  }
  if (operation === 'drop') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('drop'), userId: idInput, now: sealedEventTimeInput }), value)
    // An entrant withdraws only themselves; dropping anyone else takes an organizer.
    if (input.userId !== ownerId && !organizer) return productJson('forbidden')
    if (event.revealedAt === undefined || event.rounds === undefined || event.teamSize !== undefined) return productJson('closed')
    const entry = tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted' || entry.droppedAt !== undefined) return productJson('missing')
    tx.db.sealedEventEntries.key.update({ ...entry, droppedAt: BigInt(input.now) })
    // A battle still going at their table stays, but no longer decides it: the opponent takes the table as a bye.
    for (const pairing of roundPairings(tx, event.id))
      if (pairing.battleId !== undefined && (pairing.aId === input.userId || pairing.bId === input.userId)) {
        const battle = tx.db.battles.id.find(pairing.battleId)
        if (!battle || finishedAt(tx, pairing.battleId) === null) tx.db.roundPairings.key.update({ ...pairing, battleId: undefined })
      }
    touchEvent(tx, host)
    return productJson('dropped')
  }
  if (operation === 'create-battle') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('create-battle'),
        id: idInput,
        battleToken: idInput,
        userId: idInput,
        allyIds: z.array(idInput).max(3),
        opponentIds: z.array(idInput).min(1).max(3),
        initialCommands: z.array(commandSchema).max(1_000),
        now: sealedEventTimeInput,
        expectedEntries: z.array(z.object({ userId: idInput, snapshot: z.string().max(1_000_000) })).max(128),
        pairingKey: z
          .string()
          .max(MAX_ID_LENGTH * 2)
          .optional(),
        fixtureKey: z
          .string()
          .max(MAX_ID_LENGTH * 2)
          .optional(),
      }),
      value,
    )
    if (event.revealedAt === undefined) return productJson(false)
    // A revealed game still lists a player who has since left the group, who no longer starts its battles.
    if (host.kind === 'group' && !isGroupMember(tx, host.group.id, ownerId)) return productJson(false)
    // A league's sealed lists play only its fixtures, and each counts for its group as any fixture does.
    const counts = host.kind === 'group' && leagueId !== undefined ? { kind: 'set-battle-group' as const, groupId: host.group.id } : null
    const initialCommands = counts ? [counts, ...input.initialCommands] : input.initialCommands
    const opened =
      leagueId === undefined
        ? undefined
        : input.fixtureKey === undefined
          ? null
          : openFixture(tx, input.fixtureKey, { ...input, guestNames: [], initialCommands })
    if (opened === null || (opened && opened.league.id !== leagueId)) return productJson(false)
    // A Swiss tournament plays only the tables its organizer paired, each once.
    const pairing = input.pairingKey ? tx.db.roundPairings.key.find(input.pairingKey) : undefined
    if (event.rounds !== undefined) {
      const latest = Math.max(0, ...roundPairings(tx, event.id).map((row) => row.round))
      const players = new Set([pairing?.aId, pairing?.bId])
      if (
        !pairing ||
        pairing.eventId !== event.id ||
        pairing.round !== latest ||
        pairing.battleId !== undefined ||
        pairingFinished(tx, pairing) ||
        !players.has(input.userId) ||
        !players.has(input.opponentIds[0]) ||
        input.opponentIds.length !== 1 ||
        input.allyIds.length
      )
        return productJson(false)
    }
    const seatIds = [input.userId, ...input.allyIds, ...input.opponentIds]
    if (seatIds.length > 4 || new Set(seatIds).size !== seatIds.length) return productJson(false)
    const entries = sealedEventEntriesFor(tx, event.id).filter(
      (entry) =>
        entry.status === 'accepted' &&
        entry.rosterSnapshot !== undefined &&
        (event.format === '2v2' || event.format === '2v1' || seatIds.includes(entry.userId)),
    )
    if (
      entries.length !== input.expectedEntries.length ||
      entries.some(
        (entry, index) =>
          entry.userId !== input.expectedEntries[index]?.userId || entry.rosterSnapshot !== input.expectedEntries[index]?.snapshot,
      )
    )
      return productJson(false)
    if (seatIds.some((id) => !entries.some((entry) => entry.userId === id))) return productJson(false)
    const seats = [
      { id: input.userId, side: 0 },
      ...input.allyIds.map((id) => ({ id, side: 0 })),
      ...input.opponentIds.map((id) => ({ id, side: 1 })),
    ]
    insertBattle(
      tx,
      { id: input.id, token: input.battleToken, now: input.now, by: input.userId, seats },
      initialCommands,
      (state, command) =>
        command.kind === 'set-battle-group' && command !== counts
          ? 'a group is chosen during setup'
          : validate(state, input.userId, command, command.kind === 'fix-battlefield' || command.kind === 'fix-clock'),
    )
    // A fixture's battle belongs to its league, which frees the fixture again if the battle is deleted.
    tx.db.eventBattles.insert({ battleId: input.id, eventId: opened?.league.id ?? event.id })
    // The server built the battle's clock from an earlier read, so the event's limit now is the one that holds.
    fixClock(tx, input.id, (opened ? opened.league.clockLimitMinutes : event.clockLimitMinutes) ?? null, input.userId)
    if (opened) {
      tx.db.roundPairings.key.update({ ...opened.fixture, battleId: input.id })
      indexGroupBattle(tx, input.id)
    }
    if (pairing && event.rounds !== undefined) tx.db.roundPairings.key.update({ ...pairing, battleId: input.id })
    touchEvent(tx, host)
    return productJson(true)
  }
  throw new SenderError('Unknown sealed event command')
}

const syncProductActions = {
  create_battle: createBattleIn,
  remove_battle: removeBattleIn,
  request_friend: requestFriendIn,
  accept_friend: acceptFriendIn,
  reject_friend: rejectFriendIn,
  remove_friend: removeFriendIn,
  replace_friend_invite: replaceFriendInviteIn,
  cancel_friend_invite: cancelFriendInviteIn,
  accept_friend_invite: acceptFriendInviteIn,
  update_onboarding: updateOnboardingIn,
  add_to_collection: addToCollectionIn,
  remove_from_collection: removeFromCollectionIn,
  set_collection_models: setCollectionModelsIn,
  set_collection_progress: setCollectionProgressIn,
  set_collection_counts_as: setCollectionCountsAsIn,
  set_collection_wanted: setCollectionWantedIn,
  add_favourite_faction: addFavouriteFactionIn,
  remove_favourite_faction: removeFavouriteFactionIn,
  add_favourite_detachment: addFavouriteDetachmentIn,
  remove_favourite_detachment: removeFavouriteDetachmentIn,
  add_favourite_datasheet: addFavouriteDatasheetIn,
  remove_favourite_datasheet: removeFavouriteDatasheetIn,
  remember_matchup: rememberMatchupIn,
  forget_matchup: forgetMatchupIn,
  save_ability_reminder: saveAbilityReminderIn,
  delete_ability_reminder: deleteAbilityReminderIn,
  set_push_enabled: setPushEnabledIn,
  set_player_defaults: setPlayerDefaultsIn,
  change_roster_folders: changeRosterFoldersIn,
  sealed_event_command: sealedEventCommandIn,
} satisfies Record<SyncProductActionName, unknown>

const syncProductInput = z.object({
  id: z.uuid(),
  owner: idInput,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().nonnegative(),
  name: z.string(),
  args: z.array(z.unknown()).max(8),
  reportApplied: z.boolean().optional(),
})
const SYNC_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000

export const syncReceipt = spacetime.procedure({ id: t.string(), owner: t.string(), fingerprint: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => {
    const receipt = tx.db.syncReceipts.id.find(input.id)
    if (!receipt) return 'null'
    if (receipt.owner !== input.owner || receipt.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
    return productJson({ outcome: receipt.outcome, message: receipt.message })
  }),
)

export const syncProduct = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, (tx) => {
    if (payload.length > 2_100_000) throw new SenderError('Saved action is too large')
    const input = decodePayload(syncProductInput, payload, 'Invalid saved action')
    const prior = tx.db.syncReceipts.id.find(input.id)
    if (prior) {
      if (prior.owner !== input.owner || prior.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
      return input.reportApplied ? productJson({ result: prior.result, applied: false }) : prior.result
    }
    const now = safeNumber(nowMs(tx))
    if (input.createdAt < now - SYNC_RETENTION_MS || input.createdAt > now + 5 * 60_000)
      throw new SenderError('Saved action expired; review it before sending it again')
    const receipts = Array.from(tx.db.syncReceipts.owner.filter(input.owner))
    for (const receipt of receipts) if (receipt.createdAt < BigInt(now - SYNC_RETENTION_MS)) tx.db.syncReceipts.id.delete(receipt.id)
    if (receipts.filter((receipt) => receipt.createdAt >= BigInt(now - SYNC_RETENTION_MS)).length >= 10_000)
      throw new SenderError('Too many recent saved actions')
    if (!Object.hasOwn(syncProductActions, input.name)) throw new SenderError('Unsupported saved action')
    const action = syncProductActions[input.name as keyof typeof syncProductActions]
    const result = action(tx, input.args)
    const decoded: unknown = typeof result === 'string' ? JSON.parse(result) : result
    const refusal = productSyncRefusal(input.name, decoded)
    const encoded = productJson(result)
    tx.db.syncReceipts.insert({
      id: input.id,
      owner: input.owner,
      fingerprint: input.fingerprint,
      createdAt: BigInt(now),
      result: encoded,
      outcome: refusal ? 'refused' : 'applied',
      message: refusal ?? '',
    })
    return input.reportApplied ? productJson({ result: encoded, applied: !refusal }) : encoded
  }),
)
