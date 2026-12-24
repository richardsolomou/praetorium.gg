import { hash } from 'node:crypto'
import { and, eq, gt, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { deletedUser, session } from '../../../db/authSchema'
import {
  DEFAULT_PUSH_NOTIFICATIONS,
  NOTICE_ID,
  NOTICE_RETENTION_MS,
  NOTICES_PER_USER,
  PUSH_TOKENS_PER_USER,
  PUSH_PLATFORMS,
} from '../../../core/notificationConfig'
import { noticeRecipients, type NoticeSubject, noticeSubjectSchema, type StoredNotice } from '../../../core/notifications'
import { rosterPointsMarksSchema } from '../../../core/rosterPointsMarks'
import { loadoutConversionsSchema, rosterConversionsSchema, rosterIdRewritesSchema } from '../../../core/rosterConversions'
import { DEFAULT_PLAYER_DEFAULTS } from '../../../core/playerDefaults'
import { LIST_FILTER_SCOPES, LIST_PREFERENCES_MAX_LENGTH, listPreferencesSchema } from '../../../core/listFilter'
import {
  BATTLE_CHOICE_PICKS_MAX_LENGTH,
  BATTLE_CHOICE_SCOPE_LIMIT,
  battleChoicePicksSchema,
  battleChoiceScopeSchema,
} from '../../../core/battleChoicePicks'
import { isGroupOrganizer } from '../../../core/group'
import {
  ABILITY_REMINDERS_MAX,
  abilityReminderSchema,
  abilityRemindersFromRosters,
  currentAbilityReminder,
  legacyAbilityKey,
  ROSTER_REMINDERS_MAX,
  rosterReminderSchema,
} from '../../../core/reminders'
import { isGuestSeat } from '../../../core/newBattle'
import { UNIT_LOADOUTS_MAX, unitLoadoutNameSchema, unitLoadoutSchema } from '../../../core/unitLoadouts'
import { discoverListKey, discoverListSchema } from '../../../core/rosterTrending'
import { SAVED_LISTS_MAX } from '../../../core/savedLists'
import { DEPLOYMENT_PLANS_MAX, deploymentPlanSaveSchema } from '../../../contracts/deploymentPlans'
import { picksSchema } from '../../../contracts/schemas'
import { withoutUnitNotes } from '../../../core/unitNotes'
import { SenderError, t, type Context, procedure, readProcedure } from '../runtime'
import {
  addFavouriteDatasheetIn,
  addFavouriteDetachmentIn,
  addFavouriteFactionIn,
  byJoined,
  changeRosterTagsIn,
  decodePayload,
  eventHosts,
  eventTitle,
  forgetMatchupIn,
  groupMemberRows,
  hostOrganizerIds,
  idInput,
  moveHeartsToFavourites,
  namedHost,
  nextVersion,
  nowMs,
  recentMatchupsOf,
  recheckAchievements,
  rememberMatchupIn,
  removeFavouriteDatasheetIn,
  removeFavouriteDetachmentIn,
  removeFavouriteFactionIn,
  setPlayerDefaultsIn,
  setPushEnabledIn,
  storedRosterTags,
  timestampArg,
  touchBorrowers,
  touchProduct,
  touchPublic,
  validId,
  type EventHost,
  type GroupRow,
} from '.'

export const favouriteFactionsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.favouriteFactions.userId.filter(userId)).map(({ userId: ownerId, catalogueId, at }) => ({
    userId: ownerId,
    catalogueId,
    at,
  }))
})

export const favouriteDatasheetsByUser = procedure({ userId: t.string() }, async (tx, { userId }) => {
  await moveHeartsToFavourites(tx, userId)
  return (await tx.db.favouriteDatasheets.userId.filter(userId)).map(({ userId: ownerId, entryId, at }) => ({
    userId: ownerId,
    entryId,
    at,
  }))
})

export const addFavouriteDatasheet = procedure({ userId: t.string(), entryId: t.string(), at: t.u64() }, async (ctx, input) => {
  await addFavouriteDatasheetIn(ctx, [input.userId, input.entryId, input.at])
})

export const removeFavouriteDatasheet = procedure({ userId: t.string(), entryId: t.string() }, async (ctx, input) => {
  await removeFavouriteDatasheetIn(ctx, [input.userId, input.entryId])
})

/** A player's saved Discover lists, newest save first; a tie, saved in one instant, follows the list key's code units. */
export const savedListsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.savedLists.userId.filter(userId))
    .toSorted((left, right) =>
      left.savedAt === right.savedAt ? (left.listKey < right.listKey ? -1 : 1) : left.savedAt > right.savedAt ? -1 : 1,
    )
    .map(({ listKey, list, savedAt }) => ({ listKey, list, savedAt }))
})

/** Saves a Discover list once, keeping the first save's time; `already` and `full` change nothing. */
export const saveList = procedure({ userId: t.string(), list: t.string() }, async (ctx, input) => {
  const [userId, payload] = z.tuple([idInput, z.string().max(400)]).parse([input.userId, input.list])
  const list = decodePayload(discoverListSchema, payload, 'Invalid saved list')
  const listKey = discoverListKey(list)
  const key = JSON.stringify([userId, listKey])
  // A save that resolved its list before the account's deletion began keeps no row behind: deleting the data records
  // the deletion in its own transaction, so a save racing it conflicts and reads it on retry.
  const [deleted] = await ctx.sql.select({ id: deletedUser.id }).from(deletedUser).where(eq(deletedUser.id, userId)).limit(1)
  if (deleted) throw new SenderError('Invalid user ID')
  if (await ctx.db.savedLists.key.find(key)) return 'already'
  if ((await ctx.db.savedLists.userId.filter(userId)).length >= SAVED_LISTS_MAX) return 'full'
  await ctx.db.savedLists.insert({ key, userId, listKey, list: JSON.stringify(list), savedAt: nowMs(ctx) })
  await touchProduct(ctx, userId, 'saved-lists')
  return 'saved'
})

export const unsaveList = procedure({ userId: t.string(), listKey: t.string() }, async (ctx, input) => {
  const [userId, listKey] = z.tuple([idInput, z.string().max(400)]).parse([input.userId, input.listKey])
  const removed = await ctx.db.savedLists.key.delete(JSON.stringify([userId, listKey]))
  if (removed) await touchProduct(ctx, userId, 'saved-lists')
  return removed
})

/**
 * A fingerprint of a roster's units as stored, in the picks schema's key order, so a plan reads as stale once a unit is
 * added, removed, reordered or re-equipped, and never for a change that leaves the units alone, such as a lock or a
 * note. Readers of a shared roster read this fingerprint, so it hashes the picks as they read them, without the owner's
 * unit notes: a hash over the notes would let a reader confirm a guess at one.
 */
