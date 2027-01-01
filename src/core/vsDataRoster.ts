import type { PointsRef } from 'vs-data/points'
import {
  armyOpens,
  carried,
  type CheckOptions,
  checkRoster,
  checkUnit,
  CRUCIBLE_UNITS_PER_ROSTER,
  grantingDetachments,
  holds,
  modelBounds,
  modelCounts,
  optionBounds,
  optionRequirements,
  type Problem,
  type ProblemCode,
  requirements,
  type RosterDefinitions,
  unitKeywords,
} from 'vs-data/roster'
import { cachedIn } from './collections'
import { matchesKeywordSelector } from './keywords'
import type { Definition, EnhancementData, PointsCost, VsDataDefinitions } from './vsDataConstruction'
import type { CharacteristicChange } from './textFacts'
import { circumstance, costRowFor, pointsAt, unitCostRows } from './vsDataPoints'

export { armyOpens, carried, CRUCIBLE_UNITS_PER_ROSTER, modelBounds, modelCounts, optionBounds, optionRequirements, requirements }

/** Everything by VS Data ID, as VS Data's `docs/roster-definitions.md` ("Saved rosters") sets it out. */
export type VsRosterUnit = {
  unit: string
  /**
   * Set where the unit's models and wargear are not read into VS Data's, so only its size is checked, as when the catalogue
   * still builds the unit.
   */
  size?: number
  models?: Record<string, number>
  options?: Record<string, Record<string, number>>
  enhancement?: string
  warlord?: string
  allegiance?: string
  /**
   * Printed abilities a custom unit lost (`removedAbilityIds`), read only by `vsActingAbilities`: VS Data's checks, who may
   * join whom and the unit's own keywords stand as printed.
   */
  without?: readonly string[]
}
export type VsRoster = {
  faction: string
  detachments: string[]
  /**
   * The Detachments that shape its units, every one of `detachments` where absent: a stale list may store one its book
   * doesn't offer, which `detachments` keeps for the checker to report.
   */
  grantingDetachments?: string[]
  battleSize?: string
  units: VsRosterUnit[]
}

/** `unit` is the position in the roster, absent for the roster as a whole. */
export type VsProblemCode = ProblemCode
export type VsProblem = Problem

/** The player fixes this by taking one of the options. */
const UNDER_MINIMUM = / together take at least \d+, have \d+$/

/** A new pick often reads so until armed. */
export const vsUnderMinimum = (problem: VsProblem) => problem.code === 'option-group-count' && UNDER_MINIMUM.test(problem.message)

/** Every item VS Data does not price is named. */
export type VsRosterPrice = {
  units: { points: number; unpriced: string[] }[]
  points: number
  detachmentPoints: number
  unpriced: string[]
}

/**
 * Includes those its Detachments' rules give (`detachmentKeywordsOf`); a unit read by its size alone carries what the
 * catalogue builds, so no wargear gives it any.
 */
export function keywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] {
  const own = ownKeywordsOf(definitions, roster, picked)
  return own ? keywordsBeyond(definitions, roster, picked, own) : []
}

/** `own` is its keywords in this roster before its Detachments' rules and the rules it holds change them. */
function keywordsBeyond(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit, own: readonly string[]): string[] {
  const keywords = [...own, ...givenBeyond(definitions, roster, own)]
  return picked.size !== undefined && !picked.models ? keywords : withKeywordChanges(definitions, picked, keywords)
}

/**
 * For a sheet printing the unit's own keywords: `given` holds each beyond them, as a Marker Drone's MARKERLIGHT, and
 * `removed` each it doesn't hold, unless a model it fields does (`countedKeywordsOf`).
 */
export function sheetKeywordChangesOf(
  definitions: VsDataDefinitions,
  roster: VsRoster,
  picked: VsRosterUnit,
): { given: string[]; removed: string[] } {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return { given: [], removed: [] }
  const printed = new Set(upper(unit.data.keywords))
  const fielded = new Set(upper(countedKeywordsOf(definitions, roster, picked)))
  const named = [...unit.data.keywords, ...(unit.data.conditionalKeywords ?? []).flatMap((conditional) => conditional.keywords)]
  return {
    given: keywordsOf(definitions, roster, picked).filter((keyword) => !printed.has(keyword.toUpperCase())),
    removed: [...new Set(named.filter((keyword) => !fielded.has(keyword.toUpperCase())))],
  }
}

/** Before its Detachments' rules give it any; null for a unit VS Data lacks. */
function ownKeywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] | null {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return null
  const sizeOnly = picked.size !== undefined && !picked.models
  return unitKeywords(unit.data, roster, picked.allegiance, sizeOnly ? undefined : carried(definitions, picked))
}

