import type { RuleSummaryBlock } from '../contracts/rules'
import { cachedIn } from '../core/collections'
import type { OptionGroup, Per, VsDataDefinitions } from '../core/vsDataConstruction'
import { optionRequirements, requirements } from '../core/vsDataRoster'
import { servedOptions } from './vsDataServedOptions'
import { listed, numberRuns, optionTakenBy, sharedLimitLines } from './vsDataUnitLines'

type SizeMaximum = { size: number; max: number }

/** "5–7", "5, 10 or 20". */
const sizesSaid = (sizes: readonly number[]) => listed(numberRuns(sizes)).join('')

/** A maximum the unit's size sets in place of the usual one, as "(1 in a unit of 5–7 models)". */
function bySizeSaid(rows: readonly SizeMaximum[] | undefined) {
  if (!rows?.length) return ''
  const sizesByMax = new Map<number, number[]>()
  for (const { size, max } of rows) sizesByMax.set(max, [...(sizesByMax.get(max) ?? []), size])
  return ` (${[...sizesByMax].map(([max, sizes]) => `${max} in a unit of ${sizesSaid(sizes)} models`).join('; ')})`
}

/** As the checker scales it (`vsDataRoster` `blocks`): per carrier, per so many models, or once. */
const perSaid = (per: Per | undefined, carrier: string | undefined) =>
  !per ? '' : per === 'carrier' ? ` for each ${carrier ?? 'model'}` : ` for every ${per.models} models`

/**
 * `limits` leaves out shared ones, which `shares` counts by place; `prerequisites` are those naming
 * what the unit must take first, for a surface that shows them apart; `inPlace` says every limit in
 * full, as releases served them before `sharedLimits`.
 */
export type OptionStatement = { taker?: string; limits: string[]; shares?: number[]; inPlace?: string[]; prerequisites?: string[] }

/**
 * `shared` is said once for the unit rather than on each option, as a Canoness's one choice among
 * all her weapons.
 */
export type UnitOptionStatements = { options: Map<string, OptionStatement | null>; shared: string[] }

const namesIn = (definitions: VsDataDefinitions) => ({
  model: (id: string) => definitions.get('model', id)?.name ?? id,
  wargear: (id: string) => definitions.get('wargear', id)?.name ?? id,
})

/**
 * Agents and the canonical catalogue print these; an option with a limit these words can't say
 * faithfully is left out, never stated without it.
 */
export function vsOptionLines(definitions: VsDataDefinitions, unitId: string): string[] {
  const records = definitions.optionsOf(unitId)
  const { options: statements, shared } = vsOptionStatements(definitions, unitId)
  const served = servedOptions(records, undefined, namesIn(definitions))
  const lines = records.flatMap(({ id }, at) => {
    const statement = statements.get(id)
    return statement ? [plainText(optionTakenBy({ ...served[at]!, caps: undefined, ...statedOption(statement) }, undefined, shared))] : []
  })
  return [...lines, ...sharedLimitLines(shared)]
}

/**
 * With `served`, `limits` still say each shared one in full, since a client built before
 * `sharedLimits` shows only `limits`, and old bundles live on in the app's WebView and in open
 * tabs; `optionTakenBy` says those once instead.
 */
export const statedOption = ({ taker, limits, shares, inPlace }: OptionStatement, served = false) => ({
  ...(taker ? { taker } : {}),
  ...(limits.length || shares?.length ? { limits: served && inPlace ? inPlace : limits } : {}),
  ...(shares?.length ? { shares } : {}),
})

const plainText = (blocks: readonly RuleSummaryBlock[]) =>
  blocks
    .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
    .map((runs) => runs.map((run) => run.text).join(''))
    .join(' ')

/**
 * Words every limit `checkVsUnit` holds an option to; null for an option with a limit these words
 * can't say faithfully, which is never stated without it.
 */
export const vsOptionStatements = (definitions: VsDataDefinitions, unitId: string): UnitOptionStatements =>
  cachedIn(unitStatements, definitions, unitId, () => optionStatementsOf(definitions, unitId))
const unitStatements = new WeakMap<VsDataDefinitions, Map<string, UnitOptionStatements>>()

