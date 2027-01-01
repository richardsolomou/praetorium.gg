import { countLabel } from './text'
import type { Refusal } from './battle'
import { withoutFactionPrefix } from './name'
import { refuse } from './battlePrimitives'
import { z } from 'zod'
import { matchesKeywordSelector } from './keywords'
import type { TransportCapacity, TransportCondition, TransportKeywordSets, TransportPool } from './vsDataConstruction'

/**
 * `units` counts each passenger unit once whatever its size (Night Scythe), `upTo` caps models of some keywords that still
 * take places (one Rhino in a Stormbird), and `byWounds` seats models of some keywords at one place a Wound (Dreadnoughts
 * in a Mastodon).
 */
type SelectorTerms = (string[] | string)[]
type Selection = { carries: string; selectorTerms?: SelectorTerms }
type Cap = Selection & { capacity: number }
type Pool = Selection & {
  capacity: number
  maxWounds?: number
  units?: true
  upTo?: Cap[]
  byWounds?: Cap[]
}

type EquipmentRecord = { kind: 'model' | 'wargear'; id: string }
type ConditionedPool = Pool & { wargear: string; equipment?: EquipmentRecord }
type FieldedEquipment = { name: string; count: number; model?: string; records?: readonly { id: string; count: number }[] }

/**
 * Each load is one way to fill the transport, every passenger riding in one of its allowances; keyword lists stay as
 * printed for `matchesKeywordSelector`.
 */
type TransportRule = {
  loads: Pool[][]
  /** Refuses a model matching `keywords` with more Wounds than `moreWoundsThan`, unless it matches `except`. */
  excluded: { keywords?: string; selectorTerms?: SelectorTerms; moreWoundsThan?: number; except?: string; exceptTerms?: SelectorTerms }[]
  space: { keywords?: string; selectorTerms?: SelectorTerms; moreWoundsThan?: number; size: number }[]
  /** By VS Data model ID, read before `space`, as a Heavy Weapons Team among Death Korps Grenadiers. */
  modelSpace?: { models: string[]; size: number }[]
}

export type Passenger = {
  name: string
  alive: number
  keywords?: readonly string[]
  wounds?: number
  /** Whose keywords decide whether this passenger may ride, when an ability lets it embark wherever another unit can. */
  ridesAs?: readonly string[]
  /** Set when an ability fixes it, whatever the transport prints. */
  space?: number
  /** How many of each kind still stand, where a battle tells them apart. */
  modelLines?: readonly { models: number; model?: string; wounds?: number }[]
  lines?: readonly { alive: number }[]
  key?: string
  /** The unit a leader rides with, which an allowance in units counts as one with it. */
  attachedTo?: string
}

export type TransportLoad = (Pool & { used: number })[]

/** The facts a transport's rule states before any wargear is chosen: VS Data's (`vsTransport`) or an older log's text read. */
export type PrintedTransport = {
  main: Pool
  instead: Pool | null
  /** The allowances riding beside `instead` in that other load, as an Orion carries a DREADNOUGHT and 6 infantry. */
  insteadWith?: Pool[]
  conditions: ConditionedPool[]
  pools: Pool[]
  alternatives: string[]
  excluded: TransportRule['excluded']
  space: TransportRule['space']
  modelSpace?: TransportRule['modelSpace']
}

const printedText = z.string().max(200)
const selectorTermsSchema = z
  .array(z.union([z.array(printedText).min(1).max(20), printedText]))
  .min(1)
  .max(20)
  .optional()
const capsSchema = z
  .array(
    z.object({
      capacity: z.number().int().positive().max(1_000),
      carries: printedText,
      selectorTerms: selectorTermsSchema,
    }),
  )
  .max(20)
const poolSchema = z.object({
  capacity: z.number().int().positive().max(1_000),
  carries: printedText,
  selectorTerms: selectorTermsSchema,
  maxWounds: z.number().int().positive().max(1_000).optional(),
  units: z.literal(true).optional(),
  upTo: capsSchema.optional(),
  byWounds: capsSchema.optional(),
})
/** Bounded like any other command input. */
export const printedTransportSchema = z.object({
  main: poolSchema,
  instead: poolSchema.nullable(),
  insteadWith: z.array(poolSchema).max(20).optional(),
  conditions: z
    .array(
      poolSchema.extend({ wargear: printedText, equipment: z.object({ kind: z.enum(['model', 'wargear']), id: printedText }).optional() }),
    )
    .max(20),
  pools: z.array(poolSchema).max(20),
  alternatives: z.array(printedText).max(20),
  excluded: z
    .array(
      z.object({
        keywords: printedText.optional(),
        selectorTerms: selectorTermsSchema,
        moreWoundsThan: z.number().int().positive().max(1_000).optional(),
        except: printedText.optional(),
        exceptTerms: selectorTermsSchema,
      }),
    )
    .max(20),
  space: z
    .array(
      z.object({
        keywords: printedText.optional(),
        selectorTerms: selectorTermsSchema,
        moreWoundsThan: z.number().int().nonnegative().max(1_000).optional(),
        size: z.number().int().positive().max(1_000),
      }),
    )
    .max(20),
  modelSpace: z
    .array(z.object({ models: z.array(printedText).max(50), size: z.number().int().positive().max(1_000) }))
    .max(20)
    .optional(),
}) satisfies z.ZodType<PrintedTransport>

