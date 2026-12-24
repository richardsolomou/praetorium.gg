import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CompactLoadout } from './builder/compactLoadout'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { ArrowLeft, SlidersHorizontal } from 'lucide-react'
import { posthog } from 'posthog-js'
import {
  type ComponentProps,
  type ComponentType,
  createElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnitCount, attachmentHost } from '../../../core/attachedUnits'
import type { BuiltRoster, FormatRuleId, Secondary, Stratagem } from '../../../core/battle'
import { enforces, type OptionalRuleId, ROSTER_NAME_MAX_LENGTH, waivedFormatRules } from '../../../core/battle'
import type { RosterPick } from '../../../core/roster'
import { useAbilityReminders } from './useAbilityReminders'
import type { RosterSource, RosterVisibility } from '../../../core/savedRoster'
import type { Datasheet } from '../../../contracts/catalogue'
import { rosterMatchup, type SimulatorRosterSource } from '../../../contracts/simulatorState'
import { factionIndexQuery, factionQuery, type Fielded, meQuery, setupPriceQuery, unitsQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { DatasheetPanel } from './builder/DatasheetPanel'
import { Loadout } from './builder/Loadout'
import { changedDraftSpreadCounts, changedDraftVsCounts, withDraftSpreadCounts } from './builder/loadoutModel'
import { Picker, type PickerFilter } from './builder/Picker'
import { shownKind } from './builder/pickerRows'
import { NON_MATCHED_PLAY_KINDS } from '../../../core/name'
import { keepHiddenDatasheetSources, useHiddenDatasheetSources } from '../../datasheetSources'
import { SaveLoadoutDialog } from './builder/SaveLoadoutDialog'
import { Pane } from './builder/Pane'
import { useRosterPanes } from './builder/useRosterPanes'
import { UnitPhoto } from './builder/UnitPhoto'
import { detachmentRuleOwners, useDetachmentRules } from './builder/useDetachmentRules'
import { canAddCopy, draftModelKinds, draftModels, heldCopies, unitLimitMessage, usePicks } from './builder/usePicks'
import type { RosterSetup, RosterSetupFaction } from './RosterSetupDialog'
import { RosterExportDialog } from './RosterExportDialog'
import { RosterExchangeDialog } from './RosterExchangeDialog'
import { type RosterShareChoices, RosterShareDialog } from './RosterShareDialog'
import { useOrigin } from '../../useOrigin'
import { RosterLoanDialog } from './RosterLoanDialog'
import { SaveListToggle } from './SaveListToggle'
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
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { type CatalogueEdition, rulesVersionDetails, rulesVersionLabel } from '../../../core/catalogueEdition'
import { reportDataProblem } from '../feedback/support'
import { Problem } from '../../components/Problem'
import { armyAvailability } from './armyAvailability'
import { RosterPrintPack, type RosterPrintInput } from './RosterPrintPack'
import { PhaseSheetDialog } from './PhaseSheetDialog'
import { PhaseSheetPrint } from './PhaseSheetPrint'
import { RosterStatsDialog } from './RosterStatsDialog'
import type { ReadRoster } from './useRosterReading'
import { rosterDrops } from '../../../core/rosterStats'
import { fieldedPicks, type CombatRoster } from '../simulator/useCombatant'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useAccountPrompt } from './AccountPrompt'
import { toggled, withMember } from '../../../core/collections'
import { usePrintWhenReady } from './usePrintWhenReady'
import { factionDisposition } from '../../components/rosterSetup'
import { pointsOver } from './builder/PointsChip'
import { useRosterAutosave } from './useRosterAutosave'
import { useDeviceCopyTakenIn } from './useDeviceCopyTakenIn'
import { useRosterPrice } from './useRosterPrice'
import { useRosterActions } from './useRosterActions'
import { useRosterEdits } from './useRosterEdits'
import { toast } from 'sonner'
import { RosterActionsMenu } from './RosterActionsMenu'
import { PlanDeploymentDialog } from './PlanDeploymentDialog'
import { useDeploymentPlans } from './useDeploymentPlans'
import { RosterHeaderNotices } from './RosterHeaderNotices'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT, type OnboardingFocus } from '../onboarding/onboarding'
import { conversionPick, useConversionRow } from './RosterConversionChanges'
import { carrierChecks, CarrierCheckStrip } from './carrierCheck'
import { rosterCards, RosterUnitShelves } from './RosterUnitShelves'
import { RemoveCustomisation, useCustomiseMode } from './builder/CustomUnit'
import { shownCustom } from './customUnitPicks'
import { paneCustomStats } from './customUnitEdits'
import { LoadoutPaneActions, LoadoutPaneTools } from './LoadoutPaneActions'
import type { PickBases } from './builder/BaseSizes'
import { useCompactLoadout, useRosterArrangement, useRosterLayout } from './rosterArrangement'
import { FieldedUnit } from './FieldedUnit'
import { useRosterSetupEditor } from './useRosterSetupEditor'
import { useReminderEditor } from './useReminderEditor'
import { ArmyUnavailable } from './ArmyUnavailable'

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
    /** When the server wrote this copy; a list nobody has saved has none. */
    updatedAt?: number
    archived?: boolean
  }
  /** `initial` is a copy an older app left on this device, without the customisations the server kept. */
  olderCopy?: boolean
  initialFaction?: RosterSetupFaction | null
  snapshotEdition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'> | null
  /**
   * A list as a battle froze it.
   *
   * The cards, the total and the detachments are the ones that were fielded rather
   * than whatever the catalogue says today, and the price is only asked for when a
   * unit is opened — a frozen list may be read on an instance that cannot price it
   * at all.
   */
  frozen?: FrozenRoster
  /**
   * The faction a battle froze with an army whose rules version has since retired. The header names it, unlinked, since
   * its reference pages left with the version; the catalogue now serves the army's IDs on the current rules, so an opened
   * unit is read there, and the pane says so.
   */
  retiredFaction?: PresentedFaction
  /** The owner's variant group this list belongs to, the base first. */
  variants?: readonly RosterVariant[]
  /** How this variant's saved row differs from its base's. */
  differences?: NamedRosterDifferences | null
  /** The friend lending this reader the roster, who can take it back or have it returned. */
  lentBy?: { id: string; name: string } | null
  editable?: boolean
  /** The owner's own lock: the list reads as it does to anyone else, while unlocking and copying stay on offer. */
  locked?: boolean
  print?: boolean
  /** A list as a battle or sealed event holds it, which its reader may open even when the saved roster is private. */
  fielded?: boolean
  /** Another player's list, which the standalone simulator can reopen, so Simulate defends with it there. */
  simulatorSource?: SimulatorRosterSource
  /** Resolve read-only details by saved id; false when the supplied picks are themselves the snapshot. */
  resolvePersistedRoster?: boolean
  /**
   * A visitor's list, which no account holds yet.
   *
   * Every draft goes to `onDraftChange` instead of the server, and saving it is
   * `onSave`'s: the one thing a visitor cannot do here is keep the list.
   */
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
const NO_VARIANTS: readonly RosterVariant[] = []
/** The whole simulator, which a roster needs only once a player opens it. */
const loadCombatDialog = () => import('../simulator/RosterCombatDialog').then((module) => module.RosterCombatDialog)
type CombatDialogProps = ComponentProps<Awaited<ReturnType<typeof loadCombatDialog>>>

