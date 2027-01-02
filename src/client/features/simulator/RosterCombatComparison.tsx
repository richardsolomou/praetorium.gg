import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Crosshair, Swords } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { combatUnitsQuery, factionIndexQuery } from '../../queries'
import { openSealedEventRoster, sharedRoster } from '../../functions'
import { rosterSourceFromKey, rosterSourceKey, type SimulatorRosterSource } from '../../../contracts/simulatorState'
import { SAMPLE_BATTLE_TOKEN } from '../../../contracts/battles'
import { localRosterKey, rosterUnitSide, type SimulatorContext } from './simulatorSession'
import { loadRosterSource } from './rosterSearch'
import type { RosterOption } from './RosterPicker'
import { sealedCombatRoster } from './rosterCombat'
import { errorMessage } from '../../queryClient'
import { useStoredValue, writeStoredValue } from '../../storedValue'
import { useHydrated } from '../../useClientValue'
import { rosterTitle } from '../rosters/RosterSummary'
import { SimulatorBody } from './CombatSimulator'
import { CombatDialog } from './RosterCombatDialog'
import type { CombatRoster } from './useCombatant'
import { useRosterCombatRun } from './useRosterCombatRun'
import { readRosterCombatSelection, writeRosterCombatSelection } from './rosterCombatCache'
import type { RosterCombatUnit } from './rosterCombat'
import { RosterCombatTable } from './RosterCombatTable'
import { BenchmarkTargets } from './BenchmarkTargets'
import { offeredRoster } from './offeredSides'
import { CompareRostersContext, type CompareRosters } from './SideUnitPicker'
import { MatchupSidePicker, parseUnitChoice, SINGLE_UNIT, type UnitSources } from './MatchupSidePicker'
import { ControlTooltip } from '../../components/ControlTooltip'
import { benchmarkRosters, defaultBenchmarkTargets, parseBenchmarkTargets, type BenchmarkTarget } from './benchmarks'
import { countLabel } from '../../text'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { friendSealedEventLabel, friendSealedEventSource, OwnerAvatars, type RosterOwner, useSimulatorRosters } from './rosterOwners'

export type RosterCombatSource = {
  id: string
  label: string
  catalogueId?: string
  owners?: readonly RosterOwner[]
  group?: string
  load: (signal: AbortSignal) => Promise<readonly CombatRoster[]>
}
const BENCHMARKS = 'benchmarks'
const NONE: readonly string[] = []
const single = (id: string) => id === BENCHMARKS || id === SINGLE_UNIT || parseUnitChoice(id) !== null
const unitOrEmpty = (ids: readonly string[]) => ids.length === 1 && (ids[0] === SINGLE_UNIT || parseUnitChoice(ids[0]!) !== null)

