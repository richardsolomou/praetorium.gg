import type { z } from 'zod'
import { openSealedEvent, openSealedEventRoster, sealedEventBattleOptions, savedAbilityReminders } from './actionFunctions'
import { OfflineRefusal } from './offlineRefusal'
import { fieldingReminders } from '../../shared/reminderAbilities'
import { compactReplayFrames } from '../../core/replayFrames'
import { REPLAY_BATCH_SIZE } from '../../contracts/battles'
import { buildSealedEventBattle, openPairing } from '../../shared/sealedEventBattle'
import { battleSummary } from '../../shared/battleSummary'
import { battleDigest } from '../../core/battleDigest'
import type { BattleView } from '../../core/battleView'
import * as server from '../../server/functions'
import { battleWorkspace } from '../../server/functions/offline'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import { holdsBattleWork, type LocalOperation, type LocalState } from '../../contracts/localState'
import { commandSchema } from '../../core/commands'
import { createBattleSchema, rosterContentSchema, submitSchema } from '../../contracts/schemas'
import { localBattleState } from '../../core/offlineBattle'
import { actingSeat, refereeSeat, type Command } from '../../core/battle'
import { rosterWithoutUnitNotes } from '../../core/unitNotes'
import { battleLogThroughSeq } from '../../core/battleReplay'
import { rosterSnapshot } from '../../core/rosterSnapshot'
import { rosterUseError } from '../../core/rosterLegality'
import { calculateRosterPrice, savedRosterPriceInput } from '../../shared/pricing'
import type { LoadedRules } from '../../shared/rules'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { withFrozenCpGains } from '../../shared/abilityCpGains'
import { withFrozenChoiceLimits } from '../../shared/choiceLimits'
import { appendWithRules, workspaceReport, workspaceScreen as sharedWorkspaceScreen } from '../../shared/workspaceBattle'
import { hasSyncableWork, type SyncEngine } from './syncEngine'
import {
  localClient,
  localDocument,
  localEngine,
  localOwner,
  hasLocalChanges,
  hasSyncableChanges,
  rememberBattle,
  queueLocal,
  attemptLocalSync,
  type LocalRoster,
} from './localRuntime'
import { battleRules, builtConstruction, hasLocalConstruction, loadLocalRules, localConstruction, localRules } from './construction'
import { cachedRead, cachedPage, filteredPage } from './reads'
import { referenceRestored } from './runtime'
import {
  type AnsweredBattle,
  answersFor,
  type BattleScreen,
  battleRequest,
  battleSince,
  confirmedHistory,
  forgetBattleAnswers,
  newestAnswer,
  wholeAnswer,
} from './confirmedBattles'
import { afterPaint } from '../afterPaint'
import { isFetchNetworkFailure } from '../networkErrors'
import { battleKey, battlesKey, meKey, opponentsKey, reportKey } from '../queries/queryKeys'
import { battleFilterActive, matchesBattle, type BattleFilter } from '../../core/battleFilter'
import { withoutTranslation } from '../../core/savedPicks'

export function workspaceScreen(workspace: BattleWorkspace, viewerId: string): Extract<BattleScreen, { kind: 'battle' }> {
  return sharedWorkspaceScreen(workspace, viewerId, localRules()?.rules)
}

/** `workspaceScreen` once the rules it shows missions and scores from have loaded. */
async function screenOf(workspace: BattleWorkspace, viewerId: string) {
  await loadLocalRules()
  return workspaceScreen(workspace, viewerId)
}

/** A whole answer's screen, and what may come beside it, which stays out of the query cache. */
type WholeRead = BattleScreen & Pick<Extract<AnsweredBattle, { screen: BattleScreen }>, 'marks' | 'workspace'>

function answeredRead(answer: NonNullable<Awaited<ReturnType<typeof server.openBattle>>>): AnsweredBattle | null {
  if (answer.kind === 'unavailable') return null
  if (answer.kind === 'changes') return { changes: answer.changes }
  const whole: WholeRead = answer
  const { marks, workspace, ...screen } = whole
  return { screen, marks, workspace }
}

/** A battle read from the service with a seat's history, that its reader has none to see, or null where there is none. */
type ReadBattle = { screen: BattleScreen; workspace?: BattleWorkspace } | 'unavailable' | null

/**
 * Reads a battle from the service, and with it the history a seat's device keeps: only what changed since the confirmed
 * answer this page holds, where it holds one. Changes that don't add up are read again whole, once. A service from before
 * changes, or with them off, gives the history in a read of its own, asked for alongside where the device already
 * keeps the battle, as this account then sits in it.
 */
async function readBattle(
  args: Parameters<typeof server.openBattle>[0],
  owner: string | null,
  kept: 'saved' | 'unsaved',
): Promise<ReadBattle> {
  const { token } = args.data
  const seatable = Boolean(owner && localEngine())
  const read = async (): Promise<ReadBattle | 'mismatched'> => {
    const request = battleRequest(token, owner)
    const since = battleSince(request, seatable)
    const download = !since && seatable && kept === 'saved' ? battleWorkspace({ ...args, data: { token } }) : undefined
    download?.catch(() => {})
    const answer = await server.openBattle({ ...args, data: { token, since } })
    const answered = answer && answeredRead(answer)
    if (!answered) {
      forgetBattleAnswers(token)
      return answer ? 'unavailable' : null
    }
    let whole = wholeAnswer(request, answered, 'refetch')
    if (!whole) return 'mismatched'
    if (seatable && answersFor(whole, owner) && !whole.workspace) whole = await (download ?? battleWorkspace({ ...args, data: { token } }))
    const newest = newestAnswer(request, whole)
    // Each read is answered for whoever is signed in as it lands, which another tab can have changed.
    const seated = seatable && answersFor(whole, owner)
    return { screen: newest.screen, workspace: seated ? (newest.workspace ?? whole.workspace) : undefined }
  }
  const answer = await read()
  if (answer !== 'mismatched') return answer
  // Asked from nothing, so it can only come whole.
  const again = await read()
  if (again === 'mismatched') throw new Error('The battle could not be read.')
  return again
}

