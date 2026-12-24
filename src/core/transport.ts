import { countLabel } from './text'
import type { Refusal } from './battle'
import { withoutFactionPrefix } from './name'
import { refuse } from './battlePrimitives'
import { z } from 'zod'
import { matchesKeywordSelector } from './keywords'
import type { TransportCapacity, TransportCondition, TransportPool } from './vsDataConstruction'

/**
 * One allowance a transport prints: how many models it holds, of which keywords, and up to what Wounds. `units`
 * marks an allowance printed in units, such as a Night Scythe's, which counts each passenger unit once whatever its size.
 * `upTo` caps how many models of some keywords ride in it, each still taking its places, as a Sokar-pattern Stormbird's
 * 55 places hold at most one Rhino. `byWounds` seats models of some keywords in it too, whatever `carries` says of them,
 * each taking as many of its places as its Wounds, as a Mastodon's 45 places hold up to two Dreadnoughts.
 */
type Pool = {
  capacity: number
  carries: string
  maxWounds?: number
  units?: true
  upTo?: { capacity: number; carries: string }[]
  byWounds?: { capacity: number; carries: string }[]
}

/**
 * A printed transport rule read into what the embark checks need.
 *
 * Each load is one way the transport can be filled, and every passenger rides in one
 * of its allowances; most transports print a single load. Keyword lists are kept as
 * the printed selector, so `matchesKeywordSelector` decides what "Adeptus Astartes
 * Infantry" or "Gravis/Terminator" covers.
 */
type TransportRule = {
  loads: Pool[][]
  /** Refuses a model matching `keywords` (if any) with more Wounds than `moreWoundsThan` (if any), unless it matches `except`. */
  excluded: { keywords?: string; moreWoundsThan?: number; except?: string }[]
  space: { keywords?: string; moreWoundsThan?: number; size: number }[]
  /** The places of models named by VS Data ID, read before `space`, as a Heavy Weapons Team among Death Korps Grenadiers. */
  modelSpace?: { models: string[]; size: number }[]
}

export type Passenger = {
  name: string
  alive: number
  keywords?: readonly string[]
  wounds?: number
  /** Whose keywords decide whether this passenger may ride, when an ability lets it embark wherever another unit can. */
  ridesAs?: readonly string[]
  /** The space each model takes when an ability fixes it, whatever the transport prints. */
  space?: number
  /** Its models by kind, and how many of each still stand, where a battle tells them apart. */
  modelLines?: readonly { models: number; model?: string; wounds?: number }[]
  lines?: readonly { alive: number }[]
  key?: string
  /** A leader riding with the unit it joins, which an allowance in units counts as that one unit. */
  attachedTo?: string
}

export type TransportLoad = (Pool & { used: number })[]

const PHRASE = String.raw`((?:(?!\bmodels?\b)[^,()])+?)`
const CAPACITY = new RegExp(
  String.raw`^This model has a transport capacity of (\d+) ${PHRASE} models?` +
    String.raw`(?: \(excluding ([^()]+?) models?\))?` +
    String.raw`(?: and (\d+) ${PHRASE} models?)?` +
    String.raw`(?:, or (\d+) ${PHRASE} models? with a Wounds characteristic of (\d+) or less)?\.$`,
  'i',
)
const UNIT_CAPACITY = /^This model has a transport capacity of (\d+) ((?:(?!\b(?:models?|units?)\b)[^,()])+?) units?\.$/i
const FROM_UNITS = /^This model has a transport capacity of (\d+) models from the following units: ([^.]+)\.?$/i
const CONDITIONAL = new RegExp(
  String.raw`^If this model is equipped with (?:a |an |the )?([^,]+), it has a transport capacity of (\d+) ${PHRASE} models?(?: instead)?\.$`,
  'i',
)
const EXTRA = new RegExp(String.raw`^And (\d+) ${PHRASE} models?\.$`, 'i')
const ALTERNATIVE = new RegExp(String.raw`^Or ${PHRASE} models?\.$`, 'i')
const SPACE =
  /^Each (?:([^.]+?) )?models? (?:with a Wounds characteristic of more than (\d+) )?takes? (?:up )?the space of (\d+) models\.$/i
