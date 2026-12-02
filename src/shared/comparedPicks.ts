import type { RosterPick } from '../core/roster'
import { datasheetOf } from '../core/rosterDifferences'
import { hasWarlordToggle } from '../core/unitChoices'
import type { UnitGroup } from '../core/unitGroups'
import type { ComparedPick } from '../core/variantComparison'

/** What the comparison reads of a priced unit: the shape the roster price gives each one, keyed by its pick's position. */
type PricedUnit = {
  key: number
  name: string
  group: UnitGroup
  points: number
  size: { models: number }
  wargear: readonly { name: string; count: number }[]
  toggles: Parameters<typeof hasWarlordToggle>[0]
  enhancements: readonly string[]
  upgrades: readonly string[]
}

/**
 * Each unit a priced list fields, named as the roster names it, for comparing it with the other lists of its group; null when
 * the price does not build every pick. The server reads saved lists this way and the editor its unsaved one, so both agree.
 */
export function comparedPicks(
  picks: readonly RosterPick[],
  units: readonly PricedUnit[],
  /** The list's own book, which a unit may name or leave out. */
  listBook: string,
): ComparedPick[] | null {
  const built = new Map(units.map((unit) => [unit.key, unit]))
  if (picks.some((_, position) => !built.has(position))) return null
  const nameAt = (position: number | undefined) => (position === undefined ? null : (built.get(position)?.name ?? null))
  return picks.map((pick, position) => {
    const unit = built.get(position)!
    return {
      // Keyed as the chips key it, so a converted ally or a unit naming the list's own book reads as the same datasheet.
      datasheet: datasheetOf(pick, listBook),
      name: unit.name,
      group: unit.group,
      models: unit.size.models,
      points: unit.points,
      wargear: unit.wargear.map(({ name, count }) => ({ name, count })),
      warlord: hasWarlordToggle(unit.toggles),
      enhancement: unit.enhancements[0] ?? null,
      upgrades: [...unit.upgrades],
      joins: nameAt(pick.attachedTo),
      rides: nameAt(pick.embarkedIn),
      position,
    }
  })
}
