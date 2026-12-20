import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { type CatalogueIndex, resolve } from '../../src/core/catalogue'
import { battleSizeSelection, evaluate, type Selection } from '../../src/core/evaluate'
import { buildUnit } from '../../src/core/roster'
import { vsPickedUnit } from '../../src/core/vsDataBuild'
import { hasWarlordToggle } from '../../src/core/unitChoices'
import { wargearOf } from '../../src/core/wargear'
import { wargearKey } from '../../src/core/wargearNames'
import { leaves, vsModelCount, vsSpelling, withoutBsdataExtras, withoutCarried } from '../../src/shared/wargearSpellings'
import { same } from '../../src/shared/vsDataModelNames'
import { vsModels } from '../../src/shared/importedVsPicks'
import type { Counts, VsDataDefinitions } from '../../src/core/vsDataConstruction'
import { checkVsUnit, type VsRoster, type VsRosterUnit } from '../../src/core/vsDataRoster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../../src/shared/pricing'
import { rosterDetachments } from '../../src/shared/rosterDetachments'
import type { PriceInput } from '../../src/contracts/schemas'

type Price = NonNullable<ReturnType<typeof calculateRosterPrice>>
type PricedUnit = Price['units'][number]

const mapSchema = z.object({ ids: z.record(z.string(), z.string()), allegiances: z.record(z.string(), z.string()).optional() })
const mapOf = (name: string) =>
  mapSchema.parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `../../catalogue/legacy-ids/${name}.json`), 'utf8')))
export const legacyIds = () => {
  const units = mapOf('units')
  return {
    books: mapOf('books').ids,
    detachments: mapOf('detachments').ids,
    units: units.ids,
    /** The allegiance a datasheet's own identity implies (one Soul Grinder datasheet per god), keyed as `units` is. */
    unitAllegiances: units.allegiances ?? {},
    enhancements: mapOf('enhancements').ids,
  }
}
export type LegacyIds = ReturnType<typeof legacyIds>

const add = (bag: Map<string, number>, key: string, n: number) => {
  const next = (bag.get(key) ?? 0) + n
  if (next) bag.set(key, next)
  else bag.delete(key)
}

/**
 * The fewest VS Data option selections whose changes add up to `delta` and that VS Data's checker accepts for the unit,
 * or null when none do within the search budget.
 */
function selectionsFor(
  definitions: VsDataDefinitions,
  read: VsRosterUnit,
  delta: ReadonlyMap<string, number>,
  army: string,
): Record<string, Counts> | null {
  const moves = definitions.optionsOf(read.unit).flatMap((option) =>
    option.data.choices.map((choice) => {
      const change = new Map<string, number>()
      leaves(definitions, choice, 1, change)
      for (const [id, n] of Object.entries(option.data.replaces ?? {})) leaves(definitions, id, -n, change)
      return { option: option.id, choice, change }
    }),
  )
  const selectionsOf = (taken: typeof moves) => {
    const selections: Record<string, Counts> = {}
    for (const { option, choice } of taken) (selections[option] ??= {})[choice] = (selections[option]?.[choice] ?? 0) + 1
    return selections
  }
  const legal = (selections: Record<string, Counts>) => {
    let fine = true
    checkVsUnit(
      definitions,
      { ...read, options: selections },
      (code) => {
        if (code.startsWith('option')) fine = false
      },
      army,
    )
    return fine
  }
  let best: Record<string, Counts> | null = null
  let size = Infinity
  let budget = 200_000
  const walk = (from: number, rest: Map<string, number>, taken: typeof moves) => {
    if (budget-- < 0 || taken.length >= size) return
    if (!rest.size) {
      const selections = selectionsOf(taken)
      if (legal(selections)) {
        best = selections
        size = taken.length
      }
      return
    }
    for (let at = from; at < moves.length; at++) {
      const { change } = moves[at]!
      if (![...change].some(([key, n]) => n > 0 && (rest.get(key) ?? 0) > 0)) continue
      const next = new Map(rest)
      for (const [key, n] of change) add(next, key, -n)
      walk(at, next, [...taken, moves[at]!])
    }
  }
  walk(0, new Map(delta), [])
  return best
}

