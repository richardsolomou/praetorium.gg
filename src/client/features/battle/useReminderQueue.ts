import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BattleView } from '../../../core/battleView'
import { remindersDueAt, reminderTimingLabel, roundReminderMoment, type ReminderTiming, type RosterReminder } from '../../../core/reminders'
import {
  MISSION_ACTION_REMINDER_PREFIX,
  missionActionReminderStorageKey,
  missionActionReminders,
  missionActionRemindersEnabled as storedMissionActionRemindersEnabled,
} from '../../missionActionReminders'
import type { Side } from '../../sides'
import { readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { useHydrated } from '../../useClientValue'
import type { ReferenceCard } from './MissionCards'
import {
  parseReminderDismissals,
  pruneReminderDismissals,
  reminderDismissalKey,
  reminderDismissalKeys,
  reminderDismissalStorageKey,
  serializeReminderDismissals,
  type ReminderDismissalContext,
  type ReminderDismissalScope,
} from './reminderDismissals'
import { parseSeenMoment, passedMoments, reminderMomentStorageKey, sameSeenMoment, type SeenMoment } from './reminderMoments'

const NO_REMINDERS: readonly RosterReminder[] = []

type ReminderPrompt = {
  reminders: RosterReminder[]
  moment: string
  confirmLabel: string
  context: ReminderDismissalContext
  advanceAfterDismissal?: boolean
}

const isActionReminder = (reminder: RosterReminder) => reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX)

function keepReminders(prompts: readonly ReminderPrompt[], keep: (reminder: RosterReminder, prompt: ReminderPrompt) => boolean) {
  return prompts.flatMap((prompt) => {
    const reminders = prompt.reminders.filter((reminder) => keep(reminder, prompt))
    return reminders.length ? [{ ...prompt, reminders }] : []
  })
}

/** Queued prompts keep only reminders still on the roster; mission action reminders come from the cards, not the roster. */
function withRosterReminders(prompts: readonly ReminderPrompt[], rosterReminders: readonly RosterReminder[]) {
  const available = new Set(rosterReminders.map((reminder) => reminder.key))
  return keepReminders(prompts, (reminder) => isActionReminder(reminder) || available.has(reminder.key))
}

const contextOf = ({ round, activePlayerId, phase }: ReminderDismissalContext): ReminderDismissalContext => ({
  round,
  activePlayerId,
  phase,
})

const sameContext = (left: ReminderDismissalContext, right: ReminderDismissalContext) =>
  left.round === right.round && left.activePlayerId === right.activePlayerId && left.phase === right.phase

