import { useQuery } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { ChevronLeft, Crosshair, ScrollText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SearchableSelect, ungrouped } from '../../components/SearchableSelect'
import { UnitPicker } from '../../components/UnitPicker'
import { priceQuery } from '../../queries'
import type { SessionSide } from './simulatorSession'
import { PICKER_POPUP } from './CombatControls'
import { RosterPicker, type RosterOption } from './RosterPicker'
import type { RosterOwner } from './rosterOwners'
import { useOwnFactionsFirst } from './ownFactionsFirst'
import { unitPick } from './battleUnits'
import type { Combatant, CombatRoster } from './useCombatant'
import { countLabel, formationLabel, formatList } from '../../text'
import { isPatrolList } from '../../../core/combatPatrol'
import { PATROL_SIMULATOR_REFUSAL } from '../../../core/rosterUse'
import { attachedUnitList } from '../../../core/attachedUnits'
import type { combatUnits } from '../../functions'
import type { BenchmarkTarget } from './benchmarks'

/** A book's units as the simulator offers them, a unit only VS Data defines with the VS pick it is fielded by. */
type CombatShelf = Awaited<ReturnType<typeof combatUnits>>[number]

type RosterGroup = { label: string; options: readonly RosterOption[] }

export type RosterNavigation = {
  groups: readonly RosterGroup[]
  current: string | null
  owner?: RosterOwner
  load: (key: string) => Promise<CombatRoster | null>
  /** A roster the simulator holds rather than opens, such as a battle army with its losses. */
  held?: (key: string) => CombatRoster | undefined
  chooseRosterUnit: (key: string, pickIndex: number) => void
  /** Fields this side as given, leaving any roster behind. */
  replace: (side: SessionSide) => void
}

/** Moves a side of the unit matchup, attacker first, to a whole roster or the benchmark targets, comparing rosters instead. */
export type CompareRosters = {
  roster: (side: 0 | 1, option: RosterOption) => void
  benchmarks: (side: 0 | 1) => void
  /** The player's benchmark units, which a side waiting for its unit offers one by one. */
  targets: readonly BenchmarkTarget[]
}
export const CompareRostersContext = createContext<CompareRosters | null>(null)

const WHOLE = 'whole'

type Level = { kind: 'units' } | { kind: 'rosters' } | { kind: 'roster'; key: string }