const rosterUnits = (picks: string) => hash('sha256', JSON.stringify(withoutUnitNotes(picksSchema.parse(JSON.parse(picks)))), 'base64url')

/** Whether the roster's units are no longer those the plan was saved on; true once the roster is gone. */
const unitsChangedOf = (roster: { picks: string } | null) => {
  const units = roster ? rosterUnits(roster.picks) : null
  return (plan: { rosterUnits: string }) => plan.rosterUnits !== units
}

/** A plan's battlefield fingerprint as stored; null for one saved before fingerprints were. */
const layoutFingerprintOf = (plan: { layoutFingerprint?: string | null }) => plan.layoutFingerprint ?? null

/** A player's plans for one roster on one layout, newest save first, without their placements. */
export const deploymentPlansByRoster = readProcedure(
  { userId: t.string(), rosterId: t.string(), layoutId: t.string() },
  async (tx, { userId, rosterId, layoutId }) => {
    const plans = (await tx.db.deploymentPlans.userId.filter(userId)).filter(
      (plan) => plan.rosterId === rosterId && plan.layoutId === layoutId,
    )
    if (!plans.length) return []
    const unitsChanged = unitsChangedOf(await tx.db.rosters.id.find(rosterId))
    return plans
      .toSorted((left, right) => Number(right.savedAt - left.savedAt) || left.id.localeCompare(right.id))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        side: plan.side,
        savedAt: plan.savedAt,
        unitsChanged: unitsChanged(plan),
        layoutFingerprint: layoutFingerprintOf(plan),
      }))
  },
)

/** The layout of the player's newest plan for a roster, which the planner reopens on; null before their first. */
export const lastDeploymentPlanLayout = readProcedure({ userId: t.string(), rosterId: t.string() }, async (tx, { userId, rosterId }) => {
  const plans = (await tx.db.deploymentPlans.userId.filter(userId)).filter((plan) => plan.rosterId === rosterId)
  return plans.toSorted((left, right) => Number(right.savedAt - left.savedAt) || left.id.localeCompare(right.id))[0]?.layoutId ?? null
})

/** The fingerprint of a roster's units as stored now, which a plan's save is checked against; null once it's gone. */
export const deploymentPlanUnits = readProcedure({ rosterId: t.string() }, async (tx, { rosterId }) => {
  const roster = await tx.db.rosters.id.find(rosterId)
  return roster ? rosterUnits(roster.picks) : null
})

/** How many plans the player keeps on each roster, which the plan limit is counted from. */
export const deploymentPlanRosterCounts = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  const counts = new Map<string, number>()
  for (const plan of await tx.db.deploymentPlans.userId.filter(userId)) counts.set(plan.rosterId, (counts.get(plan.rosterId) ?? 0) + 1)
  return [...counts].map(([rosterId, plans]) => ({ rosterId, plans }))
})

/** One of the player's plans with its placements, as stored; null for a plan that isn't theirs. */
export const deploymentPlanOf = readProcedure({ id: t.string(), userId: t.string() }, async (tx, { id, userId }) => {
  const plan = await tx.db.deploymentPlans.id.find(id)
  if (plan?.userId !== userId) return null
  const { rosterId, layoutId, name, side, savedAt, placements } = plan
  const unitsChanged = unitsChangedOf(await tx.db.rosters.id.find(rosterId))(plan)
  const layoutFingerprint = layoutFingerprintOf(plan)
  return { id, rosterId, layoutId, layoutFingerprint, name, side, savedAt, unitsChanged, placements: JSON.parse(placements) as unknown }
})

// Unbounded: hidden plans don't count toward the limit, so a player can keep plans on more hidden rosters than it allows.
const hiddenRosterIdsSchema = z.array(z.string().max(128))

/**
 * Writes a new plan, or the player's own again on its roster and layout, on the roster's units as they are now. `full`,
 * `changed`, for units that changed since the planner read them, and `refused`, for another player's plan, one moved to
 * another roster or layout, or a roster that's gone, change nothing. Plans on `hiddenRosterIds`, rosters the player can
 * no longer open, don't count towards the limit: they can't see them to delete them.
 */
export const saveDeploymentPlan = procedure(
  { userId: t.string(), payload: t.string(), hiddenRosterIds: t.string() },
  async (ctx, input) => {
    if (!validId(input.userId)) throw new SenderError('Invalid deployment plan')
    const plan = decodePayload(deploymentPlanSaveSchema, input.payload, 'Invalid deployment plan')
    const hidden = new Set(decodePayload(hiddenRosterIdsSchema, input.hiddenRosterIds, 'Invalid deployment plan'))
    // The service checked access before this transaction; the account's and the roster's deletion each run in their own,
    // so a save racing either conflicts and reads it here on retry, and leaves no plan behind. The units are read here too,
    // so they're the roster's units this plan is written against.
    const [deleted] = await ctx.sql.select({ id: deletedUser.id }).from(deletedUser).where(eq(deletedUser.id, input.userId)).limit(1)
    if (deleted) throw new SenderError('Invalid user ID')
    const roster = await ctx.db.rosters.id.find(plan.rosterId)
    if (!roster) return 'refused'
    const current = await ctx.db.deploymentPlans.id.find(plan.id)
    if (current && (current.userId !== input.userId || current.rosterId !== plan.rosterId || current.layoutId !== plan.layoutId))
      return 'refused'
    const units = rosterUnits(roster.picks)
    if (plan.rosterUnits !== units) return 'changed'
    const now = nowMs(ctx)
    const row = {
      id: plan.id,
      userId: input.userId,
      rosterId: plan.rosterId,
      rosterUnits: units,
      layoutId: plan.layoutId,
      // The service checked it against the battlefield served now; a release from before it leaves it out.
      layoutFingerprint: plan.layoutFingerprint,
      side: plan.side,
      name: plan.name,
      placements: JSON.stringify(plan.placements),
      savedAt: now,
    }
    if (current) await ctx.db.deploymentPlans.id.update({ ...row, createdAt: current.createdAt })
    else if (
      (await ctx.db.deploymentPlans.userId.filter(input.userId)).filter((kept) => !hidden.has(kept.rosterId)).length >= DEPLOYMENT_PLANS_MAX
    )
      return 'full'
    else await ctx.db.deploymentPlans.insert({ ...row, createdAt: now })
    await touchProduct(ctx, input.userId, 'deployment-plans')
    return 'saved'
  },
)