/** A battle as its page shows it, or that its reader has none to see. */
export type OpenedBattle = BattleScreen | { kind: 'unavailable' }

export async function openBattle(args: Parameters<typeof server.openBattle>[0]): Promise<OpenedBattle | null> {
  const owner = localOwner()
  const resource = `battle:${args.data.token}`
  const workspace = await localDocument<BattleWorkspace | null>(resource)
  if (workspace === null && (await hasLocalChanges(resource))) return { kind: 'unavailable' }
  if (workspace && owner && (!navigator.onLine || (await hasSyncableChanges(resource)))) return screenOf(workspace, owner.id)
  try {
    const result = await cachedRead(battleKey(args.data.token), async () => {
      const read = await readBattle(args, owner?.id ?? null, workspace ? 'saved' : 'unsaved')
      if (!read) return null
      if (read === 'unavailable') return { kind: 'unavailable' as const }
      if (read.workspace && owner) {
        await rememberBattle(read.workspace, owner.id)
        if (await hasSyncableChanges(resource)) {
          const current = await localDocument<BattleWorkspace>(resource)
          if (current && localOwner()?.id === owner.id) return screenOf(current, owner.id)
        }
      }
      return read.screen
    })
    return result
  } catch (error) {
    args.signal?.throwIfAborted()
    const current = await localDocument<BattleWorkspace | null>(resource)
    args.signal?.throwIfAborted()
    if (current && owner && localOwner()?.id === owner.id) return screenOf(current, owner.id)
    throw error
  }
}

/**
 * Per battle, the history the latest press on this page leaves once saved before its send, or null when it wasn't
 * saved. A press made while that one waits on its answer is saved against it (`saveWaitingPress`), so the saves follow
 * the order of the presses. Set before anything yields, so a press made next always finds the one ahead of it.
 */
const ahead = new Map<string, Promise<BattleWorkspace | null>>()

/** Per battle, how often the presses saved behind one were taken back, so a save still waiting on that chain is not made. */
const breaks = new Map<string, number>()

/**
 * Takes back a send once it is answered or abandoned. One that didn't land takes back the presses saved behind it in
 * the same write, so a window closed before the page drops them never syncs one against a history that never happened,
 * and presses made next are not saved against that history either. One that landed, given the history the service
 * answered with, saves the presses behind it again against that history (`rebaseBehind`), once its own save (`saving`) is
 * done.
 */
async function settleSend(
  engine: SyncEngine,
  resource: string,
  operationId: string,
  landed: boolean,
  answered?: BattleWorkspace,
  saving?: Promise<boolean>,
) {
  if (landed && answered) return rebaseBehind(engine, resource, operationId, answered, saving)
  if (landed) {
    await saving
    return engine.settle(operationId, true)
  }
  breaks.set(resource, (breaks.get(resource) ?? 0) + 1)
  ahead.set(resource, Promise.resolve(null))
  return engine.settleFrom(operationId)
}

/**
 * Takes back a press the service took and saves the presses saved behind it again, in order, against the history it
 * answered with, under the same operation IDs, so none keeps a card draw or a fielded list only this device worked
 * out. A press that no longer applies there, or would sit at another sequence, is taken back with the ones behind it, to
 * be saved at its own turn. In the chain of saves, so a press saved meanwhile is saved first and is saved again with
 * them, and one made next follows them.
 */
function rebaseBehind(
  engine: SyncEngine,
  resource: string,
  operationId: string,
  answered: BattleWorkspace,
  saving: Promise<boolean> | undefined,
) {
  const rebased = (ahead.get(resource) ?? Promise.resolve(null)).then(async (last) => {
    // One answered before it was saved left nothing to take back, and the presses behind it were saved on its answer.
    if ((await saving) === false) return last
    const owner = localOwner()
    const rules = localRules()?.rules
    const reappend = (history: unknown, operation: LocalOperation) => {
      const base = history as BattleWorkspace
      const input = operation.input as ReturnType<typeof battleInput>
      if (!owner || !rules || base.log.length >= 10_000) return null
      try {
        const appended = appendOnDevice(base, owner.id, input.command, rules, input.recordedAt, deviceDraw)
        if (appended.refused) return null
        appended.log[appended.log.length - 1]!.operationId = operation.id
        const expectedSeq = localBattleState(base.players, base.log).seq
        // One the answer moved to another sequence waits for its own turn, as a press sent only at its sequence must.
        if (expectedSeq !== input.expectedSeq) return null
        return {
          operation: { ...operation, input: { ...input, expectedSeq, command: appended.command } },
          data: { ...base, log: appended.log },
        }
      } catch {
        return null
      }
    }
    const end = await engine.rebase(operationId, answered, reappend).catch(() => null)
    // A chain already broken stays broken: a press in it was never saved, so one made next can't follow it.
    return last && (end as BattleWorkspace | null)
  })
  ahead.set(resource, rebased)
  return rebased.then(() => {})
}

type Submission = Awaited<ReturnType<typeof server.submit>>
/** What a press came to, and the battle as it now stands: whole, however the service sent it. */
type Submitted = {
  result: Submission['result']
  screen: OpenedBattle | null
  /**
   * The battle as the command itself left it, where `screen` is a newer one that landed first, or null where that could not
   * be read. A later step of the same write goes only to this history (`useCommand`).
   */
  own?: BattleView | null
  /** The command landed, but the battle it left could not be read, so whatever the page shows stays until it can be. */
  unread?: true
}

export async function submit(args: Parameters<typeof server.submit>[0]): Promise<Submitted> {
  const resource = `battle:${args.data.token}`
  // The presses saved so far, and the answers that rework them, which this one's save comes after.
  const before = ahead.get(resource) ?? Promise.resolve(null)
  // A press saved while it waited on the one ahead of it carries that save's operation ID. Saved or not, the presses made
  // from here are saved against the history this one leaves, so one that wasn't never leaves every press after it unsaved.
  const waiting = args.data.operationId
  let saved!: (workspace: BattleWorkspace | null) => void
  ahead.set(resource, new Promise((resolve) => (saved = resolve)))
  // The answer can come before the save has started, which then still says what the presses behind are saved against.
  let saving: Promise<unknown> | undefined
  try {
    return await submitPress(args, resource, waiting, before, saved, (started) => (saving = started))
  } finally {
    void Promise.resolve(saving).then(() => saved(null))
  }
}