/**
 * In the shape a printed rule is read into, so a battle log carries either alike; null for more than two loads, or a
 * replaced pool whose piece `nameOf` can't name.
 */
export function vsTransport(
  capacity: TransportCapacity,
  nameOf: (piece: TransportCondition) => string | undefined = () => undefined,
): PrintedTransport | null {
  const [first, second, ...more] = capacity.loads
  const [main, ...pools] = first ?? []
  const [instead, ...insteadWith] = second ?? []
  const conditions = (capacity.whenEquipped ?? []).map((condition) => ({ condition, wargear: nameOf(condition) }))
  if (!main || more.length || (second && !instead) || conditions.some(({ wargear }) => !wargear)) return null
  // Keep the printed occurrence for a gap so only that alternative uses the saved selector reader.
  const projected = (selectors: string[] | undefined, terms: TransportKeywordSets | undefined) =>
    terms?.map((term, at) => (Array.isArray(term) ? term : (selectors?.[at] ?? '')))
  const caps = (entries: NonNullable<TransportPool['upTo']>) =>
    entries.map((cap) => ({
      capacity: cap.limit,
      carries: cap.selectors.join(', '),
      ...(cap.selectorTerms ? { selectorTerms: projected(cap.selectors, cap.selectorTerms) } : {}),
    }))
  const pool = ({ limit, count, selectors, selectorTerms, maxWounds, upTo, byWounds }: TransportPool): Pool => ({
    capacity: limit,
    carries: selectors.join(', '),
    ...(selectorTerms ? { selectorTerms: projected(selectors, selectorTerms) } : {}),
    ...(maxWounds === undefined ? {} : { maxWounds }),
    ...(count === 'units' ? { units: true as const } : {}),
    ...(upTo?.length ? { upTo: caps(upTo) } : {}),
    ...(byWounds?.length ? { byWounds: caps(byWounds) } : {}),
  })
  return {
    main: pool(main),
    instead: instead ? pool(instead) : null,
    ...(insteadWith.length ? { insteadWith: insteadWith.map(pool) } : {}),
    conditions: conditions.map(({ condition, wargear }) => ({
      ...pool(condition.pool),
      wargear: wargear!,
      equipment: condition.model !== undefined ? { kind: 'model', id: condition.model } : { kind: 'wargear', id: condition.wargear },
    })),
    pools: pools.map(pool),
    alternatives: [],
    excluded: (capacity.excluded ?? []).map(({ selectors, selectorTerms, moreWoundsThan, except, exceptTerms }) => ({
      ...(selectors?.length ? { keywords: selectors.join(', ') } : {}),
      ...(selectorTerms ? { selectorTerms: projected(selectors, selectorTerms) } : {}),
      ...(moreWoundsThan === undefined ? {} : { moreWoundsThan }),
      ...(except?.length ? { except: except.join(', ') } : {}),
      ...(exceptTerms ? { exceptTerms: projected(except, exceptTerms) } : {}),
    })),
    space: (capacity.space ?? []).map(({ selectors, selectorTerms, moreWoundsThan, size }) => ({
      ...(selectors?.length ? { keywords: selectors.join(', ') } : {}),
      ...(selectorTerms ? { selectorTerms: projected(selectors, selectorTerms) } : {}),
      ...(moreWoundsThan === undefined ? {} : { moreWoundsThan }),
      size,
    })),
    ...(capacity.modelSpace?.length ? { modelSpace: capacity.modelSpace.map(({ models, size }) => ({ models: [...models], size })) } : {}),
  }
}

/** Stored conditions from before the freeze carried equipment records. */
function matchesLegacyEquipment(condition: { wargear: string }, piece: FieldedEquipment) {
  return piece.name.toLowerCase() === condition.wargear.replaceAll('*', '').toLowerCase().trim()
}

