import type { CombatAdjustments } from '../../../core/combatAdjustments'
import { GuideHelp } from '../onboarding/GuideHelp'
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { posthog } from 'posthog-js'
import { ArrowLeftRight, Calculator } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ControlTooltip } from '../../components/ControlTooltip'
import { PageContent, PageHeader } from '../../components/Page'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT } from '../onboarding/onboarding'
import { CombatantCard } from './CombatantCard'
import { combatantPoints, joinedUnitName, totalPoints } from './combatantSummary'
import { OtherAttackers } from './OtherAttackers'
import { otherSide, useOtherAttackers } from './useOtherAttackers'
import { useMatchupSettings } from './useMatchupSettings'
import { useLinkedRosters } from './useLinkedRosters'
import { CombatMatchup } from './CombatMatchup'
import { CombatBuffControls } from './CombatBuffControls'
import type { RosterNavigation } from './SideUnitPicker'
import { RosterCombatComparison } from './RosterCombatComparison'
import { parseUnitChoice, SINGLE_UNIT, unitChoiceId } from './MatchupSidePicker'
import { type CombatRoster, useCombatant } from './useCombatant'
import { hasUnloadedMember } from './attachmentProblems'
import {
  decodeSimulatorState,
  encodeSimulatorState,
  rosterSourceKey,
  simulatorLinkFits,
  type SimulatorRosterSource,
} from '../../../contracts/simulatorState'
import type { MatchupSettings } from '../../../contracts/simulatorState'
import type { MatchupEstimateRequest } from '../../../contracts/combatCalculation'
import { combatUnitsQuery, factionIndexQuery, matchupEstimateQuery } from '../../queries'
import { useOfferedSides } from './offeredSides'
import { rosterTitle } from '../rosters/RosterSummary'
import { exampleMatchup, useRememberMatchup } from './matchupHistory'
import { StartingMatchups } from './StartingMatchups'
import { loadRosterSource } from './rosterSearch'
import { friendSealedEventLabel, friendSealedEventSource, useRosterOwners, useSimulatorRosters } from './rosterOwners'
import {
  linkableState,
  rosterUnitSide,
  type SessionSide,
  type SessionState,
  sessionSourceFromKey,
  sessionSourceKey,
  type SimulatorContext,
} from './simulatorSession'

const sidesOf = (state: Pick<SessionState, 'sides'> | null) => (state?.sides ?? []).flatMap((side) => side?.catalogueId ?? []).join(' ')

/** `shared` is the setup it opens with; each change after is reported through `onShare`. */
export const CombatSimulator = memo(function CombatSimulator({
  shared,
  onShare,
  reference,
}: {
  shared?: string
  onShare: (shared: string | undefined) => void
  reference?: 'datasheet'
}) {
  // A restored matchup opens as a new simulation, as a link would.
  const [session, setSession] = useState(() => ({ key: 0, shared }))
  const [sides, setSides] = useState(() => sidesOf(decodeSimulatorState(shared)))
  // Whole rosters compared in the matchup's place, whose sides its state doesn't hold.
  const [compared, setCompared] = useState<string | null>(null)
  const { data: index } = useQuery(factionIndexQuery())
  const units = useQuery(combatUnitsQuery())
  const example = units.data ? exampleMatchup(units.data) : null
  // The offers its units open with, read before the example is asked for.
  useOfferedSides(example?.sides, units)
  const restore = (value: string) => {
    if (!decodeSimulatorState(value)) return
    // A whole new matchup mounts, so it renders after the tap's frame is painted.
    startTransition(() => setSession((current) => ({ key: current.key + 1, shared: value })))
  }
  const share = useCallback(
    (state: SessionState | null) => {
      setSides(sidesOf(state))
      const linkable = state && linkableState(state)
      const encoded = linkable && encodeSimulatorState(linkable)
      onShare(encoded && simulatorLinkFits(encoded) ? encoded : undefined)
    },
    [onShare],
  )
  return (
    <main className="w-full">
      <PageHeader
        icon={Calculator}
        factions={(compared ?? sides).split(' ').flatMap((id) => index?.factions.find((entry) => entry.id === id) ?? [])}
        title="Combat simulator"
        help={<GuideHelp task="simulator">First matchup guide</GuideHelp>}
      />
      <PageContent>
        <SimulatorBody
          key={session.key}
          initial={decodeSimulatorState(session.shared)}
          onChange={share}
          onArmies={setCompared}
          reference={reference}
          footer={
            <StartingMatchups
              example={example}
              loading={units.isPending}
              onOpen={restore}
              onExample={() => {
                if (!example) return
                posthog.capture('combat_simulator_example_started')
                restore(encodeSimulatorState(example))
              }}
            />
          }
        />
      </PageContent>
    </main>
  )
})