/** Leaves Read for Edit, and says so, when the player adds a unit to a list they are reading. */
function switchToEditToAdd(unitName: string) {
  writeStoredValue(READ_ONLY_PREFERENCE, 'false')
  announceSwitchToEdit(unitName)
}

function announceSwitchToEdit(unitName: string) {
  toast(`Switched to Edit to add ${unitName}`, { id: 'switched-to-edit', duration: 3000 })
}

/**
 * Building a list from the catalogue rather than pasting one.
 *
 * Three panes: the book on the left, the roster in the middle, the selected unit's
 * loadout on the right. On a phone the roster is the whole screen and the other two
 * arrive as sheets, because the roster is the thing being read and the other two are
 * things being done to it.
 *
 * The price and the legality both come from the server, because the catalogue is
 * 90MB and the browser has no business holding it.
 */
export function ListBuilder({
  prep,
  initial,
  olderCopy,
  initialFaction,
  snapshotEdition,
  frozen,
  retiredFaction,
  variants = NO_VARIANTS,
  differences = null,
  lentBy = null,
  editable = true,
  locked = false,
  print = false,
  fielded = false,
  simulatorSource,
  resolvePersistedRoster = true,
  guest,
  requested,
}: Props) {
  const navigate = useNavigate()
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
  const previewLimitId = useId()
  const abilityAlerts = useAbilityReminders(Boolean(guest))
  const [combatRoster, setCombatRoster] = useState<CombatRoster | null>(null)
  const [CombatDialog, setCombatDialog] = useState<ComponentType<CombatDialogProps> | null>(null)
  const [compareTargets, setCompareTargets] = useState(false)
  const [reference, setReference] = useState<{ entryId: string; route: Datasheet['referenceRoute'] | undefined } | null>(null)
  const [lending, setLending] = useState(false)
  const [planning, setPlanning] = useState(false)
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
    workspaceMeasured,
    paneHistory,
    closePane,
    closeAllPanes,
    openPicker,
    updateLoadoutHistory,
  } = useRosterPanes({ path, workspacePath, picks })
  // A phone's pane covers the roster's header, where the roster guide ends on the actions menu, so the guide reaching it
  // puts the pane away, as the battle screen turns to the side its guide points at.
  useEffect(() => {
    if (wideWorkspace || showing === null) return
    const reveal = (event: Event) => {
      if ((event as CustomEvent<OnboardingFocus | undefined>).detail?.step === 'roster-actions') closeAllPanes()
    }
    window.addEventListener(ONBOARDING_FOCUS_EVENT, reveal)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, reveal)
  }, [closeAllPanes, showing, wideWorkspace])
  const [pickerQuery, setPickerQuery] = useState('')
  const [localPickerFilters, setLocalPickerFilters] = useState<Set<PickerFilter>>(new Set())
  const hiddenSources = useHiddenDatasheetSources()
  const pickerFilters = useMemo(
    () => new Set<PickerFilter>([...localPickerFilters, ...NON_MATCHED_PLAY_KINDS.filter((kind) => !hiddenSources.has(kind))]),
    [localPickerFilters, hiddenSources],
  )
  const factionRead = useQuery({
    ...factionQuery(catalogueId),
    enabled: Boolean(catalogueId) && initialFaction?.id !== catalogueId,
  })
  const { isLoading: factionLoading } = factionRead
  const faction = factionRead.data ?? (initialFaction?.id === catalogueId ? initialFaction : null)
  const detachmentRules = useDetachmentRules(catalogueId, faction?.detachments, detachmentIds)
  const ruleOwners = detachmentRuleOwners(catalogueId, faction)
  const currentRules = currentRulesFor(catalogueId, factionIndex?.factions ?? [])
  // Read simplifies the owner's roster cards and loadouts without taking away
  // their unit picker. Other readers still get the roster without builder controls.
  // Storage holds the only copy of the choice, so a roster opens in the mode last chosen.
  const viewPreferred = useStoredValue(READ_ONLY_PREFERENCE) === 'true'
  const building = editable && !viewPreferred
  const arrangement = useRosterArrangement()
  const layout = useRosterLayout()
  const compactLoadout = useCompactLoadout()
  const frozenReference = Boolean(frozen) || (!editable && !resolvePersistedRoster)
  const pickerOpen = editable && (wideWorkspace || showing === 'picker')
  const pickerEnabled = workspaceMeasured && pickerOpen

  const savedId = initial.id
  // Plans are saved to the signed-in player's account against a saved roster; a draft or a guest plans in memory only.
  const { plans: deploymentPlans, ownSave: keepPlansThroughSave } = useDeploymentPlans(
    savedId && me && !guest ? savedId : undefined,
    planning,
    picks,
    takenIn,
  )
  // An unsaved list has no id, so its in-battle picks belong to this open builder alone.
  const draftId = useId()

  const setReadOnlyMode = (next: boolean) => {
    writeStoredValue(READ_ONLY_PREFERENCE, String(next))
    // Viewing is reading the list as anybody else would, and the picker is not part of that.
    if (next && showing === 'picker') closePane()
  }
  const toggleWaivedRule = useCallback(
    (rule: FormatRuleId) => setSetup((current) => ({ ...current, waivedRules: withMember(current.waivedRules, rule) })),
    [],
  )
  const togglePickerFilter = useCallback(
    (filter: PickerFilter) => {
      if (filter === 'legends' || filter === 'crucible') keepHiddenDatasheetSources(toggled(hiddenSources, filter))
      else setLocalPickerFilters((current) => toggled(current, filter))
    },
    [hiddenSources],
  )

  const listName = name.trim()
  const { draft, storedPrep, save, saving, applied, markSaved } = useRosterAutosave({
    initial,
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
      // The roster's own setup save, written to this device, can arrive here before the save returns: its units are still
      // the ones the planner placed. Any other row, such as another tab's save in the meantime, starts the plans over.
      if (pendingSetupKey === draftKey(savedDraft(initial, prep))) keepPlansThroughSave()
      resetPicks(initial.picks)
      adoptSetup(rosterSetupOf(initial))
      setSavedPrep(prep)
    },
  })

  const account = useAccountPrompt()
  const variantDisposition = factionDisposition(faction, disposition)

  const deviceCopyTakenIn = useDeviceCopyTakenIn(me && editable && !guest ? savedId : undefined, initial.updatedAt)
  const fielding: Fielded = frozen ? { at: frozen.fieldedAt } : false
  const price = useRosterPrice({ setup, picks, positioned, editable, frozen: fielding, selected, setPicks, settles: deviceCopyTakenIn })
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
    evaluatedPicks,
  } = price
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
      picks: annotated,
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
    onExport: () => take.mutate(),
    exporting: take.isPending || !positioned.length,
    onExchange: () => exchange.mutate(),
    exchanging: exchange.isPending || !positioned.length,
    onPrint: frozenReference ? () => window.print() : preparePrint,
    printDisabled: !frozenReference && (!priced || pricePending || priceLoading),
  }
  const rosterLoading = !frozen && priceLoading && picks.length > 0
  // Read shows a unit's size and loadout without the controls that change them, so the pencils beside them switch to
  // Edit, and so does adding a unit: a player adding to the list is building it, and gets the stepper and choices.
  const reading = editable && !building
  // A datasheet a reference page asked to add switches too, as it is added; the notice names the unit once the new
  // pick has read its datasheet, since the request carries only its entry. It reads the stored preference rather than
  // `reading`, because a page opened on the request can add before hydration hands the stored Read to the render.
  const switchedToAdd = useRef<string | null>(null)
  const onRequestedAdd = useCallback(
    (entryId: string) => {
      if (!editable || readStoredValue(READ_ONLY_PREFERENCE) !== 'true') return
      writeStoredValue(READ_ONLY_PREFERENCE, 'false')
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
  const { edit, embarks, frozenEmbarks, drop, add, applyLoadout, duplicate, join, embark, requestRefusal } = useRosterEdits({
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
  const toEdit = reading ? () => setReadOnlyMode(false) : undefined
  // Stable while the mode holds, as `add` is, so a keystroke in the picker's search does not redraw every row it lists.
  const addUnit = useCallback(
    (entryId: string, unitName: string) => {
      if (reading) switchToEditToAdd(unitName)
      add(entryId)
    },
    [add, reading],
  )
  const addLoadout = useCallback(
    (loadout: readonly RosterPick[], loadoutName: string) => {
      if (reading) switchToEditToAdd(loadoutName)
      applyLoadout(loadout)
    },
    [applyLoadout, reading],
  )
  const priceLoadouts = useCallback((loadouts: readonly RosterPick[]) => setupPriceQuery(setup, loadouts), [setup])
  const inspect = useCallback(
    (previewCatalogueId: string, entryId: string, unitName: string) => {
      const nextPreview = { catalogueId: previewCatalogueId, entryId, name: unitName }
      setPreview(nextPreview)
      setSelected(null)
      setShowing('loadout')
      updateLoadoutHistory({ workspace: workspacePath, pane: 'loadout', preview: nextPreview })
    },
    [setPreview, setSelected, setShowing, updateLoadoutHistory, workspacePath],
  )
  const previewUnit = useCallback((entryId: string, unitName: string) => inspect(catalogueId, entryId, unitName), [catalogueId, inspect])
  // A preview reads as the list's next pick, so it shows what the detachment and the list would give it.
  // A full list has no room for one more, so its preview goes without.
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
  const factions = factionIndex?.factions
  const selection = useRef({ picks, updateLoadoutHistory, workspacePath, units: pickUnits, faction, factions })
  useLayoutEffect(() => {
    selection.current = { picks, updateLoadoutHistory, workspacePath, units: pickUnits, faction, factions }
  }, [picks, updateLoadoutHistory, workspacePath, pickUnits, faction, factions])
  const detach = useCallback((index: number) => join(index, undefined), [join])
  const attach = useCallback(
    (index: number, direction: AttachDirection, choice: AttachChoice) => {
      const { picks: currentPicks } = selection.current
      const key = currentPicks[index]?.key
      if (key === undefined) return
      if (choice.kind === 'new') add(choice.entryId, direction === 'join' ? { joinedBy: key } : { joins: key })
      else if (direction === 'join') join(index, choice.key)
      else {
        const joiner = currentPicks.findIndex((pick) => pick.key === choice.key)
        join(joiner, key)
      }
    },
    [add, join],
  )
  const selectUnit = useCallback(
    (index: number) => {
      setPreview(null)
      setSelected(index)
      setShowing('loadout')
      // The roster guide's loadout steps need a unit open, so choosing one is how its unit card step carries on.
      advanceOnboarding('roster-editor', 'roster-unit-card', 'roster-attach')
      const { picks: currentPicks, updateLoadoutHistory: updateHistory, workspacePath: currentWorkspace } = selection.current
      const selectedKey = currentPicks[index]?.key
      if (selectedKey !== undefined) updateHistory({ workspace: currentWorkspace, pane: 'loadout', selectedKey })
    },
    [setPreview, setSelected, setShowing],
  )
  /**
   * The unit's menu turns customise mode on and opens its pane, at its top. The mode is the open pane's, never the
   * unit's: turning it on writes nothing, and a customised unit opens again as its readers see it. Read, a frozen list or
   * a list taken in afresh ends it too. Further controls for the customisation hang on `customising`, never on
   * `pick.custom`, which a customised unit keeps outside the mode.
   */
  const {
    customising,
    start: startCustomising,
    done: doneCustomising,
  } = useCustomiseMode(
    building && !frozen && showing === 'loadout' && preview === null && selected !== null ? picks[selected]?.key : undefined,
    takenIn,
  )
  // The pane keeps its scroll from unit to unit, so the browser holds a section in place as the next unit's datasheet
  // replaces the last. The menu's Customise on a unit the pane isn't showing draws the pane afresh instead, at its top,
  // where the statline it changes first sits.
  const [paneDrawn, setPaneDrawn] = useState(0)
  // Read from a ref so the menu's handlers keep one identity as the selection moves, and the unit cards they reach
  // aren't drawn again on every selection.
  const pane = useRef({ selected, showing, preview, takenIn })
  useLayoutEffect(() => {
    pane.current = { selected, showing, preview, takenIn }
  }, [selected, showing, preview, takenIn])
  const customise = useCallback(
    (index: number) => {
      const key = selection.current.picks[index]?.key
      if (key === undefined) return
      const { selected: open, showing: view, preview: previewing } = pane.current
      if (index !== open || view !== 'loadout' || previewing !== null) setPaneDrawn((drawn) => drawn + 1)
      selectUnit(index)
      startCustomising(key)
    },
    [selectUnit, startCustomising],
  )
  // The unit's menu asks before removing a customisation. Asked while that unit is open in customise mode, the mode and
  // the pane stay, showing it as printed, and focus goes back to the menu's button.
  const [removingCustom, setRemovingCustom] = useState<{ key: number; takenIn: number } | null>(null)
  // A list taken in afresh numbers its units anew, so the key asked about may since name another unit.
  const removingAt = removingCustom && removingCustom.takenIn === takenIn ? picks.findIndex((pick) => pick.key === removingCustom.key) : -1
  const removeCustom = useCallback(
    (index: number) => {
      const key = selection.current.picks[index]?.key
      if (key !== undefined) setRemovingCustom({ key, takenIn: pane.current.takenIn })
    },
    [setRemovingCustom],
  )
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
  const { data: attachCandidates } = useQuery({
    ...unitsQuery(catalogueId, limit, waivedRules, detachmentIds),
    enabled: building && workspaceMeasured && Boolean(catalogueId),
    placeholderData: keepPreviousData,
  })
  const budget = pointsBudget ?? limit
  const room = priced && enforces(waivedRules, 'points-limit') ? budget - priced.points : null
  const attachDiscovery = useMemo(
    () =>
      attachCandidates
        ? {
            candidates: attachCandidates.filter((unit) => !unit.listedAs && shownKind(unit.nonMatchedPlay, pickerFilters)),
            held,
            limits: unitLimits,
            unlocks: limitUnlocks,
            room,
          }
        : null,
    [attachCandidates, pickerFilters, held, limitUnlocks, unitLimits, room],
  )
  const cardRelationships = useCardRelationships(picks, pickUnits, attachDiscovery, embarks)
  const listFrozen = Boolean(frozen)
  const pricedMenu = useCallback(
    (entryId: string) => ({
      canDuplicate: !listFrozen && !pricePending && canAddCopy(entryId, held[entryId] ?? 0, unitLimits),
      duplicateLimit: listFrozen ? null : unitLimitMessage(entryId, held[entryId] ?? 0, unitLimits, limitUnlocks),
      canSave: !pricePending,
    }),
    [held, limitUnlocks, listFrozen, pricePending, unitLimits],
  )
  const { openSetup, convertSetup, setupDialog, pendingSetupKey } = useRosterSetupEditor({
    workspacePath,
    editable,
    guest,
    savedId,
    setup,
    listName,
    label,
    faction,
    factions: factionIndex?.factions ?? [],
    hasUnits: Boolean(picks.length),
    draft,
    saving,
    markSaved,
    adopt: (saved, nextPicks, nextPrep) => {
      keepPlansThroughSave()
      resetPicks(nextPicks)
      adoptSetup(saved)
      setSavedPrep(nextPrep)
    },
    onFactionChanged: () => setSelected(null),
  })

  // A frozen list carries everything its cards print, which is what lets an opponent
  // read it on an instance that has never loaded this catalogue.
  const army = frozen
    ? 'ready'
    : armyAvailability(
        catalogueId,
        { status: factionRead.status, faction },
        factionIndex?.factions.map((candidate) => candidate.id),
      )
  const settledErrors = priced && !pricePending ? priced.errors : null
  const cards = useMemo(() => rosterCards(frozen, units, picks, settledErrors), [frozen, units, picks, settledErrors])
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
  const illegal = !frozen && Boolean(priced && (priced.errors.length || priced.detachmentError))

  // The shelves draw a card per datasheet; the header says how many units the list
  // brings, which is the same fold the library and the battle count it by.
  const fieldedUnitCount = frozen ? attachedUnitCount(frozen.units) : attachedUnitCount(picks)
  const selectedUnit = selected === null ? null : (pickUnits[selected] ?? null)
  const frozenSelected = frozen && selected !== null ? (frozen.units[selected] ?? null) : null
  // Frozen selections are what a datasheet is applied to; a log written without them
  // leaves cards that say what was fielded and nothing to open behind them.
  const loadoutAvailable = !frozen || picks.length > 0
  const selectedPick = selected === null ? null : (picks[selected] ?? null)
  // The units the selected transport starts with whose Scouts move it makes, by the embarks its card shows.
  const selectedScoutsFor =
    selected === null ? undefined : (frozen ? frozenEmbarks?.get(selected) : embarks?.get(selectedPick?.key ?? -1))?.scoutsFor
  // A frozen unit its rules version can no longer build reads as the battle recorded it.
  const fieldedFallback = frozenSelected && (priceFailed || (!priceLoading && !pricePending && !selectedUnit)) ? frozenSelected : null
  // A unit no price answered for draws nothing more until one does, rather than loading for good.
  const selectedUnitUnpriced = selected !== null && !selectedUnit && !fieldedFallback && !frozen && priceUnanswered
  const selectedUnitLoading = selected !== null && !selectedUnit && !fieldedFallback && !selectedUnitUnpriced
  const evaluatedPick = selectedPick ? (evaluatedPicks.current.get(selectedPick.key) ?? null) : null
  const selectedModels = selectedPick && selectedUnit ? draftModels(selectedPick, selectedUnit) : undefined
  const loadoutConstraintsPending = Boolean(selectedUnit && selectedModels !== undefined && selectedModels !== selectedUnit.size.models)
  const optimisticUnit =
    selectedUnit && selectedPick
      ? {
          ...selectedUnit,
          size: { ...selectedUnit.size, models: selectedModels ?? selectedUnit.size.models },
          // A VS pick's model cards are drawn from its draft too, so wargear a press replaces leaves them at once.
          models: (pricePending && draftModelKinds(selectedPick, selectedUnit)) || selectedUnit.models,
          // Pending counts build on the draft; the evaluated allocation wins once
          // it arrives because changing one group can rebalance another.
          choices: withDraftSpreadCounts(
            selectedUnit.choices.map((choice) => ({
              ...choice,
              chosen: Object.hasOwn(selectedPick.choices ?? {}, choice.key) ? (selectedPick.choices?.[choice.key] ?? '') : choice.chosen,
            })),
            !pricePending
              ? undefined
              : selectedPick.vs && selectedUnit.vs
                ? changedDraftVsCounts(selectedPick.vs, evaluatedPick?.vs)
                : changedDraftSpreadCounts(selectedPick.spreads, evaluatedPick?.spreads),
          ),
          toggles: selectedUnit.toggles.map((toggle) => ({
            ...toggle,
            selected: Object.hasOwn(selectedPick.toggles ?? {}, toggle.key) ? Boolean(selectedPick.toggles?.[toggle.key]) : toggle.selected,
          })),
        }
      : selectedUnit
  const waivers = waivedFormatRules(limit, waivedRules, pointsBudget)
  // A unit the data requires as Warlord holds the crown, so no other unit can claim it and it cannot be given up.
  const requiredWarlord = units.find((unit) =>
    unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required && toggle.selected),
  )
  const inspectedEntryId = preview?.entryId ?? optimisticUnit?.entryId ?? null
  const previewLimitMessage =
    preview && !priceFailed ? unitLimitMessage(preview.entryId, held[preview.entryId] ?? 0, unitLimits, limitUnlocks) : null
  const previewOver = preview && building ? pointsOver(attachCandidates?.find((unit) => unit.id === preview.entryId)?.points, room) : null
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

  const loadoutCatalogueId = selected === null ? catalogueId : (picks[selected]?.catalogueId ?? catalogueId)
  const datasheetCatalogueId = preview?.catalogueId ?? loadoutCatalogueId
  const loadout = selectedUnitUnpriced ? (
    <Problem className="p-3 text-xs text-discarded">
      Could not check this unit, so its loadout can’t be shown. It is still saved.{' '}
      <Button variant="link" size="sm" onClick={() => void retryPrice()}>
        Retry
      </Button>
    </Problem>
  ) : (
    <Loadout
      key={paneDrawn}
      rosterEditor
      battleChoices={`roster:${savedId || draftId}`}
      catalogueId={loadoutCatalogueId}
      listCatalogueId={catalogueId}
      unit={optimisticUnit}
      loading={selectedUnitLoading}
      detachmentIds={detachmentIds}
      picks={positioned}
      pickIndex={selected}
      onChoose={(key, optionId) => selected !== null && edit.choose(selected, key, optionId)}
      onSpread={(key, update) => selected !== null && edit.spread(selected, key, update)}
      editable={building}
      controlsDisabled={loadoutConstraintsPending}
      showOptions={building}
      onEdit={toEdit}
      persistedRoster={editable || !resolvePersistedRoster ? undefined : { id: savedId }}
      fielded={fielding}
      unavailable={frozenSelected ? <FieldedUnit unit={frozenSelected} /> : undefined}
      reminders={building && selected !== null ? reminders.controls : undefined}
      onBases={setPickBases}
      customStats={
        selected !== null && !frozen
          ? paneCustomStats(selectedPick?.custom, customising ? (custom) => edit.customise(selected, custom) : undefined)
          : undefined
      }
      footer={optimisticUnit ? <UnitPhoto entryId={optimisticUnit.entryId} name={optimisticUnit.name} /> : undefined}
      reference={
        <DatasheetPanel
          catalogueId={datasheetCatalogueId}
          listCatalogueId={catalogueId}
          entryId={selectedUnit?.entryId ?? null}
          detachmentIds={detachmentIds}
          picks={positioned}
          pickIndex={selected}
          embedded
          hiddenAttachmentSources={editable ? hiddenSources : undefined}
          onRelationshipSelect={(entryId, unitName) => inspect(datasheetCatalogueId, entryId, unitName)}
          onReferenceRoute={setReference}
          abilityReminders={building && selected !== null ? reminders.controls : undefined}
          detachmentRules={detachmentRules}
          detachmentRuleOwners={ruleOwners}
          fielded={fielding}
          scoutsFor={selectedScoutsFor}
          written={
            selected !== null && selectedPick && (customising || selectedPick.custom)
              ? // A battle's frozen list keeps each unit's customisation whole, so its readers see the abilities too.
                { custom: selectedPick.custom ?? {}, onChange: customising ? (custom) => edit.customise(selected, custom) : undefined }
              : undefined
          }
        />
      }
    />
  )
  const datasheet = (
    <DatasheetPanel
      catalogueId={datasheetCatalogueId}
      listCatalogueId={catalogueId}
      entryId={preview?.entryId ?? selectedUnit?.entryId ?? null}
      detachmentIds={detachmentIds}
      picks={previewPicks ?? positioned}
      pickIndex={preview ? (previewPicks ? positioned.length : null) : selected}
      // A preview's pick holds only the default loadout, but the player is choosing whether to take the unit at all.
      everyWeapon={Boolean(preview)}
      hiddenAttachmentSources={editable ? hiddenSources : undefined}
      onRelationshipSelect={(entryId, unitName) => inspect(datasheetCatalogueId, entryId, unitName)}
      onReferenceRoute={setReference}
      abilityReminders={building && !preview && selected !== null ? reminders.controls : undefined}
      detachmentRules={detachmentRules}
      detachmentRuleOwners={ruleOwners}
      fielded={fielding}
      scoutsFor={preview ? undefined : selectedScoutsFor}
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
  const embarksJudged = Boolean(embarks) || !picks.some((pick) => pick.embarkedIn !== undefined)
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
  const variantMenu = savedId ? (
    <RosterVariantMenu
      open={savedId}
      variants={variants}
      comparison={variantCompare.comparison}
      status={variantCompare.status}
      comparing={variantCompare.comparing}
      against={variantCompare.against}
      hold={saving}
      onOpenChange={variantCompare.setListing}
      onToggle={variantCompare.comparing ? variantCompare.stop : variantCompare.start}
      onOpenOther={openOther}
    />
  ) : null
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

  const openCombat = (pickIndex: number, compare: boolean) => {
    if (simulatorSource && !compare) {
      const host = attachmentHost(positioned, pickIndex)
      const { attachedTo: _attachedTo, note: _note, ...pick } = positioned[host]!
      void navigate({ to: '/simulator', search: { s: rosterMatchup(catalogueId, pick, simulatorSource, host) } })
      return
    }
    void loadCombatDialog().then(
      (loaded) => setCombatDialog(() => loaded),
      () => {
        setCombatRoster(null)
        toast.error('The simulator could not be loaded. Check your connection and try again.')
      },
    )
    setCompareTargets(compare)
    setCombatRoster({
      ...setup,
      // With a custom unit's abilities, which the simulator fields (`fieldedPicks`).
      picks: fieldedPicks(positioned, annotated),
      pickIndex,
      // A fielded list is simulated as its battle froze it, never through the saved roster, which may since have changed or gone private.
      ...(simulatorSource || savedId ? { saved: { source: simulatorSource ?? { id: savedId }, name: shownName || 'Roster' } } : {}),
    })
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
          unitCount={fieldedUnitCount}
          modelCount={
            frozen
              ? frozen.units.reduce((count, unit) => count + unit.models, 0)
              : priced
                ? units.reduce((count, unit) => count + unit.size.models, 0)
                : undefined
          }
          detachments={
            frozen
              ? frozen.detachments
              : detachmentIds.flatMap((id) => {
                  const detachment = faction?.detachments.find((candidate) => candidate.id === id)
                  return detachment ? [{ id, name: detachment.name }] : []
                })
          }
          disposition={frozen ? disposition : priced?.disposition}
          dispositions={frozen ? undefined : priced?.dispositions}
          actions={
            <>
              <GuideHelp task="roster-editor">Roster guide</GuideHelp>
              <RosterActionsMenu
                editable={editable}
                locked={locked}
                guest={Boolean(guest)}
                signedIn={Boolean(me)}
                savedId={savedId}
                saving={saving}
                building={building}
                hasUnits={positioned.length > 0}
                frozen={Boolean(frozen)}
                pricing={pricePending || priceLoading}
                hasAttachedUnits={cards.some((card) => card.attachedTo !== undefined)}
                arrangement={arrangement}
                layout={layout}
                compactLoadout={compactLoadout}
                ownsSaved={ownsSaved}
                discoverySource={discoverySource}
                archived={initial.archived}
                visibility={visibility}
                variantCount={variants.length}
                actions={actions}
                variantMenu={variantMenu}
                saveToggle={
                  // Someone else's list, opened from its link rather than as a battle or event fielded it.
                  savedId && resolvePersistedRoster && !editable && !locked && !frozen && !fielded && !guest ? (
                    <SaveListToggle list={{ source: 'community', id: savedId }} name={shownName || 'Roster'} />
                  ) : undefined
                }
                onAsk={account.ask}
                onSetup={openSetup}
                onShare={() => setSharing(true)}
                onLend={() => setLending(true)}
                onDelete={() => setDeleting(true)}
                onTestTargets={() => openCombat(0, true)}
                onPlanDeployment={() => setPlanning(true)}
                onPhaseSheet={() => setOverview('phases')}
                onStats={() => setOverview('stats')}
                onReadOnlyMode={setReadOnlyMode}
              />
            </>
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
            onSetup={openSetup}
            onConvert={editable ? convertSetup : undefined}
            detachmentError={priced?.detachmentError}
            savedAt={conversionRow}
            conversion={{
              unitName: (pick) => {
                const at = conversionPick(picks, pick, takenIn)
                const unit = at === undefined ? undefined : units.find((candidate) => candidate.key === at)
                // A unit the price could only name by its entry ID has no name to show.
                return unit && !unit.unnamed ? unit.name : undefined
              },
              hasCard: (pick) => {
                const at = conversionPick(picks, pick, takenIn)
                return at !== undefined && units.some((unit) => unit.key === at)
              },
              dispositionName: (id) => factionDisposition(faction, id)?.name,
              retiredName: (entryId) => priced?.errors.find((error) => error.entryId === entryId)?.entryName,
              playing: priced ? { disposition: priced.disposition, choices: priced.dispositions } : undefined,
            }}
            onSelectUnit={(pick) => {
              const at = conversionPick(picks, pick, takenIn)
              if (at !== undefined) selectUnit(at)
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
                  selectedUnit ? (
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
                {pickerOpen ? picker : null}
              </Pane>
            </div>
          ) : null}

          <PricedMenu value={pricedMenu}>
            <RosterUnitShelves
              cards={cards}
              arrangement={arrangement}
              layout={layout}
              frozen={frozen}
              frozenEmbarks={frozenEmbarks}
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
              onRetryPrice={() => void retryPrice()}
              showReadiness={Boolean(me && !frozen && !guest && !print)}
              reminderCounts={reminders.countsByUnit}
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
              onEmbark={embark}
              onChooseUnit={openPicker}
              onReselect={pricePending ? undefined : edit.reselect}
              canReselect={edit.canReselect}
              marks={variantCompare.marks}
            />
          </PricedMenu>

          {loadoutAvailable ? (
            <Pane
              variant="loadout"
              open={variantsShown || (showing === 'loadout' && Boolean(selected !== null || preview))}
              threeColumn={editable}
              customising={!variantsShown && customising && !preview}
              title={variantsShown ? 'Variants' : (preview?.name ?? frozenSelected?.name ?? selectedUnit?.name ?? 'Unit')}
              ariaLabel={variantsShown ? 'Variants' : preview ? 'Datasheet' : 'Loadout'}
              backLabel={
                variantsShown ? undefined : paneHistory?.pane === 'loadout' && paneHistory.returnToPicker ? 'Back to units' : undefined
              }
              onClose={variantsShown ? () => variantCompare.setPanelShown(false) : closePane}
              actions={
                variantsShown ? undefined : (
                  <>
                    {variantCompare.comparing ? (
                      <Button variant="ghost" size="xs" onClick={backToVariants}>
                        <ArrowLeft aria-hidden /> Variants
                      </Button>
                    ) : null}
                    <LoadoutPaneActions
                      preview={preview}
                      building={building}
                      canAdd={preview !== null && canAddCopy(preview.entryId, held[preview.entryId] ?? 0, unitLimits)}
                      limitMessageId={previewLimitMessage ? previewLimitId : undefined}
                      onAdd={(entryId) => preview && addUnit(entryId, preview.name)}
                      pickBases={pickBases}
                      unit={optimisticUnit}
                      frozenUnit={frozenSelected}
                      selected={selected}
                      requiredWarlord={requiredWarlord}
                      edit={edit}
                      onEdit={toEdit}
                      custom={frozenSelected ? Boolean(frozenSelected.custom) : shownCustom(selectedPick ?? undefined)}
                      customisation={
                        selected === null
                          ? undefined
                          : frozen
                            ? // A frozen list's picks keep each customisation whole, so its cost reads as customised too.
                              { custom: selectedPick?.custom }
                            : {
                                custom: selectedPick?.custom,
                                // A price kept from before a failed one may cost the unit at other models or wargear, so its
                                // points take no typed total until the list is priced again.
                                onChange: customising && !priceOutOfDate ? (custom) => edit.customise(selected, custom) : undefined,
                                settled: !pricePending,
                              }
                      }
                      onDone={customising && !preview ? doneCustomising : undefined}
                    />
                  </>
                )
              }
              tools={
                variantsShown ? undefined : (
                  <LoadoutPaneTools
                    frozen={Boolean(frozen)}
                    preview={preview}
                    selected={selected}
                    combatDisabled={!selectedUnit}
                    onCombat={(pickIndex) => openCombat(pickIndex, false)}
                    showReference={Boolean(inspectedEntryId)}
                    referenceRoute={referenceRoute}
                    unitName={preview?.name ?? frozenSelected?.name ?? selectedUnit?.name}
                    compactLoadout={building && !preview && selected !== null ? compactLoadout : undefined}
                    annotations={
                      building && !preview && selected !== null && selectedPick
                        ? {
                            nickname: selectedPick.nickname,
                            note: selectedPick.note,
                            onChange: (field, value) => edit.annotate(selected, field, value),
                          }
                        : undefined
                    }
                  />
                )
              }
            >
              {variantsShown ? (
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
              ) : preview ? (
                <>
                  {limitFailure}
                  {previewLimitMessage || previewOver !== null ? (
                    <output className="block border-b border-edge px-3 py-2 text-xs text-discarded">
                      {previewLimitMessage ? <span id={previewLimitId}>{previewLimitMessage}</span> : null}
                      {previewLimitMessage && previewOver !== null ? ' ' : null}
                      {previewOver !== null ? <span>{previewOver} pts over the points limit.</span> : null}
                    </output>
                  ) : null}
                  {datasheet}
                </>
              ) : fieldedFallback ? (
                <FieldedUnit unit={fieldedFallback} />
              ) : building && selected !== null && checks[selected] ? (
                <>
                  <CarrierCheckStrip check={checks[selected]} onKeep={() => edit.keepCarrier(selected)} />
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
          onAddUnits={openPicker}
          saveFailed={save.isError}
          saving={save.isPending}
          onRetrySave={() => save.mutate()}
          // Saving is only ever asked for here: the draft already follows every edit, and
          // this hands over the one the screen shows rather than the last settled one.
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
          onResetOptions={pricePending ? undefined : edit.resetUnavailable}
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
        <RosterExportDialog exported={actions.exportText} onClose={actions.closeExport} />
        <RosterExchangeDialog exchange={actions.exchangeCode} onClose={actions.closeExchange} />
        <RemoveCustomisation
          open={removingAt >= 0 && building && !frozen}
          onClose={() => setRemovingCustom(null)}
          onConfirm={() => {
            edit.customise(removingAt, undefined)
            setRemovingCustom(null)
          }}
        />
        {account.prompt}
        {savedId && (editable || locked) && !guest ? (
          <>
            <RosterLoanDialog rosterId={savedId} open={lending} onClose={() => setLending(false)} />
          </>
        ) : null}
        {ownsSaved ? (
          <ConfirmDialog
            open={deleting}
            title={`Delete ${shownName || 'this roster'}?`}
            description="This removes the saved roster for good. Frozen copies in battles and tournaments are kept."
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
        {combatRoster && CombatDialog
          ? createElement(CombatDialog, {
              roster: combatRoster,
              startWithRosters: compareTargets,
              onClose: () => setCombatRoster(null),
            })
          : null}
        {planning ? (
          <PlanDeploymentDialog
            // A placeholder price stands for picks by datasheet alone, so a squad can wear a deleted squad's bases until the
            // list is repriced: the planner waits for the real price rather than prune a placement against them.
            roster={{ catalogueId, detachmentIds, picks: positioned, units: priced && !pricePending ? units : undefined }}
            priceFailed={priceFailed}
            disposition={priced?.disposition ?? disposition}
            dispositions={priced?.dispositions}
            plans={deploymentPlans}
            synced={!save.isPending && applied()}
            onClose={() => setPlanning(false)}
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
              embarks: embarksJudged
                ? annotated.map(({ embarkedIn }, at) => {
                    const ridesIn = embarks?.get(picks[at]!.key)?.ridesIn
                    return ridesIn && embarkedIn !== undefined ? { transport: embarkedIn, name: ridesIn.name } : undefined
                  })
                : null,
              drops: embarksJudged ? rosterDrops(picks, (key) => Boolean(embarks?.get(key)?.ridesIn)) : null,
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
