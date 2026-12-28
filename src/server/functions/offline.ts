import { captureBattleCommand } from '../battleTelemetry'
import { ProductRequestError } from '../product/dispatch'
import { offlineActionSchema, type OfflineActionKind } from '../../contracts/offlineActions'
import { offlineActions } from '../offlineActions'
import { offlineContext } from '../offlineContext'
import { commandSchema, idSchema } from '../../core/commands'
import { rosterSnapshot } from '../../core/rosterSnapshot'
import { rosterWithoutPlan } from '../../core/startingPlan'
import { rosterWithoutUnitNotes } from '../../core/unitNotes'
import { fieldingReminders } from '../../shared/reminderAbilities'
import { rosterUseError } from '../../core/rosterLegality'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { fieldedPatrol } from '../../shared/combatPatrols'
import { calculateRosterPrice, calculateRosterTotals } from '../../shared/pricing'
import { createServerFn } from '@tanstack/react-start'
import { hash } from 'node:crypto'
import { z } from 'zod'
import { app } from '../app'
import { requireUser, requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { rosterEditFields, saveRosterSchema } from '../../contracts/schemas'
import { captureWrite } from '../mutationTelemetry'
import { captureRosterCreated } from '../rosterTelemetry'
import { rosterSessionSchema } from '../../core/rosterRevisions'
import { recordRosterEngagement } from '../trendingRosters'
import { rosterRow } from '../rosterPersistence'
import { withKeptTranslations } from '../savedPicks'
import { keepServedTranslations } from '../services/rosterService'
import { unheldRulesVersion, withFrozenCombat } from '../rosterUsage'
import { RETIRED_RULES_VERSION } from '../../core/catalogueEdition'

type SyncKind = OfflineActionKind | 'roster' | 'battle-command'

/** The request metrics would otherwise count such a sync as a success. */
async function unsynced<T extends { outcome: string }>(userId: string, kind: SyncKind, answer: T, cause?: string) {
  if (answer.outcome === 'refused' || answer.outcome === 'conflict')
    app().telemetry.posthog.capture({
      distinctId: userId,
      event: 'sync_refused',
      properties: { kind, outcome: answer.outcome, ...(cause ? { cause } : {}) },
    })
  return answer
}

async function syncRefusal(userId: string, kind: SyncKind, error: unknown) {
  if (error instanceof Response && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429)
    return unsynced(userId, kind, { outcome: 'refused' as const, message: (await error.text()).slice(0, 2_000) }, `http-${error.status}`)
  if (error instanceof ProductRequestError && error.status === 400)
    return unsynced(
      userId,
      kind,
      { outcome: 'refused' as const, message: 'The server refused this saved action. Export your changes before discarding it.' },
      'database',
    )
  if (error instanceof z.ZodError)
    return unsynced(
      userId,
      kind,
      { outcome: 'refused' as const, message: 'The saved action is incompatible with this application version.' },
      'incompatible',
    )
  throw error
}

/** Refused while impersonated, unless the player queued the work themselves. */
async function requireOwner(owner: string) {
  const player = await requireUser()
  if (player.id !== owner || player.impersonatedBy) throw new Response('Sign in to the account that saved these changes', { status: 401 })
  return player
}

const offlineOperation = offlineActionSchema.pick({ owner: true, operationId: true })

/** What the editor sends beside the list, which a server from before versions drops. */
const withoutSession = <T extends { session?: unknown; expectedRevision?: unknown }>({
  session: _session,
  expectedRevision: _expectedRevision,
  ...roster
}: T) => roster

export const syncRoster = createServerFn({ method: 'POST' })
  .validator(
    offlineOperation.extend({
      expectedVersion: z.number().int().nonnegative().nullable(),
      deleted: z.boolean().default(false),
      roster: saveRosterSchema.safeExtend({
        id: idSchema,
        // Still queued by apps from before variants became lists of their own: read as where a copy came from, so the list
        // it makes stands on its own.
        baseRosterId: idSchema.nullable().optional(),
        copiedFromRosterId: idSchema.nullable().optional(),
        session: rosterSessionSchema.optional(),
        expectedRevision: rosterEditFields.expectedRevision,
      }),
    }),
  )
  .handler(({ data }) =>
    mutationRpc(async () => {
      const player = await requireOwner(data.owner)
      if (!data.deleted && (await unheldRulesVersion(data.roster.catalogueId)))
        return unsynced(player.id, 'roster', { outcome: 'refused' as const, message: RETIRED_RULES_VERSION }, 'retired-rules-version')
      const instance = app()
      const automaticName = !data.roster.name
      const reads = automaticName && !data.deleted ? await instance.catalogueSnapshot().forRequest(data.roster.catalogueId) : null
      const totals = reads ? calculateRosterTotals({ ...data.roster, units: data.roster.picks }, reads.catalogue, reads.rules) : null
      const held = data.deleted ? null : await keepServedTranslations(instance.repository, data.roster.id, player.id)
      const { baseRosterId, expectedRevision, ...sent } = data.roster
      // Kept only when the player can read the list named, which a copy made here always could, so a made-from line never
      // tells apart another player's private list and an id no list has. Stored only when the list is created.
      const named = sent.copiedFromRosterId ?? baseRosterId ?? null
      const readable = named && !data.deleted ? await instance.service.rosterService.rosterAccess(named, player.id) : null
      const roster = { ...sent, copiedFromRosterId: readable ? named : null }
      const picks = await instance.service.rosterService.withIssuedRecords(player.id, roster.picks, roster)
      const row = {
        ...rosterRow({ ...roster, picks: withKeptTranslations(picks, held) }),
        userId: player.id,
        automaticName,
        name: roster.name || totals?.label || '',
        session: roster.session ?? null,
        now: Date.now(),
      }
      const result = await instance.repository.syncRoster({
        row: JSON.stringify(row),
        operationId: data.operationId,
        expectedVersion: data.expectedVersion,
        expectedRevision,
        deleted: data.deleted,
        // Without the session and the version read, which a server from before versions drops, so a retry of a save it
        // applied matches it.
        fingerprint: hash('sha256', JSON.stringify({ roster: withoutSession(data.roster), deleted: data.deleted })),
      })
      if (result.outcome === 'applied') {
        if (result.lifecycle === 'created') {
          await captureRosterCreated(instance, player.id, roster, { delivery: 'sync' })
          if (roster.tournamentListId)
            await recordRosterEngagement({ source: 'tournament', id: roster.tournamentListId }, player.id, 'keep', roster)
          // A variant an older app queued was the player's own list, not a community list kept.
          else if (sent.copiedFromRosterId && roster.copiedFromRosterId)
            await recordRosterEngagement({ source: 'community', id: roster.copiedFromRosterId }, player.id, 'keep', roster)
        } else if (result.lifecycle === 'deleted') captureWrite(player.id, 'roster_deleted', 'sync')
        return result
      }
      const { cause, ...answer } = result
      return unsynced(player.id, 'roster', answer, cause)
    }),
  )

export const battleWorkspace = createServerFn({ method: 'GET' })
  .validator(z.object({ token: z.string().min(1).max(128) }))
  .handler(({ data }) => rpc(async () => app().service.battleWorkspace(data.token, await requireUserId(), await app().rulesFor())))

export const syncAction = createServerFn({ method: 'POST' })
  .validator(offlineActionSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const player = await requireOwner(data.owner)
      const fingerprint = hash('sha256', JSON.stringify({ kind: data.kind, input: data.input, identifiers: data.identifiers }))
      try {
        let saved = await app().repository.syncReceipt(data.operationId, player.id, fingerprint)
        if (!saved) {
          await offlineContext.run(
            { id: data.operationId, owner: player.id, fingerprint, createdAt: data.createdAt, identifiers: data.identifiers, wrote: false },
            () => offlineActions[data.kind](player.id, data.input),
          )
          saved = await app().repository.syncReceipt(data.operationId, player.id, fingerprint)
        }
        if (!saved) throw new Error('The saved action did not commit a receipt.')
        if (saved.outcome === 'refused') return unsynced(player.id, data.kind, saved, 'database')
        if (saved.outcome === 'applied' && (data.kind === 'createBattle' || data.kind === 'createSealedEventBattle')) {
          const { workspace } = await app().service.battleWorkspace(data.identifiers.battleToken!, player.id, await app().rulesFor())
          return { ...saved, workspace, version: workspace.serverSeq }
        }
        return saved
      } catch (error) {
        return syncRefusal(player.id, data.kind, error)
      }
    }),
  )