export function SimulatorBody({
  entryPoint = 'standalone',
  initial,
  initialRosters,
  startWithRosters = false,
  context,
  sessionKey,
  liveKey,
  eventPairing,
  inDialog = false,
  reference,
  ephemeral = false,
  onChange,
  onArmies,
  onComparingChange,
  footer,
}: {
  entryPoint?: 'standalone' | 'roster' | 'battle'
  initial?: SessionState | null
  initialRosters?: { attacker: readonly string[]; defender: readonly string[] }
  startWithRosters?: boolean
  context?: SimulatorContext
  sessionKey?: string
  /** Changes as a battle's armies take losses, so the comparison follows them. */
  liveKey?: string
  eventPairing?: boolean
  inDialog?: boolean
  reference?: 'datasheet'
  /** Keeps nothing past the page, as for the sample battle: no recent matchups, and benchmark targets in page memory. */
  ephemeral?: boolean
  /** Every change to the unit matchup, or null once both sides are empty. */
  onChange?: (state: SessionState | null) => void
  onArmies?: (catalogueIds: string | null) => void
  onComparingChange?: (comparing: boolean) => void
  footer?: ReactNode
}) {
  const [comparingRosters, setComparingRosters] = useState(startWithRosters)
  const compareRosters = (comparing: boolean) => {
    setComparingRosters(comparing)
    onComparingChange?.(comparing)
  }
  // Its settings are those it opened with: the newest are in `settings`, which a modifier's press writes without redrawing the page.
  const [session, setSession] = useState(() => ({ key: 0, state: initial ?? null }))
  const settings = useRef(initial?.matchup)
  const readSettings = useCallback(() => settings.current, [])
  const rosterRequests = useRef<number[]>([])
  const body = useRef<HTMLDivElement>(null)
  /** The side last replaced, whose new card takes the focus its old one held. */
  const replaced = useRef<number | null>(null)
  const newRequest = (index: number) => (rosterRequests.current[index] = (rosterRequests.current[index] ?? 0) + 1)
  const [problem, setProblem] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const units = useQuery(combatUnitsQuery())
  const { saved, friendRosters, lentRosters, sealedEventRosters } = useSimulatorRosters()
  const factions = useQuery(factionIndexQuery())
  const titled = (roster: Parameters<typeof rosterTitle>[0] & { catalogueId: string }) =>
    rosterTitle(
      roster,
      factions.data?.factions.find((faction) => faction.id === roster.catalogueId),
    )
  const savedRosters = (saved.data ?? []).filter((roster) => !roster.archived)
  useEffect(
    () => onChange?.(session.state && { ...session.state, ...(settings.current ? { matchup: settings.current } : {}) }),
    [session.state, onChange],
  )
  const ownerOf = useRosterOwners()
  const contextRosters = context?.rosters ?? []
  const contextKeys = new Set(contextRosters.map(({ key }) => key))
  const sealedEventSources = new Map<string, SimulatorRosterSource>(
    sealedEventRosters.map((entry) => {
      const source = friendSealedEventSource(entry)
      return [rosterSourceKey(source), source]
    }),
  )
  const linked = session.state
  const linkedSides = linked && [...linked.sides, ...(linked.others ?? []).map((other) => other.side)]
  const {
    sources: linkedSources,
    linkedRoster,
    fieldedRoster,
    held,
    gone,
    loading: loadingRoster,
  } = useLinkedRosters(linkedSides ?? [], context, titled)
  // A side naming its unit by entry alone, as an older link does, opens as the VS pick the unit is offered as.
  const offered = useOfferedSides(linkedSides ?? undefined, units)
  const sides = offered.sides?.map((side) => {
    const roster = fieldedRoster(side)
    return { side: side?.roster && !roster ? null : side, roster }
  })
  const waiting = loadingRoster || offered.pending
  useEffect(() => {
    const index = replaced.current
    if (index === null || waiting) return
    replaced.current = null
    // The press was on a control the new matchup took away, unless the player has moved on since.
    if (!document.activeElement?.contains(body.current)) return
    const attacks = index === (session.state?.swapped ? 1 : 0)
    body.current
      ?.querySelector<HTMLElement>(`[data-onboarding='simulator-${attacks ? 'attacker' : 'defender'}'] [data-slot=combobox-trigger]`)
      ?.focus({ preventScroll: true })
  }, [session, waiting])
  // A linked roster this player does not otherwise list, such as another player's roster they opened.
  const listed = new Set([
    ...contextKeys,
    ...savedRosters.map(({ id }) => id),
    ...friendRosters.map(({ roster }) => roster.id),
    ...lentRosters.map(({ roster }) => roster.id),
    ...sealedEventSources.keys(),
  ])
  const otherRosters = [...new Map(linkedSources.map((source) => [rosterSourceKey(source), source])).entries()].flatMap(([key, source]) => {
    const { roster, name } = linkedRoster(source)
    return listed.has(key) || !roster ? [] : [{ id: key, label: name, catalogueId: roster.catalogueId }]
  })
  // Only the emptied sides' indices, so the key holds still while a first unit opens the matchup.
  const emptied = (sides ?? []).flatMap(({ side }, index) => (linkedSides?.[index]?.roster && !side ? [index] : [])).join()
  const missingRoster =
    !loadingRoster && Boolean(sides?.some(({ side, roster }, index) => linkedSides?.[index]?.roster && (!side || !roster)))
  // The emptied side leaves the matchup on its next change, so the notice is kept until another matchup opens.
  if (missingRoster && !problem) setProblem('A roster in this simulation is no longer available, so its side is empty.')
  /** Places 0 and 1 are the two sides, and those after them the units attacking beside the attacker. */
  const setSide = (index: number, side: SessionSide | null) => {
    newRequest(index)
    if (index < 2) replaced.current = index
    // The two sides are as they were for a unit beside the attacker, so the matchup between them keeps its settings.
    if (index < 2) settings.current = undefined
    setSession((current) => {
      const next = [...(current.state?.sides ?? [null, null])] as SessionState['sides']
      if (index < 2) next[index] = side
      const others = current.state?.others?.map((other, at) => (at === index - 2 ? { ...other, side } : other))
      return {
        key: current.key + 1,
        state: {
          v: 1,
          sides: next,
          swapped: current.state?.swapped ?? false,
          ...(others ? { others } : {}),
        },
      }
    })
    compareRosters(false)
    setProblem(null)
  }
  const loadRoster = async (key: string) => {
    const roster = held(key)
    if (roster) return roster
    const source = sessionSourceFromKey(key)
    return 'local' in source || gone(key) ? null : loadRosterSource(queryClient, source)
  }
  /** A roster's unit as a side, or null when the roster or unit is gone. */
  const loadRosterUnitSide = async (key: string, pickIndex: number) => {
    const roster = await loadRoster(key)
    return roster ? rosterUnitSide(roster, key, pickIndex) : null
  }
  const chooseRosterUnit = async (index: number, key: string, pickIndex: number) => {
    const request = newRequest(index)
    const side = await loadRosterUnitSide(key, pickIndex)
    if (request !== rosterRequests.current[index]) return
    if (side) setSide(index, side)
    else setProblem('That roster could not be opened.')
  }
  const swapped = linked?.swapped ?? false
  const unitChoice = (index: 0 | 1) => {
    const side = linked?.sides[index]
    if (!side) return SINGLE_UNIT
    const catalogueId = side.pick.catalogueId ?? side.catalogueId
    const name =
      units.data?.find((book) => book.catalogueId === catalogueId)?.units.find((unit) => unit.id === side.pick.entryId)?.name ?? 'Unit'
    return side.roster
      ? unitChoiceId({
          kind: 'roster',
          key: sessionSourceKey(side.roster),
          pickIndex: side.roster.unitIndex ?? side.roster.pickIndex,
          name: `${name} · ${sides?.[index]?.roster?.saved?.name ?? 'Roster'}`,
        })
      : unitChoiceId({ kind: 'datasheet', catalogueId: side.catalogueId, entryId: side.pick.entryId, name })
  }
  const fieldUnits = async (attacker: string, defender: string) => {
    const resolve = async (id: string, index: 0 | 1): Promise<SessionSide | null | undefined> => {
      if (id === unitChoice(index)) return linked?.sides[index] ?? null
      const unit = parseUnitChoice(id)
      if (!unit) return null
      if (unit.kind === 'datasheet')
        return { catalogueId: unit.catalogueId, pick: { entryId: unit.entryId, catalogueId: unit.catalogueId }, rules: {} }
      return (await loadRosterUnitSide(unit.key, unit.pickIndex)) ?? undefined
    }
    const requests = [newRequest(0), newRequest(1)]
    const [first, second] = await Promise.all([resolve(attacker, swapped ? 1 : 0), resolve(defender, swapped ? 0 : 1)])
    if (requests[0] !== rosterRequests.current[0] || requests[1] !== rosterRequests.current[1]) return
    settings.current = undefined
    setSession((state) => ({ key: state.key + 1, state: { v: 1, sides: [first ?? null, second ?? null], swapped: false } }))
    compareRosters(false)
    setProblem(first === undefined || second === undefined ? 'That roster could not be opened.' : null)
  }
  const unlisted = <T extends { id: string }>(options: T[]) => options.filter(({ id }) => !contextKeys.has(id))
  const ownedOption = ({ roster, owner }: (typeof lentRosters | typeof friendRosters)[number]) => ({
    id: roster.id,
    label: `${titled(roster)} · ${owner.name}`,
    catalogueId: roster.catalogueId,
  })
  const rosterGroups = [
    ...(context
      ? [{ label: context.group, options: contextRosters.map(({ key, label, catalogueId }) => ({ id: key, label, catalogueId })) }]
      : []),
    { label: 'Opened rosters', options: otherRosters },
    {
      label: 'Your rosters',
      options: unlisted(savedRosters.map((roster) => ({ id: roster.id, label: titled(roster), catalogueId: roster.catalogueId }))),
    },
    { label: "Friends' rosters", options: unlisted(friendRosters.map(ownedOption)) },
    { label: 'Lent by friends', options: unlisted(lentRosters.map(ownedOption)) },
    {
      label: "Friends' sealed rosters",
      options: unlisted(
        sealedEventRosters.map((entry) => ({
          id: rosterSourceKey(friendSealedEventSource(entry)),
          label: friendSealedEventLabel(entry),
          catalogueId: entry.catalogueId,
        })),
      ),
    },
  ]
  const rosterNavigation = (index: number): RosterNavigation => {
    const fielded = sides?.[index]?.roster?.saved
    const key = fielded ? sessionSourceKey(fielded.source) : null
    return {
      groups: rosterGroups,
      current: key,
      owner:
        contextRosters.find((entry) => entry.key === key)?.owners?.[0] ??
        (fielded && !('local' in fielded.source) ? ownerOf(fielded.source) : undefined),
      load: loadRoster,
      held,
      chooseRosterUnit: (rosterKey, pickIndex) => void chooseRosterUnit(index, rosterKey, pickIndex),
      replace: (side) => setSide(index, side),
    }
  }
  const share = useCallback(
    (state: SessionState) => {
      const { matchup, ...shared } = state
      const next = state.sides.some(Boolean) ? shared : null
      settings.current = next ? matchup : undefined
      setSession((current) => {
        const shown = current.state && { ...current.state, matchup: undefined }
        return JSON.stringify(shown) === JSON.stringify(next) ? current : { ...current, state: next }
      })
      onChange?.(next && state)
    },
    [onChange],
  )
  return (
    <RosterCombatComparison
      onArmies={onArmies}
      context={context}
      initialAttacker={initialRosters?.attacker}
      initialDefender={initialRosters?.defender}
      sessionKey={sessionKey}
      liveKey={liveKey}
      eventPairing={eventPairing}
      ephemeral={ephemeral}
      units={{
        active: !comparingRosters,
        onActiveChange: (active) => compareRosters(!active),
        opened: otherRosters,
        fielding: {
          catalogue: units.data ?? [],
          loadRoster,
          held,
          sides: swapped ? [unitChoice(1), unitChoice(0)] : [unitChoice(0), unitChoice(1)],
          field: (attacker, defender) => void fieldUnits(attacker, defender),
        },
        matchup: (
          // Named here, over the recent matchups too, so the result's column and bar read one width.
          <div ref={body} className="@container/simulator space-y-6 [&_[aria-label='Combat_matchup']>:first-child]:border-t-0">
            {problem ? <output className="block text-sm text-dim">{problem}</output> : null}
            {waiting ? (
              <p className="part p-4 text-sm text-dim">{loadingRoster ? 'Loading roster…' : 'Loading units…'}</p>
            ) : (
              <CombatSimulatorMatchup
                // A side whose roster is gone mounts empty rather than keeping its last unit as a lone
                // unit.
                key={`${session.key}:${emptied}`}
                source={entryPoint}
                roster={sides?.[0]?.roster}
                opponentRoster={sides?.[1]?.roster}
                firstRosters={rosterNavigation(0)}
                secondRosters={rosterNavigation(1)}
                fieldedRoster={fieldedRoster}
                otherRosters={(index) => rosterNavigation(index + 2)}
                onOthersReordered={() => rosterRequests.current.forEach((_, index) => index > 1 && newRequest(index))}
                settings={readSettings}
                initial={
                  linked && sides
                    ? {
                        ...linked,
                        sides: [sides[0]!.side, sides[1]!.side],
                        ...(linked.others ? { others: linked.others.map((other, at) => ({ ...other, side: sides[at + 2]!.side })) } : {}),
                      }
                    : null
                }
                onChange={share}
                inDialog={inDialog}
                reference={reference}
                ephemeral={ephemeral}
              />
            )}
            {footer}
          </div>
        ),
      }}
    />
  )
}

