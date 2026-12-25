import { cachedIn, remember } from '../core/collections'
import { attachmentPartyOf } from '../core/attach'
import type { PickerUnit, UnitSummary } from '../contracts/catalogue'
import { searchDatasheetEntries } from '../core/datasheetSearch'
import { searchFieldsOf, seedUnitSummaries, type UnitListOptions, unitSummaries, unitsIn } from './cataloguePicker'
import { factionDisplayName } from './factionNames'
import type { LoadedCatalogue } from './catalogueIndex'
import { conditionalKeywordsIn, detachmentKeywordsIn, withKeywords, withoutUnmet } from './fieldedKeywords'
import type { LoadedRules } from './rules'
import { type Steps, stepThrough } from './steps'
import { listedAsIn } from './vsDataOffers'
import { isOfferedToLists } from './vsDataPicks'
import { attachmentIndexFor } from './vsBookAttachments'

const attachmentCache = new WeakMap<
  LoadedCatalogue,
  Map<string, Pick<PickerUnit, 'attachment' | 'attachmentLimits' | 'attachmentCategories' | 'vsUnit'>>
>()

function pickerAttachments(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return cachedIn(attachmentCache, loaded, `${catalogueId}:${entryId}`, () => {
    const party = attachmentPartyOf(entryId, attachmentIndexFor(loaded, catalogueId))
    // A host name standing for another unit then doesn't admit it (`hostUnits`).
    const vsUnit = loaded.vs?.saved.unit(catalogueId, entryId)
    return { ...party, ...(vsUnit ? { vsUnit } : {}) }
  })
}

/**
 * `given` are the keywords the chosen Detachments' records grant, `met` those granted under
 * conditions the list meets, as Prosecutors' BATTLELINE, and `unmet` those it doesn't, which search
 * leaves out.
 */
function pickerSearchFields(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  { met, unmet }: { met: readonly string[]; unmet: ReadonlySet<string> } = { met: [], unmet: new Set() },
  given: (names: string[]) => string[] = (names) => names,
) {
  const fields = searchFieldsOf(loaded, catalogueId, entryId)
  const keywords = fields && given(withKeywords(withoutUnmet(fields.keywords, unmet), met))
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
  // The picker reads no list's units, so a keyword granted with a Warlord may yet be met and stays
  // searchable.
  const conditionalIn = conditionalKeywordsIn(loaded, { catalogueId, detachmentIds }, [], { warlordUnread: true })
  const given = detachmentKeywordsIn(loaded, { catalogueId, detachmentIds })
  const searched = new Map<string, ReturnType<typeof pickerSearchFields>>()
  const searchFor = (entryId: string) =>
    remember(searched, entryId, () => pickerSearchFields(loaded, catalogueId, entryId, conditionalIn({ entryId, catalogueId }), given))
  const listed = unitSummaries(loaded, catalogueId, { battleSize, waivedRules, detachmentIds, nonMatchedPlay: true }).get()
  // A query matches the keywords the list leaves a datasheet (`searchFor`).
  const units = searchDatasheetEntries(listed, query.trim().toLowerCase(), (unit) => {
    const fields = searchFieldsOf(loaded, catalogueId, unit.id)
    const listAware = searchFor(unit.id)
    return fields && listAware ? { ...fields, keywords: listAware.keywords } : fields
  })
  const listedAs = listedAsIn(loaded, catalogueId)
  return units
    .filter((unit) => isOfferedToLists(loaded, catalogueId, unit.id))
    .map((unit) => ({
      ...unit,
      ...pickerAttachments(loaded, catalogueId, unit.id),
      alliedFaction: unit.alliedFaction ? factionDisplayName(unit.alliedFaction, names) : null,
      search: searchFor(unit.id),
      ...(listedAs.has(unit.id) ? { listedAs: listedAs.get(unit.id) } : {}),
    }))
}

/** A faction's reference list and unpriced picker read these. */
const constructionLists = {
  cards: { factionCards: true, nonMatchedPlay: true },
  picker: { nonMatchedPlay: true },
} satisfies Record<string, UnitListOptions>

export type ConstructionSummaries = Record<keyof typeof constructionLists, UnitSummary[]>

/** A compiled runtime carries this. */
export function constructionSummaries(loaded: LoadedCatalogue, catalogueId: string): ConstructionSummaries {
  const { cards, picker } = constructionLists
  return { cards: unitSummaries(loaded, catalogueId, cards).get(), picker: unitSummaries(loaded, catalogueId, picker).get() }
}

/** Saves `pickerConstruction` pricing a snapshot's `constructionSummaries` again. */
export function seedConstructionSummaries(loaded: LoadedCatalogue, catalogueId: string, summaries: ConstructionSummaries) {
  const { cards, picker } = constructionLists
  seedUnitSummaries(loaded, catalogueId, cards, summaries.cards)
  seedUnitSummaries(loaded, catalogueId, picker, summaries.picker)
}

/** One datasheet per step. */
export function* pickerConstruction(loaded: LoadedCatalogue, catalogueId: string): Steps<void> {
  yield* stepThrough(unitSummaries(loaded, catalogueId, constructionLists.cards))
  yield* pickerSteps(loaded, catalogueId)
}

/** One datasheet per step. */
export function* pickerSteps(
  loaded: LoadedCatalogue,
  catalogueId: string,
  battleSize?: number,
  waivedRules: readonly string[] = [],
  detachmentIds: readonly string[] = [],
): Steps<void> {
  const units = yield* stepThrough(unitSummaries(loaded, catalogueId, { battleSize, waivedRules, detachmentIds, nonMatchedPlay: true }))
  for (const unit of units) {
    pickerAttachments(loaded, catalogueId, unit.id)
    pickerSearchFields(loaded, catalogueId, unit.id)
    yield
  }
}

/** These are the rosters a reference page can add the datasheet to. */
export function booksOffering(loaded: LoadedCatalogue, entryId: string, catalogueIds: readonly string[]) {
  return catalogueIds.filter(
    (catalogueId) =>
      isOfferedToLists(loaded, catalogueId, entryId) &&
      unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).some((unit) => unit.id === entryId),
  )
}