/** Whether the player had this plan. */
export const deleteDeploymentPlan = procedure({ id: t.string(), userId: t.string() }, async (ctx, { id, userId }) => {
  if ((await ctx.db.deploymentPlans.id.find(id))?.userId !== userId) return false
  await ctx.db.deploymentPlans.id.delete(id)
  await touchProduct(ctx, userId, 'deployment-plans')
  return true
})

export const recentMatchupsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await recentMatchupsOf(tx, userId)).map(({ shared, attacker, defender, at }) => ({ shared, attacker, defender, at }))
})

export const rememberMatchup = procedure(
  {
    userId: t.string(),
    pairing: t.string(),
    shared: t.string(),
    attacker: t.string(),
    defender: t.string(),
    at: t.u64(),
    previews: t.array(t.string()),
  },
  async (ctx, input) => {
    await rememberMatchupIn(ctx, [input.userId, input.pairing, input.shared, input.attacker, input.defender, input.at, input.previews])
  },
)

export const forgetMatchup = procedure({ userId: t.string(), pairing: t.string(), previews: t.array(t.string()) }, (ctx, input) =>
  forgetMatchupIn(ctx, [input.userId, input.pairing, input.previews]),
)

export const abilityRemindersByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.abilityReminders.userId.filter(userId))
    .toSorted((left, right) => left.key.localeCompare(right.key))
    .map((row) => JSON.parse(row.reminder) as unknown)
})

/** `full` changes nothing; replacing an alert the player already has never counts against the limit. */
export const saveAbilityReminder = procedure({ userId: t.string(), payload: t.string(), at: t.u64() }, (tx, input) =>
  saveAbilityReminderIn(tx, [input.userId, input.payload, input.at]),
)

export const deleteAbilityReminder = procedure({ userId: t.string(), key: t.string() }, async (ctx, input) => {
  await deleteAbilityReminderIn(ctx, [input.userId, input.key])
})

export async function saveAbilityReminderIn(tx: Context, args: unknown[]) {
  const [userId, payload, at] = z.tuple([idInput, z.string().max(20_000), timestampArg]).parse(args)
  const reminder = decodePayload(abilityReminderSchema.strict(), payload, 'Invalid reminder')
  return (await writeAbilityReminder(tx, userId, reminder, at)) ? 'saved' : 'full'
}

export async function deleteAbilityReminderIn(tx: Context, args: unknown[]) {
  const [userId, key] = z.tuple([idInput, z.string().max(240)]).parse(args)
  if (await tx.db.abilityReminders.key.delete(JSON.stringify([userId, key]))) await touchProduct(tx, userId, 'settings')
}

export async function writeAbilityReminder(tx: Context, userId: string, reminder: z.infer<typeof abilityReminderSchema>, at: bigint) {
  const key = JSON.stringify([userId, reminder.key])
  const current = await tx.db.abilityReminders.key.find(key)
  const row = { key, userId, reminder: JSON.stringify(reminder), updatedAt: at }
  if (current) await tx.db.abilityReminders.key.update(row)
  else if ((await tx.db.abilityReminders.userId.filter(userId)).length >= ABILITY_REMINDERS_MAX) return false
  else await tx.db.abilityReminders.insert(row)
  await touchProduct(tx, userId, 'settings')
  return true
}

/** An alert the player has since set again under its current key keeps that newer one. */
export async function migrateAbilityReminder(tx: Context, key: string) {
  const row = await tx.db.abilityReminders.key.find(key)
  const parsed = row && abilityReminderSchema.safeParse(JSON.parse(row.reminder))
  if (!row || !parsed?.success) return false
  const reminder = currentAbilityReminder(parsed.data)
  if (reminder === parsed.data) return false
  await tx.db.abilityReminders.key.delete(key)
  const current = JSON.stringify([row.userId, reminder.key])
  if (!(await tx.db.abilityReminders.key.find(current)))
    await tx.db.abilityReminders.insert({ ...row, key: current, reminder: JSON.stringify(reminder) })
  await touchProduct(tx, row.userId, 'settings')
  return true
}

/**
 * A roster's prep without the per-unit alerts older builds kept in it, which become the owner's ability alerts. A
 * migration also replaces an account alert set before the roster was saved at `savedAt`; a save only adds alerts the
 * account lacks, since an older tab or a queued offline save can carry alerts the player has since changed. Alerts the
 * full account refuses stay in the prep for a later save or migration to adopt.
 */
export async function adoptRosterReminders(
  tx: Context,
  userId: string,
  prep: string | null | undefined,
  savedAt: bigint,
  mode: 'migrate' | 'save',
) {
  if (!prep) return undefined
  const { reminders, ...rest } = z.record(z.string(), z.unknown()).parse(JSON.parse(prep))
  if (reminders === undefined) return prep
  const kept = rosterReminderSchema.array().max(ROSTER_REMINDERS_MAX).safeParse(reminders)
  if (!kept.success) return JSON.stringify(rest)
  const refused = new Set<string>()
  for (const reminder of abilityRemindersFromRosters([{ updatedAt: 0, reminders: kept.data }])) {
    const current = await tx.db.abilityReminders.key.find(JSON.stringify([userId, reminder.key]))
    if (current && (mode === 'save' || current.updatedAt >= savedAt)) continue
    if (!(await writeAbilityReminder(tx, userId, reminder, savedAt))) refused.add(reminder.key)
  }
  const left = kept.data.filter((reminder) => refused.has(legacyAbilityKey(reminder)))
  return JSON.stringify(left.length ? { ...rest, reminders: left } : rest)
}

export const addFavouriteFaction = procedure({ userId: t.string(), catalogueId: t.string(), at: t.u64() }, async (ctx, input) => {
  await addFavouriteFactionIn(ctx, [input.userId, input.catalogueId, input.at])
})

export const removeFavouriteFaction = procedure(
  { userId: t.string(), catalogueId: t.string(), previews: t.array(t.string()) },
  async (ctx, input) => {
    await removeFavouriteFactionIn(ctx, [input.userId, input.catalogueId, input.previews])
  },
)

export const unitLoadoutsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.unitLoadouts.userId.filter(userId))
    .toSorted((left, right) => Number(right.createdAt - left.createdAt) || left.id.localeCompare(right.id))
    .map(({ id, name, catalogueId, pick, joined, createdAt }) => ({
      id,
      name,
      catalogueId,
      pick: JSON.parse(pick) as unknown,
      ...(joined ? { joined: JSON.parse(joined) as unknown } : {}),
      createdAt,
    }))
})