/** Each level is its own list, so search starts afresh on every level. */
export function SideUnitPicker({
  side,
  combatant,
  rosters,
  catalogue,
  factionIcon,
  loading,
  empty = false,
  offerTargets = false,
}: {
  side: string
  combatant: Combatant
  rosters?: RosterNavigation
  catalogue: Pick<Parameters<typeof UnitPicker>[0], 'emptyText' | 'extraBooks' | 'selected'> & { index: CombatShelf[] }
  factionIcon: (catalogueId: string | undefined) => ReactNode
  loading: boolean
  /** Writes the ways in under the picker, for a side with no unit yet. */
  empty?: boolean
  offerTargets?: boolean
}) {
  const home: Level = combatant.roster ? { kind: 'roster', key: rosters?.current ?? '' } : { kind: 'units' }
  const [level, setLevel] = useState<Level | null>(null)
  const [opened, setOpened] = useState(false)
  const [found, setFound] = useState<RosterOption | null>(null)
  const compare = useContext(CompareRostersContext)
  const books = useOwnFactionsFirst(catalogue.index)
  const role = side === 'Attacker' ? 0 : 1
  const shown = level ?? home
  const go = (next: Level) => {
    setLevel(next)
    setOpened(true)
  }
  const settle = () => {
    setLevel(null)
    setOpened(false)
  }
  const rosterCount = rosters?.groups.reduce((total, group) => total + group.options.length, 0) ?? 0
  const levelKey = JSON.stringify(shown)
  const selectUnit = (catalogueId: string, entryId: string) => {
    settle()
    const vs = catalogue.index.find((book) => book.catalogueId === catalogueId)?.units.find((unit) => unit.id === entryId)?.vs
    if (combatant.roster) rosters?.replace({ catalogueId, pick: { entryId, catalogueId, ...(vs ? { vs } : {}) }, rules: {} })
    else combatant.selectUnit(catalogueId, entryId, vs)
  }
  const waysIn = (picker: ReactNode) => {
    if (!empty) return picker
    const targets = offerTargets ? (compare?.targets ?? []) : []
    return (
      <div className="space-y-2.5">
        {picker}
        <div className="flex flex-wrap gap-2">
          {rosters ? (
            <Button variant="outline" className="flex-auto" onClick={() => go({ kind: 'rosters' })}>
              <ScrollText className="text-info" aria-hidden />
              From a roster
            </Button>
          ) : null}
          {compare ? (
            <Button variant="outline" className="flex-auto" onClick={() => compare.benchmarks(role)}>
              <Crosshair className="text-info" aria-hidden />
              {targets.length ? 'All targets' : 'Benchmark targets'}
            </Button>
          ) : null}
        </div>
        {targets.length ? (
          <section aria-label="Benchmark units">
            <h3 className="eyebrow mb-1.5">Benchmark units</h3>
            <div className="flex flex-wrap gap-1.5">
              {targets.map((target) => (
                <Button
                  key={target.key}
                  variant="outline"
                  size="sm"
                  className="max-w-full"
                  onClick={() => {
                    // A size set for the target comes with it; the rest of the side starts as any chosen unit does.
                    if (target.models === undefined || !rosters) selectUnit(target.catalogueId, target.entryId)
                    else
                      rosters.replace({
                        catalogueId: target.catalogueId,
                        pick: { entryId: target.entryId, catalogueId: target.catalogueId, models: target.models },
                        rules: {},
                      })
                  }}
                >
                  {factionIcon(target.catalogueId)}
                  <span className="truncate">{target.name}</span>
                </Button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    )
  }
  const shared = {
    ariaLabel: `${side} unit`,
    popupClassName: PICKER_POPUP,
    loading,
    defaultOpen: opened,
    placeholder: combatant.unit?.name ?? 'Choose a unit',
    onOpenChange: (open: boolean, reason: string) => {
      if (!open && reason !== 'item-press') settle()
    },
  }

  if (shown.kind === 'units')
    return waysIn(
      <UnitPicker
        key={levelKey}
        {...shared}
        searchPlaceholder="Search units…"
        {...catalogue}
        index={books}
        header={
          // Any player's public roster can be searched for, so the way in is there even with none listed.
          rosters ? (
            <>
              <LevelLink onClick={() => go({ kind: 'rosters' })} detail={rosterCount ? countLabel(rosterCount, 'roster') : undefined}>
                <ScrollText className="size-4 text-info" aria-hidden />
                From a roster
              </LevelLink>
              {compare ? (
                <LevelLink
                  onClick={() => {
                    settle()
                    compare.benchmarks(role)
                  }}
                >
                  <Crosshair className="size-4 text-info" aria-hidden />
                  Benchmark targets
                </LevelLink>
              ) : null}
            </>
          ) : undefined
        }
        onUnitChange={selectUnit}
      />,
    )

  if (shown.kind === 'rosters' && rosters)
    return waysIn(
      <RosterPicker
        key={levelKey}
        {...shared}
        searchPlaceholder="Search rosters…"
        value={rosters.current ?? ''}
        header={
          <LevelLink onClick={() => go({ kind: 'units' })}>
            <ChevronLeft className="size-4 text-info" aria-hidden />
            All units
          </LevelLink>
        }
        groups={rosters.groups}
        searchListed={new Set(rosters.groups.flatMap((group) => group.options.map(({ id }) => id)))}
        onFound={setFound}
        onValueChange={(key) => go({ kind: 'roster', key })}
      />,
    )

  const current = shown.kind === 'roster' && shown.key === rosters?.current
  const rosterKey = shown.kind === 'roster' ? shown.key : ''
  const rosterOption = [...(rosters?.groups.flatMap((group) => group.options) ?? []), ...(found ? [found] : [])].find(
    (option) => option.id === rosterKey,
  ) ?? { id: rosterKey, label: 'Roster' }
  return waysIn(
    <RosterUnits
      key={levelKey}
      {...shared}
      rosterKey={rosterKey}
      combatant={current || !rosters ? combatant : null}
      wholeSelected={false}
      onWhole={
        compare && rosters
          ? () => {
              settle()
              compare.roster(role, rosterOption)
            }
          : undefined
      }
      load={rosters?.load}
      held={rosters?.held?.(rosterKey)}
      factionIcon={factionIcon}
      header={
        rosters ? (
          <LevelLink onClick={() => go({ kind: 'rosters' })}>
            <ChevronLeft className="size-4 text-info" aria-hidden />
            Rosters
          </LevelLink>
        ) : undefined
      }
      onChoose={(index) => {
        settle()
        if (current || !rosters) combatant.selectRosterUnit(index)
        else if (shown.kind === 'roster') rosters.chooseRosterUnit(shown.key, index)
      }}
    />,
  )
}

export function RosterUnits({
  rosterKey,
  combatant,
  load,
  held,
  factionIcon,
  onChoose,
  onWhole,
  wholeSelected = true,
  ...props
}: Omit<Parameters<typeof SearchableSelect>[0], 'groups' | 'value' | 'onValueChange'> & {
  rosterKey: string
  combatant: Combatant | null
  load?: (key: string) => Promise<CombatRoster | null>
  /** The roster itself, when the simulator holds it rather than opens it by its key. */
  held?: CombatRoster
  factionIcon: (catalogueId: string | undefined) => ReactNode
  onChoose: (index: number, name: string) => void
  onWhole?: () => void
  /** Marks the whole roster as chosen when no unit of it is; false where this side fields one unit. */
  wholeSelected?: boolean
}) {
  const opened = useQuery({
    queryKey: ['simulator-roster', rosterKey],
    queryFn: () => load!(rosterKey),
    enabled: !combatant && !held && Boolean(load),
  })
  const roster = held ?? opened.data
  const priced = useQuery({
    ...priceQuery(
      roster?.catalogueId ?? '',
      roster?.detachmentIds ?? [],
      roster?.disposition ?? null,
      roster?.limit ?? 2000,
      roster?.picks ?? [],
      roster?.waivedRules,
      roster?.borrowedDetachmentId,
      roster?.optionalRules,
    ),
    enabled: Boolean(roster?.picks.length),
  })
  const units = combatant ? (combatant.price.data?.units ?? []) : (priced.data?.units ?? [])
  const picks = combatant ? combatant.picks.positioned : (roster?.picks ?? [])
  const catalogueId = combatant ? combatant.catalogueId : roster?.catalogueId
  // A battle's units are its own, a split one's second half after them, each read from the pick it was fielded from.
  const army = combatant ? combatant.fielded : roster?.battle && { picks: roster.picks, battle: roster.battle }
  const pickOf = (index: number) => (army ? unitPick(army, index) : index)
  // A leader and the bodyguard it joined are one unit, so they are one choice, named by the bodyguard with its leaders beside.
  const fielded = army
    ? army.battle.units.flatMap((unit, key) =>
        units[pickOf(key)] && unit.available ? [{ key, attachedTo: unit.joins ?? army.picks[pickOf(key)]?.attachedTo }] : [],
      )
    : picks.flatMap(({ attachedTo }, key) => (units[key] ? [{ key, attachedTo }] : []))
  const name = (index: number) => {
    const at = pickOf(index)
    const entry = units[at]!
    const half = army?.battle.units[index]?.split && army.battle.units[index]
    const same = units.flatMap((candidate, position) => (candidate.entryId === entry.entryId ? [position] : []))
    return `${half ? half.name : entry.name}${same.length > 1 ? ` · ${same.indexOf(at) + 1}` : ''}`
  }
  const offTableLabel = (index: number) => {
    const formation = army?.battle.units[index]?.offTable
    return formation ? formationLabel(formation) : null
  }
  const items = attachedUnitList(fielded).map(({ host, joined }) => ({
    members: [host.key, ...joined.map(({ key }) => key)],
    value: String(host.key),
    icon: factionIcon(picks[pickOf(host.key)]?.catalogueId ?? catalogueId),
    label: name(host.key),
    detail:
      [offTableLabel(host.key), joined.length ? formatList(joined.map(({ key }) => units[key]!.name)) : null].filter(Boolean).join(' · ') ||
      undefined,
  }))
  const selected = combatant ? items.find(({ members }) => members.includes(combatant.unitIndex))?.value : undefined
  const waiting = !combatant && ((!held && opened.isPending) || priced.isPending)
  return (
    <SearchableSelect
      {...props}
      searchPlaceholder="Search this roster…"
      emptyText={
        waiting
          ? 'Loading roster…'
          : opened.data === null
            ? 'This roster could not be opened.'
            : roster && isPatrolList(roster)
              ? PATROL_SIMULATOR_REFUSAL
              : 'No units match.'
      }
      value={selected ?? (onWhole && wholeSelected ? WHOLE : '')}
      onValueChange={(value) =>
        value === WHOLE ? onWhole?.() : onChoose(Number(value), items.find((item) => item.value === value)?.label ?? '')
      }
      groups={[
        ...(onWhole
          ? ungrouped([{ value: WHOLE, label: 'The whole roster', icon: <ScrollText className="size-4 text-info" aria-hidden /> }])
          : []),
        { label: 'Roster units', items },
      ]}
    />
  )
}

export function LevelLink({ onClick, detail, children }: { onClick: () => void; detail?: string; children: ReactNode }) {
  return (
    <div className="border-b border-edge p-1">
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-edge focus-visible:bg-edge"
      >
        {children}
        {detail ? <span className="ml-auto shrink-0 pl-3 text-xs text-dim">{detail}</span> : null}
      </button>
    </div>
  )
}
