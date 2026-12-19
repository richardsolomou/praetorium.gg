import { remember } from '../core/collections'
import { type LegacyOptions, legacyOptionSelections } from '../core/legacyIds'
import type { buildUnit, RosterPick, VsPick } from '../core/roster'
import { builtPickSelections } from '../core/rosterSelections'
import { hasWarlordToggle } from '../core/unitChoices'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsUnitProblems } from '../core/vsDataUnit'
import { wargearKey } from '../core/wargearNames'
import type { VsLoaded } from './vsLoaded'
import type { calculateRosterPrice } from './pricing'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { same } from './vsDataModelNames'
import { isVsNative, vsArmyOf } from './vsDataPicks'
import { inBook } from './vsDataPoints'
import { ARTICLE, vsKnownWargear, vsSpelling, withoutBsdataExtras, withoutCarried } from './wargearSpellings'

/**
 * The frozen per-choice map, the allegiance each datasheet implies (`units.json`) and the BSData entries that are models
 * (`entry-names.json`), which turn a BSData pick, or a list spelled in BSData's names, into VS Data's.
 */
export type ImportVsMaps = { options: LegacyOptions; allegiances: Readonly<Record<string, string>>; models: ReadonlySet<string> }

type Price = NonNullable<ReturnType<typeof calculateRosterPrice>>
type PricedUnit = Price['units'][number]
type List = { catalogueId: string; detachmentIds: readonly string[] }

const knownOf = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()

/**
 * A priced unit's wargear as VS Data spells it, through the reviewed spellings against its VS Data unit's own wargear
 * for a catalogue pick, without its allegiance: what stays the same when a unit moves onto VS Data.
 */
export function vsSpelledWargear(
  loaded: VsLoaded,
  catalogueId: string,
  unit: PricedUnit,
  pick: RosterPick,
  allegiance: string | null | undefined,
) {
  const definitions = vsDefinitionsOf(loaded)
  const id = vsUnitIdOf(loaded, catalogueId, unit.entryId)
  const known =
    definitions && id
      ? remember(
          remember(knownOf, definitions, () => new Map()),
          id,
          () => vsKnownWargear(definitions, id),
        )
      : new Set<string>()
  const named = allegiance && same(definitions?.get('allegiance', allegiance)?.name ?? allegiance)
  const wargear = new Map<string, number>()
  for (const piece of unit.wargear) {
    // An allegiance is no wargear, though a VS pick's roster line names it beside its wargear, as BSData names a mark.
    if (named && same(piece.name).endsWith(named)) continue
    const key = pick.vs ? wargearKey(piece.name).replace(ARTICLE, '') : vsSpelling(piece.name, known, id)
    wargear.set(key, (wargear.get(key) ?? 0) + piece.count)
  }
  if (!pick.vs) {
    withoutCarried(wargear, known)
    if (id) withoutBsdataExtras(wargear, id, unit.size.models, pricedModelCount(unit))
  }
  return [...wargear].map(([key, count]) => `${count}x ${key}`).toSorted()
}

/** How many models of a `same` name the priced unit fields, a model a choice adds by that option's name. */
export function pricedModelCount(unit: PricedUnit) {
  return (name: string) =>
    unit.models.reduce(
      (total, kind) =>
        total +
        kind.members.reduce((n, member) => {
          const option = member.choiceKey
            ? unit.choices.find((choice) => choice.key === member.choiceKey)?.options.find((held) => held.id === member.id)
            : undefined
          if (same(option?.name ?? kind.name) !== name) return n
          return n + (member.choiceKey ? (option?.count ?? 0) : member.baseCount)
        }, 0),
      0,
    )
}

/** How many models of each kind the priced unit fields, by `same` name. */
function kindsOf(unit: PricedUnit) {
  const countOf = (choiceKey: string, optionId: string) =>
    unit.choices.find((choice) => choice.key === choiceKey)?.options.find((option) => option.id === optionId)?.count ?? 0
  const kinds = new Map<string, number>()
  for (const kind of unit.models) {
    const n = kind.members.reduce(
      (total, member) => total + (member.choiceKey ? countOf(member.choiceKey, member.id) : member.baseCount),
      0,
    )
    if (n > 0) kinds.set(same(kind.name), (kinds.get(same(kind.name)) ?? 0) + n)
  }
  return kinds
}

