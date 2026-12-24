import { GuideHelp } from '../onboarding/GuideHelp'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { toast } from 'sonner'
import { type TouchEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { useHydrated } from '../../useClientValue'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { deleteBattle } from '../../functions'
import { deploymentFor } from '../../battleSummary'
import { battleQuery, deploymentsQuery, forgetBattle, gameReferencesQuery } from '../../queries'
import { missionCardsByKey, primaryCards, secondaryCards } from './missionDeck'
import { currentMissionId, sameMissionId } from '../../../core/legacyIds'
import {
  MISSION_ACTION_REMINDER_PREFIX,
  missionActionReminderStorageKey,
  missionActionReminders,
  missionActionRemindersEnabled as storedMissionActionRemindersEnabled,
} from '../../missionActionReminders'
import { appliesInMode, type MissionAward } from '../../missionText'
import { automaticAttemptsExhausted, claimAutomaticAttempt } from './automaticAttempts'
import type { CommandProblem, RosterAttachment, SendCommand } from './useCommand'
import { useScoringDrafts } from './scoringDrafts'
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
import { armyRulesRequest, useArmyRules, writtenStratagem } from './sideRules'
import { formatName, lostMissionCards, sideName, type Side, type SideMission, sides } from '../../sides'
import { asSecondary, battleSizeText } from '../../../core/battle'
import type { BattleClock } from '../../../core/battleClock'
import type { ReportEntry } from '../../../core/battleReport'
import type { BattleView, MissionChoiceView } from '../../../core/battleView'
import {
  phaseName,
  remindersDueAt,
  reminderTimingLabel,
  roundReminderMoment,
  type ReminderTiming,
  type RosterReminder,
} from '../../../core/reminders'
import { useWatchBattle } from './useWatchBattle'
import { BattleMenu } from './BattleMenu'
import { type MissedActionDraft, MissedActionDialog } from './MissedActionDialog'
import { ReminderDialog } from './ReminderDialog'
import { CpGainDialog, cpGainDismissalKey } from './CpGainDialog'
import { reminderSummarySource } from './reminderSummaries'
import type { WhenDrawn } from '../../../contracts/missions'
import { DrawDialog, type DrawSelection } from './DrawDialog'
import { MissionSelectionDialog } from './MissionSelectionDialog'
import { isOptionalSelection } from '../../../core/missionSelections'
import { DiscardSecondaryDialog } from './DiscardSecondaryDialog'
import type { ReferenceCard, StratagemText } from './MissionCards'
import { Scoreboard } from './Scoreboard'
import { RoundSummary, useRoundSummary } from './RoundSummary'
import { turnPrompt } from '../../scoring'
import { dueForAdvance, dueFromTheirTurn, ScoringDialog } from './ScoringDialog'
import { savedAnswers, type ScoringAnswers, type SheetCard, sheetAnswers } from './sheetCards'
import { BattleCombatDialog, type BattleCombatSelection } from '../simulator/BattleCombatDialog'
import { SidePanel } from './SidePanel'
import { TurnControl } from './TurnControl'
import { StratagemDialog } from './StratagemDialog'
import { primaryUnapplied, TwistName } from './MissionTwist'
import { reportPlayers } from './Report'
import { BattleEvents, FILL } from './BattleEvents'
import { SideDot } from './PlayerName'
import { BattleMinimizeContext } from './BattlePromptDialog'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT, storedOnboardingFocus, type OnboardingFocus } from '../onboarding/onboarding'
import { Fact } from '../../components/Fact'
import { BattlefieldFact } from './BattlefieldFact'
import { BattleNote } from './BattleNote'
import { HAND_SCORING_FOR_NOW, MANUAL_TRACKING_LIMITS } from './manualTracking'
import { MapCard } from './MapCard'
import { errorMessage } from '../../queryClient'
import { EmptySide } from './setup/ArmySetup'
import { NotSetUpLine, SetupChecklist, StillToSetUp } from './setup/Checklist'
import { QuickStartPractice, useQuickStartPractice } from './setup/QuickStartPractice'
import { RecordPrep } from './setup/Prep'
import { SetupDialogs } from './setup/SetupDialogs'
import { StartBattle } from './setup/StartBattle'
import { BattleSetupProvider, useBattleSetup } from './setup/useBattleSetup'
import { mayQuickStartPractice } from '../../../core/newBattle'

type Props = {
  view: BattleView
  clock: BattleClock
  /** Each side's own mission, derived from both armies' dispositions, so it is the same on both devices. */
  missions: { side: number; mission: SideMission | null }[]
  send: SendCommand
  /** Brings an army in, before the first turn or while the battle is scored by hand; absent for a battle the service does not hold. */
  attachRoster?: (command: RosterAttachment) => Promise<boolean>
  pending: boolean
  problem: CommandProblem | null
  /**
   * The sample battle's record, for a battle the service does not hold. Its presence also takes away what only a stored
   * battle has: deleting it and its stream overlay.
   */
  sampleReport?: readonly ReportEntry[]
}

/** The dialogs that bring an army in, whose choosers show what the service refused. */
const SAID_IN_DIALOG = /^(choose-roster|faction-only-army)$/
const EMPTY_KEYS: ReadonlySet<string> = new Set()
/** Pinned under a phone's thumb, and an ordinary box at the head of the middle column from `lg`. */
const TURN_BAR =
  'fixed right-0 bottom-0 left-(--app-chrome-left) z-40 mb-0 border-t border-edge bg-sunken/98 px-4 pt-2.5 pb-2 backdrop-blur lg:relative lg:inset-auto lg:z-auto lg:mb-3 lg:overflow-hidden lg:rounded-xl lg:border lg:bg-panel lg:p-3 lg:shadow-part lg:backdrop-filter-none'
const EMPTY_REMINDERS: readonly RosterReminder[] = []

type ReminderPrompt = {
  reminders: RosterReminder[]
  moment: string
  confirmLabel: string
  context: ReminderDismissalContext
  advanceAfterDismissal?: boolean
}

/** Each queued prompt with only the reminders `keep` passes, dropping prompts left with none. */
function keepReminders(prompts: readonly ReminderPrompt[], keep: (reminder: RosterReminder, prompt: ReminderPrompt) => boolean) {
  return prompts.flatMap((prompt) => {
    const reminders = prompt.reminders.filter((reminder) => keep(reminder, prompt))
    return reminders.length ? [{ ...prompt, reminders }] : []
  })
}

/** Queued prompts keep only reminders still on the roster; mission action reminders come from the cards, not the roster. */
function withRosterReminders(prompts: readonly ReminderPrompt[], rosterReminders: readonly RosterReminder[]) {
  const available = new Set(rosterReminders.map((reminder) => reminder.key))
  return keepReminders(prompts, (reminder) => reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX) || available.has(reminder.key))
}

