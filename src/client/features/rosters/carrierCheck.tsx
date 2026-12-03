import type { RosterPick } from '../../../core/roster'
import type { VsUnitRecords } from '../../../core/vsDataUnit'

/** An item a translation put on a model its list never named, and the kind of model carrying it, as VS Data names them. */
export type CarrierCheck = { item: string; kind: string }

/** What the owner of a list is asked to check on each unit, by its position; nothing for anyone else, who can't change it. */
export function carrierChecks(
  _picks: readonly RosterPick[],
  _units: readonly ({ vs?: VsUnitRecords } | undefined)[],
  _editable: boolean,
): (CarrierCheck | undefined)[] {
  return []
}

/** The unit card's row, after its "Check" label. */
export const cardCheck = (_check: CarrierCheck) => ''

/** The list header's line, naming each unit with an item to check. */
export function CarrierCheckNotice(_props: { checks: readonly { unit: string; check: CarrierCheck }[] }) {
  return null
}

/** The loadout pane's strip, with the one way to settle the guess short of changing the loadout. */
export function CarrierCheckStrip(_props: { check: CarrierCheck; onKeep: () => void }) {
  return null
}
