import type { LoadedCatalogue } from './catalogueIndex'
import { transportLines } from './vsDataUnitLines'

/**
 * In Praetorium's words (`transportLines`), for agents and the reference index, which cannot read
 * the printed rule; undefined where VS Data has no capacity for it.
 */
export function vsDatasheetTransportLinesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string[] | undefined {
  const read = vsDatasheetCapacityOf(loaded, catalogueId, entryId)
  const lines = read ? transportLines(read.capacity, read.named).map((runs) => runs.map((run) => run.text).join('')) : []
  return lines.length ? lines : undefined
}

/**
 * Whether or not VS Data could type what it carries; its ability is Transport on some units and
 * TRANSPORT on others.
 */
export function vsPrintsTransportRule(loaded: LoadedCatalogue, catalogueId: string, entryId: string): boolean {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  if (!unit) return false
  const definitions = loaded.vs?.definitions
  const abilities = definitions?.get('unit', unit)?.data.abilities
  const capacityAbility = definitions?.get('transport-profile', unit)?.data.capacityAbility
  return capacityAbility ? Boolean(abilities?.includes(capacityAbility)) : legacyPrintsTransport(loaded, abilities)
}

function legacyPrintsTransport(loaded: LoadedCatalogue, abilities: readonly string[] | undefined) {
  const names = loaded.vsRoster?.abilities?.names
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