/** Leaves out any it already holds, in any case. */
function givenBeyond(definitions: VsDataDefinitions, roster: VsRoster, own: readonly string[]): string[] {
  const held = new Set(upper(own))
  return detachmentKeywordsOf(definitions, grantingDetachments(roster), own).filter((keyword) => !held.has(keyword))
}

/**
 * Only outright grants, as Abhuman Auxiliaries makes Ratlings ABHUMAN: one VS Data marks conditional is a choice never
 * taken for the player, and the units it reaches name it in their own `conditionalKeywords`.
 */
export function detachmentKeywordsOf(
  definitions: VsDataDefinitions,
  detachments: readonly string[],
  keywords: readonly string[],
): string[] {
  if (!definitions.changesKeywords || !detachments.length) return []
  const given = detachments
    .flatMap((id) => definitions.get('detachment', id)?.data.rules ?? [])
    .flatMap((rule) => definitions.keywordChangesOf(rule)?.granted ?? [])
    .flatMap(({ keyword, recipient, held, recipients }) =>
      held && recipient === 'unit' && recipients?.some((selector) => matchesKeywordSelector(selector, keywords))
        ? [keyword.toUpperCase()]
        : [],
    )
  return [...new Set(given)]
}

/**
 * The unit's, or its bearer's where it fields one model; removals go before grants, so one another rule gives stays, and a
 * leader's is the unit it joins to read.
 */
export function withKeywordChanges(definitions: VsDataDefinitions, picked: VsRosterUnit, keywords: readonly string[]): string[] {
  if (!definitions.changesKeywords) return [...keywords]
  const changes = [...vsHeldAbilities(definitions, picked)].flatMap((id) => definitions.keywordChangesOf(id) ?? [])
  if (!changes.length) return [...keywords]
  const lone = [...modelCounts(definitions, picked).values()].reduce((total, count) => total + count, 0) === 1
  const own = ({ recipient }: { recipient: string }) => recipient === 'unit' || (recipient === 'bearer' && lone)
  const granted = changes.flatMap((change) => change.granted.filter(own))
  const kept = new Set(granted.map(({ keyword }) => keyword.toUpperCase()))
  const removed = new Set(
    changes
      .flatMap((change) => change.removed.filter(own).map(({ keyword }) => keyword.toUpperCase()))
      .filter((keyword) => !kept.has(keyword)),
  )
  const left = keywords.filter((keyword) => !removed.has(keyword.toUpperCase()))
  const has = new Set(left.map((keyword) => keyword.toUpperCase()))
  // A grant naming its recipients reaches the units they name, which `detachmentKeywordsOf` reads, not the rule's holder.
  const given = [...new Set(granted.filter(({ held, recipients }) => held && !recipients).map(({ keyword }) => keyword.toUpperCase()))]
  return [...left, ...given.filter((keyword) => !has.has(keyword))]
}

/**
 * With those of each model it fields, which limits and allies count it by; the Warlord and Enhancement checks read one
 * model's keywords at a time instead.
 */
export function countedKeywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] {
  const counts = modelCounts(definitions, picked)
  const fielded = definitions.modelsOf(picked.unit).flatMap((model) => ((counts.get(model.id) ?? 0) > 0 ? (model.data.keywords ?? []) : []))
  return withKeywordChanges(definitions, picked, [...new Set([...keywordsOf(definitions, roster, picked), ...fielded])])
}

/** What Warlord and Enhancement eligibility read, so neither counts a keyword the unit's own Enhancement slot grants. */
export const beforeEnhancement = (picked: VsRosterUnit): VsRosterUnit => ({ ...picked, enhancement: undefined })

/**
 * The Warlord is chosen at Select Units, before Enhancements and upgrades, so a CHARACTER keyword either grants, as the
 * Flyboss upgrade's, doesn't count.
 */
export function musteredCharacter(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit, model: string): boolean {
  const mustered = beforeEnhancement(picked)
  const own = [...keywordsOf(definitions, roster, mustered), ...(definitions.get('model', model)?.data.keywords ?? [])]
  return withKeywordChanges(definitions, mustered, own).some((keyword) => keyword.toUpperCase() === 'CHARACTER')
}

const holdsAll = (keywords: readonly string[], wanted: readonly string[]) => wanted.every((keyword) => keywords.includes(keyword))
const upper = (keywords: readonly string[]) => keywords.map((keyword) => keyword.toUpperCase())

/** Nested bundles are expanded, as a unit carries them. */
function eachBundled(definitions: VsDataDefinitions, id: string, n: number, each: (item: string, n: number) => void) {
  each(id, n)
  for (const [inner, k] of Object.entries(definitions.get('wargear', id)?.data.includes ?? {})) eachBundled(definitions, inner, n * k, each)
}

