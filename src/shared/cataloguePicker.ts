import { cachedIn } from '../core/collections'
import { type CatalogueIndex, type Definition, nameOf, targetOf } from '../core/catalogue'
import { formatDatasheetLimit, isKotcLimit, kotcDatasheetRepeatable, kotcUnitExclusions } from '../core/battle'
import {
  battleSizeSelection,
  hiddenByRules,
  keywordNames,
  keywordsBySelection,
  rosterLimit,
  type Selection,
  rosterAllowance,
} from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import type { UnitGroup } from '../core/unitGroups'
import type { UnitSummary } from '../contracts/catalogue'
import { datasheetConstructionFactsIn, datasheetSearchFieldsIn, toughnessOf } from './catalogue'
import { datasheetSlug, datasheetsOf, type LoadedCatalogue } from './catalogueIndex'
import { type DatasheetSearchFields, searchDatasheetEntries } from '../core/datasheetSearch'
import { rosterDetachments } from './rosterDetachments'
import { vsDataDetachmentsOffering, vsRosterDefinitions } from './vsDataLegality'
import { alliedSource, vsDataOffer, vsDataRefused, vsOnlyUnitOf, vsOnlyUnitsIn, vsPageUnitsIn, vsUnitName } from './vsDataOffers'
import { vsDataCheck, vsDataChecks } from './vsDataLegality'
import { keywordsOf, type VsRoster, vsNameLimitUnheld, vsUnitAllowance } from '../core/vsDataRoster'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsShelfKeywords } from '../core/vsDataShelf'
import { vsOnlyLines, vsOnlySearchFields, vsUnitLineProfile } from './vsOnlySheet'
import { battleSizesOf, vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { isNonMatchedPlayIn, isOfferedDatasheetIn, listPriceOf, nonMatchedPlayKindIn, rosterPrices, seedListPrice } from './catalogueUnit'
import { completeSteps, type Steps, type Stepwise, stepwise } from './steps'

/** Derived from one immutable catalogue snapshot. Search filters this list in memory. */
const unitSummaryCache = new WeakMap<LoadedCatalogue, Map<string, Stepwise<UnitSummary[]>>>()

const GROUP_BY_CATEGORY = new Map<string, UnitGroup>([
  ['epic hero', 'epic-hero'],
  ['character', 'character'],
  ['battleline', 'battleline'],
  ['infantry', 'infantry'],
  ['swarm', 'swarm'],
  ['mounted', 'mounted'],
  ['beast', 'beast'],
  // VS Data spells the keyword in the plural, as Fenrisian Wolves' BEASTS.
  ['beasts', 'beast'],
  ['monster', 'monster'],
  ['vehicle', 'vehicle'],
  ['drone', 'drone'],
  ['dedicated transport', 'transport'],
  ['fortification', 'fortification'],
])

/**
 * The primary category is on the datasheet, so a link is read together with what it
 * points at.
 *
 * A datasheet can print more than one, and the first is not always the one a player
 * sorts by: a Reaver Titan prints `Allies: Titanicus Traitoris` ahead of `Vehicle`.
 * So the first that names a shelf wins, and one whose claims are all bookkeeping
 * stays under Other rather than borrowing a shelf from a secondary keyword.
 */
function groupOf(entry: Definition, target: Definition): UnitGroup {
  const categories = [...(entry.categoryLinks ?? []), ...(target.categoryLinks ?? [])]
  for (const link of categories) {
    if (!link.primary) continue
    const shelf = shelfOfCategory(link.name)
    if (shelf) return shelf
  }
  return entry.id.startsWith('profile-unit-') ? shelfOfNames(categories.map((link) => link.name)) : 'other'
}

/** The shelf a unit's category or keyword names put it on, the most telling first. */
export function shelfOfNames(names: readonly (string | undefined)[]): UnitGroup {
  const shelves = names.flatMap((name) => shelfOfCategory(name) ?? [])
  return (['epic-hero', 'character', 'battleline', 'transport'] as const).find((shelf) => shelves.includes(shelf)) ?? shelves[0] ?? 'other'
}

/** The shelf of a VS Data unit with no catalogue entry, the picker and a roster alike (`vsShelfKeywords`). */
export const vsShelfOf = (definitions: VsDataDefinitions, unitId: string, own: readonly string[]): UnitGroup =>
  shelfOfNames(vsShelfKeywords(definitions, unitId, own))

const shelfOfCategory = (name: string | undefined) => GROUP_BY_CATEGORY.get((name ?? '').trim().toLowerCase())

/** The same shelf by entry id, so a roster and the picker cannot sort a unit differently. */
export function groupOfEntry(index: CatalogueIndex, entryId: string): UnitGroup {
  const entry = index.definitions.get(entryId)
  return entry ? groupOf(entry, targetOf(entry, index.definitions)) : 'other'
}

/** The shelf a list's rules move a unit to, as Bridgehead Strike makes Tempestus Scions Battleline, or its datasheet's own. */
export const shelfIn = (index: CatalogueIndex, entryId: string, primaries: readonly string[]): UnitGroup =>
  primaries.map((id) => shelfOfCategory(index.categories.get(id)?.name)).find(Boolean) ?? groupOfEntry(index, entryId)

const defaultSelections = new WeakMap<LoadedCatalogue, Map<string, Selection | null>>()

/** A datasheet's keywords and shelf as one more copy of it in the roster would have them, which its detachments can change. */
function listedUnitFacts(loaded: LoadedCatalogue, catalogueId: string, entryId: string, roster: readonly Selection[]) {
  const selection = cachedIn(defaultSelections, loaded, `${catalogueId}:${entryId}`, () =>
    defaultSelection(entryId, loaded.index, { primaryCatalogueId: catalogueId }),
  )
  if (!selection) return null
  const held = keywordsBySelection([...roster, selection], loaded.index, { primaryCatalogueId: catalogueId }).at(-1)!
  return { keywords: keywordNames(held.keywords, loaded.index), group: shelfIn(loaded.index, entryId, held.primaries) }
}

const detachmentFactsCache = new WeakMap<LoadedCatalogue, Map<string, ReturnType<typeof listedUnitFacts>>>()

/** `listedUnitFacts` for a roster of just its detachments, which is what the picker offers from; null with none chosen. */
export function detachmentUnitFacts(loaded: LoadedCatalogue, catalogueId: string, entryId: string, detachments: readonly Selection[]) {
  if (!detachments.length) return null
  return cachedIn(detachmentFactsCache, loaded, `${JSON.stringify(detachments)}:${catalogueId}:${entryId}`, () =>
    listedUnitFacts(loaded, catalogueId, entryId, detachments),
  )
}

/**
 * The pickable datasheets in a book, with the price of the smallest legal version
 * of each. Points are derived here and never stored: the data revision is what a
 * roster pins, and the number follows from it.
 *
 * Pricing is the same `buildUnit` the roster itself goes through, so a number in
 * the picker cannot disagree with the number the unit costs once added. Every
 * datasheet the book offers is priced: the largest is under two hundred and the
 * whole of it costs a fraction of a second, which is a great deal cheaper than a
 * page that silently ends at the letter I.
 */
export function unitsIn(loaded: LoadedCatalogue, catalogueId: string, query: string, options: UnitListOptions = {}): UnitSummary[] {
  return searchDatasheetEntries(unitSummaries(loaded, catalogueId, options).get(), query.trim().toLowerCase(), (unit) =>
    searchFieldsOf(loaded, catalogueId, unit.id),
  )
}

/** What search reads of a datasheet, and of a unit only VS Data defines, by its records (`vsOnlySearchFields`). */
export function searchFieldsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetSearchFields | null {
  return datasheetSearchFieldsIn(loaded, catalogueId, entryId) ?? vsOnlySearchFields(loaded, catalogueId, entryId)
}

export type UnitListOptions = {
  factionCards?: boolean
  battleSize?: number
  waivedRules?: readonly string[]
  detachmentIds?: readonly string[]
  /** Also list Legends and Crucible datasheets, as the roster picker does. */
  nonMatchedPlay?: boolean
}

/** Whether a faction page narrows the book to its own faction, which VS Data's records say wherever it places the book. */
const narrowsToFaction = (loaded: LoadedCatalogue, catalogueId: string, factionCards = false) =>
  Boolean(factionCards && vsDataOffer(loaded, catalogueId))

/** The datasheets a book's list holds before pricing, so a count of them matches the list. */
export function listedDatasheets(
  loaded: LoadedCatalogue,
  catalogueId: string,
  { factionCards, nonMatchedPlay = false }: Pick<UnitListOptions, 'factionCards' | 'nonMatchedPlay'> = {},
) {
  const included = narrowsToFaction(loaded, catalogueId, factionCards)
  const offer = vsDataOffer(loaded, catalogueId)
  return [...datasheetsOf(loaded.index, catalogueId)].flatMap((id) => {
    const entry = loaded.index.definitions.get(id)
    if (!entry || offer?.refused.has(id)) return []
    if (!isOfferedDatasheetIn(loaded, catalogueId, id, entry, nonMatchedPlay)) return []
    // A faction page lists the datasheets VS Data files under the book's own faction, so an ally such as an Imperial
    // Knight is left to the builder's allies. Legends and Crucible datasheets stay listed.
    if (included && !isNonMatchedPlayIn(loaded, catalogueId, id) && offer?.allies.get(id) !== null) return []
    return [{ id, entry, name: nameOf(entry, loaded.index.definitions) }]
  })
}

const listedUnitIds = new WeakMap<LoadedCatalogue, Map<string, Set<string>>>()
const detachmentOffers = new WeakMap<LoadedCatalogue, Map<string, string[] | null>>()

/**
 * The detachments that would offer a datasheet the roster's own detachments hide, or null when they offer it: the ones
 * VS Data's ally entries name where VS Data places the list and reads the datasheet, as its checker reads them
 * (`vsDataDetachmentsOffering`), else the catalogue's visibility rules.
 */
export function detachmentsUnlocking(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  taken: { ids: readonly string[]; selections: readonly Selection[] },
) {
  const entry = loaded.index.definitions.get(entryId)
  // A unit only VS Data reads is named as a list shows it, so VS Data's check finds it with no catalogue entry.
  const name = entry ? (entry.name ?? '') : unitNameOf(loaded, catalogueId, entryId)
  if (name === undefined) return null
  const offering = vsDataDetachmentsOffering(loaded.vsRoster, { catalogueId, detachmentIds: taken.ids }, { entryId, name })
  if (offering !== undefined)
    return offering
      ? (loaded.detachments.get(catalogueId)?.options ?? []).flatMap((option) =>
          offering.includes(loaded.vsRoster?.detachments[option.id] ?? '') ? [option.name] : [],
        )
      : null
  if (!entry) return null
  const options = { primaryCatalogueId: catalogueId, mustering: true }
  const roster = taken.selections
  if (!hiddenByRules(entry, loaded.index, { ...options, roster })) return null
  const listed = cachedIn(
    listedUnitIds,
    loaded,
    catalogueId,
    () => new Set(listedDatasheets(loaded, catalogueId, { nonMatchedPlay: true }).map(({ id }) => id)),
  )
  if (!listed.has(entryId)) return null
  return cachedIn(detachmentOffers, loaded, JSON.stringify([catalogueId, entryId]), () => {
    const detachments = loaded.detachments.get(catalogueId)?.options ?? []
    const shown = detachments.flatMap((option) => {
      const selections = rosterDetachments(loaded, catalogueId, [option.id]).selections
      return hiddenByRules(entry, loaded.index, { ...options, roster: selections }) ? [] : [option.name]
    })
    return shown.length === (hiddenByRules(entry, loaded.index, options) ? 0 : detachments.length) ? null : shown
  })
}

type ListOptions = {
  included: boolean
  battleSize?: number
  waivedRules: readonly string[]
  detachments: ReturnType<typeof rosterDetachments>
  nonMatchedPlay: boolean
}

function listOptions(
  loaded: LoadedCatalogue,
  catalogueId: string,
  { factionCards, battleSize, waivedRules = [], detachmentIds = [], nonMatchedPlay = false }: UnitListOptions,
): ListOptions {
  const included = narrowsToFaction(loaded, catalogueId, factionCards)
  const detachments = rosterDetachments(loaded, catalogueId, detachmentIds)
  return { included, battleSize, waivedRules, detachments, nonMatchedPlay }
}

/** The complete priced list `unitsIn` searches, built a datasheet per step and shared by every reader of the same list. */
export function unitSummaries(loaded: LoadedCatalogue, catalogueId: string, options: UnitListOptions = {}): Stepwise<UnitSummary[]> {
  const listed = listOptions(loaded, catalogueId, options)
  return cachedIn(unitSummaryCache, loaded, summaryKey(catalogueId, listed), () =>
    stepwise(() => summarizeUnits(loaded, catalogueId, listed)),
  )
}

/**
 * Supplies what `unitSummaries` would build for `options` from a list built earlier from the same snapshot, and the
 * list prices in it, unless a reader built them first.
 */
export function seedUnitSummaries(loaded: LoadedCatalogue, catalogueId: string, options: UnitListOptions, summaries: UnitSummary[]) {
  const listed = listOptions(loaded, catalogueId, options)
  cachedIn(unitSummaryCache, loaded, summaryKey(catalogueId, listed), () => ({ get: () => summaries, step: () => true }))
  if (battleSizeSelection(loaded.index, listed.battleSize ?? null) || listed.detachments.selections.length) return
  for (const unit of summaries) seedListPrice(loaded, catalogueId, unit.id, unit.points)
}

// The complete, priced list is cached so each search filters in memory. Waived rules
// change which datasheets the book offers and how many of each, so they belong in the key.
const summaryKey = (catalogueId: string, listed: ListOptions) =>
  `${JSON.stringify(listed.detachments.chosen.map((option) => option.id))}:${catalogueId}:${listed.included ? 'included' : 'all'}:${listed.battleSize ?? 'all'}:${[...listed.waivedRules].toSorted().join(',')}:${listed.nonMatchedPlay}`

/** The datasheets `unitsIn` lists, in its order, without pricing each of them. */
export function unitIdsIn(loaded: LoadedCatalogue, catalogueId: string, options: UnitListOptions = {}): string[] {
  return completeSteps(listUnits(loaded, catalogueId, listOptions(loaded, catalogueId, options))).map((unit) => unit.id)
}

function* listUnits(
  loaded: LoadedCatalogue,
  catalogueId: string,
  { included, battleSize, waivedRules, detachments, nonMatchedPlay }: ListOptions,
) {
  const found: {
    id: string
    name: string
    group: UnitGroup
    keywords: string[] | undefined
    alliedFaction: string | null
    alliedOrder: number
  }[] = []
  // Allied books come in the order the faction record lists them; where VS Data places no book they keep the
  // catalogue's order, and one only VS Data names an ally comes after them.
  const orders =
    vsDataOffer(loaded, catalogueId)?.alliedOrder ??
    new Map([...(loaded.index.alliedDatasheets.get(catalogueId)?.values() ?? [])].map(({ name, order }) => [name, order]))
  const chosenIds = detachments.chosen.map((option) => option.id)
  const refused = vsDataRefused(loaded, catalogueId, chosenIds)

  for (const { id, entry, name } of listedDatasheets(loaded, catalogueId, { factionCards: included, nonMatchedPlay })) {
    if (detachments.chosen.length && detachmentsUnlocking(loaded, catalogueId, id, { ids: chosenIds, selections: detachments.selections }))
      continue
    const target = targetOf(entry, loaded.index.definitions)
    if (refused.has(id)) continue
    const listed = detachmentUnitFacts(loaded, catalogueId, id, detachments.selections)
    const ally = alliedSource(loaded, catalogueId, id)
    found.push({
      id,
      name,
      group: listed?.group ?? groupOf(entry, target),
      keywords: listed?.keywords,
      alliedFaction: ally ?? null,
      alliedOrder: ally ? (orders.get(ally) ?? Number.MAX_SAFE_INTEGER) : -1,
    })
    yield
  }
  // A unit only VS Data defines has no catalogue datasheet to walk, so its shelf is read from the keywords it holds in the
  // list (`keywordsOf`), as a roster reads them: those its Detachments give it, as Runt Swarm's BATTLELINE Gretchin, and
  // the conditional ones they meet, as Phobos Shadow Force's BATTLELINE Reivers. As above, a faction page leaves allies to
  // the builder, and a list's Detachments hide what VS Data allies only to others. A faction page also lists the Legends
  // units VS Data gives no points, which the builder never offers (`vsPageUnitsIn`).
  const vsShelved = loaded.vsRoster && vsRosterDefinitions(loaded.vsRoster)
  const vsList = vsShelved ? emptyVsRoster(loaded, catalogueId, { battleSize, detachmentIds: chosenIds }) : null
  const vsShelfKeywordsOf = (unitId: string, keywords: readonly string[]) =>
    vsList?.definitions.get('unit', unitId) ? keywordsOf(vsList.definitions, vsList.roster, { unit: unitId, size: 1 }) : keywords
  for (const { entryId: id, unit } of (included ? vsPageUnitsIn : vsOnlyUnitsIn)(loaded, catalogueId)) {
    const nonMatched = unit.data.legends || unit.data.crucible
    if ((nonMatched && !nonMatchedPlay) || refused.has(id)) continue
    const ally = alliedSource(loaded, catalogueId, id)
    if (included && ally && !nonMatched) continue
    if (detachments.chosen.length && detachmentsUnlocking(loaded, catalogueId, id, { ids: chosenIds, selections: detachments.selections }))
      continue
    found.push({
      id,
      name: vsUnitName(unit),
      group: vsShelfOf(vsShelved!, unit.id, vsShelfKeywordsOf(unit.id, unit.data.keywords)),
      keywords: undefined,
      alliedFaction: ally ?? null,
      alliedOrder: ally ? (orders.get(ally) ?? Number.MAX_SAFE_INTEGER) : -1,
    })
    yield
  }

  const primary = found.filter((unit) => !unit.alliedFaction).toSorted((left, right) => left.name.localeCompare(right.name))
  const allies = found
    .filter((unit) => unit.alliedFaction)
    .toSorted((left, right) => left.alliedOrder - right.alliedOrder || left.name.localeCompare(right.name))
  const units = []
  const kotc = battleSize !== undefined && isKotcLimit(battleSize)
  // A VS unit's King of the Colosseum keywords are read in the list's Detachments, which can make it BATTLELINE.
  const kotcRead = kotc ? (vsList ?? emptyVsRoster(loaded, catalogueId, { battleSize, detachmentIds: chosenIds })) : null
  for (const unit of [...primary, ...allies]) {
    yield
    const sheet = kotc ? constructionFactsOf(loaded, catalogueId, unit.id, kotcRead) : null
    const facts = sheet ? { keywords: unit.keywords ?? sheet.keywords, toughness: sheet.toughness } : null
    if (facts && kotcUnitExclusions(facts, waivedRules).length) continue
    const formatLimit = facts ? formatDatasheetLimit(battleSize!, kotcDatasheetRepeatable(facts.keywords), waivedRules) : null
    units.push({ ...unit, formatLimit })
  }
  return units
}

/**
 * What King of the Colosseum reads of a datasheet: its keywords and printed Toughness, from its catalogue datasheet, else
 * from its VS Data unit's keywords and stat lines, as a unit only VS Data reads has no datasheet to walk. Given the list
 * VS Data checks, the unit's keywords are those it holds there (`keywordsOf`): the conditional ones its Detachments meet,
 * as Troupe are BATTLELINE in two, and those their rules give it.
 */
export function constructionFactsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, list: VsCheckedRoster = null) {
  const sheet = datasheetConstructionFactsIn(loaded, catalogueId, entryId)
  if (sheet) return sheet
  const definitions = vsDefinitionsOf(loaded)
  const unitId = vsUnitIdOf(loaded, catalogueId, entryId)
  const unit = unitId ? definitions?.get('unit', unitId) : undefined
  if (!definitions || !unit) return null
  const lines = vsOnlyLines(loaded, catalogueId, entryId, unit.id) ?? []
  // Read by its size alone, as the picker offers a unit before any wargear is chosen.
  const own = list?.definitions.get('unit', unit.id)
    ? keywordsOf(list.definitions, list.roster, { unit: unit.id, size: 1 })
    : unit.data.keywords
  return {
    keywords: vsShelfKeywords(definitions, unit.id, own),
    toughness: toughnessOf(lines.map((line) => vsUnitLineProfile(definitions, line))),
  }
}