const CANNOT = /^It cannot transport (.+)\.$/i
const CANNOT_FLY = /^This model cannot transport models that can FLY\.$/i
const EXCLUDED_PIECE = /^(?:the )?(.+?)(?: models?)?(?: \(excluding ([^()]+?) models?\))?$/i
// Sentences about splitting a unit before it embarks say nothing about what fits.
const SETUP = /\bsplit|Declare Battle Formations|One of these units must start/i
// A keyword list that names a condition rather than keywords cannot be checked by keyword.
const UNCHECKABLE = /\b(?:models?|with|that|characteristic)\b/i

const list = (printed: string) => printed.replaceAll('/', ', ')

/**
 * A printed transport rule read sentence by sentence, before any wargear is chosen: the
 * facts a datasheet's text states, kept so the rule can be judged without the text.
 */
export type PrintedTransport = {
  main: Pool
  instead: Pool | null
  /** The allowances riding beside `instead` in that other load, as an Orion carries a DREADNOUGHT and 6 infantry. */
  insteadWith?: Pool[]
  conditions: (Pool & { wargear: string })[]
  pools: Pool[]
  alternatives: string[]
  excluded: TransportRule['excluded']
  space: TransportRule['space']
  modelSpace?: TransportRule['modelSpace']
}

const printedText = z.string().max(200)
const capsSchema = z.array(z.object({ capacity: z.number().int().positive().max(1_000), carries: printedText })).max(20)
const poolSchema = z.object({
  capacity: z.number().int().positive().max(1_000),
  carries: printedText,
  maxWounds: z.number().int().positive().max(1_000).optional(),
  units: z.literal(true).optional(),
  upTo: capsSchema.optional(),
  byWounds: capsSchema.optional(),
})
/** What a battle log may carry of a transport rule, bounded like any other command input. */
export const printedTransportSchema = z.object({
  main: poolSchema,
  instead: poolSchema.nullable(),
  insteadWith: z.array(poolSchema).max(20).optional(),
  conditions: z.array(poolSchema.extend({ wargear: printedText })).max(20),
  pools: z.array(poolSchema).max(20),
  alternatives: z.array(printedText).max(20),
  excluded: z
    .array(
      z.object({
        keywords: printedText.optional(),
        moreWoundsThan: z.number().int().positive().max(1_000).optional(),
        except: printedText.optional(),
      }),
    )
    .max(20),
  space: z
    .array(
      z.object({
        keywords: printedText.optional(),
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

/** Null when any sentence says something the checks cannot hold it to: a rule they only partly understand is not enforced partly. */
export function printedTransport(printed: string | undefined): PrintedTransport | null {
  if (!printed) return null
  let main: Pool | null = null
  let instead: Pool | null = null
  const conditions: (Pool & { wargear: string })[] = []
  const pools: Pool[] = []
  const alternatives: string[] = []
  const excluded: TransportRule['excluded'] = []
  const space: TransportRule['space'] = []
  for (const sentence of printed
    .replaceAll('**', '')
    .split(/(?<=\.)\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    let match: RegExpExecArray | null
    if (!main && (match = CAPACITY.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]! }
      if (match[3]) excluded.push({ keywords: list(match[3]) })
      if (match[4]) pools.push({ capacity: Number(match[4]), carries: match[5]! })
      if (match[6]) instead = { capacity: Number(match[6]), carries: match[7]!, maxWounds: Number(match[8]) }
    } else if (!main && (match = UNIT_CAPACITY.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]!, units: true }
    } else if (!main && (match = FROM_UNITS.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]! }
    } else if ((match = CONDITIONAL.exec(sentence))) {
      conditions.push({ wargear: match[1]!, capacity: Number(match[2]), carries: match[3]! })
    } else if ((match = EXTRA.exec(sentence))) {
      pools.push({ capacity: Number(match[1]), carries: match[2]! })
    } else if ((match = ALTERNATIVE.exec(sentence))) {
      alternatives.push(match[1]!)
    } else if ((match = SPACE.exec(sentence)) && !(match[1] && UNCHECKABLE.test(match[1]))) {
      space.push({
        ...(match[1] ? { keywords: list(match[1]) } : {}),
        ...(match[2] ? { moreWoundsThan: Number(match[2]) } : {}),
        size: Number(match[3]),
      })
    } else if (CANNOT_FLY.test(sentence)) {
      excluded.push({ keywords: 'Fly' })
    } else if ((match = CANNOT.exec(sentence))) {
      for (const piece of match[1]!.split(/\s+or\s+(?![^()]*\))/i)) {
        const named = EXCLUDED_PIECE.exec(piece)
        if (!named || UNCHECKABLE.test(named[1]!)) return null
        excluded.push({ keywords: list(named[1]!), ...(named[2] ? { except: list(named[2]) } : {}) })
      }
    } else if (!SETUP.test(sentence)) {
      return null
    }
  }
  return main ? { main, instead, conditions, pools, alternatives, excluded, space } : null
}

/**
 * VS Data's typed transport capacity in the shape a printed rule is read into, so a battle log carries either alike, a
 * pool that wargear or a model replaces the first with under the name `nameOf` gives that piece, which the checks match
 * against the wargear and model lines a transport fields; null where it has no such shape: more than two loads, or a
 * replaced pool whose piece has no name.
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
  const caps = (entries: NonNullable<TransportPool['upTo']>) =>
    entries.map((cap) => ({ capacity: cap.limit, carries: cap.selectors.join(', ') }))
  const pool = ({ limit, count, selectors, maxWounds, upTo, byWounds }: TransportPool): Pool => ({
    capacity: limit,
    carries: selectors.join(', '),
    ...(maxWounds === undefined ? {} : { maxWounds }),
    ...(count === 'units' ? { units: true as const } : {}),
    ...(upTo?.length ? { upTo: caps(upTo) } : {}),
    ...(byWounds?.length ? { byWounds: caps(byWounds) } : {}),
  })
  return {
    main: pool(main),
    instead: instead ? pool(instead) : null,
    ...(insteadWith.length ? { insteadWith: insteadWith.map(pool) } : {}),
    conditions: conditions.map(({ condition, wargear }) => ({ ...pool(condition.pool), wargear: wargear! })),
    pools: pools.map(pool),
    alternatives: [],
    excluded: (capacity.excluded ?? []).map(({ selectors, moreWoundsThan, except }) => ({
      ...(selectors?.length ? { keywords: selectors.join(', ') } : {}),
      ...(moreWoundsThan === undefined ? {} : { moreWoundsThan }),
      ...(except?.length ? { except: except.join(', ') } : {}),
    })),
    space: (capacity.space ?? []).map(({ selectors, moreWoundsThan, size }) => ({
      ...(selectors?.length ? { keywords: selectors.join(', ') } : {}),
      ...(moreWoundsThan === undefined ? {} : { moreWoundsThan }),
      size,
    })),
    ...(capacity.modelSpace?.length ? { modelSpace: capacity.modelSpace.map(({ models, size }) => ({ models: [...models], size })) } : {}),
  }
}

/** The wargear a conditional load hangs on, as the checks match it against the wargear a transport fields. */
export function loadWargear(condition: { wargear: string }) {
  return condition.wargear.replaceAll('*', '').toLowerCase().trim()
}

/**
 * A transport rule as the checks enforce it for the wargear a model carries, read from
 * the printed text or from what that text was already read into.
 */
export function transportRule(
  printed: string | PrintedTransport | undefined,
  wargear?: readonly { name: string; count: number }[],
): TransportRule | null {
  const read = typeof printed === 'object' ? printed : printedTransport(printed)
  if (!read) return null
  const { main, instead, conditions, pools, alternatives, excluded, space, modelSpace } = read
  if (conditions.length && !wargear) return null
  const selected = conditions.filter((condition) =>
    wargear?.some((piece) => piece.count > 0 && piece.name.toLowerCase() === loadWargear(condition)),
  )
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
function spelled(keywords: readonly string[]) {
  return keywords.flatMap((keyword) => {
    const name = withoutFactionPrefix(keyword)
    return name.endsWith('s') ? [name, name.slice(0, -1)] : [name, `${name}s`]
  })
}

export const countedIn = (pool: Pool) => (pool.units ? 'units' : 'models')
const capsOf = (pool: Pool) => [...(pool.upTo ?? []), ...(pool.byWounds ?? [])]
// A refusal names an allowance's caps, as a second Rhino fills a Sokar-pattern Stormbird whatever places are left.
const capsNamed = (pool: Pool) => {
  const caps = capsOf(pool)
  return caps.length ? ` (up to ${caps.map((cap) => `${cap.capacity} ${cap.carries}`).join(', ')})` : ''
}
const capacityOf = (pool: Pool) => (pool.units ? countLabel(pool.capacity, 'unit') : `${pool.capacity} models${capsNamed(pool)}`)
const described = (load: readonly Pool[]) =>
  load
    .map((pool) => `${pool.capacity} ${pool.carries}${pool.maxWounds ? ` (up to ${pool.maxWounds} Wounds)` : ''}${capsNamed(pool)}`)
    .join(' and ')

/** One way a passenger can ride: an allowance of a load, the places it takes there, and which of its `capsOf` it counts against. */
type Seat = { pool: number; places: number; caps: number[] }

/** A passenger's standing models by kind, or as one kind where the battle does not tell them apart. */
const standingModels = ({ alive, wounds, modelLines, lines }: Passenger): { alive: number; model?: string; wounds?: number }[] =>
  modelLines?.map((line, at) => ({ alive: lines?.[at]?.alive ?? line.models, model: line.model, wounds: line.wounds ?? wounds })) ?? [
    { alive, wounds },
  ]

/**
 * Where each passenger rides, or why they cannot all ride together.
 *
 * A passenger frozen without keywords, from a battle created before they were
 * recorded, is counted one space per model in the first allowance.
 */
export function transportLoad(rule: TransportRule, passengers: readonly Passenger[]): TransportLoad | Refusal {
  const needs: { units: number; alive: number; seats: Seat[] }[][] = rule.loads.map(() => [])
  for (const passenger of passengers) {
    const { alive } = passenger
    if (alive <= 0) continue
    const units = passengers.some((other) => other.key !== undefined && other.key === passenger.attachedTo) ? 0 : 1
    const keywords = passenger.keywords && spelled(passenger.keywords)
    if (!keywords) {
      for (const load of needs) load.push({ units, alive, seats: [{ pool: 0, places: alive, caps: [] }] })
      continue
    }
    const matches = (selector: string) => matchesKeywordSelector(selector, keywords)
    const ridesAs = passenger.ridesAs && spelled(passenger.ridesAs)
    const admits = ridesAs ? (selector: string) => matchesKeywordSelector(selector, ridesAs) : matches
    const { wounds } = passenger
    const unmeasured = () =>
      refuse('transport-capacity-unknown', `${passenger.name} has no single Wounds characteristic for this transport to measure`)
    const refused = rule.excluded.filter(
      (exclusion) => (exclusion.keywords === undefined || admits(exclusion.keywords)) && !(exclusion.except && admits(exclusion.except)),
    )
    if (wounds === undefined && refused.some((exclusion) => exclusion.moreWoundsThan !== undefined)) return unmeasured()
    if (refused.some((exclusion) => exclusion.moreWoundsThan === undefined || wounds! > exclusion.moreWoundsThan))
      return refuse('transport-ineligible', `this transport cannot carry ${passenger.name}`)

    const models = standingModels(passenger)
    const placesOf = (size: (kind: (typeof models)[number]) => number) =>
      passenger.space === undefined ? models.reduce((total, kind) => total + kind.alive * size(kind), 0) : alive * passenger.space
    // A model an allowance seats by its Wounds rides a load only that way, whatever else the load would make of it.
    const seatedByWounds = rule.loads.map((load) => load.some((pool) => pool.byWounds?.some((entry) => admits(entry.carries))))
    if (passenger.space === undefined && seatedByWounds.some(Boolean) && models.some((kind) => kind.alive > 0 && !kind.wounds))
      return unmeasured()
    const sizeByName = (model: string | undefined) =>
      model === undefined ? undefined : rule.modelSpace?.find((entry) => entry.models.includes(model))?.size
    const space = rule.space.filter((entry) => !entry.keywords || matches(entry.keywords))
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
        const caps = upTo.flatMap((cap, which) => (admits(cap.carries) ? [which] : []))
        if (seatedByWounds[at])
          return (pool.byWounds ?? []).flatMap((entry, which) =>
            admits(entry.carries) ? [{ pool: index, places: placesOf((kind) => kind.wounds!), caps: [...caps, upTo.length + which] }] : [],
          )
        return admits(pool.carries) ? [{ pool: index, places: placesOf((kind) => sizeByName(kind.model) ?? size), caps }] : []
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
