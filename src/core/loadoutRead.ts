import { attachedUnit } from './attachedUnits'
import type { RosterPick } from './roster'

/**
 * What a unit's loadout answer (`rosterLoadoutDatasheets`) reads of its list, so an edit to any other unit keeps the
 * answers already held: the unit itself with those it is attached with, as each gives the others rules, the models that
 * hold the Warlord, which a unit's conditional keywords may ask for wherever they stand, and, for an attached unit, which
 * datasheets the army holds, which decide who may lead whom. The list's own setup is keyed beside it.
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
