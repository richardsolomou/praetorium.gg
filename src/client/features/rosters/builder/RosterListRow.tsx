import { Crown } from 'lucide-react'
import { Fragment } from 'react'
import { DatasheetMatchReasons } from '../../../components/DatasheetMatchReasons'
import { uniqueBy } from '../../../../core/collections'
import type { UnitMatch } from '../rosterFind'
import { CustomTag } from './CustomUnit'
import type { StartTag } from './startModel'
import { hasUnitMenu, UnitActionMenu, UnitContextMenu, UnitMenuItems, type UnitMenuActions } from './UnitCard'

export type ListMember = {
  index: number
  name: string
  models: number
  warlord?: boolean
  /** Enhancements and upgrades, which change what the unit costs and does. */
  specials: string[]
  check?: string
  /** Why a search of the roster found the unit. */
  match?: UnitMatch
  /** Built, but its army may not take it. */
  refused?: boolean
  custom?: boolean
  actions?: UnitMenuActions
}

const matchKey = ({ reasons, fuzzy }: UnitMatch) => JSON.stringify([reasons, fuzzy])

/** The row opens its first datasheet's loadout, and an attached unit's other names open theirs. */
export function RosterListRow({
  members,
  points,
  start,
  selected,
  onPress,
  onSelect,
}: {
  members: ListMember[]
  points: number
  start?: StartTag
  selected: number | null
  /** Told as a press on a unit begins, which may yet become a scroll. */
  onPress?: (index: number) => void
  onSelect?: (index: number) => void
}) {
  const current = members.some((member) => member.index === selected)
  const host = members[0]!
  // Units found for the same reason say it once.
  const matches = uniqueBy(
    members.flatMap(({ match }) => match ?? []),
    matchKey,
  )
  // Only an attached unit's names need their own targets; a lone unit's name is the row's.
  const named = onSelect && members.length > 1 ? onSelect : undefined
  const menu = members.flatMap(({ index, name, actions }) => (actions && hasUnitMenu(actions) ? [{ index, name, actions }] : []))
  const row = {
    'data-roster-row': host.name,
    'data-gate': current ? 'current' : undefined,
    // Inside a `phone-bleed` list its padding grows by the bleed, so its rule meets the screen's edges and its text stays put.
    className: `relative flex min-w-0 items-baseline gap-3 px-[calc(--spacing(2.5)+var(--phone-bleed,0px))] py-1.5 text-sm transition-colors ${
      current ? 'bg-edge/70 shadow-[inset_2px_0_0_var(--color-parchment)]' : onSelect ? 'hover:bg-edge/50' : ''
    }`,
  }
  const contents = (
    <>
      {onSelect ? (
        <button
          type="button"
          className="absolute inset-0 cursor-pointer"
          aria-label={host.name}
          aria-pressed={host.index === selected}
          onPointerDown={onPress && (() => onPress(host.index))}
          onClick={() => onSelect(host.index)}
        />
      ) : null}
      <span className="pointer-events-none relative min-w-0 flex-1 [&_button]:pointer-events-auto">
        {members.map((member, at) => (
          <Fragment key={member.index}>
            {at ? <span className="text-faint"> + </span> : null}
            <Member member={member} selected={member.index === selected} onPress={onPress} onSelect={named} />
          </Fragment>
        ))}
        {start ? (
          <span className="ph-no-capture text-xs text-dim" data-print-hide={start.planned ? '' : undefined}>
            {' '}
            · {start.name ? `in ${start.name}` : start.label.toLocaleLowerCase()}
          </span>
        ) : null}
        {matches.map((match) => (
          <DatasheetMatchReasons key={matchKey(match)} {...match} />
        ))}
      </span>
      <span className="readout pointer-events-none relative mt-0.5 shrink-0 self-start text-xs text-dim">{points}</span>
      {/*
       * Set by offset since a wrapping name button takes its last line's baseline, and the menu is pulled into the row's
       * padding so it doesn't set the row's height.
       */}
      {menu.length ? (
        <UnitActionMenu name={host.name} className="relative -my-1 shrink-0 self-start">
          <UnitMenuItems members={menu} />
        </UnitActionMenu>
      ) : null}
    </>
  )
  return menu.length ? (
    <UnitContextMenu members={menu} row={<div {...row} />}>
      {contents}
    </UnitContextMenu>
  ) : (
    <div {...row}>{contents}</div>
  )
}

function Member({
  member,
  selected,
  onPress,
  onSelect,
}: {
  member: ListMember
  selected: boolean
  onPress?: (index: number) => void
  onSelect?: (index: number) => void
}) {
  const label = (
    <>
      {member.warlord ? <Crown className="mr-1 inline size-3 -translate-y-px fill-current text-info" aria-label="Warlord" /> : null}
      {member.models > 1 ? <span className="readout mr-1 text-dim">{member.models}</span> : null}
      {member.name}
    </>
  )
  return (
    <>
      {onSelect ? (
        // Plain text rather than the shared button, which lays its content out as a flex box and lifts it off the line.
        // Paper hides the builder's buttons, but this one is the unit's name.
        <button
          type="button"
          className={`cursor-pointer text-left hover:text-parchment print:inline! ${selected ? 'text-parchment' : 'text-bone'}`}
          aria-pressed={selected}
          onPointerDown={onPress && (() => onPress(member.index))}
          onClick={() => onSelect(member.index)}
        >
          {label}
        </button>
      ) : (
        <span className={selected ? 'text-parchment' : undefined}>{label}</span>
      )}
      {member.custom ? (
        <>
          {' '}
          <CustomTag className="align-[0.05em] leading-4" />
        </>
      ) : null}
      {member.specials.length ? <span className="text-xs text-achieved"> ({member.specials.join(', ')})</span> : null}
      {member.check ? <span className="text-xs text-discarded"> · check who carries the {member.check}</span> : null}
      {member.refused ? <span className="text-xs text-discarded"> · cannot be taken by this army</span> : null}
    </>
  )
}