/** `saved` also answers a retried save; `full` and `refused` change nothing. */
export const saveUnitLoadout = procedure(
  { id: t.string(), userId: t.string(), payload: t.string(), at: t.u64() },
  async (tx, { id, userId, payload, at }) => {
    if (!validId(id) || !validId(userId)) throw new SenderError('Invalid loadout')
    const loadout = decodePayload(unitLoadoutSchema.strict(), payload, 'Invalid loadout')
    const current = await tx.db.unitLoadouts.id.find(id)
    if (current) return current.userId === userId ? 'saved' : 'refused'
    if ((await tx.db.unitLoadouts.userId.filter(userId)).length >= UNIT_LOADOUTS_MAX) return 'full'
    await tx.db.unitLoadouts.insert({
      id,
      userId,
      name: loadout.name,
      catalogueId: loadout.catalogueId,
      pick: JSON.stringify(loadout.pick),
      createdAt: at,
      joined: loadout.joined && JSON.stringify(loadout.joined),
    })
    await touchProduct(tx, userId, 'rosters')
    return 'saved'
  },
)

/** Only the name changes, so rosters and searches keep finding the same loadout. */
export const renameUnitLoadout = procedure({ id: t.string(), userId: t.string(), name: t.string() }, async (tx, input) => {
  const name = unitLoadoutNameSchema.safeParse(input.name)
  if (!name.success) throw new SenderError('Invalid loadout')
  const current = await tx.db.unitLoadouts.id.find(input.id)
  if (current?.userId !== input.userId) return false
  await tx.db.unitLoadouts.id.update({ ...current, name: name.data })
  await touchProduct(tx, input.userId, 'rosters')
  return true
})

export const deleteUnitLoadout = procedure({ id: t.string(), userId: t.string() }, async (tx, { id, userId }) => {
  if ((await tx.db.unitLoadouts.id.find(id))?.userId !== userId) return false
  await tx.db.unitLoadouts.id.delete(id)
  await touchProduct(tx, userId, 'rosters')
  return true
})

export const favouriteDetachmentsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.favouriteDetachments.userId.filter(userId)).map(({ userId: ownerId, catalogueId, detachmentId, at }) => ({
    userId: ownerId,
    catalogueId,
    detachmentId,
    at,
  }))
})

export const addFavouriteDetachment = procedure(
  { userId: t.string(), catalogueId: t.string(), detachmentId: t.string(), at: t.u64() },
  async (ctx, input) => {
    await addFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId, input.at])
  },
)

export const removeFavouriteDetachment = procedure(
  { userId: t.string(), catalogueId: t.string(), detachmentId: t.string(), previews: t.array(t.string()) },
  async (ctx, input) => {
    await removeFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId, input.previews])
  },
)

export const pushEnabled = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return (await tx.db.pushPreferences.userId.find(userId))?.enabled ?? DEFAULT_PUSH_NOTIFICATIONS
})

export const setPushEnabled = procedure({ userId: t.string(), enabled: t.bool(), now: t.u64() }, (tx, input) =>
  setPushEnabledIn(tx, [input.userId, input.enabled, input.now]),
)

export const playerDefaults = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  const row = await tx.db.playerDefaults.userId.find(userId)
  return row ? { rosterVisibility: row.rosterVisibility, battleSize: row.battleSize } : DEFAULT_PLAYER_DEFAULTS
})

/** The folders saved before tags, as an app opened before them reads them; nothing changes them any more. */
export const rosterFoldersByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  const stored = await tx.db.rosterFolders.userId.find(userId)
  return stored ? (JSON.parse(stored.folders) as unknown) : { folders: [], filed: {} }
})

export const rosterTagsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => storedRosterTags(tx, userId))

export const changeRosterTags = procedure({ userId: t.string(), change: t.string(), now: t.u64() }, (tx, input) =>
  changeRosterTagsIn(tx, [input.userId, input.change, input.now]),
)

export const setPlayerDefaults = procedure(
  { userId: t.string(), rosterVisibility: t.string(), battleSize: t.u32(), now: t.u64() },
  (tx, input) => setPlayerDefaultsIn(tx, [input.userId, input.rosterVisibility, input.battleSize, input.now]),
)

export const listFilterPreferences = readProcedure({ userId: t.string() }, async (tx, { userId }) =>
  Object.fromEntries((await tx.db.listFilterPreferences.userId.filter(userId)).map((row) => [row.scope, JSON.parse(row.preferences)])),
)

export const setListFilterPreferences = procedure(
  { userId: t.string(), scope: t.string(), preferences: t.string(), now: t.u64() },
  async (tx, input) => {
    if (
      !validId(input.userId) ||
      !(LIST_FILTER_SCOPES as readonly string[]).includes(input.scope) ||
      input.preferences.length > LIST_PREFERENCES_MAX_LENGTH
    )
      throw new SenderError('Invalid list preferences')
    const preferences = JSON.stringify(decodePayload(listPreferencesSchema, input.preferences, 'Invalid list preferences'))
    const id = `${input.userId}:${input.scope}`
    const row = { id, userId: input.userId, scope: input.scope, preferences, at: input.now }
    if (await tx.db.listFilterPreferences.id.find(id)) await tx.db.listFilterPreferences.id.update(row)
    else await tx.db.listFilterPreferences.insert(row)
    return true
  },
)

export const battleChoices = readProcedure({ userId: t.string(), scope: t.string() }, async (tx, input) => {
  const row = await tx.db.battleChoices.key.find(JSON.stringify([input.userId, input.scope]))
  return row ? (JSON.parse(row.picks) as unknown) : null
})

export const setBattleChoices = procedure({ userId: t.string(), scope: t.string(), picks: t.string(), at: t.u64() }, async (ctx, input) => {
  const [userId, scope, at] = z.tuple([idInput, battleChoiceScopeSchema, timestampArg]).parse([input.userId, input.scope, input.at])
  if (input.picks.length > BATTLE_CHOICE_PICKS_MAX_LENGTH) throw new SenderError('Invalid battle choices')
  const picks = JSON.stringify(decodePayload(battleChoicePicksSchema, input.picks, 'Invalid battle choices'))
  const key = JSON.stringify([userId, scope])
  const row = { key, userId, scope, picks, at }
  if (await ctx.db.battleChoices.key.find(key)) await ctx.db.battleChoices.key.update(row)
  else await ctx.db.battleChoices.insert(row)
  const kept = (await ctx.db.battleChoices.userId.filter(userId)).sort((a, b) => (a.at === b.at ? 0 : a.at > b.at ? -1 : 1))
  for (const old of kept.slice(BATTLE_CHOICE_SCOPE_LIMIT)) await ctx.db.battleChoices.key.delete(old.key)
})

