import type { ScoutsTransport } from '../core/scoutsTransport'
import { type PrintedTransport, vsTransport } from '../core/transport'
import type { SplitsUnit } from '../core/unitSplit'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsRecordFactsOf } from './vsDataLegality'
import { type VsStatValues, vsUnitOf } from './vsDataProfiles'

type VsDetails = Omit<BattleDetails, 'entryId' | 'wounds'> & { wounds: number | null }
type BattleDetails = {
  entryId: string
  wounds?: number
  transportAbility?: string
  transportCapacity?: PrintedTransport
  scoutsTransport?: ScoutsTransport
  /** By its Transport ability, before the battle. */
  splitsUnit?: SplitsUnit
}

/**
 * By the roster's book's key in the profiles index, else as the book reads the entry, since the
 * index keys only the units a catalogue tree's datasheets joined.
 */
export const fieldedVsUnitOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  vsUnitOf(loaded.vsProfiles, catalogueId, entryId) ?? vsUnitIdOf(loaded, catalogueId, entryId)

function transportOf(loaded: LoadedCatalogue, unit: string): PrintedTransport | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const capacity = definitions?.get('transport-profile', unit)?.data.capacity
  if (!definitions || !capacity) return undefined
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : definitions.get('model', model!)?.name
  return vsTransport(capacity, named) ?? undefined
}

/** Older profiles have no split link. A unit's printed Transport card also supplies the capacity summary. */
function legacyTransportAbilityByName(loaded: LoadedCatalogue, unit: string) {
  const names = loaded.vsRoster?.abilities?.names
  return vsDefinitionsOf(loaded)
    ?.get('unit', unit)
    ?.data.abilities?.find((id) => names?.[id]?.toLowerCase() === 'transport')
}

/** Null where they differ. */
function sameWounds(read: readonly number[]) {
  const wounds = new Set(read.filter((value) => value > 0))
  return wounds.size === 1 ? [...wounds][0]! : null
}

/** As a battle freezes them; null where the lines differ. */
export const vsLinesWounds = (lines: readonly { values: VsStatValues }[]) =>
  sameWounds(lines.map((line) => Number.parseInt(line.values.wounds ?? '', 10)))

/** Undefined where VS Data prints no stat lines for it. */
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
  // By the unit its book names in the current rules version, as a datasheet several books share is
  // a different unit in each.
  const transportCapacity = transportOf(loaded, unit) ?? loaded.vsProfiles?.transports?.[entryId]
  if (!transportCapacity) return details
  const profile = vsDefinitionsOf(loaded)?.get('transport-profile', unit)?.data
  const legacy = profile?.capacityAbility || profile?.splitAbility ? undefined : legacyTransportAbilityByName(loaded, unit)
  const transportAbility = profile?.capacityAbility ?? profile?.splitAbility ?? legacy
  const splitRecord = profile?.splitAbility ?? legacy
  const splitsUnit = splitRecord ? vsRecordFactsOf(loaded, `ability:${splitRecord}`)?.splitsUnit : undefined
  const scoutsTransport = vsRecordFactsOf(loaded, 'core-rule:scouts')?.scoutsTransport
  return {
    ...details,
    transportCapacity,
    ...(transportAbility ? { transportAbility } : {}),
    ...(splitsUnit ? { splitsUnit } : {}),
    ...(scoutsTransport ? { scoutsTransport } : {}),
  }
}

export function unitBattleDetailsIn(loaded: LoadedCatalogue, catalogueId: string, entryIds: readonly string[]): BattleDetails[] {
  return [...new Set(entryIds)].flatMap((entryId) => {
    const details = vsDetailsOf(loaded, catalogueId, entryId)
    if (!details) return []
    const { wounds, ...transport } = details
    return [{ entryId, ...(wounds === null ? {} : { wounds }), ...transport }]
  })
}