/** `option` is the roster option whose selections add them, absent for wargear carried on its own. */
type CarriedItem = { item: string; count: number; option?: string }

/** A copy another option replaces is no longer carried, so an option never adds more of an item than the unit still holds. */
function carriedByOption(definitions: VsDataDefinitions, picked: VsRosterUnit): CarriedItem[] {
  const own = carried(definitions, picked)
  const added = definitions.optionsOf(picked.unit).flatMap((option) => {
    const items = new Map<string, number>()
    for (const [id, n] of Object.entries(picked.options?.[option.id] ?? {}))
      if (n > 0) eachBundled(definitions, id, n, (item, k) => items.set(item, (items.get(item) ?? 0) + k))
    return [...items].map(([item, n]) => {
      const held = Math.max(0, own.get(item) ?? 0)
      const count = Math.min(n, held)
      own.set(item, held - count)
      return { item, count, option: option.id }
    })
  })
  return [...added, ...[...own].map(([item, count]) => ({ item, count }))].filter(({ count }) => count > 0)
}

/**
 * A CHARACTER unless `nonCharacters` and some selector admits one without it (Archraider's still names CHARACTER in each),
 * and never an EPIC HERO unless `epicHeroes`; VS Data's Bearer line names only the keywords.
 */
export const enhancementBearer = ({ nonCharacters, epicHeroes, anyOf }: EnhancementData['eligibility']) => ({
  character:
    !nonCharacters || anyOf.every((entry) => upper([...(entry.keywords ?? []), ...(entry.factionKeywords ?? [])]).includes('CHARACTER')),
  epicHero: Boolean(epicHeroes),
})

export const enhancementTakenBy = (bearer: string) => `Taken by ${bearer}.`

/** Match one model's keywords and any equipment the Enhancement requires it to carry. */
export function enhancementModelAdmits(
  definitions: VsDataDefinitions,
  enhancement: Definition<'enhancement'>,
  picked: VsRosterUnit,
  keywords: readonly string[],
  model?: Definition<'model'>,
): boolean {
  const { eligibility } = enhancement.data
  const bearer = enhancementBearer(eligibility)
  const required = eligibility.requiredWargearIds
  if (required && !(picked.size !== undefined && !picked.models)) {
    const equipment = model && carried(definitions, picked, model.id)
    if (!equipment || !required.some((id) => (equipment.get(id) ?? 0) > 0)) return false
  }
  const held = upper(
    model ? withKeywordChanges(definitions, beforeEnhancement(picked), [...keywords, ...(model.data.keywords ?? [])]) : keywords,
  )
  if (bearer.character && !held.includes('CHARACTER')) return false
  if (!bearer.epicHero && held.includes('EPIC HERO')) return false
  if ((eligibility.excludedKeywords ?? []).some((keyword) => held.includes(keyword.toUpperCase()))) return false
  return eligibility.anyOf.some(
    (entry) =>
      (!entry.unit || entry.unit.id === picked.unit) &&
      holdsAll(held, upper(entry.keywords ?? [])) &&
      holdsAll(held, upper(entry.factionKeywords ?? [])),
  )
}

/**
 * Before the roster's Warlord is considered; `keywords` are read on `beforeEnhancement`, so no keyword an Enhancement it
 * holds grants admits it.
 */
export function enhancementAdmits(
  definitions: VsDataDefinitions,
  enhancement: Definition<'enhancement'>,
  picked: VsRosterUnit,
  keywords: readonly string[],
): boolean {
  const unit = definitions.get('unit', picked.unit)
  if (!unit || unit.data.enhancements === false) return false
  const { eligibility } = enhancement.data
  // A model bears it with its unit's keywords and its own: one fielded, or any for a unit read by its size alone.
  const sizeOnly = picked.size !== undefined && !picked.models
  const counts = modelCounts(definitions, picked)
  const bearers = definitions.modelsOf(picked.unit).filter((model) => sizeOnly || (counts.get(model.id) ?? 0) > 0)
  if (!(bearers.length ? bearers : [undefined]).some((model) => enhancementModelAdmits(definitions, enhancement, picked, keywords, model)))
    return false
  // A unit read by its size alone has no wargear read, so what it carries is the catalogue's to check.
  if (sizeOnly || eligibility.requiredWargearIds) return true
  return legacyRequiredWargearAdmits(definitions, picked, eligibility.requiredWargear)
}