/** The moment of the turn a reminder belongs to. */
const momentOf = (view: Pick<BattleView, 'round' | 'activePlayerId' | 'phase'>): ReminderDismissalContext => ({
  round: view.round,
  activePlayerId: view.activePlayerId,
  phase: view.phase,
})

const sameMoment = (left: ReminderDismissalContext, right: ReminderDismissalContext) =>
  left.round === right.round && left.activePlayerId === right.activePlayerId && left.phase === right.phase

/** Narrow screens cannot hold three columns, so they hold one at a time. */
const VIEWS = ['yours', 'battle', 'theirs'] as const
type Focus = (typeof VIEWS)[number]

/**
 * The live battle, laid out as the table is: a side, the battle, the other side.
 *
 * Both formats use this one arrangement. A 2v1 does not add a third column — the
 * allied pair is one side, because the rules make it one: they share the turn, the
 * command points, the cards and the score, and only the armies are separate.
 */
export function Tracker({ view, clock, missions, send, attachRoster, pending: sending, problem, sampleReport }: Props) {
  const quickStart = useQuickStartPractice(view.token)
  // The server sets the whole table up meanwhile, so this device holds its own writes until it has.
  const pending = sending || quickStart.isPending
  const [focus, setFocus] = useState<Focus>('yours')
  useEffect(() => {
    if (view.status !== 'setup') advanceOnboarding('battle', 'battle-setup-begin', 'battle-live-score')
  }, [view.status])
  useEffect(() => {
    const reveal = (next: OnboardingFocus | undefined) => {
      if (next?.step === 'battle-live-side') setFocus('yours')
      if (next?.step === 'battle-live-options' || next?.step === 'battle-live-report') setFocus('battle')
    }
    reveal(storedOnboardingFocus(view.viewerId ?? ''))
    const changed = (event: Event) => reveal((event as CustomEvent<OnboardingFocus | undefined>).detail)
    window.addEventListener(ONBOARDING_FOCUS_EVENT, changed)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, changed)
  }, [view.viewerId])
  const [combatSelection, setCombatSelection] = useState<BattleCombatSelection | null>(null)
  const [missedDraft, setMissedDraft] = useState<MissedActionDraft | null>(null)
  const [noteFocusRequest, setNoteFocusRequest] = useState<number | null>(null)
  const [reminderPrompts, setReminderPrompts] = useState<ReminderPrompt[]>([])
  // Dismissals and preferences live in browser storage, so reminders wait for the browser's first render.
  const dismissalsReady = useHydrated()
  const [promptMinimized, setPromptMinimized] = useState(false)
  const [skippedChoices, setSkippedChoices] = useState<ReadonlySet<string>>(new Set())
  const minimizedDialogs = useRef<string[]>([])
  const registerMinimized = useCallback((id: string, minimized: boolean) => {
    const current = minimizedDialogs.current
    if (minimized && !current.includes(id)) current.push(id)
    if (!minimized) minimizedDialogs.current = current.filter((candidate) => candidate !== id)
    setPromptMinimized(minimizedDialogs.current.length > 0)
    return minimizedDialogs.current.indexOf(id)
  }, [])
  const sendAction: SendCommand = useCallback(
    (command, options) => {
      if (promptMinimized) options?.complete?.(false)
      else send(command, options)
    },
    [promptMinimized, send],
  )
  // Answers in progress survive a dialog closing, leaving the battle and a lost connection, and show on the other phones.
  const scoringDrafts = useScoringDrafts(view)
  const [drawDrafts, setDrawDrafts] = useState<ReadonlyMap<string, DrawSelection>>(new Map())
  const [discardDrafts, setDiscardDrafts] = useState<ReadonlyMap<string, string[]>>(new Map())
  // Refetches that change nothing keep their object identity through the query
  // cache's structural sharing, so these memos hold between commands too.
  const table = useMemo(() => sides(view, missions), [view, missions])
  const setup = useBattleSetup({ view, table, send, pending })
  const { settingUp } = setup
  const yours = table.find((side) => side.isViewer)
  const active = table.find((side) => side.isActive)
  const viewer = view.players.find((player) => player.isViewer)
  const viewerArmy = table.flatMap((side) => side.armies).find((army) => army.playerId === viewer?.id)
  const viewerReminders = viewer?.roster?.remindersEnabled === false ? EMPTY_REMINDERS : (viewer?.roster?.reminders ?? EMPTY_REMINDERS)
  // Another battle starts with no prompts, and a reminder taken off the roster leaves the queued ones.
  const [promptsFor, setPromptsFor] = useState({ battle: view.token, reminders: viewerReminders })
  if (promptsFor.battle !== view.token || promptsFor.reminders !== viewerReminders) {
    setPromptsFor({ battle: view.token, reminders: viewerReminders })
    setReminderPrompts((current) => (promptsFor.battle === view.token ? withRosterReminders(current, viewerReminders) : []))
  }
  const reminderTurn: ReminderTiming['turn'] | null =
    viewer && active ? (viewer.side === active.index ? 'your-turn' : 'opponent-turn') : null
  const reminderContext = useMemo(
    () => ({ round: view.round, activePlayerId: view.activePlayerId, phase: view.phase }),
    [view.activePlayerId, view.phase, view.round],
  )
  // A mission action reminds at the start of the phase its pack starts it in, so any phase can hold one.
  const actionReminderWindow = !view.advanceRequested
  const keepCurrentActionReminders = useCallback(
    (prompts: readonly ReminderPrompt[]) =>
      keepReminders(
        prompts,
        (reminder, prompt) =>
          !reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX) || (actionReminderWindow && sameMoment(prompt.context, reminderContext)),
      ),
    [reminderContext, actionReminderWindow],
  )
  const currentReminderPrompts = useMemo(() => keepCurrentActionReminders(reminderPrompts), [reminderPrompts, keepCurrentActionReminders])
  const reminderPrompt = currentReminderPrompts[0] ?? null
  const dismissalStorageKey = reminderDismissalStorageKey(view.token)
  const actionReminderStorageKey = missionActionReminderStorageKey(view.token)
  const storedDismissals = useStoredValue(dismissalStorageKey)
  const dismissedReminders = useMemo(() => parseReminderDismissals(storedDismissals), [storedDismissals])
  const actionRemindersEnabled = storedMissionActionRemindersEnabled(useStoredValue(actionReminderStorageKey))
  const updateActionReminders = (enabled: boolean) => {
    writeStoredValue(actionReminderStorageKey, enabled ? 'on' : 'off')
    if (!enabled)
      setReminderPrompts((current) => keepReminders(current, (reminder) => !reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX)))
  }
  const reminderDismissed = (reminderKey: string, context: ReminderDismissalContext) =>
    reminderDismissalKeys(reminderKey, context).some((key) => dismissedReminders.has(key))
  const rememberReminder = (reminderKey: string, scope: ReminderDismissalScope, context: ReminderDismissalContext) => {
    // Read back from storage, so several dismissals in one handler all keep.
    const dismissed = parseReminderDismissals(readStoredValue(dismissalStorageKey)).add(reminderDismissalKey(reminderKey, scope, context))
    writeStoredValue(dismissalStorageKey, serializeReminderDismissals(dismissed))
    setReminderPrompts((current) =>
      keepReminders(
        current,
        (candidate, prompt) => !reminderDismissalKeys(candidate.key, prompt.context).some((key) => dismissed.has(key)),
      ),
    )
  }
  const remindersAt = (moments: readonly ReminderTiming[], context: ReminderDismissalContext) =>
    remindersDueAt(viewerReminders, moments, context.round).filter((reminder) => !reminderDismissed(reminder.key, context))
  const enqueueReminderPrompt = (prompt: ReminderPrompt) => {
    setReminderPrompts((current) => {
      const duplicate = current.some((queued) => queued.moment === prompt.moment && sameMoment(queued.context, prompt.context))
      return duplicate ? current : [...current, prompt]
    })
  }
  const ruleRequests = useMemo(
    () =>
      table.flatMap((side) =>
        side.armies.flatMap((army) => {
          const request = armyRulesRequest(army.roster)
          return request.catalogueId ? [{ side: side.index, roster: army.roster, ...request }] : []
        }),
      ),
    [table],
  )
  const ruleResults = useArmyRules(ruleRequests.map((request) => request.roster))
  const { data: deployments } = useQuery(deploymentsQuery())
  const referencesQuery = useQuery(gameReferencesQuery())
  const references = referencesQuery.data
  // What a card pays is read out of the references, not out of a side's own rules,
  // so "do we know what the cards say yet" has to watch this query too. An instance
  // with nothing synced answers null and is not waiting on anything; a request still
  // in flight or one that failed is, and neither may be read as a card that pays nothing.
  const deckUnknown = referencesQuery.isPending || referencesQuery.isError
  const deployment = deploymentFor(view.deploymentId, deployments)
  const missionPack = references?.packs.find((entry) => entry.id === view.settings.missionPackId)
  const twist = missionPack?.twists.find((entry) => sameMissionId(entry.id, view.settings.twistId))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => deleteBattle({ data: { token: view.token } }),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: battleQuery(view.token).queryKey })
      forgetBattle(queryClient, view.token)
      await navigate({ to: '/battles' })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
  // A toast, because the tap that failed may be anywhere on the page; the next command that lands clears it. Each failure
  // gets its own, since one reused while it is leaving the screen would leave with it.
  // A dialog that sent the command says so itself, beside the choice it refused.
  const saidInDialog = useRouterState({ select: (state) => SAID_IN_DIALOG.test(state.location.hash) })
  const readInDialog = useRef<CommandProblem | null>(null)
  useEffect(() => {
    // Once its dialog has said it, closing the dialog doesn't say it again.
    if (saidInDialog) readInDialog.current = problem
    if (!problem || problem === readInDialog.current) return
    const shown = toast.error(problem.text)
    return () => void toast.dismiss(shown)
  }, [problem, saidInDialog])
  const rulesFor = useCallback(
    (side: Side) => ruleResults.flatMap((result, index) => (ruleRequests[index]?.side === side.index && result.data ? [result.data] : [])),
    [ruleResults, ruleRequests],
  )
  // The cards are the instance's, not a side's: one deck, read the same way for both.
  const primaryDeck = useMemo(() => primaryCards(references), [references])
  const secondaryDeck = useMemo(() => secondaryCards(references), [references])
  const cardsByKey = useMemo(() => missionCardsByKey(references), [references])
  const awardsFor = (key: string, mode?: string): MissionAward[] =>
    (cardsByKey.get(key)?.awards ?? []).filter((award) => appliesInMode(award, mode))
  const referenceFor = useCallback((key: string): ReferenceCard | undefined => cardsByKey.get(currentMissionId(key)), [cardsByKey])
  useWatchBattle(view, clock, missions, referenceFor, currentReminderPrompts)
  const actionReminderPhase = actionRemindersEnabled && actionReminderWindow && active?.isViewer
  const activeMissionActionReminders =
    actionReminderPhase && active
      ? missionActionReminders(active, referenceFor, view.round, view.phase).filter(
          (reminder) => !reminderDismissed(reminder.key, reminderContext),
        )
      : EMPTY_REMINDERS
  const writtenFor = useCallback(
    (side: Side, key: string): StratagemText | undefined => {
      for (const [at, result] of ruleResults.entries()) {
        const request = ruleRequests[at]
        if (request?.side !== side.index || !result.data) continue
        const written = writtenStratagem([result.data], key)
        if (written) return { ...written, catalogueId: request.catalogueId }
      }
      return undefined
    },
    [ruleResults, ruleRequests],
  )
  const whenDrawnFor = (key: string): WhenDrawn | undefined =>
    secondaryDeck.find((card) => sameMissionId(card.key, key))?.whenDrawn ?? undefined
  const coreKeysBySide = useMemo(
    () =>
      new Map(table.map((side) => [side.index, new Set(rulesFor(side).flatMap((rules) => rules.core.map((stratagem) => stratagem.key)))])),
    [table, rulesFor],
  )
  const attemptedPrepRepairs = useRef(new Map<string, number>())
  // Only a battle that has dealt its missions can lose them: before that `RecordPrep` records them, or the table asks for them.
  const repairSide = view.status === 'playing' && !view.settings.manual ? table.find(lostMissionCards) : undefined
  const repairPrimary = repairSide?.primaryCard ?? primaryDeck.find((card) => card.key === repairSide?.mission?.id) ?? null
  useEffect(() => {
    if (pending || promptMinimized || !references || !secondaryDeck.length || !repairSide || !repairPrimary) return
    const key = `${view.seq}:${repairSide.captain.id}`
    if (!claimAutomaticAttempt(attemptedPrepRepairs.current, key)) return
    send({
      kind: 'set-prep',
      playerId: repairSide.captain.id,
      stratagems: repairSide.stratagems,
      secondaries: repairSide.secondaryMode === 'fixed' ? repairSide.secondaries.map(asSecondary) : [],
      secondaryDeck: secondaryDeck.map(asSecondary),
      primary: repairPrimary,
      secondaryMode: repairSide.secondaryMode,
    })
  }, [pending, promptMinimized, references, repairPrimary, repairSide, secondaryDeck, send, view.seq])
  // Before the first turn a side nobody sits on is a card of its own, with the ways to fill it.
  const vacant = settingUp ? [0, 1].filter((index) => !table.some((side) => side.index === index)) : []
  // A battle under way whose second seat is still empty draws one side, not a gap where the other goes.
  const oneSided = table.length + vacant.length < 2
  // A side's own mission can state a lower ceiling than its pack's, and the
  // two sides need not be playing the same mission, so this is asked of each side.
  const guidesBySide = useMemo(
    () =>
      new Map(
        table.map((side) => [
          side.index,
          {
            primary: side.mission?.gameCap ?? view.guides.primary,
            secondary: side.mission?.secondaryGameCap ?? view.guides.secondary,
          },
        ]),
      ),
    [table, view.guides.primary, view.guides.secondary],
  )
  const guidesFor = (side: Side) => guidesBySide.get(side.index) ?? view.guides
  /** Which panel a narrow screen is showing, in the order the columns sit on a wide one. */
  // A referee has no side of their own, so the first side's panel stands where a player's own would.
  const home = yours ?? table[0]
  const shown = (side: Side) => (side === home ? 'yours' : 'theirs')
  const theirs = table.find((side) => side !== home)
  /** What a tab's side, or the battle itself, still lacks once it runs. */
  const missingOn = (side: number | undefined) => setup.items.filter((item) => !item.done && item.side === side).length
  const swipe = useSwipe((step) => {
    if (settingUp) return
    const views = oneSided ? VIEWS.slice(0, 2) : VIEWS
    const next = views[views.indexOf(focus) + step]
    if (next) setFocus(next)
  })
  // The side whose tab is open spends from the bar, so one phone running both sides reaches either.
  const spender = (focus === 'theirs' ? theirs : home) ?? table[0]
  const settlementRound = view.settlementRound
  const turnKey = `${view.round}-${view.activePlayerId ?? ''}`
  const turnDraftKey = JSON.stringify([view.token, turnKey])
  const needsDraw =
    active?.secondaryMode === 'tactical' &&
    view.phase === 'command' &&
    active.secondariesDrawnThisTurn.length < active.secondaryDrawTarget &&
    active.remainingSecondaries.length > 0
  const needsDrawAcknowledgement =
    active?.secondaryMode === 'tactical' && view.phase === 'command' && active.secondariesToReview.length > 0 && !view.drawAcknowledged
  const choiceKey = (choice: MissionChoiceView) => JSON.stringify([choice.playerId, choice.cardKey, choice.occurrence, choice.kind])
  const recordedChoice = (choice: MissionChoiceView) =>
    view.players
      .find((player) => player.id === choice.playerId)
      ?.missionSelections?.some(
        (saved) => saved.cardKey === choice.cardKey && saved.occurrence === choice.occurrence && saved.selection.kind === choice.kind,
      )
  // Offered once as its moment arrives; a skipped or recorded choice stays on its card, where a Beacon can be moved.
  const missionChoice = view.missionChoices?.find(
    (choice) => !isOptionalSelection(choice.kind) && !recordedChoice(choice) && choice.canChoose && !skippedChoices.has(choiceKey(choice)),
  )
  const missedMoments = view.missedMoments ?? []
  const recordMissedStratagem = useCallback(
    (side: Side, stratagemKey: string) => setMissedDraft({ sideIndex: side.index, stratagemKey }),
    [],
  )

  // Only what the card itself says pays out at this moment, so the ask arrives with the phase that ends.
  const due = active ? dueForAdvance(view, active, awardsFor) : []
  const activeScoringMoment = view.phase === 'end' ? 'end of turn' : `end of ${view.phase} phase`
  const scoringDraft = (side: Side, round: number, moment: string, cards: readonly SheetCard[]) => {
    const id = JSON.stringify([view.token, side.captain.id, round, moment])
    const signature = JSON.stringify(cards.map((card) => [card.key, card.awards]))
    return {
      key: `${id}:${signature}`,
      answers: sheetAnswers(cards, scoringDrafts.answers(side.captain.id)),
      onAnswersChange: (answers: ScoringAnswers) => scoringDrafts.save(side.captain.id, savedAnswers(cards, answers)),
    }
  }
  const activeNeedsReferences = needsCardReferences(active)
  const waitingForActionReferences =
    actionReminderPhase &&
    referencesQuery.isPending &&
    (active?.primaryCard || active?.secondaries.some((card) => card.status === 'active'))
  const blockReason =
    settlementRound !== null
      ? 'Finish the previous turn’s scoring first.'
      : needsDraw
        ? 'Draw the active side’s secondary missions first.'
        : needsDrawAcknowledgement
          ? 'Review the active side’s new secondary missions first.'
          : (activeNeedsReferences && deckUnknown) || waitingForActionReferences
            ? 'Loading the active side’s mission cards…'
            : activeMissionActionReminders.length
              ? 'Dismiss your mission action reminders to continue.'
              : null
  const advanceBlocked = Boolean(blockReason)
  const discardable = active ? discardableSecondaries(active) : []
  const advanceNow = () => {
    if (promptMinimized || advanceBlocked || !active) return
    // Undoing an advance leaves its request and reviewed scoring standing, so the next press only advances.
    if (!view.advanceRequested && (due.length || (view.phase === 'end' && discardable.length))) {
      send({ kind: 'request-advance', playerId: active.captain.id })
      return
    }
    send({ kind: 'advance', playerId: active.captain.id })
  }
  const advance = () => {
    if (promptMinimized) return
    if (advanceBlocked || !active || !reminderTurn || view.phase === 'end') {
      advanceNow()
      return
    }
    const moment: ReminderTiming = { moment: 'phase-end', phase: view.phase, turn: reminderTurn }
    const context = momentOf(view)
    const reminders = remindersAt([moment], context)
    if (!reminders.length) {
      advanceNow()
      return
    }
    enqueueReminderPrompt({
      reminders,
      moment: reminderTimingLabel(moment),
      confirmLabel: view.phase === 'fight' ? 'Continue to end of turn' : 'End the phase',
      context,
      advanceAfterDismissal: true,
    })
  }
  const settlementSide = table.find((side) => side.captain.id === view.settlementPlayerId)
  const settlementRuleResults = ruleResults.filter((_, index) => ruleRequests[index]?.side === settlementSide?.index)
  const settlementNeedsReferences = needsCardReferences(settlementSide)
  const settlementRulesPending = settlementNeedsReferences && (settlementRuleResults.some((result) => result.isPending) || deckUnknown)
  const firstSide = view.players.find((player) => player.id === view.firstPlayerId)?.side
  const owedCards =
    settlementRound !== null && settlementSide
      ? dueFromTheirTurn(
          settlementRound,
          view.rounds,
          settlementSide,
          awardsFor,
          heldKeys(settlementSide),
          view.endOfBattle,
          settlementRound > 1 || settlementSide.index === firstSide,
        )
      : []
  const activeScoringDraft = active ? scoringDraft(active, view.round, activeScoringMoment, due) : null
  const owedScoringDraft = settlementSide
    ? scoringDraft(settlementSide, settlementRound ?? view.round, 'end of their turn', owedCards)
    : null
  const attemptedEmptySettlements = useRef(new Map<string, number>())
  const emptySettlementKey = `${view.seq}:${settlementRound ?? ''}:${view.settlementPlayerId ?? ''}`
  const emptySettlementReady = settlementRound !== null && !settlementRulesPending && owedCards.length === 0
  // Set once the last automatic attempt comes back unrecorded, so the retry offer follows a real failure.
  const [exhaustedSettlement, setExhaustedSettlement] = useState<string | null>(null)
  const emptySettlementRetryNeeded = emptySettlementReady && exhaustedSettlement === emptySettlementKey
  useEffect(() => {
    if (
      !emptySettlementReady ||
      pending ||
      promptMinimized ||
      !claimAutomaticAttempt(attemptedEmptySettlements.current, emptySettlementKey)
    )
      return
    // Either device may settle an empty turn, so this one's attempt holds only while the screen it was worked out from does.
    send(
      { kind: 'settle-opponent-turn' },
      {
        background: true,
        onlyAt: view.seq,
        complete: (appended) => {
          if (!appended && automaticAttemptsExhausted(attemptedEmptySettlements.current, emptySettlementKey))
            setExhaustedSettlement(emptySettlementKey)
        },
      },
    )
  }, [emptySettlementKey, emptySettlementReady, pending, promptMinimized, send, view.seq])
  const prompt = settlementRound !== null ? (owedCards.length ? 'owed' : null) : turnPrompt(0, needsDraw || needsDrawAcknowledgement)

  // The reminders due as a moment of the turn begins: a round boundary's where it has any, otherwise the phase's.
  const startPrompt = (moment: ReminderDismissalContext & Pick<SeenMoment, 'turn'>, actionReminders: readonly RosterReminder[]) => {
    const context = momentOf(moment)
    const activeSide = view.players.find((player) => player.id === moment.activePlayerId)?.side
    const roundMoment =
      firstSide === undefined || activeSide === undefined ? null : roundReminderMoment(moment.phase, activeSide, firstSide)
    const roundReminders = roundMoment ? remindersAt([roundMoment], context) : []
    if (roundMoment && roundReminders.length)
      return { reminders: roundReminders, moment: reminderTimingLabel(roundMoment), confirmLabel: 'Dismiss', context }
    const moments: ReminderTiming[] =
      moment.phase === 'end'
        ? [{ moment: 'turn-end', phase: null, turn: moment.turn }]
        : [
            { moment: 'phase-start', phase: moment.phase, turn: moment.turn },
            ...(moment.phase === 'command' ? ([{ moment: 'turn-start', phase: null, turn: moment.turn }] as const) : []),
          ]
    const reminders = [...remindersAt(moments, context), ...actionReminders]
    if (!reminders.length) return null
    return {
      reminders,
      moment:
        moment.phase === 'command'
          ? `${moment.turn === 'your-turn' ? 'Your' : "Opponent's"} turn · Command phase`
          : reminderTimingLabel(moments[0]!),
      confirmLabel: 'Dismiss',
      context,
    }
  }

  // Moments the battle passed through queue their reminders ahead of the current one's, in the order they happened.
  // The moment this device last showed is kept in storage, so moments passed while the battle is closed still alert.
  const currentMoment: SeenMoment | null =
    reminderTurn && active && firstSide !== undefined
      ? { ...momentOf(view), turn: reminderTurn, order: (view.round - 1) * 2 + (active.index === firstSide ? 0 : 1) }
      : null
  const [seenMoment, setSeenMoment] = useState<{ battle: string; moment: SeenMoment } | null>(null)
  if (dismissalsReady && currentMoment) {
    const previous =
      seenMoment?.battle === view.token ? seenMoment.moment : parseSeenMoment(readStoredValue(reminderMomentStorageKey(view.token)))
    if (seenMoment?.battle !== view.token || !previous || !sameSeenMoment(previous, currentMoment)) {
      setSeenMoment({ battle: view.token, moment: currentMoment })
      if (previous && !sameSeenMoment(previous, currentMoment)) setReminderPrompts(keepCurrentActionReminders)
      for (const passed of previous ? passedMoments(previous, currentMoment) : []) {
        const started = previous && sameSeenMoment(passed, previous) ? null : startPrompt(passed, EMPTY_REMINDERS)
        if (started) enqueueReminderPrompt(started)
        if (passed.phase === 'end') continue
        const moment: ReminderTiming = { moment: 'phase-end', phase: passed.phase, turn: passed.turn }
        const context = momentOf(passed)
        const reminders = remindersAt([moment], context)
        if (reminders.length) enqueueReminderPrompt({ reminders, moment: reminderTimingLabel(moment), confirmLabel: 'Dismiss', context })
      }
    }
  }
  useEffect(() => {
    if (seenMoment) writeStoredValue(reminderMomentStorageKey(seenMoment.battle), JSON.stringify(seenMoment.moment))
  }, [seenMoment])

  useEffect(() => {
    if (!dismissalsReady) return
    const pruned = pruneReminderDismissals(parseReminderDismissals(readStoredValue(dismissalStorageKey)), reminderContext)
    writeStoredValue(dismissalStorageKey, serializeReminderDismissals(pruned))
  }, [dismissalStorageKey, dismissalsReady, reminderContext])

  // The reminders due at this moment of the turn join the queue once no prompt is showing; each is dismissed when shown.
  const momentPrompt = reminderTurn ? startPrompt({ ...reminderContext, turn: reminderTurn }, activeMissionActionReminders) : null
  const momentSignature = momentPrompt && JSON.stringify([momentPrompt.context, momentPrompt.reminders.map((reminder) => reminder.key)])
  // Forgotten once a moment has nothing due, so undoing back into an alerted moment alerts again.
  const [queuedMoment, setQueuedMoment] = useState<string | null>(null)
  if (!momentPrompt && queuedMoment !== null) setQueuedMoment(null)
  if (dismissalsReady && !reminderPrompt && momentPrompt && momentSignature !== queuedMoment) {
    setQueuedMoment(momentSignature)
    enqueueReminderPrompt(momentPrompt)
  }

  // The round just finished is summed up before the table is asked anything more.
  const roundSummary = useRoundSummary(view)
  const summaryOpen = Boolean(roundSummary.mark)
  // Alerts of moments already passed, such as the end of the opponent's Fight phase, can matter before the turn is
  // passed, so they show ahead of the prompts that follow them. Scoring in the turn also waits for this moment's alerts;
  // the previous turn's scoring, asked as a turn begins, and the new turn's draw and choices don't.
  const reminderReady = Boolean(reminderPrompt && !summaryOpen && !combatSelection && !(missedDraft && missedMoments.length))
  const earlierReminder = Boolean(reminderReady && reminderPrompt && !sameMoment(reminderPrompt.context, reminderContext))
  const reminderBeforeScoring = earlierReminder || (reminderReady && settlementRound === null)
  const activeScoringOpen = Boolean(
    !summaryOpen &&
    !reminderBeforeScoring &&
    settlementRound === null &&
    !needsDraw &&
    !needsDrawAcknowledgement &&
    view.advanceRequested &&
    !view.scoringAcknowledged &&
    due.length &&
    active &&
    activeScoringDraft,
  )
  const owedScoringOpen = Boolean(!summaryOpen && !reminderBeforeScoring && prompt === 'owed' && settlementSide && owedScoringDraft)
  const discardOpen = Boolean(
    !summaryOpen &&
    !reminderBeforeScoring &&
    settlementRound === null &&
    view.advanceRequested &&
    (view.scoringAcknowledged || !due.length) &&
    view.phase === 'end' &&
    discardable.length &&
    active,
  )
  const drawOpen = Boolean(!summaryOpen && !earlierReminder && prompt === 'draw' && active)
  const missionChoiceOpen = Boolean(!summaryOpen && !earlierReminder && !prompt && missionChoice)
  // Reminders wait behind whatever the player already has open, so a decision in progress is never covered.
  const reminderShown =
    reminderPrompt &&
    !combatSelection &&
    !(missedDraft && missedMoments.length) &&
    !activeScoringOpen &&
    !owedScoringOpen &&
    !discardOpen &&
    !drawOpen &&
    !missionChoiceOpen &&
    !summaryOpen
      ? reminderPrompt
      : null
  // An ability's CP is asked about only once every other prompt and reminder has closed, for a side the viewer plays, the
  // side in its turn first, and its first gain not skipped. Skips are kept with the reminders' dismissals, so a reload
  // doesn't ask again.
  const undismissedCpGain = (side: Side) =>
    side.dueCpGains.find((gain) => !reminderDismissed(cpGainDismissalKey(side.index, gain.ability), reminderContext))
  const cpGainSide =
    dismissalsReady &&
    !reminderPrompt &&
    !combatSelection &&
    !(missedDraft && missedMoments.length) &&
    !activeScoringOpen &&
    !owedScoringOpen &&
    !discardOpen &&
    !drawOpen &&
    !missionChoiceOpen &&
    !summaryOpen
      ? table
          .filter((side) => side.played && side.canGainCp && undismissedCpGain(side))
          .toSorted((left, right) => Number(right.isActive) - Number(left.isActive))[0]
      : undefined
  const cpGainDue = cpGainSide && undismissedCpGain(cpGainSide)

  return (
    <BattleSetupProvider value={setup.active ? setup : null}>
      <BattleMinimizeContext.Provider value={registerMinimized}>
        {/* Its phone gutter is named, so the side panels' rules can run out over it to the screen's edges. */}
        <main data-battle-tracker className="w-full space-y-3 px-3 pb-32 [--gutter:--spacing(3)] lg:pb-8">
          {combatSelection ? <BattleCombatDialog view={view} selection={combatSelection} onClose={() => setCombatSelection(null)} /> : null}
          {missedDraft && missedMoments.length ? (
            <MissedActionDialog
              moments={missedMoments}
              table={table}
              draft={missedDraft}
              send={send}
              pending={pending}
              onClose={() => setMissedDraft(null)}
            />
          ) : null}
          <div data-battle-sticky-header className="sticky top-(--app-header) z-20 space-y-2 bg-void/95 pb-2 backdrop-blur lg:contents">
            <Scoreboard view={view} clock={clock} sides={table} onboarding="battle-live-score" />

            {/* Nobody across the table yet means neither a tab nor a column for them. */}
            {/* Before the first turn a phone shows one list to work down, so the tabs arrive with it. */}
            <Tabs
              value={focus}
              onValueChange={(value) => setFocus(value as Focus)}
              className={`battle-focus-tabs lg:hidden ${settingUp ? 'hidden' : ''}`}
            >
              <TabsList className={`grid w-full ${oneSided ? 'grid-cols-2' : 'grid-cols-3'}`}>
                <TabsTrigger value="yours">
                  {home ? <SideDot side={home.index} /> : null}
                  {yours || !home ? 'Your side' : <span className="truncate">{sideName(home)}</span>}
                  <MissingCount count={missingOn(home?.index)} />
                </TabsTrigger>
                <TabsTrigger value="battle">
                  Battle
                  <MissingCount count={missingOn(undefined)} />
                </TabsTrigger>
                {oneSided ? null : (
                  <TabsTrigger value="theirs">
                    {theirs ? <SideDot side={theirs.index} /> : null}
                    {yours || !theirs ? 'Opponent' : <span className="truncate">{sideName(theirs)}</span>}
                    <MissingCount count={missingOn(theirs?.index)} />
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          </div>
          {focus === 'battle' ? null : <NotSetUpLine setup={setup} onOpen={() => setFocus('battle')} />}

          <div
            {...swipe}
            className={`mx-auto grid items-start gap-3 ${
              oneSided
                ? 'max-w-5xl lg:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)]'
                : 'max-w-7xl lg:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)_minmax(0,1fr)]'
            }`}
          >
            {/* The centre column comes first, so a slow connection streams the phase bar before both armies; `lg` places every column itself. */}
            {/* Only its battle section lays out below `lg`, where the phase bar is pinned, so the column itself takes no row. */}
            {/* As tall as the longer side, whose length its log fills. */}
            <div className="min-w-0 space-y-3 max-lg:contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:self-stretch">
              {/*
               * One instance, moved by CSS rather than rendered twice: ending a phase is the
               * most-pressed control in the game, so on a phone it sits under the thumb all
               * game instead of behind the tab that holds the rest of the battle.
               */}
              {settingUp ? (
                <StartBattle setup={setup} className={TURN_BAR} />
              ) : (
                <TurnControl
                  view={view}
                  clock={clock}
                  send={sendAction}
                  pending={pending || promptMinimized}
                  onAdvance={advance}
                  before={
                    spender && !view.settings.manual && view.status === 'playing' ? (
                      <StratagemDialog
                        view={view}
                        sides={table}
                        side={spender}
                        coreKeys={(side) => coreKeysBySide.get(side.index) ?? EMPTY_KEYS}
                        pending={pending || promptMinimized}
                        send={sendAction}
                        writtenFor={writtenFor}
                        onRecordMissed={missedMoments.length ? recordMissedStratagem : undefined}
                      />
                    ) : null
                  }
                  blockReason={promptMinimized ? 'Finish the open prompt to continue.' : blockReason}
                  /*
                   * `mb-0` because the column spaces its children with a bottom margin, and
                   * a margin on a fixed box sits between it and the edge it is pinned to.
                   * At `lg` it is an ordinary box in the column again and takes the gap back.
                   */
                  className={TURN_BAR}
                />
              )}

              <section className={`space-y-5 ${FILL} ${focus === 'battle' || settingUp ? '' : 'max-lg:hidden'}`}>
                {settingUp ? (
                  <>
                    {view.referee ? <Referee view={view} /> : null}
                    <SetupChecklist setup={setup} />
                    {quickStart.isPending || mayQuickStartPractice(view) ? <QuickStartPractice start={quickStart} /> : null}
                  </>
                ) : (
                  <StillToSetUp setup={setup} />
                )}
                <div className="space-y-3">
                  <div className={`flex items-center gap-2 ${settingUp ? 'justify-end' : 'justify-between'}`}>
                    {/* The checklist above says all of this until the first turn, so only the menu stays. */}
                    {settingUp ? null : <h2 className="text-base font-semibold text-bone">Battle details</h2>}
                    <BattleMenu
                      begun={!settingUp}
                      canDelete={!sampleReport && view.creatorId === view.viewerId}
                      pending={pending || promptMinimized || remove.isPending}
                      actionRemindersEnabled={actionRemindersEnabled}
                      timerPaused={clock.paused}
                      token={sampleReport ? null : view.token}
                      onTimerPausedChange={(paused) => sendAction({ kind: paused ? 'pause-clock' : 'resume-clock' })}
                      players={view.players}
                      onActionRemindersChange={view.settings.manual ? undefined : updateActionReminders}
                      onRecordMissed={missedMoments.length ? () => setMissedDraft({}) : undefined}
                      onConcede={(playerId) => sendAction({ kind: 'end-battle', reason: 'conceded', concededBy: playerId })}
                      onFinishEarly={() => sendAction({ kind: 'end-battle', reason: 'finished-early' })}
                      onDelete={() => {
                        if (!promptMinimized) remove.mutate()
                      }}
                    />
                  </div>
                  <div className="space-y-3">
                    <MapCard view={view} />
                    {settingUp ? null : (
                      <div className="flex items-start gap-2">
                        <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2 text-xs">
                          {view.settings.manual ? null : <Fact label="Mission" value={home?.mission?.name ?? 'Matched play'} />}
                          <Fact label="Mission pack" value={setup.packName} />
                          {view.settings.manual && !deployment ? null : <BattlefieldFact view={view} deployment={deployment} objectives />}
                          {view.settings.manual && !view.attackerId ? null : (
                            <Fact
                              label="Attacker"
                              value={view.players.find((player) => player.id === view.attackerId)?.name ?? 'Not chosen'}
                            />
                          )}
                          <Fact label="Battle size" value={battleSizeText(view) ?? 'Not set'} />
                          <Fact label="Format" value={formatName(table)} />
                          {view.referee ? <Fact label="Referee" value={view.refereeing ? 'You' : view.referee.name} /> : null}
                          {/*
                           * A twist changes one rule for the whole battle, so it is not enough to
                           * name it: the sentence it changes has to be readable from the table
                           * without leaving the game to go and find the pack.
                           */}
                          {twist ? (
                            <div className="min-w-0">
                              <dt className="text-xs text-dim">Twist</dt>
                              <dd>
                                <TwistName twist={twist} />
                                {primaryUnapplied(twist, view.settings.twistPrimaries === true) ? (
                                  <p className="text-xs text-discarded">Not applied: score the primary this twist gives you.</p>
                                ) : null}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                        <GuideHelp task="battle" step="battle-live-score">
                          Playing guide
                        </GuideHelp>
                      </div>
                    )}
                    {view.settings.manual && !settingUp ? (
                      <p className="text-xs text-dim">
                        {setup.byHand && setup.standing.missionPack === 'in' ? HAND_SCORING_FOR_NOW : MANUAL_TRACKING_LIMITS}
                      </p>
                    ) : null}
                  </div>
                </div>
                {settingUp ? null : (
                  <div data-onboarding="battle-live-report" className={FILL}>
                    <BattleEvents
                      fill
                      token={view.token}
                      entries={sampleReport}
                      players={reportPlayers(view.players)}
                      sides={table}
                      clock={clock}
                      onWriteNote={() => setNoteFocusRequest((request) => (request ?? 0) + 1)}
                      note={
                        noteFocusRequest !== null ? (
                          <BattleNote
                            focusRequest={noteFocusRequest}
                            onClose={() => setNoteFocusRequest(null)}
                            pending={pending || promptMinimized}
                            send={sendAction}
                          />
                        ) : null
                      }
                    />
                  </div>
                )}

                {emptySettlementRetryNeeded ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pending || promptMinimized}
                    onClick={() => sendAction({ kind: 'settle-opponent-turn' })}
                  >
                    Retry finishing the previous turn
                  </Button>
                ) : null}
              </section>
            </div>

            {table.map((side) => (
              <SidePanel
                key={side.index}
                view={view}
                side={side}
                onSimulate={setCombatSelection}
                coreKeys={coreKeysBySide.get(side.index) ?? EMPTY_KEYS}
                pending={pending || promptMinimized}
                blocked={promptMinimized}
                send={sendAction}
                referenceFor={referenceFor}
                writtenFor={writtenFor}
                guides={guidesFor(side)}
                onRecordMissed={missedMoments.length ? recordMissedStratagem : undefined}
                className={`${focus === shown(side) && !settingUp ? '' : 'hidden lg:block'} ${side.index === 0 ? 'lg:col-start-1' : 'lg:col-start-3'} lg:row-start-1`}
              />
            ))}
            {vacant.map((side) => (
              <EmptySide
                key={side}
                setup={setup}
                side={side}
                className={`max-lg:hidden ${side ? 'lg:col-start-3' : 'lg:col-start-1'} lg:row-start-1`}
              />
            ))}
          </div>

          {activeScoringOpen && active && activeScoringDraft ? (
            <ScoringDialog
              key={activeScoringDraft.key}
              answers={activeScoringDraft.answers}
              onAnswersChange={activeScoringDraft.onAnswersChange}
              side={active}
              due={due}
              moment={activeScoringMoment}
              confirmLabel={view.phase === 'end' ? 'Pass the turn' : 'End the phase'}
              pending={pending}
              send={send}
              referenceFor={referenceFor}
              round={view.round}
              undo={view}
              onCancel={() => send({ kind: 'cancel-advance', playerId: active.captain.id })}
              onDone={(completedSecondaryKeys, scored) => {
                const unresolved = discardableSecondaries(active).filter((key) => !completedSecondaryKeys.includes(key))
                if (!scored) send({ kind: 'acknowledge-scoring', playerId: active.captain.id })
                if (view.phase !== 'end' || !unresolved.length) send({ kind: 'advance', playerId: active.captain.id })
              }}
            />
          ) : null}

          {owedScoringOpen && settlementSide && owedScoringDraft ? (
            <ScoringDialog
              key={owedScoringDraft.key}
              answers={owedScoringDraft.answers}
              onAnswersChange={owedScoringDraft.onAnswersChange}
              side={settlementSide}
              due={owedCards}
              moment={view.endOfBattle ? 'end of battle' : 'end of their turn'}
              confirmLabel={view.endOfBattle ? 'Finish battle' : 'Take the turn'}
              pending={pending}
              send={send}
              referenceFor={referenceFor}
              round={settlementRound ?? view.round}
              undo={view}
              onDone={() => send({ kind: 'settle-opponent-turn' })}
            />
          ) : null}

          {discardOpen && active ? (
            <DiscardSecondaryDialog
              side={active}
              keys={discardable}
              initialSelection={
                discardDrafts.get(turnDraftKey) ?? active.secondaries.filter((card) => card.beaconLost).map((card) => card.key)
              }
              onSelectionChange={(selected) => setDiscardDrafts((current) => new Map(current).set(turnDraftKey, selected))}
              pending={pending}
              send={send}
              undo={view}
              onDone={() => {
                send({ kind: 'advance', playerId: active.captain.id })
              }}
            />
          ) : null}

          {drawOpen && active ? (
            <DrawDialog
              key={turnKey}
              side={active}
              initialSelection={drawDrafts.get(turnDraftKey)}
              onSelectionChange={(selection) => setDrawDrafts((current) => new Map(current).set(turnDraftKey, selection))}
              round={view.round}
              undo={view}
              pending={pending}
              send={send}
              referenceFor={referenceFor}
              whenDrawnFor={whenDrawnFor}
              onDone={() => send({ kind: 'acknowledge-draw', playerId: active.captain.id })}
            />
          ) : null}

          {missionChoiceOpen && missionChoice ? (
            <MissionSelectionDialog
              key={choiceKey(missionChoice)}
              view={view}
              choice={missionChoice}
              pending={pending}
              send={send}
              reference={referenceFor(missionChoice.cardKey)}
              onClose={() => setSkippedChoices((current) => new Set(current).add(choiceKey(missionChoice)))}
            />
          ) : null}

          <RoundSummary mark={roundSummary.mark} view={view} sides={table} onClose={roundSummary.close} />

          {reminderShown ? (
            <ReminderDialog
              reminders={reminderShown.reminders}
              moment={reminderShown.moment}
              confirmLabel={reminderShown.confirmLabel}
              summarySource={(reminder) => reminderSummarySource(reminder, viewer?.roster?.built)}
              choiceUses={
                viewerArmy && {
                  army: viewerArmy,
                  token: view.token,
                  battle: view,
                  // An alert left open from an earlier round would record this round's use.
                  actionable: view.status === 'playing' && reminderShown.context.round === view.round,
                  pending,
                  send,
                }
              }
              onDismiss={(reminders, scope) => {
                const last = reminders.length === reminderShown.reminders.length
                for (const reminder of reminders) rememberReminder(reminder.key, scope, reminderShown.context)
                if (last && reminderShown.advanceAfterDismissal && sameMoment(reminderShown.context, momentOf(view))) advanceNow()
              }}
              onDone={() => {
                for (const reminder of reminderShown.reminders) rememberReminder(reminder.key, 'phase', reminderShown.context)
                if (reminderShown.advanceAfterDismissal && sameMoment(reminderShown.context, momentOf(view))) advanceNow()
              }}
            />
          ) : null}

          {cpGainSide && cpGainDue ? (
            <CpGainDialog
              key={`${cpGainSide.index}:${cpGainDue.ability}`}
              side={cpGainSide}
              due={cpGainDue}
              moment={`Round ${view.round} · ${phaseName(view.phase)} phase`}
              // Playing more than one side, the player is told which side a gain goes to, as both may hold the same ability.
              sideName={table.filter((side) => side.played).length > 1 ? sideName(cpGainSide) : undefined}
              pending={pending}
              send={send}
              onSkip={(scope) => rememberReminder(cpGainDismissalKey(cpGainSide.index, cpGainDue.ability), scope, reminderContext)}
            />
          ) : null}
          {attachRoster && setup.active ? (
            <SetupDialogs setup={setup} attachRoster={attachRoster} problem={problem?.text ?? null} onSimulate={setCombatSelection} />
          ) : null}
          {settingUp ? table.map((side) => <RecordPrep key={side.index} setup={setup} side={side} />) : null}
        </main>
      </BattleMinimizeContext.Provider>
    </BattleSetupProvider>
  )
}

/** Who referees the battle, for the players and for the referee themselves. */
function Referee({ view }: { view: BattleView }) {
  return (
    <p className="text-sm text-dim">
      {view.refereeing ? (
        'You’re refereeing: choose each army’s list and run any side from here. The players can join in from their phones.'
      ) : (
        <>
          Refereed by{' '}
          <Link to="/users/$userId" params={{ userId: view.referee!.id }} className="text-bone hover:underline">
            {view.referee!.name}
          </Link>
        </>
      )}
    </p>
  )
}

/** How much a phone's tab still lacks. */
function MissingCount({ count }: { count: number }) {
  return count ? (
    <span className="grid size-4.5 shrink-0 place-items-center rounded-full border border-parchment text-3xs font-semibold text-bone">
      {count}
      <span className="sr-only"> still to set up</span>
    </span>
  ) : null
}

const needsCardReferences = (side: Side | undefined) =>
  Boolean(
    (side?.primaryCard && side.primaryCard.awards === undefined) ||
    side?.secondaries.some((card) => card.status === 'active' && card.awards === undefined),
  )

/** The cards the end-of-turn discard prompt offers: none once discarding can't gain CP, unless a lost beacon forces one out. */
const discardableSecondaries = (side: Side) => {
  if (side.secondaryMode !== 'tactical') return []
  const active = side.secondaries.filter((card) => card.status === 'active')
  return side.canGainCp || active.some((card) => card.beaconLost) ? active.map((card) => card.key) : []
}

/** The cards a side was holding, as keys, so a later hand can be told from this one. */
const heldKeys = (side: Side | undefined) => (side?.secondaries ?? []).filter((card) => card.status === 'active').map((card) => card.key)

/**
 * A sideways swipe across the panels steps between the tabs, which sit at the top of a phone, out of the thumb's reach.
 * A swipe that starts in something that scrolls sideways is left to it, and so is one in a dialog: React passes a
 * portal's touches up through its owners, though the dialog is drawn elsewhere.
 */
function useSwipe(onStep: (step: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0]
      const target = event.target as Element
      start.current =
        touch &&
        event.touches.length === 1 &&
        event.currentTarget.contains(target) &&
        !target.closest('[data-swipe-ignore], input, textarea, [role="slider"]') &&
        !scrollsSideways(target)
          ? { x: touch.clientX, y: touch.clientY }
          : null
    },
    onTouchEnd: (event: TouchEvent) => {
      const from = start.current
      const touch = event.changedTouches[0]
      start.current = null
      if (!from || !touch) return
      const [dx, dy] = [touch.clientX - from.x, touch.clientY - from.y]
      if (Math.abs(dx) >= 64 && Math.abs(dx) > 2 * Math.abs(dy)) onStep(dx < 0 ? 1 : -1)
    },
  }
}

function scrollsSideways(target: Element | null) {
  for (let node = target; node && node !== document.body; node = node.parentElement)
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  return false
}
