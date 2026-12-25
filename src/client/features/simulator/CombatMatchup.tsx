import { combatRetaliations } from '../../../core/combatRetaliation'
import { retaliationLines } from './retaliationLines'
import { invalidWeaponChoices } from './combatPreferences'
import { useCallback, useDeferredValue, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import type { CombatPhase } from '../../../core/combat'
import { combatUnitKeywords } from '../../../core/combatUnit'
import { combatMatchup, loadoutSides, noExclusions, type CombatantSnapshot, type CombatRequest } from '../../../core/combatMatchup'
import { combineWeaponAdjustments, type CombatAdjustments } from '../../../core/combatAdjustments'
import { withoutAttackOrder } from '../../../core/combatScenario'
import { CombatResults } from './CombatResults'
import { LoadoutOddsContext, LoadoutOptimizationContext, type LoadoutOptimization } from './LoadoutOdds'
import { useLoadoutOdds } from './useLoadoutOdds'
import type { MatchupSettings } from '../../../contracts/simulatorState'
import type { LoadoutSpace } from '../../../core/combatLoadouts'
import { Problem } from '../../components/Problem'
import { useStableValue } from '../../useStableValue'
import { useClientValue } from '../../useClientValue'
import { AppliedModifiers } from './AppliedModifiers'
import { CombatDefences } from './CombatDefences'
import { ManualModifiers } from './ManualModifiers'
import { commandRerolled, matchupModifiers, phases, withoutCommandReroll } from './matchupModifiers'
import { PhaseWeapons } from './PhaseWeapons'
import { UnitBuffs } from './UnitBuffs'
import { useCombatOutcome, type CombatEntryPoint } from './useCombatOutcome'
import { useFocusFire, type JoiningAttacker, type NamedSide } from './useFocusFire'
import { damagePerHundredPoints, pointsRemoved, type FieldedPoints } from '../../../core/combatPoints'
import { useStrongestPreferences, type MatchupReads } from './useStrongestPreferences'
import { DisclosureChevron } from '../../components/DisclosureChevron'

// Read as the page loads, before it hydrates, so turning a tablet or resizing a window never closes a section someone is
// using, including a resize while the page is still hydrating.
const roomyAtLoad = typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
const roomy = () => roomyAtLoad

const LONE_MATCHUP: FieldedMatchup = { key: '', reversed: false, attacker: '', defender: '' }

/** Which units face each other, and which way round. */
export type FieldedMatchup = { key: string; reversed: boolean; attacker: string; defender: string }

/** The same matchup surface accepts catalogue picks or already evaluated roster/battle units. */
export function CombatMatchup({
  entryPoint = 'standalone',
  fielded = LONE_MATCHUP,
  attacker: liveAttacker,
  defender: liveDefender,
  pending: livePending = false,
  failed: liveFailed = false,
  attackerControl,
  otherAttackers,
  defenderControl,
  attackerBuffs,
  defenderBuffs,
  buffsUnderUnits = false,
  joining,
  points,
  inDialog = false,
  loadoutSpace: liveLoadoutSpace,
  initialSettings,
  onSettingsChange,
  onCompleted,
  preferences,
  invalidatedPreferences: liveInvalidatedPreferences = false,
  onPreferencesChange: setPreferences,
  invalidAttachments,
  reads,
}: {
  entryPoint?: CombatEntryPoint
  /** The matchup these units make, which moves on once both have loaded. */
  fielded?: FieldedMatchup
  attacker: CombatantSnapshot | null
  defender: CombatantSnapshot | null
  pending?: boolean
  failed?: boolean
  attackerControl: ReactNode
  /** The units attacking after this one, under its own controls. */
  otherAttackers?: ReactNode
  defenderControl: ReactNode
  attackerBuffs: ReactNode
  defenderBuffs: ReactNode
  /** Whether each side's buffs sit under its unit, as they do beside other attackers holding their own. */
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
  /** Situational settings restored from a shared link or for the way round now shown, and where to report changes. */
  initialSettings?: MatchupSettings
  onSettingsChange?: (settings: MatchupSettings) => void
  onCompleted?: () => void
  preferences: Record<string, string>
  invalidatedPreferences?: boolean
  onPreferencesChange: Dispatch<SetStateAction<Record<string, string>>>
  /** The attacker's weapon choices, when its loadout can change in this matchup. */
  loadoutSpace?: LoadoutSpace | null
  /** Which sides have an attached unit that could not be loaded, so they cannot be calculated. */
  invalidAttachments: { attacker?: boolean; defender?: boolean }
  /** What the server reads both units by, where it can work the matchup out while they load. */
  reads?: MatchupReads
}) {
  // The unit controls answer a tap at once; the matchup worked out from them follows in a render that yields to the next frame.
  const attacker = useDeferredValue(liveAttacker)
  const defender = useDeferredValue(liveDefender)
  const pending = useDeferredValue(livePending)
  const failed = useDeferredValue(liveFailed)
  const loadoutSpace = useDeferredValue(liveLoadoutSpace)
  const invalidatedPreferences = useDeferredValue(liveInvalidatedPreferences)
  const deferring = attacker !== liveAttacker || defender !== liveDefender || pending !== livePending || failed !== liveFailed
  const [adjustments, setAdjustments] = useState<CombatAdjustments>(initialSettings?.adjustments ?? {})
  // Both control sections start open where there is room; a phone starts on the results.
  const startOpen = useClientValue(roomy, false)
  const [buffsOpen, setBuffsOpen] = useState<boolean | null>(null)
  const [excludedWeapons, setExcludedWeapons] = useState<Record<CombatPhase, string[]>>(initialSettings?.excluded ?? noExclusions())
  const [retry, setRetry] = useState(0)
  const [invalidatedChoice, setInvalidatedChoice] = useState(false)
  const [allocation, setAllocation] = useState<readonly string[]>(initialSettings?.allocation ?? [])
  // New units take the old ones' place in the same view: a new copy of it would close whatever the player opened, and drop
  // what they set, while the units loaded. Only what belonged to a unit that left goes with it.
  const [shownMatchup, setShownMatchup] = useState(fielded)
  if (shownMatchup.key !== fielded.key) {
    setShownMatchup(fielded)
    setInvalidatedChoice(false)
    if (shownMatchup.reversed !== fielded.reversed) {
      setAdjustments(initialSettings?.adjustments ?? {})
      setExcludedWeapons(initialSettings?.excluded ?? noExclusions())
      setAllocation(initialSettings?.allocation ?? [])
    } else {
      if (shownMatchup.attacker !== fielded.attacker) setExcludedWeapons(noExclusions())
      if (shownMatchup.defender !== fielded.defender) setAllocation([])
    }
  }
  useEffect(() => {
    onSettingsChange?.({ adjustments, preferences, excluded: excludedWeapons, allocation: [...allocation] })
  }, [adjustments, preferences, excludedWeapons, allocation, onSettingsChange])
  const { chosen, choosing, answer } = useStrongestPreferences({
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
  const { target, labels, defenceRules, plans, sequenceError } = matchup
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
  const [rangedDefences, meleeDefences] = useMemo(
    () => [matchup.defencesIn('ranged', adjustments), matchup.defencesIn('melee', adjustments)],
    [matchup, adjustments],
  )
  const configuredDefences = useMemo(
    () =>
      rangedDefences && meleeDefences && JSON.stringify(rangedDefences.groups) === JSON.stringify(meleeDefences.groups)
        ? { target: rangedDefences, labels }
        : undefined,
    [rangedDefences, meleeDefences, labels],
  )
  const extraFeelNoPain = adjustments.feelNoPain ?? null
  const betterFeelNoPain = (printed: number | null | undefined) =>
    extraFeelNoPain && (!printed || extraFeelNoPain < printed) ? extraFeelNoPain : (printed ?? null)
  const feelNoPain = betterFeelNoPain(
    rangedDefences?.feelNoPain === meleeDefences?.feelNoPain ? rangedDefences?.feelNoPain : target?.target?.feelNoPain,
  )
  const scenarios = useMemo<CombatRequest>(() => matchup.request(adjustments), [matchup, adjustments])
  const rerolled = commandRerolled(adjustments)
  const scenariosWithout = useMemo<CombatRequest | null>(() => {
    if (!rerolled) return null
    return matchup.request(withoutCommandReroll(adjustments))
  }, [rerolled, matchup, adjustments])
  const modifiers = useMemo(() => matchupModifiers(matchup, adjustments, scenarios), [matchup, adjustments, scenarios])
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
  // After the estimate's effect, so the matchup's own calculation starts first.
  const loadoutScoring = useMemo(
    () =>
      attacker && defender && !attacker.allocationRequired && !pending && !failed
        ? {
            sheet: attacker.sheet,
            carriers: attacker.carriers,
            models: attacker.models,
            ruleChoices: attacker.ruleChoices,
            companions: attacker.companions,
            sequenceError,
            preferences: chosen,
            excluded: excludedWeapons,
            ...loadoutSides(matchup, combatUnitKeywords(defender), adjustments),
          }
        : null,
    [attacker, defender, pending, failed, sequenceError, chosen, excludedWeapons, matchup, adjustments],
  )
  const loadoutOdds = useLoadoutOdds({
    space: loadoutSpace,
    scoring: loadoutScoring,
    expected: scenarios,
    // A failed load is not pending: the odds clear rather than wait greyed out for prices that never arrive.
    pending: pending && !failed,
    matchupKey: fielded.key,
  })
  const optimizationKey = useMemo(
    () =>
      JSON.stringify({
        key: JSON.stringify([defender, adjustments, defenceRules, attacker?.models]),
        preferences: chosen,
        excluded: excludedWeapons,
        results: currentOutcome
          ? {
              combined: currentOutcome.answer.combined?.result,
              ranged: currentOutcome.answer.ranged?.result,
              melee: currentOutcome.answer.melee?.result,
            }
          : undefined,
        scoring: loadoutScoring,
        expected: scenarios,
      } satisfies Omit<LoadoutOptimization, 'apply'>),
    [defender, adjustments, defenceRules, attacker?.models, chosen, excludedWeapons, currentOutcome, loadoutScoring, scenarios],
  )
  const hitRolls = useMemo(
    () =>
      Object.fromEntries(phases.map(([phase]) => [phase, matchup.hitRolls(phase, adjustments)])) as Record<
        CombatPhase,
        ReturnType<typeof matchup.hitRolls>
      >,
    [matchup, adjustments],
  )
  const statAdjustments = useMemo(
    () =>
      Object.fromEntries(
        phases.map(([phase]) => [phase, combineWeaponAdjustments(adjustments.weapons?.all ?? {}, adjustments.weapons?.[phase] ?? {})]),
      ) as Record<CombatPhase, ReturnType<typeof combineWeaponAdjustments>>,
    [adjustments],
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
      Object.fromEntries(
        phases.map(([phase]) => [
          phase,
          (key: string, included: boolean) =>
            setExcludedWeapons((current) => ({
              ...current,
              [phase]: included ? current[phase].filter((candidate) => candidate !== key) : [...current[phase], key],
            })),
        ]),
      ) as Record<CombatPhase, (key: string, included: boolean) => void>,
    [],
  )
  const resetModifiers = useCallback(() => {
    setAdjustments({})
    setPreferences({})
    setInvalidatedChoice(false)
    setExcludedWeapons(noExclusions())
  }, [setPreferences])
  const matchupUpdating = updating || deferring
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
    () => (struck && attacker && defender ? combatRetaliations(attacker, defender, 'melee', struck, { allocation }) : []),
    [struck, attacker, defender, allocation],
  )
  // Names and points read beside a result still shown while the next one is calculated stay those it was calculated for.
  const view = useStableValue({
    weapons: { ranged: matchup.weaponNames('ranged'), melee: matchup.weaponNames('melee') },
    attacker: joining?.attacker.name,
    points,
    groups: target?.target?.groups.map(({ models }) => ({ models })) ?? [],
    members: target?.members ?? [],
    fightsBack: retaliationLines(fightsBack, defender),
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
  const optimizationContext = useMemo(
    () => ({
      ...(JSON.parse(optimizationKey) as Omit<LoadoutOptimization, 'apply'>),
      apply: (optimizedPreferences: Record<string, string>) => {
        // The search scored every loadout without the weapons switched off, so they stay off for the loadout it found. It
        // started from the attack order searched for the current loadout, which the new loadout searches again.
        setPreferences(withoutAttackOrder(optimizedPreferences))
        setInvalidatedChoice(false)
      },
    }),
    [optimizationKey, setPreferences],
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
  return (
    <>
      {/*
       * On a phone each section's rule runs to the edges of the page, or of the dialog, whose body names its padding as
       * `--gutter`, and its controls stay on that padding.
       */}
      <div className="@container min-w-0 space-y-3" aria-label="Combat matchup">
        <div className="phone-bleed grid border-t border-edge bleed-px-0 @xl:grid-cols-2 @xl:gap-x-6">
          <section data-onboarding="simulator-attacker" aria-label="Attacker" className="min-w-0">
            <LoadoutOddsContext.Provider value={loadoutOdds}>
              <LoadoutOptimizationContext.Provider value={optimizationContext}>{attackerControl}</LoadoutOptimizationContext.Provider>
            </LoadoutOddsContext.Provider>
            <CombatDefences unit={attacker} />
            {buffsUnderUnits ? <UnitBuffs initiallyOpen={buffsOpen === true}>{attackerBuffs}</UnitBuffs> : null}
            {otherAttackers}
          </section>
          <section
            data-onboarding="simulator-defender"
            aria-label="Defender"
            className="phone-bleed min-w-0 border-t border-edge bleed-px-0 @xl:border-t-0"
          >
            {defenderControl}
            <CombatDefences unit={defender} feelNoPain={feelNoPain} configured={configuredDefences} onAllocateEarlier={allocateEarlier} />
            {buffsUnderUnits ? <UnitBuffs initiallyOpen={buffsOpen === true}>{defenderBuffs}</UnitBuffs> : null}
          </section>
        </div>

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
          <div className="grid gap-x-3 gap-y-6 @xl:grid-cols-2">
            {phases.map(([phase]) => (
              <PhaseWeapons
                key={phase}
                phase={phase}
                plan={plans[phase]}
                hitRolls={hitRolls[phase]}
                statAdjustment={statAdjustments[phase]}
                options={scenarios[phase]?.options}
                attacker={attacker}
                busy={Boolean(scenarios[phase]) && matchupUpdating && !failed}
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
              className="group/buffs phone-bleed mt-3 border-t border-edge bleed-px-0"
              open={buffsOpen ?? startOpen}
              onToggle={(event) => event.currentTarget.open !== (buffsOpen ?? startOpen) && setBuffsOpen(event.currentTarget.open)}
            >
              <summary className="flex scroll-mt-header cursor-pointer list-none items-center gap-2 py-3 font-display text-lg font-semibold text-bone outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                <DisclosureChevron />
                Rules & buffs
              </summary>
              <div className="grid gap-4 pb-3 @xl:grid-cols-2">
                {attackerBuffs}
                {defenderBuffs}
              </div>
            </details>
          )}
          <section aria-label="Modifiers" className="phone-bleed border-t border-edge bleed-px-0">
            <ManualModifiers
              matchup={matchup}
              adjustments={adjustments}
              onAdjustmentsChange={setAdjustments}
              modifiers={modifiers}
              initiallyOpen={Boolean(Object.keys(initialSettings?.adjustments ?? {}).length)}
              startOpen={startOpen}
              onReset={resetModifiers}
            />
            <AppliedModifiers
              attacker={attacker}
              defender={defender}
              plans={plans}
              excludedWeapons={excludedWeapons}
              scenarios={scenarios}
              phaseSummary={modifiers.phaseSummary}
            />
          </section>
        </div>
        {several ? null : combinedProblem}
      </div>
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
        selected={Boolean(attacker && defender)}
        supported={several ? !focusFire?.error : Boolean(scenarios.ranged && scenarios.melee)}
      />
    </>
  )
}
