import { useQuery } from '@tanstack/react-query'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { ChevronLeft, Crosshair, ScrollText } from 'lucide-react'
import { SearchableSelect } from '../../components/SearchableSelect'
import { UnitPicker } from '../../components/UnitPicker'
import { priceQuery } from '../../queries'
import type { SimulatorSide } from '../../../contracts/simulatorState'
import { PICKER_POPUP } from './CombatControls'
import { RosterPicker, type RosterOption } from './RosterPicker'
import type { RosterOwner } from './rosterOwners'
import type { Combatant, CombatRoster } from './useCombatant'
import { countLabel, formatList } from '../../text'
import { attachedUnitList } from '../../../core/attachedUnits'
import type { combatUnits } from '../../functions'

/** A book's units as the simulator offers them, a unit only VS Data defines with the VS pick it is fielded by. */
type CombatShelf = Awaited<ReturnType<typeof combatUnits>>[number]

type RosterGroup = { label: string; options: readonly RosterOption[] }

/** What the standalone simulator lets a side do with the rosters its player can open. */
export type RosterNavigation = {
  groups: readonly RosterGroup[]
  /** The roster this side fields, by its source key. */
  current: string | null
  owner?: RosterOwner
  load: (key: string) => Promise<CombatRoster | null>
  chooseRosterUnit: (key: string, pickIndex: number) => void
  /** Fields this side as given, leaving any roster behind. */
  replace: (side: SimulatorSide) => void
}

/** Moves a side of the unit matchup, attacker first, to a whole roster or the benchmark targets, comparing rosters instead. */
export type CompareRosters = {
  roster: (side: 0 | 1, option: RosterOption) => void
  benchmarks: (side: 0 | 1) => void
  /**
   * In a dialog, where a card can't open other rosters, what a side can compare instead, and the other players' rosters
   * a search may find.
   */
  choices?: { groups: readonly RosterGroup[]; searchListed?: ReadonlySet<string> }
}
export const CompareRostersContext = createContext<CompareRosters | null>(null)

const WHOLE = 'whole'

type Level = { kind: 'units' } | { kind: 'rosters' } | { kind: 'roster'; key: string } | { kind: 'compare' }

/**
 * A side's unit, chosen from every datasheet or, a level down, from one of the player's rosters.
 * Each level is its own list, opened in place of the last, so search starts afresh on every level.
 */
export function SideUnitPicker({
  side,
  combatant,
  rosters,
  rosterId,
  catalogue,
  factionIcon,
  loading,
}: {
  side: string
  combatant: Combatant
  rosters?: RosterNavigation
  /** In a dialog, the comparison's id for the roster this side fields, so the card can compare that whole roster. */
  rosterId?: string
  catalogue: Pick<Parameters<typeof UnitPicker>[0], 'emptyText' | 'extraBooks' | 'selected'> & { index: CombatShelf[] }
  factionIcon: (catalogueId: string | undefined) => ReactNode
  loading: boolean
}) {
  const home: Level = combatant.roster ? { kind: 'roster', key: rosters?.current ?? '' } : { kind: 'units' }
  const [level, setLevel] = useState<Level | null>(null)
  const [opened, setOpened] = useState(false)
  const [found, setFound] = useState<RosterOption | null>(null)
  const compare = useContext(CompareRostersContext)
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
  const choices = rosters ? undefined : compare?.choices
  const compareLink = choices ? (
    <LevelLink onClick={() => go({ kind: 'compare' })}>
      <ScrollText className="size-4 text-info" aria-hidden />
      Compare rosters
    </LevelLink>
  ) : undefined
  const levelKey = JSON.stringify(shown)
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
    return (
      <UnitPicker
        key={levelKey}
        {...shared}
        searchPlaceholder="Search units…"
        {...catalogue}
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
          ) : (
            compareLink
          )
        }
        onUnitChange={(catalogueId, entryId) => {
          settle()
          const vs = catalogue.index.find((book) => book.catalogueId === catalogueId)?.units.find((unit) => unit.id === entryId)?.vs
          if (combatant.roster) rosters?.replace({ catalogueId, pick: { entryId, catalogueId, ...(vs ? { vs } : {}) }, rules: {} })
          else combatant.selectUnit(catalogueId, entryId, vs)
        }}
      />
    )

  if (shown.kind === 'rosters' && rosters)
    return (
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
      />
    )

  if (shown.kind === 'compare' && choices && compare) {
    const listed = choices.groups.flatMap((group) => group.options)
    const choose = (option: RosterOption) => {
      settle()
      compare.roster(role, option)
    }
    return (
      <RosterPicker
        key={levelKey}
        {...shared}
        searchPlaceholder="Search rosters…"
        value=""
        header={
          <LevelLink onClick={() => go(home)}>
            <ChevronLeft className="size-4 text-info" aria-hidden />
            {combatant.roster ? 'Roster units' : 'All units'}
          </LevelLink>
        }
        groups={choices.groups}
        searchListed={choices.searchListed}
        onFound={choose}
        onValueChange={(id) => {
          const option = listed.find((candidate) => candidate.id === id)
          if (option) choose(option)
        }}
      />
    )
  }

  const current = shown.kind === 'roster' && shown.key === rosters?.current
  const rosterKey = shown.kind === 'roster' ? shown.key : ''
  const rosterOption = [...(rosters?.groups.flatMap((group) => group.options) ?? []), ...(found ? [found] : [])].find(
    (option) => option.id === rosterKey,
  ) ?? { id: rosterKey, label: 'Roster' }
  return (
    <RosterUnits
      key={levelKey}
      {...shared}
      rosterKey={rosterKey}
      combatant={current || !rosters ? combatant : null}
      wholeSelected={false}
      onWhole={
        compare && (rosters || rosterId)
          ? () => {
              settle()
              compare.roster(role, rosters ? rosterOption : { id: rosterId!, label: 'Roster' })
            }
          : undefined
      }
      load={rosters?.load}
      factionIcon={factionIcon}
      header={
        rosters ? (
          <LevelLink onClick={() => go({ kind: 'rosters' })}>
            <ChevronLeft className="size-4 text-info" aria-hidden />
            Rosters
          </LevelLink>
        ) : (
          compareLink
        )
      }
      onChoose={(index) => {
        settle()
        if (current || !rosters) combatant.selectRosterUnit(index)
        else if (shown.kind === 'roster') rosters.chooseRosterUnit(shown.key, index)
      }}
    />
  )
}