/**
 * VS Data's model counts for a unit of `total` models: by name where they tell, counting `placed` (VS Data model → count,
 * which `placeModelKinds` reads through `models.json`), else its fixed models and its one variable model.
 */
export function vsModels(
  definitions: VsDataDefinitions,
  unit: string,
  named: ReadonlyMap<string, number>,
  total: number,
  placed: ReadonlyMap<string, number> = new Map(),
) {
  const models = definitions.modelsOf(unit)
  const byName = new Map(models.map((model) => [same(model.name), model]))
  const counts: Record<string, number> = Object.fromEntries(models.map((model) => [model.id, 0]))
  let matched = 0
  for (const [id, count] of placed) {
    if (!(id in counts)) return null
    counts[id]! += count
    matched += count
  }
  for (const [name, count] of named) {
    const model = byName.get(name)
    if (!model) continue
    counts[model.id] = (counts[model.id] ?? 0) + count
    matched += count
  }
  if (matched === total) return counts
  const bounds = models.map((model) => ({ id: model.id, ...(model.data.bySize?.find((row) => row.size === total) ?? model.data) }))
  const variable = bounds.filter(({ min, max }) => min !== max)
  const fixed = bounds.filter(({ min, max }) => min === max).reduce((sum, { min }) => sum + min, 0)
  if (variable.length > 1) return null
  return Object.fromEntries(bounds.map((model) => [model.id, model === variable[0] ? total - fixed : model.min]))
}

/**
 * A catalogue unit's model kinds (catalogue model ID → name and count) split for `vsModels`: those `models.json` places on
 * a VS Data model, by that model, and every other by its name.
 */
export function placeModelKinds(
  kinds: ReadonlyMap<string, { name: string; count: number }>,
  frozen: Readonly<Record<string, string>> = {},
) {
  const named = new Map<string, number>()
  const placed = new Map<string, number>()
  for (const [id, { name, count }] of kinds) {
    const model = frozen[id]
    if (model) placed.set(model, (placed.get(model) ?? 0) + count)
    else named.set(same(name), (named.get(same(name)) ?? 0) + count)
  }
  return { named, placed }
}

/** The model that holds a VS pick's Warlord: the unit's Character model, else its one model of a kind, as VS Data's checker reads it. */
function vsWarlordModel(definitions: VsDataDefinitions, unit: string) {
  const kinds = definitions.modelsOf(unit)
  return (
    kinds.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
    kinds.find((model) => model.data.max === 1) ??
    kinds[0]
  )?.id
}

/** The Warlord model of a VS pick of `entryId` in a list of `catalogueId`. */
export function vsWarlordOf(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  return definitions && unit ? vsWarlordModel(definitions, unit) : undefined
}

/**
 * A datasheet as the catalogue builds it: with the entry alone, its first fielding, which a BSData pick's choices are read
 * against; with a size, choices and context, a pick, whose tree says how many copies a one-option choice is made for.
 */
export type Fielding = (
  entryId: string,
  models?: number,
  choices?: Parameters<typeof buildUnit>[3],
  context?: Parameters<typeof buildUnit>[4],
) => ReturnType<typeof buildUnit>

/**
 * Why an imported catalogue pick stays one rather than coming in as a VS pick, for the corpus tools to count:
 * `no-vs-data` where the import has no VS Data or frozen maps to read it by, `unbuilt` where pricing builds no unit of it,
 * `not-native` where the builder doesn't add its datasheet by VS Data, `unmapped` where the frozen per-choice map has no
 * entry for it, `unread` where the map can't read its choices or models, `refused` where VS Data's checker refuses what it
 * read, `enhancement` where its Enhancement is filed under no one VS Data Enhancement, `priced` where VS Data prices it to
 * other points, models, Enhancements or wargear than the catalogue, `list` where the list's picks never settle, and
 * `size` where the datasheet no longer fields its printed size.
 */
export const IMPORT_FALLBACKS = [
  'no-vs-data',
  'unbuilt',
  'not-native',
  'unmapped',
  'unread',
  'refused',
  'enhancement',
  'priced',
  'list',
  'size',
] as const
export type ImportFallback = (typeof IMPORT_FALLBACKS)[number]

