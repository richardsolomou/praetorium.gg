import { remember } from '../core/collections'
import { type LegacyOptions, legacyOptionSelections } from '../core/legacyIds'
import type { RosterPick, VsPick } from '../core/roster'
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
 * These turn a BSData pick, or a list spelled in BSData's names, into VS Data's: the per-choice
 * map, the allegiance each datasheet implies (`units.json`) and the BSData entries that are models
 * (`entry-names.json`).
 */
export type ImportVsMaps = { options: LegacyOptions; allegiances: Readonly<Record<string, string>>; models: ReadonlySet<string> }

type Price = NonNullable<ReturnType<typeof calculateRosterPrice>>
type PricedUnit = Price['units'][number]
type List = { catalogueId: string; detachmentIds: readonly string[] }

const knownOf = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()

/** What stays the same when a unit moves onto VS Data; the allegiance is left out. */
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
    // An allegiance is no wargear, though a VS pick's roster line names it beside its wargear, as
    // BSData names a mark.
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

/** By `same` name, a model a choice adds by that option's name. */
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

/** By name where they tell, else its fixed models and its one variable model. */
export function vsModels(definitions: VsDataDefinitions, unit: string, named: ReadonlyMap<string, number>, total: number) {
  const models = definitions.modelsOf(unit)
  const byName = new Map(models.map((model) => [same(model.name), model]))
  const counts: Record<string, number> = Object.fromEntries(models.map((model) => [model.id, 0]))
  let matched = 0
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

/** The unit's Character model, else its one model of a kind, as VS Data's checker reads it. */
function vsWarlordModel(definitions: VsDataDefinitions, unit: string) {
  const kinds = definitions.modelsOf(unit)
  return (
    kinds.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
    kinds.find((model) => model.data.max === 1) ??
    kinds[0]
  )?.id
}

export function vsWarlordOf(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  return definitions && unit ? vsWarlordModel(definitions, unit) : undefined
}

/**
 * Why an imported pick stays a catalogue pick, for the corpus tools to count: `not-native` where
 * the builder doesn't add its datasheet by VS Data, `priced` where VS Data prices it apart from the
 * catalogue, `list` where the list's picks never settle, and `size` where the datasheet no longer
 * fields its printed size.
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
 * Keeps the catalogue choices that arm its tree less its Enhancement, which `vs` holds; or says why
 * the maps can't read it.
 */
function translation<T extends RosterPick>(
  loaded: VsLoaded,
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
  // An Enhancement or upgrade is read through the Enhancement map below, never the per-choice map.
  const special = new Set(unit.choices.flatMap((choice) => (choice.kind ? [choice.key] : [])))
  const choices = pick.choices && Object.fromEntries(Object.entries(pick.choices).filter(([key]) => !special.has(key)))
  // A group saved fuller than the build fields, as one a specialist since joined, is read as the
  // build fields it.
  const read = legacyOptionSelections(entry, builtPickSelections({ ...pick, choices }, unit), () => 0, unit.choices)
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
  // An option two of the list's Detachments file apart is no one Enhancement, as pricing reads it.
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
 * A pick comes in as a VS pick only where VS Data's checker accepts it and it prices to the same
 * points, models, Enhancement and wargear; one printed at a size no longer fielded (`keptSizes`)
 * never does, and unchanged picks come back as the same array.
 */
export function withImportedVsPicks<T extends RosterPick>(
  picks: (T & { vs?: VsPick })[],
  list: List,
  loaded: VsLoaded,
  maps: ImportVsMaps,
  priced: Price,
  price: (units: readonly RosterPick[]) => Price | null,
  keptSizes: ReadonlySet<number> = new Set(),
  fellBack?: (key: number, fallback: ImportFallback) => void,
): (T & { vs?: VsPick })[] {
  // A listener that fails can't change what the import reads.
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
    const read = translation(loaded, definitions, maps, list, pick, unit)
    if ('pick' in read) return read.pick
    tell(key, read.fallback)
    return pick
  })
  const reverted = (from: readonly RosterPick[], fallback: ImportFallback) =>
    from.forEach((pick, key) => {
      if (pick !== picks[key]) tell(key, fallback)
    })
  // Copies count across the whole list, so a unit is kept as VS Data prices it beside the others it
  // was read with.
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
