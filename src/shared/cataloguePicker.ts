import { cachedIn } from '../core/collections'
import { enforces, formatDatasheetLimit, isKotcLimit, kotcDatasheetRepeatable, kotcUnitExclusions } from '../core/battle'
import type { UnitGroup } from '../core/unitGroups'
import type { UnitSummary } from '../contracts/catalogue'
import { toughnessOf } from './catalogue'
import { datasheetSlug, type LoadedCatalogue } from './catalogueIndex'
import { type DatasheetSearchFields, searchDatasheetEntries } from '../core/datasheetSearch'
import { rosterDetachments } from './rosterDetachments'
import { vsDataDetachmentsOffering, vsRosterDefinitions } from './vsDataLegality'
import { alliedSource, vsDataOffer, vsDataRefused, vsOnlyUnitOf, vsOnlyUnitsIn, vsPageUnitsIn, vsUnitName } from './vsDataOffers'
import { vsDataCheck, vsDataChecks } from './vsDataLegality'
import { keywordsOf, type VsRoster, vsUnitAllowance } from '../core/vsDataRoster'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsShelfKeywords } from '../core/vsDataShelf'
import { vsOnlyLines, vsOnlySearchFields, vsUnitLineProfile } from './vsOnlySheet'
import { battleSizesOf, vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { listPriceOf, nonMatchedPlayKindIn, rosterPrices, seedListPrice } from './catalogueUnit'
import { completeSteps, type Steps, type Stepwise, stepwise } from './steps'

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

/** The most telling keyword wins. */
export function shelfOfNames(names: readonly (string | undefined)[]): UnitGroup {
  const shelves = names.flatMap((name) => shelfOfCategory(name) ?? [])
  return (['epic-hero', 'character', 'battleline', 'transport'] as const).find((shelf) => shelves.includes(shelf)) ?? shelves[0] ?? 'other'
}

export const vsShelfOf = (definitions: VsDataDefinitions, unitId: string, own: readonly string[]): UnitGroup =>
  shelfOfNames(vsShelfKeywords(definitions, unitId, own))

const shelfOfCategory = (name: string | undefined) => GROUP_BY_CATEGORY.get((name ?? '').trim().toLowerCase())

/**
 * Points come from the same `buildUnit` the roster goes through and are never stored, so the picker
 * cannot disagree with what the unit costs once added.
 */
export function unitsIn(loaded: LoadedCatalogue, catalogueId: string, query: string, options: UnitListOptions = {}): UnitSummary[] {
  return searchDatasheetEntries(unitSummaries(loaded, catalogueId, options).get(), query.trim().toLowerCase(), (unit) =>
    searchFieldsOf(loaded, catalogueId, unit.id),
  )
}

export function searchFieldsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetSearchFields | null {
  return vsOnlySearchFields(loaded, catalogueId, entryId)
}

export type UnitListOptions = {
  factionCards?: boolean
  battleSize?: number
  waivedRules?: readonly string[]
  detachmentIds?: readonly string[]
  /** As the roster picker does. */
  nonMatchedPlay?: boolean
}

const narrowsToFaction = (loaded: LoadedCatalogue, catalogueId: string, factionCards = false) =>
  Boolean(factionCards && vsDataOffer(loaded, catalogueId))

/**
 * Null when the roster's own detachments offer it or VS Data doesn't read it
 * (`vsDataDetachmentsOffering`).
 */
export function detachmentsUnlocking(loaded: LoadedCatalogue, catalogueId: string, entryId: string, detachmentIds: readonly string[]) {
  const name = unitNameOf(loaded, catalogueId, entryId)
  if (name === undefined) return null
  const offering = vsDataDetachmentsOffering(loaded.vsRoster, { catalogueId, detachmentIds }, { entryId, name })
  return offering
    ? (loaded.detachments.get(catalogueId)?.options ?? []).flatMap((option) =>
        offering.includes(loaded.vsRoster?.detachments[option.id] ?? '') ? [option.name] : [],
      )
    : null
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

/** Built a datasheet per step and shared by every reader of the same list. */
export function unitSummaries(loaded: LoadedCatalogue, catalogueId: string, options: UnitListOptions = {}): Stepwise<UnitSummary[]> {
  const listed = listOptions(loaded, catalogueId, options)
  return cachedIn(unitSummaryCache, loaded, summaryKey(catalogueId, listed), () =>
    stepwise(() => summarizeUnits(loaded, catalogueId, listed)),
  )
}

/** Keeps a list a reader already built. */
export function seedUnitSummaries(loaded: LoadedCatalogue, catalogueId: string, options: UnitListOptions, summaries: UnitSummary[]) {
  const listed = listOptions(loaded, catalogueId, options)
  cachedIn(unitSummaryCache, loaded, summaryKey(catalogueId, listed), () => ({ get: () => summaries, step: () => true }))
  if (listed.detachments.selections.length) return
  for (const unit of summaries) seedListPrice(loaded, catalogueId, unit.id, unit.points)
}

// Waived rules change which datasheets the book offers and how many of each, so they belong in the
// key.
const summaryKey = (catalogueId: string, listed: ListOptions) =>
  `${JSON.stringify(listed.detachments.chosen.map((option) => option.id))}:${catalogueId}:${listed.included ? 'included' : 'all'}:${listed.battleSize ?? 'all'}:${[...listed.waivedRules].toSorted().join(',')}:${listed.nonMatchedPlay}`

/** In `unitsIn`'s order, without pricing each of them. */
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
  // Allied books come in the order the faction record lists them.
  const orders = vsDataOffer(loaded, catalogueId)?.alliedOrder ?? new Map<string, number>()
  const chosenIds = detachments.chosen.map((option) => option.id)
  const refused = vsDataRefused(loaded, catalogueId, chosenIds)

  // Shelved by the keywords held in the list, as Runt Swarm's BATTLELINE Gretchin; a faction page
  // also lists the Legends units VS Data gives no points, which the builder never offers
  // (`vsPageUnitsIn`).
  const vsShelved = loaded.vsRoster && vsRosterDefinitions(loaded.vsRoster)
  const vsList = vsShelved ? emptyVsRoster(loaded, catalogueId, { battleSize, detachmentIds: chosenIds }) : null
  const vsShelfKeywordsOf = (unitId: string, keywords: readonly string[]) =>
    vsList?.definitions.get('unit', unitId) ? keywordsOf(vsList.definitions, vsList.roster, { unit: unitId, size: 1 }) : keywords
  for (const { entryId: id, unit } of (included ? vsPageUnitsIn : vsOnlyUnitsIn)(loaded, catalogueId)) {
    const nonMatched = unit.data.legends || unit.data.crucible
    if ((nonMatched && !nonMatchedPlay) || refused.has(id)) continue
    const ally = alliedSource(loaded, catalogueId, id)
    if (included && ally && !nonMatched) continue
    if (detachments.chosen.length && detachmentsUnlocking(loaded, catalogueId, id, chosenIds)) continue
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
  // A VS unit's King of the Colosseum keywords are read in the list's Detachments, which can make
  // it BATTLELINE.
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
 * Given the list VS Data checks, its keywords are those it holds there, as Troupe are BATTLELINE in
 * two Detachments.
 */
export function constructionFactsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, list: VsCheckedRoster = null) {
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
  const detachments = options.detachments.selections
  const detachmentIds = options.detachments.chosen.map(({ id }) => id)
  const checked = emptyVsRoster(loaded, catalogueId, { battleSize: options.battleSize, detachmentIds })
  // A battle size the rules version records prices later copies.
  const recordedSize = battleSizesOf(loaded).some((recorded) => recorded.points === options.battleSize)
  const summaries: UnitSummary[] = []
  for (const unit of units) {
    yield
    const kind = nonMatchedPlayKindIn(loaded, catalogueId, unit.id)
    const { points, laterCopyPoints } =
      recordedSize || detachments.length
        ? rosterPrices(loaded, catalogueId, unit.id, detachments)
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
      limit: minimumLimit(limitOf(loaded, catalogueId, unit.id, checked), unit.formatLimit),
    })
  }
  return summaries
}