export function RosterCombatComparison({
  context,
  initialAttacker = NONE,
  initialDefender = NONE,
  liveKey,
  sessionKey = 'simulator',
  eventPairing = false,
  ephemeral = false,
  onArmies,
  units,
}: {
  /** The rosters of the place the simulator opened from, listed first. */
  context?: SimulatorContext
  initialAttacker?: readonly string[]
  initialDefender?: readonly string[]
  liveKey?: string
  sessionKey?: string
  eventPairing?: boolean
  /** Keeps the benchmark targets in page memory, under a key the sample battle forgets. */
  ephemeral?: boolean
  /** Each side's first army by catalogue id, or null while the unit matchup is shown in its place. */
  onArmies?: (catalogueIds: string | null) => void
  /**
   * Shown in place of the table while neither side holds more than one unit; the unit matchup's own
   * pickers choose each side, so the sides row is left out of it.
   */
  units: {
    matchup: ReactNode
    active: boolean
    onActiveChange: (active: boolean) => void
    /** Rosters a link opened, such as another player's, which no list here holds. */
    opened: readonly { id: string; catalogueId: string }[]
    fielding: UnitSources & {
      sides: readonly [string, string]
      field: (attacker: string, defender: string) => void
    }
  }
}) {
  const { me, saved, friendRosters, lentRosters, sealedEventRosters } = useSimulatorRosters()
  const activeRosters = saved.data?.filter((roster) => !roster.archived) ?? []
  const factions = useQuery(factionIndexQuery())
  const catalogue = useQuery(combatUnitsQuery())
  const storageKey = `praetorium.combat-benchmarks.v1:${me.data?.id ?? 'guest'}${ephemeral ? `:${SAMPLE_BATTLE_TOKEN}` : ''}`
  const storedBenchmarks = useStoredValue(storageKey)
  const storedTargets = useMemo(() => parseBenchmarkTargets(storedBenchmarks), [storedBenchmarks])
  // Each account keeps its own targets, so they are read once the browser knows whose they are.
  const targetsLoaded = useHydrated() && !me.isPending
  const [storageProblem, setStorageProblem] = useState<string | null>(null)
  const defaults = defaultBenchmarkTargets(catalogue.data ?? [])
  const savedTargets = targetsLoaded ? storedTargets : null
  const targets = savedTargets ?? defaults.targets
  // Rosters a picker's search found and the reader chose, kept for as long as this comparison is open.
  const [found, setFound] = useState<RosterOption[]>([])
  const queryClient = useQueryClient()
  // The place the simulator opened from lists its rosters first, and only there.
  const contextKeys = new Set(context?.rosters.map(({ key }) => key))
  const listed = new Set([
    ...contextKeys,
    ...activeRosters.map(({ id }) => id),
    ...friendRosters.map(({ roster }) => roster.id),
    ...lentRosters.map(({ roster }) => roster.id),
  ])
  const searchListed = new Set([
    ...listed,
    ...found.map(({ id }) => id),
    ...sealedEventRosters.map((entry) => rosterSourceKey(friendSealedEventSource(entry))),
  ])
  const sourceOption = (group: string, key: string, source: SimulatorRosterSource, name: string, catalogueId: string) => ({
    id: key,
    catalogueId,
    group,
    label: name,
    load: async () => {
      const roster = await loadRosterSource(queryClient, source)
      if (!roster) throw new Error('This roster is no longer available.')
      return [roster]
    },
  })
  const sharedOption = (
    roster: Parameters<typeof rosterTitle>[0] & { id: string; catalogueId: string },
    from?: { group: string; owner: RosterOwner },
  ): RosterCombatSource => {
    const title = rosterTitle(
      roster,
      factions.data?.factions.find((faction) => faction.id === roster.catalogueId),
    )
    return {
      id: roster.id,
      catalogueId: roster.catalogueId,
      label: from ? `${title} · ${from.owner.name}` : title,
      ...(from ? { group: from.group, owners: [from.owner] } : {}),
      load: async (signal) => {
        const data = await sharedRoster({ data: { id: roster.id }, signal })
        if (!data) throw new Error('This roster is no longer available.')
        return [{ ...data, pickIndex: 0, ...(from ? { owner: from.owner } : {}) }]
      },
    }
  }
  const options: RosterCombatSource[] = [
    {
      id: BENCHMARKS,
      label: 'Benchmark targets',
      load: async () => {
        const index = catalogue.data
        if (!index) throw new Error('Benchmark unit data is still loading. Try again.')
        if (!savedTargets && defaults.missing.length)
          throw new Error(`Some default benchmarks are unavailable: ${defaults.missing.join(', ')}. Edit or reset the target set.`)
        return Promise.all(benchmarkRosters(targets, index).map((roster) => offeredRoster(queryClient, roster, index)))
      },
    },
    ...(context?.rosters ?? []).map(({ key, label, catalogueId, owners, roster }) => ({
      id: key,
      label,
      catalogueId,
      owners,
      group: context!.group,
      load: async () => {
        const loaded = roster ?? (await units.fielding.loadRoster(key))
        if (!loaded) throw new Error('This roster is no longer available.')
        return [{ ...loaded, ...(owners?.[0] ? { owner: owners[0] } : {}) }]
      },
    })),
    ...activeRosters.filter(({ id }) => !contextKeys.has(id)).map((roster) => sharedOption(roster)),
    ...friendRosters
      .filter(({ roster }) => !contextKeys.has(roster.id))
      .map(({ roster, owner }) => sharedOption(roster, { group: "Friends' rosters", owner })),
    ...lentRosters
      .filter(({ roster }) => !contextKeys.has(roster.id))
      .map(({ roster, owner }) => sharedOption(roster, { group: 'Lent by friends', owner })),
    ...found.flatMap(({ id, label, catalogueId }) =>
      listed.has(id) ? [] : [sourceOption('Found rosters', id, rosterSourceFromKey(id), label, catalogueId ?? '')],
    ),
    ...sealedEventRosters
      .filter((entry) => !contextKeys.has(rosterSourceKey(friendSealedEventSource(entry))))
      .map((entry) => {
        const { sealedEvent } = friendSealedEventSource(entry)
        const owner = { id: entry.userId, name: entry.ownerName, image: entry.ownerImage, colour: entry.ownerColour }
        return {
          id: rosterSourceKey({ sealedEvent }),
          catalogueId: entry.catalogueId,
          group: "Friends' sealed rosters",
          owners: [owner],
          label: friendSealedEventLabel(entry),
          load: async (signal: AbortSignal) => {
            const roster = sealedCombatRoster(
              await openSealedEventRoster({
                data: { token: sealedEvent.token, eventToken: sealedEvent.eventToken, userId: sealedEvent.userId },
                signal,
              }),
            )
            if (!roster) throw new Error('This revealed roster has no saved loadouts available to simulate.')
            return [{ ...roster, owner }]
          },
        }
      }),
  ]
  const selectionKey = `${storageKey}:${sessionKey}`
  const initialSelection = () => {
    const stored = readRosterCombatSelection(selectionKey)
    return {
      attacker: stored?.attacker ?? initialAttacker,
      defender: stored?.defender ?? (initialDefender.length ? initialDefender : [BENCHMARKS]),
    }
  }
  const [attackerIds, setAttackerIds] = useState(() => initialSelection().attacker)
  const [defenderIds, setDefenderIds] = useState(() => initialSelection().defender)
  const armyOfSide = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const unit = parseUnitChoice(id)
      if (unit?.kind === 'datasheet') return unit.catalogueId
      const key = unit ? unit.key : id
      return [...options, ...units.opened].find((source) => source.id === key)?.catalogueId ?? []
    })[0]
  const armies = units.active ? null : [armyOfSide(attackerIds), armyOfSide(defenderIds)].filter(Boolean).join(' ')
  useEffect(() => onArmies?.(armies), [armies, onArmies])
  const loadUnit = async (id: string): Promise<CombatRoster[]> => {
    const unit = parseUnitChoice(id)!
    if (unit.kind === 'datasheet') {
      const index = catalogue.data
      if (!index) throw new Error('Unit data is still loading. Try again.')
      const [roster] = benchmarkRosters([{ key: id, catalogueId: unit.catalogueId, entryId: unit.entryId, name: unit.name }], index)
      return [await offeredRoster(queryClient, roster!, index)]
    }
    const roster = await units.fielding.loadRoster(unit.key)
    if (!roster) throw new Error('This roster is no longer available.')
    return [{ ...roster, pickIndex: unit.pickIndex, only: true }]
  }
  const loadSide = async (ids: readonly string[], signal: AbortSignal) => {
    if (!ids.length) throw new Error('Choose an attacking roster and a defending roster.')
    const loaded = await Promise.all(
      ids.map(async (id) => {
        const unit = parseUnitChoice(id)
        const rosters = await (unit ? loadUnit(id) : options.find((source) => source.id === id)!.load(signal))
        const name = unit?.name ?? options.find((source) => source.id === id)!.label
        return rosters.map((roster, at) => ({ roster, name: id === BENCHMARKS ? (targets[at]?.name ?? name) : name }))
      }),
    )
    signal.throwIfAborted()
    return { rosters: structuredClone(loaded.flat().map(({ roster }) => roster)), names: loaded.flat().map(({ name }) => name) }
  }
  const { comparison, running, problem, pair, setPair, begin, execute, stop, retry, cancel } = useRosterCombatRun(async (signal) => ({
    attacker: await loadSide(attackerIds, signal),
    defender: await loadSide(defenderIds, signal),
  }))
  const account = useRef(storageKey)
  const switchAccount = useEffectEvent(() => {
    stop()
    const initial = initialSelection()
    setAttackerIds(initial.attacker)
    setDefenderIds(initial.defender)
  })
  useEffect(() => {
    if (account.current === storageKey) return
    account.current = storageKey
    switchAccount()
  }, [storageKey])
  const select = (attacker: readonly string[], defender: readonly string[]) => {
    stop()
    setAttackerIds(attacker)
    setDefenderIds(defender)
    writeRosterCombatSelection(selectionKey, attacker, defender)
  }
  const shown = (side: 0 | 1): readonly string[] => (units.active ? [units.fielding.sides[side]] : side ? defenderIds : attackerIds)
  const add = (side: 'attacker' | 'defender', id: string) => {
    stop()
    const current = shown(side === 'attacker' ? 0 : 1)
    const next = single(id) ? [id] : [...current.filter((candidate) => !single(candidate)), id]
    let attacker = side === 'attacker' ? next : shown(0)
    let defender = side === 'defender' ? next : shown(1)
    if (unitOrEmpty(attacker) && unitOrEmpty(defender)) {
      units.fielding.field(attacker[0]!, defender[0]!)
      return
    }
    if (units.active) {
      units.onActiveChange(false)
      // A side left as the empty single unit waits for a choice as the attacker, and benchmarks defend, never against themselves.
      if (attacker[0] === SINGLE_UNIT) attacker = []
      if (defender[0] === SINGLE_UNIT) defender = id === BENCHMARKS ? [] : [BENCHMARKS]
    }
    select(attacker, defender)
  }
  const compare: CompareRosters = {
    roster: (side, option) => {
      if (!options.some(({ id }) => id === option.id)) setFound((current) => [...current.filter(({ id }) => id !== option.id), option])
      add(side ? 'defender' : 'attacker', option.id)
    },
    benchmarks: (side) => add(side ? 'defender' : 'attacker', BENCHMARKS),
    // A saved target its book no longer lists has nothing to field.
    targets: targetsLoaded
      ? targets.filter((target) =>
          catalogue.data?.some((book) => book.catalogueId === target.catalogueId && book.units.some((unit) => unit.id === target.entryId)),
        )
      : [],
  }
  const remove = (side: 'attacker' | 'defender', id: string) =>
    select(
      side === 'attacker' ? attackerIds.filter((candidate) => candidate !== id) : attackerIds,
      side === 'defender' ? defenderIds.filter((candidate) => candidate !== id) : defenderIds,
    )
  const editTargets = (next: BenchmarkTarget[] | null) => {
    setStorageProblem(
      writeStoredValue(storageKey, next && JSON.stringify(next))
        ? null
        : 'Benchmark changes could not be saved. They will only last for this session.',
    )
  }
  const usingBenchmarks = attackerIds.includes(BENCHMARKS) || defenderIds.includes(BENCHMARKS)
  // Benchmark targets and a lone datasheet are both built from the unit index.
  const usingCatalogue = usingBenchmarks || [...attackerIds, ...defenderIds].some((id) => parseUnitChoice(id)?.kind === 'datasheet')
  const chosen = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => parseUnitChoice(id) || options.some((source) => source.id === id))
  const ready = chosen(attackerIds) && chosen(defenderIds)
  const waitingForAccount = me.isPending
  const benchmarkIndex = usingCatalogue ? catalogue.data : undefined
  const waitingForBenchmarks = usingBenchmarks && !targetsLoaded
  // The saved list arriving restarts a run only when it holds a chosen roster, so a matchup without one is
  // not computed twice; a held roster is fielded as given, so its saved copy changing restarts nothing.
  const heldKeys = new Set(context?.rosters.flatMap(({ key, roster }) => (roster ? [key] : [])))
  const savedVersions = JSON.stringify(
    (saved.data ?? [])
      .filter((source) => !heldKeys.has(source.id) && (attackerIds.includes(source.id) || defenderIds.includes(source.id)))
      .map((source) => [source.id, source.updatedAt]),
  )
  /*
   * Reset while rendering, as React describes for state that follows other values: from the cache while
   * browsing, or computed while a battle's lists are live.
   */
  const restoreInputs = [
    liveKey,
    attackerIds.join(),
    defenderIds.join(),
    storageKey,
    waitingForAccount,
    benchmarkIndex,
    savedVersions,
    waitingForBenchmarks,
    usingBenchmarks && JSON.stringify(targets),
    // The held rosters themselves are compared by their keys: a battle's losses restart a run through `liveKey`.
    context?.rosters.map(({ key }) => key).join(),
    units.active,
  ]
  const [restoredFor, setRestoredFor] = useState<typeof restoreInputs | null>(null)
  const [restoration, setRestoration] = useState(0)
  const [editingTargets, setEditingTargets] = useState(false)
  if (!restoredFor || restoreInputs.some((value, index) => !Object.is(value, restoredFor[index]))) {
    setRestoredFor(restoreInputs)
    const restorable = !units.active && !waitingForAccount && ready && !(usingCatalogue && !catalogue.data) && !waitingForBenchmarks
    // The last table stays until the new one is prepared, so editing targets or a live battle doesn't blank it.
    if (restorable) {
      begin()
      setRestoration((count) => count + 1)
    }
  }
  const restore = useEffectEvent(() => void execute())
  useEffect(() => {
    if (restoration) restore()
  }, [restoration])
  const total = comparison ? comparison.attackers.length * comparison.defenders.length : 0
  /** A pairing of the table, opened as a unit matchup whose sides start on the pairing's rosters. */
  const selected = (() => {
    if (!pair || !comparison) return null
    const side = (role: 'attacker' | 'defender', unit: RosterCombatUnit) => {
      const { only: _only, ...roster } = comparison[role].rosters[unit.rosterIndex]!
      const key = localRosterKey(role)
      const label = comparison[role].names[unit.rosterIndex] ?? 'Roster'
      return { held: { key, label, catalogueId: roster.catalogueId, roster }, side: rosterUnitSide(roster, key, unit.pickIndex) }
    }
    const attacker = side('attacker', comparison.attackers[pair.row]!)
    const defender = side('defender', comparison.defenders[pair.column]!)
    return {
      context: { group: 'This comparison', rosters: [attacker.held, defender.held] },
      initial: { v: 1 as const, sides: [attacker.side, defender.side] as [typeof attacker.side, typeof defender.side], swapped: false },
    }
  })()
  const readError = saved.error ?? me.error ?? (usingCatalogue ? catalogue.error : null)
  const icon = (source: RosterCombatSource) =>
    source.id === SINGLE_UNIT ? (
      <Swords className="size-4 text-info" aria-hidden />
    ) : source.id === BENCHMARKS ? (
      <Crosshair className="size-4 text-info" aria-hidden />
    ) : source.owners?.length ? (
      <OwnerAvatars owners={source.owners} />
    ) : undefined
  const choices: RosterCombatSource[] = [{ id: SINGLE_UNIT, label: 'Single unit', load: async () => [] }, ...options]
  const pickerGroups = [
    { label: 'Units and targets', options: choices.filter((source) => single(source.id)) },
    ...[context?.group, undefined, 'Found rosters', "Friends' rosters", 'Lent by friends', "Friends' sealed rosters"]
      .filter((group, at) => at === 1 || group !== undefined)
      .map((group) => ({
        label: group ?? 'Your rosters',
        options: choices.filter((source) => !single(source.id) && source.group === group),
      })),
  ].map((group) => ({ ...group, options: group.options.map((source) => ({ ...source, icon: icon(source) })) }))
  const reversible = attackerIds.length > 0 && defenderIds.length > 0
  const sides = (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-x-3">
      {(['attacker', 'defender'] as const).map((side, index) => (
        <fieldset
          key={side}
          aria-label={index ? 'Defending with' : 'Attacking with'}
          className={index ? 'col-start-1 row-start-2 min-w-0 sm:col-start-3 sm:row-start-1' : 'min-w-0'}
        >
          <p aria-hidden className="eyebrow mb-1">
            {index ? 'Defending with' : 'Attacking with'}
          </p>
          <MatchupSidePicker
            ariaLabel={index ? 'Defending with' : 'Attacking with'}
            groups={pickerGroups}
            value={shown(index ? 1 : 0)}
            single={single}
            unitId={SINGLE_UNIT}
            units={units.fielding}
            searchListed={searchListed}
            onFound={(option) => setFound((current) => [...current.filter(({ id }) => id !== option.id), option])}
            onAdd={(id) => add(side, id)}
            onRemove={(id) => remove(side, id)}
            loading={Boolean(me.data) && saved.isPending}
          />
        </fieldset>
      ))}
      {units.active ? null : (
        <div className="col-start-2 row-span-2 row-start-1 self-center sm:row-span-1 sm:mt-5 sm:self-start">
          <ControlTooltip label={reversible ? 'Swap attacker and defender' : 'Choose both sides first'}>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Reverse direction"
              disabled={!reversible}
              onClick={() => select(defenderIds, attackerIds)}
            >
              <ArrowLeftRight className="max-sm:rotate-90" aria-hidden />
            </Button>
          </ControlTooltip>
        </div>
      )}
    </div>
  )
  if (units.active) return <CompareRostersContext value={compare}>{units.matchup}</CompareRostersContext>
  return (
    <section aria-label="Roster comparison" className="min-w-0 space-y-3 border-y border-edge py-3">
      <div className="space-y-2 border-b border-edge pb-3">
        {sides}
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-dim">
            {usingBenchmarks ? `${countLabel(targets.length, 'target')} · ` : ''}
            {liveKey === undefined ? 'Full health' : 'Live models and wounds'} · Default conditions
            <span className="hidden sm:inline">. Supported passive rules apply; cover, range bonuses and conditional buffs stay off.</span>
          </p>
          {usingBenchmarks ? (
            <Button variant="outline" size="sm" aria-expanded={editingTargets} onClick={() => setEditingTargets(!editingTargets)}>
              {editingTargets ? 'Done editing' : 'Edit targets'}
            </Button>
          ) : null}
        </div>
        {usingBenchmarks && editingTargets ? (
          <BenchmarkTargets
            targets={targets}
            index={catalogue.data ?? []}
            customized={savedTargets !== null}
            disabled={!catalogue.data || !targetsLoaded}
            onChange={editTargets}
            onReset={() => editTargets(null)}
          />
        ) : null}
      </div>
      {storageProblem ? <Problem className="text-xs">{storageProblem}</Problem> : null}
      {!context && !me.isPending && !me.data && !reversible ? (
        <p className="text-sm text-dim">Search other players' rosters or paste a roster link, or sign in to use your own.</p>
      ) : null}
      {!context && me.data && saved.isSuccess && !reversible && options.every((source) => source.id === BENCHMARKS) ? (
        <p className="text-sm text-dim">Search other players' rosters or paste a roster link, or save or import your own.</p>
      ) : null}
      {readError ? (
        <Problem>
          {errorMessage(readError)}{' '}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void (me.error ? me.refetch() : catalogue.error ? catalogue.refetch() : saved.refetch())}
          >
            Retry
          </Button>
        </Problem>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {!running && ready && (problem || (comparison && comparison.completed < total)) ? (
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        ) : null}
        {running ? (
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
        ) : null}
        {/* A finished table says so itself; the count stays for a screen reader. */}
        <output aria-live="polite" className={comparison && comparison.completed === total ? 'sr-only' : 'text-sm text-dim'}>
          {comparison
            ? `${comparison.completed} / ${total} matchups${running ? '…' : comparison.completed === total ? ' · Complete' : ' · Partial'}`
            : running
              ? 'Calculating…'
              : ''}
        </output>
      </div>
      {running ? <ProgressBar label="Matchups calculated" value={comparison?.completed} max={total} /> : null}
      {problem ? <Problem>{problem}</Problem> : null}
      {!comparison && !running && !ready ? (
        <p className="border border-dashed border-edge p-4 text-center text-sm text-dim">
          Choose rosters for both sides. Add more than one roster to a side to fight a doubles or 2v1 game together.
        </p>
      ) : null}
      {comparison ? (
        <RosterCombatTable
          attackers={comparison.attackers}
          defenders={comparison.defenders}
          results={comparison.results}
          benchmarkTargets={defenderIds.includes(BENCHMARKS)}
          eventPairing={eventPairing}
          onSelect={(row, column) => setPair({ row, column })}
        />
      ) : null}
      {selected ? (
        <CombatDialog onClose={() => setPair(null)} battle={liveKey !== undefined}>
          <SimulatorBody
            entryPoint={liveKey === undefined ? 'roster' : 'battle'}
            context={selected.context}
            initial={selected.initial}
            initialRosters={{ attacker: [selected.context.rosters[0]!.key], defender: [selected.context.rosters[1]!.key] }}
            sessionKey={`${sessionKey}:pairing`}
            liveKey={liveKey}
            ephemeral={ephemeral}
            inDialog
          />
        </CombatDialog>
      ) : null}
    </section>
  )
}