/** The longest a press's save waits for its result to be drawn, as on a page too busy to draw. */
const DRAWN_MS = 250

/** Resolves once a press's result can have been drawn, or at once when the page hides or nothing draws it. */
function resultDrawn() {
  if (typeof document === 'undefined' || document.visibilityState === 'hidden') return Promise.resolve()
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', done)
      window.removeEventListener('pagehide', done)
      resolve()
    }
    const timer = setTimeout(done, DRAWN_MS)
    document.addEventListener('visibilitychange', done)
    window.addEventListener('pagehide', done)
    // One frame for the result to be worked out in, and one for it to be drawn.
    void afterPaint().then(afterPaint).then(done)
  })
}

async function submitPress(
  args: Parameters<typeof server.submit>[0],
  resource: string,
  waiting: string | undefined,
  before: Promise<BattleWorkspace | null>,
  saved: (workspace: BattleWorkspace | null) => void,
  /** Told of the press's save as it starts, which goes on after the answer. */
  started: (saving: Promise<unknown>) => void,
): Promise<Submitted> {
  const engine = localEngine()
  const owner = localOwner()
  // A command that does not parse fields no list here, and the service refuses it.
  const sent = submitSchema.safeParse(args.data).data?.command
  const fieldedId =
    sent?.kind === 'attach-saved-roster' ? sent.rosterId : sent?.kind === 'attach-roster' && sent.roster.built ? sent.roster.id : undefined
  // An edit to the list this command fields that is still on the device, so the service holds the copy before it.
  const fieldedList = engine && fieldedId ? `roster:${fieldedId}` : null
  // Commands this battle saved on the device go first, or this one overtakes them, and so does that edit.
  if (engine && navigator.onLine && ((await hasSyncableChanges(resource)) || (fieldedList && (await hasSyncableChanges(fieldedList)))))
    await attemptLocalSync()
  if (!engine || !owner) {
    const { result, screen } = await server.submit(args)
    return { result, screen: screen ?? null }
  }
  // Without its rules the device cannot record a command, but the saved history still follows the service's so play
  // can continue offline once they download.
  const playable = hasLocalConstruction()
  // An edit that did not sync keeps the command on the device, which fields its own copy and syncs it after the edit.
  // One the service turned back waits for the player's review, so neither copy is the list they mean to bring yet.
  // One read of the queue, so an edit a running sync lands between two reads is never taken for a turned-back one.
  const queue = fieldedList ? await engine.storage.read() : undefined
  const edited = Boolean(queue?.operations.some((operation) => operation.resource === fieldedList))
  if (queue && fieldedList && edited && !hasSyncableWork(queue, fieldedList))
    throw new OfflineRefusal('Review this roster’s sync conflict before bringing it to a battle.')
  if (edited && !playable) throw new OfflineRefusal('Your latest changes to this roster have not synced yet. Try again once they have.')
  // A service that never answers is treated like no connection, so the command is saved and synced later under the
  // operation ID it was sent with. If it had landed after all, the service knows that ID and acknowledges the replay
  // as the command it holds, never a second copy or a conflict.
  const operationId = waiting ?? crypto.randomUUID()
  const connected = !playable || (navigator.onLine && !edited && !(await hasSyncableChanges(resource)))
  /** The history the service answered with, once it has: null for a press that didn't land, or whose history didn't come. */
  let answered: Promise<BattleWorkspace | null> | undefined
  let settled: (history: BattleWorkspace | null) => void = () => {}
  /** Saves the press on the device beside its request, unless it is saved already or the answer comes first. Whether it is saved. */
  const savePress = async (command: NonNullable<typeof sent>) => {
    const last = await before.catch(() => null)
    // A press saved behind the one ahead of it stays as saved when that one landed; otherwise it is saved again here.
    if (waiting && (await engine.holds(waiting, args.data.expectedSeq))) {
      saved(last)
      return true
    }
    await resultDrawn()
    // Any copy saved while it waited goes, with those saved behind it, as it was made on a history this one doesn't follow;
    // their own turns save them again.
    if (waiting) await engine.settleFrom(waiting)
    if (answered) {
      saved(await answered)
      return false
    }
    const workspace = await localDocument<BattleWorkspace>(resource)
    const next = workspace && (await saveBeforeAnswer(engine, owner.id, workspace, args.data, command, operationId))
    saved(next || null)
    return Boolean(next)
  }
  const saving = connected && playable && sent ? savePress(sent).catch(() => false) : undefined
  if (saving) started(saving)
  if (!saving) saved(null)
  let landed = false
  try {
    const answer = await submitSaved(args, engine, owner.id, {
      connected,
      playable,
      operationId,
      asked: sent?.kind ?? 'unknown',
      saving,
      answered: () => (answered = new Promise((resolve) => (settled = resolve))),
      settled: (history) => settled(history),
    })
    landed = answer.result.outcome === 'appended'
    return answer
  } finally {
    // Whatever answered it, the press is no longer waiting on the service; a lost connection queued it in its place. One
    // that landed is taken back beside its answer (`submitSaved`).
    settled(null)
    if (!landed && (saving || waiting)) {
      await saving
      await settleSend(engine, resource, operationId, false).catch(() => {})
    }
  }
}

/**
 * Saves a press made while the one ahead of it waits on its answer, against the history that one leaves, before it
 * waits in the page's queue (`useCommand`). Its expected sequence is the one after the press ahead, so a page closed
 * before either answer syncs both in order on the next launch (`SyncEngine.adopt`), and the second goes to review if
 * the first does not land. Gives the operation ID it is saved under, which its send uses without waiting for the save.
 * Not every press is saved: not one behind a press that wasn't, one the device can't show ahead of the service, or a
 * write that holds only elsewhere. Those are saved at their own turn, where they can be.
 */