/** Construction data saved before the join kept the requirement as names on the whole unit. */
function legacyRequiredWargearAdmits(definitions: VsDataDefinitions, picked: VsRosterUnit, required: readonly string[] = []): boolean {
  if (!required.length) return true
  const names = new Set(
    [...carried(definitions, picked)].filter(([, n]) => n > 0).map(([id]) => (definitions.get('wargear', id)?.name ?? id).toLowerCase()),
  )
  return required.every((name) => names.has(name.toLowerCase()))
}

/**
 * The Detachment gives an `automatic` Enhancement, as Pantheon of Woe's Singularity Matrix, so only its eligibility's
 * keywords decide, never the bearer rules a chosen one meets (`enhancementAdmits`).
 */
export function holdsAutomatically(definitions: VsDataDefinitions, enhancement: Definition<'enhancement'>, unitId: string): boolean {
  const unit = definitions.get('unit', unitId)
  if (!enhancement.data.automatic || !unit) return false
  const held = upper([
    ...(unit.data.keywords ?? []),
    ...(unit.data.factionKeywords ?? []),
    ...definitions.modelsOf(unitId).flatMap((model) => model.data.keywords ?? []),
  ])
  return enhancement.data.eligibility.anyOf.some(
    (entry) =>
      (!entry.unit || entry.unit.id === unitId) &&
      holdsAll(held, upper(entry.keywords ?? [])) &&
      holdsAll(held, upper(entry.factionKeywords ?? [])),
  )
}

/** Its faction's and its parent's, as named and as their IDs read. */
function armiesOf(definitions: VsDataDefinitions, faction: string) {
  const parent = definitions.get('faction', faction)?.data.parent
  return [faction, ...(parent ? [parent] : [])].flatMap((id) => [id.replaceAll('-', ' '), definitions.get('faction', id)?.name ?? id])
}

/**
 * `counts` is absent for a unit read by its size alone, `copy` is which of its datasheet the roster holds it as, and
 * carried items name the option that adds them.
 */
export type VsPricedUnit = {
  unit: string
  models: number
  counts?: ReadonlyMap<string, number>
  copy: number
  enhancements: readonly string[]
  carried: readonly CarriedItem[]
}

/**
 * The one calculation every current price runs, a VS pick's and a catalogue pick's read into VS Data IDs alike; a unit read
 * by its size alone is left unpriced where that size is priced by its mix of models.
 */
export function priceVsUnit(
  definitions: VsDataDefinitions,
  roster: Pick<VsRoster, 'faction' | 'detachments'>,
  priced: VsPricedUnit,
): { points: number; unpriced: string[] } {
  const unit = definitions.get('unit', priced.unit)
  if (!unit) return { points: 0, unpriced: [`unit:${priced.unit} (missing-definition)`] }
  const missing: string[] = []
  const price = (ref: PointsRef, label: string) => {
    const found = pointsAt(definitions.points, ref)
    if (found.ok) return found.points
    missing.push(`${label} (${found.reason})`)
    return 0
  }
  const { models: total, counts, copy } = priced
  const tier = unitCostRows(definitions.points, unit.data.faction, unit.id, copy) ?? []
  const rows = tier.filter((row) => row.models === total)
  const fixed = rows.length ? undefined : compositionCost(unit, tier, total)
  const row =
    rows.length > 1
      ? costRowFor(rows, {
          detachments: roster.detachments.map((id) => definitions.get('detachment', id)?.name ?? id),
          armies: armiesOf(definitions, roster.faction),
          ...(counts
            ? {
                mix: Object.fromEntries(counts),
                models: definitions
                  .modelsOf(unit.id)
                  .map((model) => `${counts.get(model.id) ?? 0} ${model.name}`)
                  .join(', '),
              }
            : {}),
        })
      : undefined
  const unitPoints =
    rows.length > 1
      ? typeof row?.points === 'number'
        ? row.points
        : (missing.push(`unit:${unit.id} at ${total} (ambiguous-size)`), 0)
      : (fixed ?? price({ kind: 'unit', faction: unit.data.faction, unit: unit.id, models: total, copy }, `unit:${unit.id} at ${total}`))
  const enhancementPoints = priced.enhancements.reduce((sum, id) => {
    const enhancement = definitions.get('enhancement', id)
    if (!enhancement) return sum
    const faction = definitions.get('detachment', enhancement.data.detachment)?.data.faction ?? ''
    return (
      sum +
      price({ kind: 'enhancement', faction, detachment: enhancement.data.detachment, enhancement: id }, `enhancement:${enhancement.id}`)
    )
  }, 0)
  return { points: unitPoints + enhancementPoints + carriedPoints(definitions, unit, priced.carried), unpriced: missing }
}

const carriedPoints = (definitions: VsDataDefinitions, unit: Definition<'unit'>, items: readonly CarriedItem[]) =>
  items.reduce((sum, { item, count, option }) => sum + count * itemPoints(definitions, unit, item, option), 0)

