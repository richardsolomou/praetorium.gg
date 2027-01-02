import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { toast } from 'sonner'
import { posthog } from 'posthog-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { deleteBattle } from '../../functions'
import { battleQuery, forgetBattle, gameReferencesQuery } from '../../queries'
import { missionCardsByKey, secondaryCards } from './missionDeck'
import { currentMissionId, sameMissionId } from '../../../core/legacyIds'
import { appliesInMode, type MissionAward } from '../../missionText'
import type { CommandProblem, RosterAttachment, SendCommand } from './useCommand'
import { useScoringDrafts } from './scoringDrafts'
import type { ReminderDismissalScope } from './reminderDismissals'
import { armyRulesRequest, useSideRules } from './sideRules'
import { type Army, sideName, type Side, type SideMission, sides } from '../../sides'
import type { UnitState } from '../../../core/battle'
import type { BattleClock } from '../../../core/battleClock'
import type { ReportEntry } from '../../../core/battleReport'
import { playsStratagem } from '../../../core/sideStratagems'
import type { ReservesMove } from '../../../core/battleStratagems'
import { stratagemReservePicker, unitsArriving, unitsFromReserves } from '../../../core/battleUnits'
import type { ReserveSelection } from '../../../core/battleReserveSelection'
import type { BattleView, MissionChoiceView } from '../../../core/battleView'
import { movesFromReserves, movesToReserves, phaseName, type RosterReminder } from '../../../core/reminders'
import { useWatchBattle } from './useWatchBattle'
import { BattleMenu } from './BattleMenu'
import { type MissedActionDraft, MissedActionDialog } from './MissedActionDialog'
import { ReminderDialog } from './ReminderDialog'
import { arrivalAdvice, stratagemMoveAdvice, UnitMovesDialog } from './UnitMovesDialog'
import { CpGainDialog, cpGainDismissalKey } from './CpGainDialog'
import { reminderSummarySource } from './reminderSummaries'
import type { WhenDrawn } from '../../../contracts/missions'
import { DrawDialog, type DrawSelection } from './DrawDialog'
import { MissionSelectionDialog } from './MissionSelectionDialog'
import { isOptionalSelection } from '../../../core/missionSelections'
import { DiscardSecondaryDialog } from './DiscardSecondaryDialog'
import type { ReferenceCard } from './MissionCards'
import { Scoreboard } from './Scoreboard'
import { RoundSummary, useRoundSummary } from './RoundSummary'
import { turnPrompt } from '../../scoring'
import { dueForAdvance, dueFromTheirTurn, ScoringDialog } from './ScoringDialog'
import { savedAnswers, type ScoringAnswers, type SheetCard, sheetAnswers } from './sheetCards'
import { BattleCombatDialog } from '../simulator/lazyBattleSimulator'
import { useCombatSelection } from '../simulator/useCombatSelection'
import { panelView, SidePanel } from './SidePanel'
import { useStableValue } from '../../useStableValue'
import { TurnControl } from './TurnControl'
import { StratagemDialog } from './StratagemDialog'
import { reportPlayers } from './Report'
import { BattleEvents, FILL } from './BattleEvents'
import { SideTabs } from './SideTabs'
import { BattleMinimizeContext } from './BattlePromptDialog'
import { BattleNote } from './BattleNote'
import { errorMessage } from '../../queryClient'
import { EmptySide } from './setup/ArmySetup'
import { NotSetUpLine, SetupChecklist, StillToSetUp } from './setup/Checklist'
import { QuickStartPractice, useQuickStartPractice } from './setup/QuickStartPractice'
import { RecordPrep } from './setup/Prep'
import { SetupDialogs } from './setup/SetupDialogs'
import { StartBattle } from './setup/StartBattle'
import { BattleSetupProvider, useBattleSetup } from './setup/useBattleSetup'
import { BattleFacts } from './BattleFacts'
import { useEmptySettlement, useMissionCardRepair } from './useAutomaticCommands'
import { useReminderQueue } from './useReminderQueue'
import { useSwipe, useTrackerFocus, VIEWS } from './useTrackerFocus'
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
   * For a battle the service does not hold; its presence also takes away what only a stored battle has:
   * deleting it and its stream overlay.
   */
  sampleReport?: readonly ReportEntry[]
}