/** What the catalogue's own checks report of one built unit in its roster, beyond what they report of the roster alone. */
export function catalogueUnitErrors(index: CatalogueIndex, roster: readonly Selection[], primaryCatalogueId: string, unit: Selection) {
  const said = (selections: readonly Selection[]) =>
    evaluate(selections, index, { primaryCatalogueId }).errors.map((error) => `${error.entryName} ${error.message}`)
  const before = new Set(said(roster))
  return said([...roster, unit]).filter((error) => !before.has(error))
}

/** How many models of each kind (catalogue model ID, with its name) the built unit fields. */
export function modelKinds(selection: Selection, index: CatalogueIndex) {
  const found = new Map<string, { name: string; count: number }>()
  const addKind = (id: string, name: string, count: number) => found.set(id, { name, count: (found.get(id)?.count ?? 0) + count })
  const walk = (node: Selection, carried: number) => {
    for (const child of node.selections ?? []) {
      const definition = index.definitions.get(child.id)
      const target = definition && resolve(definition, index)
      const count = (child.count ?? 1) * carried
      if (target?.type === 'model') addKind(child.id, definition?.name ?? target.name ?? '', count)
      walk(child, target?.type === 'model' ? 1 : count)
    }
  }
  const root = index.definitions.get(selection.id)
  const target = root && resolve(root, index)
  if (target?.type === 'model') addKind(selection.id, root?.name ?? target.name ?? '', selection.count ?? 1)
  walk(selection, 1)
  return found
}

/** The built unit's model total, and how many models of a `same` name it fields. */
export function selectionModelCount(selection: Selection, index: CatalogueIndex) {
  const kinds = [...modelKinds(selection, index).values()]
  return {
    total: kinds.reduce((n, kind) => n + kind.count, 0),
    count: (name: string) => kinds.reduce((n, kind) => n + (same(kind.name) === name ? kind.count : 0), 0),
  }
}

/** How many models of each name the built unit fields. */
export function modelsByName(selection: Selection, index: CatalogueIndex) {
  const found = new Map<string, number>()
  for (const { name, count } of modelKinds(selection, index).values()) add(found, same(name), count)
  return found
}

export type ReadGap = { unit?: number; reason: string }

/**
 * A saved roster as a VS Data roster: its book, Detachments and datasheets through the frozen maps, and each unit's
 * models, wargear, Enhancement, Warlord and allegiance read from the unit Praetorium builds today, its wargear as the
 * fewest VS Data selections that give exactly the same items.
 */
