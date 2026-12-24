import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { fieldedPlace, isSecondHalf, type UnitState } from '../../../core/battle'
import type { BattleChoicePick } from '../../../core/battleChoices'
import { type PickArmy, type PickGiver, type PickLine, unitChoiceKeys } from '../../../core/unitChoicePicks'
import { storedBattleToken } from '../../../contracts/battles'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army } from '../../sides'

/** A unit as a pick names it: the player's name for it beside its datasheet's. */
const unitName = (unit: Pick<UnitState, 'name' | 'nickname'>) => (unit.nickname ? `${unit.nickname} (${unit.name})` : unit.name)

/** What a unit's datasheet reads of another unit's combatant: the picks its abilities give, and its keywords. */
type Combatant = { battleChoicePicks?: readonly BattleChoicePick[]; selected?: { keywords?: readonly string[] } } | null

/**
 * Every unit of a fielded list as the battle froze it, read as the side panel reads them, so the panel, a datasheet and
 * the simulator share one answer.
 */
export function armyCombatantsQuery(
  { roster, playerId, rosterSeq }: Pick<Army, 'roster' | 'playerId' | 'rosterSeq'>,
  token: string | undefined,
) {
  const built = roster?.built
  const picks = built?.picks ?? []
  const stored = token ? storedBattleToken(token) : null
  return combatantDatasheetsQuery({
    catalogueId: built?.catalogueId ?? '',
    detachmentIds: built?.detachmentIds ?? [],
    picks,
    fielded: true,
    fieldedAt: roster?.fieldedAt,
    ...(stored && rosterSeq ? { battle: { token: stored, playerId, rosterSeq } } : {}),
    pickIndices: picks.map((_, index) => index),
    inactivePicks: [],
  })
}

/**
 * The army's units as the battle stands and the picks its units give others (`PickArmy`), read from every unit's priced
 * pick as the side panel reads them, through the same read, so the two share one answer. Null until it has loaded, and
 * `failed` once the read has failed.
 */
export function useArmyPickSources(
  army: Army,
  token: string | undefined,
  priced: readonly { key: number; entryId: string }[] | undefined,
  enabled: boolean,
): { sources: Omit<PickArmy, 'stratagems'> | null; failed: boolean } {
  const { data, isError } = useQuery({
    ...armyCombatantsQuery(army, token),
    enabled: enabled && Boolean(army.roster?.built?.picks?.length),
  })
  const sources = useMemo(() => (data && priced ? armyPickSources(army.units, priced, data) : null), [army.units, priced, data])
  return { sources, failed: isError }
}

/**
 * The pick each battle unit was fielded from, read without pricing the list, as where its rules version has left the
 * snapshot and only its frozen copy reads: setup's units follow the list's picks in order, so each takes the next pick
 * naming its datasheet, and one naming none matches no pick. A split unit's second half stands after them and was fielded
 * from the pick its first half was.
 */
export function fieldedPlacement(
  units: readonly Pick<UnitState, 'key' | 'entryId' | 'splitFrom'>[],
  picks: readonly { entryId: string }[],
): { key: number; entryId: string }[] {
  let next = 0
  const placed = units.map((unit) => {
    const { entryId } = unit
    if (isSecondHalf(unit)) return { key: -1, entryId: '' }
    const at = entryId ? picks.findIndex((pick, index) => index >= next && pick.entryId === entryId) : -1
    if (at < 0) return { key: -1, entryId: '' }
    next = at + 1
    return { key: at, entryId: entryId! }
  })
  return units.map((unit, at) => (isSecondHalf(unit) ? (placed[fieldedPlace(units, unit)] ?? placed[at]!) : placed[at]!))
}

/**
 * The army's units as the battle stands, each attached unit once (`unitChoiceKeys`), with the picks and keywords its
 * standing members' combatants give, and every unit's pick for a friendly unit it selects, a destroyed one's marked so. A
 * destroyed unit is a line too, marked so, as a pick given it still holds in its window.
 * A battle unit reads the combatant of the pick priced at the place it was fielded at, and none where they differ.
 */
export function armyPickSources(
  units: readonly UnitState[],
  priced: readonly { key: number; entryId: string }[],
  combatants: readonly Combatant[],
): Omit<PickArmy, 'stratagems'> {
  const combatantOf = (key: string) => {
    const unit = units.find((candidate) => candidate.key === key)
    const pick = unit && priced[fieldedPlace(units, unit)]
    return pick && pick.entryId === unit.entryId ? combatants[pick.key] : undefined
  }
  const lines: PickLine[] = []
  for (const unit of units) {
    const keys = unitChoiceKeys(units, unit.key)
    if (keys[0] !== unit.key) continue
    const members = keys.flatMap((key) => units.find((each) => each.key === key) ?? [])
    lines.push({
      keys,
      name: members.map(unitName).join(' + '),
      picks: members.flatMap((member) =>
        (combatantOf(member.key)?.battleChoicePicks ?? []).map((pick) => ({ ...pick, holder: member.key })),
      ),
      keywords: [...new Set(members.flatMap((member) => combatantOf(member.key)?.selected?.keywords ?? []))],
      ...(unit.destroyed ? { destroyed: true } : {}),
    })
  }
  const givers: PickGiver[] = units.flatMap((unit) =>
    (combatantOf(unit.key)?.battleChoicePicks ?? []).flatMap((pick) =>
      pick.to === 'selected-friendly' ? [{ pick, key: unit.key, name: unitName(unit), destroyed: unit.destroyed }] : [],
    ),
  )
  return { lines, givers }
}