/** The viewer's reminders as the battle's moments pass, queued until each is dismissed on this device. */
export function useReminderQueue(view: BattleView, active: Side | undefined, referenceFor: (key: string) => ReferenceCard | undefined) {
  const [prompts, setPrompts] = useState<ReminderPrompt[]>([])
  // Dismissals and preferences live in browser storage, so reminders wait for the browser's first render.
  const ready = useHydrated()
  const viewer = view.players.find((player) => player.isViewer)
  const rosterReminders = viewer?.roster?.remindersEnabled === false ? NO_REMINDERS : (viewer?.roster?.reminders ?? NO_REMINDERS)
  // Another battle starts with no prompts, and a reminder taken off the roster leaves the queued ones.
  const [promptsFor, setPromptsFor] = useState({ battle: view.token, reminders: rosterReminders })
  if (promptsFor.battle !== view.token || promptsFor.reminders !== rosterReminders) {
    setPromptsFor({ battle: view.token, reminders: rosterReminders })
    setPrompts((queued) => (promptsFor.battle === view.token ? withRosterReminders(queued, rosterReminders) : []))
  }
  const turn: ReminderTiming['turn'] | null = viewer && active ? (viewer.side === active.index ? 'your-turn' : 'opponent-turn') : null
  const context = useMemo(
    () => ({ round: view.round, activePlayerId: view.activePlayerId, phase: view.phase }),
    [view.activePlayerId, view.phase, view.round],
  )
  // A mission action reminds at the start of the phase its pack starts it in, so any phase can hold one.
  const actionWindow = !view.advanceRequested
  const keepCurrentActions = useCallback(
    (queued: readonly ReminderPrompt[]) =>
      keepReminders(queued, (reminder, each) => !isActionReminder(reminder) || (actionWindow && sameContext(each.context, context))),
    [context, actionWindow],
  )
  const current = useMemo(() => keepCurrentActions(prompts), [prompts, keepCurrentActions])
  const prompt = current[0] ?? null
  const dismissalKey = reminderDismissalStorageKey(view.token)
  const storedDismissals = useStoredValue(dismissalKey)
  const dismissals = useMemo(() => parseReminderDismissals(storedDismissals), [storedDismissals])
  const isDismissed = (key: string, at: ReminderDismissalContext) =>
    reminderDismissalKeys(key, at).some((candidate) => dismissals.has(candidate))
  const dismiss = (key: string, scope: ReminderDismissalScope, at: ReminderDismissalContext) => {
    // Read back from storage, so several dismissals in one handler all keep.
    const next = parseReminderDismissals(readStoredValue(dismissalKey)).add(reminderDismissalKey(key, scope, at))
    writeStoredValue(dismissalKey, serializeReminderDismissals(next))
    setPrompts((queued) =>
      keepReminders(
        queued,
        (reminder, { context: shownAt }) => !reminderDismissalKeys(reminder.key, shownAt).some((each) => next.has(each)),
      ),
    )
  }
  const actionsKey = missionActionReminderStorageKey(view.token)
  const actionsEnabled = storedMissionActionRemindersEnabled(useStoredValue(actionsKey))
  const setActionsEnabled = (enabled: boolean) => {
    writeStoredValue(actionsKey, enabled ? 'on' : 'off')
    if (!enabled) setPrompts((queued) => keepReminders(queued, (reminder) => !isActionReminder(reminder)))
  }
  const actionsDue = actionsEnabled && actionWindow && Boolean(active?.isViewer)
  const actionReminders =
    actionsDue && active
      ? missionActionReminders(active, referenceFor, view.round, view.phase).filter((reminder) => !isDismissed(reminder.key, context))
      : NO_REMINDERS

  const remindersAt = (moments: readonly ReminderTiming[], at: ReminderDismissalContext) =>
    remindersDueAt(rosterReminders, moments, at.round).filter((reminder) => !isDismissed(reminder.key, at))
  const enqueue = (next: ReminderPrompt) =>
    setPrompts((queued) =>
      queued.some((each) => each.moment === next.moment && sameContext(each.context, next.context)) ? queued : [...queued, next],
    )
  const enqueuePhaseEnd = (
    at: ReminderDismissalContext & Pick<SeenMoment, 'turn'>,
    confirm: Pick<ReminderPrompt, 'confirmLabel' | 'advanceAfterDismissal'>,
  ) => {
    if (at.phase === 'end') return false
    const moment: ReminderTiming = { moment: 'phase-end', phase: at.phase, turn: at.turn }
    const reminders = remindersAt([moment], at)
    if (reminders.length) enqueue({ reminders, moment: reminderTimingLabel(moment), context: contextOf(at), ...confirm })
    return reminders.length > 0
  }
  const firstSide = view.players.find((player) => player.id === view.firstPlayerId)?.side
  const startPrompt = (
    moment: ReminderDismissalContext & Pick<SeenMoment, 'turn'>,
    extra: readonly RosterReminder[],
  ): ReminderPrompt | null => {
    const at = contextOf(moment)
    const activeSide = view.players.find((player) => player.id === moment.activePlayerId)?.side
    const roundMoment =
      firstSide === undefined || activeSide === undefined ? null : roundReminderMoment(moment.phase, activeSide, firstSide)
    const roundReminders = roundMoment ? remindersAt([roundMoment], at) : []
    if (roundMoment && roundReminders.length)
      return { reminders: roundReminders, moment: reminderTimingLabel(roundMoment), confirmLabel: 'Dismiss', context: at }
    const moments: ReminderTiming[] =
      moment.phase === 'end'
        ? [{ moment: 'turn-end', phase: null, turn: moment.turn }]
        : [
            { moment: 'phase-start', phase: moment.phase, turn: moment.turn },
            ...(moment.phase === 'command' ? ([{ moment: 'turn-start', phase: null, turn: moment.turn }] as const) : []),
          ]
    const reminders = [...remindersAt(moments, at), ...extra]
    if (!reminders.length) return null
    return {
      reminders,
      moment:
        moment.phase === 'command'
          ? `${moment.turn === 'your-turn' ? 'Your' : "Opponent's"} turn · Command phase`
          : reminderTimingLabel(moments[0]!),
      confirmLabel: 'Dismiss',
      context: at,
    }
  }

  // The moment this device last showed is kept in storage, so moments passed while the battle is closed
  // still alert, ahead of the current one's.
  const now: SeenMoment | null =
    turn && active && firstSide !== undefined
      ? { ...context, turn, order: (view.round - 1) * 2 + (active.index === firstSide ? 0 : 1) }
      : null
  const [seen, setSeen] = useState<{ battle: string; moment: SeenMoment } | null>(null)
  if (ready && now) {
    const previous = seen?.battle === view.token ? seen.moment : parseSeenMoment(readStoredValue(reminderMomentStorageKey(view.token)))
    if (seen?.battle !== view.token || !previous || !sameSeenMoment(previous, now)) {
      setSeen({ battle: view.token, moment: now })
      if (previous && !sameSeenMoment(previous, now)) setPrompts(keepCurrentActions)
      for (const passed of previous ? passedMoments(previous, now) : []) {
        const started = previous && sameSeenMoment(passed, previous) ? null : startPrompt(passed, NO_REMINDERS)
        if (started) enqueue(started)
        enqueuePhaseEnd(passed, { confirmLabel: 'Dismiss' })
      }
    }
  }
  useEffect(() => {
    if (seen) writeStoredValue(reminderMomentStorageKey(seen.battle), JSON.stringify(seen.moment))
  }, [seen])

  useEffect(() => {
    if (!ready) return
    const pruned = pruneReminderDismissals(parseReminderDismissals(readStoredValue(dismissalKey)), context)
    writeStoredValue(dismissalKey, serializeReminderDismissals(pruned))
  }, [dismissalKey, ready, context])

  const dueNow = turn ? startPrompt({ ...context, turn }, actionReminders) : null
  const dueKey = dueNow && JSON.stringify([dueNow.context, dueNow.reminders.map((reminder) => reminder.key)])
  // Forgotten once a moment has nothing due, so undoing back into an alerted moment alerts again.
  const [queuedKey, setQueuedKey] = useState<string | null>(null)
  if (!dueNow && queuedKey !== null) setQueuedKey(null)
  if (ready && !prompt && dueNow && dueKey !== queuedKey) {
    setQueuedKey(dueKey)
    enqueue(dueNow)
  }

  return {
    ready,
    prompts: current,
    prompt,
    context,
    /** Whether the prompt shown is about the moment the battle is in now. */
    promptIsNow: prompt !== null && sameContext(prompt.context, context),
    isDismissed,
    dismiss,
    actionsEnabled,
    setActionsEnabled,
    actionsDue,
    actionReminders,
    /** Queues the reminders due as this phase ends, which advance the battle once dismissed; false where none are. */
    remindBeforeAdvance: () =>
      turn !== null &&
      enqueuePhaseEnd(
        { ...context, turn },
        { confirmLabel: view.phase === 'fight' ? 'Continue to end of turn' : 'End the phase', advanceAfterDismissal: true },
      ),
  }
}
