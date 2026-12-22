import type { LoadedCatalogue } from './catalogueIndex'
import { listsEveryHost } from './vsAttachmentView'
import { transportLines } from './vsDataUnitLines'

/**
 * The VS Data attachment record that decides who a datasheet joins, if any, as it decides a list's (`listsEveryHost`): a
 * record with a gap where it names hosts, of a unit VS Data has no roster definition for yet, that both leads and supports,
 * or that names no host decides nothing.
 */
function vsJoiningOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  const read = unit ? loaded.vs!.attachment(unit) : undefined
  return read && listsEveryHost(read) ? read : undefined
}

/** Whether VS Data alone names who a datasheet joins and who joins it. */
export const vsDecidesJoining = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  Boolean(vsJoiningOf(loaded, catalogueId, entryId))

/**
 * What a datasheet's transport carries in the current rules version, as plain lines in Praetorium's words
 * (`transportLines`), for agents and the reference index, which cannot read the printed rule; undefined where VS Data
 * has no capacity for it, as for a record with a capacity gap.
 */
export function vsDatasheetTransportLinesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string[] | undefined {
  const read = vsDatasheetCapacityOf(loaded, catalogueId, entryId)
  const lines = read ? transportLines(read.capacity, read.named).map((runs) => runs.map((run) => run.text).join('')) : []
  return lines.length ? lines : undefined
}

/**
 * Whether a datasheet prints a Transport rule: its VS Data unit, as its book names it, holds the ability VS Data names
 * Transport (on some units TRANSPORT), whether or not VS Data could type what it carries.
 */
export function vsPrintsTransportRule(loaded: LoadedCatalogue, catalogueId: string, entryId: string): boolean {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  const names = loaded.vsRoster?.abilities?.names
  const abilities = unit ? loaded.vs?.definitions.get('unit', unit)?.data.abilities : undefined
  return Boolean(abilities?.some((id) => names?.[id]?.toLowerCase() === 'transport'))
}

function vsDatasheetCapacityOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const definitions = loaded.vs?.definitions
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  if (!definitions || !unit || definitions.unavailable.has(unit) || !definitions.get('unit', unit)) return undefined
  const capacity = definitions.get('transport-profile', unit)?.data.capacity
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : model ? definitions.get('model', model)?.name : undefined
  return capacity ? { capacity, named } : undefined
}
