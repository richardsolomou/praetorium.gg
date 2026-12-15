import type { VsPick } from './roster'
import type { DefinitionKind, VsDataDefinitions } from './vsDataConstruction'

type Ref = { kind: DefinitionKind; id: string }

/** Every VS Data reference a pick of `unit` holds, as VS Data's `rosterRefs` lists a saved roster unit's. */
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
 * The references a rules version does not hold as current, as VS Data's `checkUpgrade` finds them. Its definitions keep
 * current records only, so an aliased, retired or absent ID is a finding too, which a reader acts on by letting the pick go.
 */
export function vsUpgradeFindings(definitions: VsDataDefinitions, refs: readonly Ref[]): Ref[] {
  return refs.filter((ref) => !definitions.get(ref.kind, ref.id) || (ref.kind === 'unit' && definitions.unavailable.has(ref.id)))
}

/**
 * A pick's `vs` as `unit` reads it in a rules version: kept where VS Data finds nothing to act on and its models and
 * options are the unit's own, else none, so the pick reads as its catalogue choices, as one saved before VS Data did.
 */
export function vsPickIn(definitions: VsDataDefinitions, unit: string, vs: VsPick): VsPick | undefined {
  if (vsUpgradeFindings(definitions, vsPickRefs(unit, vs)).length) return undefined
  const owned = (id: string) => definitions.get('model', id)?.data.unit === unit || definitions.get('roster-option', id)?.data.unit === unit
  const own = [...Object.keys(vs.models), ...Object.keys(vs.options), ...(vs.warlord ? [vs.warlord] : [])].every(owned)
  return own ? vs : undefined
}

/** An ID a pick holds that its unit doesn't offer there: the `vs` field holding it, and the IDs the unit offers there. */
export type VsPickStray = {
  field: string
  kind: 'model' | 'option' | 'wargear' | 'enhancement' | 'allegiance'
  id: string
  offered: string[]
}

/**
 * Each ID a pick of `unit` holds that the unit doesn't offer where it holds it: a model or option not its own, wargear its
 * option doesn't offer, an Enhancement or allegiance this rules version doesn't hold. These are what keep `vsPickIn` from
 * reading the pick, or VS Data's checker from accepting its wargear, named for whoever wrote the pick to correct. An
 * Enhancement or allegiance offers no list here, as which a unit may take depends on the list around it.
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
