import { unitBattleDetailsIn as catalogueBattleDetailsIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import { inBook } from './vsDataPoints'

/**
 * VS Data units whose single stat line leaves out a profile the catalogue prints with other wounds (Sir Hekhtur beside
 * Canis Rex, a storm-shield Terminator): their wounds stay the catalogue's until that is ruled.
 */
const CATALOGUE_WOUNDS = new Set([
  'imperial-knights.canis-rex',
  'space-marines.terminator-assault-squad',
  'space-wolves.wolf-guard-terminators',
])

/** The VS Data unit a fielded datasheet is, by its own book's key where it has one. */
function vsUnitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const owner = loaded.index.catalogueOf.get(entryId) ?? catalogueId
  return inBook(loaded.vsProfiles?.units, owner, entryId) ?? inBook(loaded.vsProfiles?.units, catalogueId, entryId)
}

/**
 * Every model's wounds on the VS Data unit's stat lines, null where they differ, or undefined where VS Data prints none or
 * the unit is a transport, whose printed rule only the catalogue holds.
 */
function vsWoundsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsUnitOf(loaded, catalogueId, entryId)
  if (!unit || CATALOGUE_WOUNDS.has(unit)) return undefined
  if (vsDefinitionsOf(loaded)?.get('unit', unit)?.data.keywords?.includes('TRANSPORT')) return undefined
  const lines = loaded.vsProfiles?.lines[unit]
  if (!lines?.unit.length) return undefined
  const wounds = new Set(lines.unit.map((line) => Number.parseInt(line.values.wounds ?? '', 10)).filter((value) => value > 0))
  return wounds.size === 1 ? [...wounds][0]! : null
}

/**
 * What a battle keeps of each fielded datasheet: its wounds from VS Data's stat lines where VS Data prints them, and the
 * catalogue datasheet's details otherwise.
 */
export function unitBattleDetailsIn(loaded: LoadedCatalogue, catalogueId: string, entryIds: readonly string[]) {
  const unique = [...new Set(entryIds)]
  const read = new Map(unique.map((entryId) => [entryId, vsWoundsOf(loaded, catalogueId, entryId)]))
  const fromCatalogue = unique.filter((entryId) => read.get(entryId) === undefined)
  const catalogue = new Map(catalogueBattleDetailsIn(loaded, catalogueId, fromCatalogue).map((details) => [details.entryId, details]))
  return unique.flatMap((entryId) => {
    const held = catalogue.get(entryId)
    if (held) return [held]
    const wounds = read.get(entryId)
    if (wounds === undefined) return []
    return [{ entryId, ...(wounds === null ? {} : { wounds }) }]
  })
}