/**
 * A catalogue pick of a datasheet the builder adds by VS Data, read through the frozen maps, with the catalogue choices
 * that arm its tree less its Enhancement, which `vs` holds; or why the maps can't read it.
 */
function translation<T extends RosterPick>(
  loaded: VsLoaded,
  fielding: Fielding,
  definitions: VsDataDefinitions,
  maps: ImportVsMaps,
  list: List,
  pick: T,
  unit: PricedUnit,
): { pick: T } | { fallback: ImportFallback } {
  const id = vsUnitIdOf(loaded, list.catalogueId, pick.entryId)
  if (!id || !isVsNative(loaded, id)) return { fallback: 'not-native' }
  const entry = inBook(maps.options, list.catalogueId, pick.entryId)
  if (!entry || entry.unit !== id) return { fallback: 'unmapped' }
  const first = fielding(pick.entryId)
  // An Enhancement or upgrade is read through the Enhancement map below, never the per-choice map.
  const special = new Set(unit.choices.flatMap((choice) => (choice.kind ? [choice.key] : [])))
  const choices = pick.choices && Object.fromEntries(Object.entries(pick.choices).filter(([key]) => !special.has(key)))
  // A group saved fuller than the build fields, as one a specialist since joined, is read as the build fields it.
  const read = legacyOptionSelections(
    entry,
    builtPickSelections({ ...pick, choices }, unit),
    (key, option) => first?.choices.find((choice) => choice.key === key)?.options.find((held) => held.id === option)?.count ?? 0,
    unit.choices,
    // A priced unit keeps no tree, so the pick is built again at its size for one, which also says what it left behind.
    fielding(pick.entryId, unit.size.models, pick.choices, { spreads: pick.spreads, toggles: pick.toggles, floor: pick.floor }) ??
      undefined,
  )
  const models = read && vsModels(definitions, id, kindsOf(unit), unit.size.models)
  if (!read || !models) return { fallback: 'unread' }
  const options: VsPick['options'] = {}
  for (const part of [definitions.get('unit', id)!.data.defaults ?? {}, read.selections])
    for (const [option, chosen] of Object.entries(part))
      for (const [wargear, n] of Object.entries(chosen)) (options[option] ??= {})[wargear] = (options[option]?.[wargear] ?? 0) + n
  for (const [option, chosen] of Object.entries(options)) {
    for (const [wargear, n] of Object.entries(chosen)) if (!n) delete chosen[wargear]
    if (!Object.keys(chosen).length) delete options[option]
  }
  if (vsUnitProblems(definitions, { unit: id, models, options }, vsArmyOf(loaded, list.catalogueId)).length) return { fallback: 'refused' }
  // Each Enhancement or upgrade the unit holds is the one VS Data files under the list's Detachments; an option two of
  // them file apart is no one Enhancement, as pricing reads it.
  const detachments = list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? [])
  const specials = unit.choices.flatMap((choice) =>
    choice.kind
      ? choice.options
          .filter((option) => option.count > 0)
          .map((option) => {
            const filed = new Set(detachments.flatMap((detachment) => loaded.vsRoster?.enhancements[`${detachment}/${option.id}`] ?? []))
            return filed.size === 1 ? [...filed][0] : undefined
          })
      : [],
  )
  if (specials.length > 1 || specials.some((found) => !found)) return { fallback: 'enhancement' }
  const allegiance = read.allegiance ?? inBook(maps.allegiances, list.catalogueId, pick.entryId)
  const warlord = hasWarlordToggle(unit.toggles) ? vsWarlordModel(definitions, id) : undefined
  const vs: VsPick = {
    models,
    options,
    ...(specials[0] ? { enhancement: specials[0] } : {}),
    ...(allegiance ? { allegiance } : {}),
    ...(warlord ? { warlord } : {}),
  }
  const { choices: _choices, ...rest } = pick
  return { pick: { ...rest, ...(choices && Object.keys(choices).length ? { choices } : {}), vs } as T }
}