function* summarizeUnits(loaded: LoadedCatalogue, catalogueId: string, options: ListOptions): Steps<UnitSummary[]> {
  const units = yield* listUnits(loaded, catalogueId, options)
  const size = battleSizeSelection(loaded.index, options.battleSize ?? null)
  const detachments = options.detachments.selections
  const detachmentIds = options.detachments.chosen.map(({ id }) => id)
  const checked = emptyVsRoster(loaded, catalogueId, { battleSize: options.battleSize, detachmentIds })
  // A battle size the rules version records prices later copies, whether or not a catalogue tree holds a selection for it.
  const recordedSize = battleSizesOf(loaded).some((recorded) => recorded.points === options.battleSize)
  const summaries: UnitSummary[] = []
  for (const unit of units) {
    yield
    const kind = nonMatchedPlayKindIn(loaded, catalogueId, unit.id)
    const { points, laterCopyPoints } =
      size || recordedSize || detachments.length
        ? rosterPrices(loaded, catalogueId, unit.id, detachments, size)
        : { points: listPriceOf(loaded, catalogueId, unit.id), laterCopyPoints: undefined }
    summaries.push({
      id: unit.id,
      slug: datasheetSlug(loaded, catalogueId, unit.id),
      name: unit.name,
      group: unit.group,
      allied: Boolean(unit.alliedFaction),
      alliedFaction: unit.alliedFaction,
      ...(kind ? { nonMatchedPlay: kind } : {}),
      points,
      ...(laterCopyPoints ? { laterCopyPoints } : {}),
      limit: minimumLimit(limitOf(loaded, catalogueId, unit.id, size, checked), unit.formatLimit),
    })
  }
  return summaries
}

