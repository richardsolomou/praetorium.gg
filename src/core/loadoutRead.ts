import { attachedUnit } from './attachedUnits'
import type { RosterPick } from './roster'

/**
 * Keys a loadout answer by only what it depends on, so editing another unit keeps it: the unit and those attached, the
 * Warlord's models (conditional keywords ask for them anywhere) and, for an attached unit, the datasheets the army holds,
 * which decide who may lead whom.
 */
export function loadoutListRead(picks: readonly RosterPick[], pickIndex: number | null) {
  if (pickIndex === null) return null
  const unit = [pickIndex, ...attachedUnit(picks, pickIndex)].toSorted((left, right) => left - right)
  const place = (at: number | undefined) => (at === undefined || !unit.includes(at) ? undefined : unit.indexOf(at))
  return {
    at: unit.indexOf(pickIndex),
    unit: unit.map((index) => {
      const pick = picks[index]
      return pick && { ...pick, attachedTo: unit.length > 1 ? place(pick.attachedTo) : undefined }
    }),
    warlords: picks.flatMap(({ entryId, catalogueId, rulesVersion, vs }) =>
      vs?.warlord ? [{ entryId, catalogueId, rulesVersion, warlord: vs.warlord }] : [],
    ),
    army: unit.length > 1 ? [...new Set(picks.map((pick) => pick.entryId))].toSorted() : null,
  }
}