const pickerLimits = new WeakMap<LoadedCatalogue, Map<string, number | null>>()

/** Null where VS Data cannot place the list. */
export type VsCheckedRoster = { definitions: VsDataDefinitions; roster: VsRoster } | null

/**
 * Null when nothing limits it; the battle size matters because the number the data carries is the
 * largest game's.
 */
function limitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, checked: VsCheckedRoster) {
  const read = vsLimitsRoster(checked)
  if (!read) return null
  const key = `${read.roster.battleSize}:${read.roster.detachments.join(',')}`
  return cachedIn(
    pickerLimits,
    loaded,
    `${catalogueId}:${entryId}:${key}`,
    () => vsAllowanceOf(loaded, catalogueId, entryId, read)?.limit ?? null,
  )
}

const emptyVsRoster = (loaded: LoadedCatalogue, catalogueId: string, list: { battleSize?: number; detachmentIds: readonly string[] }) =>
  vsDataCheck(loaded.vsRoster, { catalogueId, detachmentIds: list.detachmentIds, limit: list.battleSize ?? 0 }, [])

/** A list whose points name no battle size, as King of the Colosseum's, is read at the largest. */
function vsLimitsRoster(checked: VsCheckedRoster): VsCheckedRoster {
  if (!checked) return null
  if (checked.roster.battleSize) return checked
  const largest = checked.definitions.all('battle-size').toSorted((left, right) => right.data.points - left.data.points)[0]
  return { ...checked, roster: { ...checked.roster, ...(largest ? { battleSize: largest.id } : {}) } }
}

function unitNameOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsOnlyUnitOf(loaded, catalogueId, entryId)
  return unit && vsUnitName(unit)
}

/** Null where VS Data does not define the datasheet. */
function vsAllowanceOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, read: VsCheckedRoster) {
  const name = unitNameOf(loaded, catalogueId, entryId)
  const unit = read && name ? vsDataChecks(loaded.vsRoster, catalogueId, { entryId, name }) : undefined
  const record = unit ? read?.definitions.get('unit', unit) : undefined
  if (!read || !unit || !record) return null
  return vsUnitAllowance(read.definitions, read.roster, unit)
}

export function contextualUnitLimit(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  battleSize: number,
  waivedRules: readonly string[],
  checked: VsCheckedRoster,
) {
  const ruled = vsAllowanceOf(loaded, catalogueId, entryId, vsLimitsRoster(checked))
  if (!ruled) return { limit: 0, unlockedBy: null }
  // A list playing without the list rules takes any number of a datasheet its army offers it,
  // whatever else it holds.
  const allowance = !enforces(waivedRules, 'list-rules') ? { limit: null, unlockedBy: null } : ruled
  if (!isKotcLimit(battleSize)) return allowance
  const listed = constructionFactsOf(loaded, catalogueId, entryId, checked)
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