const pickerLimits = new WeakMap<LoadedCatalogue, Map<string, number | null>>()

/** A list's units as VS Data checks them, and its definitions; null where VS Data cannot place the list. */
export type VsCheckedRoster = { definitions: VsDataDefinitions; roster: VsRoster } | null

/**
 * How many of one datasheet the roster may hold, or null when nothing limits it: VS Data's count where it checks the
 * datasheet in a list it can place, else the catalogue's.
 *
 * Asked with the battle size in hand, because the number the data carries is the
 * largest game's until a force says which game this is. A page with no roster
 * behind it — a faction's own datasheet list — has no battle size to give.
 */
function limitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, battleSize: Selection | null, checked: VsCheckedRoster) {
  const entry = loaded.index.definitions.get(entryId)
  const read = vsLimitsRoster(checked)
  const key = read ? `vs:${read.roster.battleSize}:${read.roster.detachments.join(',')}` : `catalogue:${battleSize?.id ?? ''}`
  return cachedIn(pickerLimits, loaded, `${catalogueId}:${entryId}:${key}`, () => {
    const vs = vsAllowanceOf(loaded, catalogueId, entryId, read)
    if (vs) return vs.limit
    return entry
      ? rosterLimit(entry, loaded.index, { primaryCatalogueId: catalogueId, mustering: true, roster: battleSize ? [battleSize] : [] })
      : null
  })
}

