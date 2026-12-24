import { type PrintedTransport, vsTransport } from '../core/transport'
import type { SplitsUnit } from '../core/unitSplit'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsRecordFactsOf } from './vsDataLegality'
import { type VsStatValues, vsUnitOf } from './vsDataProfiles'

type VsDetails = { wounds: number | null; transportCapacity?: PrintedTransport; transportAbility?: string; splitsUnit?: SplitsUnit }
/** What a battle freezes of a fielded datasheet, from VS Data. */
type BattleDetails = {
  entryId: string
  wounds?: number
  transportAbility?: string
  transportCapacity?: PrintedTransport
  /** The units its Transport ability splits in two before the battle. */
  splitsUnit?: SplitsUnit
}

/**
 * The VS Data unit a fielded datasheet is: by the roster's book's key in the profiles index, else by the unit the book
 * reads the entry as, as the profiles index keys only the units a catalogue tree's datasheets joined.
 */
export const fieldedVsUnitOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  vsUnitOf(loaded.vsProfiles, catalogueId, entryId) ?? vsUnitIdOf(loaded, catalogueId, entryId)

/** What the VS Data unit `unit` carries, from its transport profile, its wargear and models named as VS Data names them. */
function transportOf(loaded: LoadedCatalogue, unit: string): PrintedTransport | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const capacity = definitions?.get('transport-profile', unit)?.data.capacity
  if (!definitions || !capacity) return undefined
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : definitions.get('model', model!)?.name
  return vsTransport(capacity, named) ?? undefined
}

/** The VS Data unit's Transport ability, which VS Data names Transport on some units and TRANSPORT on others. */
function transportAbilityOf(loaded: LoadedCatalogue, unit: string) {
  const names = loaded.vsRoster?.abilities?.names
  return vsDefinitionsOf(loaded)
    ?.get('unit', unit)
    ?.data.abilities?.find((id) => names?.[id]?.toLowerCase() === 'transport')
}

/** The Wounds every model of a unit has, null where its models' differ. */
function sameWounds(read: readonly number[]) {
  const wounds = new Set(read.filter((value) => value > 0))
  return wounds.size === 1 ? [...wounds][0]! : null
}

/** The Wounds every model standing on VS Data stat lines has, as a battle freezes them, null where the lines differ. */
export const vsLinesWounds = (lines: readonly { values: VsStatValues }[]) =>
  sameWounds(lines.map((line) => Number.parseInt(line.values.wounds ?? '', 10)))

/**
 * A fielded datasheet's details from VS Data: every model's wounds on its unit's stat lines, null where they differ, and a
 * transport's typed capacity and the Transport ability whose summary stands for its rule; undefined where VS Data prints
 * no stat lines for it.
 */
function vsDetailsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsDetails | undefined {
  const unit = fieldedVsUnitOf(loaded, catalogueId, entryId)
  const lines = unit ? loaded.vsProfiles?.lines[unit] : undefined
  // A unit with no catalogue datasheet the loader joined stat lines to takes its own profiles.
  const vsOnly = unit && !lines?.unit.length ? vsDefinitionsOf(loaded)?.unitProfilesOf(unit) : undefined
  if (!unit || !(lines?.unit.length || vsOnly?.length)) return undefined
  const details = {
    wounds: lines?.unit.length ? vsLinesWounds(lines.unit) : sameWounds((vsOnly ?? []).map((profile) => profile.data.wounds ?? 0)),
  }
  const data = vsDefinitionsOf(loaded)?.get('unit', unit)?.data
  if (!data?.keywords?.includes('TRANSPORT')) return details
  // By the unit its book names in the current rules version, as a datasheet several books share is a different unit in each.
  const transportCapacity = transportOf(loaded, unit) ?? loaded.vsProfiles?.transports?.[entryId]
  const transportAbility = transportAbilityOf(loaded, unit)
  if (transportCapacity && transportAbility) {
    const splitsUnit = vsRecordFactsOf(loaded, `ability:${transportAbility}`)?.splitsUnit
    return { ...details, transportCapacity, transportAbility, ...(splitsUnit ? { splitsUnit } : {}) }
  }
  // A transport whose record links no Transport ability, as the Squiggoth's doesn't, freezes VS Data's wounds and
  // capacity, which the embark checks read, without the ability's summary: no printed card stands in for it.
  return { ...details, ...(transportCapacity ? { transportCapacity } : {}) }
}

/**
 * What a battle keeps of each fielded datasheet: its wounds, and a transport's capacity and rule, from VS Data where it
 * prints them.
 */
export function unitBattleDetailsIn(loaded: LoadedCatalogue, catalogueId: string, entryIds: readonly string[]): BattleDetails[] {
  return [...new Set(entryIds)].flatMap((entryId) => {
    const details = vsDetailsOf(loaded, catalogueId, entryId)
    if (!details) return []
    const { wounds, ...transport } = details
    return [{ entryId, ...(wounds === null ? {} : { wounds }), ...transport }]
  })
}