export const registerPushToken = procedure(
  { userId: t.string(), token: t.string(), platform: t.string(), sessionId: t.option(t.string()), now: t.u64() },
  async (ctx, input) => {
    if (
      !validId(input.userId) ||
      !input.token ||
      input.token.length > 256 ||
      (input.sessionId !== undefined && !validId(input.sessionId)) ||
      !(PUSH_PLATFORMS as readonly string[]).includes(input.platform)
    ) {
      throw new SenderError('Invalid push device')
    }
    const current = await ctx.db.pushTokens.token.find(input.token)
    const row = {
      token: input.token,
      userId: input.userId,
      platform: input.platform,
      sessionId: input.sessionId,
      createdAt: current?.createdAt ?? input.now,
      lastSeenAt: input.now,
    }
    if (current) await ctx.db.pushTokens.token.update(row)
    else {
      await ctx.db.pushTokens.insert(row)
      await recheckAchievements(ctx, input.userId, true)
    }
    const devices = (await ctx.db.pushTokens.userId.filter(input.userId)).sort(
      (left, right) =>
        (right.lastSeenAt > left.lastSeenAt ? 1 : right.lastSeenAt < left.lastSeenAt ? -1 : 0) || right.token.localeCompare(left.token),
    )
    for (const device of devices.slice(PUSH_TOKENS_PER_USER)) await ctx.db.pushTokens.token.delete(device.token)
  },
)

export const unregisterPushToken = procedure(
  { userId: t.string(), token: t.option(t.string()), sessionId: t.option(t.string()) },
  async (ctx, input) => {
    const named = input.token === undefined ? null : await ctx.db.pushTokens.token.find(input.token)
    const registered = input.sessionId === undefined ? [] : await ctx.db.pushTokens.sessionId.filter(input.sessionId)
    const owned = [...(named ? [named] : []), ...registered].filter((row) => row.userId === input.userId)
    for (const token of new Set(owned.map((row) => row.token))) await ctx.db.pushTokens.token.delete(token)
    if (owned.length) await recheckAchievements(ctx, input.userId, true)
  },
)

/** Forgets every device of the account, whether or not the session that registered it is still live. */
export const forgetPushDevices = procedure({ userId: t.string() }, async (ctx, { userId }) => {
  const devices = await ctx.db.pushTokens.userId.filter(userId)
  for (const device of devices) await ctx.db.pushTokens.token.delete(device.token)
  if (devices.length) await recheckAchievements(ctx, userId, true)
})

export const deletePushTokens = procedure({ tokens: t.array(t.string()) }, async (ctx, { tokens }) => {
  if (tokens.length > 1_000) throw new SenderError('Too many push devices')
  for (const token of new Set(tokens)) {
    const row = await ctx.db.pushTokens.token.find(token)
    if (!row) continue
    await ctx.db.pushTokens.token.delete(token)
    await recheckAchievements(ctx, row.userId, true)
  }
})

/**
 * The devices a notice for these players goes to. A device registered by a session that has since ended or expired is
 * left out, even if ending the session failed to forget it: the session, not the device's own goodbye, decides.
 */
export const pushTargets = readProcedure({ userIds: t.array(t.string()) }, async (tx, { userIds }) => {
  if (userIds.length > 100) throw new SenderError('Too many notification recipients')
  const devices: { userId: string; token: string; sessionId?: string }[] = []
  for (const userId of new Set(userIds)) {
    if (await tx.db.practiceOpponents.userId.find(userId)) continue
    devices.push(...(await tx.db.pushTokens.userId.filter(userId)))
  }
  const sessionIds = [...new Set(devices.flatMap((device) => (device.sessionId === undefined ? [] : [device.sessionId])))]
  const live = new Set(
    sessionIds.length
      ? (
          await tx.sql
            .select({ id: session.id })
            .from(session)
            .where(and(inArray(session.id, sessionIds), gt(session.expiresAt, new Date(Number(tx.now)))))
        ).map((row) => row.id)
      : [],
  )
  return devices
    .filter((device) => device.sessionId === undefined || live.has(device.sessionId))
    .map((device) => ({ userId: device.userId, token: device.token }))
})

/**
 * The active lists of a page of players a notice can reach, after `after` in id order: they have a device, have not
 * turned notifications off, and are not a practice opponent; with each of their lists' points marks.
 */
export const pushRosters = readProcedure({ after: t.string(), limit: t.u32() }, async (tx, { after, limit }) => {
  if (limit < 1 || limit > 100) throw new SenderError('Invalid push roster page')
  const userIds: string[] = []
  for (const userId of new Set((await tx.db.pushTokens.iter()).map((device) => device.userId))) {
    if (!(userId > after)) continue
    if (await tx.db.practiceOpponents.userId.find(userId)) continue
    if (!((await tx.db.pushPreferences.userId.find(userId))?.enabled ?? DEFAULT_PUSH_NOTIFICATIONS)) continue
    userIds.push(userId)
  }
  userIds.sort()
  const page = userIds.slice(0, limit)
  const rosters = []
  const marks = []
  for (const userId of page) {
    rosters.push(...(await tx.db.rosters.userId.filter(userId)).filter((row) => !row.archived))
    marks.push(...(await tx.db.rosterPointsMarks.userId.filter(userId)))
  }
  return { rosters, marks, next: userIds.length > limit ? page.at(-1)! : null }
})

/** Whether `revision` is the newest that priced lists, recording it as such when it has never priced any. */
export async function newestPointsRevision(ctx: Context, revision: string) {
  const revisions = await ctx.db.rosterPointsRevisions.iter()
  const newest = revisions.reduce<(typeof revisions)[number] | undefined>(
    (last, row) => (last && last.order > row.order ? last : row),
    undefined,
  )
  if (newest?.revision === revision) return true
  if (revisions.some((row) => row.revision === revision)) return false
  await ctx.db.rosterPointsRevisions.insert({ revision, order: (newest?.order ?? 0) + 1 })
  return true
}

/**
 * Stores each list's total as its mark's prices revision prices it and returns the marks it replaced, in one
 * transaction, so the same update is compared, and its notice sent, at most once. A run whose `revision`, what it priced
 * from, a newer one has replaced, as after a rollback or on a server a deploy is retiring, changes nothing, so its players
 * never hear the update reversed and then again.
 */