export const syncBattleCommand = createServerFn({ method: 'POST' })
  .validator(
    offlineOperation.extend({
      token: z.string().min(1).max(128),
      expectedSeq: z.number().int().nonnegative().max(10_000),
      recordedAt: z.number().int().nonnegative(),
      catalogueRevision: z.string().min(1).max(128),
      command: commandSchema,
      capturedRoster: saveRosterSchema.safeExtend({ id: z.string().min(1).max(128) }).optional(),
    }),
  )
  .handler(({ data }) =>
    mutationRpc(async () => {
      const player = await requireOwner(data.owner)
      try {
        const instance = app()
        // A live catalogue refresh can swap the loaders mid-way, so every read and revision check comes from one directory.
        const snapshot = instance.catalogueSnapshot()
        const startedAt = performance.now()
        let command = data.command
        const replay = await instance.service.hasBattleOperation(data.token, player.id, data.operationId)
        const rules = snapshot.rules()
        if (!replay) {
          const catalogue = snapshot.catalogue()
          if (!catalogue || !rules) throw new Response('Army and game rules are unavailable. Try syncing again later.', { status: 503 })
          if (catalogue.revision !== data.catalogueRevision)
            return unsynced(
              player.id,
              'battle-command',
              {
                outcome: 'conflict' as const,
                message:
                  'Army or game rules changed while you were offline. Your battle history is saved on this device; review it before syncing.',
              },
              'rules-changed',
            )
        }
        if (!replay && command.kind === 'attach-roster' && command.roster.built) {
          const captured = data.capturedRoster
          const owned =
            captured && captured.id === command.roster.id
              ? await instance.service.sealedEventService.ownRoster(player.id, captured.id)
              : null
          if (!captured || !owned)
            return unsynced(
              player.id,
              'battle-command',
              { outcome: 'refused' as const, message: 'You do not own the captured roster.' },
              'roster-not-owned',
            )
          // A referee's list fielded for a player carries that player's alerts and none of the list's notes, as online.
          const { fieldedFor, readsPlan } = await instance.service.fielding(data.token, player.id, command.playerId)
          // A device that predates custom budgets captured none; the saved roster's own budget applies.
          const draft = { ...captured, pointsBudget: captured.pointsBudget === undefined ? owned.pointsBudget : captured.pointsBudget }
          const { catalogue, rules: rosterRules } = await snapshot.forRequest(draft.catalogueId)
          if (!catalogue || !rosterRules || catalogue.revision !== command.roster.built.revision)
            return unsynced(
              player.id,
              'battle-command',
              {
                outcome: 'conflict' as const,
                message: 'Army data changed while you were offline. Your played roster is saved on this device; review it before syncing.',
              },
              'roster-rules-changed',
            )
          const priced = calculateRosterPrice({ ...draft, units: draft.picks }, catalogue, rosterRules)
          const problem = priced && rosterUseError(priced, draft)
          if (!priced || problem)
            return unsynced(
              player.id,
              'battle-command',
              { outcome: 'refused' as const, message: problem || 'Army data is unavailable.' },
              priced ? 'roster-illegal' : 'roster-unpriced',
            )
          const fielded =
            fieldedPatrol(catalogue, draft) ??
            rosterSnapshot(
              {
                ...draft,
                waivedRules: draft.waivedRules ?? [],
                reminders: fieldingReminders(
                  catalogue,
                  rosterRules,
                  draft,
                  priced.units,
                  await instance.repository.abilityRemindersByUser(fieldedFor ?? player.id),
                ),
                remindersEnabled: draft.prep?.remindersEnabled,
              },
              priced,
              unitBattleDetailsIn(
                catalogue,
                draft.catalogueId,
                draft.picks.map((pick) => pick.entryId),
              ),
            )
          // The append weighs its freeze against the battle's (`withinBattleFreeze`), once its place in the log is settled.
          const planned = await withFrozenCombat(fielded, catalogue, rosterRules)
          const frozen = readsPlan ? planned : rosterWithoutPlan(planned)
          command = { ...command, roster: fieldedFor ? rosterWithoutUnitNotes(frozen) : frozen }
        }
        const fingerprint = hash('sha256', JSON.stringify(data))
        const {
          result,
          workspace: appended,
          applied,
          battleId,
          finished,
          filled,
          dealt,
          screen,
        } = await instance.service.submitWithWorkspace(data.token, player.id, data.expectedSeq, command, rules, {
          operationId: data.operationId,
          fingerprint,
          recordedAt: data.recordedAt,
        })
        if (result.outcome !== 'appended' || applied === true)
          await captureBattleCommand(
            player.id,
            battleId,
            command,
            { result, finished, filled, dealt, screen },
            performance.now() - startedAt,
            'sync',
          )
        if (result.outcome === 'stale')
          return unsynced(
            player.id,
            'battle-command',
            {
              outcome: 'conflict' as const,
              message: 'Another device advanced this battle. Your offline history is saved; review both histories before continuing.',
            },
            'stale',
          )
        if (result.outcome === 'refused')
          return unsynced(player.id, 'battle-command', { outcome: 'refused' as const, message: result.reason }, result.code)
        const workspace = appended ?? (await instance.service.battleWorkspace(data.token, player.id, rules)).workspace
        return { outcome: 'applied' as const, workspace, version: workspace.serverSeq }
      } catch (error) {
        return syncRefusal(player.id, 'battle-command', error)
      }
    }),
  )
