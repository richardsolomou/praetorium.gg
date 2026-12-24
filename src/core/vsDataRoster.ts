import {
  armyOpens,
  carried,
  type CheckOptions,
  checkRoster,
  checkUnit,
  grantingDetachments,
  modelCounts,
  type Problem,
  type ProblemCode,
  type RosterDefinitions,
} from 'vs-data/roster'
import { cachedIn } from './collections'
import { matchesKeywordSelector } from './keywords'
import type {
  Bounds,
  Definition,
  EnhancementData,
  OptionData,
  OptionRequirement,
  Per,
  PointsCost,
  Requirement,
  UnitData,
  VsDataDefinitions,
  When,
} from './vsDataConstruction'
import type { CharacteristicChange } from './textFacts'
import { circumstance, costRowFor, pointsAt, type PointsRef, unitCostRows } from './vsDataPoints'

// VS Data's own readers of a saved unit, which the picker and pricing share with `checkVsRoster`.
export { armyOpens, carried, modelCounts }

/**
 * A list in VS Data catalogue IDs (VS Data's `docs/roster-definitions.md`, "Saved rosters"): model counts by model ID,
 * taken wargear by option ID, the warlord's model ID and the allegiance taken.
 */
export type VsRosterUnit = {
  unit: string
  /**
   * The unit's model count where its models and wargear are not read into VS Data's: only its size is checked then, as
   * when the catalogue still builds the unit.
   */
  size?: number
  models?: Record<string, number>
  options?: Record<string, Record<string, number>>
  enhancement?: string
  warlord?: string
  allegiance?: string
  /**
   * The printed abilities the player took away from a custom unit (`removedAbilityIds`), by VS Data ID, a typed core
   * ability's as `core-ability:<ability>`. Only what its abilities do reads it (`vsActingAbilities`): VS Data's checks, who
   * may join whom and the unit's own keywords stand as printed.
   */
  without?: readonly string[]
}
export type VsRoster = {
  faction: string
  detachments: string[]
  /**
   * The Detachments that shape its units, where the list buys fewer than it stores: the keywords their rules give
   * (`detachmentKeywordsOf`), the conditional keywords and unit limits that name them. A stale list may store one its book
   * doesn't offer, which `detachments` keeps for the checker to report but which shapes nothing (`grantingDetachments`).
   * Every one of `detachments` where absent.
   */
  grantingDetachments?: string[]
  battleSize?: string
  units: VsRosterUnit[]
}

/** What VS Data's `checkRoster` reports: `unit` is the position in the roster, absent for the roster as a whole. */
export type VsProblemCode = ProblemCode
export type VsProblem = Problem

/** Said of options that together take fewer than VS Data asks, which the player fills by taking one of them. */
const UNDER_MINIMUM = / together take at least \d+, have \d+$/

/** Whether `problem` is only options taking fewer together than VS Data asks, as a new pick's often do until armed. */
export const vsUnderMinimum = (problem: VsProblem) => problem.code === 'option-group-count' && UNDER_MINIMUM.test(problem.message)

/** What each unit costs, and what the roster's Detachments cost, with every item VS Data does not price named. */
export type VsRosterPrice = {
  units: { points: number; unpriced: string[] }[]
  points: number
  detachmentPoints: number
  unpriced: string[]
}

export const requirements = (option: OptionData): Requirement[] => (option.requires === undefined ? [] : [option.requires].flat())
/** An option's requirements on the unit's other options. */
export const optionRequirements = (option: OptionData): OptionRequirement[] =>
  requirements(option).filter((requirement): requirement is OptionRequirement => 'option' in requirement)

export const modelBounds = (model: Bounds & { bySize?: (Bounds & { size: number })[] }, size: number): Bounds =>
  model.bySize?.find((bounds) => bounds.size === size) ?? model

/** How many times a bound scaled by `per` applies in a unit of `total` models, `carriers` of which can take the option. */
const blocks = (per: Per | undefined, total: number, carriers: number) =>
  carriers === 0 ? 0 : per === 'carrier' ? carriers : per ? Math.floor(total / per.models) : 1

