import { holdsLoadout } from '../core/loadoutItems'
import type { LoadedCatalogue } from './catalogueIndex'
import type { DatasheetDetails } from './datacards'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { servedOptions } from './vsDataServedOptions'
import { loadoutLines, optionLines, type unitLoadout } from './vsDataUnitLines'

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
 * (`loadoutLines`), where it holds every item the card says its models are equipped with (`loadoutItems`,
 * `holdsLoadout`), or where the card prints none. Null, leaving the card's words, where VS Data lacks an item the card
 * prints, or the card's words could not be read whole, so no answer loses a piece it gives; and where VS Data defines no
 * unit or gives its models nothing.
 */
export function vsLoadoutOf(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  card: Pick<DatasheetDetails, 'loadout' | 'loadoutItems'> | null,
): string | null {
  const unit = loadoutUnitOf(loaded, catalogueId, entryId)
  const lines = unit ? loadoutLines(unit) : []
  if (!unit || !lines.length) return null
  if (!card?.loadout) return lines.join('\n')
  const held = [...unit.models.flatMap((model) => model.wargear), ...unit.options.flatMap((option) => option.defaults ?? [])]
  return card.loadoutItems && holdsLoadout(card.loadoutItems, held) ? lines.join('\n') : null
}

/**
 * The wargear options the reference API and agents print for a datasheet: VS Data's, in the reference page's words
 * (`optionLines`), each with its limits, since a card's own option words are rules text that agents read as nothing.
 * Null where VS Data defines no unit for the datasheet or offers it no option.
 */
export function vsWargearOptionsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string[] | null {
  const definitions = vsDefinitionsOf(loaded)
  const unit = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !unit) return null
  const named = (kind: 'model' | 'wargear') => (id: string) => definitions.get(kind, id)?.name ?? id
  const options = servedOptions(definitions.optionsOf(unit), definitions.get('unit', unit)?.data, {
    model: named('model'),
    wargear: named('wargear'),
  })
  return options.length ? optionLines(options) : null
}