/**
 * Two loadouts of a unit differ in price by this alone, so it prices a swap from the unit's own records (`vsUnitRecords`),
 * without its roster.
 */
export function vsWargearPoints(definitions: VsDataDefinitions, picked: VsRosterUnit): number {
  const unit = definitions.get('unit', picked.unit)
  return unit ? carriedPoints(definitions, unit, carriedByOption(definitions, picked)) : 0
}

/**
 * For a size a fixed-composition unit's table prints no row for, as nine Death Korps Grenadiers with a Heavy Weapons Team:
 * the table's one row, where it prints just one naming no army, Detachment or mix; undefined otherwise.
 */
function compositionCost(unit: Definition<'unit'>, tier: readonly PointsCost[], total: number) {
  const [only, ...others] = tier
  if (!unit.data.compositions?.length || !unit.data.sizes.includes(total) || !only || others.length) return undefined
  if (only.mix || circumstance(only.composition) || typeof only.points !== 'number') return undefined
  return only.points
}

/** From its own points row alone; 0 where it has none. */
function itemPoints(definitions: VsDataDefinitions, unit: Definition<'unit'>, item: string, option?: string) {
  const found = pointsAt(definitions.points, {
    kind: 'wargear',
    faction: unit.data.faction,
    unit: unit.id,
    item,
    ...(option ? { option } : {}),
  })
  return found.ok ? found.points : 0
}

/**
 * Its own points row and those of every item it bundles, as a combined choice, a Dreadknight's "Heavy incinerator and Heavy
 * psycannon", has no row of its own.
 */
export function wargearPoints(definitions: VsDataDefinitions, unit: Definition<'unit'>, item: string, option?: string): number {
  let points = 0
  eachBundled(definitions, item, 1, (piece, n) => (points += n * itemPoints(definitions, unit, piece, option)))
  return points
}

export function priceVsRoster(definitions: VsDataDefinitions, roster: VsRoster): VsRosterPrice {
  const copies = new Map<string, number>()
  const unpriced: string[] = []
  const units = roster.units.map((picked) => {
    const unit = definitions.get('unit', picked.unit)
    if (!unit) return { points: 0, unpriced: [`unit:${picked.unit} (missing-definition)`] }
    copies.set(unit.id, (copies.get(unit.id) ?? 0) + 1)
    const counts = modelCounts(definitions, picked)
    const priced = priceVsUnit(definitions, roster, {
      unit: unit.id,
      models: [...counts.values()].reduce((sum, n) => sum + n, 0),
      counts,
      copy: copies.get(unit.id)!,
      enhancements: picked.enhancement ? [picked.enhancement] : [],
      carried: carriedByOption(definitions, picked),
    })
    unpriced.push(...priced.unpriced)
    return priced
  })
  const detachmentPoints = roster.detachments.reduce((sum, id) => {
    const detachment = definitions.get('detachment', id)
    if (!detachment) return sum
    const found = pointsAt(definitions.points, { kind: 'detachment', faction: detachment.data.faction, detachment: id })
    if (!found.ok) unpriced.push(`detachment:${id} (${found.reason})`)
    return sum + (found.ok ? found.points : 0)
  }, 0)
  return { units, points: units.reduce((sum, unit) => sum + unit.points, 0), detachmentPoints, unpriced }
}

/**
 * As VS Data's `checkUnit` says: an option `army` closes may take nothing and an undecided one is held to no minimum
 * (`armyOpens`); empty for a unit the rules version lacks.
 */
export function checkVsUnit(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  add: (code: VsProblemCode, message: string) => void,
  army?: string,
) {
  for (const { code, message } of checkUnit(definitions, picked, army)) add(code, message)
}

type CountedUnit = { unit: string; keywords: readonly string[] }
const countedUnits = new WeakMap<VsDataDefinitions, WeakMap<VsRoster, CountedUnit[]>>()

/**
 * Cached per roster object, which nothing changes once built, as a price asks the allowance of every datasheet in the book
 * against it.
 */
function countedUnitsOf(definitions: VsDataDefinitions, roster: VsRoster): readonly CountedUnit[] {
  const read = countedUnits.get(definitions) ?? new WeakMap<VsRoster, CountedUnit[]>()
  countedUnits.set(definitions, read)
  const units =
    read.get(roster) ??
    roster.units
      .filter((picked) => definitions.get('unit', picked.unit))
      .map((picked) => ({ unit: picked.unit, keywords: countedKeywordsOf(definitions, roster, picked) }))
  read.set(roster, units)
  return units
}

/**
 * The least of its own, its faction's and its ally entry's limits, less what other units count against each; null where
 * nothing limits it, and `unlockedBy` names the units that would grow a binding ally limit.
 */
