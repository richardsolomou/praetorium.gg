import type { VsPick } from './roster'
import type { DefinitionKind, VsDataDefinitions } from './vsDataConstruction'

type Ref = { kind: DefinitionKind; id: string }

/** As VS Data's `rosterRefs` lists a saved roster unit's. */
export function vsPickRefs(unit: string, vs: VsPick): Ref[] {
  return [
    { kind: 'unit', id: unit },
    ...Object.keys(vs.models).map((id) => ({ kind: 'model' as const, id })),
    ...Object.entries(vs.options).flatMap(([id, counts]) => [
      { kind: 'roster-option' as const, id },
      ...Object.keys(counts).map((wargear) => ({ kind: 'wargear' as const, id: wargear })),
    ]),
    ...(vs.enhancement ? [{ kind: 'enhancement' as const, id: vs.enhancement }] : []),
    ...(vs.warlord ? [{ kind: 'model' as const, id: vs.warlord }] : []),
    ...(vs.allegiance ? [{ kind: 'allegiance' as const, id: vs.allegiance }] : []),
  ]
}

/**
 * Definitions keep current records only, so an aliased, retired or absent ID is a finding too, which a reader acts on by
 * letting the pick go.
 */
export function vsUpgradeFindings(definitions: VsDataDefinitions, refs: readonly Ref[]): Ref[] {
  return refs.filter((ref) => !definitions.get(ref.kind, ref.id) || (ref.kind === 'unit' && definitions.unavailable.has(ref.id)))
}

/**
 * Undefined unless VS Data finds nothing to act on and its models and options are the unit's own, so the pick reads as its
 * catalogue choices.
 */
export function vsPickIn(definitions: VsDataDefinitions, unit: string, vs: VsPick): VsPick | undefined {
  if (vsUpgradeFindings(definitions, vsPickRefs(unit, vs)).length) return undefined
  const owned = (id: string) => definitions.get('model', id)?.data.unit === unit || definitions.get('roster-option', id)?.data.unit === unit
  const own = [...Object.keys(vs.models), ...Object.keys(vs.options), ...(vs.warlord ? [vs.warlord] : [])].every(owned)
  return own ? vs : undefined
}

const LANCES = 'adeptus-custodes.venatari-with-verutum-lances'
const DESTROYERS = 'adeptus-custodes.venatari-with-kinetic-destroyers'

/**
 * A later version split these into a datasheet per loadout, as MFM 1.7 did Venatari Custodians: `option` swapped `own` for
 * `swapped`, or for all of `parts` listed one by one, which only `to` carries now.
 */
const SPLIT_DATASHEETS: Readonly<
  Record<
    string,
    { option: string; own: string; swapped: string; parts: readonly string[]; model: string; to: { unit: string; model: string } }
  >
> = {
  [LANCES]: {
    option: `${LANCES}.venatari-custodian-venatari-lance`,
    own: `${LANCES}.venatari-lance`,
    swapped: `${LANCES}.kinetic-destroyer-and-tarsis-buckler`,
    parts: [`${LANCES}.kinetic-destroyer`, `${LANCES}.tarsis-buckler`],
    model: `${LANCES}.venatari`,
    to: { unit: DESTROYERS, model: `${DESTROYERS}.venatari` },
  },
}

/**
 * Undefined for a squad that mixed the two or held only part of the swap, since neither datasheet fields what the player
 * did: the list asks them to reselect it.
 */
function splitPick(unit: string, vs: VsPick): { unit: string; vs: VsPick } | undefined {
  const split = SPLIT_DATASHEETS[unit]
  if (!split) return undefined
  const { [split.option]: held, ...options } = vs.options
  // One resized in the builder since holds the other datasheet's models beside the option it was saved with.
  if (vs.models[split.to.model]) return { unit: split.to.unit, vs: { ...vs, options } }
  if (!held) return undefined
  const known = new Set([split.own, split.swapped, ...split.parts])
  if (Object.entries(held).some(([id, count]) => count > 0 && !known.has(id))) return undefined
  const parts = split.parts.map((id) => held[id] ?? 0)
  if (new Set(parts).size > 1) return undefined
  const swapped = (held[split.swapped] ?? 0) + parts[0]!
  if (!swapped) return { unit, vs: { ...vs, options } }
  const { [split.model]: models, ...others } = vs.models
  if (swapped !== models || held[split.own]) return undefined
  // A carrier a translation guessed is settled, as every model carries the swap.
  const { carrierGuessed: _guessed, ...rest } = vs
  return { unit: split.to.unit, vs: { ...rest, models: { ...others, [split.to.model]: models }, options } }
}

/** Its own where `vsPickIn` keeps it, else those it was split into (`splitPick`); the stored pick keeps its IDs. */
export function vsPickReadIn(definitions: VsDataDefinitions, unit: string, vs: VsPick): { unit: string; vs: VsPick } | undefined {
  const own = vsPickIn(definitions, unit, vs)
  if (own) return { unit, vs: own }
  const split = splitPick(unit, vs)
  return split && vsPickIn(definitions, split.unit, split.vs) ? split : undefined
}

/** `field` is the `vs` field holding the ID, and `offered` the IDs the unit offers there. */
export type VsPickStray = {
  field: string
  kind: 'model' | 'option' | 'wargear' | 'enhancement' | 'allegiance'
  id: string
  offered: string[]
}

/**
 * What keeps `vsPickIn` from reading the pick or VS Data's checker from accepting its wargear, named for whoever wrote the
 * pick to correct; an Enhancement or allegiance lists no offers, as those depend on the list around it.
 */
export function vsPickStrays(definitions: VsDataDefinitions, unit: string, vs: VsPick): VsPickStray[] {
  const models = definitions.modelsOf(unit).map((model) => model.id)
  const options = definitions.optionsOf(unit)
  const model =
    (field: string) =>
    (id: string): VsPickStray[] =>
      models.includes(id) ? [] : [{ field, kind: 'model', id, offered: models }]
  return [
    ...Object.keys(vs.models).flatMap(model('vs.models')),
    ...(vs.warlord ? model('vs.warlord')(vs.warlord) : []),
    ...Object.entries(vs.options).flatMap(([id, counts]): VsPickStray[] => {
      const option = options.find((candidate) => candidate.id === id)
      if (!option) return [{ field: 'vs.options', kind: 'option', id, offered: options.map((candidate) => candidate.id) }]
      const offered = option.data.choices
      // None taken of wargear the option doesn't offer stands in the way only where the rules version doesn't hold it.
      const stray = ([wargear, n]: [string, number]) => !offered.includes(wargear) && (n > 0 || !definitions.get('wargear', wargear))
      return Object.entries(counts)
        .filter(stray)
        .map(([wargear]): VsPickStray => ({ field: `vs.options.${id}`, kind: 'wargear', id: wargear, offered: [...offered] }))
    }),
    ...(['enhancement', 'allegiance'] as const).flatMap((kind): VsPickStray[] => {
      const id = vs[kind]
      return id && !definitions.get(kind, id) ? [{ field: `vs.${kind}`, kind, id, offered: [] }] : []
    }),
  ]
}
