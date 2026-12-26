import type { RuleSummaryBlock, RuleSummaryInline } from '../contracts/rules'
import { countLabel } from '../core/text'
import type { VsDataUnit } from './vsData'

export type Line = RuleSummaryInline[]
type Run = string | RuleSummaryInline

/** Adjacent plain runs join, so a line reads the same however it was put together. */
export const line = (...runs: readonly (Run | readonly Run[])[]): Line =>
  runs.flat().reduce<Line>((joined, run) => {
    const next = typeof run === 'string' ? { text: run } : run
    const last = joined.at(-1)
    if (!next.text) return joined
    if (last && !last.bold && !next.bold && !last.link && !next.link && !last.ability && !next.ability) last.text += next.text
    else joined.push({ ...next })
    return joined
  }, [])
export const bold = (text: string): RuleSummaryInline => ({ text, bold: true })

const range = (min: number, max: number) => (min === max ? `${min}` : `${min}–${max}`)
/** As VS Data writes it: "5–10 × Immortal", "3 × Hunting Wolf". */
export const modelLine = (name: string, min: number, max = min) => `${range(min, max)} × ${name.replace(/[.,;:]+$/, '')}`
export const listed = <T>(items: readonly T[], last = 'or', comma = ','): (T | string)[] =>
  items.flatMap((item, at) => [
    ...(at === 0 ? [] : [at < items.length - 1 ? `${comma} ` : comma === ',' ? ` ${last} ` : `${comma} ${last} `]),
    item,
  ])
/** "5–7", "10". */
export function numberRuns(numbers: readonly number[], shortest = 2) {
  const sorted = [...new Set(numbers)].toSorted((left, right) => left - right)
  const runs: string[] = []
  for (let start = 0; start < sorted.length;) {
    let end = start
    while (sorted[end + 1] === sorted[end]! + 1) end++
    runs.push(...(end - start + 1 >= shortest ? [`${sorted[start]}–${sorted[end]}`] : sorted.slice(start, end + 1).map(String)))
    start = end + 1
  }
  return runs
}
export const counted = (items: readonly (readonly [string, number])[]) =>
  items.map(([name, count]) => (count === 1 ? name : `${count} × ${name}`))

/**
 * Names stay as VS Data writes them, since no rule spells every plural, and the sizes follow only
 * where the lines do not add up to them, as for an optional model in another's place, or where some
 * sizes between are missing, as Boyz take 10 or 20.
 */
export function unitComposition(
  unit: Pick<VsDataUnit, 'sizes' | 'defaultModels'> & { models: readonly Pick<VsDataUnit['models'][number], 'name' | 'min' | 'max'>[] },
): Line[] {
  // VS Data gives like models one record each where their wargear differs, as a Command Squad's
  // veterans; a datasheet counts them on one line.
  const counts = new Map<string, { min: number; max: number }>()
  for (const { name, min, max } of unit.models) {
    const held = counts.get(name)
    counts.set(name, { min: (held?.min ?? 0) + min, max: (held?.max ?? 0) + max })
  }
  const lines = [...counts].map(([name, { min, max }]) => line(modelLine(name, min, max)))
  if (!unit.sizes.length) return lines
  const { size, fewest, most, gaps } = unitSize(unit)
  const low = unit.models.reduce((total, model) => total + model.min, 0)
  const high = unit.models.reduce((total, model) => total + model.max, 0)
  const sized = low === fewest && high === most && !gaps ? lines : [...lines, line(`${size} models in all`)]
  return unit.defaultModels ? [...sized, line('It starts as ', listed(counted(unit.defaultModels), 'and'), '.')] : sized
}

/** "5–10", "10 or 20": its sizes, else its model lines' fewest and most together. */
export function unitSize(unit: Pick<VsDataUnit, 'sizes'> & { models: readonly Pick<VsDataUnit['models'][number], 'min' | 'max'>[] }) {
  const sizes = unit.sizes.length
    ? [...new Set(unit.sizes)].toSorted((left, right) => left - right)
    : [unit.models.reduce((total, model) => total + model.min, 0), unit.models.reduce((total, model) => total + model.max, 0)]
  const [fewest, most] = [sizes[0]!, sizes.at(-1)!]
  // A unit fielded at 10 or 20 models only says so, or its lines would read as allowing any size
  // between.
  const gaps = unit.sizes.length > 0 && new Set(sizes).size !== most - fewest + 1
  return { size: gaps ? listed(sizes.map(String)).join('') : range(fewest, most), fewest, most, gaps }
}

/** Agents, the reference index and the canonical catalogue print these. */
export const compositionLines = (unit: Parameters<typeof unitComposition>[0]) =>
  unitComposition(unit).map((runs) => runs.map((run) => run.text).join(''))

/**
 * Counts how many models start with each choice where they differ, as one of a Servitor
 * Battleclade's two Gun Servitors starts with a heavy bolter.
 */
