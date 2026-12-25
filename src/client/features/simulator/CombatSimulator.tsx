import type { CombatAdjustments } from '../../../core/combatAdjustments'
import { noExclusions } from '../../../core/combatMatchup'
import { GuideHelp } from '../onboarding/GuideHelp'
import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { posthog } from 'posthog-js'
import { ArrowLeftRight, Plus } from 'lucide-react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { ControlTooltip } from '../../components/ControlTooltip'
import { PageContent, PageHeader } from '../../components/Page'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT } from '../onboarding/onboarding'
import { CombatantCard } from './CombatantCard'
import { combatantPoints, joinedUnitName, totalPoints } from './combatantSummary'
import { MAX_FOCUS_FIRE_ATTACKERS } from '../../../core/combat'
import { OtherAttacker as OtherAttackerCard, type OtherAttackerReport } from './OtherAttacker'
import { CombatMatchup, type FieldedMatchup } from './CombatMatchup'
import { CombatBuffControls } from './CombatBuffControls'
import type { RosterNavigation } from './SideUnitPicker'
import { RosterCombatComparison } from './RosterCombatComparison'
import { parseUnitChoice, SINGLE_UNIT, unitChoiceId } from './MatchupSidePicker'
import { type CombatRoster, useCombatant } from './useCombatant'
import { unitPick } from './battleUnits'
import { hasUnloadedMember } from './attachmentProblems'
import {
  decodeSimulatorState,
  encodeSimulatorState,
  type MatchupSettings,
  rosterSourceKey,
  simulatorLinkFits,
  type SimulatorRosterSource,
} from '../../../contracts/simulatorState'
import type { MatchupEstimateRequest } from '../../../contracts/combatCalculation'
import {
  battleQuery,
  combatUnitsQuery,
  factionIndexQuery,
  matchupEstimateQuery,
  sealedEventRosterQuery,
  sharedRosterQuery,
} from '../../queries'
import { useOfferedSides } from './offeredSides'
import { rosterTitle } from '../rosters/RosterSummary'
import { exampleMatchup, useMatchupHistory } from './matchupHistory'
import { RecentSimulations } from './RecentSimulations'
import { fieldedCombatRoster, sealedCombatRoster } from './rosterCombat'
import { loadRosterSource } from './rosterSearch'
import { friendSealedEventLabel, friendSealedEventSource, useRosterOwners, useSimulatorRosters } from './rosterOwners'
import {
  linkableState,
  rosterUnitSide,
  type OtherAttacker,
  type SessionRosterSource,
  type SessionSide,
  type SessionState,
  sessionSourceFromKey,
  sessionSourceKey,
  type SimulatorContext,
} from './simulatorSession'

/** A side's roster with that roster's current contents; null when the roster or its unit is gone. */
function savedRosterSide(side: SessionSide, roster: CombatRoster | null, name: string): CombatRoster | null {
  if (!roster || roster.catalogueId !== side.catalogueId) return null
  const { pickIndex, unitIndex, ...source } = side.roster!
  const index =
    roster.picks[pickIndex]?.entryId === side.pick.entryId
      ? pickIndex
      : roster.picks.findIndex((pick) => pick.entryId === side.pick.entryId && pick.attachedTo === undefined)
  if (index < 0) return null
  if (unitIndex !== undefined && roster.battle?.units[unitIndex]?.available && unitPick(roster, unitIndex) === index)
    return { ...roster, pickIndex: unitIndex, saved: { source, name } }
  // A live battle army keeps its own surviving unit as the fallback, so a unit destroyed while the simulator is open
  // hands the side to a unit still standing.
  if (roster.battle?.units[index]?.available === false) return { ...roster, saved: { source, name } }
  return { ...roster, pickIndex: index, saved: { source, name } }
}

