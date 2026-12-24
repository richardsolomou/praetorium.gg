import { z } from 'zod'
import { IMPORT_SOURCES, type ImportSource } from '../../core/importSources'
import { commandRefusal, reduceBattle, type Command, type LoggedCommand, type Refusal, type SubmitResult } from '../../core/battle'
import { commandSchema, frozenCombatSchema, type FrozenCombat } from '../../core/commands'
import { battleFoldArgs } from '../../core/offlineBattle'
import { type ScoringDraft, scoringDraftSchema } from '../../core/scoringDraft'
import { BATTLE_DIGEST_VERSION, type BattleDigest } from '../../core/battleDigest'
import type { BattleOrder } from '../../core/battleFilter'
import { FIXTURE_GROUP_LOCKED } from '../../core/group'
import { queuedOperation } from '../connectedOperation'
import { feedCursor, type ProductBase } from './client'

const battleSnapshot = z.object({
  battle: z.object({ id: z.string(), token: z.string(), createdAt: z.number().int() }),
  seats: z.array(z.object({ id: z.string(), side: z.number().int(), automated: z.boolean(), guestName: z.string().optional() })),
  log: z.array(
    z.object({
      seq: z.number().int(),
      by: z.string(),
      at: z.number().int(),
      command: commandSchema,
      operationId: z.uuid().optional(),
    }),
  ),
  /** Set only on a battle read by its token that an administrator keeps off the leaderboard. */
  keptOff: z.literal(true).optional(),
  /** Set only on a battle read by its token that came from another tracker. */
  imported: z.literal(true).optional(),
})
/**
 * A log `battleLog` has just read in this process, which parsed every stored command and left out any it couldn't. Only for
 * answers that come straight from it: a saved action's can come from its stored receipt, so those are parsed.
 */
const readLog = z.custom<LoggedCommand[]>(Array.isArray, 'battle log')
const readSnapshot = battleSnapshot.extend({ log: readLog })
const battleLink = z.object({ invite: z.string(), invitedIds: z.array(z.string()) })

const externalLinkState = z.object({
  revision: z.string().regex(/^\d+$/),
  owner: z.string().nullable(),
  userPlayerId: z.string().nullable(),
  userRevision: z.string().regex(/^\d+$/),
})
/** What a link of an account on another tracker checks still holds, read when its proof was shown. */
export type ExternalLinkState = z.infer<typeof externalLinkState>

/** Folded by this server's own code, so only its version is checked rather than parsing every seat again. */
const battleDigestRow = z.custom<BattleDigest>(
  (value) => typeof value === 'object' && value !== null && (value as BattleDigest).version === BATTLE_DIGEST_VERSION,
  'battle digest from another release',
)
const battleFeedResult = z.object({
  battles: z.array(
    z.object({
      battle: battleSnapshot.shape.battle,
      seats: battleSnapshot.shape.seats,
      digest: battleDigestRow,
      at: z.number().int(),
      /** Its `battle_changes` revision (`battleChangesRevision`); absent from a page the previous release cached. */
      revision: z.number().int().nonnegative().optional(),
    }),
  ),
  nextCursor: feedCursor.nullable(),
})
const submission = z.object({
  applied: z.boolean().optional(),
  /** Set when the command listed a draft for the first time: every place filled and every army chosen. */
  listed: z.literal(true).optional(),
  /** Set when the append stored a fielded list without a freeze, which then freezes off the click. */
  freezePending: z.literal(true).optional(),
  result: z.discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('stale'), seq: z.number().int() }),
    z.object({ outcome: z.literal('refused'), reason: z.string() }),
    z.object({ outcome: z.literal('appended'), seq: z.number().int() }),
  ]),
  log: readLog,
})

