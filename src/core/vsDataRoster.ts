import { cachedIn } from './collections'
import { matchesKeywordSelector } from './keywords'
import type {
  ArmyRequirement,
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
}
export type VsRoster = {
  faction: string
  detachments: string[]
  /**
   * The Detachments that shape its units, where the list buys fewer than it stores: the keywords their rules give
   * (`detachmentKeywordsOf`), the conditional keywords and unit limits that name them. A stale list may store one its book
   * doesn't offer, which `detachments` keeps for the checker to report but which shapes nothing (`fieldingDetachments`).
   * Every one of `detachments` where absent.
   */
  grantingDetachments?: string[]
  battleSize?: string
  units: VsRosterUnit[]
}

export type VsProblemCode =
  | 'not-current'
  | 'missing-definition'
  | 'detachment-faction'
  | 'unit-faction'
  | 'unit-model'
  | 'model-count'
  | 'model-group-count'
  | 'unit-size'
  | 'unit-composition'
  | 'unit-option'
  | 'option-choice'
  | 'option-count'
  | 'option-quantity'
  | 'option-uniform'
  | 'option-cap'
  | 'option-unavailable'
  | 'option-group-count'
  | 'enhancement-detachment'
  | 'enhancement-exclusive'
  | 'enhancement-keywords'
  | 'enhancement-repeated'
  | 'roster-limit'
  | 'crucible-limit'
  | 'unit-limit'
  | 'warlord-repeated'
  | 'warlord-ineligible'
  | 'warlord-required'
  | 'enhancement-limit'
  | 'unit-excluded'
  | 'ally-detachment'
  | 'ally-points'
  | 'ally-limit'
  | 'ally-enhancement'
  | 'detachment-group'
  | 'detachment-count'
  | 'detachment-excluded'
  | 'detachment-repeated'
  | 'allegiance-missing'
  | 'allegiance-choice'
  | 'allegiance-requires'
  | 'allegiance-limit'
/** `unit` is the position in the roster, absent for the roster as a whole. */
export type VsProblem = { code: VsProblemCode; unit?: number; message: string }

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

/**
 * Whether the army a unit is taken in, a roster's VS Data `faction`, opens an option its army requirements gate: `true`
 * where every one holds or it has none, `false` where one closes it, and `undefined` where they name armies and `army` is
 * unknown (absent or empty). A caller that cannot say the army gets `undefined` on purpose: an undecided option keeps
 * what a saved list takes of it and is never filled or held to its minimum. Reading it as open would make every Tyranid
 * organism take a Genestealer Cults Specialism; reading it as closed would drop a Black Templars Crucible unit's vows.
 */
export function armyOpens(option: OptionData, army: string | undefined): boolean | undefined {
  const gates = requirements(option).filter((requirement): requirement is ArmyRequirement => !('option' in requirement))
  if (!gates.length) return true
  if (!army) return undefined
  return gates.every((gate) => ('factions' in gate ? gate.factions.includes(army) : !gate.excludedFactions.includes(army)))
}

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

/** The Detachments that shape a roster's units, as `grantingDetachments` says. */
const fieldingDetachments = (roster: VsRoster) => roster.grantingDetachments ?? roster.detachments

