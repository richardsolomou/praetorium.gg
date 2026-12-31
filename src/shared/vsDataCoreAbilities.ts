import type { CoreAbility } from '../core/vsDataConstruction'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf } from './vsDataBuild'
import { inBook } from './vsDataPoints'

/** Undefined where VS Data has no unit for it, records the unit without them, or could not read them. */
export function vsCoreAbilitiesOf(loaded: VsLoaded, catalogueId: string, entryId: string): readonly CoreAbility[] | undefined {
  const unit = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  return unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data.coreAbilities : undefined
}

/** As Deep Strike, Infiltrators and Scouts ask. */
export const everyModelHas = (abilities: readonly CoreAbility[], ability: CoreAbility['ability']) =>
  abilities.some((held) => held.ability === ability && !held.models)