/** A list with no units yet as VS Data reads it. */
const emptyVsRoster = (loaded: LoadedCatalogue, catalogueId: string, list: { battleSize?: number; detachmentIds: readonly string[] }) =>
  vsDataCheck(loaded.vsRoster, { catalogueId, detachmentIds: list.detachmentIds, limit: list.battleSize ?? 0 }, [])

/**
 * The checked list VS Data's limits are read from. A list whose points name no battle size, as King of the Colosseum's
 * or a faction page with none, is read at the largest, as the catalogue's limits are.
 */
function vsLimitsRoster(checked: VsCheckedRoster): VsCheckedRoster {
  if (!checked) return null
  if (checked.roster.battleSize) return checked
  const largest = checked.definitions.all('battle-size').toSorted((left, right) => right.data.points - left.data.points)[0]
  return { ...checked, roster: { ...checked.roster, ...(largest ? { battleSize: largest.id } : {}) } }
}

/** A datasheet's name, or the name of a unit only VS Data defines, as a list shows it. */
function unitNameOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const entry = loaded.index.definitions.get(entryId)
  const unit = entry ? undefined : vsOnlyUnitOf(loaded, catalogueId, entryId)
  return entry ? nameOf(entry, loaded.index.definitions) : unit && vsUnitName(unit)
}