function optionStatementsOf(definitions: VsDataDefinitions, unitId: string): UnitOptionStatements {
  const unit = definitions.get('unit', unitId)?.data
  const records = definitions.optionsOf(unitId)
  const { model: modelName, wargear: wargearName } = namesIn(definitions)
  const wargearSaid = (ids: readonly string[], last = 'or') => {
    const names = ids.map(wargearName)
    return listed(names, last, names.some((name) => name.includes(' and ')) ? ';' : ',').join('')
  }
  // At any size of the unit.
  const mostOf = (modelId: string) => {
    const model = definitions.get('model', modelId)?.data
    return model ? Math.max(model.max, ...(model.bySize ?? []).map((row) => row.max)) : 0
  }
  // Named by its models too where the unit's options reach more than one kind; null where two
  // options would read alike.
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
   * Said by the choices it counts where they are counted nowhere else, else by what its options
   * offer; null where neither is faithful, as an option that would read as another or a minimum
   * beside a maximum set by size.
   */
  function groupSaid(group: OptionGroup, self: string): string | { shared: string } | null {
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
      const comma = names.some((name) => name.includes(' and ')) ? ';' : ','
      const said = `${amount} ${listed(names, 'or', comma).join('')}${per}${bySizeSaid(group.bySize)}`
      return new Set(members.map(({ option }) => option.id)).size > 1 ? { shared: `${said}, across the unit’s options.` } : `${said}.`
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
  // A string is an option's own line, a number a shared one's place among `sharedLines`, and null
  // one unsaid.
  const sharedLines: string[] = []
  const groupsOf = new Map<string, (string | number | null)[]>()
  for (const group of unit?.optionGroups ?? []) {
    let at: number | undefined
    for (const id of new Set(group.options.map(({ option }) => option))) {
      const said = groupSaid(group, id)
      const limit = typeof said === 'object' && said ? (at ??= sharedLines.push(said.shared) - 1) : said
      groupsOf.set(id, [...(groupsOf.get(id) ?? []), limit])
    }
  }

  const statementOf = (record: (typeof records)[number]): OptionStatement | null => {
    const { data } = record
    const carrier = data.carrier ? modelName(data.carrier) : undefined
    // Bounds the unit's size sets have no words here.
    if (data.bySize?.length) return null
    // An option without `per` is taken once by the unit: said of one of its models where it fields
    // more than one.
    const once = Boolean(data.carrier && !data.per && mostOf(data.carrier) > 1)
    if (once && data.choose.max !== 1) return null
    const groups = groupsOf.get(record.id) ?? []
    if (groups.includes(null)) return null

    // A uniform option, alone or with the options of other models `uniformOptions` ties it to,
    // takes one choice on every carrier that takes none of its substitutes, or none at all.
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

    // A requirement also names its option where the unit could hold one of its choices another way.
    const elsewhere = (choice: string, option: string) =>
      records.some(({ id, data: other }) => id !== option && other.choices.includes(choice)) ||
      definitions.modelsOf(unitId).some((model) => (model.data.wargear[choice] ?? 0) > 0)
    const prerequisites: string[] = []
    for (const { option, choices } of optionRequirements(data)) {
      const from = choices.some((choice) => elsewhere(choice, option)) ? referenceOf(option) : ''
      if (from === null) return null
      prerequisites.push(`Only for a unit that takes ${wargearSaid(choices)}${from && ` from ${from}`}.`)
    }
    const needs: string[] = []
    // "Only in Black Templars armies.", which no faction's initial vowel turns into "an".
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
    const own = groups.filter((limit) => typeof limit === 'string')
    const shares = groups.filter((limit) => typeof limit === 'number')
    const inPlace = groups.map((limit) => (typeof limit === 'number' ? sharedLines[limit]! : limit!))
    return {
      ...(taker ? { taker } : {}),
      limits: [...caps, ...own, together, ...prerequisites, ...needs].filter(Boolean),
      ...(shares.length ? { shares, inPlace: [...caps, ...inPlace, together, ...prerequisites, ...needs].filter(Boolean) } : {}),
      ...(prerequisites.length ? { prerequisites } : {}),
    }
  }
  const statements = new Map(records.map((record) => [record.id, statementOf(record)]))
  // A shared limit is said where an option stated points to it, numbered in the order the unit's
  // groups list them.
  const pointed = [...new Set([...statements.values()].flatMap((statement) => statement?.shares ?? []))].toSorted(
    (left, right) => left - right,
  )
  for (const statement of statements.values()) if (statement?.shares) statement.shares = statement.shares.map((at) => pointed.indexOf(at))
  return { options: statements, shared: pointed.map((at) => sharedLines[at]!) }
}
