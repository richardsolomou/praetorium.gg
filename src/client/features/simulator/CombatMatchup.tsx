import { combatRetaliations } from '../../../core/combatRetaliation'
import { retaliationLines } from './retaliationLines'
import { invalidWeaponChoices } from './combatPreferences'
import { useCallback, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { CombatPhase } from '../../../core/combat'
import { combatMatchup, noExclusions, type CombatantSnapshot, type CombatRequest } from '../../../core/combatMatchup'
import { sameDefences } from '../../../core/combatUnit'
import { combineWeaponAdjustments, type CombatAdjustments } from '../../../core/combatAdjustments'
import { CombatResults } from './CombatResults'
import { LoadoutOddsContext, LoadoutOptimizationContext } from './LoadoutOdds'
import { useLoadoutOptimization } from './useLoadoutOptimization'
import type { MatchupSettings } from '../../../contracts/simulatorState'
import type { LoadoutSpace } from '../../../core/combatLoadouts'
import { Problem } from '../../components/Problem'
import { useLater } from '../../useLater'
import { useStableValue } from '../../useStableValue'
import { useClientValue, useHydrated } from '../../useClientValue'
import { AppliedModifiers } from './AppliedModifiers'
import { CombatDefences } from './CombatDefences'
import { ManualModifiers } from './ManualModifiers'
import { type CombatMatchupView, commandRerolled, matchupModifiers, phases, withoutCommandReroll } from './matchupModifiers'
import { PhaseWeapons } from './PhaseWeapons'
import { UnitBuffs } from './UnitBuffs'
import { UNSIZED_FOLD } from './unsizedFold'
import { useCombatOutcome, type CombatEntryPoint } from './useCombatOutcome'
import { useFocusFire, type JoiningAttacker, type NamedSide } from './useFocusFire'
import { damagePerHundredPoints, pointsRemoved, type FieldedPoints } from '../../../core/combatPoints'
import { useStrongestPreferences, type MatchupReads } from './useStrongestPreferences'
import { DisclosureChevron } from '../../components/DisclosureChevron'

// Read before the page hydrates, so turning a tablet or resizing a window never closes a section someone is
// using.
const roomyAtLoad = typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
const roomy = () => roomyAtLoad

const LONE_MATCHUP: FieldedMatchup = { key: '', reversed: false, attacker: '', defender: '' }

const BOTH_CHOSEN = { attacker: true, defender: true }

const byPhase = <T,>(value: (phase: CombatPhase) => T) =>
  Object.fromEntries(phases.map(([phase]) => [phase, value(phase)])) as Record<CombatPhase, T>

/** The defender's saves where they are the same against both phases, and the Feel No Pain to show for it. */
function useDefences(matchup: CombatMatchupView, adjustments: CombatAdjustments) {
  const { target, labels } = matchup
  const [ranged, melee] = useMemo(
    () => [matchup.defencesIn('ranged', adjustments), matchup.defencesIn('melee', adjustments)],
    [matchup, adjustments],
  )
  const configuredDefences = useMemo(
    () => (ranged && melee && sameDefences(ranged, melee) ? { target: ranged, labels } : undefined),
    [ranged, melee, labels],
  )
  const printed = ranged?.feelNoPain === melee?.feelNoPain ? ranged?.feelNoPain : target?.target?.feelNoPain
  const extra = adjustments.feelNoPain ?? null
  return { configuredDefences, feelNoPain: extra && (!printed || extra < printed) ? extra : (printed ?? null) }
}

export type FieldedMatchup = { key: string; reversed: boolean; attacker: string; defender: string }

export function CombatMatchup({
  entryPoint = 'standalone',
  fielded = LONE_MATCHUP,
  chosen: { attacker: hasAttacker, defender: hasDefender } = BOTH_CHOSEN,
  attacker,
  defender,
  pending = false,
  failed = false,
  attackerControl,
  otherAttackers,
  defenderControl,
  attackerBuffs,
  defenderBuffs,
  buffsUnderUnits = false,
  joining,
  points,
  inDialog = false,
  loadoutSpace,
  settings,
  onSettingsChange,
  onCompleted,
  preferences,
  invalidatedPreferences = false,
  onPreferencesChange: setPreferences,
  invalidAttachments,
  reads,
}: {
  entryPoint?: CombatEntryPoint
  /** The matchup these units make, which moves on once both have loaded. */
  fielded?: FieldedMatchup
  /** Which sides have a unit, loaded or not: what only a matchup uses waits for both. */
  chosen?: { attacker: boolean; defender: boolean }
  attacker: CombatantSnapshot | null
  defender: CombatantSnapshot | null
  pending?: boolean
  failed?: boolean
  attackerControl: ReactNode
  otherAttackers?: ReactNode
  defenderControl: ReactNode
  attackerBuffs: ReactNode
  defenderBuffs: ReactNode
  buffsUnderUnits?: boolean
  /** The units attacking the same defender after this one; `pending` while any still loads or `failed` to. */
  joining?: {
    attacker: Omit<NamedSide, 'snapshot'>
    defender: Omit<NamedSide, 'snapshot'>
    others: readonly JoiningAttacker[]
    pending: boolean
    failed: boolean
  }
  /** What the lists pay for every attacker together, and for each unit of the defender; null for a side without points. */
  points?: { attackers: number | null; defender: readonly FieldedPoints[] | null }
  inDialog?: boolean
  /** Reads the settings kept for the units shown: those it opens with, and each direction's own after a swap. */
  settings?: () => MatchupSettings
  onSettingsChange?: (settings: MatchupSettings) => void
  onCompleted?: () => void
  preferences: Record<string, string>
  invalidatedPreferences?: boolean
  onPreferencesChange: Dispatch<SetStateAction<Record<string, string>>>
  loadoutSpace?: LoadoutSpace | null
  /** Which sides have an attached unit that could not be loaded, so they cannot be calculated. */
  invalidAttachments: { attacker?: boolean; defender?: boolean }
  /** What the server reads both units by, where it can work the matchup out while they load. */
  reads?: MatchupReads
}) {
  const [initialSettings] = useState(settings)
  const [adjustments, setAdjustments] = useState<CombatAdjustments>(initialSettings?.adjustments ?? {})
  // Both control sections start open where there is room; a phone starts on the results.
  const startOpen = useClientValue(roomy, true)
  const hydrated = useHydrated()
  const [buffsOpen, setBuffsOpen] = useState<boolean | null>(null)
  const [excludedWeapons, setExcludedWeapons] = useState<Record<CombatPhase, string[]>>(initialSettings?.excluded ?? noExclusions())
  const [retry, setRetry] = useState(0)
  const [invalidatedChoice, setInvalidatedChoice] = useState(false)
  const [allocation, setAllocation] = useState<readonly string[]>(initialSettings?.allocation ?? [])
  // A new copy of the view would close whatever the player opened while the units loaded, so only what
  // belonged to a unit that left goes with it.
  const [shownMatchup, setShownMatchup] = useState(fielded)
  if (shownMatchup.key !== fielded.key) {
    setShownMatchup(fielded)
    setInvalidatedChoice(false)
    if (shownMatchup.reversed !== fielded.reversed) {
      const kept = settings?.()
      setAdjustments(kept?.adjustments ?? {})
      setExcludedWeapons(kept?.excluded ?? noExclusions())
      setAllocation(kept?.allocation ?? [])
    } else {
      if (shownMatchup.attacker !== fielded.attacker) setExcludedWeapons(noExclusions())
      if (shownMatchup.defender !== fielded.defender) setAllocation([])
    }
  }
  useEffect(() => {
    onSettingsChange?.({ adjustments, preferences, excluded: excludedWeapons, allocation: [...allocation] })
  }, [adjustments, preferences, excludedWeapons, allocation, onSettingsChange])
  const {
    chosen,
    choosing,
    answer,
    without: answerWithout,
  } = useStrongestPreferences({
    attacker,
    defender,
    preferences,
    excludedWeapons,
    allocation,
    adjustments,
    retry,
    pending,
    failed,
    reads,
  })
  const matchup = useMemo(
    () => combatMatchup(attacker, defender, { preferences: chosen, excluded: excludedWeapons, allocation }),
    [attacker, defender, chosen, excludedWeapons, allocation],
  )
  // The results answer a press before everything that explains them: what a unit or a modifier does to the cards,
  // weapons and other modifiers is drawn after them. A weapon's own controls are among these, so they never wait.
  const live = useMemo(() => ({ attacker, defender, matchup, loadoutSpace }), [attacker, defender, matchup, loadoutSpace])
  const later = useLater(live, choosing)
  const behind = later.attacker && later.defender && (later.attacker !== attacker || later.defender !== defender)
  const viewed = behind ? later : live
  const viewedAdjustments = useLater(adjustments, choosing)
  const deferring = viewed !== live
  const { target, labels, plans } = viewed.matchup
  // While the units catch up with a swap, the choices are already the new attacker's and the weapons still the old one's.
  const settled = !pending && !failed && !deferring
  const invalidChoices = useStableValue(
    settled && !attacker?.allocationRequired
      ? phases.flatMap(([phase]) => (plans[phase]?.errors.length ? [] : invalidWeaponChoices(preferences, plans[phase]?.choices ?? [])))
      : [],
  )
  // The notice that a choice stopped applying stays until the player picks again, after the choice itself is dropped.
  if (!invalidatedChoice && ((invalidatedPreferences && settled) || invalidChoices.length)) setInvalidatedChoice(true)
  useEffect(() => {
    if (invalidChoices.length)
      setPreferences((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !invalidChoices.includes(key))))
  }, [invalidChoices, setPreferences])
  const allocateEarlier = useCallback(
    (index: number) =>
      setAllocation(labels.map((label, at) => (at === index - 1 ? labels[index]! : at === index ? labels[index - 1]! : label))),
    [labels],
  )
  const { configuredDefences, feelNoPain } = useDefences(viewed.matchup, viewedAdjustments)
  const scenarios = useMemo<CombatRequest>(() => matchup.request(adjustments), [matchup, adjustments])
  const rerolled = commandRerolled(adjustments)
  const scenariosWithout = useMemo<CombatRequest | null>(() => {
    if (!rerolled) return null
    return matchup.request(withoutCommandReroll(adjustments))
  }, [rerolled, matchup, adjustments])
  const viewedScenarios = useMemo<CombatRequest>(() => viewed.matchup.request(viewedAdjustments), [viewed, viewedAdjustments])
  const modifiers = useMemo(
    () => matchupModifiers(viewed.matchup, viewedAdjustments, viewedScenarios),
    [viewed, viewedAdjustments, viewedScenarios],
  )
  // The page shows what each weapon does; the searches that share these scenarios don't need it.
  const detailed = useMemo<CombatRequest>(() => ({ ...scenarios, breakdown: true }), [scenarios])
  const { outcome, currentOutcome, updating } = useCombatOutcome({
    scenarios: detailed,
    scenariosWithout,
    pending,
    failed,
    choosing,
    retry,
    entryPoint,
    matchupKey: fielded.key,
    onCompleted,
    known: answer,
    knownWithout: answerWithout,
  })
  // An added unit still loading counts, so the first unit's own figure never stands in for the whole attack's.
  const several = Boolean(joining && (joining.others.length || joining.pending))
  const focusFire = useFocusFire(
    joining?.others.length && attacker && defender && !attacker.allocationRequired
      ? {
          defender: { ...joining.defender, snapshot: defender },
          first: { ...joining.attacker, snapshot: attacker },
          others: joining.others,
          chosen,
          excluded: excludedWeapons,
          allocation,
          adjustments,
        }
      : null,
    { waiting: pending || failed || choosing || Boolean(joining?.pending), retry, entryPoint, matchupKey: fielded.key, onCompleted },
  )
  const retryCalculation = useCallback(() => setRetry((value) => value + 1), [])
  const applyPreferences = useCallback(
    (next: Record<string, string>) => {
      setPreferences(next)
      setInvalidatedChoice(false)
    },
    [setPreferences],
  )
  const viewedAnswer = useLater(currentOutcome?.answer)
  // After the estimate's effect, so the matchup's own calculation starts first.
  const { odds: loadoutOdds, optimization } = useLoadoutOptimization({
    attacker: viewed.attacker,
    defender: viewed.defender,
    matchup: viewed.matchup,
    adjustments: viewedAdjustments,
    preferences: chosen,
    playerPreferences: preferences,
    excluded: excludedWeapons,
    scenarios: viewedScenarios,
    answer: viewedAnswer,
    space: viewed.loadoutSpace,
    pending,
    choosing: choosing || deferring || viewedAdjustments !== adjustments,
    failed,
    matchupKey: fielded.key,
    onPreferences: applyPreferences,
  })
  const viewedOptimization = useLater(optimization)
  const hitRolls = useMemo(() => byPhase((phase) => viewed.matchup.hitRolls(phase, viewedAdjustments)), [viewed, viewedAdjustments])
  const statAdjustments = useMemo(
    () => byPhase((phase) => combineWeaponAdjustments(viewedAdjustments.weapons?.all ?? {}, viewedAdjustments.weapons?.[phase] ?? {})),
    [viewedAdjustments],
  )
  const chooseWeapon = useCallback(
    (key: string, value: string) => {
      setInvalidatedChoice(false)
      setPreferences((current) => ({ ...current, [key]: value }))
    },
    [setPreferences],
  )
  const includeWeapon = useMemo(
    () =>
      byPhase(
        (phase) => (key: string, included: boolean) =>
          setExcludedWeapons((current) => ({
            ...current,
            [phase]: included ? current[phase].filter((candidate) => candidate !== key) : [...current[phase], key],
          })),
      ),
    [],
  )
  const resetModifiers = useCallback(() => {
    setAdjustments({})
    setPreferences({})
    setInvalidatedChoice(false)
    setExcludedWeapons(noExclusions())
  }, [setPreferences])
  const matchupUpdating = updating
  const weaponsBusy = useLater(matchupUpdating, choosing)
  const resultsUpdating = matchupUpdating || Boolean(focusFire?.updating || joining?.pending)
  const own = scenarios.ranged && scenarios.melee ? outcome?.answer.combined?.result : undefined
  const sequence = several ? focusFire?.calculated : undefined
  const combined = several ? sequence?.result : own
  const without = useMemo(
    () =>
      outcome?.without && rerolled
        ? {
            ranged: outcome.without.ranged?.result,
            melee: outcome.without.melee?.result,
            combined: several ? sequence?.without : outcome.without.combined?.result,
          }
        : undefined,
    [outcome, rerolled, several, sequence],
  )
  // Worked out from the melee's own result, for one attacker alone: with several, a later one meets what the first leaves.
  const struck = several ? undefined : currentOutcome?.answer.melee?.result
  const fightsBack = useMemo(
    () => (struck && attacker && defender ? combatRetaliations(attacker, defender, struck, { allocation }) : []),
    [struck, attacker, defender, allocation],
  )
  // Names and points read beside a result still shown while the next one is calculated stay those it was calculated for.
  const view = useStableValue({
    weapons: { ranged: matchup.weaponNames('ranged'), melee: matchup.weaponNames('melee') },
    attacker: joining?.attacker.name,
    points,
    groups: matchup.target?.target?.groups.map(({ models }) => ({ models })) ?? [],
    members: matchup.target?.members ?? [],
    fightsBack: retaliationLines(fightsBack),
  })
  const [shown, setShown] = useState(view)
  if (!resultsUpdating && shown !== view) setShown(view)
  const efficiency = useMemo(
    () =>
      combined && {
        damage: shown.points?.attackers ? damagePerHundredPoints(combined, shown.points.attackers) : undefined,
        removed: shown.points?.defender ? pointsRemoved(combined, shown.groups, shown.members, shown.points.defender) : undefined,
      },
    [combined, shown],
  )
  const combinedError = several ? focusFire?.error : currentOutcome?.answer.combined?.error
  const retryable = !(several && focusFire?.refused)
  // Held between calculations, as the results it sits in are drawn again only when something they show changes.
  const combinedProblem = useMemo(
    () =>
      combinedError ? (
        <Problem className={several ? 'text-xs' : 'mt-3'}>
          {several ? combinedError : `Combined estimate: ${combinedError}`}
          {retryable ? (
            <Button className="ml-2" size="sm" variant="outline" onClick={retryCalculation}>
              Retry
            </Button>
          ) : null}
        </Problem>
      ) : null,
    [combinedError, several, retryable, retryCalculation],
  )
  const both = hasAttacker && hasDefender
  return (
    // Where there is room, the result has a column of its own beside everything that sets it.
    <div
      className={cn(
        'min-w-0',
        both &&
          '@min-[56rem]/simulator:grid @min-[56rem]/simulator:grid-cols-[minmax(0,1fr)_19rem] @min-[56rem]/simulator:items-start @min-[56rem]/simulator:gap-x-6',
      )}
    >
      {/* A dialog's body names its padding as `--gutter`, so a phone's section rules run to its edges as
          they do to a page's. */}
      <div className="@container min-w-0 space-y-3" aria-label="Combat matchup">
        <div className="phone-bleed grid border-t border-edge bleed-px-0 @xl:grid-cols-2 @xl:gap-x-6">
          <section data-onboarding="simulator-attacker" aria-label="Attacker" className="min-w-0">
            <LoadoutOddsContext.Provider value={loadoutOdds}>
              <LoadoutOptimizationContext.Provider value={viewedOptimization}>{attackerControl}</LoadoutOptimizationContext.Provider>
            </LoadoutOddsContext.Provider>
            {hasAttacker ? <CombatDefences unit={viewed.attacker} /> : null}
            {buffsUnderUnits ? <UnitBuffs initiallyOpen={buffsOpen === true}>{attackerBuffs}</UnitBuffs> : null}
            {otherAttackers}
          </section>
          <section
            data-onboarding="simulator-defender"
            aria-label="Defender"
            className="phone-bleed min-w-0 border-t border-edge bleed-px-0 @xl:border-t-0"
          >
            {defenderControl}
            {hasDefender ? (
              <CombatDefences
                unit={viewed.defender}
                feelNoPain={feelNoPain}
                configured={configuredDefences}
                onAllocateEarlier={allocateEarlier}
              />
            ) : null}
            {buffsUnderUnits ? <UnitBuffs initiallyOpen={buffsOpen === true}>{defenderBuffs}</UnitBuffs> : null}
          </section>
        </div>

        {both ? (
          <div className="phone-bleed border-t border-edge bleed-px-0 pt-4">
            {!pending && !failed && (invalidatedPreferences || invalidatedChoice) ? (
              <output className="mb-3 block text-xs text-dim">
                Some previous weapon choices no longer apply to this equipment. Current profiles are used.
              </output>
            ) : null}
            {attacker?.allocationRequired ? (
              <p role="alert" className="mb-3 text-sm text-discarded">
                {invalidAttachments.attacker
                  ? 'Fix the attacker’s attachments to calculate attacks.'
                  : "Choose the attacker's surviving models and weapons to calculate attacks."}
              </p>
            ) : null}
            {target?.error ? (
              <Problem className="mb-3">
                {invalidAttachments.defender ? 'Fix the defender’s attachments to calculate attacks against it.' : target.error}
              </Problem>
            ) : null}
            <div className="grid gap-x-6 gap-y-6 @xl:grid-cols-2">
              {phases.map(([phase]) => (
                <PhaseWeapons
                  key={phase}
                  phase={phase}
                  plan={plans[phase]}
                  hitRolls={hitRolls[phase]}
                  statAdjustment={statAdjustments[phase]}
                  options={viewedScenarios[phase]?.options}
                  attacker={viewed.attacker}
                  busy={Boolean(scenarios[phase]) && weaponsBusy && !failed}
                  error={currentOutcome?.answer[phase]?.error}
                  excluded={excludedWeapons[phase]}
                  onRetry={retryCalculation}
                  onChoose={chooseWeapon}
                  onIncludedChange={includeWeapon[phase]}
                />
              ))}
            </div>
            {buffsUnderUnits ? null : (
              <details
                data-combat-buffs
                className={cn('group/buffs phone-bleed mt-3 border-t border-edge bleed-px-0', hydrated || UNSIZED_FOLD)}
                open={buffsOpen ?? startOpen}
                onToggle={(event) => event.currentTarget.open !== (buffsOpen ?? startOpen) && setBuffsOpen(event.currentTarget.open)}
              >
                <summary className="flex scroll-mt-header cursor-pointer list-none items-center gap-2 py-3 font-display text-lg font-semibold text-bone outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                  <DisclosureChevron />
                  Rules & buffs
                </summary>
                <div className="grid gap-x-6 gap-y-4 pb-3 @xl:grid-cols-2">
                  {attackerBuffs}
                  {defenderBuffs}
                </div>
              </details>
            )}
            <section aria-label="Modifiers" className="phone-bleed border-t border-edge bleed-px-0">
              <ManualModifiers
                matchup={viewed.matchup}
                adjustments={adjustments}
                onAdjustmentsChange={setAdjustments}
                modifiers={modifiers}
                unsized={!hydrated}
                initiallyOpen={Boolean(Object.keys(initialSettings?.adjustments ?? {}).length)}
                startOpen={startOpen}
                onReset={resetModifiers}
              />
              <AppliedModifiers
                attacker={viewed.attacker}
                defender={viewed.defender}
                plans={plans}
                excludedWeapons={excludedWeapons}
                scenarios={viewedScenarios}
                phaseSummary={modifiers.phaseSummary}
              />
            </section>
          </div>
        ) : null}
        {several ? null : combinedProblem}
      </div>
      {both ? (
        <CombatResults
          ranged={scenarios.ranged ? outcome?.answer.ranged?.result : undefined}
          melee={scenarios.melee ? outcome?.answer.melee?.result : undefined}
          combined={combined}
          without={without}
          weapons={shown.weapons}
          efficiency={efficiency}
          fightsBack={shown.fightsBack}
          attackers={sequence?.shares}
          alone={several ? { name: shown.attacker ?? 'Attacker', combined: own } : undefined}
          refused={several ? combinedProblem : undefined}
          updating={resultsUpdating}
          failed={failed || Boolean(joining?.failed)}
          inDialog={inDialog}
          supported={several ? !focusFire?.error : Boolean(!attacker || !defender || (scenarios.ranged && scenarios.melee))}
        />
      ) : null}
    </div>
  )
}
