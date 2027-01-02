import { isWarlordToggle } from '../../../core/unitChoices'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CompactLoadout } from './builder/compactLoadout'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { ArrowLeft, SlidersHorizontal } from 'lucide-react'
import { posthog } from 'posthog-js'
import { flushSync } from 'react-dom'
import { memo, startTransition, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnitCount } from '../../../core/attachedUnits'
import type { BuiltRoster, Secondary } from '../../../core/battle'
import { type FormatRuleId, enforces, type OptionalRuleId, ROSTER_NAME_MAX_LENGTH, waivedFormatRules } from '../../../core/battleFormat'
import type { Stratagem } from '../../../core/battleStratagems'
import { blockingErrors } from '../../../core/rosterLegality'
import { strategicReserveLimit } from '../../../core/battleUnits'
import type { RosterPick } from '../../../core/roster'
import { useAbilityReminders } from './useAbilityReminders'
import type { OlderCopy, RosterSource, RosterVisibility } from '../../../core/savedRoster'
import { type EntryPlan, picksWithoutPlan } from '../../../core/startingPlan'
import type { Datasheet } from '../../../contracts/catalogue'
import type { SimulatorRosterSource } from '../../../contracts/simulatorState'
import { factionIndexQuery, factionQuery, type Fielded, meQuery, setupPriceQuery, unitsQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { afterInitialScreen } from '../../offline/background'
import { readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { DatasheetPanel } from './builder/DatasheetPanel'
import { Picker } from './builder/Picker'
import { shownKind } from './builder/pickerRows'
import { usePickerFilters } from './usePickerFilters'
import { SaveLoadoutDialog } from './builder/SaveLoadoutDialog'
import { Pane, type PaneHandle } from './builder/Pane'
import { useRosterPanes } from './builder/useRosterPanes'
import { detachmentRuleOwners, useDetachmentRules } from './builder/useDetachmentRules'
import { canAddCopy, draftModels, heldCopies, nextCopyPoints, unitLimitMessage, unitLimitNote, usePicks } from './builder/usePicks'
import type { RosterSetup, RosterSetupFaction } from './RosterSetupDialog'
import { RosterExportDialogs } from './RosterExportDialog'
import { RosterExchangeDialog } from './RosterExchangeDialog'
import { type RosterShareChoices, RosterShareDialog } from './RosterShareDialog'
import { useOrigin } from '../../useOrigin'
import { isPatrolList } from '../../../core/combatPatrol'
import { PatrolRoster } from './PatrolRoster'
import { RosterLoanDialog } from './RosterLoanDialog'
import { SaveListToggle } from './SaveListToggle'
import { SelectedLoadout } from './SelectedLoadout'
import { type PresentedFaction, RosterBody, RosterHeader, RosterOutline, RosterShell } from './RosterPresentation'
import { type AttachDirection, useCardRelationships } from './RosterUnitCard'
import { type AttachChoice, PricedMenu } from './builder/UnitCard'
import { currentRulesFor } from '../../../core/currentRules'
import { OutdatedSealedEventRosters } from './OutdatedSealedEventRosters'
import { DueSealedEventRosters } from './DueSealedEventRosters'
import { draftKey, type RosterDraft, rosterSetupOf, savedDraft } from './rosterDraft'
import { PickerPoints, RosterBuilderFooter } from './RosterBuilderFooter'
import { type RosterVariant, RosterVariantMenu } from './RosterVariantMenu'
import { CompareStrip, VariantsPanel } from './VariantsPanel'
import { useVariantCompare } from './useVariantCompare'
import { HistoryButton, RestoreVersionDialog, VersionHistoryPane, VersionStrip } from './VersionHistory'
import { useVersionHistory } from './useVersionHistory'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { type CatalogueEdition, rulesVersionDetails, rulesVersionLabel } from '../../../core/catalogueEdition'
import { reportDataProblem } from '../feedback/support'
import { Problem } from '../../components/Problem'
import { armyAvailability } from './armyAvailability'
import type { RosterPrintInput } from './RosterPrintPack'
import { PlanReservesDialog, type ReservesPlanProps } from './PlanReservesDialog'
import { embarkCards, entryPlanOf, pickStart, type Ride, startTagText } from './builder/startModel'
import {
  PhaseSheetDialog,
  PhaseSheetPrint,
  PlanDeploymentDialog,
  RosterPrintPack,
  RosterStatsDialog,
  usePreloadedRosterDialogs,
} from './lazyRosterDialogs'
import type { ReadRoster } from './useRosterReading'
import { useRosterCombat } from './useRosterCombat'
import { rosterDrops } from '../../../core/rosterStats'
import { fieldedPicks } from '../simulator/useCombatant'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useAccountPrompt } from './AccountPrompt'
import { withMember } from '../../../core/collections'
import { usePrintWhenReady } from './usePrintWhenReady'
import { factionDisposition } from '../../components/rosterSetup'
import { pointsOver } from './builder/PointsChip'
import { useRosterAutosave } from './useRosterAutosave'
import { useDeviceCopyTakenIn } from './useDeviceCopyTakenIn'
import { useRosterFound } from './useRosterFind'
import { useRosterPrice } from './useRosterPrice'
import { useRosterActions } from './useRosterActions'
import { useRosterEdits } from './useRosterEdits'
import { toast } from 'sonner'
import { RosterActionsMenu } from './RosterActionsMenu'
import { ListBar, RosterDisplayMenu, RosterListBar } from './RosterListBar'
import { RosterReadBar } from './RosterSetupBar'
import type { PlanTab } from './PlanDeploymentDialog'
import { useDeploymentPlans } from './useDeploymentPlans'
import { RosterHeaderNotices } from './RosterHeaderNotices'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT, type OnboardingFocus } from '../onboarding/onboarding'
import { conversionPick, useConversionRow } from './RosterConversionChanges'
import { carrierChecks, CarrierCheckStrip } from './carrierCheck'
import { rosterCards, RosterUnitShelves } from './RosterUnitShelves'
import { draftedUnit } from './draftedUnit'
import { useUnitCustomising } from './useUnitCustomising'
import { shownCustom } from './customUnitPicks'
import { LoadoutPaneActions, LoadoutPaneTools, type PreviewFacts } from './LoadoutPaneActions'
import type { PickBases } from './builder/BaseSizes'
import { useCompactLoadout, useRosterArrangement, useRosterLayout } from './rosterArrangement'
import { FieldedUnit } from './FieldedUnit'
import { useRosterSetupEditor } from './useRosterSetupEditor'
import { useReminderEditor } from './useReminderEditor'
import { ArmyUnavailable } from './ArmyUnavailable'

export type SealedPlan = {
  reserveLimit?: number
  /** A battle with this list is unfinished, which later changes to the plan never touch. */
  inBattle: boolean
  save: (plan: EntryPlan) => void
  saving: boolean
}

type Props = {
  /** What the player has written down, so a saved list carries it and restores it. */
  prep: { stratagems: Stratagem[]; secondaries: Secondary[]; remindersEnabled?: boolean }
  initial: {
    id: string
    name: string
    automaticName?: boolean
    catalogueId: string
    detachmentIds: string[]
    disposition: string | null
    limit: number
    pointsBudget?: number | null
    picks: RosterPick[]
    waivedRules: FormatRuleId[]
    optionalRules?: OptionalRuleId[]
    borrowedDetachmentId?: string | null
    visibility: RosterVisibility
    source: RosterSource
    startingPlanShown?: boolean | null
    /** When the server wrote this copy; a list nobody has saved has none. */
    updatedAt?: number
    archived?: boolean
  }
  /** Whether `initial` is a copy an older app left on this device, and what of the server's it lacks. */
  olderCopy?: OlderCopy
  initialFaction?: RosterSetupFaction | null
  snapshotEdition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'> | null
  /**
   * A list as a battle froze it: cards, total and detachments are the fielded ones, and the price is asked for only when
   * a unit is opened, since this instance may not price it at all.
   */
  frozen?: FrozenRoster
  /**
   * The faction of an army whose rules version has retired: named unlinked, as its reference pages left with the
   * version, while an opened unit is read on the current rules.
   */
  retiredFaction?: PresentedFaction
  variants?: readonly RosterVariant[]
  /** How this variant's saved row differs from its base's. */
  differences?: NamedRosterDifferences | null
  /** The version of its history the owner's list is at, which each save sends back so a list restored since is kept. */
  revision?: string | null
  /** The friend lending this reader the roster, who can take it back or have it returned. */
  lentBy?: { id: string; name: string } | null
  editable?: boolean
  /** The owner's own lock: the list reads as it does to anyone else, while unlocking and copying stay on offer. */
  locked?: boolean
  print?: boolean
  /** A list as a battle or sealed event holds it, which its reader may open even when the saved roster is private. */
  fielded?: boolean
  /** Where the player's own sealed list starts its units, which they may still plan though the list itself is fixed. */
  sealedPlan?: SealedPlan
  /** Called as that plan is taken away while its dialog is open, which leaves the screen with it. */
  onPlanWithdrawn?: () => void
  /** Another player's list, which the standalone simulator can reopen, so Simulate defends with it there. */
  simulatorSource?: SimulatorRosterSource
  /** Resolve read-only details by saved id; false when the supplied picks are themselves the snapshot. */
  resolvePersistedRoster?: boolean
  /** A visitor's list: drafts go to `onDraftChange` instead of the server, and saving is `onSave`'s. */
  guest?: {
    onDraftChange: (draft: RosterDraft) => boolean
    onReviewedChange: (draft: RosterDraft, source: RosterDraft) => boolean
    onSave: () => void
  }
  /** A datasheet a reference page asked to add, once this roster's limits say whether it can. */
  requested?: { entryId: string; onSettled: () => void }
}