export function saveWaitingPress(token: string, command: unknown, onlyAt?: number): { operationId: string; saving: Promise<void> } {
  const resource = `battle:${token}`
  const operationId = crypto.randomUUID()
  const chain = breaks.get(resource)
  const saved = (ahead.get(resource) ?? Promise.resolve(null))
    .then(async (base) => {
      const engine = localEngine()
      const owner = localOwner()
      if (!base || !engine || !owner || !navigator.onLine || (await hasSyncableChanges(resource))) return null
      if (breaks.get(resource) !== chain) return null
      const expectedSeq = localBattleState(base.players, base.log).seq
      const data = { token, expectedSeq, command }
      const sent = submitSchema.safeParse(data).data?.command
      if (!sent || (onlyAt !== undefined && onlyAt !== expectedSeq)) return null
      return saveBeforeAnswer(engine, owner.id, base, data, sent, operationId)
    })
    .catch(() => null)
  ahead.set(resource, saved)
  return { operationId, saving: saved.then(() => {}) }
}

/** Takes back a press `saveWaitingPress` saved that the page dropped unsent, as one behind a refused press is. */
export async function forgetWaitingPress(operationId: string) {
  await localEngine()?.settle(operationId)
}

/**
 * Saves a connected press on the device beside its request, as the command it would queue had the connection failed, so an
 * app closed before the answer syncs it on its next launch under the same operation ID (`SyncEngine.adopt`). The request
 * never waits for the save, which can take the device long: whichever of the two gets there keeps the press. A press
 * that draws cards or fields a list is saved with the cards drawn and the list fielded here, as offline, though the
 * screen still waits for the service's: if the service took it first, its copy stands when the next launch syncs, and
 * once it answers here, the presses saved behind it are saved again against its history (`settleSend`). A list is
 * fielded only from army rules already built here, and an army built from its faction alone is never saved, since only
 * the service builds one.
 */
async function saveBeforeAnswer(
  engine: SyncEngine,
  viewerId: string,
  workspace: BattleWorkspace,
  data: { token: string; expectedSeq: number },
  sent: z.infer<typeof submitSchema>['command'],
  operationId: string,
): Promise<BattleWorkspace | null> {
  const resource = `battle:${data.token}`
  if (workspace.log.length >= 10_000) return null
  const state = localBattleState(workspace.players, workspace.log)
  if (state.seq !== data.expectedSeq) return null
  const local = await rulesFor(state, sent.kind)
  if (!local) return null
  const recordedAt = Date.now()
  let fielded: Awaited<ReturnType<typeof fieldOnDevice>>
  let appended: ReturnType<typeof appendOnDevice>
  try {
    // Fielded only from army rules already built here: building them would hold the send on this thread.
    fielded = await fieldOnDevice(sent, state, viewerId, async (id) => builtConstruction(id))
    appended = appendOnDevice(workspace, viewerId, fielded.command, local.rules, recordedAt, deviceDraw)
  } catch {
    return null
  }
  if (appended.refused) return null
  appended.log[appended.log.length - 1]!.operationId = operationId
  const { capturedRoster } = fielded
  const input = battleInput(data.token, state.seq, appended.command, recordedAt, local.revision, capturedRoster)
  const operation: LocalOperation = {
    id: operationId,
    kind: 'battleCommand',
    input,
    resource,
    createdAt: recordedAt,
    status: 'pending',
    ...(capturedRoster ? { dependencies: [`roster:${capturedRoster.id}`] } : {}),
  }
  const next = { ...workspace, log: appended.log }
  try {
    return (await engine.send(operation, next)) ? next : null
  } catch {
    // A press the device can't save is still sent, as before.
    return null
  }
}

