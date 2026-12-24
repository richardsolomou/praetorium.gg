import { memo, type ComponentProps, useMemo, useState } from 'react'
import type { PickerUnit } from '../../../contracts/catalogue'
import { availableChoices, joinableUnits, newHosts, newJoiners, occupantsByHost, rosterJoiners } from '../../../core/attachmentOptions'
import { attachmentRows } from '../../../core/attachmentRows'
import { nicknamedUnit } from '../../../core/unitNotes'
import type { KeyedPick } from './rosterPicks'
import { AttachMenu, type AttachChoice, EmbarkMenu, JoinedRow, UnitCard, type UnitMenuActions } from './builder/UnitCard'
import { cardEmbark, type EmbarkCard, embarkRows, NO_EMBARK } from './builder/embarkModel'
import { pointsOver } from './builder/PointsChip'
import type { CustomUnit } from '../../../core/customUnits'
import { customAbilityNames, shownCustom } from './customUnitPicks'
import { type LimitUnlocks, unitLimitMessage } from './builder/usePicks'

export type AttachDirection = 'join' | 'host'

type BuilderUnitCardProps = {
  unit: ComponentProps<typeof UnitCard>['unit']
  /** How many models the unit fields, beside its name. */
  models: number
  warlord?: boolean
  nickname?: string
  note?: string
  /** The pick's customisation for narrative play, as the builder holds it. */
  custom?: CustomUnit
  check?: string
  /** The card's last row, as one the army may not take says so. */
  status?: ComponentProps<typeof UnitCard>['status']
  index: number
  joined: ReturnType<typeof attachmentRows>
  canJoin: AttachChoice[]
  canHost: AttachChoice[]
  embark: EmbarkCard
  /** Drawn in an attached unit, which offers the unit's own joiners and embark instead. */
  inAttachedUnit: boolean
  alliedFaction: ComponentProps<typeof UnitCard>['alliedFaction']
  selected: boolean
  alertCount?: number
  onSelect: (index: number) => void
  onDetach: (index: number) => void
  onAttach: (index: number, direction: AttachDirection, choice: AttachChoice) => void
  /** Starts the unit picked under `passengerKey` in the transport picked under `transportKey`, or on the battlefield. */
  onEmbark: (passengerKey: number, transportKey: number | undefined) => void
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
  status,
  index,
  joined,
  canJoin,
  canHost,
  embark: unitEmbark,
  inAttachedUnit,
  alliedFaction,
  selected,
  alertCount,
  onSelect,
  onDetach,
  onAttach,
  onEmbark,
  ...menu
}: BuilderUnitCardProps) {
  const embark = cardEmbark(unitEmbark, inAttachedUnit)
  return (
    <UnitCard
      unit={{ ...unit, modelCount: models }}
      warlord={warlord}
      nickname={nickname}
      note={note}
      custom={shownCustom({ custom })}
      customAbilities={customAbilityNames(custom)}
      check={check}
      status={status}
      alliedFaction={alliedFaction}
      selected={selected}
      onSelect={() => onSelect(index)}
      {...rosterUnitMenu(index, menu)}
      joined={[
        ...joined.map((row) => ({ ...row, onAct: () => onDetach(row.detach) })),
        ...embarkRows(embark).map((row) => ({ ...row, onAct: () => onEmbark(row.passenger, undefined) })),
      ]}
      canJoin={canJoin}
      onJoin={(choice) => onAttach(index, 'join', choice)}
      canHost={inAttachedUnit ? [] : canHost}
      onHost={(choice) => onAttach(index, 'host', choice)}
      canBoard={embark.canBoard}
      onBoard={(choice) => onEmbark(choice.passenger, choice.transport)}
      canCarry={embark.canCarry}
      onCarry={(choice) => onEmbark(choice.passenger, choice.transport)}
      alertCount={alertCount}
    />
  )
})

/**
 * What an attached unit does as one, drawn once below its cards rather than on each of its cards: who else may join it,
 * and where it starts embarked. `host` is the bodyguard, whose card the unit's embark is told on.
 */
export function AttachedUnitActions({
  host,
  name,
  embark,
  canHost,
  editable,
  onAttach,
  onEmbark,
}: {
  host: number
  name: string
  embark: EmbarkCard
  canHost: AttachChoice[]
  editable: boolean
  onAttach?: (index: number, direction: AttachDirection, choice: AttachChoice) => void
  onEmbark?: (passengerKey: number, transportKey: number | undefined) => void
}) {
  const { ridesIn } = embark
  return (
    <>
      {editable && canHost.length ? (
        <AttachMenu label="Attach unit" unit={name} choices={canHost} onChoose={(choice) => onAttach?.(host, 'host', choice)} />
      ) : null}
      {ridesIn ? (
        <JoinedRow
          row={{ ...ridesIn, label: 'Unit embarked in', onAct: () => onEmbark?.(ridesIn.passenger, undefined) }}
          editable={editable}
        />
      ) : null}
      {editable && embark.canBoard.length ? (
        <EmbarkMenu
          label="Embark unit in transport"
          unit={name}
          choiceLabel={(choice) => `Embark ${name} in ${choice.name}`}
          choices={embark.canBoard}
          onChoose={(choice) => onEmbark?.(choice.passenger, choice.transport)}
        />
      ) : null}
    </>
  )
}

type CardRelationships = {
  joined: ReturnType<typeof attachmentRows>
  canJoin: AttachChoice[]
  canHost: AttachChoice[]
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
  /** Each card's starting embarks, by pick key. */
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
        embark: embarks?.get(pick.key) ?? NO_EMBARK,
      }
      next.set(pick.key, candidate)
    }
    return next
  }, [picks, units, discovery, embarks])
  // A card whose relationships read the same keeps the same object, so it does not redraw; this is React's pattern for
  // keeping information from the previous render in state.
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