export function vsUnitAllowance(
  definitions: VsDataDefinitions,
  roster: VsRoster,
  unit: string,
): { limit: number | null; unlockedBy: string | null } {
  const record = definitions.get('unit', unit)
  if (!record) return { limit: null, unlockedBy: null }
  const size = roster.battleSize ? definitions.get('battle-size', roster.battleSize)?.data : undefined
  const faction = definitions.get('faction', roster.faction)?.data
  const others = countedUnitsOf(definitions, roster).filter((picked) => picked.unit !== unit)
  const othersKeywords = others.map((picked) => picked.keywords)
  const keywords = countedKeywordsOf(definitions, roster, { unit, size: record.data.sizes[0] })
  const found: { limit: number; unlockedBy: string | null }[] = []
  const own =
    record.data.limits?.find((row) => row.battleSize === roster.battleSize && holds(row.when, roster))?.perRoster ??
    record.data.perRoster ??
    size?.duplicates
  if (own !== undefined) found.push({ limit: own, unlockedBy: null })
  if (record.data.crucible) {
    const crucible = others.filter((picked) => definitions.get('unit', picked.unit)?.data.crucible).length
    found.push({ limit: Math.max(0, CRUCIBLE_UNITS_PER_ROSTER - crucible), unlockedBy: null })
  }
  for (const shared of faction?.unitLimits ?? []) {
    const { max } = shared.detachments?.find((row) => grantingDetachments(roster).includes(row.detachment)) ?? shared
    // As `checkRoster` counts alternatives: any one counts a unit towards `max`.
    const alternatives = shared.anyOf ?? [shared.keywords]
    const fits = (held: readonly string[]) => alternatives.flatMap((alternative, at) => (holdsAll(held, alternative) ? [at] : []))
    const mine = fits(keywords)
    if (!mine.length) continue
    const counted = othersKeywords.map(fits).filter((fitted) => fitted.length)
    if (max !== undefined) found.push({ limit: Math.max(0, max - counted.length), unlockedBy: null })
    // With `exclusive`, every unit counted fits one alternative in common, so one sharing none with the others takes no copy.
    if (shared.exclusive && !counted.reduce((common, fitted) => common.filter((at) => fitted.includes(at)), mine).length)
      found.push({ limit: 0, unlockedBy: null })
  }
  const allies = faction?.allies ?? []
  const entryOf = (id: string) =>
    allies.findIndex(
      (ally) => ally.units.includes(id) && (!ally.detachments || ally.detachments.some((d) => roster.detachments.includes(d))),
    )
  const entry = entryOf(unit)
  const ally = entry < 0 ? undefined : allies[entry]!
  const entryKeywords = othersKeywords.filter((_, at) => entryOf(others[at]!.unit) === entry)
  for (const limit of ally?.limits ?? []) {
    if (limit.battleSize !== roster.battleSize || !holdsAll(keywords, limit.keywords)) continue
    // A unit that both backs and fills a free allowance frees each copy itself, so this limit never holds it.
    if ((limit.free ?? []).some((free) => holdsAll(keywords, free.keywords) && holdsAll(keywords, free.per))) continue
    const members = entryKeywords.filter((held) => holdsAll(held, limit.keywords))
    // Freed in the order `checkVsRoster` frees them.
    const counted = (copies: number) => {
      const added = Array.from({ length: copies }, () => keywords)
      const under = [...members, ...added]
      const freed = new Set<number>()
      for (const free of limit.free ?? []) {
        const backing = [...othersKeywords, ...added].filter((held) => holdsAll(held, free.per)).length
        const lifted = under.flatMap((held, at) => (!freed.has(at) && holdsAll(held, free.keywords) ? [at] : [])).slice(0, backing)
        for (const at of lifted) freed.add(at)
      }
      return under.length - freed.size
    }
    let copies = 0
    while (counted(copies + 1) <= limit.max) copies++
    const lifting = (limit.free ?? []).find((free) => holdsAll(keywords, free.keywords))
    found.push({ limit: copies, unlockedBy: lifting ? keywordNames(lifting.per) : null })
  }
  // An entry whose units must all fall under one of its limits takes none of this unit beside members of another.
  const sets = (ally?.limits ?? []).filter((limit) => limit.battleSize === roster.battleSize).map((limit) => limit.keywords)
  const under = [...entryKeywords, keywords].filter((held) => sets.some((set) => holdsAll(held, set)))
  const joins = sets.some((set) => holdsAll(keywords, set))
  if (ally?.oneLimit && joins && !sets.some((set) => under.every((held) => holdsAll(held, set)))) found.push({ limit: 0, unlockedBy: null })
  if (!found.length) return { limit: null, unlockedBy: null }
  const limit = Math.min(...found.map((candidate) => candidate.limit))
  // A limit other units lift is the one to grow only when nothing else holds the unit to the same number.
  const binding = found.filter((candidate) => candidate.limit === limit)
  return { limit, unlockedBy: binding.every((candidate) => candidate.unlockedBy) ? binding[0]!.unlockedBy : null }
}

