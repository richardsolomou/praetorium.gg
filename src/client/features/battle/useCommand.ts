import { type QueryClient, replaceEqualDeep, useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { z } from 'zod'
import type { Command } from '../../../core/battle'
import type { submitSchema } from '../../../contracts/schemas'
import { isRosterNotUsable } from '../../../core/rosterUse'
import { OfflineRefusal } from '../../offline/offlineRefusal'
import { isSignedOut } from '../../../core/session'
import { submit } from '../../functions'
import { battleQuery, battlesKey, groupStandingsKeys, meQuery, reportKey } from '../../queries'
import { errorMessage } from '../../queryClient'
import { requestNativeHaptic } from '../../nativeBridge'
import { isFetchNetworkFailure } from '../../networkErrors'
import { battleCommandsPending, sendingBattleCommands } from '../../pendingWrites'
import { forgetWaitingPress, predictedBattle, replayedBattle, savedBattleAt, saveWaitingPress } from '../../offline/battleFunctions'
import { asSentence, formatList } from '../../text'
import { confirmedSeq, confirmPrediction, isPrediction, markPrediction, retirePrediction } from '../../battlePredictions'
import { standingSplit } from './setup/reservesModel'

/** An army the server builds before it is attached: a saved list it prices and freezes, or one from a faction alone. */
export type RosterAttachment = Extract<z.infer<typeof submitSchema>['command'], { kind: 'attach-saved-roster' | 'attach-army-only' }>
type SubmittedCommand = Command | RosterAttachment
const isRosterAttachment = (command: SubmittedCommand) => command.kind === 'attach-saved-roster' || command.kind === 'attach-army-only'
export type SendCommand = (
  command: Command,
  /** `blocking: false` leaves other controls enabled while it is in flight, for presses meant to be repeated. */
  options?: {
    background?: boolean
    blocking?: boolean
    /** The sequence of the screen a write was worked out from, when it holds only for that history: a newer one answers stale. */
    onlyAt?: number
    /** The screen worked out on this device now shows the command, ahead of the service's answer. */
    shown?: () => void
    complete?: (appended: boolean) => void
    /**
     * For a later step of a write sent as several commands, as Correct's swap: the part of the screen the step relies on.
     * The step goes only to the history the step ahead of it answered with; when the other seat wrote first and the newer
     * screen reads the same here, it is sent again there as a new command, which the service checks afresh.
     */
    holds?: (view: BattleView) => string
    /** What the player is told when the command doesn't land, as which steps ahead of it were saved. */
    failed?: string
    /** Counted in a battle scored by hand, so it is dropped, and said so, once the other device has dealt the mission cards. */
    byHand?: boolean
  },
) => void
/** Why a command failed, a new object each time, so the same reason twice in a row is said twice. */
export type CommandProblem = { text: string }
type QueuedCommand = {
  command: SubmittedCommand
  basedOn: number
  background?: boolean
  onlyAt?: number
  complete?: (appended: boolean) => void
  holds?: (view: BattleView) => string
  failed?: string
  byHand?: boolean
  /** How many times a stale later step was sent again (`holds`). */
  tries?: number
  /** A press made while another waited on its answer, saved on the device under the operation ID it is sent with. */
  saved?: ReturnType<typeof saveWaitingPress>
  /** Answered or dropped, so whatever the screen shows by now already accounts for it. */
  settled?: boolean
  /** The sequence it was last sent at, while it waits on the answer. */
  sentAt?: number
}
type Prediction = NonNullable<Awaited<ReturnType<typeof predictedBattle>>>
/**
 * The newest screen worked out on this device as the cache holds it, the taps it was worked out from, and the service's
 * screen to return to if a command throws.
 */
type Projection = { battle: Prediction; shown: unknown; taps: Tap[]; confirmed: unknown }
/** A command shown ahead of the service's answer, and the rules it was shown with. */
type Tap = { item: Pressed; rules: Prediction['rules'] }
type Pressed = Pick<QueuedCommand, 'command' | 'settled' | 'sentAt' | 'holds'>

/** Commands that change the result, felt as a success; every other one the player sends is a light tap. */
const MOMENTS = new Set<string>(['score', 'score-secondary', 'score-settlement', 'acknowledge-scoring', 'begin-battle', 'end-battle'])

type Answer = Awaited<ReturnType<typeof submit>>
type BattleScreen = Extract<NonNullable<Answer['screen']>, { kind: 'battle' }>
type BattleView = BattleScreen['view']
/** How many times a later step is sent again after the other seat wrote first, so a busy table can't keep it looping. */
const STEP_RETRIES = 2

const SETUP_CHANGED = 'That choice didn’t save. Choose it again.'

/** What a player counting by hand is told once the other device's deal beats their last points. */
function lostToDeal(commands: readonly SubmittedCommand[]) {
  const lost = new Map<string, number>()
  for (const command of commands) {
    if (command.kind === 'score') lost.set(`${command.category} VP`, (lost.get(`${command.category} VP`) ?? 0) + command.delta)
    if (command.kind === 'adjust-cp') lost.set('CP', (lost.get('CP') ?? 0) + command.delta)
  }
  const amounts = [...lost].filter(([, delta]) => delta)
  if (!amounts.length) return null
  const one = amounts.length === 1 && Math.abs(amounts[0]![1]) === 1
  const onCard = amounts.every(([what, delta]) => what !== 'CP' && delta > 0)
  const said = formatList(amounts.map(([what, delta]) => `${delta < 0 ? '−' : ''}${Math.abs(delta)} ${what}`))
  const next = onCard ? `Add ${one ? 'it' : 'them'} on the card.` : 'Make the change again.'
  return `${said} ${one ? 'wasn’t' : 'weren’t'} saved: the mission cards were just dealt. ${next}`
}

function explain({ result, screen }: Answer, item: QueuedCommand, queued: readonly QueuedCommand[]) {
  if (result.outcome === 'appended') return null
  if (item.byHand && screen?.kind === 'battle' && !screen.view.settings.manual) {
    const dropped = afterFailedCommand(queued, item, screen.view.seq).dropped
    return lostToDeal([item, ...dropped].filter((press) => press.byHand).map((press) => press.command))
  }
  if (result.outcome !== 'stale') return asSentence(result.reason)
  if (screen?.kind !== 'battle') return 'Your opponent got there first. Try that again.'
  const { view } = screen
  const setup = view.status === 'setup'
  // A roster choice leaves its chooser open, unchanged, so it has to say why.
  if (setup && isRosterAttachment(item.command)) return 'The setup changed while that was saving. Choose the roster again.'
  // The screen redraws from the winner, which needs no word when it already shows this press: in setup, when both made
  // the same choice; in play, when the other device settled the same turn, which clears the pending settlement or
  // finishes the battle. A press it doesn't show, this one or one queued behind it that is dropped with it, has to be
  // made again, so it says so.
  const shown = (command: SubmittedCommand) =>
    setup ? choiceStands(view, command) : command.kind === 'settle-opponent-turn' && view.settlementRound === null
  const dropped = afterFailedCommand(queued, item, view.seq).dropped
  if ([item, ...dropped].every((press) => press.background || shown(press.command))) return null
  // Live controls remain available to retry.
  return setup ? SETUP_CHANGED : 'Your opponent got there first. Try that again.'
}

/**
 * Whether the screen the service answered with already shows what a setup press chose, as when another device made the
 * same choice first. A press this can't read counts as not shown, so it is never dropped without a word.
 */
export function choiceStands(view: BattleScreen['view'], command: SubmittedCommand): boolean {
  const acting = () =>
    view.players.find((player) => player.id === ('playerId' in command && command.playerId ? command.playerId : view.viewerId))
  switch (command.kind) {
    case 'set-setup-checked':
      return (view.setupChecked ?? []).includes(command.step) === command.checked
    case 'set-attacker':
      return view.attackerId === command.attackerId
    case 'set-first-turn':
      return view.firstPlayerId === command.firstPlayerId
    case 'set-side-disposition':
      return view.players.some((player) => player.side === command.side && player.disposition === command.disposition)
    case 'set-side-warlord':
      return view.players.some((player) => player.side === command.side && player.warlord === command.playerId)
    case 'set-battle-group':
      return view.groupId === command.groupId
    case 'set-deployment':
      return view.deploymentId === command.patternId
    case 'set-battlefield':
      return view.deploymentId === command.patternId && view.settings.terrainLayoutId === command.terrainLayoutId
    case 'set-painted':
      return acting()?.painted === command.painted
    case 'set-unit-formation': {
      const unit = acting()?.units.find((candidate) => candidate.key === command.unitKey)
      return unit?.formation === command.formation && unit.embarkedIn === command.transportKey
    }
    case 'split-unit': {
      const units = acting()?.units ?? []
      const now = standingSplit(units, command.unitKey)
      const said = (split: typeof now) => split && [split.transportKey, split.models, split.joined.toSorted(), split.keeps]
      return units.some((unit) => unit.key === command.unitKey) && JSON.stringify(said(now)) === JSON.stringify(said(command.split))
    }
    case 'set-prep': {
      const captain = acting()
      const keys = (cards: readonly { key: string }[]) => cards.map((card) => card.key).join()
      return (
        captain?.secondaryMode === command.secondaryMode &&
        captain.primaryCard?.key === command.primary?.key &&
        keys(captain.secondaries) === keys(command.secondaries)
      )
    }
    default:
      return false
  }
}

/**
 * What survives in the queue after a command comes back stale or refused.
 *
 * Work built from the same or an older screen is dropped rather than resent against a
 * history its player never saw, while work built from a newer realtime screen stays.
 * A failed automatic background write is the exception: it records facts the armies
 * already settle, so the player's own commands queued behind it are kept.
 */
export function afterFailedCommand<T extends Pick<QueuedCommand, 'basedOn' | 'background'>>(
  queued: readonly T[],
  failed: Pick<QueuedCommand, 'basedOn' | 'background'>,
  authoritativeSeq: number,
): { kept: T[]; dropped: T[] } {
  if (failed.background) return { kept: [...queued], dropped: [] }
  const kept = queued.filter((candidate) => candidate.basedOn !== failed.basedOn && candidate.basedOn >= authoritativeSeq)
  return { kept, dropped: queued.filter((candidate) => !kept.includes(candidate)) }
}

/** Ends a queued command the page won't send, taking back the copy saved on the device while it waited. */
function drop(item: QueuedCommand) {
  item.settled = true
  item.complete?.(false)
  const { saved } = item
  if (saved) void saved.saving.then(() => forgetWaitingPress(saved.operationId)).catch(() => {})
}

/**
 * Sends queued commands one at a time, each against the newest history this device has seen. A command queued behind
 * another is also saved on the device where it can be (`saveWaitingPress`), so a page closed before the answers syncs
 * it on the next launch; the rest live only in this page, so automatic reloads wait until the queue is empty, including
 * between sends, and the browser asks before the player closes or reloads it. Leaving the battle inside the app keeps
 * sending them.
 */
export function drainCommands(args: Parameters<typeof sendQueued>[0]) {
  if (args.draining.current) return Promise.resolve()
  return sendingBattleCommands(args.token, sendQueued(args))
}

async function sendQueued({
  token,
  queryClient,
  seen,
  queued,
  draining,
  setPending,
  setProblem,
  projection,
  unshown,
}: {
  token: string
  queryClient: QueryClient
  seen: RefObject<number>
  queued: RefObject<QueuedCommand[]>
  draining: RefObject<boolean>
  setPending: (pending: boolean) => void
  setProblem: (problem: string | null) => void
  projection?: RefObject<Projection | null>
  unshown?: RefObject<Set<QueuedCommand>>
}) {
  draining.current = true
  // The history the command before left, in the service's own answer to it, which a later step goes to (`holds`). A refetch can
  // have shown a newer one meanwhile, with what the other seat wrote since.
  let answered: { seq: number; view: BattleView | null } | undefined
  try {
    while (queued.current.length) {
      const item = queued.current.shift()
      if (!item) break
      seen.current = Math.max(seen.current, item.basedOn)
      try {
        // Sent in this tick, so a command queued right after it, as an effect queues one, finds it ahead (`saveWaitingPress`).
        const expected = answered?.view ? item.holds?.(answered.view) : undefined
        if (item.holds && answered) item.onlyAt = answered.seq
        const expectedSeq = item.onlyAt ?? seen.current
        item.sentAt = expectedSeq
        const answer = await submit({ data: { token, expectedSeq, command: item.command, operationId: item.saved?.operationId } })
        const { result, screen } = answer
        const own = answer.own === undefined && screen?.kind === 'battle' ? screen.view : answer.own
        const again =
          result.outcome === 'stale' && expected !== undefined && own && (item.tries ?? 0) < STEP_RETRIES && item.holds!(own) === expected
        const problem = again || result.outcome === 'appended' ? null : (item.failed ?? explain(answer, item, queued.current))
        if (!again && (!item.background || result.outcome === 'refused')) setProblem(problem)
        // Before the screen shows the answer, so a result still being worked out for this command never goes on top of it.
        if (again) item.sentAt = undefined
        else item.settled = true
        const landed = result.outcome === 'appended'
        const authoritativeSeq = screen?.kind === 'battle' ? screen.view.seq : item.basedOn
        const failing = landed || again ? undefined : afterFailedCommand(queued.current, item, authoritativeSeq)
        for (const candidate of failing?.dropped ?? []) candidate.settled = true
        const behind = failing?.kept ?? queued.current
        // A realtime refetch that landed while this command was in flight can hold a newer screen than its answer, and so can
        // a prediction. That one stays while the answer is what it already shows for this command, with the taps kept behind
        // it on top. Otherwise those are replayed on the answer, in the same change; with no history here to replay them on, it
        // stays unless it shows this command, which failed.
        const key = battleQuery(token).queryKey
        const held = queryClient.getQueryData(key)
        const ahead = held?.kind === 'battle' && screen?.kind === 'battle' && held.view.seq > screen.view.seq
        let keepsHeld = answer.unread || (ahead && !isPrediction(held))
        let replayed: Prediction | null | undefined
        if (!keepsHeld && held && isPrediction(held) && screen?.kind === 'battle') {
          const taps = projection?.current?.shown === held ? projection.current.taps : []
          const waiting = taps.filter((tap) => !tap.item.settled).length
          const follows =
            waiting > 0 &&
            held.kind === 'battle' &&
            held.view.seq === screen.view.seq + waiting &&
            (landed || !taps.some((tap) => tap.item === item))
          if (!follows) replayed = replayTaps(token, taps, screen)
          keepsHeld = follows || (replayed === undefined && ahead && (again || (behind.length > 0 && (landed || Boolean(item.background)))))
        }
        const since = held?.kind === 'battle' ? confirmedSeq(held) : 0
        if (held && !keepsHeld) retirePrediction(held)
        const shown = keepsHeld ? held : queryClient.setQueryData(key, replayed?.screen ?? screen)
        if (replayed && projection?.current && shown)
          project({ token, projection }, replayed, shown, projection.current.taps, screen, since)
        // Structural sharing keeps a prediction the answer matches exactly, which would otherwise go on reporting the
        // sequence before this command, so a remounted page sends its next command stale.
        if (shown?.kind === 'battle' && screen?.kind === 'battle' && shown.view.seq === screen.view.seq) confirmPrediction(shown)
        if (projection?.current && screen?.kind === 'battle') projection.current.confirmed = screen
        if (screen?.kind === 'battle') seen.current = Math.max(seen.current, screen.view.seq)
        if (answer.unread && result.outcome === 'appended') {
          // The commands behind it follow it, and the screen catches up with the first read that gets through.
          seen.current = Math.max(seen.current, result.seq)
          void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
        }
        if (own) answered = { seq: own.seq, view: own }
        else if (own === null && result.outcome !== 'refused') answered = { seq: result.seq, view: null }
        if (again) {
          // Its saved copy was taken back with the stale answer (`submit`), so it goes again under a new operation ID.
          item.saved = undefined
          item.tries = (item.tries ?? 0) + 1
          queued.current.unshift(item)
          continue
        }
        // In the same tick as the screen, so it and anything shown ahead of it change in one render.
        item.complete?.(result.outcome === 'appended')
        void queryClient.invalidateQueries({ queryKey: reportKey(token) })
        if (result.outcome === 'appended' && item.command.kind === 'end-battle') {
          void queryClient.invalidateQueries({ queryKey: battlesKey() })
          void queryClient.invalidateQueries({ queryKey: groupStandingsKeys() })
        }
        if (!item.background) {
          if (result.outcome === 'appended') requestNativeHaptic(MOMENTS.has(item.command.kind) ? 'success' : 'light')
          else if (problem) requestNativeHaptic('warning')
        }
        if (result.outcome !== 'appended') {
          // Read again, as the command's own `complete` may have queued another, made on the same screen.
          const { kept, dropped } = afterFailedCommand(queued.current, item, authoritativeSeq)
          for (const candidate of dropped) drop(candidate)
          // A stale press drops nothing when nothing was queued behind it, but its player still has to press again, unless
          // the answered screen already shows it.
          if (dropped.length || (result.outcome === 'stale' && !item.background && problem))
            posthog.capture('battle_command_failed', {
              command: item.command.kind,
              reason: result.outcome,
              dropped_count: dropped.length,
              background: Boolean(item.background),
            })
          queued.current = kept
        }
      } catch (error) {
        // Whatever was behind this one was written against a history that never happened.
        const confirmed = projection?.current?.confirmed
        const held = queryClient.getQueryData(battleQuery(token).queryKey)
        if (confirmed && held && isPrediction(held)) {
          retirePrediction(held)
          queryClient.setQueryData(battleQuery(token).queryKey, confirmed as never)
        }
        drop(item)
        for (const candidate of queued.current) drop(candidate)
        const signedOut = isSignedOut(error)
        const network = !signedOut && isFetchNetworkFailure(error)
        posthog.capture('battle_command_failed', {
          command: item.command.kind,
          reason: signedOut ? 'signed_out' : network ? 'network' : 'error',
          dropped_count: queued.current.length,
          background: Boolean(item.background),
        })
        queued.current = []
        if (signedOut) {
          /*
           * A session that lapsed mid-battle is an answer like any other. Asking
           * again who is playing and what this battle looks like turns the page
           * into the unavailable screen, which offers sign-in with this battle as the
           * destination — so the player gets a way back into the game they were
           * in the middle of, rather than a sentence they cannot act on.
           */
          console.info({ event: 'battle_command_signed_out' })
          setProblem(null)
          void queryClient.invalidateQueries({ queryKey: meQuery().queryKey })
          void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
        } else if (network) {
          setProblem('Check your connection and try again.')
        } else {
          if (!isRosterNotUsable(error) && !(error instanceof OfflineRefusal))
            posthog.captureException(error, { operation: 'battle_command' })
          setProblem(errorMessage(error))
        }
      }
    }
  } finally {
    draining.current = false
    setPending(false)
    unshown?.current.clear()
  }
}

/** The battle after the taps still waiting on the service, on top of its newer screen (`replayedBattle`). */
function replayTaps(token: string, taps: readonly Tap[], confirmed: BattleScreen) {
  const waiting = taps.filter(({ item }) => !item.settled)
  if (!waiting.length) return null
  return replayedBattle(
    token,
    confirmed.view.seq,
    // Only a command worked out on this device is ever a tap shown ahead, never a list the service has yet to price.
    waiting.map(({ item, rules }) => ({ command: item.command as Command, rules, sentAt: item.sentAt, resent: Boolean(item.holds) })),
  )
}

/**
 * Notes that `shown`, the cache's own copy of `battle`'s screen, is worked out here from `taps`. A refetch that catches up
 * with it, as with another device's write, has the ones still waiting replayed on top as it lands, so they never leave
 * the screen. `since` stays the sequence the first of them was made at, so a failed one still drops those made after it.
 */
function project(
  { token, projection }: { token: string; projection: RefObject<Projection | null> },
  battle: Prediction,
  shown: object,
  taps: Tap[],
  confirmed: unknown,
  since: number,
) {
  markPrediction(shown, since, (screen) => {
    const newer = screen as BattleScreen
    const replayed = newer.kind === 'battle' && replayTaps(token, taps, newer)
    if (!replayed) return undefined
    const next = replaceEqualDeep(shown, replayed.screen) as object
    project({ token, projection }, replayed, next, taps, newer, since)
    return next
  })
  projection.current = { battle, shown, taps, confirmed }
}

/**
 * Shows `item`'s result from the history on this device, on top of any result already shown ahead of the service. One
 * settled meanwhile shows nothing: its turn can come after the service has answered it, as while the rules are still
 * being read, and the screen then already holds it, or never will.
 */
export async function showPrediction(
  { token, queryClient, projection }: { token: string; queryClient: QueryClient; projection: RefObject<Projection | null> },
  item: Pressed & { command: Command },
) {
  const settled = () => Boolean(item.settled)
  if (settled()) return false
  const key = battleQuery(token).queryKey
  const held = queryClient.getQueryData(key)
  if (held?.kind !== 'battle') return false
  const base = projection.current?.shown === held ? projection.current.battle : await savedBattleAt(token, held.view.seq)
  const battle = base && (await predictedBattle(base, item.command))
  // The service answered meanwhile, so its screen stays.
  if (!battle || settled() || queryClient.getQueryData(key) !== held) return false
  const confirmed = isPrediction(held) ? projection.current?.confirmed : held
  const behind = projection.current?.shown === held ? projection.current.taps.filter((tap) => !tap.item.settled) : []
  const since = confirmedSeq(held)
  retirePrediction(held)
  // The cache keeps its own copy of what it is given.
  const shown = queryClient.setQueryData(key, battle.screen)!
  project({ token, projection }, battle, shown, [...behind, { item, rules: battle.rules }], confirmed, since)
  return true
}

/** The latest click, which tells a new tap from another command sent by the same press. */
let lastClick: Event | undefined
if (typeof window !== 'undefined') {
  window.addEventListener('click', (event) => (lastClick = event), { capture: true })
  // Queued commands live only in this page, so closing or reloading it before they send drops them.
  window.addEventListener('beforeunload', (event) => {
    if (!battleCommandsPending()) return
    event.preventDefault()
    // oxlint-disable-next-line typescript/no-deprecated -- Chrome before 119, inside the build target, asks only when this is set.
    event.returnValue = true
  })
}

/** How long a press's result may take to work out on this device before the controls say that it is on its way. */
const WORKING_MS = 400

/** How long the controls stay disabled after a press's result shows, so the second tap of a double tap lands on nothing. */
export const DOUBLE_TAP_MS = 300

/**
 * Sends commands sequentially against the latest history this device has seen.
 *
 * Every response carries the authoritative screen. Refusals remain visible, setup
 * collisions redraw and ask again only for a choice the new screen doesn't show, and
 * live collisions ask the player to retry. The queue prevents one device's taps from
 * racing under the battle-wide `expectedSeq`.
 */
export function useCommand(token: string, seq: number) {
  const queryClient = useQueryClient()
  const [problem, setFailure] = useState<CommandProblem | null>(null)
  const setProblem = useCallback((text: string | null) => setFailure(text === null ? null : { text }), [])
  const [pending, setPending] = useState(false)
  const [settling, setSettling] = useState(false)
  /** The history this hook last saw, which runs ahead of props between renders. */
  const seen = useRef(seq)
  const queued = useRef<QueuedCommand[]>([])
  const draining = useRef(false)
  const projection = useRef<Projection | null>(null)
  /** Blocking commands whose result has not shown yet, during which a new tap is ignored. */
  const unshown = useRef(new Set<QueuedCommand>())
  const predicting = useRef(Promise.resolve())
  /** The click that queued `unshown`, since one press may send several commands. */
  const press = useRef<Event | undefined>(undefined)
  const settled = useRef<number>(undefined)
  /** Whether a press's result is slow to show, as while the rules are still being read, so the controls are disabled. */
  const [working, setWorking] = useState(false)
  const slow = useRef<number>(undefined)
  /** Whether the controls are disabled until the service answers, because the result could not show ahead of it. */
  const awaiting = useRef(false)

  useEffect(() => {
    seen.current = Math.max(seen.current, seq)
  }, [seq])

  useEffect(
    () => () => {
      window.clearTimeout(settled.current)
      window.clearTimeout(slow.current)
    },
    [],
  )

  const settle = useCallback(() => {
    // The next screen puts a control under the same finger, so a double tap would act twice.
    setSettling(true)
    setWorking(false)
    window.clearTimeout(slow.current)
    window.clearTimeout(settled.current)
    settled.current = window.setTimeout(() => setSettling(false), DOUBLE_TAP_MS)
  }, [])

  const drain = useCallback(() => {
    const answered = (value: boolean) => {
      // An answer that lands before a tap's prediction shows is what puts the next screen under the finger.
      if (!value && (awaiting.current || unshown.current.size)) settle()
      awaiting.current = value && awaiting.current
      setPending(value)
    }
    return drainCommands({ token, queryClient, seen, queued, draining, setPending: answered, setProblem, projection, unshown })
  }, [queryClient, setProblem, settle, token])

  const send: SendCommand = useCallback(
    (command, options) => {
      const held = options?.byHand ? queryClient.getQueryData(battleQuery(token).queryKey) : undefined
      if (held?.kind === 'battle' && !held.view.settings.manual) {
        setProblem(lostToDeal([command]))
        return options?.complete?.(false)
      }
      const blocking = !options?.background && options?.blocking !== false
      // The controls stay enabled until a result shows, so a second tap on them would act on a screen the first already
      // changed. It is refused where the player can see it: every control greys until the first tap's result shows.
      const event = lastClick
      if (blocking && unshown.current.size && event !== press.current) {
        setWorking(true)
        // The second tap of a double tap is no press of its own, so it isn't felt as one refused.
        if (!event || !press.current || event.timeStamp - press.current.timeStamp > DOUBLE_TAP_MS) requestNativeHaptic('warning')
        return options?.complete?.(false)
      }
      const item: QueuedCommand & { command: Command } = {
        command,
        basedOn: seq,
        background: options?.background,
        onlyAt: options?.onlyAt,
        complete: options?.complete,
        holds: options?.holds,
        failed: options?.failed,
        byHand: options?.byHand,
      }
      // A command queued behind one still waiting on its answer is saved on the device now, against the history that one
      // leaves, rather than only when its turn to send comes.
      if (draining.current) item.saved = saveWaitingPress(token, command, options?.onlyAt)
      queued.current.push(item)
      // Disabling the controls re-renders the screen before the command goes out, so they disable only when its result
      // cannot show ahead of the service.
      if (blocking) {
        unshown.current.add(item)
        press.current = event
        window.clearTimeout(slow.current)
        slow.current = window.setTimeout(() => setWorking(unshown.current.size > 0), WORKING_MS)
      }
      if (!options?.background)
        predicting.current = predicting.current
          .then(() => showPrediction({ token, queryClient, projection }, item))
          .catch(() => false)
          .then((shown) => {
            if (shown) options?.shown?.()
            if (!shown && !item.settled) {
              // Disabled controls take over from here; controls that ignore `pending` keep queueing their presses.
              if (!unshown.current.delete(item)) return
              awaiting.current = true
              setPending(true)
            } else if (unshown.current.delete(item) && !unshown.current.size) settle()
          })
      void drain()
    },
    [drain, queryClient, seq, setProblem, settle, token],
  )

  const attachRoster = useCallback(
    (command: RosterAttachment) =>
      new Promise<boolean>((complete) => {
        const item: QueuedCommand = { command, basedOn: seq, complete }
        // Saved behind a press still waiting on its answer, as `send` saves one, so the presses after it follow it.
        if (draining.current) item.saved = saveWaitingPress(token, command)
        queued.current.push(item)
        setProblem(null)
        setPending(true)
        void drain()
      }),
    [drain, seq, setProblem, token],
  )

  return { send, attachRoster, problem, pending: pending || settling || working }
}