export function CombatSimulatorMatchup({
  source = 'standalone',
  roster,
  opponentRoster,
  firstRosters,
  secondRosters,
  otherRosters,
  onOthersReordered,
  fieldedRoster,
  inDialog = false,
  initial,
  settings: openedWith,
  onChange,
  reference,
  ephemeral = false,
}: {
  source?: 'standalone' | 'roster' | 'battle'
  roster?: CombatRoster
  opponentRoster?: CombatRoster
  firstRosters?: RosterNavigation
  secondRosters?: RosterNavigation
  otherRosters?: (index: number) => RosterNavigation
  /** Units after the first changed places, so a roster still opening for any of them no longer has one. */
  onOthersReordered?: () => void
  fieldedRoster?: (side: SessionSide | null) => CombatRoster | undefined
  inDialog?: boolean
  initial?: SessionState | null
  /** Reads the settings it opens with, which are newer than `initial`'s. */
  settings?: () => MatchupSettings | undefined
  onChange?: (state: SessionState) => void
  reference?: 'datasheet'
  ephemeral?: boolean
}) {
  const opened = useRef(false)
  const queryClient = useQueryClient()
  const save = useRememberMatchup()
  const remember = ephemeral ? undefined : save
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    posthog.capture('combat_simulator_opened', { source, ...(reference ? { reference } : {}) })
  }, [source, reference])
  const initialFirst = initial?.sides[0]
  const initialSecond = initial?.sides[1]
  const first = useCombatant(
    roster,
    initialFirst && {
      ...initialFirst,
      preferences: initialFirst.preferences ?? (!initial?.swapped ? initial?.matchup?.preferences : undefined),
    },
  )
  const second = useCombatant(
    opponentRoster,
    initialSecond && {
      ...initialSecond,
      preferences: initialSecond.preferences ?? (initial?.swapped ? initial?.matchup?.preferences : undefined),
    },
  )
  const [reversed, setReversed] = useState(initial?.swapped ?? false)
  const [attacker, defender] = reversed ? [second, first] : [first, second]
  const reads = useMemo(
    () =>
      attacker.request && defender.request
        ? {
            units: { attacker: attacker.request, defender: defender.request },
            ask: (request: MatchupEstimateRequest) => queryClient.query(matchupEstimateQuery(request)),
          }
        : undefined,
    [attacker.request, defender.request, queryClient],
  )
  const checkpoints = useRef(new Set<string>())
  const failed = attacker.price.isError || attacker.sheets.isError || defender.price.isError || defender.sheets.isError
  useEffect(() => {
    const steps = [
      ...(attacker.pick ? ['attacker_selected'] : []),
      ...(defender.pick ? ['defender_selected'] : []),
      ...(attacker.ready && defender.ready && !failed ? ['ready'] : []),
      ...(failed ? ['load_failed'] : []),
    ]
    for (const step of steps) {
      if (checkpoints.current.has(step)) continue
      checkpoints.current.add(step)
      posthog.capture('combat_simulator_setup_progressed', { source, step })
    }
  }, [source, attacker.pick, defender.pick, attacker.ready, defender.ready, failed])
  const direction = reversed ? 'reversed' : 'forward'
  const [initialSettings] = useState(() => openedWith?.() ?? initial?.matchup)
  const { settings, displayed, reportSettings } = useMatchupSettings({ attacker, defender, direction, initial: initialSettings })
  const calculated = useRef<string | null>(null)
  const others = useOtherAttackers({ direction, initial: initial?.others, fieldedRoster, onReordered: onOthersReordered })
  const { joined } = others
  const joining = joined.flatMap(({ report, phases }) => (report?.joining ? [{ ...report.joining, phases }] : []))
  const readDistance = () => {
    const { ranged: shooting, all: everyPhase }: CombatAdjustments = settings.read().adjustments
    return shooting?.distance ?? everyPhase?.distance
  }
  const distance = useSyncExternalStore(settings.subscribe, readDistance, readDistance)
  const linkedOthers = joined.length ? { others: joined.map((slot) => ({ side: otherSide(slot), phases: slot.phases })) } : {}
  const fielded = JSON.stringify({ v: 1, sides: [first.shared, second.shared], swapped: reversed, ...linkedOthers })
  const currentState = useCallback(() => {
    const { others: beside, ...sides } = JSON.parse(fielded) as SessionState
    return JSON.stringify({ ...sides, matchup: settings.read(), ...(beside ? { others: beside } : {}) } satisfies SessionState)
  }, [fielded, settings])
  const attackerPoints = combatantPoints(attacker)
  const attacking = [
    attackerPoints && totalPoints(attackerPoints),
    ...joined.flatMap(({ report }) => (report?.joining ? [report.points] : [])),
  ]
  // The address and recent simulations follow the matchup in a render of their own, after the tap's frame is painted.
  useEffect(() => {
    const share = () => startTransition(() => onChange?.(JSON.parse(currentState()) as SessionState))
    share()
    return settings.subscribe(share)
  }, [currentState, settings, onChange])
  const completed = useEffectEvent(() => calculated.current === currentState())
  useEffect(() => {
    const advance = () => {
      if (attacker.snapshot) advanceOnboarding('simulator', 'simulator-attacker', 'simulator-defender')
      if (attacker.snapshot && defender.snapshot && completed()) advanceOnboarding('simulator', 'simulator-defender', 'simulator-results')
    }
    advance()
    window.addEventListener(ONBOARDING_FOCUS_EVENT, advance)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, advance)
  }, [attacker.snapshot, defender.snapshot])
  return (
    <CombatMatchup
      entryPoint={source}
      fielded={displayed}
      chosen={{ attacker: Boolean(attacker.pick), defender: Boolean(defender.pick) }}
      settings={settings.read}
      onSettingsChange={reportSettings}
      onCompleted={() => {
        calculated.current = currentState()
        advanceOnboarding('simulator', 'simulator-defender', 'simulator-results')
        const linkable = linkableState({
          ...(JSON.parse(currentState()) as SessionState),
          sides: [first.remembered, second.remembered],
          ...(joined.length
            ? { others: joined.map(({ report, side, phases }) => ({ side: report ? report.remembered : side, phases })) }
            : {}),
        })
        const shared = linkable && encodeSimulatorState(linkable)
        if (!remember || !shared || !simulatorLinkFits(shared) || !attacker.ready || !defender.ready || !attacker.unit || !defender.unit)
          return
        remember({
          shared,
          attacker: [joinedUnitName(attacker), ...joined.flatMap(({ report }) => (report?.joining ? [report.name] : []))]
            .join(', ')
            .slice(0, 200),
          defender: joinedUnitName(defender),
        })
      }}
      preferences={attacker.weaponPreferences}
      invalidatedPreferences={attacker.invalidatedPreferences}
      onPreferencesChange={attacker.setWeaponPreferences}
      attacker={attacker.snapshot}
      defender={defender.snapshot}
      pending={!attacker.ready || !defender.ready}
      failed={failed}
      invalidAttachments={{
        attacker: hasUnloadedMember(attacker.sheets.data?.attachmentErrors),
        defender: hasUnloadedMember(defender.sheets.data?.attachmentErrors),
      }}
      reads={reads}
      inDialog={inDialog}
      loadoutSpace={attacker.loadoutSpace}
      attackerControl={
        <CombatantCard
          side="Attacker"
          heading={joined.length ? 'Attacker 1' : 'Attacker'}
          combatant={attacker}
          rosters={reversed ? secondRosters : firstRosters}
          headingAction={
            attacker.pick && defender.pick ? (
              <ControlTooltip
                label={
                  failed
                    ? 'Unit data could not load'
                    : !attacker.ready || !defender.ready
                      ? 'Loading the units…'
                      : 'Swap attacker and defender'
                }
              >
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="bg-panel text-dim active:not-aria-[haspopup]:translate-y-0"
                  aria-label="Swap attacker and defender"
                  onClick={() => setReversed((current) => !current)}
                  disabled={!attacker.snapshot || !defender.snapshot || !attacker.ready || !defender.ready || failed}
                >
                  <ArrowLeftRight aria-hidden />
                </Button>
              </ControlTooltip>
            ) : null
          }
        />
      }
      joining={
        joining.length || joined.some(({ report }) => report?.pending || report?.failed)
          ? {
              attacker: {
                name: attacker.unit?.name ?? 'Attacker',
                rules: attacker.allRules,
                choices: attacker.snapshot?.ruleChoices ?? {},
              },
              defender: {
                name: defender.unit?.name ?? 'Defender',
                rules: defender.allRules,
                choices: defender.snapshot?.ruleChoices ?? {},
              },
              others: joining,
              pending: joined.some(({ report }) => report?.pending),
              failed: joined.some(({ report }) => report?.failed),
            }
          : undefined
      }
      points={{
        attackers: attacking.reduce<number | null>((total, points) => (total === null || points === null ? null : total + points), 0),
        defender: combatantPoints(defender),
      }}
      otherAttackers={
        attacker.pick || joined.length ? (
          <OtherAttackers others={others} defender={defender} fieldedRoster={fieldedRoster} rosters={otherRosters} />
        ) : null
      }
      defenderControl={
        <CombatantCard
          side="Defender"
          combatant={defender}
          rosters={reversed ? firstRosters : secondRosters}
          offerTargets={Boolean(attacker.pick)}
        />
      }
      buffsUnderUnits={joined.length > 0}
      attackerBuffs={
        <CombatBuffControls
          side={joined.length ? 'Attacker 1' : 'Attacker'}
          combatant={attacker}
          opponent={defender}
          distance={distance}
          headed={!joined.length}
        />
      }
      defenderBuffs={
        <CombatBuffControls
          side="Defender"
          combatant={defender}
          opponent={attacker}
          distance={distance}
          several={joined.length > 0}
          headed={!joined.length}
        />
      }
    />
  )
}
