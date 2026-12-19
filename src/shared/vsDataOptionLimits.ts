import type { RuleSummaryBlock } from '../contracts/rules'
import type { OptionGroup, Per, VsDataDefinitions } from '../core/vsDataConstruction'
import { optionRequirements, requirements } from '../core/vsDataRoster'
import { servedOptions } from './vsDataServedOptions'
import { listed, optionTakenBy } from './vsDataUnitLines'

type SizeMaximum = { size: number; max: number }

/** Sizes as a reader counts them, each run of consecutive sizes as a range: "5–7", "5, 10 or 20". */
function sizesSaid(sizes: readonly number[]) {
  const sorted = [...new Set(sizes)].toSorted((left, right) => left - right)
  const runs: string[] = []
  for (let start = 0; start < sorted.length;) {
    let end = start
    while (sorted[end + 1] === sorted[end]! + 1) end++
    runs.push(end === start ? `${sorted[start]}` : `${sorted[start]}–${sorted[end]}`)
    start = end + 1
  }
  return listed(runs).join('')
}

/** A maximum the unit's size sets in place of the usual one, as "(1 in a unit of 5–7 models)". */
function bySizeSaid(rows: readonly SizeMaximum[] | undefined) {
  if (!rows?.length) return ''
  const sizesByMax = new Map<number, number[]>()
  for (const { size, max } of rows) sizesByMax.set(max, [...(sizesByMax.get(max) ?? []), size])
  return ` (${[...sizesByMax].map(([max, sizes]) => `${max} in a unit of ${sizesSaid(sizes)} models`).join('; ')})`
}

/** How a limit grows with the unit, as the checker scales it (`vsDataRoster` `blocks`): per carrier, per so many models, or once. */
const perSaid = (per: Per | undefined, carrier: string | undefined) =>
  !per ? '' : per === 'carrier' ? ` for each ${carrier ?? 'model'}` : ` for every ${per.models} models`

/** Who takes an option where its served words would name someone else (`optionTakenBy`), and every limit on it. */
export type OptionStatement = { taker?: string; limits: string[] }

const namesIn = (definitions: VsDataDefinitions) => ({
  model: (id: string) => definitions.get('model', id)?.name ?? id,
  wargear: (id: string) => definitions.get('wargear', id)?.name ?? id,
})

/**
 * Each of a unit's options as one plain line, which is how agents and the canonical catalogue print them: what it allows,
 * then its limits (`vsOptionStatements`), as the reference page and the builder word the served option that carries them.
 * An option with a limit these words can't say faithfully is left out, never stated without it.
 */
export function vsOptionLines(definitions: VsDataDefinitions, unitId: string): string[] {
  const records = definitions.optionsOf(unitId)
  const statements = vsOptionStatements(definitions, unitId)
  const served = servedOptions(records, undefined, namesIn(definitions))
  return records.flatMap(({ id }, at) => {
    const statement = statements.get(id)
    return statement ? [plainText(optionTakenBy({ ...served[at]!, caps: undefined, ...statedOption(statement) }))] : []
  })
}

/** What a served option carries of its statement: its taker where it has one, and its limits where it has any. */
export const statedOption = ({ taker, limits }: OptionStatement) => ({ ...(taker ? { taker } : {}), ...(limits.length ? { limits } : {}) })

const plainText = (blocks: readonly RuleSummaryBlock[]) =>
  blocks
    .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
    .map((runs) => runs.map((run) => run.text).join(''))
    .join(' ')

/**
 * Each of a unit's options by its id, with every limit `checkVsUnit` holds it to: its caps, at the sizes that set their
 * own, the unit's option groups, a choice its models take all alike, the choice it needs the unit to take first, and the
 * armies it is or isn't offered in; and who takes it where that is one of several models, or each model of a unit no
 * model carries the option for. Null for an option with a limit these words can't say faithfully, which is never stated
 * without it.
 */