function holds(when: When | undefined, roster: VsRoster, allegiance?: string, held?: ReadonlyMap<string, number>): boolean {
  if (!when) return true
  return (
    (when.allegiance === undefined || when.allegiance === allegiance) &&
    (when.wargear === undefined || (held?.get(when.wargear) ?? 0) > 0) &&
    (when.faction === undefined || when.faction === roster.faction) &&
    (when.detachment === undefined || fieldingDetachments(roster).includes(when.detachment)) &&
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
  if (!own) return []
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
function givenBeyond(definitions: VsDataDefinitions, roster: VsRoster, own: string[]): string[] {
  const held = new Set(upper(own))
  return detachmentKeywordsOf(definitions, fieldingDetachments(roster), own).filter((keyword) => !held.has(keyword))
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

/** The unit's model counts, an omitted model at its `min`. */
export function modelCounts(definitions: VsDataDefinitions, picked: VsRosterUnit): Map<string, number> {
  return new Map(
    definitions
      .modelsOf(picked.unit)
      .map((model) => [model.id, picked.models && Object.hasOwn(picked.models, model.id) ? picked.models[model.id]! : model.data.min]),
  )
}

/** Calls `each` with `n` of the item and with every item it bundles, nested bundles expanded, as a unit carries them. */
function eachBundled(definitions: VsDataDefinitions, id: string, n: number, each: (item: string, n: number) => void) {
  each(id, n)
  for (const [inner, k] of Object.entries(definitions.get('wargear', id)?.data.includes ?? {})) eachBundled(definitions, inner, n * k, each)
}

/** How many of each wargear the unit carries: its models' and its own, changed by the options it takes, bundles expanded. */
export function carried(definitions: VsDataDefinitions, picked: VsRosterUnit): Map<string, number> {
  const held = new Map<string, number>()
  const carry = (id: string, n: number) => eachBundled(definitions, id, n, (item, k) => held.set(item, (held.get(item) ?? 0) + k))
  const counts = modelCounts(definitions, picked)
  for (const model of definitions.modelsOf(picked.unit))
    for (const [id, n] of Object.entries(model.data.wargear)) carry(id, n * (counts.get(model.id) ?? 0))
  for (const [id, n] of Object.entries(definitions.get('unit', picked.unit)?.data.wargear ?? {})) carry(id, n)
  for (const option of definitions.optionsOf(picked.unit)) {
    for (const [id, n] of Object.entries(picked.options?.[option.id] ?? {})) {
      if (!(n > 0)) continue
      carry(id, n)
      for (const [replaced, k] of Object.entries(option.data.replaces ?? {})) carry(replaced, -n * k)
    }
  }
  return held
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
 * How many Enhancements `units` count towards a roster's limit, as `checkVsRoster` counts them: each first copy of one,
 * an Upgrade's included, and never one `outsideLimit`.
 */
export function countedEnhancements(definitions: VsDataDefinitions, units: readonly VsRosterUnit[]): number {
  const counted = units.flatMap((picked) => {
    const enhancement = picked.enhancement ? definitions.get('enhancement', picked.enhancement) : undefined
    return enhancement && !enhancement.data.outsideLimit ? [enhancement.id] : []
  })
  return new Set(counted).size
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
  const carriedPoints = priced.carried.reduce(
    (sum, { item, count, option }) => sum + count * itemPoints(definitions, unit, item, option),
    0,
  )
  return { points: unitPoints + enhancementPoints + carriedPoints, unpriced: missing }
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
 * known: an option the army closes may take nothing and an undecided one is held to no minimum (`armyOpens`).
 */
export function checkVsUnit(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  add: (code: VsProblemCode, message: string) => void,
  army?: string,
) {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return add('missing-definition', `unit:${picked.unit} has no definition`)
  const models = definitions.modelsOf(unit.id)
  const counts = modelCounts(definitions, picked)
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
  for (const model of models) {
    const count = counts.get(model.id)!
    const { min, max } = modelBounds(model.data, total)
    if (!Number.isSafeInteger(count) || count < min || count > max)
      add('model-count', `${model.name} needs ${min}-${max} models, has ${count}`)
  }
  for (const group of unit.data.modelGroups ?? []) {
    const count = group.models.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0)
    const { min, max } = modelBounds(group, total)
    if (count < min || count > max) {
      const names = group.models.map((id) => definitions.get('model', id)?.name ?? id)
      add('model-group-count', `${names.join(', ')} together need ${min}-${max} models, have ${count}`)
    }
  }
  if (!unit.data.sizes.includes(total)) add('unit-size', `${unit.name} fields ${unit.data.sizes.join(' or ')} models, has ${total}`)
  const fits = (composition: Record<string, Bounds>) =>
    models.every(
      (model) => counts.get(model.id)! >= (composition[model.id]?.min ?? 0) && counts.get(model.id)! <= (composition[model.id]?.max ?? 0),
    )
  if (unit.data.compositions && !unit.data.compositions.some(fits))
    add('unit-composition', `${unit.name} fields its models in none of its compositions`)

  const options = definitions.optionsOf(unit.id)
  for (const [id, chosen] of Object.entries(picked.options ?? {})) {
    if (!definitions.get('roster-option', id)) {
      add('missing-definition', `roster-option:${id} has no definition`)
      continue
    }
    const option = options.find((candidate) => candidate.id === id)
    if (!option) {
      add('unit-option', `roster-option:${id} is not offered to ${unit.name}`)
      continue
    }
    const selections = Object.entries(chosen)
    if (selections.some(([, n]) => !Number.isSafeInteger(n) || n < 0))
      add('option-quantity', `${option.name} needs non-negative whole counts`)
    for (const [wargear] of selections.filter(([, n]) => n > 0))
      if (!option.data.choices.includes(wargear)) add('option-choice', `${option.name} does not offer wargear:${wargear}`)
  }
  const takenOf = (optionId: string, only?: readonly string[]) =>
    Object.entries(picked.options?.[optionId] ?? {})
      .filter(([wargear, n]) => n > 0 && (!only || only.includes(wargear)))
      .reduce((sum, [, n]) => sum + n, 0)
  for (const option of options) {
    const carriers = option.data.carrier ? (counts.get(option.data.carrier) ?? 0) : total
    const opens = armyOpens(option.data, army)
    const bounds = optionBounds(option.data, total, carriers)
    const { min, max } = opens === true ? bounds : { min: 0, max: bounds.max }
    const taken = takenOf(option.id)
    if (opens === false && taken > 0)
      add('option-unavailable', `${option.name} is not offered in ${definitions.get('faction', army!)?.name ?? army} armies`)
    const substitutes = option.data.substitutes ?? []
    const substituted = takenOf(option.id, substitutes)
    const kinds = Object.entries(picked.options?.[option.id] ?? {}).filter(([w, n]) => n > 0 && !substitutes.includes(w)).length
    if (taken < min || taken > max) add('option-count', `${option.name} takes ${min}-${max}, has ${taken}`)
    else if (option.data.uniform && (kinds > 1 || (taken > substituted && taken !== max)))
      add('option-uniform', `${option.name} is taken ${max} times with one choice besides its substitutes, or not at all`)
    for (const cap of option.data.caps ?? []) {
      const sized = cap.bySize?.find((row) => row.size === total)
      const most = sized && carriers > 0 ? sized.max : cap.max * blocks(cap.per, total, carriers)
      const capped = takenOf(option.id, cap.choices)
      if (capped > most)
        add('option-cap', `${option.name} takes at most ${most} of ${cap.choices.map((w) => `wargear:${w}`).join(', ')}, has ${capped}`)
    }
    for (const requirement of optionRequirements(option.data))
      if (taken > 0 && takenOf(requirement.option, requirement.choices) === 0)
        add(
          'option-unavailable',
          `${option.name} needs one of ${requirement.choices.map((w) => `wargear:${w}`).join(', ')} from roster-option:${requirement.option}`,
        )
  }
  // Uniform options of several carriers take one choice together, leaving out one whose carriers are not fielded or
  // took nothing but substitutes, as many as it allows (none where its maximum is 0).
  for (const group of unit.data.uniformOptions ?? []) {
    const members = group.flatMap((id) => options.filter((option) => option.id === id))
    const chosen = members.flatMap((option) => {
      const carriers = option.data.carrier ? (counts.get(option.data.carrier) ?? 0) : total
      const substitutes = option.data.substitutes ?? []
      const { max } = optionBounds(option.data, total, carriers)
      if (!carriers || takenOf(option.id, substitutes) === max) return []
      return [
        Object.entries(picked.options?.[option.id] ?? {})
          .filter(([wargear, n]) => n > 0 && !substitutes.includes(wargear))
          .map(([wargear]) => wargear),
      ]
    })
    const choices = new Set(chosen.flat())
    if (choices.size > 1 || (choices.size === 1 && chosen.some((taken) => !taken.length)))
      add('option-uniform', `${members.map((option) => option.name).join(', ')} take one choice together, or none of them takes one`)
  }
  for (const group of unit.data.optionGroups ?? []) {
    const taken = group.options.reduce((sum, { option, choices, weight = 1 }) => sum + weight * takenOf(option, choices), 0)
    const carriers = group.carrier ? (counts.get(group.carrier) ?? 0) : total
    const most = group.bySize?.find((row) => row.size === total)?.max ?? group.max * blocks(group.per, total, carriers)
    const least = (group.min ?? 0) * blocks(group.per, total, carriers)
    // A limit on named wargear across options is said of that wargear, as a Command Squad's one Medi-pack, with what each
    // counts for where that is more than one, as a Daemonic Charioteer's Daemon of Blood.
    const weights = new Map(group.options.flatMap(({ choices, weight = 1 }) => (choices ?? []).map((id) => [id, weight] as const)))
    const wargear = group.options.every(({ choices }) => choices?.length)
      ? [...weights].map(([id, weight]) => (weight === 1 ? `wargear:${id}` : `wargear:${id} (counts as ${weight})`))
      : null
    const names = (wargear ?? group.options.map(({ option }) => `roster-option:${option}`)).join(', ')
    if (taken > most) add('option-group-count', `${names} together take at most ${most}, have ${taken}`)
    else if (taken < least) add('option-group-count', `${names} together take at least ${least}, have ${taken}`)
  }
}

/**
 * How many units of Crucible datasheets (`crucible: true`) a roster holds together, whichever datasheets they are, as VS
 * Data's `CRUCIBLE_UNITS_PER_ROSTER` (vs-data#309). No keyword or per-unit limit can state it: the datasheets share none.
 */
export const CRUCIBLE_UNITS_PER_ROSTER = 3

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
  const others = roster.units.filter((picked) => picked.unit !== unit && definitions.get('unit', picked.unit))
  const othersKeywords = others.map((picked) => countedKeywordsOf(definitions, roster, picked))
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
    const { max } = shared.detachments?.find((row) => fieldingDetachments(roster).includes(row.detachment)) ?? shared
    if (max === undefined || !holdsAll(keywords, shared.keywords)) continue
    const counted = othersKeywords.filter((held) => holdsAll(held, shared.keywords)).length
    found.push({ limit: Math.max(0, max - counted), unlockedBy: null })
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

/**
 * Whether the unit's faction limits it by its own name in a keyword the unit does not hold exactly, as when a release
 * spells the name's apostrophe differently in the two: `checkVsRoster` compares keywords exactly, so it cannot hold the
 * unit to that limit, and neither can `vsUnitAllowance`.
 */
export function vsNameLimitUnheld(definitions: VsDataDefinitions, roster: VsRoster, unit: string): boolean {
  const record = definitions.get('unit', unit)
  if (!record) return false
  const name = sameName(record.name)
  const held = countedKeywordsOf(definitions, roster, { unit, size: record.data.sizes[0] })
  return (definitions.get('faction', roster.faction)?.data.unitLimits ?? []).some(
    (limit) => limit.keywords.some((keyword) => sameName(keyword) === name) && !holdsAll(held, limit.keywords),
  )
}

const sameName = (text: string) => text.toUpperCase().replaceAll('’', "'")

const keywordNames = (keywords: readonly string[]) =>
  keywords.map((keyword) => keyword.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())).join(' ')

/**
 * The abilities a picked unit holds by VS Data's typed links: those of the wargear it carries (`rules`), its own
 * (`abilities`) but any the wargear it can take brings, which it holds only with that choice, and its Enhancement.
 */
export function vsHeldAbilities(definitions: VsDataDefinitions, picked: VsRosterUnit): Set<string> {
  const bound = choiceBound(definitions, picked.unit)
  const own = (definitions.get('unit', picked.unit)?.data.abilities ?? []).filter((id) => !bound.has(id))
  return new Set([...own, ...vsCarriedAbilities(definitions, picked), ...(picked.enhancement ? [picked.enhancement] : [])])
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
 * Every reason the roster is not legal under these definitions, in roster order: VS Data's `checkRoster`
 * (`src/roster-definitions/roster.ts`), with Enhancement eligibility read from each Enhancement's rule facts. The
 * points limit and the Detachment points budget are format rules a roster may waive, so `battleFormat.ts` checks them.
 */
export function checkVsRoster(definitions: VsDataDefinitions, roster: VsRoster, price = priceVsRoster(definitions, roster)): VsProblem[] {
  const problems: VsProblem[] = []
  const current = (kind: Parameters<VsDataDefinitions['get']>[0], id: string, unit?: number) => {
    if (definitions.get(kind, id)) return true
    const gone = kind === 'unit' && definitions.unavailable.has(id)
    problems.push({
      code: gone ? 'not-current' : 'missing-definition',
      ...(unit === undefined ? {} : { unit }),
      message: gone ? `${kind}:${id} is not in this rules version` : `${kind}:${id} has no definition`,
    })
    return false
  }
  const rosterProblem = (code: VsProblemCode, message: string) => problems.push({ code, message })
  const battleSize = roster.battleSize && current('battle-size', roster.battleSize) ? roster.battleSize : undefined
  const size = battleSize ? definitions.get('battle-size', battleSize)!.data : undefined
  const faction = current('faction', roster.faction) ? definitions.get('faction', roster.faction)!.data : undefined
  const own = new Set([roster.faction, ...(faction?.parent ? [faction.parent] : [])])
  const detachmentIds = roster.detachments
  const without = faction?.withoutDetachments
  if (without ? detachmentIds.length > 0 : detachmentIds.length === 0 || detachmentIds.length > 3)
    rosterProblem(
      'detachment-count',
      `a ${roster.faction} roster has ${without ? 'no detachments' : 'one to three detachments'}, has ${detachmentIds.length}`,
    )
  for (const [at, id] of detachmentIds.entries())
    if (detachmentIds.indexOf(id) < at) rosterProblem('detachment-repeated', `detachment:${id} is listed more than once`)
  const detachments = [...new Set(detachmentIds)].filter((id) => current('detachment', id)).map((id) => definitions.get('detachment', id)!)
  const groups = new Map<string, string>()
  for (const detachment of detachments) {
    if (faction && !own.has(detachment.data.faction))
      rosterProblem('detachment-faction', `detachment:${detachment.id} is not a ${roster.faction} detachment`)
    else if (faction?.excludedDetachments?.includes(detachment.id))
      rosterProblem('detachment-excluded', `detachment:${detachment.id} is excluded from ${roster.faction} rosters`)
    const { group } = detachment.data
    if (group === undefined) continue
    if (groups.has(group)) rosterProblem('detachment-group', `${detachment.name} shares ${group} with detachment:${groups.get(group)}`)
    else groups.set(group, detachment.id)
  }
  const excluded = new Set([...(faction?.excludedUnits ?? []), ...detachments.flatMap((detachment) => detachment.data.excludedUnits ?? [])])
  const granted = new Set([...detachments.flatMap((detachment) => detachment.data.warlords ?? []), ...(without?.warlords ?? [])])
  // The Warlord must be one of each list: each of the roster's Detachments' and a faction's without Detachments.
  const requiredWarlords = [
    ...detachments.flatMap((detachment) =>
      detachment.data.requiredWarlords ? [{ name: detachment.name, models: detachment.data.requiredWarlords }] : [],
    ),
    ...(without ? [{ name: definitions.get('faction', roster.faction)?.name ?? roster.faction, models: without.warlords }] : []),
  ]
  const allies = faction?.allies ?? []
  // A unit belongs to the first entry that offers it under one of the roster's detachments, and only that entry counts it.
  const entryOf = (unit: string) =>
    allies.findIndex((ally) => ally.units.includes(unit) && (!ally.detachments || ally.detachments.some((d) => detachmentIds.includes(d))))
  const members = allies.map(() => [] as number[])
  const keywordsAt: string[][] = []
  const copies = new Map<string, number>()
  let crucibleUnits = 0
  const enhancementCounts = new Map<string, number>()
  let enhancementCount = 0
  const unitLimits = (faction?.unitLimits ?? []).map((limit) => {
    const row = limit.detachments?.find((d) => fieldingDetachments(roster).includes(d.detachment)) ?? limit
    return { keywords: limit.keywords, min: row.min, max: row.max, count: 0 }
  })
  const warlords = roster.units.filter((unit) => unit.warlord !== undefined).length
  roster.units.forEach((picked, at) => {
    const add = (code: VsProblemCode, message: string) => problems.push({ code, unit: at, message })
    if (!current('unit', picked.unit, at)) return
    const unit = definitions.get('unit', picked.unit)!
    const keywords = keywordsOf(definitions, roster, picked)
    const counted = countedKeywordsOf(definitions, roster, picked)
    keywordsAt[at] = counted
    const entry = entryOf(unit.id)
    const offered = allies.filter((ally) => ally.units.includes(unit.id))
    if (entry >= 0) members[entry]!.push(at)
    else if (offered.length > 0)
      add(
        'ally-detachment',
        `${unit.name} needs one of ${offered
          .flatMap((ally) => ally.detachments ?? [])
          .map((d) => `detachment:${d}`)
          .join(', ')}`,
      )
    else if (!own.has(unit.data.faction)) add('unit-faction', `${unit.name} is not a ${roster.faction} unit`)
    if (excluded.has(unit.id)) add('unit-excluded', `${unit.name} is excluded from this roster`)
    copies.set(unit.id, (copies.get(unit.id) ?? 0) + 1)
    const limit =
      unit.data.limits?.find((row) => row.battleSize === battleSize && holds(row.when, roster))?.perRoster ??
      unit.data.perRoster ??
      size?.duplicates
    if (copies.get(unit.id) === (limit ?? Infinity) + 1) add('roster-limit', `${unit.name} is limited to ${limit} per roster`)
    if (unit.data.crucible && ++crucibleUnits === CRUCIBLE_UNITS_PER_ROSTER + 1)
      add('crucible-limit', `a roster holds at most ${CRUCIBLE_UNITS_PER_ROSTER} Crucible units across all datasheets`)
    for (const shared of unitLimits) {
      if (!holdsAll(counted, shared.keywords)) continue
      shared.count++
      if (shared.count === (shared.max ?? Infinity) + 1)
        add('unit-limit', `a roster holds at most ${shared.max} ${shared.keywords.join(' ')} units`)
    }

    const models = definitions.modelsOf(unit.id)
    for (const id of Object.keys(picked.models ?? {}))
      if (current('model', id, at) && !models.some((model) => model.id === id)) add('unit-model', `model:${id} is not part of ${unit.name}`)
    if (picked.warlord !== undefined) {
      const warlord = picked.warlord
      const inUnit = models.some((model) => model.id === warlord)
      if (current('model', warlord, at) && !inUnit) add('unit-model', `model:${warlord} is not part of ${unit.name}`)
      if (warlords > 1) add('warlord-repeated', 'a roster has one warlord')
      // A unit read by its size alone fields the Warlord's model as the catalogue builds it.
      const fielded = picked.size !== undefined && !picked.models ? true : (modelCounts(definitions, picked).get(warlord) ?? 0) > 0
      const character = musteredCharacter(definitions, roster, picked, warlord)
      const barred = models.find((model) => model.id === warlord)?.data.warlord === false
      if (inUnit && !fielded) add('warlord-ineligible', `model:${warlord} is not fielded in ${unit.name}`)
      else if (inUnit && !granted.has(warlord) && (barred || !character || offered.length > 0 || !own.has(unit.data.faction)))
        add('warlord-ineligible', `${unit.name} cannot hold the warlord`)
      for (const required of requiredWarlords)
        if (inUnit && !required.models.includes(warlord))
          add('warlord-required', `${required.name} needs one of ${required.models.map((m) => `model:${m}`).join(', ')} as warlord`)
    }
    if (picked.size === undefined || picked.models) checkVsUnit(definitions, picked, add, roster.faction)
    else if (!unit.data.sizes.includes(picked.size))
      add('unit-size', `${unit.name} fields ${unit.data.sizes.join(' or ')} models, has ${picked.size}`)

    const offers = (unit.data.allegiances ?? []).filter((offer) => !offer.detachment || detachmentIds.includes(offer.detachment))
    if (picked.allegiance === undefined) {
      if (offers.some((offer) => offer.required)) add('allegiance-missing', `${unit.name} needs an allegiance`)
    } else if (current('allegiance', picked.allegiance, at)) {
      const allegiance = picked.allegiance
      const offer = offers.find((candidate) => candidate.choices.includes(allegiance))
      const needed = offer?.requires?.[allegiance]
      if (!offer) add('allegiance-choice', `${unit.name} cannot take allegiance:${allegiance}`)
      else if (needed && !((carried(definitions, picked).get(needed) ?? 0) > 0))
        add('allegiance-requires', `allegiance:${allegiance} needs ${unit.name} to carry wargear:${needed}`)
    }

    if (picked.enhancement && current('enhancement', picked.enhancement, at)) {
      const enhancement = definitions.get('enhancement', picked.enhancement)!
      if (!detachmentIds.includes(enhancement.data.detachment))
        add('enhancement-detachment', `${enhancement.name} belongs to another detachment`)
      for (const keeper of detachments) {
        const kept = keeper.data.exclusiveEnhancements?.keywords
        if (kept && keeper.id !== enhancement.data.detachment && holdsAll(keywords, kept))
          add('enhancement-exclusive', `${unit.name} takes only ${keeper.name} enhancements`)
      }
      if (entry >= 0 && !allies[entry]!.enhancements) add('ally-enhancement', `${unit.name} cannot take enhancements`)
      if (!enhancementAdmits(definitions, enhancement, picked, keywordsOf(definitions, roster, beforeEnhancement(picked))))
        add('enhancement-keywords', `${unit.name} cannot take ${enhancement.name}`)
      if (enhancement.data.eligibility.notWarlord && picked.warlord !== undefined)
        add('enhancement-keywords', `${enhancement.name} cannot be taken by the warlord`)
      const taken = (enhancementCounts.get(enhancement.id) ?? 0) + 1
      enhancementCounts.set(enhancement.id, taken)
      // Each Enhancement here is its rule facts' block, whose `perRoster` is absent for one copy, an Upgrade's included;
      // only a first copy counts towards the battle size's limit.
      const most = enhancement.data.perRoster ?? 1
      if (taken > most) add('enhancement-repeated', `${enhancement.name} is taken at most ${most === 1 ? 'once' : `${most} times`}`)
      if (!enhancement.data.outsideLimit && taken === 1 && ++enhancementCount === (size?.enhancements ?? Infinity) + 1)
        add('enhancement-limit', `a roster takes at most ${size!.enhancements} enhancements`)
    }
  })
  for (const shared of unitLimits)
    if (shared.count < (shared.min ?? 0))
      rosterProblem('unit-limit', `a roster holds at least ${shared.min} ${shared.keywords.join(' ')} units, has ${shared.count}`)
  allies.forEach((ally, at) => {
    const units = members[at]!
    const allyPoints = units.reduce((sum, i) => sum + (price.units[i]?.points ?? 0), 0)
    // The allies are named by the factions of the units the roster takes under the entry, as Deathwatch or Chaos Daemons.
    const factions = [...new Set(units.flatMap((i) => definitions.get('unit', roster.units[i]!.unit)?.data.faction ?? []))]
    const named = factions.map((id) => definitions.get('faction', id)?.name ?? id).join(' and ')
    for (const row of ally.points ?? [])
      if (row.battleSize === battleSize && allyPoints > row.max)
        rosterProblem('ally-points', `allied ${named} units cost at most ${row.max} points, cost ${allyPoints}`)
    for (const limit of ally.limits ?? []) {
      if (limit.battleSize !== battleSize) continue
      const under = units.filter((i) => holdsAll(keywordsAt[i]!, limit.keywords))
      const freed = new Set<number>()
      for (const free of limit.free ?? []) {
        const backing = keywordsAt.filter((keywords) => keywords && holdsAll(keywords, free.per)).length
        for (const member of under.filter((i) => !freed.has(i) && holdsAll(keywordsAt[i]!, free.keywords)).slice(0, backing))
          freed.add(member)
      }
      const counted = under.length - freed.size
      if (counted > limit.max)
        rosterProblem('ally-limit', `a roster holds at most ${limit.max} allied ${limit.keywords.join(' ')} units, has ${counted}`)
    }
    if (ally.oneLimit) {
      const sets = (ally.limits ?? []).filter((limit) => limit.battleSize === battleSize).map((limit) => limit.keywords)
      const under = units.filter((i) => sets.some((set) => holdsAll(keywordsAt[i]!, set)))
      if (sets.length > 0 && !sets.some((set) => under.every((i) => holdsAll(keywordsAt[i]!, set))))
        rosterProblem('ally-limit', 'allied units fall under one of their limits only')
    }
  })
  for (const detachment of detachments)
    for (const { allegiances, min, max } of detachment.data.allegianceLimits ?? []) {
      const count = roster.units.filter((unit) => unit.allegiance !== undefined && allegiances.includes(unit.allegiance)).length
      if (count < (min ?? 0) || count > (max ?? Infinity))
        rosterProblem(
          'allegiance-limit',
          `${detachment.name} needs ${min ?? 0}-${max ?? 'any'} units with ${allegiances.map((a) => `allegiance:${a}`).join(', ')}, has ${count}`,
        )
    }
  if (warlords === 0)
    for (const required of requiredWarlords)
      rosterProblem('warlord-required', `${required.name} needs one of ${required.models.map((m) => `model:${m}`).join(', ')} as warlord`)
  // A model that must be the Warlord, as a SUPREME COMMANDER, is it unless another such model already is.
  const mustLead = (picked: VsRosterUnit) =>
    definitions
      .modelsOf(picked.unit)
      .filter((model) => model.data.warlord === 'required' && (modelCounts(definitions, picked).get(model.id) ?? 0) > 0)
  const holder = roster.units.find((unit) => unit.warlord !== undefined)
  if (holder && !leadsByOwnRule(definitions, holder.warlord!))
    roster.units.forEach((picked, at) => {
      if (current('unit', picked.unit, at))
        for (const model of mustLead(picked))
          problems.push({ code: 'warlord-required', unit: at, message: `model:${model.id} must be the warlord` })
    })
  return problems
}