async function submitSaved(
  args: Parameters<typeof server.submit>[0],
  engine: SyncEngine,
  ownerId: string,
  {
    connected,
    playable,
    operationId,
    asked,
    saving,
    answered,
    settled,
  }: {
    connected: boolean
    playable: boolean
    operationId: string
    /** The command's kind, which a mismatched answer is counted under. */
    asked: string
    /** The press's save on the device, under way beside its request, and whether it was saved. */
    saving: Promise<boolean> | undefined
    /** Called once the service answers, after which a save not yet begun has nothing left to keep. */
    answered: () => void
    /** Called with the history a landed press's answer brought, or null, which the presses behind it are saved against. */
    settled: (history: BattleWorkspace | null) => void
  },
): Promise<Submitted> {
  const resource = `battle:${args.data.token}`
  let unreachable: unknown
  const request = battleRequest(args.data.token, ownerId)
  const answer = connected
    ? await server
        .submit({ ...args, data: { ...args.data, workspace: true, operationId, since: battleSince(request, true) } })
        .catch((error: unknown) => {
          if (!playable || !isFetchNetworkFailure(error)) throw error
          unreachable = error
          return null
        })
    : null
  if (answer) {
    answered()
    const { result } = answer
    const landed = result.outcome === 'appended'
    // One that landed is taken back once its save is done, which neither its answer nor the next press waits for. One that
    // didn't is taken back first, with the presses saved behind it, before the page hears of it.
    const settle = async (history?: BattleWorkspace) => {
      settled((landed && history) || null)
      if (!saving) return
      if (landed) return void settleSend(engine, resource, operationId, true, history, saving).catch(() => {})
      await saving
      await settleSend(engine, resource, operationId, false)
    }
    if (!answer.changes && !answer.screen) {
      await settle()
      return { result, screen: null }
    }
    const whole = wholeAnswer(request, answer, asked)
    // Changes that don't add up are read again whole before anything is decided from them. A result this device worked out
    // stays on the screen meanwhile, and so does the next press's.
    const read =
      whole ??
      (await readBattle({ data: { token: args.data.token } }, ownerId, 'saved').catch((error: unknown) => {
        // A press the service took is never told to a player as failed for want of the battle after it.
        if (landed) return 'unread' as const
        throw error
      }))
    if (read === 'unread') {
      await settle()
      return { result, screen: null, own: null, unread: true }
    }
    const complete =
      read && read !== 'unavailable' && answersFor(read, ownerId) && !read.workspace
        ? await battleWorkspace({ data: { token: args.data.token } })
        : read
    // Another tab can have changed who is signed in, so the answer is another player's. It holds what only they may see, so
    // it is shown, as any answer is until this page reads who is signed in, and never saved with this account's work.
    if (!complete || complete === 'unavailable' || !answersFor(complete, ownerId)) {
      forgetBattleAnswers(args.data.token)
      await settle()
      return { result, screen: complete === 'unavailable' ? { kind: 'unavailable' } : (complete?.screen ?? null) }
    }
    // A refetch that started before the command can have landed first with another seat's later one.
    const { screen, workspace: fresh = complete.workspace! } = whole ? newestAnswer(request, { ...whole, ...complete }) : complete
    // The presses behind one that landed are saved on its history, which the device takes only once it holds it too.
    if (landed) await rememberBattle(fresh, ownerId)
    await settle(fresh)
    if (!landed) await rememberBattle(fresh, ownerId)
    // A newer acknowledged copy saved meanwhile came with its own screen, which the command queue keeps over this one.
    const current = (await hasSyncableChanges(resource)) && (await localDocument<BattleWorkspace>(resource))
    const own = !whole ? null : complete.screen.view.seq === screen.view.seq ? undefined : complete.screen.view
    return { result, screen: current ? await screenOf(current, ownerId) : screen, own }
  }
  // The queue takes the place of the press's save, so it comes after it.
  await saving
  const workspace = await localDocument<BattleWorkspace>(resource)
  if (!workspace) throw new OfflineRefusal('Open this battle online once before making offline changes.')
  if (
    await engine.storage
      .read()
      .then((state) => state.operations.some((operation) => operation.resource === resource && operation.status !== 'pending'))
  ) {
    // Online play never waits on an old conflict, so the lost connection is what stopped this command.
    if (unreachable) throw unreachable
    throw new OfflineRefusal('Review this battle’s sync conflict before continuing.')
  }
  const state = localBattleState(workspace.players, workspace.log)
  if (state.seq < args.data.expectedSeq) throw new OfflineRefusal('Reconnect to download the latest battle history before continuing.')
  if (args.data.expectedSeq !== state.seq)
    return { result: { outcome: 'stale', seq: state.seq }, screen: await screenOf(workspace, ownerId) }
  if (workspace.log.length >= 10_000) throw new Error('This battle has reached its saved history limit.')
  const local = await battleRules(state)
  if (!local) throw new OfflineRefusal('Connect to download the rules before playing offline.')
  const { rules, revision } = local
  const { command: fielded, capturedRoster } = await fieldOnDevice(submitSchema.parse(args.data).command, state, ownerId)
  const recordedAt = Date.now()
  const appended = appendOnDevice(workspace, ownerId, fielded, rules, recordedAt, deviceDraw)
  if (appended.refused)
    return {
      result: { outcome: 'refused', reason: appended.refused.message, code: appended.refused.code },
      screen: workspaceScreen(workspace, ownerId),
    }
  const { log } = appended
  const input = battleInput(args.data.token, state.seq, appended.command, recordedAt, revision, capturedRoster)
  log[log.length - 1]!.operationId = operationId
  const next = { ...workspace, log }
  await queueLocal('battleCommand', input, resource, {
    data: next,
    dependencies: capturedRoster ? [`roster:${capturedRoster.id}`] : undefined,
    id: operationId,
    owner: ownerId,
  })
  return { result: { outcome: 'appended', seq: state.seq + 1 }, screen: workspaceScreen(next, ownerId) }
}

/**
 * The command as the device records it: a list it fields is priced, frozen and captured from the copy saved here, as the
 * service checks it again as it syncs. Throws when the device can't field it, as an army built from its faction alone.
 */
async function fieldOnDevice(
  command: z.infer<typeof submitSchema>['command'],
  state: ReturnType<typeof localBattleState>,
  ownerId: string,
  construction: typeof localConstruction = localConstruction,
): Promise<{ command: Command; capturedRoster?: LocalRoster }> {
  // Only the server builds an army from its faction alone, checking who sends it first.
  if (command.kind === 'attach-army-only') throw new OfflineRefusal('Connect to field an army from its faction and detachment.')
  if (command.kind === 'attach-saved-roster' || (command.kind === 'attach-roster' && command.roster.built)) {
    const id = command.kind === 'attach-saved-roster' ? command.rosterId : command.roster.id
    const kept = id ? await localDocument<LocalRoster>(`roster:${id}`) : undefined
    // A battle fields the list as it is stored, as one fielded online does, never a translation it was served.
    const capturedRoster = kept && { ...kept, picks: kept.picks.map(withoutTranslation) }
    if (!capturedRoster) throw new OfflineRefusal('Save this roster on the device before attaching it offline.')
    const selected = await construction(capturedRoster.catalogueId)
    if (!selected) throw new OfflineRefusal('Download this army’s rules before attaching it offline.')
    const { catalogue } = selected
    const priced = calculateRosterPrice(savedRosterPriceInput(capturedRoster), catalogue, selected.rules)
    const problem = priced && rosterUseError(priced, capturedRoster)
    if (!priced || problem) throw new Error(problem || 'Army data is unavailable.')
    // A referee holds no seat, so every list they field is for a player, named or the seat they act from. It carries
    // neither the referee's alerts nor the list's notes, which are owner-only; the service freezes the player's own alerts
    // onto it as it syncs.
    const forPlayer = refereeSeat(state, ownerId) !== null
    const fielded = rosterSnapshot(
      {
        ...capturedRoster,
        reminders: forPlayer
          ? []
          : fieldingReminders(catalogue, selected.rules, capturedRoster, priced.units, await savedAbilityReminders()),
      },
      priced,
      unitBattleDetailsIn(
        catalogue,
        capturedRoster.catalogueId,
        capturedRoster.picks.map((pick) => pick.entryId),
      ),
    )
    // The service freezes its CP gains and pick limits again as it syncs; frozen here too, the device's own fold offers and
    // limits them while offline.
    const withGains = withFrozenChoiceLimits(withFrozenCpGains(fielded, catalogue), catalogue)
    const roster = forPlayer ? rosterWithoutUnitNotes(withGains) : withGains
    return {
      capturedRoster,
      command:
        command.kind === 'attach-saved-roster'
          ? { kind: 'attach-roster', roster, prep: null, painted: true, ...(command.playerId ? { playerId: command.playerId } : {}) }
          : { ...command, roster },
    }
  }
  return { command }
}

