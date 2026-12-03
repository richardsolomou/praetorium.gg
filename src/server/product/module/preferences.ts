import { z } from 'zod'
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
import { rosterConversionsSchema } from '../../../core/rosterConversions'
import { DEFAULT_PLAYER_DEFAULTS } from '../../../core/playerDefaults'
import { NO_ROSTER_FOLDERS } from '../../../core/rosterFolders'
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
import { operatorTx, SenderError, spacetime, t, type Context } from '../runtime'
import {
  addFavouriteDatasheetIn,
  addFavouriteDetachmentIn,
  addFavouriteFactionIn,
  byJoined,
  changeRosterFoldersIn,
  decodePayload,
  eventHost,
  eventTitle,
  forgetMatchupIn,
  groupMemberRows,
  hostOrganizerIds,
  idInput,
  moveHeartsToFavourites,
  namedHost,
  nextVersion,
  nowMs,
  productJson,
  recentMatchupsOf,
  recheckAchievements,
  rememberMatchupIn,
  removeFavouriteDatasheetIn,
  removeFavouriteDetachmentIn,
  removeFavouriteFactionIn,
  setPlayerDefaultsIn,
  setPushEnabledIn,
  timestampArg,
  touchBorrowers,
  touchProduct,
  touchPublic,
  validId,
  type EventHost,
  type GroupRow,
} from '.'

export const favouriteFactionsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return productJson(
      (await tx.db.favouriteFactions.userId.filter(userId)).map(({ userId: ownerId, catalogueId, at }) => ({
        userId: ownerId,
        catalogueId,
        at,
      })),
    )
  }),
)

export const favouriteDatasheetsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    await moveHeartsToFavourites(tx, userId)
    return productJson(
      (await tx.db.favouriteDatasheets.userId.filter(userId)).map(({ userId: ownerId, entryId, at }) => ({
        userId: ownerId,
        entryId,
        at,
      })),
    )
  }),
)

export const addFavouriteDatasheet = spacetime.reducer({ userId: t.string(), entryId: t.string(), at: t.u64() }, async (ctx, input) => {
  await addFavouriteDatasheetIn(ctx, [input.userId, input.entryId, input.at])
})

export const removeFavouriteDatasheet = spacetime.reducer({ userId: t.string(), entryId: t.string() }, async (ctx, input) => {
  await removeFavouriteDatasheetIn(ctx, [input.userId, input.entryId])
})

export const recentMatchupsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return productJson(
      (await recentMatchupsOf(tx, userId)).map(({ shared, attacker, defender, at }) => ({ shared, attacker, defender, at })),
    )
  }),
)

export const rememberMatchup = spacetime.reducer(
  { userId: t.string(), pairing: t.string(), shared: t.string(), attacker: t.string(), defender: t.string(), at: t.u64() },
  async (ctx, input) => {
    await rememberMatchupIn(ctx, [input.userId, input.pairing, input.shared, input.attacker, input.defender, input.at])
  },
)

export const forgetMatchup = spacetime.reducer({ userId: t.string(), pairing: t.string() }, async (ctx, input) => {
  await forgetMatchupIn(ctx, [input.userId, input.pairing])
})

export const abilityRemindersByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return productJson(
      (await tx.db.abilityReminders.userId.filter(userId))
        .toSorted((left, right) => left.key.localeCompare(right.key))
        .map((row) => JSON.parse(row.reminder) as unknown),
    )
  }),
)

/** `full` changes nothing; replacing an alert the player already has never counts against the limit. */
export const saveAbilityReminder = spacetime.procedure({ userId: t.string(), payload: t.string(), at: t.u64() }, t.string(), (ctx, input) =>
  operatorTx(ctx, (tx) => saveAbilityReminderIn(tx, [input.userId, input.payload, input.at])),
)

export const deleteAbilityReminder = spacetime.reducer({ userId: t.string(), key: t.string() }, async (ctx, input) => {
  await deleteAbilityReminderIn(ctx, [input.userId, input.key])
})

