import { memo, type ComponentProps, useMemo, useState } from 'react'
import type { PickerUnit } from '../../../contracts/catalogue'
import { availableChoices, joinableUnits, newHosts, newJoiners, occupantsByHost, rosterJoiners } from '../../../core/attachmentOptions'
import { attachmentRows } from '../../../core/attachmentRows'
import { nicknamedUnit } from '../../../core/unitNotes'
import type { KeyedPick } from './rosterPicks'
import { AttachMenu, type AttachChoice, BoardAction, StartRow, UnitCard, type UnitMenuActions } from './builder/UnitCard'
import { type EmbarkCard, NO_EMBARK, type StartTag } from './builder/startModel'
import { pointsOver } from './builder/PointsChip'
import type { CustomUnit } from '../../../core/customUnits'
import { customAbilityNames, shownCustom } from './customUnitPicks'
import { type LimitUnlocks, unitLimitMessage } from './builder/usePicks'

export type AttachDirection = 'join' | 'host'

/** Starts the unit picked under `passenger` in the transport picked under `embarkedIn`, or on the battlefield. */
type StartIn = (passenger: number, start: { embarkedIn?: number }) => void

/** Takes an embarked unit back out, while its player can edit the list. */
const disembark = (start: StartTag | undefined, editable: boolean, onStartIn: StartIn | undefined) => {
  const passenger = start?.passenger
  return editable && onStartIn && passenger !== undefined ? () => onStartIn(passenger, {}) : undefined
}

type BuilderUnitCardProps = {
  unit: ComponentProps<typeof UnitCard>['unit']
  models: number
  warlord?: boolean
  nickname?: string
  note?: string
  /** The pick's customisation for narrative play, as the builder holds it. */
  custom?: CustomUnit
  check?: string
  match?: ComponentProps<typeof UnitCard>['match']
  status?: ComponentProps<typeof UnitCard>['status']
  index: number
  joined: ReturnType<typeof attachmentRows>
  canJoin: AttachChoice[]
  canHost: AttachChoice[]
  start?: StartTag
  embark: EmbarkCard
  embarkBusy: boolean
  inAttachedUnit: boolean
  alliedFaction: ComponentProps<typeof UnitCard>['alliedFaction']
  selected: boolean
  alertCount?: number
  onPress?: (index: number) => void
  onSelect: (index: number) => void
  onDetach: (index: number) => void
  onAttach: (index: number, direction: AttachDirection, choice: AttachChoice) => void
  onStartIn: StartIn
} & RosterUnitMenu

type RosterUnitMenu = {
  editable: boolean
  onRemove: (index: number) => void
  onDuplicate: (index: number) => void
  canDuplicate: boolean
  duplicateLimit: string | null
  /** As the card's own (`UnitCard`). */
  pricedAs?: string
  onSaveLoadout?: (index: number) => void
  onSaveAttachedUnit?: (index: number) => void
  onDetachFromUnit?: (index: number) => void
  onReport?: (index: number) => void
  onCustomise?: (index: number) => void
  onRemoveCustom?: (index: number) => void
}

export function rosterUnitMenu(
  index: number,
  {
    editable,
    onRemove,
    onDuplicate,
    canDuplicate,
    duplicateLimit,
    pricedAs,
    onSaveLoadout,
    onSaveAttachedUnit,
    onDetachFromUnit,
    onReport,
    onCustomise,
    onRemoveCustom,
  }: RosterUnitMenu,
): UnitMenuActions {
  return {
    editable,
    onRemove: () => onRemove(index),
    onDuplicate: () => onDuplicate(index),
    canDuplicate,
    duplicateLimit,
    pricedAs,
    onSaveLoadout: onSaveLoadout && (() => onSaveLoadout(index)),
    onSaveAttachedUnit: onSaveAttachedUnit && (() => onSaveAttachedUnit(index)),
    onDetach: onDetachFromUnit && (() => onDetachFromUnit(index)),
    onReport: onReport && (() => onReport(index)),
    onCustomise: onCustomise && (() => onCustomise(index)),
    onRemoveCustom: onRemoveCustom && (() => onRemoveCustom(index)),
  }
}

export const BuilderUnitCard = memo(function BuilderUnitCard({
  unit,
  models,
  warlord,
  nickname,
  note,
  custom,
  check,
  match,
  status,
  index,
  joined,
  canJoin,
  canHost,
  start,
  embark,
  embarkBusy,
  inAttachedUnit,
  alliedFaction,
  selected,
  alertCount,
  onPress,
  onSelect,
  onDetach,
  onAttach,
  onStartIn,
  ...menu
}: BuilderUnitCardProps) {
  return (
    <UnitCard
      unit={{ ...unit, modelCount: models }}
      warlord={warlord}
      nickname={nickname}
      note={note}
      custom={shownCustom({ custom })}
      customAbilities={customAbilityNames(custom)}
      check={check}
      match={match}
      status={status}
      alliedFaction={alliedFaction}
      selected={selected}
      onPress={onPress && (() => onPress(index))}
      onSelect={() => onSelect(index)}
      {...rosterUnitMenu(index, menu)}
      joined={joined.map((row) => ({ ...row, onAct: () => onDetach(row.detach) }))}
      // An attached unit starts as one, so its outline says where.
      start={inAttachedUnit ? undefined : start}
      canJoin={canJoin}
      onJoin={(choice) => onAttach(index, 'join', choice)}
      canHost={inAttachedUnit ? [] : canHost}
      onHost={(choice) => onAttach(index, 'host', choice)}
      carries={embark.carries}
      canBoard={inAttachedUnit ? [] : embark.canBoard}
      canCarry={embark.canCarry}
      onEmbark={(choice) => onStartIn(choice.passenger, { embarkedIn: choice.transport })}
      onDisembark={inAttachedUnit ? undefined : disembark(start, menu.editable, onStartIn)}
      embarkBusy={embarkBusy}
      alertCount={alertCount}
    />
  )
})