export function unitLoadout(unit: {
  models: readonly Pick<VsDataUnit['models'][number], 'name' | 'wargear'>[]
  options: readonly Pick<VsDataUnit['options'][number], 'carrier' | 'defaults'>[]
}): Line[] {
  const defaults = (carrier: string | undefined) =>
    unit.options.flatMap((option) =>
      option.carrier === carrier && option.defaults?.length
        ? [
            line(
              `Of the ${carrier ?? 'unit'}${carrier ? ' models' : '’s models'}, `,
              listed(
                option.defaults.map(
                  ([choice, count], at) => `${count} ${at ? 'with' : count === 1 ? 'starts with' : 'start with'} ${choice}`,
                ),
                'and',
                option.defaults.some(([choice]) => choice.includes(' and ')) ? ';' : ',',
              ),
              '.',
            ),
          ]
        : [],
    )
  return [
    ...unit.models.flatMap((model) => [
      ...(model.wargear.length ? [line(`${model.name}: `, listed(counted(model.wargear), 'and'), '.')] : []),
      ...defaults(model.name),
    ]),
    ...defaults(undefined),
  ]
}

type CarriedPool = {
  count: string
  limit: number
  selectors: readonly string[]
  maxWounds?: number
  upTo?: readonly { limit: number; selectors: readonly string[] }[]
  byWounds?: readonly { limit: number; selectors: readonly string[] }[]
}

/** Takes a served unit's capacity (`VsDataUnit.transport`) or its `transport-profile` record's. */
export function transportLines(
  transport: {
    loads?: readonly (readonly CarriedPool[])[]
    whenEquipped?: readonly ({ wargear?: string; model?: string } & { pool: CarriedPool })[]
    excluded?: readonly { selectors?: readonly string[]; moreWoundsThan?: number; except?: readonly string[] }[]
    space?: readonly { selectors?: readonly string[]; moreWoundsThan?: number; size: number }[]
    /** By ID, as `nameOf` names them, or by the name a served unit gives them. */
    modelSpace?: readonly { models: readonly string[]; size: number }[]
  },
  nameOf: (piece: { wargear?: string; model?: string }) => string | undefined = () => undefined,
): Line[] {
  const selectors = (names: readonly string[]) => listed(names.map(bold))
  const moreWounds = (wounds: number | undefined) =>
    wounds === undefined ? '' : ` with more than ${wounds} Wound${wounds === 1 ? '' : 's'}`
  const carried = (pool: CarriedPool) => {
    const each = pool.count === 'models' ? 'model' : 'unit'
    return line(
      `${pool.limit} `,
      selectors(pool.selectors),
      ` ${pool.limit === 1 ? each : `${each}s`}`,
      pool.maxWounds === undefined ? '' : ` with no more than ${pool.maxWounds} Wound${pool.maxWounds === 1 ? '' : 's'}`,
      ...(pool.upTo ?? []).flatMap((cap, at) => [
        at === 0 ? ' (up to ' : ', up to ',
        `${cap.limit} `,
        selectors(cap.selectors),
        ` model${cap.limit === 1 ? '' : 's'}`,
      ]),
      pool.upTo?.length ? ')' : '',
      ...(pool.byWounds ?? []).flatMap((entry) => [
        ` (including up to ${entry.limit} `,
        selectors(entry.selectors),
        entry.limit === 1 ? ' model, ' : ' models, each ',
        'taking the space of as many models as its Wounds)',
      ]),
    )
  }
  const ways = [...(transport.loads ?? []), ...(transport.whenEquipped ?? []).map(({ pool }) => [pool])]
  // Places a release still gives such models in `space` are for a reader older than `byWounds`, and
  // would contradict it.
  const byWounds = (keyword: string) =>
    ways.length > 0 && ways.every((load) => load.some((pool) => pool.byWounds?.some((entry) => entry.selectors.includes(keyword))))
  const loads = (transport.loads ?? []).map((load) => line(...listed(load.map(carried), 'and')))
  const first = transport.loads?.[0]?.[0]
  return [
    ...(loads.length ? [line('Carries ', ...listed(loads), '.')] : []),
    ...(first
      ? (transport.whenEquipped ?? []).map((condition) =>
          line(`With ${nameOf(condition) ?? 'some wargear'}, it carries `, carried(condition.pool), ' in place of ', carried(first), '.'),
        )
      : []),
    ...(transport.excluded ?? []).map(({ selectors: named, moreWoundsThan, except }) =>
      line(
        'Cannot carry ',
        ...(named?.length ? [...selectors(named), ' models'] : ['models']),
        moreWounds(moreWoundsThan),
        ...(except?.length ? [', except ', ...selectors(except), ' models'] : []),
        '.',
      ),
    ),
    ...(transport.space ?? [])
      .filter(({ selectors: named }) => !named?.length || !named.every(byWounds))
      .map((space) =>
        line(
          space.selectors?.length ? [...selectors(space.selectors), ' models'] : 'Each model',
          moreWounds(space.moreWoundsThan),
          space.selectors?.length ? ' take' : ' takes',
          ` the space of ${space.size} models.`,
        ),
      ),
    ...(transport.modelSpace ?? []).flatMap(({ models, size }) => {
      const names = models.flatMap((model) => nameOf({ model }) ?? [])
      return names.length
        ? [line('Models named ', ...listed(names), ` take the space of ${countLabel(size, 'model')}, whatever their keywords.`)]
        : []
    }),
  ]
}

