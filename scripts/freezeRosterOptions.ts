import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { type CatalogueIndex, nameOf, resolve } from '../src/core/catalogue'
import { isCollectiveGroup } from '../src/core/collective'
import { modelOwnerOf } from '../src/core/definitions'
import { evaluate, type Selection } from '../src/core/evaluate'
import { buildUnit, type CatalogueUnit } from '../src/core/roster'
import { sizeOf } from '../src/core/unitSize'
import { isUnitCompositionChoice, type UnitChoice } from '../src/core/unitChoices'
import { wargearOf } from '../src/core/wargear'
import {
  type LegacySet,
  type LegacySlot,
  legacyModelsSchema,
  legacyOptionsSchema,
  legacySlotSelections,
  setOptions,
  slottedOptions,
} from '../src/core/legacyIds'
import { datasheetOf } from '../src/shared/vsDataPoints'
import { vsDataDefinitions } from '../src/core/vsDataConstruction'
import { checkVsUnit } from '../src/core/vsDataRoster'
import { wargearKey } from '../src/core/wargearNames'
import { ARTICLE, vsSpelling, withoutBsdataExtras, withoutCarried } from '../src/shared/wargearSpellings'
import { selectionModelCount } from './lib/vsDataRosters'
import { takenTogether } from './lib/optionKeyPaths'
import { groupRoom } from './lib/groupRoom'
import { claimedRead, isUneven, mostSharedWords, type NamedRead, readsFromNone, uniformReadable, uniformShareOf } from './lib/optionShares'
import { sorted, writeAllowlisted } from './lib/allowlistWrite'
import { keepWithdrawn } from './lib/keepWithdrawn'
import { modelsNamed as modelsNamedIn, same, words } from '../src/shared/vsDataModelNames'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'

/**
 * Writes `catalogue/legacy-ids/options.json`: for each datasheet of the current rules version, the VS Data selections
 * each of its BSData choices stands for. `docs/development/catalogue-data.md` ("Saved IDs in VS Data") describes the
 * reading and `legacyOptionsSchema` how to apply it. Never changes a frozen choice, floor or mapped base,
 * and lists the entries it leaves out: retained rules versions' `~` IDs and IDs the current catalogue no longer holds.
 *
 * A run writes nothing unless given `--write`, and then only the frozen map with the reviewed fills listed in
 * `catalogue/legacy-ids/options-allowlist.json` (`allowlisted`). It prints every other derived change, with its value, as
 * pending, and refuses to write while any listed fill is refused.
 *
 *   pnpm exec tsx scripts/freezeRosterOptions.ts <catalogue directory> <directory of unpacked releases, one per rules version> [--write]
 */
const [catalogueDirectory, releases] = process.argv.slice(2).filter((arg) => arg !== '--write')
if (!catalogueDirectory || !releases)
  throw new Error('Usage: tsx scripts/freezeRosterOptions.ts <catalogue directory> <releases directory> [--write]')

const entrySchema = z.object({ id: z.string(), kind: z.string(), name: z.string().optional(), retired: z.unknown().optional() })
const recordSchema = z.object({ kind: z.string(), id: z.string(), data: z.record(z.string(), z.unknown()) })
type Counts = Record<string, number>
type Bag = Map<string, number>
type VsUnit = {
  id: string
  /** Its name's words, which a model's name may repeat without saying which model it is. */
  words: Set<string>
  models: { id: string; name: string; min: number; max: number; wargear: Counts }[]
  options: VsOption[]
  wargear: Counts
  defaults: Record<string, Counts>
  defaultModels: Counts
  /** Each allegiance the unit may take, by its name as `same` reads it. */
  allegiances: Map<string, string>
}
/** `most` is the most selections the option takes in the unit at its largest, `max` the most on one carrier. */
type VsOption = { id: string; carrier: string | undefined; choices: string[]; replaces: Counts; most: number; max: number }

function readRelease(directory: string) {
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'))
  const names = new Map(
    z
      .object({ entries: z.array(entrySchema) })
      .parse(read('identity.json'))
      .entries.map((entry) => [entry.id, entry.name ?? entry.id]),
  )
  const manifest = z
    .object({ categories: z.array(z.object({ name: z.string(), records: z.array(z.object({ path: z.string(), kind: z.string() })) })) })
    .parse(read('manifest.json'))
  const byKind = new Map<string, { id: string; data: Record<string, unknown> }[]>()
  for (const entry of manifest.categories.find((category) => category.name === 'rosters')?.records ?? []) {
    const record = recordSchema.parse(read(entry.path))
    byKind.set(record.kind, [...(byKind.get(record.kind) ?? []), record])
  }
  const includes = new Map((byKind.get('wargear') ?? []).map((record) => [record.id, (record.data.includes ?? {}) as Counts]))
  const definitions = vsDataDefinitions({
    release: directory,
    rulesVersion: { edition: '', update: '' },
    definitions: Object.fromEntries(
      [...byKind].map(([kind, records]) => [
        kind,
        Object.fromEntries(records.map(({ id, data }) => [id, { name: names.get(id) ?? id, data }])),
      ]),
    ),
    unavailable: [],
    points: [],
  })
  const units = new Map<string, VsUnit>()
  for (const { id, data } of byKind.get('unit') ?? [])
    units.set(id, {
      id,
      words: words(names.get(id) ?? id),
      models: [],
      options: [],
      wargear: (data.wargear ?? {}) as Counts,
      defaults: (data.defaults ?? {}) as Record<string, Counts>,
      defaultModels: (data.defaultModels ?? {}) as Counts,
      allegiances: new Map(
        ((data.allegiances ?? []) as { choices: string[] }[]).flatMap((offer) =>
          offer.choices.map((choice) => [same(names.get(choice) ?? choice), choice] as const),
        ),
      ),
    })
  for (const { id, data } of byKind.get('model') ?? [])
    units.get(data.unit as string)?.models.push({
      id,
      name: names.get(id) ?? id,
      min: data.min as number,
      max: data.max as number,
      wargear: data.wargear as Counts,
    })
  const largest = new Map((byKind.get('unit') ?? []).map(({ id, data }) => [id, Math.max(...((data.sizes ?? [1]) as number[]))]))
  for (const { id, data } of byKind.get('roster-option') ?? []) {
    const unit = units.get(data.unit as string)
    if (!unit) continue
    // As VS Data's `optionBounds` counts them, at the largest size with every carrier fielded.
    const total = largest.get(unit.id) ?? 1
    const carrier = data.carrier as string | undefined
    const carriers = carrier ? (unit.models.find((model) => model.id === carrier)?.max ?? 0) : total
    const per = data.per as 'carrier' | { models: number } | undefined
    const blocks = carriers === 0 ? 0 : per === 'carrier' ? carriers : per ? Math.floor(total / per.models) : 1
    const choose = data.choose as { max: number }
    const bySize = (data.bySize ?? []) as { max: number }[]
    unit.options.push({
      id,
      carrier,
      choices: data.choices as string[],
      replaces: (data.replaces ?? {}) as Counts,
      most: Math.max(choose.max * blocks, ...bySize.map(({ max }) => max)),
      max: choose.max,
    })
  }
  /** A wargear ID as the named items it holds, keyed as `wargearKey` reads a name. */
  const leaves = (id: string, n: number, into: Bag) => {
    const inner = includes.get(id)
    if (inner && Object.keys(inner).length) for (const [part, m] of Object.entries(inner)) leaves(part, n * m, into)
    else add(into, wargearKey(names.get(id) ?? id).replace(ARTICLE, ''), n)
  }
  return { units, leaves, definitions }
}