export function withBattles<B extends ProductBase>(Base: B) {
  return class BattleOperations extends Base {
    async battleForOperator(battleId: string) {
      return this.read('battle_for_operator', [battleId], battleSnapshot)
    }

    async battleChanges(after: number) {
      return this.read('battle_changes', [after], z.object({ cursor: z.number().int().nonnegative(), battleIds: z.array(z.string()) }))
    }

    /** The revision every battle change moves (`battleChanges`). */
    async battleChangesRevision() {
      return this.read('battle_changes_revision_now', [], z.number().int().nonnegative())
    }

    async battlesForOperator(battleIds: readonly string[]) {
      return this.read('battles_for_operator', [battleIds], z.array(readSnapshot))
    }

    async playedBattlesForOperator(battleIds: readonly string[], viewerId: string | null) {
      return this.read(
        'played_battles_for_operator',
        [battleIds, viewerId ?? ''],
        z.array(battleSnapshot.extend({ revision: z.number().int().nonnegative() })),
      )
    }

    /** Each battle's revision `playedBattlesForOperator` would give now, for those whose stored summary tells. */
    async playedRevisionsForOperator(battleIds: readonly string[], viewerId: string | null) {
      return this.read(
        'played_revisions_for_operator',
        [battleIds, viewerId ?? ''],
        z.array(z.object({ battleId: z.string(), revision: z.number().int().nonnegative() })),
      )
    }

    async createBattle(input: {
      id: string
      token: string
      userId: string
      allyIds?: string[]
      opponentIds?: string[]
      guestNames?: string[]
      initialCommands?: Command[]
      now: number
      fixtureKey?: string
      draft?: boolean
      imported?: { source: ImportSource; sourceId: string; times: number[]; players: [string, string] }
    }) {
      return this.read(
        'create_battle',
        [
          JSON.stringify({
            id: input.id,
            token: input.token,
            userId: input.userId,
            allyIds: input.allyIds ?? [],
            opponentIds: input.opponentIds ?? [],
            guestNames: input.guestNames ?? [],
            initialCommands: input.initialCommands ?? [],
            now: input.now,
            ...(input.fixtureKey ? { fixtureKey: input.fixtureKey } : {}),
            ...(input.draft ? { draft: true } : {}),
            imported: input.imported,
          }),
        ],
        battleSnapshot,
      )
    }

    async seatBattlePlayer(input: { battleId: string; userId: string; side: 0 | 1; by: string; invite?: string; now: number }) {
      return this.read(
        'seat_battle_player',
        [JSON.stringify(input)],
        z.enum(['joined', 'missing', 'not-yours', 'seated', 'started', 'full']),
      )
    }

    async removeBattlePlayer(battleId: string, by: string, userId: string) {
      return this.read('remove_battle_player', [battleId, by, userId], z.boolean())
    }

    async battleInvite(battleId: string, by: string, link: string, inviteeId?: string) {
      return this.read('battle_invite', [battleId, by, link, inviteeId ?? ''], battleLink.nullable())
    }

    async stopBattleInvite(battleId: string, by: string) {
      return this.read('stop_battle_invite', [battleId, by], z.boolean())
    }

    async battleDraftState(battleId: string) {
      return this.read('battle_draft_state', [battleId], z.object({ draft: z.boolean(), invite: battleLink.nullable() }))
    }

    async saveScoringDraft(battleId: string, userId: string, draft: ScoringDraft) {
      return this.read(
        'save_scoring_draft',
        [battleId, userId, JSON.stringify(draft)],
        z.discriminatedUnion('outcome', [
          z.object({ outcome: z.literal('saved'), updatedAt: z.number().int() }),
          z.object({ outcome: z.literal('stale') }),
        ]),
      )
    }

    /** Stores the freeze cache's copy of an army fielded without a freeze; see `store_combat_freeze`. */
    async storeCombatFreeze(battleId: string, rosterSeq: number, frozen: FrozenCombat) {
      return this.read('store_combat_freeze', [battleId, rosterSeq, JSON.stringify(frozen)], z.enum(['stored', 'skipped', 'over-budget']))
    }

    /** Refuses a pending freeze for good; see `refuse_combat_freeze`. */
    async refuseCombatFreeze(battleId: string, rosterSeq: number) {
      await this.call('refuse_combat_freeze', [battleId, rosterSeq])
    }

    /** The freeze cache's row for the army fielded at `rosterSeq`: its status and, once stored, its freeze; or null. */
    async combatFreeze(battleId: string, rosterSeq: number) {
      const row = await this.read(
        'combat_freeze',
        [battleId, rosterSeq],
        z.object({ status: z.enum(['pending', 'stored', 'refused']), body: z.string().nullable() }).nullable(),
      )
      return row && { status: row.status, frozen: row.body === null ? null : frozenCombatSchema.parse(JSON.parse(row.body)) }
    }

    /** The pending freezes after the key `after`, or one battle's; see `pending_combat_freezes`. */
    async pendingCombatFreezes(page: { after?: string; limit?: number; battleId?: string }) {
      return this.read(
        'pending_combat_freezes',
        [page.after ?? '', page.limit ?? 200, page.battleId ?? ''],
        z.array(z.object({ key: z.string(), battleId: z.string(), rosterSeq: z.number().int() })),
      )
    }

    /** Puts off a pending freeze this worker's catalogue can't do, refusing it a day on; see `defer_combat_freeze`. */
    async deferCombatFreeze(battleId: string, rosterSeq: number, now: number) {
      return this.read('defer_combat_freeze', [battleId, rosterSeq, now], z.enum(['deferred', 'refused', 'skipped']))
    }

    async scoringDrafts(battleId: string) {
      return this.read('scoring_drafts', [battleId], z.array(scoringDraftSchema.extend({ updatedAt: z.number().int() })))
    }

    async battleByInvite(link: string) {
      return (await this.read('battle_by_invite', [link], battleSnapshot.nullable())) ?? undefined
    }

    /** The battle a guest seat's link was made for, which the link now opens to watch since guests no longer join. */
    async battleTokenByGuestInvite(link: string) {
      return (await this.read('guest_seat_by_invite', [link], z.object({ token: z.string() }).nullable()))?.token ?? null
    }

    async draftsByUser(userId: string) {
      return this.read('drafts_by_user', [userId], battleFeedResult.shape.battles)
    }

    async sweepDrafts(before: number) {
      return this.read('sweep_drafts', [before], z.number().int().nonnegative())
    }

    async claimImportedBattle(input: { source: ImportSource; sourceId: string; userId: string; playerId: string }) {
      return this.read('claim_imported_battle', [JSON.stringify(input)], z.enum(['absent', 'seated', 'unavailable', 'claimed']))
    }

    /**
     * Creates a battle copied from another tracker, or settles the player into the copy another
     * import of the same game already made: `imported`, else `claimImportedBattle`'s answer.
     */
    async importBattle(input: {
      id: string
      token: string
      userId: string
      guestNames: string[]
      initialCommands: Command[]
      now: number
      imported: { source: ImportSource; sourceId: string; times: number[]; players: [string, string] }
    }) {
      return this.read(
        'import_battle',
        [JSON.stringify({ ...input, allyIds: [], opponentIds: [] })],
        z.enum(['imported', 'claimed', 'seated', 'unavailable']),
      )
    }

    /**
     * `expectedLink`, when given, refuses the link unless `externalAccountLinkState` still reads exactly that.
     * Returns the ids on `source` of the copied battles the link seated the player in.
     */
    async linkExternalAccount(input: {
      source: ImportSource
      playerId: string
      userId: string
      name: string
      expectedLink?: ExternalLinkState
    }) {
      return this.read('link_external_account', [JSON.stringify(input)], z.array(z.string()))
    }

    /** The account's link revision, who holds it, which account on `source` `userId` holds, each null for none, and that one's revision. */
    async externalAccountLinkState(source: ImportSource, playerId: string, userId: string): Promise<ExternalLinkState> {
      return this.read('external_account_link_state', [source, playerId, userId], externalLinkState, false)
    }

    async externalAccountsByUser(userId: string) {
      return this.read(
        'external_accounts_by_user',
        [userId],
        z.array(z.object({ source: z.enum(IMPORT_SOURCES), playerId: z.string(), name: z.string() })),
      )
    }

    /** A battle's seats without its log. */
    async battleSeatsByToken(token: string) {
      return (await this.read('battle_seats_by_token', [token], battleSnapshot.pick({ battle: true, seats: true }).nullable())) ?? undefined
    }

    async battleByToken(token: string) {
      return (await this.read('battle_by_token', [token], readSnapshot.nullable())) ?? undefined
    }

    async battleFeed(
      input: {
        scope: 'user' | 'sealed-event' | 'group' | 'group-league' | 'public' | 'friends' | 'profile'
        userId?: string | null
        viewerId?: string | null
        withUserId?: string | null
        hostToken?: string | null
        eventToken?: string | null
        groupToken?: string
        before?: { at: number; id: string } | null
        order?: BattleOrder
        limit: number
      },
      shared = true,
    ) {
      return this.read(
        'battle_feed',
        [
          JSON.stringify({
            scope: input.scope,
            userId: input.userId ?? null,
            viewerId: input.viewerId ?? null,
            withUserId: input.withUserId ?? null,
            hostToken: input.hostToken ?? null,
            eventToken: input.eventToken ?? null,
            groupToken: input.groupToken,
            before: input.before ?? null,
            order: input.order,
            limit: input.limit,
          }),
        ],
        battleFeedResult,
        shared,
      )
    }

    async deleteBattle(battleId: string, userId: string) {
      return this.read('remove_battle', [battleId, userId], z.boolean())
    }

    async battleCardsForOperator(battleIds: readonly string[]) {
      return this.read('battle_cards_for_operator', [battleIds], battleFeedResult.shape.battles)
    }

    /** Any battle, whoever opened it; the creator check in `deleteBattle` is the player's rule, not an administrator's. */
    async deleteBattleForOperator(battleId: string) {
      return this.read('delete_battle_for_operator', [battleId], z.boolean())
    }

    async log(battleId: string) {
      return (await this.battleForOperator(battleId)).log
    }

    async submit(
      input: {
        battleId: string
        userId: string
        expectedSeq: number
        command: Command
        now: number
        operationId?: string
        fingerprint?: string
        recordedAt?: number
        /** The battle as the caller already read it; the product database still checks the sequence when it appends. */
        snapshot?: Pick<z.infer<typeof battleSnapshot>, 'seats' | 'log'>
        /** Whether the caller believes `userId` runs the battle's event; it only names a refusal, and the product database decides. */
        organizer?: boolean
      },
      validateState?: (state: ReturnType<typeof reduceBattle>) => Refusal | null,
      resolveCommand: (state: ReturnType<typeof reduceBattle>, command: Command) => Command = (_, command) => command,
    ): Promise<{ result: SubmitResult; log: LoggedCommand[]; applied?: boolean; listed?: true; freezePending?: true }> {
      const snapshot = input.snapshot ?? (await this.battleForOperator(input.battleId))
      const fold = (log: LoggedCommand[]) => reduceBattle(...battleFoldArgs(snapshot.seats, log))
      const state = fold(snapshot.log)
      const command = state.seq === input.expectedSeq ? commandSchema.parse(resolveCommand(state, input.command)) : input.command
      const externalRefusal = state.seq === input.expectedSeq ? (validateState?.(state) ?? null) : null
      const { result, log, applied, listed, freezePending } = await this.read(
        'submit_battle',
        [
          input.battleId,
          input.userId,
          input.expectedSeq,
          JSON.stringify({
            ...command,
            ...(input.operationId
              ? { $sync: { operationId: input.operationId, fingerprint: input.fingerprint, at: input.recordedAt, reportApplied: true } }
              : {}),
          }),
          input.now,
          externalRefusal?.message ?? '',
        ],
        submission,
      )
      const application = {
        ...(applied === undefined ? {} : { applied }),
        ...(listed ? { listed } : {}),
        ...(freezePending ? { freezePending } : {}),
      }
      if (result.outcome !== 'refused') return { result, log, ...application }
      // The product database answers with a message only, so the code is read from the
      // same rules over the log it refused against, before the resolver touched any state.
      const queued = queuedOperation(input.operationId ? { fingerprint: input.fingerprint } : undefined, input.expectedSeq, command.kind)
      const code =
        (result.reason === FIXTURE_GROUP_LOCKED ? 'league-group-locked' : undefined) ??
        commandRefusal(fold(log), input.userId, command, input.organizer, queued)?.code ??
        externalRefusal?.code ??
        'unclassified'
      return { result: { ...result, code }, log, ...application }
    }
  }
}