const facts = (loaded: VsLoaded, list: List, unit: PricedUnit | undefined, pick: RosterPick, allegiance: string | undefined) =>
  unit &&
  JSON.stringify([
    unit.points,
    unit.size.models,
    unit.enhancements.length + unit.upgrades.length,
    vsSpelledWargear(loaded, list.catalogueId, unit, pick, allegiance),
  ])

/**
 * An import's picks as the builder would add them: each of a datasheet it adds by VS Data (`isVsNative`) in the list's
 * rules version as a VS pick, read through the frozen per-choice map, where VS Data's checker accepts it and it prices
 * to the same points, models, Enhancement and wargear as the catalogue pick; any other, and any whose printed size the
 * datasheet no longer fields (`keptSizes`, by pick), stays as the catalogue reads it. The picks themselves come back
 * where none comes in as a VS pick.
 */
export function withImportedVsPicks<T extends RosterPick>(
  picks: (T & { vs?: VsPick })[],
  list: List,
  loaded: VsLoaded,
  fielding: Fielding,
  maps: ImportVsMaps,
  priced: Price,
  price: (units: readonly RosterPick[]) => Price | null,
  keptSizes: ReadonlySet<number> = new Set(),
  fellBack?: (key: number, fallback: ImportFallback) => void,
): (T & { vs?: VsPick })[] {
  // A listener only hears; one that fails can't change what the import reads.
  const tell = (key: number, fallback: ImportFallback) => {
    try {
      fellBack?.(key, fallback)
    } catch {
      // ignored: see above
    }
  }
  const definitions = vsDefinitionsOf(loaded)
  if (!definitions) {
    picks.forEach((pick, key) => {
      if (!pick.vs) tell(key, 'no-vs-data')
    })
    return picks
  }
  const built = new Map(priced.units.map((unit) => [unit.key, unit]))
  let next: (T & { vs?: VsPick })[] = picks.map((pick, key) => {
    const unit = built.get(key)
    if (pick.vs) return pick
    if (!unit) {
      tell(key, 'unbuilt')
      return pick
    }
    if (keptSizes.has(key)) {
      tell(key, 'size')
      return pick
    }
    const read = translation(loaded, fielding, definitions, maps, list, pick, unit)
    if ('pick' in read) return read.pick
    tell(key, read.fallback)
    return pick
  })
  const reverted = (from: readonly RosterPick[], fallback: ImportFallback) =>
    from.forEach((pick, key) => {
      if (pick !== picks[key]) tell(key, fallback)
    })
  // Copies count across the whole list, so a unit is kept as VS Data prices it beside the others it was read with.
  for (let round = 0; round < 3; round++) {
    if (next.every((pick, key) => pick === picks[key])) return picks
    const vsPriced = new Map(price(next)?.units.map((unit) => [unit.key, unit]))
    const kept = next.map((pick, key) =>
      pick === picks[key] ||
      facts(loaded, list, vsPriced.get(key), pick, pick.vs?.allegiance) ===
        facts(loaded, list, built.get(key), picks[key]!, pick.vs?.allegiance)
        ? pick
        : picks[key]!,
    )
    if (kept.every((pick, key) => pick === next[key])) return next
    next.forEach((pick, key) => {
      if (pick !== picks[key] && kept[key] === picks[key]) tell(key, 'priced')
    })
    next = kept
  }
  reverted(next, 'list')
  return picks
}

/**
 * The names of what VS Data's unit carries that none of its options takes away, parts of combined wargear included:
 * the equipment its card prints every model starting with, as a Solitaire's flip belt.
 */
export function vsFixedWargearNames(definitions: VsDataDefinitions, unitId: string) {
  const replaced = new Set(definitions.optionsOf(unitId).flatMap((option) => Object.keys(option.data.replaces ?? {})))
  const held = [
    ...definitions.modelsOf(unitId).flatMap((model) => Object.keys(model.data.wargear)),
    ...Object.keys(definitions.get('unit', unitId)?.data.wargear ?? {}),
  ]
  const names: string[] = []
  const named = (id: string) => {
    const wargear = definitions.get('wargear', id)
    if (!wargear) return
    names.push(wargear.name)
    for (const part of Object.keys(wargear.data.includes ?? {})) named(part)
  }
  for (const id of new Set(held)) if (!replaced.has(id)) named(id)
  return names
}
