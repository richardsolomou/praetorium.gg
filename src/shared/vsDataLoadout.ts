import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsOptionLines } from './vsDataOptionLimits'
import { loadoutLines, type unitLoadout } from './vsDataUnitLines'

/**
 * A datasheet's VS Data unit in the shape `unitLoadout` reads, built from the rules version's definitions as compacting
 * builds the served units the reference page reads: each model's wargear and each option's defaults by name, so every
 * surface writes the loadout alike. Null where VS Data defines no unit for the datasheet.
 */
function loadoutUnitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Parameters<typeof unitLoadout>[0] | null {
  const definitions = vsDefinitionsOf(loaded)
  const unit = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !unit) return null
  const named = (kind: 'model' | 'wargear', id: string) => definitions.get(kind, id)?.name ?? id
  const counted = (counts: Readonly<Record<string, number>>, kind: 'model' | 'wargear') =>
    Object.entries(counts).map(([id, count]) => [named(kind, id), count] as [string, number])
  const defaults = definitions.get('unit', unit)?.data.defaults ?? {}
  return {
    models: definitions.modelsOf(unit).map((model) => ({ name: model.name, wargear: counted(model.data.wargear, 'wargear') })),
    options: definitions.optionsOf(unit).map((option) => ({
      ...(option.data.carrier ? { carrier: named('model', option.data.carrier) } : {}),
      ...(defaults[option.id] ? { defaults: counted(defaults[option.id]!, 'wargear') } : {}),
    })),
  }
}

/**
 * The loadout the reference API and agents print for a datasheet: VS Data's, in the reference page's words
 * (`loadoutLines`). Null where VS Data defines no unit or gives its models nothing, a gap the sheet shows as no loadout.
 */
export function vsLoadoutOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string | null {
  const unit = loadoutUnitOf(loaded, catalogueId, entryId)
  const lines = unit ? loadoutLines(unit) : []
  return lines.length ? lines.join('\n') : null
}

/**
 * The wargear options the reference API and agents print for a datasheet: VS Data's, each with every limit on it
 * (`vsOptionLines`), since a card's own option words are rules text that agents read as nothing. Null where VS Data
 * defines no unit for the datasheet or offers it no option.
 */
export function vsWargearOptionsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string[] | null {
  const definitions = vsDefinitionsOf(loaded)
  const unit = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !unit || !definitions.optionsOf(unit).length) return null
  return vsOptionLines(definitions, unit)
}