export function vsRosterOf(
  input: PriceInput,
  price: Price,
  loaded: LoadedCatalogue,
  definitions: VsDataDefinitions,
  ids: LegacyIds,
  edition: string | null,
): { roster: VsRoster | null; keys?: number[]; gaps: ReadGap[] } {
  const key = (map: Record<string, string>, id: string) => (edition ? map[`${edition}~${id}`] : undefined) ?? map[id]
  const book = input.catalogueId.slice(input.catalogueId.indexOf('~') + 1)
  const faction = key(ids.books, book)
  const gaps: ReadGap[] = []
  if (!faction) return { roster: null, gaps: [{ reason: `book ${book} has no VS Data faction` }] }
  const detachments = input.detachmentIds.flatMap((id) => {
    const found = key(ids.detachments, id)
    if (!found) gaps.push({ reason: `detachment ${id} has no VS Data detachment` })
    return found ? [found] : []
  })
  const battleSize = definitions.all('battle-size').find((size) => size.data.points === input.limit)?.id
  const roster = [
    ...[battleSizeSelection(loaded.index, input.limit)].flatMap((selection) => (selection ? [selection] : [])),
    ...rosterDetachments(loaded, input.catalogueId, input.detachmentIds).selections,
  ]
  const keys: number[] = []
  const units = price.units.flatMap((priced): VsRosterUnit[] => {
    const pick = input.units[priced.key]!
    const unit = key(ids.units, `${book}/${pick.entryId}`) ?? key(ids.units, pick.entryId)
    const at = priced.key
    if (!unit || !definitions.get('unit', unit)) {
      gaps.push({
        unit: at,
        reason: !unit
          ? `datasheet ${priced.name} has no VS Data unit`
          : definitions.unavailable.has(unit)
            ? `unit ${unit} is not in this rules version`
            : `unit ${unit} has no VS Data definition`,
      })
      return []
    }
    // Read as saved, without `vsPickIn`, which reads one this rules version no longer holds as its catalogue choices: once
    // no catalogue is left to fall back to, that refusal is what players meet, so the gate surfaces it.
    if (pick.vs) {
      keys.push(at)
      return [vsPickedUnit(unit, pick.vs)]
    }
    const built = buildUnit(pick.entryId, loaded.index, pick.models, pick.choices, {
      primaryCatalogueId: input.catalogueId,
      mustering: true,
      roster,
      spreads: pick.spreads,
      toggles: pick.toggles,
      floor: pick.floor,
    })
    if (!built) {
      gaps.push({ unit: at, reason: `${priced.name} does not build` })
      return []
    }
    const models = vsModels(definitions, unit, modelsByName(built.selection, loaded.index), priced.size.models)
    if (!models) gaps.push({ unit: at, reason: `${priced.name}: model counts unreadable` })
    const read: VsRosterUnit = { unit, ...(models ? { models } : {}) }
    const special = specialOf(priced, detachments, ids, key)
    if (special.enhancement) read.enhancement = special.enhancement
    for (const missing of special.missing)
      gaps.push({ unit: at, reason: `${priced.name}: enhancement ${missing} has no VS Data enhancement` })
    const allegiances = new Map(
      (definitions.get('unit', unit)!.data.allegiances ?? []).flatMap((offer) =>
        offer.choices.map((id) => [same(definitions.get('allegiance', id)?.name ?? id), id] as const),
      ),
    )
    const allegiance = priced.choices
      .flatMap((choice) => choice.options.filter((option) => option.count > 0).map((option) => allegiances.get(same(option.name))))
      .find(Boolean)
    if (allegiance) read.allegiance = allegiance
    if (hasWarlordToggle(priced.toggles)) {
      const characters = definitions.modelsOf(unit).filter((model) => model.data.max === 1)
      read.warlord = (characters.length === 1 ? characters[0] : definitions.modelsOf(unit)[0])?.id
    }
    const options = wargearSelections(definitions, read, built.selection, loaded.index, special.names, faction)
    if (options === null) gaps.push({ unit: at, reason: `${priced.name}: wargear has no VS Data selections` })
    else if (Object.keys(options).length) read.options = options
    keys.push(at)
    return [read]
  })
  return { roster: { faction, detachments, ...(battleSize ? { battleSize } : {}), units }, keys, gaps }
}

/**
 * The unit's Enhancement and Detachment upgrades as VS Data names them, the names of every special it holds, which are not
 * wargear, and `filed`, each one's VS Data ID by the name the priced unit lists it under.
 */
export function specialOf(
  priced: PricedUnit,
  detachments: readonly string[],
  ids: LegacyIds,
  key: (map: Record<string, string>, id: string) => string | undefined,
) {
  const names = new Set([...priced.enhancements, ...priced.upgrades].map((name) => wargearKey(name)))
  const missing: string[] = []
  const enhancements: string[] = []
  const filed = new Map<string, string>()
  for (const choice of priced.choices) {
    if (!('kind' in choice) || !choice.kind) continue
    for (const option of choice.options.filter((candidate) => candidate.count > 0)) {
      names.add(wargearKey(option.name))
      const found = detachments.map((detachment) => key(ids.enhancements, `${detachment}/${option.id}`)).find(Boolean)
      if (found) {
        enhancements.push(found)
        filed.set(option.name, found)
      } else missing.push(option.name)
    }
  }
  return { enhancement: enhancements[0], enhancements, names, missing, filed }
}