/** What a battle command saved on the device syncs as (`syncBattleCommand`), with the list it fields captured. */
function battleInput(
  token: string,
  expectedSeq: number,
  command: Command,
  recordedAt: number,
  catalogueRevision: string,
  capturedRoster?: LocalRoster,
) {
  return {
    token,
    expectedSeq,
    command,
    recordedAt,
    catalogueRevision,
    ...(capturedRoster ? { capturedRoster: { ...rosterContentSchema.parse(capturedRoster), id: capturedRoster.id } } : {}),
  }
}

/** A card drawn on the device, which a command saved here keeps through every retry. */
const deviceDraw = (limit: number) => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! / 0x1_0000_0000) * limit)

function appendOnDevice(
  workspace: BattleWorkspace,
  sender: string,
  submitted: unknown,
  rules: LoadedRules,
  recordedAt: number,
  randomIndex: (limit: number) => number,
) {
  return appendWithRules(workspace, sender, commandSchema.parse(submitted), rules, recordedAt, randomIndex)
}

/** Commands whose battlefield the rules check, against the terrain of the battle's own matchup. */
const CHECKS_BATTLEFIELD = new Set<string>(['begin-battle', 'set-battlefield', 'set-deployment'])

/** The rules on this device that `kind` is checked with, once they are read: moments after the page opens they still are. */
const rulesFor = (state: ReturnType<typeof localBattleState>, kind: string) =>
  CHECKS_BATTLEFIELD.has(kind) ? battleRules(state) : loadLocalRules()

/** The saved history a connected command can be shown from before the service answers, when it matches the screen at `seq`. */
export async function savedBattleAt(token: string, seq: number) {
  const owner = localOwner()
  if (!navigator.onLine || !localEngine() || !owner) return null
  await referenceRestored()
  if (!hasLocalConstruction()) return null
  const workspace = await localDocument<BattleWorkspace | null>(`battle:${token}`)
  return workspace && localBattleState(workspace.players, workspace.log).seq === seq ? { workspace, viewerId: owner.id } : null
}

/**
 * The battle after `command`, worked out on the device so it shows before the service answers. Only the service draws
 * cards and prices lists, and a command the device would refuse is left for the service to explain, so those give null.
 */
export async function predictedBattle({ workspace, viewerId }: { workspace: BattleWorkspace; viewerId: string }, command: Command) {
  if (command.kind === 'attach-roster') return null
  const rules = (await rulesFor(localBattleState(workspace.players, workspace.log), command.kind))?.rules
  if (!rules) return null
  try {
    const next = withPress(workspace, viewerId, command, rules)
    return next && { workspace: next, viewerId, rules, screen: workspaceScreen(next, viewerId) }
  } catch {
    return null
  }
}

/** The history with `command` after it, or null where the device would refuse it. Throws where only the service can record it. */
function withPress(workspace: BattleWorkspace, viewerId: string, command: Command, rules: LoadedRules): BattleWorkspace | null {
  const appended = appendOnDevice(workspace, viewerId, command, rules, Date.now(), () => {
    throw new Error('Only the service draws cards.')
  })
  return appended.refused ? null : { ...workspace, log: appended.log }
}

/**
 * The battle after `presses`, already shown once and still waiting on the service, on the history it last confirmed at
 * `seq`. Worked out at once, with the rules each was first shown with, so it takes the place of the screen before in one
 * change. A press that history no longer allows is left out, as is one it already holds: `sentAt` is the sequence a press
 * on its way was sent at, so one of ours of its kind after that is taken for it. One sent before that history and not in
 * it can only come back stale and takes those behind it along, so nothing is shown and the next press is made on the
 * service's screen; unless it is `resent`, a step the queue sends again. Null where none is left to show, and undefined where this page doesn't hold that history.
 */
export function replayedBattle(
  token: string,
  seq: number,
  presses: readonly { command: Command; rules: LoadedRules; sentAt?: number; resent?: boolean }[],
): Awaited<ReturnType<typeof predictedBattle>> | undefined {
  const viewerId = localOwner()?.id
  const confirmed = viewerId === undefined ? undefined : confirmedHistory(token, viewerId, seq)
  if (viewerId === undefined || !confirmed) return undefined
  const seat = actingSeat(localBattleState(confirmed.players, confirmed.log), viewerId) ?? viewerId
  let workspace = confirmed
  let shownWith: LoadedRules | undefined
  for (const { command, rules, sentAt, resent } of presses) {
    if (sentAt !== undefined && seq > sentAt) {
      if (confirmed.log.some((entry) => entry.seq > sentAt && entry.by === seat && entry.command.kind === command.kind)) continue
      if (!resent) return null
    }
    try {
      const next = withPress(workspace, viewerId, command, rules)
      if (!next) continue
      workspace = next
      shownWith = rules
    } catch {
      // Its own answer decides.
    }
  }
  return shownWith ? { workspace, viewerId, rules: shownWith, screen: workspaceScreen(workspace, viewerId) } : null
}

/** A clean saved history can trail commands sent straight to the service, so connected reads use it only for unsynced work. */
async function unsyncedWorkspace(token: string) {
  const resource = `battle:${token}`
  const workspace = await localDocument<BattleWorkspace>(resource)
  return workspace && localOwner() && (!navigator.onLine || (await hasSyncableChanges(resource))) ? workspace : null
}