/** How many wargear selections an option takes in a unit of `total` models, `carriers` of which can take it. */
export function optionBounds(option: OptionData, total: number, carriers: number): Bounds {
  const sized = option.bySize?.find(({ size }) => size === total)
  if (sized && carriers > 0) return { min: sized.min, max: sized.max }
  const n = blocks(option.per, total, carriers)
  return { min: option.choose.min * n, max: option.choose.max * n }
}

function holds(when: When | undefined, roster: VsRoster, allegiance?: string, held?: ReadonlyMap<string, number>): boolean {
  if (!when) return true
  return (
    (when.allegiance === undefined || when.allegiance === allegiance) &&
    (when.wargear === undefined || (held?.get(when.wargear) ?? 0) > 0) &&
    (when.faction === undefined || when.faction === roster.faction) &&
    (when.detachment === undefined || grantingDetachments(roster).includes(when.detachment)) &&
    (when.warlord === undefined || roster.units.some((unit) => unit.warlord === when.warlord))
  )
}

/**
 * A unit's keywords in this roster: its own, less those a conditional keyword whose condition holds replaces, and every
 * such conditional keyword, given the allegiance it took and the wargear it carries.
 */
function unitKeywords(unit: UnitData, roster: VsRoster, allegiance?: string, held?: ReadonlyMap<string, number>): string[] {
  const applying = (unit.conditionalKeywords ?? []).filter((conditional) => holds(conditional.when, roster, allegiance, held))
  const replaced = new Set(applying.flatMap((conditional) => conditional.replaces ?? []))
  return [
    ...new Set([...unit.keywords.filter((keyword) => !replaced.has(keyword)), ...applying.flatMap((conditional) => conditional.keywords)]),
  ]
}

/**
 * A picked unit's keywords in this roster, with those its Detachments' rules give it (`detachmentKeywordsOf`); one read by
 * its size alone carries what the catalogue builds, so no wargear gives it any.
 */
export function keywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] {
  const own = ownKeywordsOf(definitions, roster, picked)
  return own ? keywordsBeyond(definitions, roster, picked, own) : []
}

/** A picked unit's keywords once its Detachments' rules and the rules it holds change `own`, its keywords in this roster. */
function keywordsBeyond(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit, own: readonly string[]): string[] {
  const keywords = [...own, ...givenBeyond(definitions, roster, own)]
  return picked.size !== undefined && !picked.models ? keywords : withKeywordChanges(definitions, picked, keywords)
}

/**
 * How a sheet printing a picked unit's own keywords changes to list those it holds in this roster (`keywordsOf`): `given`
 * holds each beyond them, as its Detachments' rules, a conditional keyword its list or wargear meets and the rules it
 * holds give it, as a Marker Drone gives its unit MARKERLIGHT and Daemon of Change a Daemonic Charioteer TZEENTCH and FLY;
 * `removed` each of its own or conditional keywords it doesn't hold, as one a met conditional keyword replaces or a rule
 * it holds takes away, unless a model it fields holds it (`countedKeywordsOf`).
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

/** A picked unit's keywords in this roster before its Detachments' rules give it any; null for a unit VS Data lacks. */
function ownKeywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] | null {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return null
  const sizeOnly = picked.size !== undefined && !picked.models
  return unitKeywords(unit.data, roster, picked.allegiance, sizeOnly ? undefined : carried(definitions, picked))
}

/** The keywords the roster's granting Detachments give a unit holding `own`, each it doesn't already hold, in any case. */
function givenBeyond(definitions: VsDataDefinitions, roster: VsRoster, own: readonly string[]): string[] {
  const held = new Set(upper(own))
  return detachmentKeywordsOf(definitions, grantingDetachments(roster), own).filter((keyword) => !held.has(keyword))
}

/**
 * The keywords `detachments` give a unit holding `keywords`, read from each of their rules' VS Data records by its ID, as
 * Abhuman Auxiliaries makes Ratlings ABHUMAN: each keyword a rule grants outright to the units its recipients name. A grant
 * VS Data marks conditional gives none here, so a choice it offers is never taken for the player: the units it reaches
 * name it in their own `conditionalKeywords`, with when it holds, as Devoted of Ynnead's YNNARI leaves Epic Heroes out and
 * Steel Hammer's CHARACTER is an allegiance a TITANIC unit takes.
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
 * Keywords as the rules a picked unit holds change them, as a Marker Drone gives its unit Markerlight: its unit's, or its
 * bearer's where it fields one model. Removals go before grants, so one another rule it holds gives stays; a leader's is
 * the unit it joins to read.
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
 * A picked unit's keywords with those of each model it fields, as a unit has all its models' keywords: what limits and
 * allies count it by. The Warlord and Enhancement checks read one model's keywords at a time instead.
 */