/** The VS Data selections that give the built unit's wargear, Enhancements left out, against its models' own. */
function wargearSelections(
  definitions: VsDataDefinitions,
  read: VsRosterUnit,
  selection: Selection,
  index: CatalogueIndex,
  specials: ReadonlySet<string>,
  army: string,
) {
  const base = new Map<string, number>()
  const counts = read.models ?? {}
  for (const model of definitions.modelsOf(read.unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (counts[model.id] ?? model.data.min), base)
  for (const [id, n] of Object.entries(definitions.get('unit', read.unit)?.data.wargear ?? {})) leaves(definitions, id, n, base)
  const known = new Set(base.keys())
  for (const option of definitions.optionsOf(read.unit))
    for (const choice of option.data.choices) {
      const into = new Map<string, number>()
      leaves(definitions, choice, 1, into)
      for (const name of into.keys()) known.add(name)
    }
  const bag = new Map<string, number>()
  for (const { name, count } of wargearOf(selection, index)) {
    if (specials.has(wargearKey(name))) continue
    add(bag, vsSpelling(name, known, read.unit), count)
  }
  withoutCarried(bag, known)
  const fielded = vsModelCount(definitions, read.unit, read.models)
  withoutBsdataExtras(bag, read.unit, fielded.total, fielded.count)
  const delta = new Map(bag)
  for (const [name, n] of base) add(delta, name, -n)
  return delta.size ? selectionsFor(definitions, read, delta, army) : {}
}

/**
 * Each of the unit's combined VS Data items by the key of its name, as a BSData item so named is that item's parts (a
 * Triarch Praetorian's particle caster and voidblade).
 */
export const combinedWargear = (definitions: VsDataDefinitions, unit: string) =>
  new Map(
    [
      ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
      ...Object.keys(definitions.get('unit', unit)?.data.wargear ?? {}),
      ...definitions.optionsOf(unit).flatMap((option) => option.data.choices),
    ].flatMap((id) => {
      const item = definitions.get('wargear', id)
      return item && Object.keys(item.data.includes ?? {}).length ? [[wargearKey(item.name), id] as const] : []
    }),
  )

/**
 * VS Data's model counts with each kind it fixes at one and the pick leaves empty taking a model from a kind fielding more
 * than its most: one of a BSData selection read as that kind whose item counts all divide evenly by its models, which
 * stands for them all carrying the same wargear as BSData puts differently armed models in separate selections, every
 * item of it the single kind's own or one its options give, and the moves with the wargear each moved model carries.
 * Null where no such model is left for one.
 */
export function withSingles(
  definitions: VsDataDefinitions,
  unit: string,
  counts: Counts,
  total: number,
  held: readonly { kind: string | undefined; count: number; bag: Map<string, number> }[],
) {
  const next = { ...counts }
  const moved: { from: string; to: string; bag: Map<string, number> }[] = []
  const kinds = definitions.modelsOf(unit)
  const most = (id: string) => {
    const model = kinds.find((kind) => kind.id === id)!
    return (model.data.bySize?.find((row) => row.size === total) ?? model.data).max
  }
  const movable = held.flatMap(({ kind, count, bag }) =>
    kind && [...bag.values()].every((n) => n % count === 0)
      ? [{ kind, left: count, bag: new Map([...bag].map(([item, n]) => [item, n / count])) }]
      : [],
  )
  for (const single of kinds) {
    const { min, max } = single.data.bySize?.find((row) => row.size === total) ?? single.data
    if (min !== 1 || max !== 1 || next[single.id]) continue
    const allowed = new Map<string, number>()
    for (const [id, n] of Object.entries(single.data.wargear)) leaves(definitions, id, n, allowed)
    for (const option of definitions.optionsOf(unit))
      if (option.data.carrier === single.id) for (const choice of option.data.choices) leaves(definitions, choice, 1, allowed)
    const from = movable.find(
      (model) => model.left && next[model.kind]! > most(model.kind) && [...model.bag.keys()].every((item) => allowed.has(item)),
    )
    if (!from) return null
    from.left--
    next[from.kind]!--
    next[single.id] = 1
    moved.push({ from: from.kind, to: single.id, bag: from.bag })
  }
  return { counts: next, moved }
}
