import type { PrintedTransport } from '../core/transport'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsUnitOf } from './vsDataProfiles'

type VsDetails = { wounds: number | null; transportCapacity?: PrintedTransport; transportAbility?: string }
/** What a battle freezes of a fielded datasheet, from VS Data or the catalogue. */
type BattleDetails = {
  entryId: string
  wounds?: number
  transportRule?: string
  transportAbility?: string
  transportCapacity?: PrintedTransport
}

/** The VS Data unit a fielded datasheet is, by its own book's key where it has one. */
function fieldedVsUnitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const owner = loaded.index.catalogueOf.get(entryId) ?? catalogueId
  return vsUnitOf(loaded.vsProfiles, owner, entryId) ?? vsUnitOf(loaded.vsProfiles, catalogueId, entryId)
}

/**
 * A fielded datasheet's details from VS Data: every model's wounds on its unit's stat lines, null where they differ, and a
 * transport's typed capacity and the Transport ability whose summary stands for its rule; undefined where VS Data prints
 * no stat lines for it, or it is a transport VS Data has no capacity or Transport ability for.
 */
function vsDetailsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsDetails | undefined {
  const unit = fieldedVsUnitOf(loaded, catalogueId, entryId)
  const lines = unit ? loaded.vsProfiles?.lines[unit] : undefined
  if (!unit || !lines?.unit.length) return undefined
  const wounds = new Set(lines.unit.map((line) => Number.parseInt(line.values.wounds ?? '', 10)).filter((value) => value > 0))
  const details = { wounds: wounds.size === 1 ? [...wounds][0]! : null }
  const data = vsDefinitionsOf(loaded)?.get('unit', unit)?.data
  if (!data?.keywords?.includes('TRANSPORT')) return details
  const transportCapacity = loaded.vsProfiles?.transports?.[entryId]
  const names = loaded.vsRoster?.abilities?.names
  // VS Data names the ability Transport on some units and TRANSPORT on others.
  const transportAbility = data.abilities?.find((id) => names?.[id]?.toLowerCase() === 'transport')
  return transportCapacity && transportAbility ? { ...details, transportCapacity, transportAbility } : undefined
}

/**
 * What a battle keeps of each fielded datasheet: its wounds, and a transport's capacity and rule, from VS Data where it
 * prints them, and the catalogue datasheet's details otherwise.
 */
export function unitBattleDetailsIn(loaded: LoadedCatalogue, catalogueId: string, entryIds: readonly string[]): BattleDetails[] {
  const unique = [...new Set(entryIds)]
  const read = new Map(unique.map((entryId) => [entryId, vsDetailsOf(loaded, catalogueId, entryId)]))
  const fromCatalogue = unique.filter((entryId) => read.get(entryId) === undefined)
  const catalogue = new Map(catalogueBattleDetailsIn(loaded, catalogueId, fromCatalogue).map((details) => [details.entryId, details]))
  return unique.flatMap((entryId) => {
    const held = catalogue.get(entryId)
    if (held) return [held]
    const details = read.get(entryId)
    if (!details) return []
    const { wounds, ...transport } = details
    return [{ entryId, ...(wounds === null ? {} : { wounds }), ...transport }]
  })
}