const optionTakers = (option: VsDataUnit['options'][number]) =>
  option.carrier ? (option.perModels ? `For every ${option.perModels} models, 1 ${option.carrier}` : `Each ${option.carrier}`) : 'The unit'

/**
 * Each limit is worded as the option's statement words it (`vsOptionStatements`) where the served
 * option carries one, else by its caps.
 */
export const unitOption = (option: VsDataUnit['options'][number], shared?: readonly string[]): RuleSummaryBlock[] =>
  optionTakenBy(option, undefined, shared)

/** Shared limits are said below the options, once for the unit. */
function sharesSaid(shares: readonly number[] | undefined, shared: readonly string[] | undefined) {
  if (!shares?.length || !shared?.length) return []
  if (shared.length === 1) return [line('Counts towards the shared limit below.')]
  // A unit can share a limit on each of a dozen weapons: "shared limits 2–17".
  const several = shares.length > 1 ? 's' : ''
  return [
    line(
      `Counts towards shared limit${several} `,
      ...listed(
        numberRuns(
          shares.map((at) => at + 1),
          3,
        ),
        'and',
      ),
      ' below.',
    ),
  ]
}

/** Numbered where there are several. */
export const sharedLimitLines = (shared: readonly string[] = []) =>
  shared.map((limit, at) => `Shared limit${shared.length > 1 ? ` ${at + 1}` : ''}: ${limit}`)

/**
 * For a surface showing one option at a time, as the builder's wargear rows, where a pointer to the
 * unit's list would point to nothing; a release compacted before `statedOption` gets them after its
 * own limits.
 */
export const optionsWithSharedLimits = (unit: Pick<VsDataUnit, 'options' | 'sharedLimits'>) =>
  unit.options.map(({ shares, ...option }) => {
    const missing = (shares ?? []).flatMap((at) => unit.sharedLimits?.[at] ?? []).filter((limit) => !option.limits?.includes(limit))
    return missing.length ? { ...option, limits: [...(option.limits ?? []), ...missing] } : option
  })

/** Said of `who`, where the option reaches fewer models than its carrier names. */
export function optionTakenBy(
  option: VsDataUnit['options'][number],
  who = option.taker ?? optionTakers(option),
  shared?: readonly string[],
): RuleSummaryBlock[] {
  // Semicolons keep a choice of several pieces, as "Holy fire and Plasma gun", from reading as
  // separate choices.
  const comma = option.choices.some((choice) => choice.includes(' and ')) ? ';' : ','
  const how =
    option.choose.max > 1
      ? [`up to ${option.choose.max} of `, ...listed(option.choices, 'and', comma)]
      : listed(option.choices, 'or', comma)
  const routes = (option.via ?? []).flatMap((via) => [
    ', or of a ',
    ...listed(via.choices),
    ' it takes in place of ',
    ...listed(counted(via.replaces), 'and'),
  ])
  const instead = option.replaces?.length ? [' in place of ', ...listed(counted(option.replaces), 'and'), ...routes] : []
  // A release says each shared limit in full on its options too, for clients older than
  // `sharedLimits`, so given `shared` the option points to it instead.
  const repeated = new Set(shared && option.shares?.map((at) => shared[at]))
  const limits =
    (option.limits && [
      ...option.limits.filter((limit) => !repeated.has(limit)).map((limit) => line(limit)),
      ...sharesSaid(option.shares, shared),
    ]) ??
    (option.caps ?? []).map((cap) =>
      line(
        `At most ${cap.max} `,
        ...listed(cap.choices),
        `${cap.perModels ? ` for every ${cap.perModels} models` : ''}${cap.shared ? ', across the unit’s options' : ''}.`,
      ),
    )
  return [
    { paragraph: line(`${who} ${option.choose.min ? 'takes' : 'can take'} `, how, instead, '.') },
    ...(limits.length ? [{ list: 'unordered' as const, items: limits }] : []),
  ]
}

/** Agents, the reference index and the canonical catalogue print these. */
export const loadoutLines = (unit: Parameters<typeof unitLoadout>[0]) =>
  unitLoadout(unit).map((runs) => runs.map((run) => run.text).join(''))