const add = (bag: Bag, key: string, n: number) => {
  const next = (bag.get(key) ?? 0) + n
  if (next) bag.set(key, next)
  else bag.delete(key)
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

type Release = ReturnType<typeof readRelease>

/** Every named item a VS Data unit can carry. */
function vsKeysOf(release: Release, unit: VsUnit) {
  const into: Bag = new Map()
  const all = [
    ...unit.models.flatMap((model) => Object.keys(model.wargear)),
    ...Object.keys(unit.wargear),
    ...Object.values(unit.defaults).flatMap((selections) => Object.keys(selections)),
    ...unit.options.flatMap((option) => [...option.choices, ...Object.keys(option.replaces)]),
  ]
  for (const id of all) release.leaves(id, 1, into)
  return new Set(into.keys())
}

/** A VS Data unit's model counts at `total` models as first fielded, or null when it cannot field that many. */
function vsCounts(unit: VsUnit, total: number) {
  const counts = new Map(unit.models.map((model) => [model.id, unit.defaultModels[model.id] ?? model.min]))
  const variable = unit.models.filter((model) => model.min !== model.max)
  if (variable.length === 1) {
    const others = unit.models.reduce((sum, model) => (model === variable[0] ? sum : sum + counts.get(model.id)!), 0)
    counts.set(variable[0]!.id, total - others)
  }
  const fits = unit.models.every((model) => counts.get(model.id)! >= model.min && counts.get(model.id)! <= model.max)
  return fits && [...counts.values()].reduce((sum, n) => sum + n, 0) === total ? counts : null
}

/** What a VS Data unit of `total` models carries when first fielded, as named items, or null when it cannot field that many. */
function vsBase(release: Release, unit: VsUnit, total: number) {
  const counts = vsCounts(unit, total)
  if (!counts) return null
  const bag: Bag = new Map()
  for (const model of unit.models) for (const [id, n] of Object.entries(model.wargear)) release.leaves(id, n * counts.get(model.id)!, bag)
  for (const [id, n] of Object.entries(unit.wargear)) release.leaves(id, n, bag)
  for (const selections of Object.values(unit.defaults)) for (const [id, n] of Object.entries(selections)) release.leaves(id, n, bag)
  return bag
}

/** The most selections a choice may stand for. */
const MOST = 4
/** The most sets a group read set by set may list. */
const MOST_SETS = 64

type Move = { option: string; choice: string; sign: number; most: number; change: Bag }

/**
 * Each VS Data selection a choice can stand for, in option then wargear ID order: one of an option carried by one of
 * `carriers` or by no model, or taking back one already made (`made`: the unit's defaults and the choices above). The
 * options in `prefer` come first, so a tie between equally few selections goes to them.
 */
function movesFor(
  release: Release,
  unit: VsUnit,
  carriers: readonly string[] | undefined,
  made: Readonly<Record<string, Counts>>,
  prefer?: ReadonlySet<string>,
): Move[] {
  const changeOf = (optionId: string, choice: string, sign: number) => {
    const change: Bag = new Map()
    release.leaves(choice, sign, change)
    for (const [id, n] of Object.entries(unit.options.find((option) => option.id === optionId)?.replaces ?? {}))
      release.leaves(id, -sign * n, change)
    return change
  }
  const order = (a: { option: string; choice: string }, b: { option: string; choice: string }) =>
    Number(!prefer?.has(a.option)) - Number(!prefer?.has(b.option)) || byId(a.option, b.option) || byId(a.choice, b.choice)
  return [
    ...unit.options
      .filter((option) => !carriers || !option.carrier || carriers.includes(option.carrier))
      .flatMap((option) => option.choices.map((choice) => ({ option: option.id, choice, sign: 1, most: Infinity })))
      .toSorted(order),
    ...Object.entries(made)
      .flatMap(([option, chosen]) =>
        Object.entries(chosen).flatMap(([choice, n]) => (n > 0 ? [{ option, choice, sign: -1, most: n }] : [])),
      )
      .toSorted(order),
  ]
    .map((move) => ({ ...move, change: changeOf(move.option, move.choice, move.sign) }))
    .filter(({ change }) => change.size)
}

/**
 * The selections, as option → wargear → count, whose changes add up to `target` and that `valid` accepts: the fewest
 * moves, and of equally few the first in move order. A move taking a selection back counts -1. Null when none do, or,
 * with `unique`, when another as few would do too.
 */
function selectionsFor(
  all: readonly Move[],
  target: ReadonlyMap<string, number>,
  valid: (selections: Record<string, Counts>) => boolean = () => true,
  unique = false,
  most = MOST,
) {
  let moves = all
  // A move that changes an item the target leaves alone, or the other way, needs another move to undo it.
  for (let before = -1; before !== moves.length;) {
    before = moves.length
    const kept = moves
    moves = kept.filter(({ change }) =>
      [...change].every(
        ([key, n]) =>
          Math.sign(target.get(key) ?? 0) === Math.sign(n) || kept.some((other) => Math.sign(other.change.get(key) ?? 0) === -Math.sign(n)),
      ),
    )
  }
  const gains = reach(
    moves.map(({ change }) => change),
    1,
  )
  const losses = reach(
    moves.map(({ change }) => change),
    -1,
  )
  function* walk(from: number, rest: Bag, left: number, taken: number[]): Generator<number[]> {
    if (!rest.size) {
      yield taken
      return
    }
    if (!left) return
    for (const [key, n] of rest) if (Math.abs(n) > left * ((n > 0 ? gains : losses).get(key) ?? 0)) return
    for (let at = from; at < moves.length; at++) {
      if (taken.filter((held) => held === at).length >= moves[at]!.most) continue
      const next = new Map(rest)
      for (const [key, n] of moves[at]!.change) add(next, key, -n)
      yield* walk(at, next, left - 1, [...taken, at])
    }
  }
  const selectionsOf = (found: number[]) => {
    const selections: Record<string, Counts> = {}
    for (const at of found) {
      const { option, choice, sign } = moves[at]!
      ;(selections[option] ??= {})[choice] = (selections[option]?.[choice] ?? 0) + sign
    }
    return selections
  }
  for (let size = 1; size <= most; size++) {
    let first: Record<string, Counts> | null = null
    for (const found of walk(0, new Map(target), size, [])) {
      const selections = selectionsOf(found)
      if (!valid(selections)) continue
      if (!first) first = selections
      else if (JSON.stringify(sorted(selections)) !== JSON.stringify(sorted(first))) return null
      if (!unique) break
    }
    if (first) return first
  }
  return null
}

/** The most of each item one change gains (`sign` 1) or loses (-1). */
const reach = (changes: readonly ReadonlyMap<string, number>[], sign: number) => {
  const most = new Map<string, number>()
  for (const change of changes)
    for (const [key, n] of change) if (Math.sign(n) === sign) most.set(key, Math.max(most.get(key) ?? 0, Math.abs(n)))
  return most
}

/** What a BSData-built unit carries, as named items in VS Data's spelling, leaving out Enhancements it holds. */
function bsdataBag(
  built: CatalogueUnit,
  index: CatalogueIndex,
  vsKeys: ReadonlySet<string>,
  enhancementIds: ReadonlySet<string>,
  unit: string,
) {
  const enhancement = (id: string) => {
    const definition = enhancementIds.has(id) ? index.definitions.get(id) : undefined
    return Boolean(definition) && !vsKeys.has(vsSpelling(nameOf(definition!, index.definitions), vsKeys, unit))
  }
  const kept = (node: Selection): Selection => ({
    ...node,
    selections: node.selections?.filter((child) => !enhancement(child.id)).map(kept),
  })
  const bag: Bag = new Map()
  for (const { name, count } of wargearOf(kept(built.selection), index)) add(bag, vsSpelling(name, vsKeys, unit), count)
  const fielded = selectionModelCount(built.selection, index)
  withoutCarried(bag, vsKeys)
  withoutBsdataExtras(bag, unit, fielded.total, fielded.count)
  return bag
}

/** Two sets of selections as one. */
const joined = (...all: Readonly<Record<string, Counts>>[]) => {
  const into: Record<string, Counts> = {}
  for (const selections of all)
    for (const [option, chosen] of Object.entries(selections))
      for (const [choice, n] of Object.entries(chosen)) (into[option] ??= {})[choice] = (into[option]?.[choice] ?? 0) + n
  return into
}

const difference = (after: ReadonlyMap<string, number>, before: ReadonlyMap<string, number>) => {
  const delta = new Map(after)
  for (const [key, n] of before) add(delta, key, -n)
  return delta
}

const readIds = (file: string) =>
  z
    .object({ ids: z.record(z.string(), z.string()) })
    .parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../catalogue/legacy-ids', file), 'utf8'))).ids
const unitsMap = readIds('units.json')
const enhancementIds = new Set(Object.keys(readIds('enhancements.json')).map((key) => key.slice(key.lastIndexOf('/') + 1)))
const composition = readCatalogueComposition(catalogueDirectory)
if (!composition) throw new Error(`${catalogueDirectory} has no catalogue composition`)

/** A choice is VS Data option selections, as option → wargear → count, or the allegiance the unit takes. */
type Translation = { options: Record<string, Counts> } | { allegiance: string }
type UnitOptions = {
  unit: string
  base?: { options: Record<string, Counts> } | 'unmatched'
  floor?: Record<string, string | Counts>
  choices: Record<string, Translation>
  unmatched: string[]
  slots?: Record<string, LegacySlot[]>
  sets?: Record<string, LegacySet[]>
}
/** The choices and spreads a unit is built with. */
type State = { choices: Readonly<Record<string, string>>; spreads: Readonly<Record<string, Readonly<Counts>>> }
/** A way to read a key's change as VS Data selections, within `valid` and `most` moves. */
type Reader = (
  target: ReadonlyMap<string, number>,
  valid?: (selections: Record<string, Counts>) => boolean,
  most?: number,
) => Record<string, Counts> | null
type Option = Pick<UnitChoice['options'][number], 'id' | 'name' | 'count' | 'min' | 'max' | 'default' | 'profile'>
const file = path.join(import.meta.dirname, '../catalogue/legacy-ids/options.json')
const frozen = fs.existsSync(file) ? legacyOptionsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).units : {}
const withdrawn = z
  .object({ format: z.literal('praetorium.legacy-options-withdrawn.v1'), units: z.record(z.string(), z.array(z.string())) })
  .parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../catalogue/legacy-ids/options-withdrawn.json'), 'utf8'))).units