/**
 * VS Data's allowance for a datasheet it checks and defines, in the list VS Data's limits are read from; null where the
 * catalogue's limits stand. They also stand where the faction limits a unit by its own name in a keyword the unit does
 * not hold exactly (`vsNameLimitUnheld`), as the Emperor's Champion, so the picker never shows more copies than the
 * faction allows while VS Data's checker cannot hold the unit to it. With no catalogue datasheet to stand instead, VS
 * Data's own allowance still holds, so such a unit is never left without a limit.
 */
function vsAllowanceOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, read: VsCheckedRoster) {
  const name = unitNameOf(loaded, catalogueId, entryId)
  const unit = read && name ? vsDataChecks(loaded.vsRoster, catalogueId, { entryId, name }) : undefined
  const record = unit ? read?.definitions.get('unit', unit) : undefined
  if (!read || !unit || !record) return null
  if (vsNameLimitUnheld(read.definitions, read.roster, unit) && loaded.index.definitions.has(entryId)) return null
  return vsUnitAllowance(read.definitions, read.roster, unit)
}

export function contextualUnitLimit(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  battleSize: number,
  waivedRules: readonly string[],
  roster: readonly Selection[],
  checked: VsCheckedRoster,
) {
  const entry = loaded.index.definitions.get(entryId)
  const vs = vsAllowanceOf(loaded, catalogueId, entryId, vsLimitsRoster(checked))
  if (!vs && !entry) return { limit: 0, unlockedBy: null }
  const allowance = vs ?? rosterAllowance(entry!, loaded.index, { primaryCatalogueId: catalogueId, mustering: true, roster })
  if (!isKotcLimit(battleSize)) return allowance
  // A datasheet with no tree is read by its VS Data unit in the list, as the picker reads it (`constructionFactsOf`).
  const listed = listedUnitFacts(loaded, catalogueId, entryId, roster) ?? constructionFactsOf(loaded, catalogueId, entryId, checked)
  const limit = minimumLimit(
    allowance.limit,
    listed ? formatDatasheetLimit(battleSize, kotcDatasheetRepeatable(listed.keywords), waivedRules) : null,
  )
  return { limit, unlockedBy: limit === allowance.limit ? allowance.unlockedBy : null }
}

function minimumLimit(left: number | null, right: number | null) {
  if (left === null) return right
  if (right === null) return left
  return Math.min(left, right)
}