export function vsOptionStatements(definitions: VsDataDefinitions, unitId: string): Map<string, OptionStatement | null> {
  const unit = definitions.get('unit', unitId)?.data
  const records = definitions.optionsOf(unitId)
  const { model: modelName, wargear: wargearName } = namesIn(definitions)
  const wargearSaid = (ids: readonly string[], last = 'or') => {
    const names = ids.map(wargearName)
    return listed(names, last, names.some((name) => name.includes(' and ')) ? ';' : ',').join('')
  }
  // The most models of a kind the unit can field, at any size.
  const mostOf = (modelId: string) => {
    const model = definitions.get('model', modelId)?.data
    return model ? Math.max(model.max, ...(model.bySize ?? []).map((row) => row.max)) : 0
  }
  // Another option of the unit, named by what it offers, and by its models where the unit's options reach more than one
  // kind; null where two options would read alike.
  const severalCarriers = new Set(records.map(({ data }) => data.carrier)).size > 1
  const references = new Map(
    records.map(({ id, data }) => {
      const replaced = Object.entries(data.replaces ?? {}).map(([piece, count]) =>
        count === 1 ? wargearName(piece) : `${count} × ${wargearName(piece)}`,
      )
      const who = severalCarriers && data.carrier ? ` for ${modelName(data.carrier)}` : ''
      return [
        id,
        `the option${who} to take ${wargearSaid(data.choices)}${replaced.length ? ` in place of ${listed(replaced, 'and').join('')}` : ''}`,
      ]
    }),
  )
  const referenceOf = (id: string) => {
    const reference = references.get(id)
    return [...references.values()].filter((other) => other === reference).length === 1 ? reference : null
  }

  /**
   * A group's limit, as the line of its member `self` says it. Said of the choices it counts (each of a whole option's
   * where it names none) where those are counted nowhere else; else of the options it counts, by what they offer. Null
   * where neither says it faithfully: an option that would read as another, or a minimum beside a maximum set by size.
   */
  function groupSaid(group: OptionGroup, self: string): string | null {
    if (group.min && group.bySize?.length) return null
    const members = group.options.flatMap((member) => {
      const option = records.find((record) => record.id === member.option)
      return option
        ? [{ option, choices: member.choices ?? option.data.choices, some: Boolean(member.choices), weight: member.weight ?? 1 }]
        : []
    })
    if (!members.length) return null
    const amount =
      group.min === group.max && !group.bySize?.length
        ? `Exactly ${group.max}`
        : group.min
          ? `At least ${group.min} and at most ${group.max}`
          : `At most ${group.max}`
    const per = perSaid(group.per, group.carrier && modelName(group.carrier))
    const counts = (choice: string, weight: number) =>
      weight === 1 ? wargearName(choice) : `${wargearName(choice)} (each counts as ${weight})`
    // By name only where each choice counts once from each option, at one weight.
    const weights = new Map<string, number>()
    const seen = new Set<string>()
    let named = true
    for (const { option, choices, weight } of members)
      for (const choice of choices) {
        if (seen.has(`${option.id} ${choice}`) || (weights.get(choice) ?? weight) !== weight) named = false
        seen.add(`${option.id} ${choice}`)
        weights.set(choice, weight)
      }
    const sharedElsewhere = records.some(
      ({ id, data }) => !members.some(({ option }) => option.id === id) && data.choices.some((choice) => weights.has(choice)),
    )
    if (named && !sharedElsewhere) {
      const names = [...weights].map(([choice, weight]) => counts(choice, weight))
      const across = new Set(members.map(({ option }) => option.id)).size > 1 ? ', across the unit’s options' : ''
      const comma = names.some((name) => name.includes(' and ')) ? ';' : ','
      return `${amount} ${listed(names, 'or', comma).join('')}${per}${bySizeSaid(group.bySize)}${across}.`
    }
    const ordered = [...members.filter(({ option }) => option.id === self), ...members.filter(({ option }) => option.id !== self)]
    const parts: string[] = []
    for (const { option, choices, some, weight } of ordered) {
      const reference = option.id === self ? 'this option' : referenceOf(option.id)
      if (!reference) return null
      const weighed = weight === 1 ? '' : ` (each counts as ${weight})`
      parts.push(
        some
          ? `${wargearSaid(choices)}${weighed} from ${reference}`
          : `${option.id === self ? 'this option’s choices' : `the choices of ${reference}`}${weighed}`,
      )
    }
    // Each part lists choices of its own, so more than two are set apart by semicolons.
    return `${amount} of ${listed(parts, 'and', parts.length > 2 ? ';' : ',').join('')}${per && `,${per}`}${bySizeSaid(group.bySize)}.`
  }
  const groupsOf = new Map<string, (string | null)[]>()
  for (const group of unit?.optionGroups ?? [])
    for (const id of new Set(group.options.map(({ option }) => option)))
      groupsOf.set(id, [...(groupsOf.get(id) ?? []), groupSaid(group, id)])

  const statementOf = (record: (typeof records)[number]): OptionStatement | null => {
    const { data } = record
    const carrier = data.carrier ? modelName(data.carrier) : undefined
    // Bounds the unit's size sets have no words here.
    if (data.bySize?.length) return null
    // An option without `per` is taken once by the unit: said of one of its models where it fields more than one.
    const once = Boolean(data.carrier && !data.per && mostOf(data.carrier) > 1)
    if (once && data.choose.max !== 1) return null
    const groups = groupsOf.get(record.id) ?? []
    if (groups.includes(null)) return null

    // A uniform option, alone or with the options of other models `uniformOptions` ties it to, takes one choice on every
    // carrier that takes none of its substitutes, or none at all.
    const tied = unit?.uniformOptions?.find((ids) => ids.includes(record.id))
    const alike = tied ? records.filter(({ id }) => tied.includes(id)) : [record]
    const several =
      alike.length > 1 ||
      data.choose.max > 1 ||
      Boolean(data.per && data.per !== 'carrier') ||
      Boolean(data.per === 'carrier' && data.carrier && mostOf(data.carrier) > 1)
    let together = ''
    if ((data.uniform || tied) && several) {
      const sayable = alike.every(
        ({ data: member }) =>
          member.uniform && member.carrier && member.per === 'carrier' && member.choose.max === 1 && !member.bySize?.length,
      )
      if (!sayable) return null
      const substitutes = [...new Set(alike.flatMap(({ data: member }) => member.substitutes ?? []))]
      const kinds = new Set(alike.flatMap(({ data: member }) => member.choices.filter((id) => !member.substitutes?.includes(id))))
      const carriers = listed([...new Set(alike.map(({ data: member }) => modelName(member.carrier!)))], 'and').join('')
      const except = substitutes.length ? ` that takes no ${wargearSaid(substitutes)}` : ''
      together = `Every ${carriers}${except} takes ${kinds.size === 1 ? 'it' : 'the same one'}, or none does.`
    }

    // A requirement is said by the choices it names, and by the option it names them from where the unit could hold one
    // of them another way.
    const elsewhere = (choice: string, option: string) =>
      records.some(({ id, data: other }) => id !== option && other.choices.includes(choice)) ||
      definitions.modelsOf(unitId).some((model) => (model.data.wargear[choice] ?? 0) > 0)
    const needs: string[] = []
    for (const { option, choices } of optionRequirements(data)) {
      const from = choices.some((choice) => elsewhere(choice, option)) ? referenceOf(option) : ''
      if (from === null) return null
      needs.push(`Only for a unit that takes ${wargearSaid(choices)}${from && ` from ${from}`}.`)
    }
    // The army the unit is taken in, by its factions' names: "Only in Black Templars armies.", which no faction's
    // initial vowel turns into "an".
    const armies = (ids: readonly string[]) => listed(ids.map((id) => definitions.get('faction', id)?.name ?? id)).join('')
    for (const gate of requirements(data))
      if ('factions' in gate) needs.push(`Only in ${armies(gate.factions)} armies.`)
      else if ('excludedFactions' in gate) needs.push(`Not in ${armies(gate.excludedFactions)} armies.`)

    const caps = (data.caps ?? []).map(
      (cap) => `At most ${cap.max} ${wargearSaid(cap.choices)}${perSaid(cap.per, carrier)}${bySizeSaid(cap.bySize)}.`,
    )
    // An option of the whole unit scaled by its models is said of the unit.
    const taker = once
      ? `One ${carrier}`
      : data.carrier || !data.per
        ? undefined
        : data.per === 'carrier'
          ? 'Each model'
          : `For every ${data.per.models} models, the unit`
    return { ...(taker ? { taker } : {}), limits: [...caps, ...(groups as string[]), together, ...needs].filter(Boolean) }
  }
  return new Map(records.map((record) => [record.id, statementOf(record)]))
}