const out: Record<string, UnitOptions> = {}
const uncovered: string[] = []
const debug: string[] = []
const tally = {
  datasheets: 0,
  mapped: 0,
  noChange: 0,
  allegiances: 0,
  unmatched: 0,
  unreached: 0,
  base: 0,
  baseUnmatched: 0,
  floors: 0,
  slotted: 0,
  sets: 0,
}
/** How many choices a choice can be read beneath: a squad's loadout, then the weapons it opens. */
const DEPTH = 2
/** Every size BSData fields a unit at. */
const sizesOf = (built: CatalogueUnit) =>
  built.size.options ?? Array.from({ length: built.size.max - built.size.min + 1 }, (_, at) => built.size.min + at)
/** A choice taking nothing, as a floor pick leaves an optional pintle weapon off. */
const NOTHING: Option = { id: '', name: '', count: 0, min: 0, max: 1 }

for (const entry of composition.editions.filter((candidate) => candidate.base)) {
  const release = readRelease(path.join(releases, entry.edition.id))
  const loaded = loadCatalogue(editionDirectory(catalogueDirectory, entry), entry.edition)
  if (!loaded) throw new Error(`${entry.edition.id} has no catalogue`)
  const { index } = loaded
  // A datasheet `units.json` reads as another unit in a book is read under that book's key too.
  for (const [mapKey, unitId] of Object.entries(unitsMap)) {
    const entryId = datasheetOf(mapKey)
    const unit = release.units.get(unitId)
    const base = !mapKey.includes('~') && unit && index.definitions.has(entryId) ? buildUnit(entryId, index) : null
    if (!unit || !base) {
      uncovered.push(`${mapKey} → ${unitId}`)
      continue
    }
    tally.datasheets++
    const vsKeys = vsKeysOf(release, unit)
    const bagOf = (built: CatalogueUnit) => bsdataBag(built, index, vsKeys, enhancementIds, unitId)
    /** Whether an option is a model, named for the loadout it carries, as Plague Marine w/ meltagun. */
    const isModel = (id: string) => {
      const definition = index.definitions.get(id)
      return definition !== undefined && resolve(definition, index).type === 'model'
    }
    const build = (state: State, models?: number) =>
      buildUnit(entryId, index, models, state.choices, Object.keys(state.spreads).length ? { spreads: state.spreads } : undefined)
    // The sizes BSData fields the unit at and VS Data can too, where every translation is checked.
    const sizes = sizesOf(base).filter((total) => vsCounts(unit, total))
    // The sizes VS Data declares, which its model counts alone may overreach, as a unit of 2 or 4 models has no 3.
    const declared = release.definitions.get('unit', unit.id)?.data.sizes ?? []
    const problemsAt = (selections: Readonly<Record<string, Counts>>, total: number) => {
      const found = new Set<string>()
      checkVsUnit(
        release.definitions,
        { unit: unit.id, models: Object.fromEntries(vsCounts(unit, total)!), options: selections },
        (code, message) => found.add(`${code}: ${message}`),
      )
      return found
    }
    /** What VS Data's checker raises for `selections` made on top of `made` at `total` models that `made` alone does not. */
    const madeProblems = new WeakMap<object, Map<number, Set<string>>>()
    const newProblems = (made: Readonly<Record<string, Counts>>, selections: Readonly<Record<string, Counts>>, total: number) => {
      const known = madeProblems.get(made) ?? new Map<number, Set<string>>()
      madeProblems.set(made, known)
      const before = known.get(total) ?? problemsAt(made, total)
      known.set(total, before)
      return [...problemsAt(joined(made, selections), total)].filter((problem) => !before.has(problem))
    }
    /** Whether VS Data's checker accepts `selections` made on top of `made` at every size, raising nothing `made` does not. */
    const validOn = (made: Readonly<Record<string, Counts>>, selections: Readonly<Record<string, Counts>>) =>
      sizes.every((total) => !newProblems(made, selections, total).length)
    /**
     * Whether VS Data's checker refuses `selections` on top of `made` at `totals` for nothing but an option it takes only
     * uniformly, as Allarus Custodians' axes: a pick holding such an option unevenly stays the catalogue's pick
     * (`withImportedVsPicks` refuses it), so it says nothing against the keys that read it.
     */
    const unevenOnly = (made: Readonly<Record<string, Counts>>, selections: Readonly<Record<string, Counts>>, totals = sizes) =>
      totals.every((total) => newProblems(made, selections, total).every(isUneven))
    const result: UnitOptions = { unit: unitId, choices: {}, unmatched: [] }
    // BSData's first fielding as VS Data selections on VS Data's: the same at every size, and the only fewest that do.
    const differences = [base.size.models, ...sizes].map((total) => {
      const vs = vsBase(release, unit, total)
      const bs = buildUnit(entryId, index, total)
      return vs && bs ? JSON.stringify(sorted(Object.fromEntries(difference(bagOf(bs), vs)))) : null
    })
    const firstDifference = new Map(Object.entries(JSON.parse(differences[0] ?? '{}') as Counts))
    if (differences[0] === null || differences.some((found) => found !== differences[0])) result.base = 'unmatched'
    else if (firstDifference.size) {
      const selections = selectionsFor(
        movesFor(release, unit, undefined, unit.defaults),
        firstDifference,
        (found) => validOn(unit.defaults, found),
        true,
      )
      result.base = selections ? { options: selections } : 'unmatched'
    }
    // Choices read on the base saved picks read with: a held one the run derives unmatched stays (`allowlisted` keeps it).
    const frozenEntry = frozen[mapKey]
    const readBase =
      result.base === 'unmatched' && frozenEntry?.unit === unitId && frozenEntry.base !== 'unmatched' ? frozenEntry.base : result.base
    const baseOptions = typeof readBase === 'object' ? readBase.options : {}
    const made0 = joined(unit.defaults, baseOptions)
    const unmatched = new Set<string>()
    /** Keys a group read whole reads (`result.slots`, `result.sets`), so in neither `choices` nor `unmatched`. */
    const readWhole = new Set<string>()
    const seen = new Set<string>()
    // A withdrawn key the frozen map holds unmatched stays so whatever this run derives, so it is read for nothing: taking
    // it more often than VS Data allows would otherwise refuse its whole group and change how the group's held keys read,
    // as Neophyte Hybrids' second webber does. One withdrawn yet held mapped, as the Incubi's shrine token, is still read.
    const heldUnmatched = new Set((withdrawn[mapKey] ?? []).filter((key) => frozen[mapKey]?.unmatched.includes(key)))
    /** Whether a group the squad divides holds all it can on `from`, so taking one more gives one up. */
    const full = (from: CatalogueUnit, choice: UnitChoice) =>
      choice.room > 1 && choice.options.reduce((sum, { count }) => sum + count, 0) >= groupRoom(from, choice)
    /** The option a choice holds when first fielded, which changes nothing: a single pick's, or a full group's. */
    const ordinary = (from: CatalogueUnit, choice: UnitChoice, option: Option) =>
      option.id === choice.chosen && (choice.room === 1 || full(from, choice))
    /**
     * The unit with one more choice made: the option taken, or for a group the squad divides, one more of it, which in
     * a full group takes one from the option the group names as ordinary, else from the first other held.
     */
    const taking = (from: CatalogueUnit, state: State, choice: UnitChoice, option: Option): State => {
      if (choice.room === 1) return { ...state, choices: { ...state.choices, [choice.key]: option.id } }
      const given = full(from, choice)
        ? (choice.options.find((other) => other.default && other.id !== option.id && other.count > 0) ??
          choice.options.find((other) => other.id !== option.id && other.count > 0))
        : undefined
      const held = Object.fromEntries(choice.options.filter(({ count }) => count > 0).map(({ id, count }) => [id, count]))
      return {
        ...state,
        spreads: {
          ...state.spreads,
          [choice.key]: { ...held, ...(given ? { [given.id]: given.count - 1 } : {}), [option.id]: option.count + 1 },
        },
      }
    }
    const modelsNamed = (name: string | null | undefined, profile?: string | null) => modelsNamedIn(unit.models, unit.words, name, profile)
    /** Each set of `carriers` named alike (every model where none is known) with the selections for `target` it reads. */
    const readsByName = (
      carriers: readonly string[] | undefined,
      target: ReadonlyMap<string, number>,
      made: Readonly<Record<string, Counts>>,
      valid: (selections: Record<string, Counts>) => boolean,
      most: number,
      prefer?: ReadonlySet<string>,
    ): NamedRead[] => {
      const ids = carriers ?? unit.models.map(({ id }) => id)
      if (!ids.length)
        return [{ models: [], read: selectionsFor(movesFor(release, unit, undefined, made, prefer), target, valid, false, most) }]
      const byName = new Map<string, string[]>()
      for (const id of ids) {
        const name = same(unit.models.find((model) => model.id === id)?.name ?? id)
        byName.set(name, [...(byName.get(name) ?? []), id])
      }
      return [...byName.values()].map((models) => ({
        models,
        read: selectionsFor(movesFor(release, unit, models, made, prefer), target, valid, false, most),
      }))
    }
    /**
     * The selections for `target` that VS Data's checker accepts, the same whichever of `carriers` makes the choice
     * (all models where none is known), taking models named alike as one; null where they disagree.
     */
    const translated = (
      carriers: readonly string[] | undefined,
      target: ReadonlyMap<string, number>,
      made: Readonly<Record<string, Counts>>,
      valid: (selections: Record<string, Counts>) => boolean = (selections) => validOn(made, selections),
      most = MOST,
      prefer?: ReadonlySet<string>,
    ) => {
      const each = readsByName(carriers, target, made, valid, most, prefer)
      const first = JSON.stringify(sorted(each[0]!.read))
      return each.every(({ read }) => read && JSON.stringify(sorted(read)) === first) ? each[0]!.read : null
    }
    /** What selections change, as named items. */
    const changeOf = (selections: Readonly<Record<string, Counts>>) => {
      const change: Bag = new Map()
      for (const [optionId, chosen] of Object.entries(selections))
        for (const [choice, n] of Object.entries(chosen)) {
          release.leaves(choice, n, change)
          for (const [id, m] of Object.entries(unit.options.find((option) => option.id === optionId)?.replaces ?? {}))
            release.leaves(id, -n * m, change)
        }
      return change
    }
    /**
     * One of a divided group's option as VS Data reads it where VS Data takes the option only uniformly, as Allarus
     * Custodians take spears or axes and Cthonian Earthshakers one kind of shell: `uniformShareOf` the whole group holding
     * it at the size the group is fielded at, as BSData fields it, read by `read`.
     */
    const uniformShare = (
      choice: UnitChoice,
      option: Option,
      oneDelta: ReadonlyMap<string, number>,
      read: Reader,
      made: Readonly<Record<string, Counts>>,
      state: State,
      from: CatalogueUnit,
    ) => {
      const total = from.size.models
      const room = groupRoom(from, choice)
      return uniformShareOf({
        // A size only the catalogue fields has no VS Data unit to check.
        readable: sizes.includes(total) && uniformReadable(declared, total, option.max, room),
        places: room,
        oneDelta,
        whole: () => {
          const counts = Object.fromEntries(choice.options.map(({ id }) => [id, id === option.id ? room : 0]))
          const whole = build({ ...state, spreads: { ...state.spreads, [choice.key]: counts } }, total)
          const held = whole?.choices.find(({ key }) => key === choice.key)?.options.find(({ id }) => id === option.id)?.count
          if (!whole || held !== room || whole.size.models !== total) return null
          const errorsOf = (built: CatalogueUnit) =>
            evaluate([built.selection], index).errors.map((error) => `${error.entryId}|${error.message}`)
          const before = new Set(errorsOf(from))
          if (!errorsOf(whole).every((error) => before.has(error))) return null
          return read(difference(bagOf(whole), bagOf(from)), (found) => !newProblems(made, found, total).length, Math.max(MOST, room))
        },
        changeOf,
        refusals: (share) => newProblems(made, share, total),
      })
    }
    /**
     * The keys of a divided group that some pick of it, within its options' bounds, would make a unit VS Data's checker
     * refuses where BSData accepts that pick at any size both field: options bounded alone can still exceed a limit they
     * share, as Starcannons and Bright Lances lower each other's, and a limit that grows with the squad, as the Incubi's
     * one shrine token per five models, accepts a pick only at the larger size. A pick applies each key once for each of
     * its option the pick holds beyond the first fielding, fewer counting negative.
     */
    const refused = (
      choice: UnitChoice,
      found: ReadonlyMap<string, Translation>,
      made: Readonly<Record<string, Counts>>,
      state: State,
      from: CatalogueUnit,
    ) => {
      const bad = new Set<string>()
      const errorsOf = (built: CatalogueUnit) =>
        evaluate([built.selection], index).errors.map((error) => `${error.entryId}|${error.message}`)
      const fieldings = sizes.flatMap((total) => {
        const at = total === from.size.models ? from : build(state, total)
        const group = at?.choices.find(({ key }) => key === choice.key)
        return at && group ? [{ total, group, errors: new Set(errorsOf(at)) }] : []
      })
      const bsdataAccepts = (applied: readonly [string, number][]) =>
        fieldings.some(({ total, group, errors }) => {
          const counts = Object.fromEntries(group.options.map(({ id, count }) => [id, count]))
          for (const [key, times] of applied) {
            const id = key.slice(choice.key.length + 1)
            counts[id] = (counts[id] ?? 0) + times
          }
          if (Object.values(counts).some((n) => n < 0)) return false
          const built = build({ ...state, spreads: { ...state.spreads, [choice.key]: counts } }, total)
          return built !== null && errorsOf(built).every((error) => errors.has(error))
        })
      const options = choice.options.filter((option) => !enhancementIds.has(option.id))
      const shape = (at: number, left: number, applied: [string, number][]) => {
        if (at === options.length) {
          if (!applied.length) return
          const selections: Record<string, Counts> = {}
          for (const [key, times] of applied) {
            const translation = found.get(key)
            if (translation && 'options' in translation)
              for (const [optionId, chosen] of Object.entries(translation.options))
                for (const [wargear, n] of Object.entries(chosen))
                  (selections[optionId] ??= {})[wargear] = (selections[optionId]?.[wargear] ?? 0) + n * times
          }
          // Read only at the sizes that field the group, so one only ten models field, as a Decimus Kill Team's, is never
          // read at five.
          const refusedAt = fieldings.find(({ total }) => !unevenOnly(made, selections, [total]))?.total
          if (refusedAt !== undefined && bsdataAccepts(applied)) {
            if (process.env.OPTIONS_DEBUG && applied.some(([key]) => !bad.has(key)))
              debug.push(`${unitId}\tshape\t${JSON.stringify(applied)}\t${newProblems(made, selections, refusedAt).join('; ')}`)
            for (const [key] of applied) bad.add(key)
          }
          return
        }
        const option = options[at]!
        const key = `${choice.key}|${option.id}`
        for (let n = option.min; n <= Math.min(option.max, left); n++) {
          const times = n - option.count
          // A pick changing an option no key reads cannot be translated, so it can break nothing.
          if (times && !found.has(key)) continue
          shape(at + 1, left - n, times ? [...applied, [key, times]] : applied)
        }
      }
      shape(0, choice.room, [])
      return bad
    }
    const bagKey = (bag: ReadonlyMap<string, number>) => JSON.stringify([...bag].toSorted(([a], [b]) => byId(a, b)))
    const leavesOf = (counts: Readonly<Counts>) => {
      const bag: Bag = new Map()
      for (const [id, n] of Object.entries(counts)) release.leaves(id, n, bag)
      return bag
    }
    /**
     * A divided group read slot by slot (`legacySlotSelections`), where each of its places is a VS Data option replacing
     * one item and taking one choice at most in the whole unit (the shell spreads one choice a slot), as a Warhound
     * Titan's arms are: one slot an option, each slot's own the group's option holding the item it replaces, and the
     * group's others it takes by the choice holding the same items.
     * Only on the first fielding at the unit's first size, which the reader counts from, and only where as many slots as
     * the group has room read every pick BSData accepts that they can read into one VS Data's checker accepts too, the
     * first fielding as `base` reads it. Undefined, with why, otherwise.
     */
    const slotsOf = (
      choice: UnitChoice,
      readings: readonly { key: string; option: Option; delta: ReadonlyMap<string, number> }[],
      owner: readonly string[] | undefined,
      made: Readonly<Record<string, Counts>>,
      state: State,
      from: CatalogueUnit,
    ): LegacySlot[] | string => {
      // What each option holds: the items one more of it gains, or for the one the group gives up, the items each loses.
      const changed = readings.filter(({ delta }) => delta.size)
      const lost = changed.map(({ delta }) => new Map([...delta].flatMap(([key, n]) => (n < 0 ? [[key, -n] as const] : []))))
      if (!lost.length || lost.some((bag) => bagKey(bag) !== bagKey(lost[0]!))) return 'its options give up different items'
      const items = new Map<string, string>()
      for (const { option, delta } of readings)
        if (!delta.size) {
          if (option.id === choice.chosen) items.set(option.id, bagKey(lost[0]!))
        } else items.set(option.id, bagKey(new Map([...delta].filter(([, n]) => n > 0))))
      const slots = unit.options
        .filter(
          (option) =>
            option.max === 1 &&
            option.most === 1 &&
            Object.values(option.replaces).reduce((sum, n) => sum + n, 0) === 1 &&
            (!owner || !option.carrier || owner.includes(option.carrier)) &&
            !unit.defaults[option.id],
        )
        .toSorted((a, b) => byId(a.id, b.id))
        .flatMap((option): LegacySlot[] => {
          const replaced = bagKey(leavesOf(option.replaces))
          const own = [...items].find(([, held]) => held === replaced)?.[0]
          if (!own) return []
          const takes: Record<string, string> = {}
          for (const [optionId, held] of items) {
            if (optionId === own) continue
            const taken = option.choices.find((wargear) => bagKey(leavesOf({ [wargear]: 1 })) === held)
            if (taken) takes[optionId] = taken
          }
          return [{ option: option.id, own, takes }]
        })
      if (slots.length !== choice.room) return `${slots.length} VS Data options replace one of its items, for room ${choice.room}`
      if (!slots.some(({ takes }) => Object.keys(takes).length)) return 'no slot takes another option'
      const off = Object.fromEntries(Object.entries(made).filter(([option]) => !slots.some((slot) => slot.option === option)))
      const first = Object.fromEntries(choice.options.filter(({ count }) => count > 0).map(({ id, count }) => [id, count]))
      const firstRead = legacySlotSelections(slots, first)
      const based = Object.fromEntries(Object.entries(made).filter(([option]) => slots.some((slot) => slot.option === option)))
      if (JSON.stringify(sorted(firstRead)) !== JSON.stringify(sorted(based))) return 'its first fielding reads otherwise than base'
      const errorsOf = (built: CatalogueUnit) =>
        new Set(evaluate([built.selection], index).errors.map((error) => `${error.entryId}|${error.message}`))
      const before = errorsOf(from)
      const options = choice.options.filter((option) => !enhancementIds.has(option.id))
      const failing: string[] = []
      const shape = (at: number, left: number, held: Counts) => {
        if (at === options.length) {
          if (left) return
          const read = legacySlotSelections(slots, held)
          if (!read || validOn(off, read)) return
          const built = build({ ...state, spreads: { ...state.spreads, [choice.key]: held } })
          if (built && [...errorsOf(built)].every((error) => before.has(error))) failing.push(JSON.stringify(held))
          return
        }
        const option = options[at]!
        for (let n = option.min; n <= Math.min(option.max, left); n++) shape(at + 1, left - n, { ...held, [option.id]: n })
      }
      shape(0, choice.room, {})
      return failing.length ? `VS Data refuses ${failing.length} picks it reads, as ${failing[0]}` : slots
    }
    /**
     * A divided group read set by set (`legacySetSelections`), where one VS Data choice stands for several of its picks,
     * as a Hekaton Land Fortress's two twin ion beamers are one choice: each set of options the group can hold that
     * BSData accepts at some size, beside the fewest VS Data selections giving the same wargear (read as its parts) that
     * VS Data's checker accepts at every size BSData accepts the set, absolute for the group's VS Data options. Only on
     * the first fielding at the unit's first size, and only where every set reads, no two read alike and none takes back
     * a selection, so a pick reads one way in each direction. Undefined, with why, otherwise.
     */
    const setsOf = (
      choice: UnitChoice,
      owner: readonly string[] | undefined,
      made: Readonly<Record<string, Counts>>,
      state: State,
      from: CatalogueUnit,
      found: ReadonlyMap<string, Translation>,
    ): LegacySet[] | string => {
      const errorsOf = (built: CatalogueUnit) =>
        new Set(evaluate([built.selection], index).errors.map((error) => `${error.entryId}|${error.message}`))
      const plain = sizes.flatMap((total) => {
        const at = total === from.size.models ? from : build(state, total)
        return at ? [{ total, at, errors: errorsOf(at) }] : []
      })
      const options = choice.options.filter((option) => !enhancementIds.has(option.id))
      // A larger size can hold more of the group, as ten Tempestus Scions take four special weapons to five's two, so the
      // sets run to the most any size holds, and each is read only at the sizes that field it as asked.
      const fielded = plain.flatMap(({ at }) => at.choices.filter(({ key }) => key === choice.key))
      const room = Math.max(choice.room, ...fielded.map((sized) => sized.room))
      const mostOf = (id: string, max: number) =>
        Math.max(max, ...fielded.map((sized) => sized.options.find((option) => option.id === id)?.max ?? 0))
      const holds = (built: CatalogueUnit, held: Counts) =>
        built.choices.some(
          ({ key, options: chosen }) =>
            key === choice.key && options.every(({ id }) => (chosen.find((option) => option.id === id)?.count ?? 0) === (held[id] ?? 0)),
        )
      // Of equally few selections, the ones a key of the group reads as alone come first, so a set keeps each weapon on
      // the model its own key puts it on rather than the first option in ID order that also takes it.
      const own = new Set(
        [...found]
          .filter(([key]) => key.startsWith(`${choice.key}|`))
          .flatMap(([, translation]) =>
            'options' in translation
              ? Object.entries(translation.options).flatMap(([option, chosen]) => Object.keys(chosen).map((id) => `${option}|${id}`))
              : [],
          ),
      )
      const moves = movesFor(release, unit, owner, made).toSorted(
        (a, b) => Number(!own.has(`${a.option}|${a.choice}`)) - Number(!own.has(`${b.option}|${b.choice}`)),
      )
      const read: { held: Counts; selections: Record<string, Counts> }[] = []
      const failing: string[] = []
      const shape = (at: number, left: number, held: Counts) => {
        if (at === options.length) {
          const spread = { ...state.spreads, [choice.key]: Object.fromEntries(options.map(({ id }) => [id, held[id] ?? 0])) }
          const accepted = plain.flatMap(({ total, at: reference, errors }) => {
            const built = build({ ...state, spreads: spread }, total)
            return built && holds(built, held) && [...errorsOf(built)].every((error) => errors.has(error))
              ? [{ total, built, reference }]
              : []
          })
          if (!accepted.length) return
          const { built, reference } = accepted.find(({ total }) => total === from.size.models) ?? accepted[0]!
          const delta = difference(bagOf(built), bagOf(reference))
          const valid = (selections: Record<string, Counts>) =>
            accepted.every(({ total }) => {
              const before = problemsAt(made, total)
              return [...problemsAt(joined(made, selections), total)].every((problem) => before.has(problem))
            })
          const selections = delta.size ? selectionsFor(moves, delta, valid, false, room + 1) : {}
          const positive = Object.fromEntries(Object.entries(held).filter(([, n]) => n > 0))
          if (selections) read.push({ held: positive, selections })
          else failing.push(JSON.stringify(positive))
          return
        }
        const option = options[at]!
        for (let n = option.min; n <= Math.min(mostOf(option.id, option.max), left); n++)
          shape(at + 1, left - n, { ...held, [option.id]: n })
      }
      shape(0, room, {})
      if (failing.length) return `VS Data reads no selections for ${failing.length} sets BSData accepts, as ${failing[0]}`
      // Groups of many options held freely, as four support systems, would write a row for each of hundreds of sets.
      if (read.length > MOST_SETS) return `${read.length} sets, more than ${MOST_SETS}`
      // A set reads only the choices some set selects, so its options' other choices stay with the groups mapping them.
      const touched = new Set(
        read.flatMap(({ selections }) =>
          Object.entries(selections).flatMap(([option, chosen]) => Object.keys(chosen).map((id) => `${option}|${id}`)),
        ),
      )
      if (!touched.size) return 'no set takes a VS Data selection'
      const rows = read
        .map(({ held, selections }) => ({
          held,
          options: Object.fromEntries(
            Object.entries(joined(baseOptions, selections)).flatMap(([option, chosen]) => {
              const taken = Object.fromEntries(Object.entries(chosen).filter(([id, n]) => n !== 0 && touched.has(`${option}|${id}`)))
              return Object.keys(taken).length ? [[option, taken]] : []
            }),
          ),
        }))
        .toSorted((a, b) => byId(JSON.stringify(sorted(a.held)), JSON.stringify(sorted(b.held))))
      if (rows.some(({ options: chosen }) => Object.values(chosen).some((counts) => Object.values(counts).some((n) => n < 0))))
        return 'a set takes back a VS Data selection'
      const readAs = rows.map(({ options: chosen }) => JSON.stringify(sorted(chosen)))
      if (new Set(readAs).size !== readAs.length) return 'two sets read as the same VS Data selections'
      return rows
    }
    // The option a floor pick's unmade choice takes, where it is not the first fielding's.
    const floorBuilt = buildUnit(entryId, index, undefined, {}, { floor: true })
    const floor: Record<string, string | Counts> = {}
    for (const choice of floorBuilt?.choices ?? []) {
      if (isUnitCompositionChoice(choice)) continue
      const printed = base.choices.find(({ key }) => key === choice.key)
      if (choice.room === 1 && choice.chosen !== (printed?.chosen ?? '')) floor[choice.key] = choice.chosen
      const counts = Object.fromEntries(choice.options.filter(({ count }) => count > 0).map(({ id, count }) => [id, count]))
      const first = Object.fromEntries((printed?.options ?? []).filter(({ count }) => count > 0).map(({ id, count }) => [id, count]))
      if (choice.room > 1 && JSON.stringify(sorted(counts)) !== JSON.stringify(sorted(first))) floor[choice.key] = counts
    }
    if (Object.keys(floor).length) result.floor = floor
    // A choice is read against the unit it is made on, at the size it is made at: the first fielding, or for a choice
    // another opens, the unit with that one taken, whose selections it may take back.
    const visit = (
      from: CatalogueUnit,
      state: State,
      made: Readonly<Record<string, Counts>>,
      depth: number,
      beneath?: { path: string; known: ReadonlySet<string> },
    ) => {
      const fromBag = bagOf(from)
      const atFirstSize = from.size.models === base.size.models
      /** Each key read here with its choice, for checking keys of different choices together. */
      const together: { choice: string; key: string }[] = []
      for (const choice of from.choices) {
        if (choice.key in state.choices || choice.key in state.spreads) continue
        const composing = isUnitCompositionChoice(choice)
        // Beneath a choice, what the unit offered before is read where it was offered.
        const options = [
          ...choice.options.filter(
            (option) =>
              !enhancementIds.has(option.id) &&
              (!beneath || choice.key.startsWith(beneath.path) || !beneath.known.has(`${choice.key}|${option.id}`)),
          ),
          ...(floor[choice.key] === '' && choice.room === 1 ? [NOTHING] : []),
        ]
        for (const option of options) seen.add(`${choice.key}|${option.id}`)
        // A choice on a model the unit does not field yet is read once the choice above it adds one.
        if (
          from.choices.some((parent) =>
            parent.options.some((option) => !option.count && choice.key.startsWith(`${parent.key}/${option.id}/`)),
          )
        )
          continue
        // The reader counts a divided group from its first fielding at the unit's first size, so one only other sizes field
        // must start empty, or full of the one option it names as ordinary, as a ten-model Decimus Kill Team's two Gravis
        // Veterans' heavy bolters: that fielding holds none of it, so the reader adds a key for every place, the ordinary
        // option's changing nothing and each other's one place given up for it, as `taking` reads it.
        const unread =
          choice.room > 1 &&
          !atFirstSize &&
          choice.options.some(({ count }) => count > 0) &&
          !readsFromNone(choice, groupRoom(from, choice), base)
        const readings = options.flatMap((option) => {
          const key = `${choice.key}|${option.id}`
          if (key in result.choices || unmatched.has(key) || readWhole.has(key)) return []
          if (ordinary(from, choice, option)) return [{ key, option, state, built: from, delta: new Map<string, number>() }]
          if (unread) {
            unmatched.add(key)
            return []
          }
          const next = taking(from, state, choice, option)
          const built = build(next)
          if (!built) {
            unmatched.add(key)
            return []
          }
          // An option that brings a model is read against the unit grown by an ordinary model instead, the group held as
          // it was; a unit composition against the unit resized as it is.
          const reference =
            built.size.models === from.size.models
              ? from
              : composing
                ? build(state, built.size.models)
                : build(
                    {
                      ...state,
                      spreads: { ...state.spreads, [choice.key]: Object.fromEntries(choice.options.map(({ id, count }) => [id, count])) },
                    },
                    built.size.models,
                  )
          return [{ key, option, state: next, built, delta: difference(bagOf(built), reference ? bagOf(reference) : fromBag) }]
        })
        const owner = composing ? undefined : modelsNamed(choice.owner?.name, choice.owner?.profile)
        // Where every choice of a unit is one model's, the choices name no owner, as a Shining Spears squad's are all its
        // Exarch's, so the model the choice's key sits inside may claim it. No model claims a key of a collective group,
        // whose options share one capacity across the unit, whichever model the catalogue names; one hanging straight off a
        // model, as a Decimus Kill Team's Stalker Veteran's exchange rifle, shares it only among that model's copies, which
        // are all one VS Data model, so it is still that model's.
        const trail = choice.key.split('/').slice(0, -1)
        const group = index.definitions.get(choice.key.split('/').at(-1) ?? '')
        const holder = index.definitions.get(trail.at(-1) ?? '')
        const onModel = holder !== undefined && resolve(holder, index).type === 'model'
        const collective = Boolean(group && resolve(group, index).type === undefined && isCollectiveGroup(group, index)) && !onModel
        const pathOwner = composing || choice.owner || collective ? null : modelOwnerOf(trail, index)
        const pathModels = pathOwner ? modelsNamed(pathOwner.name, pathOwner.profile) : undefined
        /**
         * The ways to read a key of `option`, in order: as ever, every model it may be agreeing; then, where those disagree,
         * the models the catalogue points to, by more shared words or by the key's model, only where no other can read it.
         */
        const readersFor = (option: Option, prefer?: ReadonlySet<string>): Reader[] => {
          const first = owner ?? (isModel(option.id) ? modelsNamed(option.name) : undefined)
          const name = choice.owner?.name ?? (isModel(option.id) ? option.name : undefined)
          const narrowed = first && name ? mostSharedWords(unit.models, name, first) : undefined
          return [
            (target, valid, most) => translated(first, target, made, valid, most, prefer),
            ...(narrowed || pathModels
              ? [
                  (target: ReadonlyMap<string, number>, valid = (found: Record<string, Counts>) => validOn(made, found), most = MOST) =>
                    claimedRead(readsByName(first, target, made, valid, most, prefer), [narrowed, pathModels], collective),
                ]
              : []),
          ]
        }
        /**
         * The selections a key changing `delta` reads as. A divided group's option VS Data takes only uniformly is read by
         * its share of the whole group holding it.
         */
        const readChange = (option: Option, delta: ReadonlyMap<string, number>, prefer?: ReadonlySet<string>) => {
          const readers = readersFor(option, prefer)
          return (
            readers.reduce<Record<string, Counts> | null>((read, reader) => read ?? reader(delta), null) ??
            (choice.room > 1 && !composing
              ? readers.reduce<Record<string, Counts> | null>(
                  (read, reader) => read ?? uniformShare(choice, option, delta, reader, made, state, from),
                  null,
                )
              : null)
          )
        }
        const found = new Map<string, Translation>()
        for (const { key, option, delta } of readings) {
          const allegiance = unit.allegiances.get(same(option.name))
          if (allegiance) {
            found.set(key, { allegiance })
            continue
          }
          // Nothing changing is a reading for the option first fielded, a unit composition, or an option naming wargear
          // the unit already carries.
          const selections = delta.size
            ? readChange(option, delta)
            : ordinary(from, choice, option) || composing || fromBag.has(vsSpelling(option.name, vsKeys, unitId))
              ? {}
              : null
          if (selections) found.set(key, { options: selections })
          else {
            unmatched.add(key)
            if (process.env.OPTIONS_DEBUG)
              debug.push(`${unitId}\t${choice.name}: ${option.name}\t${JSON.stringify(Object.fromEntries(delta))}`)
          }
        }
        // Equally few selections otherwise tie by option ID. Where the tie is between two items VS Data names alike, that
        // picks the item, not just the option holding it, and can read a key into an option none of its group's other keys
        // reads into: the Votann characters' Ranged-weapons Autoch-pattern bolter, with no keyword, tied with the Pistols
        // bolter and read as the Pistol. Such a key is read again preferring the options the other keys of its group read in
        // this visit read into (as first read, a withdrawn key held unmatched left out; a key an earlier visit read is not
        // among them, so a group read alone keeps its ID order), and takes that reading where it stays within them and
        // takes other items. A tie between options offering the same item, as a Skyrunner's Star Lance under both melee
        // and ranged weapons, changes no item and stays as first read, as the map holds it.
        const firstRead = new Map(found)
        /** The items selections take, whatever options hold them. */
        const itemsOf = (selections: Readonly<Record<string, Counts>>) => {
          const items: Counts = {}
          for (const chosen of Object.values(selections))
            for (const [id, n] of Object.entries(chosen)) if (n) items[id] = (items[id] ?? 0) + n
          return JSON.stringify(sorted(items))
        }
        for (const { key, option, delta } of readings) {
          const translation = firstRead.get(key)
          if (!delta.size || !translation || !('options' in translation)) continue
          const others = new Set(
            [...firstRead].flatMap(([other, read]) =>
              other !== key && !heldUnmatched.has(other) && 'options' in read ? Object.keys(read.options) : [],
            ),
          )
          const within = (selections: Readonly<Record<string, Counts>>) => Object.keys(selections).every((id) => others.has(id))
          if (!others.size || within(translation.options)) continue
          const again = readChange(option, delta, others)
          if (again && within(again) && itemsOf(again) !== itemsOf(translation.options)) {
            found.set(key, { options: again })
            if (process.env.OPTIONS_DEBUG)
              debug.push(`${unitId}\t${choice.name}: ${option.name}\ttie read within its group\t${JSON.stringify(again)}`)
          }
        }
        for (const key of found.keys())
          if (heldUnmatched.has(key)) {
            found.delete(key)
            unmatched.add(key)
          }
        const bad = choice.room > 1 ? refused(choice, found, made, state, from) : new Set<string>()
        // A slot or set reading that would read a withdrawn key held unmatched is refused too, so it never maps that key back.
        const withoutHeld = <T>(read: T[] | string | undefined, optionsOf: (read: T[]) => string[]) =>
          Array.isArray(read) && optionsOf(read).some((optionId) => heldUnmatched.has(`${choice.key}|${optionId}`))
            ? 'it reads a withdrawn key held unmatched'
            : read
        // A group refused key by key is read slot by slot where it can be, every key of it then read by its slots alone.
        const slots = withoutHeld(
          bad.size && atFirstSize && !composing ? slotsOf(choice, readings, owner, made, state, from) : undefined,
          slottedOptions,
        )
        // Otherwise set by set, at the top of the unit only, where a set's selections are the group's alone.
        const sets = withoutHeld(
          bad.size && atFirstSize && !composing && !beneath && !Array.isArray(slots)
            ? setsOf(choice, owner, made, state, from, found)
            : undefined,
          setOptions,
        )
        if (Array.isArray(sets)) {
          ;(result.sets ??= {})[choice.key] = sets
          tally.sets++
          const read = new Set(setOptions(sets).map((optionId) => `${choice.key}|${optionId}`))
          for (const { key } of readings) {
            found.delete(key)
            if (read.has(key)) {
              readWhole.add(key)
              unmatched.delete(key)
            } else unmatched.add(key)
          }
          if (process.env.OPTIONS_DEBUG) debug.push(`${unitId}\t${choice.name}: sets\t${JSON.stringify(sets)}`)
        } else if (Array.isArray(slots)) {
          ;(result.slots ??= {})[choice.key] = slots
          tally.slotted++
          const read = new Set(slottedOptions(slots).map((optionId) => `${choice.key}|${optionId}`))
          for (const { key } of readings) {
            found.delete(key)
            if (read.has(key)) {
              readWhole.add(key)
              unmatched.delete(key)
            } else unmatched.add(key)
          }
          if (process.env.OPTIONS_DEBUG) debug.push(`${unitId}\t${choice.name}: slotted\t${JSON.stringify(slots)}`)
        } else
          for (const key of bad) {
            found.delete(key)
            unmatched.add(key)
            if (process.env.OPTIONS_DEBUG)
              debug.push(
                `${unitId}\t${choice.name}: refused\t${key}${slots ? `\tnot slotted: ${slots}` : ''}${sets ? `\tno sets: ${sets}` : ''}`,
              )
          }
        for (const [key, translation] of found) {
          result.choices[key] = translation
          if ('options' in translation && Object.keys(translation.options).length) together.push({ choice: choice.key, key })
        }
        for (const { key, option, state: next, built } of readings) {
          const translation = found.get(key)
          if (ordinary(from, choice, option) || (translation && 'allegiance' in translation) || (!composing && depth >= DEPTH)) continue
          visit(
            built,
            next,
            joined(made, translation && 'options' in translation ? translation.options : {}),
            composing ? depth : depth + 1,
            {
              path: `${choice.key}/${option.id}/`,
              known: new Set(from.choices.flatMap((offered) => offered.options.map(({ id }) => `${offered.key}|${id}`))),
            },
          )
        }
      }
      // Two keys of different choices made together must still make a unit VS Data's checker accepts, at each size BSData's
      // checker accepts them together, as `refused` reads a group: a pair BSData refuses at a size, as two special weapons
      // in a squad too small for both, says nothing against either key there.
      // Two keys no one build takes together, as an option and one beneath another option of the same pick-one choice, are
      // never checked together.
      const built = new Map(
        from.choices.map((choice) => [choice.key, { room: choice.room, options: new Set(choice.options.map(({ id }) => id)) }]),
      )
      const choiceOf = (choice: string) => built.get(choice)
      const errorsOf = (fielded: CatalogueUnit) =>
        new Set(evaluate([fielded.selection], index).errors.map((error) => `${error.entryId}|${error.message}`))
      /** Whether BSData's checker accepts the unit at `total` with both keys taken, raising nothing it does there without. */
      const bsdataAcceptsAt = (keys: readonly { choice: string; key: string }[], total: number) => {
        const at = total === from.size.models ? from : build(state, total)
        if (!at) return false
        let next = state
        for (const { choice: choiceKey, key } of keys) {
          const choice = at.choices.find((offered) => offered.key === choiceKey)
          const optionId = key.slice(choiceKey.length + 1)
          const option = optionId === '' ? NOTHING : choice?.options.find(({ id }) => id === optionId)
          if (!choice || !option) return false
          next = taking(at, next, choice, option)
        }
        const both = build(next, total)
        // The build lets go of a choice another closes rather than reporting it, and can trim a spread the other key leaves
        // less room for, so a build no longer holding both keys as taken, at `total`, is no pick BSData accepts. A spread
        // is compared count by count even where the group is left one place, and the size is read from the final tree,
        // since a defaulted composition can add a model after `size` is read.
        const held = (choiceKey: string, optionId: string) => {
          const choice = both?.choices.find((offered) => offered.key === choiceKey)
          if (!choice) return false
          const spread = next.spreads[choiceKey]
          return spread
            ? Object.entries(spread).every(([id, n]) => (choice.options.find((option) => option.id === id)?.count ?? 0) === n)
            : choice.chosen === optionId
        }
        if (!both || sizeOf(both.selection, index).models !== total) return false
        if (!keys.every(({ choice, key }) => held(choice, key.slice(choice.length + 1)))) return false
        const before = errorsOf(at)
        return [...errorsOf(both)].every((error) => before.has(error))
      }
      const refusedTogether = new Set<string>()
      for (const [at, one] of together.entries())
        for (const other of together.slice(at + 1)) {
          if (one.choice === other.choice || refusedTogether.has(one.key) || refusedTogether.has(other.key)) continue
          if (!takenTogether(one.key, other.key, choiceOf)) continue
          const selections = joined(
            (result.choices[one.key] as { options: Record<string, Counts> }).options,
            (result.choices[other.key] as { options: Record<string, Counts> }).options,
          )
          if (sizes.every((total) => unevenOnly(made, selections, [total]) || !bsdataAcceptsAt([one, other], total))) continue
          refusedTogether.add(one.key)
          refusedTogether.add(other.key)
          if (process.env.OPTIONS_DEBUG) debug.push(`${unitId}\trefused together\t${one.key} ${other.key}`)
        }
      for (const key of refusedTogether) {
        delete result.choices[key]
        unmatched.add(key)
      }
    }
    visit(base, { choices: {}, spreads: {} }, made0, 0)
    // Choices only other sizes field are read there.
    for (const total of sizesOf(base)) {
      const sized = total === base.size.models ? null : buildUnit(entryId, index, total)
      if (sized) visit(sized, { choices: {}, spreads: {} }, made0, 0)
    }
    // Every key a pick can hold is mapped or listed: those of each size, and of one choice made at each, however made.
    const reached = (built: CatalogueUnit | null) => {
      for (const choice of built?.choices ?? [])
        for (const option of choice.options) if (!enhancementIds.has(option.id) && option.max > 0) seen.add(`${choice.key}|${option.id}`)
    }
    for (const total of sizesOf(base)) {
      const sized = buildUnit(entryId, index, total)
      reached(sized)
      for (const choice of sized?.choices ?? [])
        for (const option of choice.options) {
          if (enhancementIds.has(option.id) || option.id === choice.chosen) continue
          const held = Object.fromEntries(choice.options.filter(({ count }) => count > 0).map(({ id, count }) => [id, count]))
          reached(
            choice.room === 1
              ? buildUnit(entryId, index, total, { [choice.key]: option.id })
              : buildUnit(entryId, index, total, {}, { spreads: { [choice.key]: { ...held, [option.id]: option.count + 1 } } }),
          )
        }
    }
    for (const key of seen)
      if (!(key in result.choices) && !unmatched.has(key) && !readWhole.has(key)) {
        unmatched.add(key)
        tally.unreached++
      }
    for (const key of Object.keys(result.choices)) unmatched.delete(key)
    result.unmatched = [...unmatched].toSorted(byId)
    tally.unmatched += result.unmatched.length
    if (result.base === 'unmatched') tally.baseUnmatched++
    else if (result.base) tally.base++
    if (result.floor) tally.floors++
    for (const translation of Object.values(result.choices))
      if ('allegiance' in translation) tally.allegiances++
      else if (Object.keys(translation.options).length) tally.mapped++
      else tally.noChange++
    out[mapKey] = result
  }
}