/** The dialogs that bring an army in, whose choosers show what the service refused. */
const SAID_IN_DIALOG = /^(choose-roster|faction-only-army)$/
/** Pinned under a phone's thumb, and an ordinary box at the head of the middle column from `lg`. */
const TURN_BAR =
  'fixed right-0 bottom-0 left-(--app-chrome-left) z-40 mb-0 border-t border-edge bg-sunken/98 px-4 pt-2.5 pb-2 backdrop-blur lg:relative lg:inset-auto lg:z-auto lg:mb-3 lg:overflow-hidden lg:rounded-xl lg:border lg:bg-panel lg:p-3 lg:shadow-part lg:backdrop-filter-none'

/**
 * A 2v1 pair is one side, because the rules make it one: they share the turn, the command points, the
 * cards and the score, and only the armies are separate.
 */
export function Tracker({ view, clock, missions, send, attachRoster, pending: sending, problem, sampleReport }: Props) {
  const quickStart = useQuickStartPractice(view.token)
  // The server sets the whole table up meanwhile, so this device holds its own writes until it has.
  const pending = sending || quickStart.isPending
  const [focus, setFocus] = useTrackerFocus(view)
  const { combatSelection, simulate, keepSimulation, closeSimulator } = useCombatSelection()
  const [missedDraft, setMissedDraft] = useState<MissedActionDraft | null>(null)
  const [noteFocusRequest, setNoteFocusRequest] = useState<number | null>(null)
  const [promptMinimized, registerMinimized] = useMinimizedPrompts()
  const [movingUnits, setMovingUnits] = useState(false)
  const [skippedChoices, setSkippedChoices] = useState<ReadonlySet<string>>(new Set())
  const sendAction: SendCommand = useCallback(
    (command, options) => {
      // These picks can answer a reminder while it is put aside. They do not advance play.
      if (promptMinimized && !(command.kind === 'use-army-choice' && command.unitOptionId !== undefined)) options?.complete?.(false)
      else send(command, options)
    },
    [promptMinimized, send],
  )
  // Answers in progress survive a dialog closing, leaving the battle and a lost connection, and show on the other phones.
  const scoringDrafts = useScoringDrafts(view)
  const [drawDrafts, setDrawDrafts] = useState<ReadonlyMap<string, DrawSelection>>(new Map())
  const [discardDrafts, setDiscardDrafts] = useState<ReadonlyMap<string, string[]>>(new Map())
  // Refetches that change nothing keep their identity through the query cache's structural sharing, so
  // these memos hold between commands too.
  // Each side and the panels' view also hold while a command changes neither, so it redraws only the side it is about.
  const table = useStableValue(useMemo(() => sides(view, missions), [view, missions]))
  const panels = useStableValue(useMemo(() => panelView(view), [view]))
  const setup = useBattleSetup({ view, table, send, pending })
  const { settingUp } = setup
  const yours = table.find((side) => side.isViewer)
  const active = table.find((side) => side.isActive)
  const viewer = view.players.find((player) => player.isViewer)
  const viewerArmy = table.flatMap((side) => side.armies).find((army) => army.playerId === viewer?.id)
  const { writtenFor, coreKeysFor, pendingFor } = useSideRules(table)
  const referencesQuery = useQuery(gameReferencesQuery())
  const references = referencesQuery.data
  // Payouts are read from the references, and neither a request in flight nor one that failed may be read
  // as a card that pays nothing; an instance with nothing synced answers null and is not waiting on
  // anything.
  const deckUnknown = referencesQuery.isPending || referencesQuery.isError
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
  // A toast, because the tap that failed may be anywhere on the page; each failure gets its own, since one
  // reused while it is leaving the screen would leave with it.
  const saidInDialog = useRouterState({ select: (state) => SAID_IN_DIALOG.test(state.location.hash) })
  const readInDialog = useRef<CommandProblem | null>(null)
  useEffect(() => {
    if (saidInDialog) readInDialog.current = problem
    if (!problem || problem === readInDialog.current) return
    const shown = toast.error(problem.text)
    return () => void toast.dismiss(shown)
  }, [problem, saidInDialog])
  const cardsByKey = useMemo(() => missionCardsByKey(references), [references])
  const awardsFor = (key: string, mode?: string): MissionAward[] =>
    (cardsByKey.get(key)?.awards ?? []).filter((award) => appliesInMode(award, mode))
  const referenceFor = useCallback((key: string): ReferenceCard | undefined => cardsByKey.get(currentMissionId(key)), [cardsByKey])
  const reminders = useReminderQueue(view, active, referenceFor)
  useWatchBattle(view, clock, missions, referenceFor, reminders.prompts)
  const whenDrawnFor = (key: string): WhenDrawn | undefined =>
    secondaryCards(references).find((card) => sameMissionId(card.key, key))?.whenDrawn ?? undefined
  const held = pending || promptMinimized
  useMissionCardRepair(view, table, references, held, send)
  const vacant = settingUp ? [0, 1].filter((index) => !table.some((side) => side.index === index)) : []
  // A battle under way whose second seat is still empty draws one side, not a gap where the other goes.
  const oneSided = table.length + vacant.length < 2
  // A side's own mission can state a lower ceiling than its pack's, and the two sides need not be playing
  // the same mission.
  const guides = useStableValue(
    table.map(({ mission }) => ({
      primary: mission?.gameCap ?? view.guides.primary,
      secondary: mission?.secondaryGameCap ?? view.guides.secondary,
    })),
  )
  // A referee has no side of their own, so the first side's panel stands where a player's own would.
  const home = yours ?? table[0]
  const shown = (side: Side) => (side === home ? 'yours' : 'theirs')
  const theirs = table.find((side) => side !== home)
  const swipe = useSwipe((step) => {
    if (settingUp) return
    const views = oneSided ? VIEWS.slice(0, 2) : VIEWS
    const next = views[views.indexOf(focus) + step]
    if (next) setFocus(next)
  })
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
  const waitingForActionReferences =
    reminders.actionsDue &&
    referencesQuery.isPending &&
    (active?.primaryCard || active?.secondaries.some((card) => card.status === 'active'))
  const blockReason =
    settlementRound !== null
      ? 'Finish the previous turn’s scoring first.'
      : needsDraw
        ? 'Draw the active side’s secondary missions first.'
        : needsDrawAcknowledgement
          ? 'Review the active side’s new secondary missions first.'
          : (needsCardReferences(active) && deckUnknown) || waitingForActionReferences
            ? 'Loading the active side’s mission cards…'
            : reminders.actionReminders.length
              ? 'Dismiss your mission action reminders to continue.'
              : null
  const advanceBlocked = Boolean(blockReason)
  const discardable = active ? discardableSecondaries(active) : []
  const advanceNow = (options?: Parameters<SendCommand>[1]) => {
    if (promptMinimized || advanceBlocked || !active) return
    // Undoing an advance leaves its request and reviewed scoring standing, so the next press only advances.
    if (!view.advanceRequested && (due.length || (view.phase === 'end' && discardable.length))) {
      send({ kind: 'request-advance', playerId: active.captain.id }, options)
      return
    }
    send({ kind: 'advance', playerId: active.captain.id }, options)
  }
  const advance = () => {
    if (promptMinimized) return
    if (advanceBlocked || !active || view.phase === 'end' || !reminders.remindBeforeAdvance()) advanceNow()
  }
  const settlementSide = table.find((side) => side.captain.id === view.settlementPlayerId)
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
  const settlementRulesPending =
    settlementSide !== undefined && needsCardReferences(settlementSide) && (pendingFor(settlementSide) || deckUnknown)
  const emptySettlementRetryNeeded = useEmptySettlement(
    view,
    settlementRound !== null && !settlementRulesPending && owedCards.length === 0,
    held,
    send,
  )
  const prompt = settlementRound !== null ? (owedCards.length ? 'owed' : null) : turnPrompt(0, needsDraw || needsDrawAcknowledgement)

  const roundSummary = useRoundSummary(view)
  const summaryOpen = Boolean(roundSummary.mark)
  const recordingMissed = missedDraft !== null && missedMoments.length > 0
  const covered = summaryOpen || combatSelection !== null || recordingMissed
  // Alerts of moments already passed, such as the end of the opponent's Fight phase, can matter before the
  // turn is passed, so they and this turn's scoring come in order; the previous turn's scoring and the new
  // turn's draw and choices don't wait.
  const reminderReady = reminders.prompt !== null && !covered
  const earlierReminder = reminderReady && !reminders.promptIsNow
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
  const deciding = covered || activeScoringOpen || owedScoringOpen || discardOpen || drawOpen || missionChoiceOpen
  const reminderShown = deciding ? null : reminders.prompt
  const arrivalReminder = reminderShown?.reminders.find((reminder) =>
    movesFromReserves(reminder, reminderShown.timings, reminderShown.context.round),
  )
  const dismissReminders = (dismissed: readonly RosterReminder[], scope: ReminderDismissalScope, moved = 0) => {
    if (!reminderShown) return
    for (const reminder of dismissed) reminders.dismiss(reminder.key, scope, reminderShown.context)
    const last = dismissed.length === reminderShown.reminders.length
    if (last && reminderShown.advanceAfterDismissal && reminders.promptIsNow)
      // Only onto the history the moves left, so an opponent who ended the phase meanwhile never has the next one ended for them.
      advanceNow(moved ? { onlyAt: view.seq + moved } : undefined)
  }
  const asksForReserves = (reminder: RosterReminder) =>
    reminderShown !== null && movesToReserves(reminder, reminderShown.timings, reminderShown.context.round)
  const reservesAnswered = (answer: 'moved' | 'kept' | 'hidden', moved = 0) => {
    if (reminderShown?.reminders.some(asksForReserves)) posthog.capture('battle_reserves_prompt_answered', { answer, moved })
  }
  // Each unit is its own command, so each undoes on its own; one that doesn't land leaves the window asking about the rest.
  const moveUnits = (playerId: string, unitKeys: readonly string[], formation: 'strategic-reserves' | 'battlefield', moved: () => void) => {
    setMovingUnits(true)
    unitKeys.forEach((unitKey, at) =>
      sendAction(
        { kind: 'set-unit-formation', unitKey, formation, playerId },
        at < unitKeys.length - 1
          ? undefined
          : {
              complete: (appended) => {
                setMovingUnits(false)
                if (appended) moved()
              },
            },
      ),
    )
  }
  const moveToReserves = (unitKeys: readonly string[]) => {
    if (!viewer || !reminderShown) return
    moveUnits(viewer.id, unitKeys, 'strategic-reserves', () => {
      reservesAnswered('moved', unitKeys.length)
      dismissReminders(reminderShown.reminders, 'phase', unitKeys.length)
    })
  }
  // Asked only once every other prompt and reminder has closed, the side in its turn first; skips are kept
  // with the reminders' dismissals, so a reload doesn't ask again.
  const undismissedCpGain = (side: Side) =>
    side.dueCpGains.find((gain) => !reminders.isDismissed(cpGainDismissalKey(side.index, gain.ability), reminders.context))
  const cpGainSide =
    reminders.ready && !reminders.prompt && !deciding
      ? table
          .filter((side) => side.played && side.canGainCp && undismissedCpGain(side))
          .toSorted((left, right) => Number(right.isActive) - Number(left.isActive))[0]
      : undefined
  const cpGainDue = cpGainSide && undismissedCpGain(cpGainSide)
  // Asked after everything else, one army at a time: first about a Stratagem just used, then who arrives this turn.
  const moveAsk =
    reminders.ready && !reminders.prompt && !deciding && !cpGainDue && view.status === 'playing'
      ? unitMoveAsks(view, table, active).find(({ key }) => !reminders.isDismissed(key, reminders.context))
      : undefined
  const playedArmies = table.flatMap((side) => side.armies).filter((army) => army.played).length
  const unitMoveAnswered = ({ key, scope, stratagem, direction }: UnitMoveAsk, moved: number) => {
    posthog.capture('battle_unit_moves_prompt_answered', {
      direction,
      asked_by: stratagem ? 'stratagem' : 'movement_phase',
      answer: moved ? 'moved' : 'kept',
      moved,
    })
    reminders.dismiss(key, scope, reminders.context)
  }

  return (
    <BattleSetupProvider value={setup.active ? setup : null}>
      <BattleMinimizeContext.Provider value={registerMinimized}>
        <main data-battle-tracker className="w-full space-y-3 px-3 pb-32 [--gutter:--spacing(3)] lg:pb-8">
          {combatSelection ? (
            <BattleCombatDialog view={view} selection={combatSelection} onKeep={keepSimulation} onClose={closeSimulator} />
          ) : null}
          {missedDraft && recordingMissed ? (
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

            {settingUp ? null : (
              <SideTabs
                focus={focus}
                onFocus={setFocus}
                home={home}
                theirs={theirs}
                oneSided={oneSided}
                missingOn={(side) => setup.items.filter((item) => !item.done && item.side === side).length}
              />
            )}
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
            <div className="min-w-0 space-y-3 max-lg:contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:self-stretch">
              {/* One instance, moved by CSS rather than rendered twice: on a phone the most-pressed control
                  sits under the thumb whichever tab is open. */}
              {settingUp ? (
                <StartBattle setup={setup} className={TURN_BAR} />
              ) : (
                <TurnControl
                  view={view}
                  clock={clock}
                  send={sendAction}
                  pending={held}
                  onAdvance={advance}
                  before={
                    spender && !view.settings.manual && view.status === 'playing' ? (
                      <StratagemDialog
                        view={view}
                        sides={table}
                        side={spender}
                        coreKeys={coreKeysFor}
                        pending={held}
                        send={sendAction}
                        writtenFor={writtenFor}
                        onRecordMissed={missedMoments.length ? recordMissedStratagem : undefined}
                      />
                    ) : null
                  }
                  blockReason={promptMinimized ? 'Finish the open prompt to continue.' : blockReason}
                  /*
                   * `mb-0` because the column spaces its children with a bottom margin, which on a fixed
                   * box sits between it and the edge it is pinned to.
                   */
                  className={`${TURN_BAR}${promptMinimized ? ' max-lg:[@media(max-height:480px)]:hidden' : ''}`}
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
                    {settingUp ? null : <h2 className="text-base font-semibold text-bone">Battle details</h2>}
                    <BattleMenu
                      begun={!settingUp}
                      canDelete={!sampleReport && view.creatorId === view.viewerId}
                      pending={held || remove.isPending}
                      actionRemindersEnabled={reminders.actionsEnabled}
                      timerPaused={clock.paused}
                      token={sampleReport ? null : view.token}
                      onTimerPausedChange={(paused) => sendAction({ kind: paused ? 'pause-clock' : 'resume-clock' })}
                      players={view.players}
                      onActionRemindersChange={view.settings.manual ? undefined : reminders.setActionsEnabled}
                      onRecordMissed={missedMoments.length ? () => setMissedDraft({}) : undefined}
                      onConcede={(playerId) => sendAction({ kind: 'end-battle', reason: 'conceded', concededBy: playerId })}
                      onFinishEarly={() => sendAction({ kind: 'end-battle', reason: 'finished-early' })}
                      onDelete={() => {
                        if (!promptMinimized) remove.mutate()
                      }}
                    />
                  </div>
                  <BattleFacts setup={setup} mission={home?.mission?.name} twist={twist} />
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
                            pending={held}
                            send={sendAction}
                          />
                        ) : null
                      }
                    />
                  </div>
                )}

                {emptySettlementRetryNeeded ? (
                  <Button variant="outline" size="sm" disabled={held} onClick={() => sendAction({ kind: 'settle-opponent-turn' })}>
                    Retry finishing the previous turn
                  </Button>
                ) : null}
              </section>
            </div>

            {table.map((side, at) => (
              <SidePanel
                key={side.index}
                view={panels}
                choosing={
                  view.missionChoices?.some(({ playerId, canChoose }) => canChoose && playerId === side.captain.id) ? view : undefined
                }
                side={side}
                onSimulate={simulate}
                coreKeys={coreKeysFor(side)}
                pending={pending}
                blocked={promptMinimized}
                send={sendAction}
                referenceFor={referenceFor}
                writtenFor={writtenFor}
                guides={guides[at]!}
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

          {reminderShown && arrivalReminder && viewer ? (
            <UnitMovesDialog
              key={`${turnKey}:${arrivalReminder.key}:${reminderShown.moment}`}
              direction="from-reserves"
              army={viewer.units}
              units={unitsFromReserves(viewer.units, arrivalReminder)}
              moment={`${arrivalReminder.ability} · ${reminderShown.moment}`}
              advice="Tick the units arriving with this ability."
              pending={pending}
              moving={movingUnits}
              onMove={(unitKeys) =>
                moveUnits(viewer.id, unitKeys, 'battlefield', () => dismissReminders([arrivalReminder], 'phase', unitKeys.length))
              }
              onKeep={() => dismissReminders([arrivalReminder], 'phase')}
            />
          ) : reminderShown ? (
            <ReminderDialog
              key={`${reminderShown.context.round}:${reminderShown.context.activePlayerId}:${reminderShown.moment}`}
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
              reserves={
                viewer && {
                  units: viewer.units,
                  asks: asksForReserves,
                  pending,
                  moving: movingUnits,
                  onMove: moveToReserves,
                }
              }
              onDismiss={(dismissed, scope) => {
                if (dismissed.some(asksForReserves)) reservesAnswered('hidden')
                dismissReminders(dismissed, scope)
              }}
              onDone={() => {
                reservesAnswered('kept')
                dismissReminders(reminderShown.reminders, 'phase')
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
              onSkip={(scope) => reminders.dismiss(cpGainDismissalKey(cpGainSide.index, cpGainDue.ability), scope, reminders.context)}
            />
          ) : null}
          {moveAsk ? (
            <UnitMovesDialog
              key={`${turnKey}:${moveAsk.key}`}
              direction={moveAsk.direction}
              army={moveAsk.army.units}
              units={moveAsk.units}
              // Playing more than one army, the player is told whose units these are.
              moment={[
                ...(playedArmies > 1 ? [moveAsk.army.playerName] : []),
                moveAsk.stratagem ?? `Round ${view.round} · ${phaseName(view.phase)} phase`,
              ].join(' · ')}
              advice={moveAsk.stratagem ? stratagemMoveAdvice(moveAsk.selection) : arrivalAdvice(view.round, moveAsk.units)}
              allows={moveAsk.allows}
              pending={pending}
              moving={movingUnits}
              onMove={(unitKeys) =>
                moveUnits(moveAsk.army.playerId, unitKeys, moveAsk.direction === 'to-reserves' ? 'strategic-reserves' : 'battlefield', () =>
                  unitMoveAnswered(moveAsk, unitKeys.length),
                )
              }
              onKeep={() => unitMoveAnswered(moveAsk, 0)}
            />
          ) : null}
          {attachRoster && setup.active ? (
            <SetupDialogs setup={setup} attachRoster={attachRoster} problem={problem?.text ?? null} onSimulate={simulate} />
          ) : null}
          {settingUp ? table.map((side) => <RecordPrep key={side.index} setup={setup} side={side} />) : null}
        </main>
      </BattleMinimizeContext.Provider>
    </BattleSetupProvider>
  )
}

type UnitMoveAsk = {
  key: string
  scope: 'phase' | 'battle'
  direction: ReservesMove
  army: Army
  units: readonly UnitState[]
  /** The Stratagem used, by its name. */
  stratagem?: string
  selection?: ReserveSelection
  allows?: ReturnType<typeof stratagemReservePicker>['allows']
}

/**
 * What the armies this device plays may have moved into or out of reserves without saying so. A Stratagem's question outlives its phase,
 * which the other player can end before it is answered, so it is kept by the use itself, and one undone and used again is asked about again.
 */
function unitMoveAsks(view: BattleView, table: readonly Side[], active: Side | undefined): UnitMoveAsk[] {
  const used = table.flatMap((side) =>
    side.stratagems.flatMap(({ key, name, detachment, sharedWith, reserves, reserveTargets, reserveSelection, lastUse }) =>
      reserves && lastUse !== undefined
        ? side.armies
            // An ally's Detachment never moves the other ally's units.
            .filter((army) => army.played && playsStratagem({ detachment, sharedWith }, armyRulesRequest(army.roster).detachmentNames))
            .map((army) => ({
              key: `stratagem-moves|${army.playerId}|${key}|${lastUse}`,
              scope: 'battle' as const,
              direction: reserves,
              army,
              ...stratagemReservePicker(army.units, { reserves, reserveTargets, reserveSelection }),
              selection: reserveSelection,
              stratagem: name,
            }))
        : [],
    ),
  )
  const arriving =
    view.phase === 'movement'
      ? (active?.armies ?? [])
          .filter((army) => army.played)
          .map((army) => ({
            key: `arrivals|${army.playerId}`,
            scope: 'phase' as const,
            direction: 'from-reserves' as const,
            army,
            units: unitsArriving(army.units, view.round),
          }))
      : []
  return [...used, ...arriving].filter(({ units }) => units.length > 0)
}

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

const heldKeys = (side: Side | undefined) => (side?.secondaries ?? []).filter((card) => card.status === 'active').map((card) => card.key)

/** Which prompts are parked, in the order they were, and how a prompt parks itself. */
function useMinimizedPrompts() {
  const [minimized, setMinimized] = useState(false)
  const dialogs = useRef<string[]>([])
  const register = useCallback((id: string, parked: boolean) => {
    const current = dialogs.current
    if (parked && !current.includes(id)) current.push(id)
    if (!parked) dialogs.current = current.filter((candidate) => candidate !== id)
    setMinimized(dialogs.current.length > 0)
    return dialogs.current.indexOf(id)
  }, [])
  return [minimized, register] as const
}