export async function battleReport(args: Parameters<typeof server.battleReport>[0]): ReturnType<typeof server.battleReport> {
  const workspace = await unsyncedWorkspace(args.data.token)
  return workspace
    ? workspaceReport(workspace, (await loadLocalRules())?.rules)
    : cachedRead(reportKey(args.data.token), () => server.battleReport(args))
}
export async function replayBattleAt(args: Parameters<typeof server.replayBattleAt>[0]): ReturnType<typeof server.replayBattleAt> {
  const workspace = await unsyncedWorkspace(args.data.token)
  if (!workspace) return server.replayBattleAt(args)
  const prefix = { ...workspace, log: battleLogThroughSeq(workspace.log, args.data.seq) }
  const screen = await screenOf(prefix, localOwner()!.id)
  return {
    kind: 'replay',
    view: screen.view,
    clock: { ...screen.clock, running: null },
    missions: screen.missions,
    report: workspaceReport(prefix, localRules()?.rules),
  }
}

export async function replayBattleBatch(args: Parameters<typeof server.replayBattleBatch>[0]): ReturnType<typeof server.replayBattleBatch> {
  const workspace = await unsyncedWorkspace(args.data.token)
  if (!workspace) return cachedRead(['replay-batch', args.data.token, args.data.seqs], () => server.replayBattleBatch(args))
  if (
    !args.data.seqs.length ||
    args.data.seqs.length > REPLAY_BATCH_SIZE ||
    args.data.seqs.some((seq) => !workspace.log.some((entry) => entry.seq === seq))
  )
    throw new Error('No such battle event.')
  const frames = await Promise.all(args.data.seqs.map((seq) => replayBattleAt({ data: { token: args.data.token, seq } })))
  if (frames.some((frame) => frame.kind === 'unavailable')) return { kind: 'unavailable' }
  return { kind: 'replay-batch', ...compactReplayFrames(frames as Extract<(typeof frames)[number], { kind: 'replay' }>[]) }
}

export async function createBattle(args: Parameters<typeof server.createBattle>[0]): ReturnType<typeof server.createBattle> {
  const owner = localOwner()
  // A group game needs the server to check its players are members, so it is never started on the device alone.
  if (!localEngine() || !owner || !hasLocalConstruction() || args.data.groupToken) return server.createBattle(args)
  const input = createBattleSchema.parse(args.data)
  if (!input.casual) {
    const matches = await sealedEventBattleOptions({ data: input })
    if (matches.length) throw new Error('Start this matchup from its saved tournament, or choose a casual battle.')
  }
  const opponents = await cachedRead(opponentsKey(), () => server.opponents())
  const opponentIds = input.opponentIds ?? (input.opponentId ? [input.opponentId] : [])
  const allyIds = input.allyId ? [input.allyId] : []
  const invited = [...allyIds, ...opponentIds]
  if (
    !opponentIds.length ||
    invited.includes(owner.id) ||
    new Set(invited).size !== invited.length ||
    invited.some((id) => !opponents.some((player) => player.id === id))
  )
    throw new Error('Choose saved friends for this battle.')
  const identifiers = { battleId: crypto.randomUUID(), battleToken: crypto.randomUUID() }
  const now = Date.now()
  const me = localClient()!.getQueryData<{ id: string; name: string; image?: string | null }>(meKey())!
  const players = [
    { ...me, side: 0, automated: false },
    ...invited.map((id) => ({ ...opponents.find((player) => player.id === id)!, automated: false, side: allyIds.includes(id) ? 0 : 1 })),
  ]
  const command = commandSchema.parse({
    kind: 'configure-battle',
    limit: input.limit ?? null,
    missionPackId: input.manual ? null : input.missionPackId,
    terrainLayoutId: null,
    twistId: null,
    teamBattle: players.length >= 3,
    playerCount: players.length,
    sizeFromSides: true,
    clockLimitMinutes: null,
    ...(input.manual ? { manual: true } : {}),
  })
  const workspace: BattleWorkspace = {
    battle: { id: identifiers.battleId, token: identifiers.battleToken, createdAt: now },
    players,
    log: [{ seq: 1, command, at: now, by: owner.id }],
    serverSeq: 0,
    serverNow: now,
  }
  await queueLocal('createBattle', { input, identifiers }, `battle:${identifiers.battleToken}`, { data: workspace, owner: owner.id })
  return { battleId: identifiers.battleId, token: identifiers.battleToken }
}

const projectedBattles = new Map<string, string>()
export function projectBattles(state: LocalState) {
  const client = localClient()
  if (!client || localOwner()?.id !== state.owner) return
  for (const key of projectedBattles.keys())
    if (!key.startsWith(`${state.owner}:`) || !state.documents[key.slice(state.owner.length + 1)]) projectedBattles.delete(key)
  for (const [resource, document] of Object.entries(state.documents)) {
    if (!resource.startsWith('battle:')) continue
    if (navigator.onLine && !hasSyncableWork(state, resource)) continue
    if (!hasLocalConstruction()) return
    // Projected screens show missions and scores from the rules, so they wait for them.
    if (localRules() === undefined) return void loadLocalRules().then(() => projectBattles(state))
    if (!document.data) {
      client.setQueryData(battleKey(resource.slice(7)), { kind: 'unavailable' })
      continue
    }
    const workspace = document.data as BattleWorkspace
    const visible = client.getQueryData<OpenedBattle>(battleKey(workspace.battle.token))
    if (visible?.kind === 'battle' && visible.view.seq > (workspace.log.at(-1)?.seq ?? 0)) continue
    const key = `${state.owner}:${resource}`
    const stamp = JSON.stringify(document.data)
    if (projectedBattles.get(key) === stamp && client.getQueryData(battleKey(workspace.battle.token))) continue
    projectedBattles.set(key, stamp)
    client.setQueryData(battleKey(workspace.battle.token), workspaceScreen(workspace, state.owner))
  }
  const feed = client.getQueryData<{ pages: Awaited<ReturnType<typeof server.myBattles>>[]; pageParams: unknown[] }>(battlesKey())
  if (feed)
    client.setQueryData(battlesKey(), { ...feed, pages: feed.pages.map((page, index) => overlayBattlePage(page, state, index === 0)) })
}