/**
 * One roster's units: this side's own from its loaded state, another's once it is opened and priced.
 * `onWhole` lists the whole roster first, as the alternative to fielding one of its units.
 */
export function RosterUnits({
  rosterKey,
  combatant,
  load,
  factionIcon,
  onChoose,
  onWhole,
  wholeSelected = true,
  ...props
}: Omit<Parameters<typeof SearchableSelect>[0], 'groups' | 'value' | 'onValueChange'> & {
  rosterKey: string
  combatant: Combatant | null
  load?: (key: string) => Promise<CombatRoster | null>
  factionIcon: (catalogueId: string | undefined) => ReactNode
  onChoose: (index: number, name: string) => void
  onWhole?: () => void
  /** Marks the whole roster as chosen when no unit of it is; false where this side fields one unit. */
  wholeSelected?: boolean
}) {
  const opened = useQuery({
    queryKey: ['simulator-roster', rosterKey],
    queryFn: () => load!(rosterKey),
    enabled: !combatant && Boolean(load),
  })
  const roster = opened.data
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
  // A leader and the bodyguard it joined are one unit, so they are one choice, named by the bodyguard with its leaders beside.
  const fielded = picks.flatMap(({ attachedTo }, key) =>
    units[key] && (!combatant?.availableUnits || combatant.availableUnits[key]) ? [{ key, attachedTo }] : [],
  )
  const name = (index: number) => {
    const entry = units[index]!
    const same = units.flatMap((candidate, position) => (candidate.entryId === entry.entryId ? [position] : []))
    return `${entry.name}${same.length > 1 ? ` · ${same.indexOf(index) + 1}` : ''}`
  }
  const items = attachedUnitList(fielded).map(({ host, joined }) => ({
    members: [host.key, ...joined.map(({ key }) => key)],
    value: String(host.key),
    icon: factionIcon(picks[host.key]?.catalogueId ?? catalogueId),
    label: name(host.key),
    detail: joined.length ? formatList(joined.map(({ key }) => units[key]!.name)) : undefined,
  }))
  const selected = combatant ? items.find(({ members }) => members.includes(combatant.pickIndex))?.value : undefined
  const waiting = !combatant && (opened.isPending || priced.isPending)
  return (
    <SearchableSelect
      {...props}
      searchPlaceholder="Search this roster…"
      emptyText={waiting ? 'Loading roster…' : opened.data === null ? 'This roster could not be opened.' : 'No units match.'}
      value={selected ?? (onWhole && wholeSelected ? WHOLE : '')}
      onValueChange={(value) =>
        value === WHOLE ? onWhole?.() : onChoose(Number(value), items.find((item) => item.value === value)?.label ?? '')
      }
      groups={[
        ...(onWhole
          ? [
              {
                label: '',
                items: [{ value: WHOLE, label: 'The whole roster', icon: <ScrollText className="size-4 text-info" aria-hidden /> }],
              },
            ]
          : []),
        { label: 'Roster units', items },
      ]}
    />
  )
}

/** A row above a level's list that opens another level in its place. */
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