function matchesEquipment(condition: ConditionedPool, piece: FieldedEquipment) {
  if (piece.count <= 0) return false
  const { equipment } = condition
  if (!equipment) return matchesLegacyEquipment(condition, piece)
  return equipment.kind === 'model'
    ? piece.model === equipment.id
    : piece.records?.some(({ id, count }) => id === equipment.id && count > 0) === true
}

/** For its standing models and fielded wargear, from what its rule was read into. */
export function transportRule(read: PrintedTransport | null | undefined, equipment?: readonly FieldedEquipment[]): TransportRule | null {
  if (!read) return null
  const { main, instead, conditions, pools, alternatives, excluded, space, modelSpace } = read
  if (conditions.length && !equipment) return null
  const selected = conditions
    .filter((condition) => equipment?.some((piece) => matchesEquipment(condition, piece)))
    .map(({ equipment: _record, ...pool }) => pool)
  if (selected.length > 1) return null
  const first = selected[0] ?? main
  const loads = [
    [{ ...first, carries: [first.carries, ...alternatives].join(' or ') }, ...pools],
    ...(instead ? [[instead, ...(read.insteadWith ?? [])]] : []),
  ]
  return loads.flat().every((pool) => Number.isSafeInteger(pool.capacity) && pool.capacity > 0)
    ? { loads, excluded, space, ...(modelSpace ? { modelSpace } : {}) }
    : null
}

/** Keywords as a rule prints them: "Necron Warrior models" are units with the Necron Warriors keyword. */
function legacyTransportKeywords(keywords: readonly string[]) {
  return keywords.flatMap((keyword) => {
    const name = withoutFactionPrefix(keyword)
    return name.endsWith('s') ? [name, name.slice(0, -1)] : [name, `${name}s`]
  })
}

const canonicalKeyword = (keyword: string) => withoutFactionPrefix(keyword).toUpperCase()

function passengerSelector(keywords: readonly string[]) {
  let exact: Set<string> | undefined
  let legacy: string[] | undefined
  const printed = (selector: string) => matchesKeywordSelector(selector, (legacy ??= legacyTransportKeywords(keywords)))
  return (selector: string, terms?: SelectorTerms) =>
    terms
      ? terms.some((term) =>
          typeof term === 'string'
            ? printed(term)
            : term.every((keyword) => (exact ??= new Set(keywords.map(canonicalKeyword))).has(canonicalKeyword(keyword))),
        )
      : printed(selector)
}

export const countedIn = (pool: Pool) => (pool.units ? 'units' : 'models')
const capsOf = (pool: Pool) => [...(pool.upTo ?? []), ...(pool.byWounds ?? [])]
// As a second Rhino fills a Sokar-pattern Stormbird whatever places are left.
const capsNamed = (pool: Pool) => {
  const caps = capsOf(pool)
  return caps.length ? ` (up to ${caps.map((cap) => `${cap.capacity} ${cap.carries}`).join(', ')})` : ''
}
const capacityOf = (pool: Pool) => (pool.units ? countLabel(pool.capacity, 'unit') : `${pool.capacity} models${capsNamed(pool)}`)
const described = (load: readonly Pool[]) =>
  load
    .map((pool) => `${pool.capacity} ${pool.carries}${pool.maxWounds ? ` (up to ${pool.maxWounds} Wounds)` : ''}${capsNamed(pool)}`)
    .join(' and ')

/** `caps` are which of the pool's `capsOf` it counts against. */
type Seat = { pool: number; places: number; caps: number[] }

/** One kind where the battle does not tell the models apart. */
const standingModels = ({ alive, wounds, modelLines, lines }: Passenger): { alive: number; model?: string; wounds?: number }[] =>
  modelLines?.map((line, at) => ({ alive: lines?.[at]?.alive ?? line.models, model: line.model, wounds: line.wounds ?? wounds })) ?? [
    { alive, wounds },
  ]

/**
 * Refuses when they cannot all ride together; a passenger frozen without keywords, from before battles recorded them,
 * counts one space per model in the first allowance.
 */