const keywordNames = (keywords: readonly string[]) =>
  keywords.map((keyword) => keyword.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())).join(' ')

/**
 * By VS Data's typed links: an ability the wargear it can take brings is held only with that wargear, even where the unit
 * links it too.
 */
export function vsHeldAbilities(definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> {
  return new Set([
    ...vsOwnAbilities(definitions, picked.unit),
    ...vsCarriedAbilities(definitions, picked),
    ...(picked.enhancement ? [picked.enhancement] : []),
  ])
}

/** Those its record links that no wargear it can take brings. */
export function vsOwnAbilities(definitions: VsDataDefinitions, unit: string): string[] {
  const bound = choiceBound(definitions, unit)
  return (definitions.get('unit', unit)?.data.abilities ?? []).filter((id) => !bound.has(id))
}

/** Leaves out those its player took away (`VsRosterUnit.without`). */
export function vsActingAbilities(definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> {
  const held = vsHeldAbilities(definitions, picked)
  for (const id of picked.without ?? []) held.delete(id)
  return held
}

export const vsCarriedAbilities = (definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> =>
  new Set([...carried(definitions, picked)].flatMap(([id, n]) => (n > 0 ? (definitions.get('wargear', id)?.data.rules ?? []) : [])))

/** Any other ability, as one another datasheet names but this one's records do not, is the catalogue's to read. */
export const vsLinkedAbilities = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> =>
  cachedIn(linkedAbilities, definitions, unit, () => {
    const enhancements = definitions.all('enhancement').map((enhancement) => enhancement.id)
    return new Set([...choiceBound(definitions, unit), ...(definitions.get('unit', unit)?.data.abilities ?? []), ...enhancements])
  })

export const vsUnitWargear = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> =>
  cachedIn(unitWargear, definitions, unit, () => {
    const pieces = new Set<string>()
    const add = (id: string) => {
      if (pieces.has(id)) return
      pieces.add(id)
      for (const inner of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) add(inner)
    }
    for (const model of definitions.modelsOf(unit)) for (const id of Object.keys(model.data.wargear)) add(id)
    for (const id of Object.keys(definitions.get('unit', unit)?.data.wargear ?? {})) add(id)
    for (const option of definitions.optionsOf(unit)) for (const id of option.data.choices) add(id)
    return pieces
  })

const choiceBound = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> =>
  cachedIn(
    boundAbilities,
    definitions,
    unit,
    () => new Set([...vsUnitWargear(definitions, unit)].flatMap((id) => definitions.get('wargear', id)?.data.rules ?? [])),
  )

/** Whether or not a pick of the unit carries the piece. */
export const vsOfferedAbilities = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> => choiceBound(definitions, unit)

/**
 * `copies` is how many pieces each bearer carries, shared evenly among a model's bearers, where more than one; an option
 * that names no carrier gives none, as VS Data does not say which model takes it.
 */
export function vsAbilityBearers(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  ability: string,
): { model: Definition<'model'>; bearers: number; models: number; copies?: number }[] {
  const seen = new Map<string, boolean>()
  const brings = (id: string): boolean => {
    const known = seen.get(id)
    if (known !== undefined) return known
    seen.set(id, false)
    const wargear = definitions.get('wargear', id)?.data
    const found = (wargear?.rules?.includes(ability) ?? false) || Object.keys(wargear?.includes ?? {}).some(brings)
    seen.set(id, found)
    return found
  }
  const counts = modelCounts(definitions, picked)
  const taken = definitions
    .optionsOf(picked.unit)
    .flatMap((option) => Object.entries(picked.options?.[option.id] ?? {}).flatMap(([id, n]) => (n > 0 ? [{ option, id, n }] : [])))
  const replacedOn = (model: string, id: string) =>
    taken.reduce((sum, { option, n }) => sum + (option.data.carrier === model ? n * (option.data.replaces?.[id] ?? 0) : 0), 0)
  const bearers = new Map<string, number>()
  const pieces = new Map<string, number>()
  const bear = (model: string, n: number, carrying: number) => {
    bearers.set(model, (bearers.get(model) ?? 0) + n)
    pieces.set(model, (pieces.get(model) ?? 0) + carrying)
  }
  for (const model of definitions.modelsOf(picked.unit)) {
    const count = counts.get(model.id) ?? 0
    for (const [id, n] of Object.entries(model.data.wargear)) {
      const kept = Math.max(0, n * count - replacedOn(model.id, id))
      if (n > 0 && brings(id)) bear(model.id, Math.ceil(kept / n), kept)
    }
  }
  for (const { option, id, n } of taken) if (option.data.carrier && brings(id)) bear(option.data.carrier, n, n)
  return [...bearers].flatMap(([id, n]) => {
    const model = definitions.get('model', id)
    const models = counts.get(id) ?? 0
    const bearing = Math.min(n, models)
    const copies = bearing > 0 ? Math.floor((pieces.get(id) ?? 0) / bearing) : 0
    return model && n > 0 ? [{ model, bearers: bearing, models, ...(copies > 1 ? { copies } : {}) }] : []
  })
}

/**
 * What a piece adds counts once for each copy, as two Shield Drones give +2 Wounds; a value it sets, or one the whole unit
 * gains, once.
 */
export const changesByCopies = <Change extends CharacteristicChange>(changes: readonly Change[], copies = 1): readonly Change[] =>
  copies > 1
    ? changes.map((change) =>
        change.bearerOnly && change.add !== undefined && change.set === undefined ? { ...change, add: change.add * copies } : change,
      )
    : changes

export type BearerShare = { bearers: number; models: number }

export function vsAbilityShare(definitions: VsDataDefinitions, picked: VsRosterUnit, ability: string): BearerShare {
  return {
    bearers: vsAbilityBearers(definitions, picked, ability).reduce((total, { bearers }) => total + bearers, 0),
    models: [...modelCounts(definitions, picked).values()].reduce((total, count) => total + count, 0),
  }
}

/**
 * An ability such as Stealth holds only where every model bears it; wargear no model is marked as bearing, as an option
 * naming no carrier, counts as the unit's.
 */
export const borneByEveryModel = ({ bearers, models }: BearerShare) => models <= 1 || bearers === 0 || bearers >= models
const linkedAbilities = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()
const boundAbilities = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()
const unitWargear = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()

/**
 * Only such a Warlord, as a SUPREME COMMANDER, frees another of its kind from the role: one a Detachment requires does not,
 * so the Warlord toggle (`pricing.ts`) and `checkVsRoster` agree.
 */
export const leadsByOwnRule = (definitions: VsDataDefinitions, model: string) =>
  definitions.get('model', model)?.data.warlord === 'required'

/**
 * In roster order; the points limit and Detachment points budget are format rules a roster may waive, so `battleFormat.ts`
 * checks them.
 */
export function checkVsRoster(definitions: VsDataDefinitions, roster: VsRoster, price = priceVsRoster(definitions, roster)): VsProblem[] {
  return checkRoster(checkedBy(definitions), roster, {
    unitPoints: price.units.map((unit) => unit.points),
    keywords: keywordsBy(definitions, roster),
  })
}

/** A unit the rules version lacks is retired: `not-current`, which the app words by its code. */
const checkedBy = (definitions: VsDataDefinitions): RosterDefinitions => ({
  ...definitions,
  status: (kind, id) => (kind === 'unit' && definitions.unavailable.has(id) ? 'retired' : 'current'),
})

/** VS Data's checker asks for the keywords this app's rules give and take away. */
const keywordsBy =
  (definitions: VsDataDefinitions, roster: VsRoster): CheckOptions['keywords'] =>
  (picked, keywords, scope) =>
    scope === 'fielded' ? withKeywordChanges(definitions, picked, keywords) : keywordsBeyond(definitions, roster, picked, keywords)

/**
 * The smallest limit VS Data's checker accepts, as it never reports the count; null where it refuses even the most the
 * roster could hold, since its refusal is then about something else.
 */
export function countedEnhancements(definitions: VsDataDefinitions, roster: VsRoster): number | null {
  const checked = checkedBy(definitions)
  const options = { keywords: keywordsBy(definitions, roster) }
  const accepts = (enhancements: number) => {
    const size = { id: 'counted', name: 'Counted', data: { points: 0, enhancements } }
    const get = ((kind, id) => (kind === 'battle-size' ? size : checked.get(kind, id))) as RosterDefinitions['get']
    return !checkRoster({ ...checked, get }, { ...roster, battleSize: size.id }, options).some(({ code }) => code === 'enhancement-limit')
  }
  const named = roster.units.filter((picked) => picked.enhancement).length
  const automatic = definitions
    .all('enhancement')
    .filter(({ data }) => data.automatic && roster.detachments.includes(data.detachment)).length
  for (let count = 0; count <= named + automatic; count++) if (accepts(count)) return count
  return null
}