export function countedKeywordsOf(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit): string[] {
  const counts = modelCounts(definitions, picked)
  const fielded = definitions.modelsOf(picked.unit).flatMap((model) => ((counts.get(model.id) ?? 0) > 0 ? (model.data.keywords ?? []) : []))
  return withKeywordChanges(definitions, picked, [...new Set([...keywordsOf(definitions, roster, picked), ...fielded])])
}

/**
 * A picked unit as mustered, before its Enhancement or upgrade: what the Warlord and Enhancement eligibility read, so
 * neither counts a keyword the unit's own Enhancement slot grants.
 */
export const beforeEnhancement = (picked: VsRosterUnit): VsRosterUnit => ({ ...picked, enhancement: undefined })

/**
 * Whether a picked unit's model is a CHARACTER when the Warlord is chosen: at Select Units, before Enhancements and
 * upgrades, so a CHARACTER keyword either grants, as the Flyboss upgrade's, doesn't count.
 */
export function musteredCharacter(definitions: VsDataDefinitions, roster: VsRoster, picked: VsRosterUnit, model: string): boolean {
  const mustered = beforeEnhancement(picked)
  const own = [...keywordsOf(definitions, roster, mustered), ...(definitions.get('model', model)?.data.keywords ?? [])]
  return withKeywordChanges(definitions, mustered, own).some((keyword) => keyword.toUpperCase() === 'CHARACTER')
}

const holdsAll = (keywords: readonly string[], wanted: readonly string[]) => wanted.every((keyword) => keywords.includes(keyword))
const upper = (keywords: readonly string[]) => keywords.map((keyword) => keyword.toUpperCase())

/** Calls `each` with `n` of the item and with every item it bundles, nested bundles expanded, as a unit carries them. */
function eachBundled(definitions: VsDataDefinitions, id: string, n: number, each: (item: string, n: number) => void) {
  each(id, n)
  for (const [inner, k] of Object.entries(definitions.get('wargear', id)?.data.includes ?? {})) eachBundled(definitions, inner, n * k, each)
}

/** Wargear a unit carries `count` of, through the roster `option` whose selections add them, or on its own without one. */
type CarriedItem = { item: string; count: number; option?: string }