export function transportLoad(rule: TransportRule, passengers: readonly Passenger[]): TransportLoad | Refusal {
  const needs: { units: number; alive: number; seats: Seat[] }[][] = rule.loads.map(() => [])
  for (const passenger of passengers) {
    const { alive } = passenger
    if (alive <= 0) continue
    const units = passengers.some((other) => other.key !== undefined && other.key === passenger.attachedTo) ? 0 : 1
    if (!passenger.keywords) {
      for (const load of needs) load.push({ units, alive, seats: [{ pool: 0, places: alive, caps: [] }] })
      continue
    }
    const matches = passengerSelector(passenger.keywords)
    const admits = passenger.ridesAs ? passengerSelector(passenger.ridesAs) : matches
    const { wounds } = passenger
    const unmeasured = () =>
      refuse('transport-capacity-unknown', `${passenger.name} has no single Wounds characteristic for this transport to measure`)
    const refused = rule.excluded.filter(
      (exclusion) =>
        (exclusion.keywords === undefined || admits(exclusion.keywords, exclusion.selectorTerms)) &&
        !(exclusion.except && admits(exclusion.except, exclusion.exceptTerms)),
    )
    if (wounds === undefined && refused.some((exclusion) => exclusion.moreWoundsThan !== undefined)) return unmeasured()
    if (refused.some((exclusion) => exclusion.moreWoundsThan === undefined || wounds! > exclusion.moreWoundsThan))
      return refuse('transport-ineligible', `this transport cannot carry ${passenger.name}`)

    const models = standingModels(passenger)
    const placesOf = (size: (kind: (typeof models)[number]) => number) =>
      passenger.space === undefined ? models.reduce((total, kind) => total + kind.alive * size(kind), 0) : alive * passenger.space
    // A model an allowance seats by its Wounds rides a load only that way, whatever else the load would make of it.
    const seatedByWounds = rule.loads.map((load) =>
      load.some((pool) => pool.byWounds?.some((entry) => admits(entry.carries, entry.selectorTerms))),
    )
    if (passenger.space === undefined && seatedByWounds.some(Boolean) && models.some((kind) => kind.alive > 0 && !kind.wounds))
      return unmeasured()
    const sizeByName = (model: string | undefined) =>
      model === undefined ? undefined : rule.modelSpace?.find((entry) => entry.models.includes(model))?.size
    const space = rule.space.filter((entry) => !entry.keywords || matches(entry.keywords, entry.selectorTerms))
    if (
      passenger.space === undefined &&
      wounds === undefined &&
      seatedByWounds.some((seated) => !seated) &&
      space.some((entry) => entry.moreWoundsThan !== undefined) &&
      models.some((kind) => kind.alive > 0 && sizeByName(kind.model) === undefined)
    )
      return unmeasured()
    const size = space.find((entry) => entry.moreWoundsThan === undefined || wounds! > entry.moreWoundsThan)?.size ?? 1
    const seats = rule.loads.map((load, at) =>
      load.flatMap((pool, index): Seat[] => {
        if (pool.maxWounds !== undefined && (wounds === undefined || wounds > pool.maxWounds)) return []
        const upTo = pool.upTo ?? []
        const caps = upTo.flatMap((cap, which) => (admits(cap.carries, cap.selectorTerms) ? [which] : []))
        if (seatedByWounds[at])
          return (pool.byWounds ?? []).flatMap((entry, which) =>
            admits(entry.carries, entry.selectorTerms)
              ? [{ pool: index, places: placesOf((kind) => kind.wounds!), caps: [...caps, upTo.length + which] }]
              : [],
          )
        return admits(pool.carries, pool.selectorTerms)
          ? [{ pool: index, places: placesOf((kind) => sizeByName(kind.model) ?? size), caps }]
          : []
      }),
    )
    if (seats.every((ways) => !ways.length)) return refuse('transport-ineligible', `this transport cannot carry ${passenger.name}`)
    seats.forEach((ways, at) => needs[at]!.push({ units, alive, seats: ways }))
  }
  for (const [at, load] of rule.loads.entries()) {
    const used = load.map(() => 0)
    const caps = load.map(capsOf)
    const capsUsed = caps.map((pool) => pool.map(() => 0))
    const loadNeeds = needs[at]!
    // Few units fit in one transport, so trying every allowance for each is cheap.
    const fits = (next: number): boolean =>
      next === loadNeeds.length ||
      loadNeeds[next]!.seats.some(({ pool, places, caps: counted }) => {
        const { units, alive } = loadNeeds[next]!
        const need = load[pool]!.units ? units : places
        if (used[pool]! + need > load[pool]!.capacity) return false
        if (counted.some((cap) => capsUsed[pool]![cap]! + alive > caps[pool]![cap]!.capacity)) return false
        const take = (sign: 1 | -1) => {
          used[pool]! += sign * need
          for (const cap of counted) capsUsed[pool]![cap]! += sign * alive
        }
        take(1)
        if (fits(next + 1)) return true
        take(-1)
        return false
      })
    if (fits(0)) return load.map((pool, index) => ({ ...pool, used: used[index]! }))
  }
  return refuse(
    'transport-full',
    rule.loads.length === 1 && rule.loads[0]!.length === 1
      ? `this transport can carry at most ${capacityOf(rule.loads[0]![0]!)}`
      : `this transport can carry at most ${rule.loads.map(described).join(', or ')} models`,
  )
}