/** The standalone page keeps its matchup in the URL, so a link reopens the same calculation. */
/** `shared` is the setup it opens with; each change after is reported through `onShare`. */
export const CombatSimulator = memo(function CombatSimulator({
  shared,
  onShare,
  reference,
}: {
  shared?: string
  onShare: (shared: string | undefined) => void
  /** The reference page that opened the simulator, if one did. */
  reference?: 'datasheet'
}) {
  // A restored matchup opens as a new simulation, as a link would.
  const [session, setSession] = useState(() => ({ key: 0, shared }))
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
      const linkable = state && linkableState(state)
      const encoded = linkable && encodeSimulatorState(linkable)
      onShare(encoded && simulatorLinkFits(encoded) ? encoded : undefined)
    },
    [onShare],
  )
  return (
    <main className="w-full">
      <PageHeader
        title="Combat simulator"
        help={<GuideHelp task="simulator">First matchup guide</GuideHelp>}
        description="Compare shooting and melee between units or whole rosters. Try an editable example of led Intercessors against Lychguard, or choose your own matchup."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={!example}
              onClick={() => {
                if (!example) return
                posthog.capture('combat_simulator_example_started')
                restore(encodeSimulatorState(example))
              }}
            >
              Try an example
            </Button>
            {!units.isPending && !example ? (
              <p className="w-full text-sm text-dim">Example unavailable. Choose your own units below.</p>
            ) : null}
          </div>
        }
      />
      <PageContent>
        <SimulatorBody
          key={session.key}
          initial={decodeSimulatorState(session.shared)}
          onChange={share}
          reference={reference}
          footer={<RecentSimulations onOpen={restore} />}
        />
      </PageContent>
    </main>
  )
})

