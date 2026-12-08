import { cachedIn, remember } from '../core/collections'
import { attachmentPartyOf } from '../core/attach'
import type { Selection } from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import type { PickerUnit, UnitSummary } from '../contracts/catalogue'
import { searchDatasheetEntries } from '../core/datasheetSearch'
import { detachmentUnitFacts, searchFieldsOf, seedUnitSummaries, type UnitListOptions, unitSummaries, unitsIn } from './cataloguePicker'
import { factionDisplayName } from './factionNames'
import type { LoadedCatalogue } from './catalogueIndex'
import { conditionalKeywordsUnmetIn, detachmentKeywordsIn, withoutUnmet } from './fieldedKeywords'
import { rosterDetachments } from './rosterDetachments'
import type { LoadedRules } from './rules'
import { type Steps, stepThrough } from './steps'
import { isOfferedToLists } from './vsDataPicks'
import { attachmentIndexFor } from './vsBookAttachments'

const attachmentCache = new WeakMap<
  LoadedCatalogue,
  Map<string, Pick<PickerUnit, 'attachment' | 'attachmentLimits' | 'attachmentCategories' | 'unattachable' | 'vsUnit'>>
>()

function pickerAttachments(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return cachedIn(attachmentCache, loaded, `${catalogueId}:${entryId}`, () => {
    const definition = loaded.index.definitions.get(entryId)
    // Read as a list of this book reads it (`attachmentIndexFor`), a unit only VS Data defines by its record alone.
    const index = attachmentIndexFor(loaded, catalogueId)
    // Its VS Data unit, as the book names it, so a host name standing for another unit doesn't admit it (`hostUnits`).
    const vsUnit = loaded.vs?.saved.unit(catalogueId, entryId)
    const party = definition
      ? attachmentPartyOf(definition, index, defaultSelection(entryId, loaded.index, { primaryCatalogueId: catalogueId }) ?? undefined)
      : attachmentPartyOf({ id: entryId }, index)
    return { ...party, ...(vsUnit ? { vsUnit } : {}) }
  })
}

/**
 * Search reads the keywords the chosen detachments grant, as Abhuman Auxiliaries makes Ratlings ABHUMAN: those their rules'
 * VS Data records give (`given`) beside the catalogue's walk of them. It leaves out those a datasheet's VS Data unit grants
 * only under conditions the list doesn't meet (`unmet`), as Shadow Legion's SHADOW LEGION.
 */
function pickerSearchFields(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  detachments: readonly Selection[],
  unmet: ReadonlySet<string> = new Set(),
  given: (names: string[]) => string[] = (names) => names,
) {
  const fields = searchFieldsOf(loaded, catalogueId, entryId)
  const granted = detachmentUnitFacts(loaded, catalogueId, entryId, detachments)?.keywords
  const keywords = fields && given(withoutUnmet(granted ? [...new Set([...fields.keywords, ...granted])] : fields.keywords, unmet))
  return fields && keywords && keywords !== fields.keywords ? { ...fields, keywords } : fields
}

export function pickerUnitsFor(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  catalogueId: string,
  query: string,
  battleSize?: number,
  waivedRules: readonly string[] = [],
  detachmentIds: readonly string[] = [],
): PickerUnit[] {
  const names = rules?.factionNames
  const detachments = rosterDetachments(loaded, catalogueId, detachmentIds).selections
  // The picker reads no list's units, so a keyword granted with a Warlord may yet be met and stays searchable.
  const unmetIn = conditionalKeywordsUnmetIn(loaded, { catalogueId, detachmentIds }, [], { warlordUnread: true })
  const given = detachmentKeywordsIn(loaded, { catalogueId, detachmentIds })
  const searched = new Map<string, ReturnType<typeof pickerSearchFields>>()
  const searchFor = (entryId: string) =>
    remember(searched, entryId, () =>
      pickerSearchFields(loaded, catalogueId, entryId, detachments, unmetIn({ entryId, catalogueId }), given),
    )
  const listed = unitSummaries(loaded, catalogueId, { battleSize, waivedRules, detachmentIds, nonMatchedPlay: true }).get()
  // A query matches the keywords the list leaves a datasheet (`searchFor`), and its abilities' descriptions as before.
  const units = searchDatasheetEntries(listed, query.trim().toLowerCase(), (unit) => {
    const fields = searchFieldsOf(loaded, catalogueId, unit.id, true)
    const listAware = searchFor(unit.id)
    return fields && listAware ? { ...fields, keywords: listAware.keywords } : fields
  })
  return units
    .filter((unit) => isOfferedToLists(loaded, catalogueId, unit.id))
    .map((unit) => ({
      ...unit,
      ...pickerAttachments(loaded, catalogueId, unit.id),
      alliedFaction: unit.alliedFaction ? factionDisplayName(unit.alliedFaction, names) : null,
      search: searchFor(unit.id),
    }))
}

/** The lists a faction's reference list and unpriced picker read. */
const constructionLists = {
  cards: { factionCards: true, nonMatchedPlay: true },
  picker: { nonMatchedPlay: true },
} satisfies Record<string, UnitListOptions>

export type ConstructionSummaries = Record<keyof typeof constructionLists, UnitSummary[]>

/** What `pickerConstruction` prices for a book, for a compiled runtime to carry. */
export function constructionSummaries(loaded: LoadedCatalogue, catalogueId: string): ConstructionSummaries {
  const { cards, picker } = constructionLists
  return { cards: unitSummaries(loaded, catalogueId, cards).get(), picker: unitSummaries(loaded, catalogueId, picker).get() }
}

/** Supplies what `constructionSummaries` returned for the same snapshot, so `pickerConstruction` need not price them again. */
export function seedConstructionSummaries(loaded: LoadedCatalogue, catalogueId: string, summaries: ConstructionSummaries) {
  const { cards, picker } = constructionLists
  seedUnitSummaries(loaded, catalogueId, cards, summaries.cards)
  seedUnitSummaries(loaded, catalogueId, picker, summaries.picker)
}

/** Prepares what a faction's unpriced picker and reference list read, a datasheet per step. */
export function* pickerConstruction(loaded: LoadedCatalogue, catalogueId: string): Steps<void> {
  yield* stepThrough(unitSummaries(loaded, catalogueId, constructionLists.cards))
  yield* pickerSteps(loaded, catalogueId)
}

/** Builds everything `pickerUnitsFor` reads for one roster's picker, a datasheet per step. */
export function* pickerSteps(
  loaded: LoadedCatalogue,
  catalogueId: string,
  battleSize?: number,
  waivedRules: readonly string[] = [],
  detachmentIds: readonly string[] = [],
): Steps<void> {
  const units = yield* stepThrough(unitSummaries(loaded, catalogueId, { battleSize, waivedRules, detachmentIds, nonMatchedPlay: true }))
  const detachments = rosterDetachments(loaded, catalogueId, detachmentIds).selections
  for (const unit of units) {
    pickerAttachments(loaded, catalogueId, unit.id)
    pickerSearchFields(loaded, catalogueId, unit.id, detachments)
    yield
  }
}

/** The books whose picker lists a datasheet, which are the rosters a reference page can add it to. */
export function booksOffering(loaded: LoadedCatalogue, entryId: string, catalogueIds: readonly string[]) {
  return catalogueIds.filter(
    (catalogueId) =>
      isOfferedToLists(loaded, catalogueId, entryId) &&
      unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).some((unit) => unit.id === entryId),
  )
}
