import { loadWargear, type PrintedTransport, vsTransport } from '../core/transport'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsUnitOf } from './vsDataProfiles'
import { isVsOnlyEntry } from './vsDataPoints'

type VsDetails = { wounds: number | null; transportCapacity?: PrintedTransport; transportAbility?: string; transportRule?: string }
/** What a battle freezes of a fielded datasheet, from VS Data or the catalogue. */
type BattleDetails = {
  entryId: string
  wounds?: number
  transportRule?: string
  transportAbility?: string
  transportCapacity?: PrintedTransport
}

/**
 * The VS Data unit a fielded datasheet is: by the roster's book's own key first, as a datasheet another book defines and
 * this one shares (a Deathwatch Corvus Blackstar) is this book's unit; then by its defining book's key where it has one;
 * and a unit only VS Data defines, held as `vs:<unit>`, by its own ID.
 */
function fieldedVsUnitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const rosterKey = `${catalogueId.slice(catalogueId.indexOf('~') + 1)}/${entryId}`
  if (loaded.vsProfiles && rosterKey in loaded.vsProfiles.units) return vsUnitOf(loaded.vsProfiles, catalogueId, entryId)
  const owner = loaded.index.catalogueOf.get(entryId) ?? catalogueId
  return (
    vsUnitOf(loaded.vsProfiles, owner, entryId) ??
    vsUnitOf(loaded.vsProfiles, catalogueId, entryId) ??
    (isVsOnlyEntry(entryId) ? vsUnitIdOf(loaded, catalogueId, entryId) : undefined)
  )
}

/** What the VS Data unit `unit` carries, from its transport profile, its wargear and models named as VS Data names them. */
function transportOf(loaded: LoadedCatalogue, unit: string): PrintedTransport | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const capacity = definitions?.get('transport-profile', unit)?.data.capacity
  if (!definitions || !capacity) return undefined
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : definitions.get('model', model!)?.name
  return vsTransport(capacity, named) ?? undefined
}

/**
 * A fielded datasheet's details from VS Data: every model's wounds on its unit's stat lines, null where they differ, and a
 * transport's typed capacity and the Transport ability whose summary stands for its rule; undefined where VS Data prints
 * no stat lines for it, or it is a catalogue datasheet's transport VS Data has no capacity for, or no load for wargear its
 * catalogue reading carries, whose catalogue reading then stands.
 */
function vsDetailsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsDetails | undefined {
  const unit = fieldedVsUnitOf(loaded, catalogueId, entryId)
  const lines = unit ? loaded.vsProfiles?.lines[unit] : undefined
  // A unit only VS Data defines has no catalogue datasheet the loader joins stat lines to, so its own profiles stand.
  const vsOnly = unit && !lines?.unit.length && isVsOnlyEntry(entryId) ? vsDefinitionsOf(loaded)?.unitProfilesOf(unit) : undefined
  const woundsRead = lines?.unit.length
    ? lines.unit.map((line) => Number.parseInt(line.values.wounds ?? '', 10))
    : (vsOnly ?? []).map((profile) => profile.data.wounds ?? 0)
  if (!unit || !woundsRead.length) return undefined
  const wounds = new Set(woundsRead.filter((value) => value > 0))
  const details = { wounds: wounds.size === 1 ? [...wounds][0]! : null }
  const data = vsDefinitionsOf(loaded)?.get('unit', unit)?.data
  if (!data?.keywords?.includes('TRANSPORT')) return details
  // By the unit its book names in the current rules version, as a datasheet several books share is a different unit in each.
  const transportCapacity = transportOf(loaded, unit) ?? loaded.vsProfiles?.transports?.[entryId]
  const names = loaded.vsRoster?.abilities?.names
  // VS Data names the ability Transport on some units and TRANSPORT on others.
  const transportAbility = data.abilities?.find((id) => names?.[id]?.toLowerCase() === 'transport')
  if (transportCapacity && transportAbility) return { ...details, transportCapacity, transportAbility }
  // A unit only VS Data defines has no catalogue datasheet whose reading could stand for it, so its wounds and capacity
  // freeze without the Transport ability summary, which its record need not link, as the Squiggoth's doesn't.
  if (isVsOnlyEntry(entryId)) return { ...details, ...(transportCapacity ? { transportCapacity } : {}) }
  if (!transportCapacity) return undefined
  // A catalogue datasheet's transport VS Data links no Transport ability to still freezes VS Data's wounds and capacity,
  // which the embark checks read, with the printed rule's token standing for the summary the Reserves step shows. Where
  // the catalogue's reading holds a load for wargear VS Data's capacity has none for, as `withPrintedWargear` adds each
  // printed load VS Data lacks beside VS Data's own, that reading stands whole until VS Data's facts give the load: a
  // frozen typed capacity outranks the rule, so a load it lacks would leave that wargear carrying the default. Both sides
  // name a load by its wargear or model, as `vsTransport` names VS Data's.
  const [printed] = catalogueBattleDetailsIn(loaded, catalogueId, [entryId])
  const covered = new Set(transportCapacity.conditions.map(loadWargear))
  if (printed?.transportCapacity?.conditions.some((condition) => !covered.has(loadWargear(condition)))) return undefined
  return { ...details, transportCapacity, ...(printed?.transportRule ? { transportRule: printed.transportRule } : {}) }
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