console.log({ ...tally, choices: tally.mapped + tally.noChange + tally.allegiances + tally.unmatched })
console.log(`Read for the current rules version only; not covered (${uncovered.length}):\n  ${uncovered.join('\n  ')}`)
if (process.env.OPTIONS_DEBUG) fs.writeFileSync(process.env.OPTIONS_DEBUG, debug.join('\n'))
// Frozen like the other maps: `writeAllowlisted` takes only reviewed fills and never changes a held value. A key a reviewed
// change withdrew stays unmatched, and a datasheet `units.json` moves to a unit this run cannot read derives as one whose
// picks don't translate.
for (const [entryId, held] of Object.entries(frozen)) {
  const unit = unitsMap[entryId]
  const found = out[entryId]
    ? keepWithdrawn(out[entryId], held, withdrawn[entryId] ?? [])
    : unit && unit !== held.unit
      ? { unit, base: 'unmatched' as const, ...(held.floor ? { floor: held.floor } : {}), choices: {}, unmatched: [] }
      : undefined
  if (!found) continue
  // The floor is BSData's alone, so a moved or opened entry keeps it.
  if (JSON.stringify(sorted(held.floor)) !== JSON.stringify(sorted(found.floor)))
    throw new Error(`options: ${entryId} floor is frozen as ${JSON.stringify(held.floor)}; this run names ${JSON.stringify(found.floor)}`)
  out[entryId] = found
}
// `models.json` places a datasheet's model kinds on its unit's models, so a move of a datasheet it holds rows for stops the run.
const models = legacyModelsSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../catalogue/legacy-ids/models.json'), 'utf8')),
).units
const orphaned = Object.entries(models).flatMap(([entryId, held]) =>
  out[entryId] && out[entryId].unit !== held.unit
    ? [`${entryId} holds model kinds of ${held.unit}; units.json moves it to ${out[entryId].unit}`]
    : [],
)
if (orphaned.length) throw new Error(`models: ${orphaned.join('; ')}`)
const { pending, kept, errors, conflicts, written } = writeAllowlisted({
  file,
  allowlistFile: path.join(import.meta.dirname, '../catalogue/legacy-ids/options-allowlist.json'),
  frozen,
  derived: out,
  write: process.argv.includes('--write'),
})
console.log(`${pending.length} derived changes pending review, not written:`)
for (const line of pending) console.log(`  ${line}`)
console.log(`${kept.length} held values this run does not derive, kept:`)
for (const line of kept) console.log(`  ${line}`)
if (conflicts.length) {
  console.error(`${conflicts.length} held values this run derives otherwise; options.json is unchanged:`)
  for (const line of conflicts) console.error(`  ${line}`)
}
if (errors.length) {
  console.error(`${errors.length} listed fills refused; options.json is unchanged:`)
  for (const line of errors) console.error(`  ${line}`)
}
if (conflicts.length || errors.length) process.exitCode = 1
else if (written) execFileSync('pnpm', ['exec', 'oxfmt', file], { stdio: 'inherit' })
else console.log('Dry run: options.json is unchanged. Pass --write to write the allowlisted fills.')