export const replaceRosterPointsMarks = procedure({ revision: t.string(), marks: t.string() }, async (tx, input) => {
  if (!input.revision || input.revision.length > 200) throw new SenderError('Invalid points revision')
  const marks = decodePayload(rosterPointsMarksSchema, input.marks, 'Invalid points marks')
  if (!(await newestPointsRevision(tx, input.revision))) return []
  const previous = []
  for (const mark of marks) {
    const roster = await tx.db.rosters.id.find(mark.rosterId)
    // A list archived or edited since the run read it is left for the next run, which reads it as it is now.
    if (roster?.userId !== mark.userId || roster.updatedAt !== BigInt(mark.updatedAt)) continue
    const current = await tx.db.rosterPointsMarks.rosterId.find(mark.rosterId)
    const row = { ...mark, updatedAt: BigInt(mark.updatedAt) }
    if (current) {
      previous.push(current)
      await tx.db.rosterPointsMarks.rosterId.update(row)
    } else await tx.db.rosterPointsMarks.insert(row)
  }
  return previous
})

/**
 * Writes lists a script moved from a retired rules version to the current one, each with what its notice names. A list
 * edited, moved or deleted since the script read it is skipped, for a later run to convert as it is then, and so is one
 * converted before, whose notice keeps what its first move changed; a batch commits as one transaction, so one sent again
 * changes nothing.
 */