/**
 * The simulator wherever it opens: a unit matchup whose sides can field any datasheet or any unit of any roster the
 * player can open, or a comparison of whole rosters. The page keeps it in its address; a dialog keeps it in memory and
 * lists the rosters of the place it opened from first.
 */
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
  onComparingChange,
  footer,
}: {
  /** Where the simulator opened, for its telemetry. */
  entryPoint?: 'standalone' | 'roster' | 'battle'
  /** The unit matchup it opens with. */
  initial?: SessionState | null
  /** The rosters each side of the comparison starts with, until the player chooses their own. */
  initialRosters?: { attacker: readonly string[]; defender: readonly string[] }
  startWithRosters?: boolean
  context?: SimulatorContext
  /** Where the comparison remembers its last rosters. */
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
  onComparingChange?: (comparing: boolean) => void
  footer?: ReactNode
}) {
  const [comparingRosters, setComparingRosters] = useState(startWithRosters)
  const compareRosters = (comparing: boolean) => {
    setComparingRosters(comparing)
    onComparingChange?.(comparing)
  }
  const [session, setSession] = useState(() => ({ key: 0, state: initial ?? null }))
  // By the side's place among the two sides, then the units attacking after them.
  const rosterRequests = useRef<number[]>([])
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
  useEffect(() => onChange?.(session.state), [session.state, onChange])
  const ownerOf = useRosterOwners()
  const contextRosters = context?.rosters ?? []
  const contextKeys = new Set(contextRosters.map(({ key }) => key))
  const held = (key: string) => contextRosters.find((entry) => entry.key === key)?.roster
  const gone = (key: string) => context?.gone?.includes(key) ?? false
  const sealedEventSources = new Map<string, SimulatorRosterSource>(
    sealedEventRosters.map((entry) => {
      const source = friendSealedEventSource(entry)
      return [rosterSourceKey(source), source]
    }),
  )
  const linked = session.state
  // Rosters this simulator holds are fielded as held; every other roster is opened by its source.
  const linkedSides = linked && [...linked.sides, ...(linked.others ?? []).map((other) => other.side)]
  const linkedSources = (linkedSides ?? []).flatMap((side) =>
    side?.roster && !('local' in side.roster) && !held(rosterSourceKey(side.roster)) && !gone(rosterSourceKey(side.roster))
      ? [side.roster as SimulatorRosterSource]
      : [],
  )
  const linkedIds = [...new Set(linkedSources.flatMap((source) => ('id' in source ? [source.id] : [])))]
  const linkedSealedEvents = new Map(
    linkedSources.flatMap((source) => ('sealedEvent' in source ? [[rosterSourceKey(source), source.sealedEvent]] : [])),
  )
  const linkedBattles = [...new Set(linkedSources.flatMap((source) => ('battle' in source ? [source.battle.token] : [])))]
  const linkedRosters = useQueries({ queries: linkedIds.map((id) => sharedRosterQuery(id)) })
  const linkedSealedEventRosters = useQueries({
    queries: [...linkedSealedEvents.values()].map(({ token, eventToken, userId }) => sealedEventRosterQuery(token, eventToken, userId)),
  })
  const linkedBattleScreens = useQueries({ queries: linkedBattles.map((token) => battleQuery(token)) })
  const linkedRoster = (source: SessionRosterSource): { roster: CombatRoster | null; name: string } => {
    const entry = contextRosters.find(({ key }) => key === sessionSourceKey(source))
    if (entry?.roster) return { roster: entry.roster, name: entry.label }
    if ('local' in source || gone(sessionSourceKey(source))) return { roster: null, name: '' }
    if ('id' in source) {
      const roster = linkedRosters[linkedIds.indexOf(source.id)]?.data
      return {
        roster: roster ? { ...roster, pickIndex: 0 } : null,
        name: entry?.label ?? (roster ? titled({ ...roster, unitCount: roster.picks.length }) : ''),
      }
    }
    if ('battle' in source) {
      const fielded = fieldedCombatRoster(linkedBattleScreens[linkedBattles.indexOf(source.battle.token)]?.data, source.battle.playerId)
      return { roster: fielded.roster, name: entry?.label ?? fielded.name }
    }
    const roster = linkedSealedEventRosters[[...linkedSealedEvents.keys()].indexOf(rosterSourceKey(source))]?.data
    return { roster: sealedCombatRoster(roster), name: entry?.label ?? roster?.name ?? '' }
  }
  // A side naming its unit by entry alone, as an older link does, opens as the VS pick the unit is offered as.
  const offered = useOfferedSides(linkedSides ?? undefined, units)
  const fieldedRoster = (side: SessionSide | null) => {
    if (!side?.roster) return undefined
    const { roster, name } = linkedRoster(side.roster)
    return savedRosterSide(side, roster, name) ?? undefined
  }
  const sides = offered.sides?.map((side) => {
    const roster = fieldedRoster(side)
    return { side: side?.roster && !roster ? null : side, roster }
  })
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
  const loadingRoster = [...linkedRosters, ...linkedSealedEventRosters, ...linkedBattleScreens].some((query) => query.isPending)
  const missingRoster =
    !loadingRoster && Boolean(sides?.some(({ side, roster }, index) => linkedSides?.[index]?.roster && (!side || !roster)))
  // The emptied side leaves the matchup on its next change, so the notice is kept until another matchup opens.
  if (missingRoster && !problem) setProblem('A roster in this simulation is no longer available, so its side is empty.')
  /** Places 0 and 1 are the two sides, and those after them the units attacking beside the attacker. */
  const setSide = (index: number, side: SessionSide | null) => {
    newRequest(index)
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
          // The two sides are as they were, so the matchup between them keeps its settings.
          ...(index < 2 || !current.state?.matchup ? {} : { matchup: current.state.matchup }),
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
  /** What a side fields in the unit matchup, as the side pickers name it. */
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
    setSession((state) => ({ key: state.key + 1, state: { v: 1, sides: [first ?? null, second ?? null], swapped: false } }))
    compareRosters(false)
    setProblem(first === undefined || second === undefined ? 'That roster could not be opened.' : null)
  }
  const unlisted = <T extends { id: string }>(options: T[]) => options.filter(({ id }) => !contextKeys.has(id))
  const rosterGroups = [
    ...(context
      ? [{ label: context.group, options: contextRosters.map(({ key, label, catalogueId }) => ({ id: key, label, catalogueId })) }]
      : []),
    { label: 'Opened rosters', options: otherRosters },
    {
      label: 'Your rosters',
      options: unlisted(savedRosters.map((roster) => ({ id: roster.id, label: titled(roster), catalogueId: roster.catalogueId }))),
    },
    {
      label: "Friends' rosters",
      options: unlisted(
        friendRosters.map(({ roster, owner }) => ({
          id: roster.id,
          label: `${titled(roster)} · ${owner.name}`,
          catalogueId: roster.catalogueId,
        })),
      ),
    },
    {
      label: 'Lent by friends',
      options: unlisted(
        lentRosters.map(({ roster, owner }) => ({
          id: roster.id,
          label: `${titled(roster)} · ${owner.name}`,
          catalogueId: roster.catalogueId,
        })),
      ),
    },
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
  const share = useCallback((state: SessionState) => {
    const next = state.sides.some(Boolean) ? state : null
    setSession((current) => (JSON.stringify(current.state) === JSON.stringify(next) ? current : { ...current, state: next }))
  }, [])
  return (
    <RosterCombatComparison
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
        fielding: {
          catalogue: units.data ?? [],
          loadRoster,
          held,
          sides: swapped ? [unitChoice(1), unitChoice(0)] : [unitChoice(0), unitChoice(1)],
          field: (attacker, defender) => void fieldUnits(attacker, defender),
        },
        matchup: (
          // The rule above the simulator already sits over the matchup, so its own first rule is left off.
          <div className="space-y-6 [&>[aria-label='Combat_matchup']>:first-child]:border-t-0">
            {problem ? <output className="block text-sm text-dim">{problem}</output> : null}
            {loadingRoster || offered.pending ? (
              <p className="part p-4 text-sm text-dim">{loadingRoster ? 'Loading roster…' : 'Loading units…'}</p>
            ) : (
              <CombatSimulatorMatchup
                // A side whose roster is gone, such as a battle army with nothing left standing, mounts empty rather
                // than keeping its last unit as a lone unit.
                key={`${session.key}:${emptied}`}
                source={entryPoint}
                roster={sides?.[0]?.roster}
                opponentRoster={sides?.[1]?.roster}
                firstRosters={rosterNavigation(0)}
                secondRosters={rosterNavigation(1)}
                fieldedRoster={fieldedRoster}
                otherRosters={(index) => rosterNavigation(index + 2)}
                onOthersReordered={() => rosterRequests.current.forEach((_, index) => index > 1 && newRequest(index))}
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

/** A unit attacking after the first: what it opened with, and what its card last reported. */
type OtherSlot = OtherAttacker & { key: number; roster?: CombatRoster; report?: OtherAttackerReport }
const otherSide = ({ side, report }: OtherSlot) => (report ? report.shared : side)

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
  onChange,
  reference,
  ephemeral = false,
}: {
  source?: 'standalone' | 'roster' | 'battle'
  roster?: CombatRoster
  opponentRoster?: CombatRoster
  /** Each side's way into the rosters the player can open. */
  firstRosters?: RosterNavigation
  secondRosters?: RosterNavigation
  otherRosters?: (index: number) => RosterNavigation
  /** Units after the first changed places, so a roster still opening for any of them no longer has one. */
  onOthersReordered?: () => void
  /** The roster a side names, with its current contents. */
  fieldedRoster?: (side: SessionSide | null) => CombatRoster | undefined
  inDialog?: boolean
  initial?: SessionState | null
  onChange?: (state: SessionState) => void
  reference?: 'datasheet'
  ephemeral?: boolean
}) {
  const opened = useRef(false)
  const queryClient = useQueryClient()
  const history = useMatchupHistory()
  const remember = ephemeral ? undefined : history.remember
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
  const matchupKey = `${reversed}:${attacker.identity}:${defender.identity}`
  const activeMatchup = useRef(matchupKey)
  useLayoutEffect(() => {
    activeMatchup.current = matchupKey
  }, [matchupKey])
  const fielded: FieldedMatchup = { key: matchupKey, reversed, attacker: attacker.identity, defender: defender.identity }
  // The matchup on show, which stays the last one until both units of the next have loaded.
  const [displayed, setDisplayed] = useState(fielded)
  if (attacker.ready && defender.ready && displayed.key !== matchupKey) setDisplayed(fielded)
  type Stored = { key: string; attacker: string; defender: string; value?: MatchupSettings }
  // Each direction keeps its own settings, so swapping back returns to the matchup the player set up.
  const [settings, setSettings] = useState<Record<'forward' | 'reversed', Stored | undefined>>(() => ({
    forward: undefined,
    reversed: undefined,
    [reversed ? 'reversed' : 'forward']: {
      key: matchupKey,
      attacker: attacker.identity,
      defender: defender.identity,
      value: initial?.matchup,
    },
  }))
  const direction = reversed ? 'reversed' : 'forward'
  const reportSettings = useCallback(
    (value: MatchupSettings) => {
      if (displayed.key !== matchupKey || activeMatchup.current !== matchupKey) return
      setSettings((current) =>
        current[direction]?.key === matchupKey && JSON.stringify(current[direction]?.value) === JSON.stringify(value)
          ? current
          : { ...current, [direction]: { key: matchupKey, attacker: attacker.identity, defender: defender.identity, value } },
      )
    },
    [matchupKey, displayed.key, direction, attacker.identity, defender.identity],
  )
  // Modifiers describe the situation, so they outlast a change of unit; weapon switches and allocation belong to the unit.
  const stored = settings[direction]
  const carried =
    stored?.key === matchupKey
      ? stored.value
      : stored?.value && {
          ...stored.value,
          excluded: stored.attacker === attacker.identity ? stored.value.excluded : noExclusions(),
          allocation: stored.defender === defender.identity ? stored.value.allocation : [],
        }
  const matchup = {
    ...(carried ?? {
      adjustments: {},
      excluded: noExclusions(),
      allocation: [],
    }),
    preferences: attacker.weaponPreferences,
  }
  const calculated = useRef<string | null>(null)
  // Each direction keeps its own, as it keeps its settings: the units beside one attacker don't attack it once it defends.
  const [others, setOthers] = useState<Record<'forward' | 'reversed', readonly OtherSlot[]>>(() => ({
    forward: [],
    reversed: [],
    [direction]: (initial?.others ?? []).map((other, key) => ({ ...other, key, roster: fieldedRoster?.(other.side) })),
  }))
  const nextKey = useRef(initial?.others?.length ?? 0)
  const joined = others[direction]
  const editOthers = (update: (slots: readonly OtherSlot[]) => readonly OtherSlot[]) =>
    setOthers((current) => {
      const next = update(current[direction])
      return next === current[direction] ? current : { ...current, [direction]: next }
    })
  const editOther = (key: number, change: Partial<OtherSlot>) =>
    editOthers((slots) => {
      const held = slots.find((slot) => slot.key === key)
      if (!held || Object.entries(change).every(([field, value]) => held[field as keyof OtherSlot] === value)) return slots
      return slots.map((slot) => (slot === held ? { ...slot, ...change } : slot))
    })
  // Adding, moving and removing a unit each take away or displace the button that was pressed, so the focus follows the unit.
  const attackers = useRef<HTMLDivElement>(null)
  const focusNext = useRef<number | 'add' | null>(null)
  useEffect(() => {
    if (focusNext.current === null) return
    const place = joined.findIndex(({ key }) => key === focusNext.current)
    const sections = attackers.current?.querySelectorAll<HTMLElement>(':scope > section')
    const target = place < 0 ? attackers.current?.querySelector<HTMLElement>('[data-add-attacker]') : sections?.[place]
    focusNext.current = null
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [joined])
  const joining = joined.flatMap(({ report, phases }) => (report?.joining ? [{ ...report.joining, phases }] : []))
  const { ranged: shooting, all: everyPhase }: CombatAdjustments = matchup.adjustments
  const distance = shooting?.distance ?? everyPhase?.distance
  const linkedOthers = joined.length ? { others: joined.map((slot) => ({ side: otherSide(slot), phases: slot.phases })) } : {}
  const state = JSON.stringify({ v: 1, sides: [first.shared, second.shared], swapped: reversed, matchup, ...linkedOthers })
  const attackerPoints = combatantPoints(attacker)
  const attacking = [
    attackerPoints && totalPoints(attackerPoints),
    ...joined.flatMap(({ report }) => (report?.joining ? [report.points] : [])),
  ]
  // The address and recent simulations follow the matchup in a render of their own, after the tap's frame is painted.
  useEffect(() => {
    startTransition(() => onChange?.(JSON.parse(state) as SessionState))
  }, [state, onChange])
  useEffect(() => {
    const advance = () => {
      if (attacker.snapshot) advanceOnboarding('simulator', 'simulator-attacker', 'simulator-defender')
      if (attacker.snapshot && defender.snapshot && calculated.current === state)
        advanceOnboarding('simulator', 'simulator-defender', 'simulator-results')
    }
    advance()
    window.addEventListener(ONBOARDING_FOCUS_EVENT, advance)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, advance)
  }, [attacker.snapshot, defender.snapshot, state])
  return (
    <CombatMatchup
      entryPoint={source}
      fielded={displayed}
      initialSettings={matchup}
      onSettingsChange={reportSettings}
      onCompleted={() => {
        calculated.current = state
        advanceOnboarding('simulator', 'simulator-defender', 'simulator-results')
        const linkable = linkableState({
          ...(JSON.parse(state) as SessionState),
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
            <ControlTooltip
              label={
                !attacker.snapshot || !defender.snapshot
                  ? 'Choose both units first'
                  : failed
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
          <div ref={attackers}>
            {joined.map((slot, index) => (
              <OtherAttackerCard
                key={slot.key}
                side={`Attacker ${index + 2}`}
                initial={otherSide(slot)}
                roster={fieldedRoster?.(otherSide(slot)) ?? slot.roster}
                rosters={otherRosters?.(index)}
                phases={slot.phases}
                defender={defender}
                onPhases={(phases) => editOther(slot.key, { phases })}
                onReport={(report) => editOther(slot.key, { report })}
                onEarlier={
                  index
                    ? () => {
                        onOthersReordered?.()
                        focusNext.current = slot.key
                        editOthers((slots) =>
                          slots.map((held, at) => (at === index - 1 ? slots[index]! : at === index ? slots[index - 1]! : held)),
                        )
                      }
                    : undefined
                }
                onRemove={() => {
                  onOthersReordered?.()
                  focusNext.current = 'add'
                  editOthers((slots) => slots.filter(({ key }) => key !== slot.key))
                }}
              />
            ))}
            <div className="phone-bleed space-y-2 border-t border-edge bleed-px-0 py-3">
              {joined.length ? (
                <p className="text-xs text-dim">
                  They attack in this order: every unit shoots, then every unit fights, and each meets what the ones before it leave. Manual
                  modifiers to attacks apply to Attacker 1 only.
                </p>
              ) : null}
              {joined.length < MAX_FOCUS_FIRE_ATTACKERS - 1 ? (
                <Button
                  variant="outline"
                  data-add-attacker
                  className="max-sm:h-11"
                  onClick={() => {
                    const key = nextKey.current++
                    focusNext.current = key
                    editOthers((slots) => [...slots, { key, side: null, phases: 'both' }])
                  }}
                >
                  <Plus aria-hidden />
                  Add another attacker
                </Button>
              ) : null}
            </div>
          </div>
        ) : null
      }
      defenderControl={<CombatantCard side="Defender" combatant={defender} rosters={reversed ? firstRosters : secondRosters} />}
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