export async function createSealedEventBattle(
  args: Parameters<typeof server.createSealedEventBattle>[0],
): ReturnType<typeof server.createSealedEventBattle> {
  const owner = localOwner()
  // The server writes a league fixture's group into its log, so that battle is only built online.
  if (!owner || !localEngine() || !hasLocalConstruction() || args.data.fixtureKey) return server.createSealedEventBattle(args)
  const sealedEvent = await openSealedEvent({ data: { token: args.data.token, eventToken: args.data.eventToken } })
  if (!sealedEvent) throw new OfflineRefusal('Open and save this event online before starting an offline battle.')
  const entries = sealedEvent.entries.filter((entry) => entry.status === 'accepted' && entry.submitted)
  const rosters = await Promise.all(
    entries.map(async (entry) => ({
      ...entry,
      snapshot: await openSealedEventRoster({
        data: { token: sealedEvent.token, eventToken: sealedEvent.eventToken, userId: entry.userId },
      }),
    })),
  )
  const identifiers = { battleId: crypto.randomUUID(), battleToken: crypto.randomUUID() }
  const prepared = buildSealedEventBattle(
    {
      ...sealedEvent,
      paired: Boolean(openPairing(sealedEvent.pairings, owner.id, args.data.opponentId)),
      entries: rosters.map((entry) => ({
        ...entry,
        snapshot: entry.snapshot ? JSON.stringify(entry.snapshot) : null,
        teamDisposition: entry.team?.disposition ?? null,
        teamWarlord: entry.team?.warlord ?? null,
      })),
    },
    owner.id,
    args.data.opponentId,
    args.data.missionPackId ?? null,
    identifiers.battleToken,
    args.data.allyId,
    args.data.secondOpponentId,
  )
  // Each sealed list freezes its typed CP gains and pick limits on this device where it holds the list's army data, as the
  // service does when the battle syncs, so the device's own fold offers them meanwhile.
  const initialCommands = await Promise.all(
    prepared.initialCommands.map(async (command) => {
      const construction =
        command.kind === 'attach-roster' && command.roster.built && (await localConstruction(command.roster.built.catalogueId))
      return construction && command.kind === 'attach-roster'
        ? { ...command, roster: withFrozenChoiceLimits(withFrozenCpGains(command.roster, construction.catalogue), construction.catalogue) }
        : command
    }),
  )
  const ids = [owner.id, ...prepared.allyIds, ...prepared.opponentIds]
  const players = ids.map((id) => {
    const entry = entries.find((candidate) => candidate.userId === id)!
    return { id, name: entry.name, image: entry.image, automated: false, side: prepared.opponentIds.includes(id) ? 1 : 0 }
  })
  const now = Date.now()
  const workspace: BattleWorkspace = {
    battle: { id: identifiers.battleId, token: identifiers.battleToken, createdAt: now },
    players,
    serverSeq: 0,
    serverNow: now,
    log: initialCommands.map((command, index) => ({ seq: index + 1, command, at: now, by: owner.id })),
  }
  await queueLocal('createSealedEventBattle', { input: args.data, identifiers }, `battle:${identifiers.battleToken}`, {
    data: workspace,
    dependencies: [`sealed-event:${sealedEvent.token}`],
    owner: owner.id,
  })
  return { token: identifiers.battleToken }
}

/** When the service last found a feed's period too large to count, by account, feed and period. */
const uncounted = new Map<string, number>()
const UNCOUNTED_MS = 60_000

/**
 * Counts come only from the service, which knows nothing this device has not synced, so with battle work still waiting
 * the answer is null and the bar shows no numbers rather than refuse a value the device's own battles would find.
 * Whether a feed is too large to count depends on its period alone, so once it is, other filters in that period skip
 * the walk for a minute.
 */
export async function battleFeedCounts(args: Parameters<typeof server.battleFeedCounts>[0]): ReturnType<typeof server.battleFeedCounts> {
  if (holdsBattleWork(await localEngine()?.storage.read())) return null
  const { period, from, to } = args.data.filter ?? {}
  const walk = JSON.stringify([localOwner()?.id ?? null, args.data.feed, period ?? null, from ?? null, to ?? null])
  if (Date.now() - (uncounted.get(walk) ?? -Infinity) < UNCOUNTED_MS) return null
  const counts = await server.battleFeedCounts(args)
  for (const [key, at] of uncounted) if (Date.now() - at >= UNCOUNTED_MS) uncounted.delete(key)
  if (counts) uncounted.delete(walk)
  else uncounted.set(walk, Date.now())
  return counts
}

export async function myBattles(args: Parameters<typeof server.myBattles>[0]): ReturnType<typeof server.myBattles> {
  const filter = args.data.filter as BattleFilter | undefined
  if (battleFilterActive(filter) || args.data.order)
    return filteredPage(
      battlesKey(),
      () => server.myBattles(args),
      (battle, viewerId) => matchesBattle(battle, filter ?? {}, viewerId, battle.lastActivity, Date.now()),
      args.data.order === 'oldest',
    ) as ReturnType<typeof server.myBattles>
  const page = await cachedPage(battlesKey(), args.data.before, () => server.myBattles(args))
  const state = await localEngine()?.storage.read()
  // Unsynced battles are summarised with the rules, which only they need.
  if (state?.operations.some((operation) => operation.resource.startsWith('battle:'))) await loadLocalRules()
  return overlayBattlePage(page, state, args.data.before == null)
}
function overlayBattlePage(page: Awaited<ReturnType<typeof server.myBattles>>, state?: LocalState, first = true) {
  if (!state) return page
  const battles = new Map(page.battles.map((battle) => [battle.token, battle]))
  for (const [resource, document] of Object.entries(state.documents)) {
    if (!resource.startsWith('battle:') || !state.operations.some((operation) => operation.resource === resource)) continue
    const workspace = document.data as BattleWorkspace | null
    if (!workspace) {
      battles.delete(resource.slice(7))
      continue
    }
    if (!first && !battles.has(workspace.battle.token)) continue
    battles.set(
      workspace.battle.token,
      battleSummary(
        workspace,
        battleDigest(localBattleState(workspace.players, workspace.log), workspace.log),
        state.owner,
        localRules()?.rules,
        new Map(),
      ),
    )
  }
  return { ...page, battles: [...battles.values()].sort((left, right) => right.lastActivity - left.lastActivity) }
}