/** Drawn once below the attached unit's cards; `host` is the bodyguard, whose card says where the unit starts. */
export function AttachedUnitActions({
  host,
  name,
  start,
  embark = NO_EMBARK,
  embarkBusy,
  canHost,
  editable,
  onAttach,
  onStartIn,
}: {
  host: number
  name: string
  start?: StartTag
  embark?: EmbarkCard
  embarkBusy?: boolean
  canHost: AttachChoice[]
  editable: boolean
  onAttach?: (index: number, direction: AttachDirection, choice: AttachChoice) => void
  onStartIn?: StartIn
}) {
  return (
    <>
      {editable && canHost.length ? (
        <AttachMenu label="Attach unit" unit={name} choices={canHost} onChoose={(choice) => onAttach?.(host, 'host', choice)} />
      ) : null}
      {start ? <StartRow start={start} onRemove={disembark(start, editable, onStartIn)} busy={embarkBusy} /> : null}
      {editable ? (
        <BoardAction
          unit={name}
          choices={embark.canBoard}
          busy={embarkBusy}
          onEmbark={(choice) => onStartIn?.(choice.passenger, { embarkedIn: choice.transport })}
        />
      ) : null}
    </>
  )
}

type CardRelationships = {
  joined: ReturnType<typeof attachmentRows>
  canJoin: AttachChoice[]
  canHost: AttachChoice[]
  start?: StartTag
  embark: EmbarkCard
}

/** The book's datasheets and the roster's copy limits, which decide whether a new unit can be added to attach. */
type AttachDiscovery = {
  candidates: readonly PickerUnit[]
  held: Readonly<Record<string, number>>
  limits: ReadonlyMap<string, number | null>
  unlocks: LimitUnlocks
  /** Points left under the list's limit, or null when none is enforced. */
  room: number | null
}

export function useCardRelationships(
  picks: readonly KeyedPick[],
  units: Parameters<typeof attachmentRows>[1],
  discovery: AttachDiscovery | null,
  starts: ReadonlyMap<number, StartTag> | null,
  /** Only while the list is being edited. */
  embarks: ReadonlyMap<number, EmbarkCard> | null,
) {
  const computed = useMemo(() => {
    const next = new Map<number, CardRelationships>()
    const candidates = discovery?.candidates ?? []
    const added = (options: PickerUnit[]): AttachChoice[] =>
      options
        .map((option) => ({
          kind: 'new' as const,
          entryId: option.id,
          name: option.name,
          points: option.points,
          over: pointsOver(option.points, discovery?.room ?? null),
          reason: discovery && unitLimitMessage(option.id, discovery.held[option.id] ?? 0, discovery.limits, discovery.unlocks),
        }))
        .toSorted((left, right) => Number(Boolean(left.reason)) - Number(Boolean(right.reason)) || left.name.localeCompare(right.name))
    // Lists name a roster unit as its card does, with the player's nickname; legality still reads the datasheet name.
    const named = units.map((unit, at) => unit && { ...unit, name: nicknamedUnit(unit.name, picks[at]?.nickname) })
    const nameOf = new Map(picks.map((pick, at) => [pick.key, named[at]?.name ?? '']))
    const inRoster = ({ key }: { key: number }) => ({ kind: 'roster' as const, key, name: nameOf.get(key) ?? '' })
    const occupants = occupantsByHost(picks, units)
    for (const [index, pick] of picks.entries()) {
      const candidate = {
        joined: attachmentRows(picks, named, index),
        canJoin: availableChoices([
          ...joinableUnits(picks, units, index, occupants).map(inRoster),
          ...added(newHosts(candidates, picks, units, index)),
        ]),
        canHost: availableChoices([
          ...rosterJoiners(picks, units, index, occupants).map(inRoster),
          ...added(newJoiners(candidates, picks, units, index, occupants)),
        ]),
        start: starts?.get(pick.key),
        embark: embarks?.get(pick.key) ?? NO_EMBARK,
      }
      next.set(pick.key, candidate)
    }
    return next
  }, [picks, units, discovery, starts, embarks])
  // A card whose relationships read the same keeps the same object, so it does not redraw; set during render, as React
  // allows for state kept from the previous one.
  const [kept, setKept] = useState({ from: computed, relationships: computed })
  if (kept.from !== computed) {
    const relationships = new Map<number, CardRelationships>()
    for (const [key, candidate] of computed) {
      const current = kept.relationships.get(key)
      relationships.set(key, current && sameRelationships(current, candidate) ? current : candidate)
    }
    setKept({ from: computed, relationships })
  }
  return kept.relationships
}

function sameRelationships(left: CardRelationships, right: CardRelationships) {
  return JSON.stringify(left) === JSON.stringify(right)
}