export const convertRetiredRosters = procedure({ rows: t.string() }, async (tx, input) => {
  const rows = decodePayload(rosterConversionsSchema, input.rows, 'Invalid roster conversions')
  let converted = 0
  for (const row of rows) {
    const current = await tx.db.rosters.id.find(row.rosterId)
    if (current?.userId !== row.userId || current.updatedAt !== BigInt(row.updatedAt)) continue
    if (await tx.db.rosterConversions.rosterId.find(row.rosterId)) continue
    const now = nowMs(tx)
    // A new version also stops the save date reading the plain book ID as the retired rules it was saved under.
    await tx.db.rosters.id.update({
      ...current,
      catalogueId: row.catalogueId,
      detachmentId: JSON.stringify(row.detachmentIds),
      borrowedDetachmentId: row.borrowedDetachmentId ?? undefined,
      disposition: row.disposition ?? undefined,
      picks: row.picks,
      updatedAt: nextVersion(current, now),
    })
    const { record } = row
    await tx.db.rosterConversions.insert({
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
    await touchProduct(tx, row.userId, 'rosters')
    await touchBorrowers(tx, row.rosterId)
    if (current.visibility !== 'private') await touchPublic(tx, 'rosters')
    converted++
  }
  return { converted, skipped: rows.length - converted }
})

/**
 * Writes saved unit loadouts a script moved from a retired rules version to the current one, as every list a read applies
 * them to already moved them, for an operator alone. A loadout changed or deleted since the script read it is skipped, for
 * a later run to move as it is then. It keeps its name and save date, records no conversion and tells no one, since what a
 * read of it gives does not change; a batch commits as one transaction, so one sent again moves nothing.
 */
export const convertRetiredLoadouts = procedure({ rows: t.string() }, async (tx, input) => {
  const rows = decodePayload(loadoutConversionsSchema, input.rows, 'Invalid loadout conversions')
  let converted = 0
  for (const row of rows) {
    const current = await tx.db.unitLoadouts.id.find(row.loadoutId)
    if (
      current?.userId !== row.userId ||
      current.catalogueId !== row.read.catalogueId ||
      current.pick !== row.read.pick ||
      (current.joined ?? null) !== row.read.joined
    )
      continue
    // The moved loadout must be one a save could store, so its reads and the next save of it take it as they take any.
    const loadout = unitLoadoutSchema.strict().safeParse({
      name: current.name,
      catalogueId: row.catalogueId,
      pick: decodePayload(z.unknown(), row.pick, 'Invalid loadout conversions'),
      ...(row.joined === null ? {} : { joined: decodePayload(z.unknown(), row.joined, 'Invalid loadout conversions') }),
    })
    if (!loadout.success) throw new SenderError('Invalid loadout conversions')
    await tx.db.unitLoadouts.id.update({
      ...current,
      catalogueId: loadout.data.catalogueId,
      pick: JSON.stringify(loadout.data.pick),
      joined: loadout.data.joined && JSON.stringify(loadout.data.joined),
    })
    converted++
  }
  return { converted, skipped: rows.length - converted }
})

/**
 * Writes stored rosters a script rewrote to the IDs every read of them already gives (`scripts/rewriteRosterIds.ts`), for
 * an operator alone. A row is written only while it still stores, at the same version, the book, Detachments, borrowed
 * Detachment and picks the script read, and never while it is the list an unrevealed sealed entry was submitted from,
 * whose owner would be asked to replace an unchanged sealed list; a later run after the reveal takes it. It keeps its
 * version and every other field, records no conversion and tells no one, since nothing a read of it gives changes. A
 * batch commits as one transaction, so one sent again rewrites nothing.
 */
export const rewriteRosterIds = procedure({ rows: t.string() }, async (tx, input) => {
  const rows = decodePayload(rosterIdRewritesSchema, input.rows, 'Invalid roster ID rewrites')
  let rewritten = 0
  let sealed = 0
  for (const row of rows) {
    const current = await tx.db.rosters.id.find(row.rosterId)
    if (
      current?.userId !== row.userId ||
      current.updatedAt !== BigInt(row.updatedAt) ||
      current.catalogueId !== row.read.catalogueId ||
      (current.detachmentId ?? null) !== row.read.detachmentId ||
      (current.borrowedDetachmentId ?? null) !== row.read.borrowedDetachmentId ||
      current.picks !== row.read.picks
    )
      continue
    if (await sealedSource(tx, current.userId, current.id)) {
      sealed++
      continue
    }
    await tx.db.rosters.id.update({
      ...current,
      catalogueId: row.catalogueId,
      detachmentId: JSON.stringify(row.detachmentIds),
      borrowedDetachmentId: row.borrowedDetachmentId ?? undefined,
      picks: row.picks,
    })
    rewritten++
  }
  return { rewritten, sealed, skipped: rows.length - rewritten - sealed }
})

/** Whether a roster is the list one of its owner's sealed entries was submitted from, in an event not yet revealed. */
async function sealedSource(tx: Context, userId: string, rosterId: string) {
  for (const entry of await tx.db.sealedEventEntries.userId.filter(userId)) {
    if (entry.rosterId !== rosterId || entry.rosterSnapshot === undefined) continue
    const event = await tx.db.sealedEvents.id.find(entry.eventId)
    if (event && event.revealedAt === undefined) return true
  }
  return false
}

/** What moving a list from a retired rules version changed, for its owner alone. */
export const rosterConversionFor = readProcedure({ rosterId: t.string(), userId: t.string() }, async (tx, input) => {
  const row = await tx.db.rosterConversions.rosterId.find(input.rosterId)
  if (!row || row.userId !== input.userId) return null
  const { rosterId: _rosterId, userId: _userId, repick, points, carried, ...record } = row
  const parsed = { repick: JSON.parse(repick) as unknown, points: JSON.parse(points) as unknown, carried: JSON.parse(carried) as unknown }
  return { ...record, ...parsed }
})

/** A browser subscription; its endpoint was checked against the browser push services before it got here. */
export const registerWebPushSubscription = procedure(
  { userId: t.string(), endpoint: t.string(), p256dh: t.string(), auth: t.string(), now: t.u64() },
  async (ctx, input) => {
    if (
      !validId(input.userId) ||
      !input.endpoint.startsWith('https://') ||
      input.endpoint.length > 1_024 ||
      input.p256dh.length !== 87 ||
      input.auth.length !== 22
    ) {
      throw new SenderError('Invalid web push subscription')
    }
    const current = await ctx.db.webPushSubscriptions.endpoint.find(input.endpoint)
    const row = {
      endpoint: input.endpoint,
      userId: input.userId,
      p256dh: input.p256dh,
      auth: input.auth,
      createdAt: current?.createdAt ?? input.now,
      lastSeenAt: input.now,
    }
    if (current) await ctx.db.webPushSubscriptions.endpoint.update(row)
    else await ctx.db.webPushSubscriptions.insert(row)
    const browsers = (await ctx.db.webPushSubscriptions.userId.filter(input.userId)).sort(
      (left, right) =>
        (right.lastSeenAt > left.lastSeenAt ? 1 : right.lastSeenAt < left.lastSeenAt ? -1 : 0) ||
        right.endpoint.localeCompare(left.endpoint),
    )
    for (const browser of browsers.slice(PUSH_TOKENS_PER_USER)) await ctx.db.webPushSubscriptions.endpoint.delete(browser.endpoint)
  },
)

export const unregisterWebPushSubscription = procedure({ userId: t.string(), endpoint: t.string() }, async (ctx, input) => {
  if ((await ctx.db.webPushSubscriptions.endpoint.find(input.endpoint))?.userId === input.userId)
    await ctx.db.webPushSubscriptions.endpoint.delete(input.endpoint)
})

export const deleteWebPushSubscriptions = procedure({ endpoints: t.array(t.string()) }, async (ctx, { endpoints }) => {
  if (endpoints.length > 1_000) throw new SenderError('Too many web push subscriptions')
  for (const endpoint of new Set(endpoints)) await ctx.db.webPushSubscriptions.endpoint.delete(endpoint)
})

export const webPushTargets = readProcedure({ userIds: t.array(t.string()) }, async (tx, { userIds }) => {
  if (userIds.length > 100) throw new SenderError('Too many notification recipients')
  const targets: { userId: string; endpoint: string; p256dh: string; auth: string }[] = []
  for (const userId of new Set(userIds)) {
    if (await tx.db.practiceOpponents.userId.find(userId)) continue
    for (const browser of await tx.db.webPushSubscriptions.userId.filter(userId))
      targets.push({ userId, endpoint: browser.endpoint, p256dh: browser.p256dh, auth: browser.auth })
  }
  return targets
})

/** Rows one write may add: a reveal tells every entrant of a large tournament at once. */
export const NOTICE_ROWS_PER_WRITE = 1_000

export const noticeWrite = z.object({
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

export type NoticeRow = { id: bigint; at: bigint }

export function newestNoticeFirst(left: NoticeRow, right: NoticeRow) {
  return right.at > left.at ? 1 : right.at < left.at ? -1 : right.id > left.id ? 1 : right.id < left.id ? -1 : 0
}

/** Keeps a player's newest notices within the limit and the retention, so the table never grows past what a list shows. */
export async function pruneNotices(ctx: Context, userId: string, now: bigint) {
  for (const row of (await heldNotices(ctx, userId, now)).expired) await ctx.db.notices.id.delete(row.id)
}

/** A player's notices, newest first, apart from those past the limit or the retention. */
async function heldNotices(ctx: Context, userId: string, now: bigint) {
  const cutoff = now - BigInt(NOTICE_RETENTION_MS)
  const rows = (await ctx.db.notices.userId.filter(userId)).sort(newestNoticeFirst)
  const kept = rows.filter((row, index) => index < NOTICES_PER_USER && row.at >= cutoff)
  return { kept, expired: rows.filter((row) => !kept.includes(row)) }
}

/** Keeps each notice for its recipients, who see it on every device they sign in on; answers each notice's stored id by recipient. */
export const storeNotices = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(noticeWrite, payload, 'Invalid notices')
  const now = BigInt(input.now)
  const recipients = new Set<string>()
  let rows = 0
  const ids: Record<string, string>[] = []
  for (const { recipientIds, ...notice } of input.notices) {
    const stored = JSON.stringify(notice)
    const byRecipient: Record<string, string> = {}
    for (const userId of noticeRecipients({ ...notice, recipientIds })) {
      if (isGuestSeat(userId) || (await tx.db.practiceOpponents.userId.find(userId))) continue
      if (++rows > NOTICE_ROWS_PER_WRITE) throw new SenderError('Too many notices')
      byRecipient[userId] = String((await tx.db.notices.insert({ id: 0n, userId, notice: stored, at: now, readAt: undefined })).id)
      recipients.add(userId)
    }
    ids.push(byRecipient)
  }
  for (const userId of recipients) {
    await pruneNotices(tx, userId, now)
    await touchProduct(tx, userId, 'notifications')
  }
  return ids
})

/**
 * A player's notices, newest first, without those whose subject has gone, and whether any has expired, for the reader to have
 * them dropped: most reads find none, and one that writes nothing holds up no write.
 */
export const noticesByUser = readProcedure({ userId: t.string(), now: t.u64() }, async (tx, { userId, now }) => {
  const { kept, expired } = await heldNotices(tx, userId, now)
  const rows = kept.map((row) => ({ row, notice: JSON.parse(row.notice) as NoticeSubject }))
  const subjects = rows.map(({ notice }) => notice)
  const [events, groups, battles] = await Promise.all([
    eventHosts(
      tx,
      subjects.flatMap((notice) => ('sealedEventToken' in notice ? [notice.sealedEventToken] : [])),
    ),
    tx.db.groups.token.filterAny(subjects.flatMap((notice) => ('groupToken' in notice ? [notice.groupToken] : []))),
    tx.db.battles.token.filterAny(subjects.flatMap((notice) => (notice.kind === 'battle-created' ? [notice.battleToken] : []))),
  ])
  const groupTokens = new Set(groups.map((group) => group.token))
  const battleIds = new Map(battles.map((battle) => [battle.token, battle.id]))
  const seatKey = (battleId: string) => JSON.stringify([battleId, userId])
  const seats = new Set((await tx.db.battleUsers.key.filterAny([...battleIds.values()].map(seatKey))).map((seat) => seat.key))
  const exists = (notice: NoticeSubject) => {
    if (notice.kind === 'battle-created') return battleIds.has(notice.battleToken)
    if ('sealedEventToken' in notice) return events.has(notice.sealedEventToken)
    if ('groupToken' in notice) return groupTokens.has(notice.groupToken)
    return true
  }
  return {
    expired: expired.length > 0,
    notices: rows.flatMap(({ row, notice }) =>
      exists(notice)
        ? [
            {
              ...notice,
              // Whether they already sit in the battle an invitation was for, whose link may have stopped joining since.
              inBattle:
                notice.kind === 'battle-created' && Boolean(notice.invite) && seats.has(seatKey(battleIds.get(notice.battleToken)!)),
              id: String(row.id),
              at: row.at,
              readAt: row.readAt,
            },
          ]
        : [],
    ),
  }
})

/** Drops a player's expired notices, once a read of them finds any. */
export const dropExpiredNotices = procedure({ userId: t.string(), now: t.u64() }, (tx, { userId, now }) => pruneNotices(tx, userId, now))

/** Marks read each of these players' unread notices that match, on every device: doing what a notice asks answers it. */
export async function resolveNotices(
  ctx: Context,
  userIds: Iterable<string>,
  matches: (notice: StoredNotice) => boolean | Promise<boolean>,
) {
  for (const userId of new Set(userIds)) {
    let moved = false
    for (const row of await ctx.db.notices.userId.filter(userId)) {
      if (row.readAt !== undefined || !(await matches(JSON.parse(row.notice) as StoredNotice))) continue
      await ctx.db.notices.id.update({ ...row, readAt: nowMs(ctx) })
      moved = true
    }
    if (moved) await touchProduct(ctx, userId, 'notifications')
  }
}

/** Answers a friend request either player sent the other. */
export async function resolveFriendRequests(ctx: Context, leftId: string, rightId: string) {
  for (const [userId, actorId] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const)
    await resolveNotices(ctx, [userId], (notice) => notice.kind === 'friend-requested' && notice.actorId === actorId)
}

/** Answers these players' notices about a battle, such as an invitation they joined or can no longer use. */
export async function resolveBattleNotices(ctx: Context, battleId: string, userIds: Iterable<string>) {
  const token = (await ctx.db.battles.id.find(battleId))?.token
  if (token) await resolveNotices(ctx, userIds, (notice) => notice.kind === 'battle-created' && notice.battleToken === token)
}

export const battleInvitees = async (ctx: Context, battleId: string) =>
  (await ctx.db.battleInvites.battleId.find(battleId))?.invitedIds ?? []

/** Retires a battle's link, answering the invitations sent through it. */
export async function retireBattleInvite(ctx: Context, battleId: string) {
  await resolveBattleNotices(ctx, battleId, await battleInvitees(ctx, battleId))
  return ctx.db.battleInvites.battleId.delete(battleId)
}

/** Answers, for every organizer, these players' requests to join the group. */
export async function resolveGroupRequests(ctx: Context, group: GroupRow, requesterIds: readonly string[]) {
  const members = await groupMemberRows(ctx, group)
  const organizers = members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId)
  await resolveNotices(
    ctx,
    organizers,
    (notice) => notice.kind === 'group-member-requested' && notice.groupToken === group.token && requesterIds.includes(notice.actorId),
  )
}

export const noticeAboutEvent = async (ctx: Context, notice: StoredNotice, host: EventHost) =>
  'sealedEventToken' in notice && (await namedHost(ctx, notice.sealedEventToken, notice.eventToken ?? ''))?.event.id === host.event.id

/** Answers, for every organizer, these players' requests to enter the event. */
export async function resolveEntryRequests(ctx: Context, host: EventHost, requesterIds: readonly string[]) {
  await resolveNotices(
    ctx,
    await hostOrganizerIds(ctx, host),
    async (notice) =>
      notice.kind === 'sealed-event-entry-requested' &&
      requesterIds.includes(notice.actorId) &&
      (await noticeAboutEvent(ctx, notice, host)),
  )
}

/** Notices answered by sealing a list. */
export const SEAL_NOTICE_KINDS = new Set<StoredNotice['kind']>([
  'sealed-event-entry-added',
  'sealed-event-roster-reseal',
  'sealed-event-roster-unsealed',
  'sealed-event-roster-reminder',
])

export const markNoticesRead = procedure({ userId: t.string(), ids: t.array(t.string()), now: t.u64() }, async (tx, input) => {
  if (input.ids.length > NOTICES_PER_USER) throw new SenderError('Too many notices')
  let moved = false
  for (const id of input.ids) {
    if (!NOTICE_ID.test(id)) continue
    const row = await tx.db.notices.id.find(BigInt(id))
    if (row?.userId !== input.userId || row.readAt !== undefined) continue
    await tx.db.notices.id.update({ ...row, readAt: input.now })
    moved = true
  }
  if (moved) await touchProduct(tx, input.userId, 'notifications')
  return moved
})

export const sealedEventNames = readProcedure({ tokens: t.array(t.string()) }, async (tx, { tokens }) => {
  if (tokens.length > 100) throw new SenderError('Too many sealed event names')
  return [...(await eventHosts(tx, tokens))].map(([token, host]): [string, string] => [token, eventTitle(host)])
})

export const groupNames = readProcedure({ tokens: t.array(t.string()) }, async (tx, { tokens }) => {
  if (tokens.length > 100) throw new SenderError('Too many group names')
  return (await tx.db.groups.token.filterAny([...new Set(tokens)])).map((group): [string, string] => [group.token, group.name])
})

export const operatorHealth = readProcedure({}, () => Promise.resolve(true))

export async function sealedEventEntriesFor(ctx: Context, eventId: string) {
  return (await ctx.db.sealedEventEntries.eventId.filter(eventId)).sort(byJoined)
}

export async function droppedFrom(ctx: Context, eventId: string, userId: string) {
  return (await ctx.db.sealedEventEntries.key.find(JSON.stringify([eventId, userId])))?.droppedAt !== undefined
}