export async function saveAbilityReminderIn(tx: Context, args: unknown[]) {
  const [userId, payload, at] = z.tuple([idInput, z.string().max(20_000), timestampArg]).parse(args)
  const reminder = decodePayload(abilityReminderSchema.strict(), payload, 'Invalid reminder')
  return productJson((await writeAbilityReminder(tx, userId, reminder, at)) ? 'saved' : 'full')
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

export const addFavouriteFaction = spacetime.reducer({ userId: t.string(), catalogueId: t.string(), at: t.u64() }, async (ctx, input) => {
  await addFavouriteFactionIn(ctx, [input.userId, input.catalogueId, input.at])
})

export const removeFavouriteFaction = spacetime.reducer({ userId: t.string(), catalogueId: t.string() }, async (ctx, input) => {
  await removeFavouriteFactionIn(ctx, [input.userId, input.catalogueId])
})

export const unitLoadoutsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return productJson(
      (await tx.db.unitLoadouts.userId.filter(userId))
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
    operatorTx(ctx, async (tx) => {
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
    }),
)

/** Only the name changes, so rosters and searches keep finding the same loadout. */
export const renameUnitLoadout = spacetime.procedure({ id: t.string(), userId: t.string(), name: t.string() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
    const name = unitLoadoutNameSchema.safeParse(input.name)
    if (!name.success) throw new SenderError('Invalid loadout')
    const current = await tx.db.unitLoadouts.id.find(input.id)
    if (current?.userId !== input.userId) return false
    await tx.db.unitLoadouts.id.update({ ...current, name: name.data })
    await touchProduct(tx, input.userId, 'rosters')
    return true
  }),
)

export const deleteUnitLoadout = spacetime.procedure({ id: t.string(), userId: t.string() }, t.bool(), (ctx, { id, userId }) =>
  operatorTx(ctx, async (tx) => {
    if ((await tx.db.unitLoadouts.id.find(id))?.userId !== userId) return false
    await tx.db.unitLoadouts.id.delete(id)
    await touchProduct(tx, userId, 'rosters')
    return true
  }),
)

export const favouriteDetachmentsByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return productJson(
      (await tx.db.favouriteDetachments.userId.filter(userId)).map(({ userId: ownerId, catalogueId, detachmentId, at }) => ({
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
  async (ctx, input) => {
    await addFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId, input.at])
  },
)

export const removeFavouriteDetachment = spacetime.reducer(
  { userId: t.string(), catalogueId: t.string(), detachmentId: t.string() },
  async (ctx, input) => {
    await removeFavouriteDetachmentIn(ctx, [input.userId, input.catalogueId, input.detachmentId])
  },
)

export const pushEnabled = spacetime.procedure({ userId: t.string() }, t.bool(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    return (await tx.db.pushPreferences.userId.find(userId))?.enabled ?? DEFAULT_PUSH_NOTIFICATIONS
  }),
)

export const setPushEnabled = spacetime.procedure({ userId: t.string(), enabled: t.bool(), now: t.u64() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, (tx) => setPushEnabledIn(tx, [input.userId, input.enabled, input.now])),
)

export const playerDefaults = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => {
    const row = await tx.db.playerDefaults.userId.find(userId)
    return productJson(row ? { rosterVisibility: row.rosterVisibility, battleSize: row.battleSize } : DEFAULT_PLAYER_DEFAULTS)
  }),
)

export const rosterFoldersByUser = spacetime.procedure({ userId: t.string() }, t.string(), (ctx, { userId }) =>
  operatorTx(ctx, async (tx) => (await tx.db.rosterFolders.userId.find(userId))?.folders ?? productJson(NO_ROSTER_FOLDERS)),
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
  operatorTx(ctx, async (tx) =>
    productJson(
      Object.fromEntries((await tx.db.listFilterPreferences.userId.filter(userId)).map((row) => [row.scope, JSON.parse(row.preferences)])),
    ),
  ),
)

export const setListFilterPreferences = spacetime.procedure(
  { userId: t.string(), scope: t.string(), preferences: t.string(), now: t.u64() },
  t.string(),
  (ctx, input) =>
    operatorTx(ctx, async (tx) => {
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
      return productJson(true)
    }),
)

export const battleChoices = spacetime.procedure({ userId: t.string(), scope: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
    const row = await tx.db.battleChoices.key.find(JSON.stringify([input.userId, input.scope]))
    return productJson(row ? (JSON.parse(row.picks) as unknown) : null)
  }),
)

export const setBattleChoices = spacetime.reducer(
  { userId: t.string(), scope: t.string(), picks: t.string(), at: t.u64() },
  async (ctx, input) => {
    const [userId, scope, at] = z.tuple([idInput, battleChoiceScopeSchema, timestampArg]).parse([input.userId, input.scope, input.at])
    if (input.picks.length > BATTLE_CHOICE_PICKS_MAX_LENGTH) throw new SenderError('Invalid battle choices')
    const picks = JSON.stringify(decodePayload(battleChoicePicksSchema, input.picks, 'Invalid battle choices'))
    const key = JSON.stringify([userId, scope])
    const row = { key, userId, scope, picks, at }
    if (await ctx.db.battleChoices.key.find(key)) await ctx.db.battleChoices.key.update(row)
    else await ctx.db.battleChoices.insert(row)
    const kept = (await ctx.db.battleChoices.userId.filter(userId)).sort((a, b) => (a.at === b.at ? 0 : a.at > b.at ? -1 : 1))
    for (const old of kept.slice(BATTLE_CHOICE_SCOPE_LIMIT)) await ctx.db.battleChoices.key.delete(old.key)
  },
)

