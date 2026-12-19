import type { Datasheet } from '../core/datasheet'
import type { CoreAbility } from '../core/vsDataConstruction'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf } from './vsDataBuild'
import { inBook } from './vsDataPoints'

/**
 * The core abilities VS Data records for a datasheet of a list of `catalogueId`, whatever builds its pick; undefined where
 * VS Data has no unit for it or could not read them, which leaves them to the datasheet's own names.
 */
export function vsCoreAbilitiesOf(loaded: VsLoaded, catalogueId: string, entryId: string): readonly CoreAbility[] | undefined {
  const unit = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  return unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data.coreAbilities : undefined
}

/** A transport's Firing Deck as VS Data types it on its transport profile, for a datasheet of a list of `catalogueId`. */
export function vsFiringDeckOf(loaded: VsLoaded, catalogueId: string, entryId: string): number | undefined {
  const unit = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  return unit ? vsDefinitionsOf(loaded)?.get('transport-profile', unit)?.data.firingDeck : undefined
}

/**
 * A datasheet's abilities with the core Firing Deck it prints numbered as VS Data numbers the transport's (`vsFiringDeckOf`),
 * as the Doomhammer's 6 is VS Data's 12, so its chip and its transport section state one number.
 */
export function withVsFiringDeck(abilities: Datasheet['abilities'], deck: number | undefined): Datasheet['abilities'] {
  const printed = (ability: Datasheet['abilities'][number]) => ownCore(ability) && /^firing deck \d+$/i.test(spaced(ability.name))
  if (deck === undefined || !abilities.some((ability) => printed(ability) && spaced(ability.name) !== `Firing Deck ${deck}`))
    return abilities
  return abilities.map((ability) => (printed(ability) ? { ...ability, name: `Firing Deck ${deck}` } : ability))
}

/** Whether the abilities give every model of the unit one, as Deep Strike, Infiltrators and Scouts ask. */
export const everyModelHas = (abilities: readonly CoreAbility[], ability: CoreAbility['ability']) =>
  abilities.some((held) => held.ability === ability && !held.models)

type ValuedAbility = Extract<CoreAbility, { ability: 'feel-no-pain' | 'scouts' | 'deadly-demise' }>
/** The core abilities whose name prints the value they take, as "Feel No Pain 5+": the name, and the name for a value. */
const VALUED: Record<ValuedAbility['ability'], { name: RegExp; named: (value: string) => string }> = {
  'feel-no-pain': { name: /^feel no pain(?: ([2-6])\+)?$/i, named: (value) => `Feel No Pain ${value}+` },
  scouts: { name: /^scouts(?: (\d+)")?$/i, named: (value) => `Scouts ${value}"` },
  'deadly-demise': { name: /^deadly demise(?: (\S+))?$/i, named: (value) => `Deadly Demise ${value}` },
}
const valueOf = (typed: ValuedAbility) =>
  String(typed.ability === 'feel-no-pain' ? typed.threshold : typed.ability === 'scouts' ? typed.inches : typed.mortalWounds)
const spaced = (name: string) => name.replaceAll(/\s+/g, ' ').trim()
/** A core ability the unit holds itself, for all its models, rather than one another rule grants or only some models hold. */
const ownCore = (ability: Datasheet['abilities'][number]) => ability.kind === 'core' && !ability.source && !ability.models

/**
 * A datasheet's abilities with the values its own core abilities take as VS Data types them (`coreAbilities`): each such
 * row holds its typed ability (`core`), which the simulator reads a Feel No Pain roll by, and a name printing another
 * value, or none, takes VS Data's. A Feel No Pain VS Data gives the whole unit that the sheet prints nowhere is added.
 * Where VS Data could not read them, or reads more than one of a kind, the rows stay as printed. `removed` says whether the
 * unit's selections take away an ability by its name, which no Feel No Pain added here brings back.
 */
export function withVsCoreValues(
  abilities: Datasheet['abilities'],
  own: readonly CoreAbility[] | undefined,
  removed: (name: string) => boolean = () => false,
): Datasheet['abilities'] {
  if (!own) return abilities
  const typedOf = (kind: ValuedAbility['ability']) => {
    const held = own.filter((typed): typed is ValuedAbility => typed.ability === kind && !typed.models)
    return held.length === 1 ? held[0]! : undefined
  }
  let changed = false
  const valued = abilities.map((ability) => {
    if (!ownCore(ability)) return ability
    for (const kind of Object.keys(VALUED) as ValuedAbility['ability'][]) {
      const printed = VALUED[kind].name.exec(spaced(ability.name))
      const typed = printed && typedOf(kind)
      if (!typed) continue
      changed = true
      const name = printed[1]?.toLowerCase() === valueOf(typed).toLowerCase() ? ability.name : VALUED[kind].named(valueOf(typed))
      return { ...ability, name, core: typed }
    }
    return ability
  })
  const feelNoPain = typedOf('feel-no-pain')
  const added = feelNoPain && VALUED['feel-no-pain'].named(valueOf(feelNoPain))
  const printsFeelNoPain = valued.some((ability) => ownCore(ability) && VALUED['feel-no-pain'].name.test(spaced(ability.name)))
  if (added && !printsFeelNoPain && !removed(added))
    return [...valued, { id: 'core-ability:feel-no-pain', name: added, description: null, kind: 'core', core: feelNoPain }]
  return changed ? valued : abilities
}