/**
 * What the unit carries (`carried`), told apart by the option that adds each copy. A copy another option replaces is
 * no longer carried, so an option never adds more of an item than the unit still holds.
 */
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
 * Who may bear an Enhancement beyond the keywords its eligibility names: a CHARACTER unless `nonCharacters` and some
 * keyword selector admits a unit without CHARACTER (Archraider's `nonCharacters` still names CHARACTER in each), and never
 * an EPIC HERO unless `epicHeroes`. `enhancementAdmits` holds each bearer to it, and the reference states it beside VS
 * Data's summary, whose Bearer line names only the keywords.
 */
export const enhancementBearer = ({ nonCharacters, epicHeroes, anyOf }: EnhancementData['eligibility']) => ({
  character:
    !nonCharacters || anyOf.every((entry) => upper([...(entry.keywords ?? []), ...(entry.factionKeywords ?? [])]).includes('CHARACTER')),
  epicHero: Boolean(epicHeroes),
})

/** An Enhancement's bearer in words as a line of its own, as its page and reference record print it beside its summary. */
export const enhancementTakenBy = (bearer: string) => `Taken by ${bearer}.`

/**
 * Whether an Enhancement's eligibility admits this unit, before the roster's Warlord is considered. `keywords` are the
 * unit's before its own Enhancement (`keywordsOf` on `beforeEnhancement`), so a unit is admitted by no keyword an
 * Enhancement or upgrade it holds grants.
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
  const bearer = enhancementBearer(eligibility)
  const bears = (keywordsHeld: readonly string[]) => {
    const held = upper(keywordsHeld)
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
  // A model of the unit bears it, with its unit's keywords and its own: one fielded, or any for a unit read by its size alone.
  const sizeOnly = picked.size !== undefined && !picked.models
  const counts = modelCounts(definitions, picked)
  const bearers = definitions.modelsOf(picked.unit).filter((model) => sizeOnly || (counts.get(model.id) ?? 0) > 0)
  const withModel = (model: Definition<'model'>) =>
    withKeywordChanges(definitions, beforeEnhancement(picked), [...keywords, ...(model.data.keywords ?? [])])
  if (!(bearers.length ? bearers.map(withModel) : [keywords]).some(bears)) return false
  // A unit read by its size alone has no wargear read, so what it carries is the catalogue's to check.
  if (sizeOnly) return true
  const carrying = carried(definitions, picked)
  const names = new Set([...carrying].filter(([, n]) => n > 0).map(([id]) => (definitions.get('wargear', id)?.name ?? id).toLowerCase()))
  return (eligibility.requiredWargear ?? []).every((name) => names.has(name.toLowerCase()))
}

/**
 * Whether a unit holds an `automatic` Enhancement of a Detachment its list takes, as each C'tan Shard of the Deceiver holds
 * Pantheon of Woe's Singularity Matrix: the Detachment gives it, so only the keywords its eligibility names decide, never
 * the bearer rules `enhancementAdmits` holds a chosen one to (the Shard is an EPIC HERO).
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

/** The names a cost row may give the roster's army by: its faction's and its parent's, as named and as their IDs read. */
function armiesOf(definitions: VsDataDefinitions, faction: string) {
  const parent = definitions.get('faction', faction)?.data.parent
  return [faction, ...(parent ? [parent] : [])].flatMap((id) => [id.replaceAll('-', ' '), definitions.get('faction', id)?.name ?? id])
}

/**
 * One unit as VS Data prices it: its model count, and each model's where it is read by its models rather than by its
 * size alone; which copy of its datasheet the roster holds it as; the Enhancements it takes; and how many of each item
 * it carries, by default, through a bundle or by its own choice, with the option that adds it.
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
 * What one unit costs in a roster of `roster.faction` with `roster.detachments`, under the rules version's points
 * snapshots: the calculation every current price runs, a VS pick's in `priceVsRoster` and a catalogue pick's read into
 * VS Data IDs alike. A size with several cost rows takes the one `costRowFor` gives the roster, and the mix its model
 * counts are where it has them; read by its size alone, a size priced by its mix of models is left unpriced.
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
 * What the wargear a unit carries adds to its price, as `priceVsUnit` charges it. Two loadouts of a unit differ in price
 * by this alone, so it prices a swap from the unit's own records (`vsUnitRecords`), without its roster.
 */
export function vsWargearPoints(definitions: VsDataDefinitions, picked: VsRosterUnit): number {
  const unit = definitions.get('unit', picked.unit)
  return unit ? carriedPoints(definitions, unit, carriedByOption(definitions, picked)) : 0
}

/**
 * What a unit VS Data fixes to compositions costs at a size its table prints no row for: the one row of that table, where
 * it prints just one and that row names no army, Detachment or mix, since the table then prices the unit whichever
 * composition it fields. The Death Korps Grenadier Squad's prints ten models, the strength of both its compositions: its
 * Heavy Weapons Team, which VS Data counts as one model, stands in for two Grenadiers. Undefined for any other unit.
 */
function compositionCost(unit: Definition<'unit'>, tier: readonly PointsCost[], total: number) {
  const [only, ...others] = tier
  if (!unit.data.compositions?.length || !unit.data.sizes.includes(total) || !only || others.length) return undefined
  if (only.mix || circumstance(only.composition) || typeof only.points !== 'number') return undefined
  return only.points
}

/** VS Data's price of one `item` on the unit, added by `option` where given, by its own points row alone; 0 where it has none. */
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
 * What one `item` the unit carries, added by `option` where given, adds to its price, as `priceVsUnit` charges it: its
 * own points row and those of every item it bundles. A combined choice, as a Dreadknight's "Heavy incinerator and Heavy
 * psycannon", has no row of its own.
 */
export function wargearPoints(definitions: VsDataDefinitions, unit: Definition<'unit'>, item: string, option?: string): number {
  let points = 0
  eachBundled(definitions, item, 1, (piece, n) => (points += n * itemPoints(definitions, unit, piece, option)))
  return points
}

/** The price of every unit and the roster's Detachments under the rules version's points snapshots. */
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
 * What is wrong with one unit's models and wargear alone, in a roster of `army` (its VS Data `faction`) where that is
 * known, as VS Data's `checkUnit` says: an option the army closes may take nothing and an undecided one is held to no
 * minimum (`armyOpens`). A unit the rules version lacks has no definition here, as the picker has nothing to check.
 */
export function checkVsUnit(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  add: (code: VsProblemCode, message: string) => void,
  army?: string,
) {
  for (const { code, message } of checkUnit(definitions, picked, army)) add(code, message)
}

/**
 * How many units of Crucible datasheets (`crucible: true`) a roster holds together, whichever datasheets they are, as VS
 * Data's `CRUCIBLE_UNITS_PER_ROSTER` (vs-data#309). No keyword or per-unit limit can state it: the datasheets share none.
 */
export const CRUCIBLE_UNITS_PER_ROSTER = 3

type CountedUnit = { unit: string; keywords: readonly string[] }
const countedUnits = new WeakMap<VsDataDefinitions, WeakMap<VsRoster, CountedUnit[]>>()

/**
 * The roster's defined units with the keywords limits count each by. A price asks the allowance of every datasheet in
 * the book against one roster object, which nothing changes once built, so its units are read once for all of them.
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
 * How many copies of `unit` the roster may hold, by the limits `checkVsRoster` reads: its own for the battle size, its
 * faction's keyword limits and its ally entry's, each less what the roster's other units already count against it. An
 * ally limit other units lift (`free`) grows with them, and `unlockedBy` names their keywords where that limit is the
 * one that binds. The limit is null where nothing limits the unit.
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
    // The alternatives a unit fits, as `checkRoster` counts them: any one counts it towards `max`.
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
    // The members counted once `copies` more are taken, freed in the order `checkVsRoster` frees them.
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
 * The abilities a picked unit holds by VS Data's typed links: those of the wargear it carries (`rules`), its own
 * (`abilities`) but any the wargear it can take brings, which it holds only with that choice, and its Enhancement.
 */
export function vsHeldAbilities(definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> {
  return new Set([
    ...vsOwnAbilities(definitions, picked.unit),
    ...vsCarriedAbilities(definitions, picked),
    ...(picked.enhancement ? [picked.enhancement] : []),
  ])
}

/** A unit's own abilities, whatever wargear it takes: those its record links that no wargear it can take brings. */
export function vsOwnAbilities(definitions: VsDataDefinitions, unit: string): string[] {
  const bound = choiceBound(definitions, unit)
  return (definitions.get('unit', unit)?.data.abilities ?? []).filter((id) => !bound.has(id))
}

/** The abilities a picked unit holds (`vsHeldAbilities`) but those its player took away (`VsRosterUnit.without`). */
export function vsActingAbilities(definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> {
  const held = vsHeldAbilities(definitions, picked)
  for (const id of picked.without ?? []) held.delete(id)
  return held
}

/** The abilities the wargear a picked unit carries brings (`rules`). */
export const vsCarriedAbilities = (definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> =>
  new Set([...carried(definitions, picked)].flatMap(([id, n]) => (n > 0 ? (definitions.get('wargear', id)?.data.rules ?? []) : [])))

/**
 * The abilities VS Data's links decide for a unit: its own, those the wargear it can take brings, and every Enhancement.
 * Any other, as one another datasheet names but this one's records do not, is the catalogue's to read.
 */
export const vsLinkedAbilities = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> =>
  cachedIn(linkedAbilities, definitions, unit, () => {
    const enhancements = definitions.all('enhancement').map((enhancement) => enhancement.id)
    return new Set([...choiceBound(definitions, unit), ...(definitions.get('unit', unit)?.data.abilities ?? []), ...enhancements])
  })

/** The wargear a unit can carry, by ID: its models' and its own, every option's choices, and what they include. */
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

/** The abilities the wargear a unit can carry brings (`vsUnitWargear`). */
const choiceBound = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> =>
  cachedIn(
    boundAbilities,
    definitions,
    unit,
    () => new Set([...vsUnitWargear(definitions, unit)].flatMap((id) => definitions.get('wargear', id)?.data.rules ?? [])),
  )

/** The abilities every piece of wargear a unit is offered brings, whether or not a pick of it carries the piece. */
export const vsOfferedAbilities = (definitions: VsDataDefinitions, unit: string): ReadonlySet<string> => choiceBound(definitions, unit)

/**
 * The models of a picked unit that bear wargear bringing `ability`, each with how many of its models bear it: those
 * fielded with it that the options they carry leave it to, and the carriers of the options it takes. An option that
 * names no carrier gives none, as VS Data does not say which model takes it. `copies` is how many of the pieces each
 * bearer carries, where more than one, the pieces shared evenly among a model's bearers, as a Coldstar Commander's two
 * Shield Drones; each model's are its own, so a Broadside's Shas'ui may carry one Shield Drone and its Shas'vre two.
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
 * A piece's changes to its bearer's characteristics as `copies` of it make them: what it adds to its bearer once for
 * each copy, as two Shield Drones give their bearer +2 Wounds; a value it sets, or one the whole unit gains, once.
 */
export const changesByCopies = <Change extends CharacteristicChange>(changes: readonly Change[], copies = 1): readonly Change[] =>
  copies > 1
    ? changes.map((change) =>
        change.bearerOnly && change.add !== undefined && change.set === undefined ? { ...change, add: change.add * copies } : change,
      )
    : changes

/** How many of the models a unit fields bear the wargear that brings an ability. */
export type BearerShare = { bearers: number; models: number }

/** How many of the models a picked unit fields bear the wargear that brings `ability` (`vsAbilityBearers`). */
export function vsAbilityShare(definitions: VsDataDefinitions, picked: VsRosterUnit, ability: string): BearerShare {
  return {
    bearers: vsAbilityBearers(definitions, picked, ability).reduce((total, { bearers }) => total + bearers, 0),
    models: [...modelCounts(definitions, picked).values()].reduce((total, count) => total + count, 0),
  }
}

/**
 * Whether what wargear gives its bearer is the whole unit's: where every model the unit fields bears it, as a lone model
 * does or a piece each model carries, since an ability such as Stealth holds only where every model has it. Wargear no
 * model is marked as bearing, as an option naming no carrier, counts as the unit's.
 */
export const borneByEveryModel = ({ bearers, models }: BearerShare) => models <= 1 || bearers === 0 || bearers >= models
const linkedAbilities = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()
const boundAbilities = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()
const unitWargear = new WeakMap<VsDataDefinitions, Map<string, ReadonlySet<string>>>()

/**
 * Whether a model must be the Warlord by its own rule, as a SUPREME COMMANDER is. Only such a Warlord frees another of its
 * kind from the role: one a Detachment requires does not, so the Warlord toggle (`pricing.ts`) and `checkVsRoster` agree.
 */
export const leadsByOwnRule = (definitions: VsDataDefinitions, model: string) =>
  definitions.get('model', model)?.data.warlord === 'required'

/**
 * Every reason the roster is not legal under these definitions, in roster order: VS Data's `checkRoster`, with the
 * keywords this app's rules give units and its unit prices passed in, and Enhancement eligibility read from each
 * Enhancement's rule facts. The points limit and the Detachment points budget are format rules a roster may waive, so
 * `battleFormat.ts` checks them.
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

/** The keywords this app's rules give and take away, which VS Data's checker asks for. */
const keywordsBy =
  (definitions: VsDataDefinitions, roster: VsRoster): CheckOptions['keywords'] =>
  (picked, keywords, scope) =>
    scope === 'fielded' ? withKeywordChanges(definitions, picked, keywords) : keywordsBeyond(definitions, roster, picked, keywords)

/**
 * How many Enhancements the roster counts towards a limit, those its Detachments give automatically included, for a format
 * whose limit is no VS Data battle size's. VS Data's checker says only that a limit is broken, never the count, so this is
 * the smallest limit it accepts. Null where it refuses even the most the roster could hold, one for each unit naming an
 * Enhancement and each its Detachments give automatically: its refusal is then about something other than the count.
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