export const registerPushToken = spacetime.reducer(
  { userId: t.string(), token: t.string(), platform: t.string(), now: t.u64() },
  async (ctx, input) => {
    if (
      !validId(input.userId) ||
      !input.token ||
      input.token.length > 256 ||
      !(PUSH_PLATFORMS as readonly string[]).includes(input.platform)
    ) {
      throw new SenderError('Invalid push device')
    }
    const current = await ctx.db.pushTokens.token.find(input.token)
    const row = {
      token: input.token,
      userId: input.userId,
      platform: input.platform,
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

export const unregisterPushToken = spacetime.reducer({ userId: t.string(), token: t.string() }, async (ctx, input) => {
  const row = await ctx.db.pushTokens.token.find(input.token)
  if (row?.userId !== input.userId) return
  await ctx.db.pushTokens.token.delete(input.token)
  await recheckAchievements(ctx, input.userId, true)
})

export const deletePushTokens = spacetime.reducer({ tokens: t.array(t.string()) }, async (ctx, { tokens }) => {
  if (tokens.length > 1_000) throw new SenderError('Too many push devices')
  for (const token of new Set(tokens)) {
    const row = await ctx.db.pushTokens.token.find(token)
    if (!row) continue
    await ctx.db.pushTokens.token.delete(token)
    await recheckAchievements(ctx, row.userId, true)
  }
})

export const pushTargets = spacetime.procedure({ userIds: t.array(t.string()) }, t.string(), (ctx, { userIds }) =>
  operatorTx(ctx, async (tx) => {
    if (userIds.length > 100) throw new SenderError('Too many notification recipients')
    const targets: { userId: string; token: string }[] = []
    for (const userId of new Set(userIds)) {
      if (await tx.db.practiceOpponents.userId.find(userId)) continue
      for (const device of await tx.db.pushTokens.userId.filter(userId)) targets.push({ userId, token: device.token })
    }
    return productJson(targets)
  }),
)

/**
 * The active lists of a page of players a notice can reach, after `after` in id order: they have a device, have not
 * turned notifications off, and are not a practice opponent.
 */
export const pushRosters = spacetime.procedure({ after: t.string(), limit: t.u32() }, t.string(), (ctx, { after, limit }) =>
  operatorTx(ctx, async (tx) => {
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
    for (const userId of page) rosters.push(...(await tx.db.rosters.userId.filter(userId)).filter((row) => !row.archived))
    return productJson({ rosters, next: userIds.length > limit ? page.at(-1)! : null })
  }),
)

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
 * Stores each list's total as `revision` prices it and returns the marks it replaced, in one transaction, so the
 * same update is compared, and its notice sent, at most once. A revision a newer one has replaced, as after a rollback
 * or on a server a deploy is retiring, changes nothing, so its players never hear the update reversed and then again.
 */
export const replaceRosterPointsMarks = spacetime.procedure({ revision: t.string(), marks: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
    if (!input.revision || input.revision.length > 200) throw new SenderError('Invalid points revision')
    const marks = decodePayload(rosterPointsMarksSchema, input.marks, 'Invalid points marks')
    if (!(await newestPointsRevision(tx, input.revision))) return productJson([])
    const previous = []
    for (const mark of marks) {
      const roster = await tx.db.rosters.id.find(mark.rosterId)
      // A list archived or edited since the run read it is left for the next run, which reads it as it is now.
      if (roster?.userId !== mark.userId || roster.updatedAt !== BigInt(mark.updatedAt)) continue
      const current = await tx.db.rosterPointsMarks.rosterId.find(mark.rosterId)
      const row = { ...mark, revision: input.revision, updatedAt: BigInt(mark.updatedAt) }
      if (current) {
        previous.push(current)
        await tx.db.rosterPointsMarks.rosterId.update(row)
      } else await tx.db.rosterPointsMarks.insert(row)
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
  operatorTx(ctx, async (tx) => {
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
    return productJson({ converted, skipped: rows.length - converted })
  }),
)

/** What moving a list from a retired rules version changed, for its owner alone. */
export const rosterConversionFor = spacetime.procedure({ rosterId: t.string(), userId: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
    const row = await tx.db.rosterConversions.rosterId.find(input.rosterId)
    if (!row || row.userId !== input.userId) return productJson(null)
    const { rosterId: _rosterId, userId: _userId, repick, points, carried, ...record } = row
    const parsed = { repick: JSON.parse(repick) as unknown, points: JSON.parse(points) as unknown, carried: JSON.parse(carried) as unknown }
    return productJson({ ...record, ...parsed })
  }),
)

/** A browser subscription; its endpoint was checked against the browser push services before it got here. */
export const registerWebPushSubscription = spacetime.reducer(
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

export const unregisterWebPushSubscription = spacetime.reducer({ userId: t.string(), endpoint: t.string() }, async (ctx, input) => {
  if ((await ctx.db.webPushSubscriptions.endpoint.find(input.endpoint))?.userId === input.userId)
    await ctx.db.webPushSubscriptions.endpoint.delete(input.endpoint)
})

export const deleteWebPushSubscriptions = spacetime.reducer({ endpoints: t.array(t.string()) }, async (ctx, { endpoints }) => {
  if (endpoints.length > 1_000) throw new SenderError('Too many web push subscriptions')
  for (const endpoint of new Set(endpoints)) await ctx.db.webPushSubscriptions.endpoint.delete(endpoint)
})

export const webPushTargets = spacetime.procedure({ userIds: t.array(t.string()) }, t.string(), (ctx, { userIds }) =>
  operatorTx(ctx, async (tx) => {
    if (userIds.length > 100) throw new SenderError('Too many notification recipients')
    const targets: { userId: string; endpoint: string; p256dh: string; auth: string }[] = []
    for (const userId of new Set(userIds)) {
      if (await tx.db.practiceOpponents.userId.find(userId)) continue
      for (const browser of await tx.db.webPushSubscriptions.userId.filter(userId))
        targets.push({ userId, endpoint: browser.endpoint, p256dh: browser.p256dh, auth: browser.auth })
    }
    return productJson(targets)
  }),
)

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
  const cutoff = now - BigInt(NOTICE_RETENTION_MS)
  const rows = (await ctx.db.notices.userId.filter(userId)).sort(newestNoticeFirst)
  for (const [index, row] of rows.entries()) {
    if (index >= NOTICES_PER_USER || row.at < cutoff) await ctx.db.notices.id.delete(row.id)
  }
}

/** Keeps each notice for its recipients, who see it on every device they sign in on; answers each notice's stored id by recipient. */
export const storeNotices = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, async (tx) => {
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
    return productJson(ids)
  }),
)

/** Whether the battle, sealed event or group a notice is about still exists. */
export async function noticeSubjectExists(ctx: Context, notice: NoticeSubject) {
  if (notice.kind === 'battle-created') return Boolean(await ctx.db.battles.token.find(notice.battleToken))
  if ('sealedEventToken' in notice) return Boolean(await eventHost(ctx, notice.sealedEventToken))
  if ('groupToken' in notice) return Boolean(await ctx.db.groups.token.find(notice.groupToken))
  return true
}

/** A player's notices, newest first, without those whose subject has gone; reading also drops the expired ones. */
export const noticesByUser = spacetime.procedure({ userId: t.string(), now: t.u64() }, t.string(), (ctx, { userId, now }) =>
  operatorTx(ctx, async (tx) => {
    await pruneNotices(tx, userId, now)
    const notices = []
    for (const row of (await tx.db.notices.userId.filter(userId)).sort(newestNoticeFirst)) {
      const notice = JSON.parse(row.notice) as NoticeSubject
      if (await noticeSubjectExists(tx, notice)) notices.push({ ...notice, id: String(row.id), at: row.at, readAt: row.readAt })
    }
    return productJson(notices)
  }),
)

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

export const markNoticesRead = spacetime.procedure({ userId: t.string(), ids: t.array(t.string()), now: t.u64() }, t.bool(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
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
  }),
)

export const sealedEventNames = spacetime.procedure({ tokens: t.array(t.string()) }, t.string(), (ctx, { tokens }) =>
  operatorTx(ctx, async (tx) => {
    if (tokens.length > 100) throw new SenderError('Too many sealed event names')
    const names: [string, string][] = []
    for (const token of new Set(tokens)) {
      const host = await eventHost(tx, token)
      if (host) names.push([token, eventTitle(host)])
    }
    return productJson(names)
  }),
)

export const groupNames = spacetime.procedure({ tokens: t.array(t.string()) }, t.string(), (ctx, { tokens }) =>
  operatorTx(ctx, async (tx) => {
    if (tokens.length > 100) throw new SenderError('Too many group names')
    const names: [string, string][] = []
    for (const token of new Set(tokens)) {
      const group = await tx.db.groups.token.find(token)
      if (group) names.push([group.token, group.name])
    }
    return productJson(names)
  }),
)

export const operatorHealth = spacetime.procedure({}, t.bool(), (ctx) => operatorTx(ctx, () => Promise.resolve(true)))

export async function sealedEventEntriesFor(ctx: Context, eventId: string) {
  return (await ctx.db.sealedEventEntries.eventId.filter(eventId)).sort(byJoined)
}

export async function droppedFrom(ctx: Context, eventId: string, userId: string) {
  return (await ctx.db.sealedEventEntries.key.find(JSON.stringify([eventId, userId])))?.droppedAt !== undefined
}