export type FrozenRoster = {
  units: BuiltRoster['units']
  points: number
  detachments: readonly { id?: string; name: string; points?: number | null }[]
  /** When the battle took the list; a sealed list read outside a battle has none. */
  fieldedAt?: number
}

const READ_ONLY_PREFERENCE = 'praetorium.roster-read-only'
/** How long a touch is down before it is taken for a press: one that scrolls is cancelled by about then. */
const SCROLL_TELLS_MS = 40
const NO_VARIANTS: readonly RosterVariant[] = []

const leaveRead = () => writeStoredValue(READ_ONLY_PREFERENCE, 'false')

/** Leaves Read for Edit, and says so, when the player adds a unit to a list they are reading. */
function switchToEditToAdd(unitName: string) {
  leaveRead()
  announceSwitchToEdit(unitName)
}

function announceSwitchToEdit(unitName: string) {
  toast(`Switched to Edit to add ${unitName}`, { id: 'switched-to-edit', duration: 3000 })
}

/** A Combat Patrol is a fixed force, read on a screen of its own; every other list is built here. */
export const ListBuilder = memo(function ListBuilder(props: Props) {
  return isPatrolList(props.initial) && !props.frozen ? <PatrolRoster {...props} /> : <PointsListBuilder {...props} />
})

function PointsListBuilder({
  prep,
  initial,
  olderCopy,
  initialFaction,
  snapshotEdition,
  frozen,
  retiredFaction,
  variants = NO_VARIANTS,
  differences = null,
  revision,
  lentBy = null,
  editable = true,
  locked = false,
  print = false,
  fielded = false,
  simulatorSource,
  resolvePersistedRoster = true,
  guest,
  requested,
  sealedPlan,
  onPlanWithdrawn,
}: Props) {
  const path = useRouterState({ select: (state) => state.location.href.split('#', 1)[0] ?? state.location.pathname })
  const discoverySource = useRouterState({ select: (state) => state.location.state.discoverySource })
  const { data: me } = useQuery(meQuery())
  const { data: factionIndex } = useQuery(factionIndexQuery())
  const { picks, setPicks, resetPicks, positioned, annotated, allocateKey, takenIn } = usePicks(initial.picks)
  const conversionRow = useConversionRow(initial.updatedAt, takenIn)
  // Typing a name changes nothing that is priced, so it is held apart from the rest of the setup.
  const [{ name: openedName, ...openedSetup }] = useState(() => rosterSetupOf(initial))
  const [name, setName] = useState(openedName)
  // The bases the loadout counted for the selected pick, which its model count in the pane's header opens.
  const [pickBases, setPickBases] = useState<PickBases | null>(null)
  const [setup, setSetup] = useState(openedSetup)
  const { catalogueId, detachmentIds, disposition, limit, pointsBudget, waivedRules, visibility } = setup
  const adoptSetup = ({ name: nextName, ...next }: RosterSetup) => {
    setName(nextName)
    setSetup(next)
  }
  const [savedPrep, setSavedPrep] = useState(prep)
  const abilityAlerts = useAbilityReminders(Boolean(guest))
  const [reference, setReference] = useState<{ entryId: string; route: Datasheet['referenceRoute'] | undefined } | null>(null)
  const [lending, setLending] = useState(false)
  const [planTab, setPlanTab] = useState<PlanTab | null>(null)
  const planWithdrawn = planTab === 'reserves' && Boolean(frozen) && !sealedPlan
  const reportWithdrawal = useEffectEvent(() => onPlanWithdrawn?.())
  useEffect(() => {
    if (planWithdrawn) reportWithdrawal()
  }, [planWithdrawn])
  usePreloadedRosterDialogs()
  const [overview, setOverview] = useState<'phases' | 'phases-print' | 'stats' | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [printInput, setPrintInput] = useState<RosterPrintInput | null>(null)
  const automaticPrint = useRef(false)
  // A frozen list has no saved row to be keyed by, so it is keyed by where it is read.
  const workspacePath = initial.id ? `/rosters/${initial.id}` : path
  const {
    selected,
    setSelected,
    preview,
    setPreview,
    showing,
    setShowing,
    wideWorkspace,
    loadoutInline,
    workspaceMeasured,
    paneHistory,
    closePane,
    closeAllPanes,
    openPicker,
    updateLoadoutHistory,
  } = useRosterPanes({ path, workspacePath, picks })
  // A phone's pane covers the roster's header, where the roster guide ends on the actions menu, so the guide reaching it
  // puts the pane away.
  useEffect(() => {
    if (wideWorkspace || showing === null) return
    const reveal = (event: Event) => {
      if ((event as CustomEvent<OnboardingFocus | undefined>).detail?.step === 'roster-actions') closeAllPanes()
    }
    window.addEventListener(ONBOARDING_FOCUS_EVENT, reveal)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, reveal)
  }, [closeAllPanes, showing, wideWorkspace])
  const [pickerQuery, setPickerQuery] = useState('')
  const [find, setFind] = useState<string | null>(null)
  const { hiddenSources, pickerFilters, togglePickerFilter } = usePickerFilters()
  const factionRead = useQuery({
    ...factionQuery(catalogueId),
    enabled: Boolean(catalogueId) && initialFaction?.id !== catalogueId,
  })
  const { isLoading: factionLoading } = factionRead
  const faction = factionRead.data ?? (initialFaction?.id === catalogueId ? initialFaction : null)
  const detachmentRules = useDetachmentRules(catalogueId, faction?.detachments, detachmentIds)
  const ruleOwners = useMemo(() => detachmentRuleOwners(catalogueId, faction), [catalogueId, faction])
  const currentRules = currentRulesFor(catalogueId, factionIndex?.factions ?? [])
  // Storage holds the only copy of the choice, so a roster opens in the mode last chosen.
  const viewPreferred = useStoredValue(READ_ONLY_PREFERENCE) === 'true'
  const building = editable && !viewPreferred
  const arrangement = useRosterArrangement()
  const layout = useRosterLayout()
  const compactLoadout = useCompactLoadout()
  const frozenReference = Boolean(frozen) || (!editable && !resolvePersistedRoster)
  const pickerOpen = editable && (wideWorkspace || showing === 'picker')
  const [pickerAhead, setPickerAhead] = useState(false)
  const pickerDrawn = pickerOpen || (pickerAhead && building)
  const pickerEnabled = workspaceMeasured && pickerDrawn

  const savedId = initial.id
  const { plans: deploymentPlans, ownSave: keepPlansThroughSave } = useDeploymentPlans(
    savedId && me && !guest ? savedId : undefined,
    planTab !== null,
    picks,
    takenIn,
  )
  // An unsaved list has no id, so its in-battle picks belong to this open builder alone.
  const draftId = useId()

  const setReadOnlyMode = (next: boolean) => {
    writeStoredValue(READ_ONLY_PREFERENCE, String(next))
    if (next && showing === 'picker') closePane()
  }
  const [pressed, setPressed] = useState<number | null>(null)
  /** The unit whose drawing ahead is under way, and whether the press on it has since ended in a tap. */
  const drawing = useRef<{ index: number; tapped: boolean } | null>(null)
  const pressTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // What the unit pane holds: the unit open in it, or behind a phone's roster the one being pressed, drawn before the press ends.
  const ahead = !loadoutInline && showing !== 'loadout' && pressed !== null
  const paneIndex = ahead ? pressed : selected
  const panePreview = ahead ? null : preview
  const toggleWaivedRule = useCallback(
    (rule: FormatRuleId) => setSetup((current) => ({ ...current, waivedRules: withMember(current.waivedRules, rule) })),
    [],
  )

  const listName = name.trim()
  const { draft, storedPrep, save, saving, applied, markSaved, nextSession, endSession, savedAt, adoptRestored } = useRosterAutosave({
    initial,
    revision,
    olderCopy,
    prep,
    name,
    setup,
    savedPrep,
    annotated,
    editable,
    guest,
    discoverySource,
    remindersPending: abilityAlerts.pending,
    reload: () => {
      // The roster's own setup save can arrive here before the save returns, with the units the planner placed; any
      // other row starts the plans over.
      if (pendingSetupKey === draftKey(savedDraft(initial, prep))) keepPlansThroughSave()
      resetPicks(initial.picks)
      adoptSetup(rosterSetupOf(initial))
      setSavedPrep(prep)
    },
  })

  const account = useAccountPrompt()
  const variantDisposition = factionDisposition(faction, disposition)

  const deviceCopyTakenIn = useDeviceCopyTakenIn(me && editable && !guest ? savedId : undefined, initial.updatedAt)
  const fielding = useMemo((): Fielded => (frozen ? { at: frozen.fieldedAt } : false), [frozen])
  const price = useRosterPrice({
    setup,
    picks,
    positioned,
    editable,
    frozen: fielding,
    selected: paneIndex,
    setPicks,
    settles: deviceCopyTakenIn,
  })
  const {
    priced,
    units,
    pickUnits,
    pricePending,
    priceOutOfDate,
    priceLoading,
    priceFailed,
    retryPrice,
    unitLimits,
    limitUnlocks,
    listedAs,
    firstPicks,
    evaluatedPicks,
  } = price
  const askPriceAgain = useCallback(() => void retryPrice(), [retryPrice])
  // A price that settled with nothing, as when the catalogue can't be read, is as failed as one that errored.
  const priceUnanswered = priceFailed || (!priceLoading && !pricePending && priced === null)
  const held = useMemo(() => heldCopies(picks, listedAs), [picks, listedAs])
  // Keep the saved automatic name visible while an edit is being priced.
  const storedAutomaticName = initial.automaticName ? initial.name : ''
  const label = pricePending ? storedAutomaticName || priced?.label || '' : priced?.label || storedAutomaticName
  const shownName = listName || label
  const preparePrint = useCallback(() => {
    if (!priced || pricePending || priceLoading) return
    setPrintInput({
      ...setup,
      name: shownName,
      url: savedId ? `${window.location.origin}${workspacePath}` : null,
      draft: Boolean(guest) || (editable && !applied()),
      picks: setup.startingPlanShown ? annotated : picksWithoutPlan(annotated),
      price: priced,
    })
  }, [annotated, applied, editable, guest, priceLoading, pricePending, priced, savedId, setup, shownName, workspacePath])
  // Until the faction loads, a list that is not frozen draws a placeholder instead of its cards.
  const printReady = print && (Boolean(frozen) || Boolean(faction && priced && !pricePending && !priceLoading))
  useEffect(() => {
    if (!printReady || !deviceCopyTakenIn || frozenReference || automaticPrint.current) return
    automaticPrint.current = true
    preparePrint()
  }, [deviceCopyTakenIn, frozenReference, preparePrint, printReady])
  usePrintWhenReady(printReady && frozenReference)
  const { openCombat, simulator } = useRosterCombat({ setup, name: shownName, positioned, annotated, savedId, simulatorSource })
  const actions = useRosterActions({
    savedId,
    fielded,
    signedIn: Boolean(me),
    setup,
    setSetup,
    listName,
    shownName,
    points: priced?.points ?? null,
    picks,
    annotated,
    storedPrep,
    source: initial.source,
    workspacePath,
    editable,
    applied,
    saveDraft: () => save.mutateAsync(),
  })
  const { take, exchange, share, access, removeRoster } = actions
  const [sharing, setSharing] = useState(false)
  const origin = useOrigin()
  // An owner can change who opens a saved list, locked or not; a visitor is asked to sign up first.
  const ownsSaved = Boolean(savedId) && !fielded && ((editable && !guest) || locked)
  const rosterShare: RosterShareChoices = {
    title: shownName || 'Roster',
    visibility,
    onVisibility: guest
      ? () => account.ask('share')
      : ownsSaved
        ? (next) => {
            if (next !== visibility) access.mutate(next)
          }
        : undefined,
    choosing: access.isPending ? access.variables : null,
    visibilityNote: guest ? 'Sign in to share it by link or publicly.' : undefined,
    visibilityError: access.isError ? access.error : undefined,
    link: savedId && !fielded && origin ? `${origin}${workspacePath}` : null,
    onCopy: () => share.mutate(visibility === 'private'),
    copied: share.data ?? null,
    copying: share.isPending,
    copyProblem: share.isError ? `Could not share the link: ${errorMessage(share.error)}` : undefined,
    onExport: (format) => take.mutate(format),
    exporting: take.isPending || !positioned.length,
    onExchange: () => exchange.mutate(),
    exchanging: exchange.isPending || !positioned.length,
    onPrint: frozenReference
      ? () => {
          // The page itself prints, so a search is put away first rather than leave units off the paper.
          flushSync(() => setFind(null))
          window.print()
        }
      : preparePrint,
    printDisabled: !frozenReference && (!priced || pricePending || priceLoading),
    onLend: editable && guest ? () => account.ask('lend') : savedId && (editable || locked) ? () => setLending(true) : undefined,
  }
  const rosterLoading = !frozen && priceLoading && picks.length > 0
  const router = useRouter()
  const drawsPickerAhead = building && workspaceMeasured && !wideWorkspace && !pickerAhead && Boolean(priced)
  useEffect(() => {
    if (!drawsPickerAhead) return
    return afterInitialScreen(router, () => startTransition(() => setPickerAhead(true)), 500)
  }, [drawsPickerAhead, router])
  const drawsUnitAhead = workspaceMeasured && !loadoutInline && showing === null && pressed === null && !frozen && units.length > 0
  useEffect(() => {
    if (!drawsUnitAhead) return
    return afterInitialScreen(router, () => startTransition(() => setPressed((current) => current ?? 0)), 1_000)
  }, [drawsUnitAhead, router])
  // The pencils beside a unit's size and loadout switch to Edit, and so does adding a unit.
  const reading = editable && !building
  // Reads the stored preference rather than `reading`, because a page opened on an add request can add before hydration
  // hands the stored Read to the render.
  const switchedToAdd = useRef<string | null>(null)
  const onRequestedAdd = useCallback(
    (entryId: string) => {
      if (!editable || readStoredValue(READ_ONLY_PREFERENCE) !== 'true') return
      leaveRead()
      switchedToAdd.current = entryId
    },
    [editable],
  )
  useEffect(() => {
    const unit = switchedToAdd.current ? pickUnits.find((candidate) => candidate?.entryId === switchedToAdd.current) : undefined
    if (!unit) return
    switchedToAdd.current = null
    announceSwitchToEdit(unit.name)
  }, [pickUnits])
  const { edit, planned, startsPending, starts, frozenStarts, drop, add, applyLoadout, duplicate, join, startIn, requestRefusal } =
    useRosterEdits({
      picks,
      setPicks,
      annotated,
      held,
      allocateKey,
      takenIn,
      catalogueId,
      price,
      frozen,
      building,
      editable,
      locked,
      requested: deviceCopyTakenIn ? requested : undefined,
      onRequestedAdd,
      setSelected,
    })
  const toEdit = reading ? leaveRead : undefined
  // Stable while the mode holds, as `add` is, so a keystroke in the picker's search does not redraw every row it lists.
  const addUnit = useCallback(
    (entryId: string, unitName: string) => {
      if (reading) switchToEditToAdd(unitName)
      // A search the new unit doesn't match would hide it.
      setFind(null)
      add(entryId)
    },
    [add, reading],
  )
  const addLoadout = useCallback(
    (loadout: readonly RosterPick[], loadoutName: string) => {
      if (reading) switchToEditToAdd(loadoutName)
      setFind(null)
      applyLoadout(loadout)
    },
    [applyLoadout, reading],
  )
  const priceLoadouts = useCallback((loadouts: readonly RosterPick[]) => setupPriceQuery(setup, loadouts), [setup])
  const factions = factionIndex?.factions
  const loadoutPane = useRef<PaneHandle>(null)
  const pickerPane = useRef<PaneHandle>(null)
  const drawnAhead = ahead ? pressed : null
  const selection = useRef({ picks, updateLoadoutHistory, workspacePath, units: pickUnits, faction, factions, ahead: drawnAhead })
  useLayoutEffect(() => {
    selection.current = { picks, updateLoadoutHistory, workspacePath, units: pickUnits, faction, factions, ahead: drawnAhead }
  }, [picks, updateLoadoutHistory, workspacePath, pickUnits, faction, factions, drawnAhead])
  const prepareUnit = useCallback((index: number) => {
    if (drawing.current?.tapped) return
    clearTimeout(pressTimer.current)
    pressTimer.current = setTimeout(() => {
      if (selection.current.ahead === index) return
      drawing.current = { index, tapped: false }
      startTransition(() => setPressed(index))
    }, SCROLL_TELLS_MS)
    window.addEventListener('pointercancel', () => clearTimeout(pressTimer.current), { once: true })
  }, [])
  const openUnit = useCallback(
    (index: number, byPress = false) => {
      setPressed(index)
      setPreview(null)
      setSelected(index)
      setShowing('loadout')
      const { picks: currentPicks, updateLoadoutHistory: updateHistory, workspacePath: currentWorkspace } = selection.current
      const selectedKey = currentPicks[index]?.key
      if (selectedKey !== undefined) updateHistory({ workspace: currentWorkspace, pane: 'loadout', selectedKey }, byPress)
    },
    [setPreview, setSelected, setShowing],
  )
  const showDrawnUnit = useCallback(
    (index: number) => {
      loadoutPane.current?.show()
      startTransition(() => openUnit(index, true))
    },
    [openUnit],
  )
  useLayoutEffect(() => {
    if (drawnAhead === null || drawing.current?.index !== drawnAhead) return
    const { tapped } = drawing.current
    drawing.current = null
    if (tapped) showDrawnUnit(drawnAhead)
  }, [drawnAhead, showDrawnUnit])
  const showPicker = useCallback(() => {
    if (!wideWorkspace) pickerPane.current?.show()
    openPicker()
  }, [openPicker, wideWorkspace])
  const inspect = useCallback(
    (previewCatalogueId: string, entryId: string, unitName: string) => {
      const nextPreview = { catalogueId: previewCatalogueId, entryId, name: unitName }
      setPreview(nextPreview)
      setSelected(null)
      setShowing('loadout')
      const { updateLoadoutHistory: updateHistory, workspacePath: currentWorkspace } = selection.current
      updateHistory({ workspace: currentWorkspace, pane: 'loadout', preview: nextPreview })
    },
    [setPreview, setSelected, setShowing],
  )
  const previewUnit = useCallback((entryId: string, unitName: string) => inspect(catalogueId, entryId, unitName), [catalogueId, inspect])
  // A preview reads as the list's next pick, to show what the detachment and list would give it; a full list has no room for one.
  const previewPicks = useMemo(
    () =>
      preview && positioned.length < 100
        ? [
            ...positioned,
            preview.catalogueId === catalogueId
              ? { entryId: preview.entryId }
              : { entryId: preview.entryId, catalogueId: preview.catalogueId },
          ]
        : null,
    [catalogueId, positioned, preview],
  )
  const [savingLoadout, setSavingLoadout] = useState<{ index: number; whole: boolean } | null>(null)
  const openSaveLoadout = useCallback((index: number) => setSavingLoadout({ index, whole: false }), [setSavingLoadout])
  const openSaveAttachedUnit = useCallback((index: number) => setSavingLoadout({ index, whole: true }), [setSavingLoadout])
  const { ask: askAccount } = account
  const askForLoadoutAccount = useCallback(() => askAccount('loadout'), [askAccount])
  const detach = useCallback((index: number) => join(index, undefined), [join])
  const attach = useCallback(
    (index: number, direction: AttachDirection, choice: AttachChoice) => {
      const { picks: currentPicks } = selection.current
      const key = currentPicks[index]?.key
      if (key === undefined) return
      if (choice.kind === 'new') {
        setFind(null)
        add(choice.entryId, direction === 'join' ? { joinedBy: key } : { joins: key })
      } else if (direction === 'join') join(index, choice.key)
      else {
        const joiner = currentPicks.findIndex((pick) => pick.key === choice.key)
        join(joiner, key)
      }
    },
    [add, join],
  )
  const selectUnit = useCallback(
    (index: number) => {
      clearTimeout(pressTimer.current)
      if (selection.current.ahead === index) showDrawnUnit(index)
      // Shown as soon as the drawing under way is done, which starting over would only put off.
      else if (drawing.current?.index === index) drawing.current.tapped = true
      else {
        drawing.current = null
        openUnit(index, true)
      }
      // The roster guide's loadout steps need a unit open, so choosing one is how its unit card step carries on.
      advanceOnboarding('roster-editor', 'roster-unit-card', 'roster-attach')
    },
    [openUnit, showDrawnUnit],
  )
  /** From a menu or dialog, where the unit has to be open in the same render as what is asked of it. */
  const selectUnitNow = useCallback(
    (index: number) => {
      clearTimeout(pressTimer.current)
      drawing.current = null
      openUnit(index)
      advanceOnboarding('roster-editor', 'roster-unit-card', 'roster-attach')
    },
    [openUnit],
  )
  const { customising, doneCustomising, paneDrawn, customise, removeCustom, removeDialog } = useUnitCustomising({
    picks,
    takenIn,
    open: showing === 'loadout' && preview === null ? selected : null,
    enabled: building && !frozen,
    onSelect: selectUnitNow,
    onRemove: (index) => edit.customise(index, undefined),
  })
  const reportUnit = useCallback(
    (index: number) => {
      const { picks: currentPicks, units: currentUnits, faction: rosterFaction, factions: books } = selection.current
      const unit = currentUnits[index]
      const unitCatalogueId = currentPicks[index]?.catalogueId ?? catalogueId
      const book = rosterFaction?.id === unitCatalogueId ? rosterFaction : books?.find((entry) => entry.id === unitCatalogueId)
      if (!unit || !book) return
      reportDataProblem({
        from: 'roster',
        name: unit.name,
        faction: book.displayName,
        rulesVersion: rulesVersionLabel(book),
        catalogueId: unitCatalogueId,
        entryId: unit.entryId,
      })
    },
    [catalogueId],
  )
  const reminders = useReminderEditor({ abilityAlerts, editable, catalogueId, detachmentIds, positioned, units })
  const { data: attachCandidates, isLoading: candidatesLoading } = useQuery({
    ...unitsQuery(catalogueId, limit, waivedRules, detachmentIds),
    // A unit looked at from Read shows its points too, and a search reads its keywords and abilities.
    enabled: (building || preview !== null || find !== null) && workspaceMeasured && Boolean(catalogueId),
    placeholderData: keepPreviousData,
  })
  const budget = pointsBudget ?? limit
  const room = priced && enforces(waivedRules, 'points-limit') ? budget - priced.points : null
  const attachDiscovery = useMemo(
    () =>
      building && attachCandidates
        ? {
            candidates: attachCandidates.filter((unit) => !unit.listedAs && shownKind(unit.nonMatchedPlay, pickerFilters)),
            held,
            limits: unitLimits,
            unlocks: limitUnlocks,
            room,
          }
        : null,
    [attachCandidates, building, pickerFilters, held, limitUnlocks, unitLimits, room],
  )
  const canEdit = building || toEdit !== undefined
  const previewFactsOf = ({ entryId, catalogueId: previewCatalogueId }: { entryId: string; catalogueId: string }): PreviewFacts => {
    const copies = held[entryId] ?? 0
    const listed = attachCandidates?.find((unit) => unit.id === entryId)
    const cost = listed && nextCopyPoints(listed, copies)
    const first = firstPicks.get(entryId)
    const message = canEdit && !priceFailed ? unitLimitMessage(entryId, copies, unitLimits, limitUnlocks) : null
    return {
      catalogueId: previewCatalogueId,
      models: first && Object.values(first.models).reduce((total, count) => total + count, 0),
      points: cost,
      over: canEdit ? pointsOver(cost, room) : null,
      limit: message ? { message, note: unitLimitNote(entryId, copies, unitLimits, limitUnlocks) } : null,
    }
  }
  const reserveLimit = priced?.strategicReserveFactsComplete ? strategicReserveLimit(budget) : undefined
  // Judged as the Plan reserves dialog judges it, and only for a player editing the list.
  const embarks = useMemo(
    () => (building && planned ? embarkCards(planned.units, reserveLimit, planned.cardOf) : null),
    [building, planned, reserveLimit],
  )
  const cardRelationships = useCardRelationships(picks, pickUnits, attachDiscovery, starts?.tags ?? null, embarks)
  const nicknames = useMemo(() => picks.map((pick) => pick.nickname), [picks])
  const startsShown = starts?.tags
  // The planner names units by their place in the list, as the price does.
  const plannedOffBoard = useMemo(
    () =>
      new Map(
        picks.flatMap((pick, at): [number, string][] => {
          const tag = startsShown?.get(pick.key)
          // One that redeploys is deployed first, so it still needs a place on the board.
          return tag && !tag.redeploys ? [[at, startTagText(tag)]] : []
        }),
      ),
    [picks, startsShown],
  )
  const reservesPlan: ReservesPlanProps | null = planned && {
    units: planned.units,
    cardOf: planned.cardOf,
    reserveLimit,
    busy: startsPending,
    onStart: (row, start) => startIn(row.card, pickStart(planned.units, start, planned.cardOf)),
    // A visitor's list is only on their device, so nobody else can open it.
    shown: guest
      ? undefined
      : {
          checked: setup.startingPlanShown === true,
          onChange: (shown) => {
            setSetup((current) => ({ ...current, startingPlanShown: shown }))
            posthog.capture('roster_starting_plan_shown', { shown })
          },
        },
  }
  const listFrozen = Boolean(frozen)
  const pricedMenu = useCallback(
    (entryId: string) => ({
      canDuplicate: !listFrozen && !pricePending && canAddCopy(entryId, held[entryId] ?? 0, unitLimits),
      duplicateLimit: listFrozen ? null : unitLimitMessage(entryId, held[entryId] ?? 0, unitLimits, limitUnlocks),
      canSave: !pricePending,
    }),
    [held, limitUnlocks, listFrozen, pricePending, unitLimits],
  )
  const { openSetup, convertSetup, editDetachments, setupBar, setupDialog, pendingSetupKey } = useRosterSetupEditor({
    workspacePath,
    editable,
    guest,
    savedId,
    setup,
    setSetup,
    listName,
    label,
    faction,
    factions: factionIndex?.factions ?? [],
    hasUnits: Boolean(picks.length),
    draft,
    saving,
    markSaved,
    nextSession,
    adopt: (saved, nextPicks, nextPrep) => {
      keepPlansThroughSave()
      resetPicks(nextPicks)
      adoptSetup(saved)
      setSavedPrep(nextPrep)
    },
    onFactionChanged: () => setSelected(null),
  })
  const chooseDetachments = () => {
    leaveRead()
    editDetachments()
  }

  // A frozen list carries everything its cards print, so it reads on an instance that never loaded this catalogue.
  const army = frozen
    ? 'ready'
    : armyAvailability(
        catalogueId,
        { status: factionRead.status, faction },
        factionIndex?.factions.map((candidate) => candidate.id),
      )
  const settledErrors = priced && !pricePending ? priced.errors : null
  const cards = useMemo(() => rosterCards(frozen, units, picks, settledErrors), [frozen, units, picks, settledErrors])
  const found = useRosterFound({ query: find, cards, picks, frozen, catalogueId, candidates: attachCandidates, candidatesLoading })
  // By pick, as the cards are: after a pick the price could not build, each check stays on its own unit.
  const checks = useMemo(() => carrierChecks(picks, pickUnits, editable), [picks, pickUnits, editable])
  const variantCompare = useVariantCompare({
    savedId,
    variants,
    picks,
    takenIn,
    annotated,
    units: priced && !pricePending ? units : null,
    livePoints: priced && !pricePending ? priced.points : null,
    // Until the price is in, the list as last priced stands, so only a price that set something aside says otherwise.
    builtAsSaved: priced?.builtAsSaved ?? true,
    listBook: catalogueId,
    priceFailed: priceUnanswered,
    retryPrice,
  })
  const history = useVersionHistory({
    savedId,
    // Only the owner reads a list's history, never a friend it is lent to.
    offered: Boolean(me) && ownsSaved && !lentBy,
    locked,
    saving,
    savedAt,
    endSession,
    adoptRestored,
    picks,
    takenIn,
    annotated,
    units: priced && !pricePending ? units : null,
    builtAsSaved: priced?.builtAsSaved ?? true,
    listBook: catalogueId,
    priceFailed: priceUnanswered,
    retryPrice,
  })
  const selectedUnit = paneIndex === null ? null : (pickUnits[paneIndex] ?? null)
  const selectedPick = paneIndex === null ? null : (picks[paneIndex] ?? null)
  const evaluatedPick = selectedPick ? (evaluatedPicks.current.get(selectedPick.key) ?? null) : null
  const selectedModels = selectedPick && selectedUnit ? draftModels(selectedPick, selectedUnit) : undefined
  const loadoutConstraintsPending = Boolean(selectedUnit && selectedModels !== undefined && selectedModels !== selectedUnit.size.models)
  // Kept while nothing it is made from changes, as the loadout draws again for each new one.
  const optimisticUnit = useMemo(
    () =>
      selectedUnit && selectedPick
        ? draftedUnit(selectedUnit, selectedPick, { models: selectedModels, evaluated: evaluatedPick, repricing: pricePending })
        : selectedUnit,
    [evaluatedPick, pricePending, selectedModels, selectedPick, selectedUnit],
  )
  if (army === 'loading') return <RosterOutline editable={editable} guest={Boolean(guest)} layout={layout} />
  if (army !== 'ready')
    return (
      <ArmyUnavailable
        retired={army === 'replaced'}
        editable={editable}
        onChooseFaction={openSetup}
        onRetry={() => void factionRead.refetch()}
      >
        {setupDialog}
      </ArmyUnavailable>
    )

  const points = frozen ? frozen.points : (priced?.points ?? 0)
  const pointsUnchecked = !frozen && !priced && priceUnanswered && picks.length > 0
  const over = enforces(waivedRules, 'points-limit') && (frozen ? frozen.points > budget : Boolean(priced && priced.points > budget))
  const illegal = !frozen && Boolean(priced && (blockingErrors(priced.errors, waivedRules).length || priced.detachmentError))

  // The shelves draw a card per datasheet; the header counts units by the same fold as the library and the battle.
  const fieldedUnitCount = frozen ? attachedUnitCount(frozen.units) : attachedUnitCount(picks)
  const frozenSelected = frozen && paneIndex !== null ? (frozen.units[paneIndex] ?? null) : null
  // A log written without selections leaves nothing to apply a datasheet to, so its cards open nothing.
  const loadoutAvailable = !frozen || picks.length > 0
  // The units the selected transport starts with whose Scouts move it makes, by where the plan starts them.
  const selectedScoutsFor =
    paneIndex === null ? undefined : frozen ? frozenStarts?.scoutsFor.get(paneIndex) : starts?.scoutsFor?.get(selectedPick?.key ?? -1)
  // A frozen unit its rules version can no longer build reads as the battle recorded it.
  const fieldedFallback = frozenSelected && (priceFailed || (!priceLoading && !pricePending && !selectedUnit)) ? frozenSelected : null
  const selectedUnitUnpriced = paneIndex !== null && !selectedUnit && !fieldedFallback && !frozen && priceUnanswered
  const selectedUnitLoading = paneIndex !== null && !selectedUnit && !fieldedFallback && !selectedUnitUnpriced
  const waivers = waivedFormatRules(limit, waivedRules, pointsBudget)
  // A unit the data requires as Warlord holds the crown, so no other unit can claim it and it cannot be given up.
  const requiredWarlord = units.find((unit) => unit.toggles.some((toggle) => isWarlordToggle(toggle) && toggle.required && toggle.selected))
  const inspectedEntryId = panePreview?.entryId ?? optimisticUnit?.entryId ?? null
  const previewFacts = panePreview && !frozen ? previewFactsOf(panePreview) : undefined
  const referenceRoute = reference?.entryId === inspectedEntryId ? reference.route : undefined
  const limitFailure = priceFailed ? (
    <div role="alert" className="border-b border-edge px-3 py-2 text-xs text-discarded">
      Could not check unit limits.{' '}
      <Button variant="link" size="sm" onClick={() => void retryPrice()}>
        Retry
      </Button>
    </div>
  ) : null
  const picker = (
    <div className="flex h-full flex-col">
      {limitFailure}
      <div className="min-h-0 flex-1">
        <Picker
          enabled={pickerEnabled}
          catalogueId={catalogueId}
          detachmentIds={detachmentIds}
          onAdd={addUnit}
          onApplyLoadout={addLoadout}
          priceLoadouts={priceLoadouts}
          onPreview={previewUnit}
          inRoster={held}
          limits={unitLimits}
          limitUnlocks={limitUnlocks}
          listedAs={listedAs}
          room={room}
          battleSize={limit}
          pointsBudget={pointsBudget}
          waivedRules={waivedRules}
          onWaiveToggle={toggleWaivedRule}
          query={pickerQuery}
          onQueryChange={setPickerQuery}
          active={pickerFilters}
          onFilterToggle={togglePickerFilter}
        />
      </div>
    </div>
  )

  const loadoutCatalogueId = paneIndex === null ? catalogueId : (picks[paneIndex]?.catalogueId ?? catalogueId)
  const datasheetCatalogueId = panePreview?.catalogueId ?? loadoutCatalogueId
  const loadout = selectedUnitUnpriced ? (
    <Problem className="p-3 text-xs text-discarded">
      Could not check this unit, so its loadout can’t be shown. It is still saved.{' '}
      <Button variant="link" size="sm" onClick={() => void retryPrice()}>
        Retry
      </Button>
    </Problem>
  ) : (
    <SelectedLoadout
      key={paneDrawn}
      catalogueId={catalogueId}
      unitCatalogueId={loadoutCatalogueId}
      unit={optimisticUnit}
      loading={selectedUnitLoading}
      ahead={ahead}
      selected={paneIndex}
      custom={selectedPick?.custom}
      picks={positioned}
      detachmentIds={detachmentIds}
      frozen={Boolean(frozen)}
      frozenUnit={frozenSelected}
      fielded={fielding}
      editable={editable}
      building={building}
      customising={customising}
      controlsDisabled={loadoutConstraintsPending}
      battleChoices={`roster:${savedId || draftId}`}
      savedRow={editable || !resolvePersistedRoster ? undefined : savedId}
      edit={edit}
      onEdit={toEdit}
      reminders={building && paneIndex !== null ? reminders.controls : undefined}
      onBases={setPickBases}
      hiddenAttachmentSources={hiddenSources}
      onInspect={inspect}
      onReferenceRoute={setReference}
      detachmentRules={detachmentRules}
      detachmentRuleOwners={ruleOwners}
      scoutsFor={selectedScoutsFor}
    />
  )
  const datasheet = (
    <DatasheetPanel
      catalogueId={datasheetCatalogueId}
      listCatalogueId={catalogueId}
      entryId={panePreview?.entryId ?? selectedUnit?.entryId ?? null}
      detachmentIds={detachmentIds}
      picks={previewPicks ?? positioned}
      pickIndex={panePreview ? (previewPicks ? positioned.length : null) : paneIndex}
      // A preview's pick holds only the default loadout, but the player is choosing whether to take the unit at all.
      everyWeapon={Boolean(panePreview)}
      hiddenAttachmentSources={editable ? hiddenSources : undefined}
      onRelationshipSelect={(entryId, unitName) => inspect(datasheetCatalogueId, entryId, unitName)}
      onReferenceRoute={setReference}
      abilityReminders={building && !panePreview && paneIndex !== null ? reminders.controls : undefined}
      detachmentRules={detachmentRules}
      detachmentRuleOwners={ruleOwners}
      fielded={fielding}
      scoutsFor={panePreview ? undefined : selectedScoutsFor}
    />
  )

  const readRoster: ReadRoster = {
    catalogueId,
    detachments: detachmentIds.flatMap((id) => {
      const detachment = faction?.detachments.find((candidate) => candidate.id === id)
      return detachment ? [{ id, name: detachment.name }] : []
    }),
    offered: faction?.detachments,
    picks: fieldedPicks(positioned, annotated),
    // As the cards name them, so a unit no longer available keeps its name.
    unitNames: picks.map((_, at) => cards.find(({ index }) => index === at)?.name),
  }
  // A list with a unit in a transport waits for the builder's judgement of whether it fits.
  const aboard = starts?.aboard ?? (picks.some((pick) => pick.embarkedIn !== undefined) ? null : new Map<number, Ride>())
  if (overview === 'phases-print')
    return (
      <PhaseSheetPrint
        roster={readRoster}
        title={shownName || 'Roster'}
        facts={[faction?.displayName, readRoster.detachments.map(({ name: each }) => each).join(' + '), `${points} / ${budget} pts`]
          .filter(Boolean)
          .join(' · ')}
        warning={illegal ? 'Resolve roster validation messages before playing this list.' : undefined}
        onClose={() => setOverview(null)}
      />
    )
  if (printInput) return <RosterPrintPack input={printInput} onClose={() => setPrintInput(null)} />

  const variantSetup = {
    factionName: faction?.displayName,
    detachmentName: (id: string) => faction?.detachments.find((entry) => entry.id === id)?.name,
    disposition: variantDisposition ? { id: variantDisposition.id, name: variantDisposition.name } : null,
  }
  const openOther = (target: string, against: string) => variantCompare.seed(target, against)
  const variantMenu =
    savedId && (editable || locked) ? (
      <RosterVariantMenu
        open={savedId}
        variants={variants}
        comparison={variantCompare.comparison}
        status={variantCompare.status}
        comparing={variantCompare.comparing}
        against={variantCompare.against}
        hold={saving}
        onOpenChange={variantCompare.setListing}
        // The unit pane shows one of the two, so comparing puts the history away.
        onToggle={variantCompare.comparing ? variantCompare.stop : () => (history.close(), variantCompare.start())}
        onOpenOther={openOther}
        onCreate={() => actions.createVariant.mutate(savedId)}
        creating={actions.createVariant.isPending}
        onSplit={() => actions.splitVariant.mutate(savedId)}
        splitting={actions.splitVariant.isPending}
      />
    ) : null
  const hasUnits = positioned.length > 0
  // An older battle's copy holds its units without the picks they were built from.
  const showsUnits = frozen ? frozen.units.length > 0 : hasUnits
  // While comparing, the unit pane holds the Variants panel until a unit is chosen; a phone puts it away to read the roster.
  const variantsShown =
    variantCompare.comparing &&
    variantCompare.panelShown &&
    (showing === null || (showing === 'picker' && wideWorkspace) || (showing === 'loadout' && selected === null && !preview))
  const backToVariants = () => {
    closeAllPanes()
    setSelected(null)
    setPreview(null)
    variantCompare.setPanelShown(true)
  }
  // The history holds the unit pane in the same way, and opening it ends a comparison of variants.
  const historyShown =
    history.panelShown &&
    (showing === null || (showing === 'picker' && wideWorkspace) || (showing === 'loadout' && selected === null && !preview))
  const backToHistory = () => {
    if (variantCompare.comparing) variantCompare.stop()
    closeAllPanes()
    setSelected(null)
    setPreview(null)
    history.setPanelShown(true)
  }
  const listBar =
    // An emptied list keeps its variants and history in reach, to bring the units back.
    showsUnits || variantMenu || history.offered ? (
      <RosterListBar
        units={fieldedUnitCount}
        models={
          frozen
            ? frozen.units.reduce((count, unit) => count + unit.models, 0)
            : priced
              ? units.reduce((count, unit) => count + unit.size.models, 0)
              : undefined
        }
        variantMenu={variantMenu}
        historyButton={<HistoryButton history={history} shown={historyShown} onShow={backToHistory} />}
        find={find}
        onFind={showsUnits ? setFind : undefined}
        layout={layout}
        display={
          showsUnits ? (
            <RosterDisplayMenu
              layout={layout}
              compactLoadout={compactLoadout}
              arrangement={arrangement}
              hasAttachedUnits={cards.some((card) => card.attachedTo !== undefined)}
            />
          ) : null
        }
      />
    ) : null
  const paneShown = variantsShown || historyShown

  const recordedUnit = (pick: number) => {
    const at = conversionPick(picks, pick, takenIn)
    return at === undefined ? undefined : units.find((unit) => unit.key === at)
  }

  return (
    <CompactLoadout.Provider value={compactLoadout}>
      <RosterShell saving={saving} saveError={save.isError}>
        <RosterHeader
          name={name}
          nameId="listname"
          onNameChange={editable ? (event) => setName(event.target.value) : undefined}
          maxLength={ROSTER_NAME_MAX_LENGTH}
          placeholder={label || 'Named from what is in it'}
          faction={retiredFaction ?? faction}
          factionLinked={!retiredFaction}
          edition={snapshotEdition}
          factionLoading={!retiredFaction && factionLoading}
          limit={limit}
          pointsBudget={pointsBudget}
          detachments={frozen ? frozen.detachments : readRoster.detachments}
          disposition={frozen ? disposition : priced?.disposition}
          dispositions={frozen ? undefined : priced?.dispositions}
          setupBar={
            frozen || !editable ? undefined : building ? (
              setupBar
            ) : faction ? (
              <RosterReadBar setup={{ ...setup, name: listName }} faction={faction} onChooseDetachments={chooseDetachments} />
            ) : undefined
          }
          setupSwipes
          actions={
            <RosterActionsMenu
              editable={editable}
              locked={locked}
              guest={Boolean(guest)}
              signedIn={Boolean(me)}
              savedId={savedId}
              name={shownName || 'this list'}
              saving={saving}
              building={building}
              hasUnits={hasUnits}
              frozen={Boolean(frozen)}
              pricing={pricePending || priceLoading}
              ownsSaved={ownsSaved}
              discoverySource={discoverySource}
              archived={initial.archived}
              visibility={visibility}
              actions={actions}
              saveToggle={
                // Someone else's list, opened from its link rather than as a battle or event fielded it.
                savedId && resolvePersistedRoster && !editable && !locked && !frozen && !fielded && !guest ? (
                  <SaveListToggle list={{ source: 'community', id: savedId }} name={shownName || 'Roster'} />
                ) : undefined
              }
              onAsk={account.ask}
              onShare={() => setSharing(true)}
              onDelete={() => setDeleting(true)}
              onTestTargets={() => openCombat(0, true)}
              onPlanDeployment={() => setPlanTab('deployment')}
              onPlanReserves={(frozen ? sealedPlan : editable) ? () => setPlanTab('reserves') : undefined}
              reservesPending={!frozen && !planned}
              onPhaseSheet={() => setOverview('phases')}
              onStats={() => setOverview('stats')}
              onReadOnlyMode={setReadOnlyMode}
            />
          }
        >
          <RosterHeaderNotices
            editable={editable}
            locked={locked}
            frozen={Boolean(frozen)}
            savedId={savedId}
            signedInAs={me?.id}
            actions={actions}
            requestRefusal={requestRefusal}
            lentBy={lentBy}
            edition={faction?.edition}
            currentRules={currentRules ? rulesVersionDetails(currentRules).name : null}
            onSetup={chooseDetachments}
            onConvert={editable ? convertSetup : undefined}
            detachmentError={priced?.detachmentError}
            savedAt={conversionRow}
            conversion={{
              unitName: (pick) => {
                const unit = recordedUnit(pick)
                // A unit the price could only name by its entry ID has no name to show.
                return unit && !unit.unnamed ? unit.name : undefined
              },
              hasCard: (pick) => recordedUnit(pick) !== undefined,
              dispositionName: (id) => factionDisposition(faction, id)?.name,
              retiredName: (entryId) => priced?.errors.find((error) => error.entryId === entryId)?.entryName,
              playing: priced ? { disposition: priced.disposition, choices: priced.dispositions } : undefined,
            }}
            onSelectUnit={(pick) => {
              const at = conversionPick(picks, pick, takenIn)
              if (at !== undefined) selectUnitNow(at)
            }}
            carrierChecks={cards.flatMap((card) => {
              const check = checks[card.index]
              return check ? [{ unit: card.name, check }] : []
            })}
          />

          {setupDialog}
        </RosterHeader>

        {variantCompare.comparing ? (
          <CompareStrip
            open={savedId ?? ''}
            variants={variants}
            against={variantCompare.against}
            onAgainst={variantCompare.setAgainst}
            // A unit's card or a datasheet in the pane, or a phone's pane put away, leaves the strip a way back to the panel.
            panelShown={variantsShown}
            onShowPanel={backToVariants}
            onDone={variantCompare.stop}
            status={variantCompare.status}
            onRetry={variantCompare.retry}
          />
        ) : null}
        <VersionStrip history={history} historyShown={historyShown} onShowHistory={backToHistory} />
        <RestoreVersionDialog history={history} />

        <div className="hidden px-3 py-2 text-xs print:block">
          <p>
            {guest ? 'Draft on this device' : 'Roster'} · {points}/{budget} points
          </p>
          {!frozen && illegal ? <p>Resolve roster validation messages before playing this roster.</p> : null}
          {!frozen && over ? <p>Over the points limit.</p> : null}
          {!frozen && priced?.unhandled.length ? (
            <p>Some restrictions could not be checked. Read the source rules before playing.</p>
          ) : null}
          {waivedRules.length ? <p>Some construction rules are waived; check the roster setup.</p> : null}
        </div>

        <RosterBody threeColumn={editable}>
          {editable ? (
            <div className="contents roster-wide:flex roster-wide:min-h-0 roster-wide:min-w-0">
              <Pane
                variant="picker"
                handle={pickerPane}
                open={pickerOpen}
                drawer={!wideWorkspace}
                title="Add units"
                tools={
                  wideWorkspace ? undefined : (
                    <PickerPoints
                      loading={rosterLoading}
                      points={points}
                      limit={budget}
                      over={over}
                      outOfDate={priceOutOfDate}
                      unchecked={pointsUnchecked}
                    />
                  )
                }
                onClose={closePane}
                actions={
                  selected !== null && pickUnits[selected] ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setPreview(null)
                        setShowing('loadout')
                        if (selected !== null && picks[selected]) {
                          updateLoadoutHistory({ workspace: workspacePath, pane: 'loadout', selectedKey: picks[selected].key })
                        }
                      }}
                    >
                      <SlidersHorizontal /> Loadout
                    </Button>
                  ) : null
                }
              >
                {pickerDrawn ? picker : null}
              </Pane>
            </div>
          ) : null}

          <PricedMenu value={pricedMenu}>
            <ListBar value={listBar}>
              <RosterUnitShelves
                cards={cards}
                arrangement={arrangement}
                layout={layout}
                frozen={frozen}
                frozenStarts={frozenStarts?.tags}
                picks={picks}
                checks={checks}
                units={units}
                catalogueId={catalogueId}
                factions={factionIndex?.factions}
                relationships={cardRelationships}
                selected={selected}
                loadoutAvailable={loadoutAvailable}
                editable={editable}
                building={building}
                loading={rosterLoading}
                priceFailed={!frozen && priceUnanswered}
                onRetryPrice={askPriceAgain}
                showReadiness={Boolean(me && !frozen && !guest && !print)}
                reminderCounts={reminders.countsByUnit}
                onPress={loadoutInline ? undefined : prepareUnit}
                onSelect={selectUnit}
                onRemove={drop}
                onDuplicate={duplicate}
                onSaveLoadout={guest ? askForLoadoutAccount : me ? openSaveLoadout : undefined}
                onSaveAttachedUnit={guest ? askForLoadoutAccount : me ? openSaveAttachedUnit : undefined}
                onDetach={detach}
                onReport={reportUnit}
                onCustomise={customise}
                onRemoveCustom={removeCustom}
                onAttach={attach}
                onStartIn={startIn}
                startsPending={startsPending}
                onChooseUnit={showPicker}
                onReselect={pricePending ? undefined : edit.reselect}
                canReselect={edit.canReselect}
                marks={history.open ? history.marks : variantCompare.marks}
                found={found}
              />
            </ListBar>
          </PricedMenu>

          {loadoutAvailable ? (
            <Pane
              variant="loadout"
              handle={loadoutPane}
              closes={!paneShown}
              open={paneShown || (showing === 'loadout' && Boolean(selected !== null || preview))}
              threeColumn={editable}
              customising={!paneShown && customising && !panePreview}
              title={
                historyShown
                  ? 'Version history'
                  : variantsShown
                    ? 'Variants'
                    : (panePreview?.name ?? frozenSelected?.name ?? selectedUnit?.name ?? 'Unit')
              }
              ariaLabel={historyShown ? 'Version history' : variantsShown ? 'Variants' : panePreview ? 'Datasheet' : 'Loadout'}
              backLabel={
                paneShown ? undefined : paneHistory?.pane === 'loadout' && paneHistory.returnToPicker ? 'Back to units' : undefined
              }
              onClose={
                historyShown
                  ? // Put away while a version is chosen, so the roster shows its changes; otherwise it closes the history.
                    () => (history.viewing ? history.setPanelShown(false) : history.close())
                  : variantsShown
                    ? () => variantCompare.setPanelShown(false)
                    : closePane
              }
              actions={
                paneShown ? undefined : (
                  <>
                    {variantCompare.comparing ? (
                      <Button variant="ghost" size="xs" onClick={backToVariants}>
                        <ArrowLeft aria-hidden /> Variants
                      </Button>
                    ) : history.open ? (
                      <Button variant="ghost" size="xs" onClick={backToHistory}>
                        <ArrowLeft aria-hidden /> History
                      </Button>
                    ) : null}
                    <LoadoutPaneActions
                      preview={panePreview}
                      building={building}
                      canAdd={panePreview !== null && canAddCopy(panePreview.entryId, held[panePreview.entryId] ?? 0, unitLimits)}
                      previewFacts={previewFacts}
                      onAdd={(entryId) => panePreview && addUnit(entryId, panePreview.name)}
                      pickBases={pickBases}
                      unit={optimisticUnit}
                      frozenUnit={frozenSelected}
                      selected={paneIndex}
                      requiredWarlord={requiredWarlord}
                      edit={edit}
                      onEdit={toEdit}
                      custom={frozenSelected ? Boolean(frozenSelected.custom) : shownCustom(selectedPick ?? undefined)}
                      customisation={
                        paneIndex === null
                          ? undefined
                          : frozen
                            ? // A frozen list's picks keep each customisation whole, so its cost reads as customised too.
                              { custom: selectedPick?.custom }
                            : {
                                custom: selectedPick?.custom,
                                // After a failed price the kept one may be for other models or wargear, so its points take no typed total.
                                onChange: customising && !priceOutOfDate ? (custom) => edit.customise(paneIndex, custom) : undefined,
                                settled: !pricePending,
                              }
                      }
                      onDone={customising && !panePreview ? doneCustomising : undefined}
                    />
                  </>
                )
              }
              tools={
                paneShown ? undefined : (
                  <LoadoutPaneTools
                    frozen={Boolean(frozen)}
                    preview={panePreview}
                    selected={paneIndex}
                    combatDisabled={!selectedUnit}
                    onCombat={(pickIndex) => openCombat(pickIndex, false)}
                    showReference={Boolean(inspectedEntryId)}
                    referenceRoute={referenceRoute}
                    unitName={panePreview?.name ?? frozenSelected?.name ?? selectedUnit?.name}
                    compactLoadout={building && !panePreview && paneIndex !== null ? compactLoadout : undefined}
                    annotations={
                      building && !panePreview && paneIndex !== null && selectedPick
                        ? {
                            nickname: selectedPick.nickname,
                            note: selectedPick.note,
                            onChange: (field, value) => edit.annotate(paneIndex, field, value),
                          }
                        : undefined
                    }
                  />
                )
              }
            >
              {historyShown ? (
                <VersionHistoryPane history={history} setup={variantSetup} />
              ) : variantsShown ? (
                <VariantsPanel
                  open={savedId ?? ''}
                  variants={variants}
                  comparison={variantCompare.comparison}
                  status={variantCompare.status}
                  against={variantCompare.against}
                  hold={saving}
                  differences={differences}
                  setup={variantSetup}
                  onShowOpen={variantCompare.inline ? undefined : () => variantCompare.setPanelShown(false)}
                  onOpenOther={openOther}
                />
              ) : panePreview ? (
                <>
                  {limitFailure}
                  {datasheet}
                </>
              ) : fieldedFallback ? (
                <FieldedUnit unit={fieldedFallback} />
              ) : building && paneIndex !== null && checks[paneIndex] ? (
                <>
                  <CarrierCheckStrip check={checks[paneIndex]} onKeep={() => edit.keepCarrier(paneIndex)} />
                  {loadout}
                </>
              ) : retiredFaction && selectedUnit ? (
                <>
                  <p className="border-b border-edge px-3 py-2 text-xs text-dim">
                    Datasheet shown on the current rules{faction?.edition ? ` (${faction.edition.name})` : ''}
                  </p>
                  {loadout}
                </>
              ) : (
                loadout
              )}
            </Pane>
          ) : null}
        </RosterBody>

        <RosterBuilderFooter
          loading={rosterLoading}
          over={over}
          illegal={illegal}
          points={points}
          limit={budget}
          outOfDate={priceOutOfDate}
          unchecked={pointsUnchecked}
          hasUnits={Boolean(cards.length)}
          editable={editable}
          onAddUnits={showPicker}
          saveFailed={save.isError}
          saving={save.isPending}
          onRetrySave={() => save.mutate()}
          // The draft follows every edit, so this hands over the one on screen rather than the last settled one.
          onSave={
            guest
              ? () => {
                  if (!guest.onDraftChange(draft)) return
                  posthog.capture('guest_roster_save_started', { unit_count: attachedUnitCount(picks) })
                  guest.onSave()
                }
              : undefined
          }
          errors={priced?.errors ?? []}
          waivedRules={waivedRules}
          onResetOptions={pricePending ? undefined : edit.resetUnavailable}
          onChooseDetachments={chooseDetachments}
          unhandled={priced?.unhandled ?? []}
          waivers={waivers}
          frozen={Boolean(frozen)}
          sealedEventWarning={
            (editable || locked) && savedId && me ? (
              <>
                <OutdatedSealedEventRosters rosterId={savedId} saved={!save.isPending && applied()} />
                <DueSealedEventRosters limit={limit} pointsBudget={pointsBudget} saved={!save.isPending && applied()} />
              </>
            ) : null
          }
        />
        <RosterShareDialog open={sharing} onClose={() => setSharing(false)} {...rosterShare} />
        <RosterExportDialogs exported={actions.exported} onClose={actions.closeExport} />
        <RosterExchangeDialog exchange={actions.exchangeCode} onClose={actions.closeExchange} />
        {removeDialog}
        {account.prompt}
        {savedId && (editable || locked) && !guest ? (
          <RosterLoanDialog rosterId={savedId} open={lending} onClose={() => setLending(false)} />
        ) : null}
        {ownsSaved ? (
          <ConfirmDialog
            open={deleting}
            title={`Delete ${shownName || 'this roster'}?`}
            description="This removes the saved roster for good. Frozen copies in battles and hidden-list games are kept."
            cancel="Keep roster"
            confirm="Delete roster"
            pendingLabel="Deleting…"
            destructive
            pending={removeRoster.isPending}
            error={removeRoster.error}
            onClose={() => setDeleting(false)}
            onConfirm={() => removeRoster.mutate()}
          />
        ) : null}
        {savingLoadout !== null && picks[savingLoadout.index] ? (
          <SaveLoadoutDialog
            picks={picks}
            units={pickUnits}
            index={savingLoadout.index}
            whole={savingLoadout.whole}
            catalogueId={catalogueId}
            onClose={() => setSavingLoadout(null)}
          />
        ) : null}
        {simulator}
        {/* Reserves close when the list stops being the player's to edit, such as when it is locked on another device. */}
        {planTab && !frozen && (planTab === 'deployment' || editable) ? (
          <PlanDeploymentDialog
            // A placeholder price stands for picks by datasheet alone, so the planner waits for the real one rather than
            // prune placements against a deleted squad's bases.
            roster={{ catalogueId, detachmentIds, picks: positioned, nicknames, units: priced && !pricePending ? units : undefined }}
            priceFailed={priceFailed}
            disposition={priced?.disposition ?? disposition}
            dispositions={priced?.dispositions}
            plans={deploymentPlans}
            starts={plannedOffBoard}
            reserves={editable ? reservesPlan : undefined}
            tab={planTab}
            onTab={setPlanTab}
            onClose={() => setPlanTab(null)}
          />
        ) : null}
        {planTab === 'reserves' && frozen && sealedPlan ? (
          <PlanReservesDialog
            units={frozen.units}
            reserveLimit={sealedPlan.reserveLimit}
            busy={sealedPlan.saving}
            inBattle={sealedPlan.inBattle}
            onStart={(row, start) => {
              const { [row.unitKey]: _was, ...rest } = entryPlanOf(frozen.units)
              sealedPlan.save(start ? { ...rest, [row.unitKey]: start } : rest)
            }}
            onClose={() => setPlanTab(null)}
          />
        ) : null}
        {overview === 'phases' ? (
          <PhaseSheetDialog roster={readRoster} onPrint={() => setOverview('phases-print')} onClose={() => setOverview(null)} />
        ) : null}
        {overview === 'stats' ? (
          <RosterStatsDialog
            roster={{
              ...readRoster,
              factionName: faction?.displayName,
              limit,
              points,
              units,
              cards,
              embarks:
                aboard &&
                picks.map(({ key }) => {
                  const ride = aboard.get(key)
                  return ride && { transport: picks.findIndex((pick) => pick.key === ride.transport), name: ride.name }
                }),
              drops: aboard && rosterDrops(picks, (key) => aboard.has(key)),
            }}
            onTestTargets={() => {
              setOverview(null)
              openCombat(0, true)
            }}
            onClose={() => setOverview(null)}
          />
        ) : null}
        {reminders.dialog}
      </RosterShell>
    </CompactLoadout.Provider>
  )
}
