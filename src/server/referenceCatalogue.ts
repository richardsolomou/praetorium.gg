import { completeStepsCooperatively, vsReferenceDatasheet } from './canonicalCatalogue'
import { stepThrough } from '../shared/steps'
import { searchFieldsOf, unitSummaries } from '../shared/cataloguePicker'
import { isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { coreRulesFirst } from '../shared/ruleDocuments'
import type { FactionDatasheet } from '../contracts/catalogue'
import { isFull, type ServingCatalogue } from './referenceLookups'
import { remember } from '../core/collections'
import { type AbilitySearchFields, searchDatasheetEntries, type DatasheetSearchFields, withAbilityFields } from '../core/datasheetSearch'
import { datasheetPageBySlug } from '../core/datasheetSlug'
import type { ListedEntries } from '../core/listedUnits'
import { armyKeywords, withArmyRuleKeywords } from '../core/armyRuleKeywords'
import { withVsReferenceSearchFields } from '../shared/vsReferenceSheet'
import { listedAsIn } from '../shared/vsDataOffers'
import type { LoadedRules } from '../shared/rules'
import { ruleIndexOf, ruleSectionOf } from './rulesCore'

type ReferenceSources = {
  canonicalCatalogue: () => ServingCatalogue | null
  catalogue: () => LoadedCatalogue | null
  rules: () => LoadedRules | null
}

/** `listedAs` is the book's (`listedAsIn`), which the compiled reference doesn't keep. */
export function referenceDatasheetBySlug(sources: ReferenceSources, data: { catalogueId: string; slug: string }, listedAs?: ListedEntries) {
  const canonical = sources.canonicalCatalogue()
  if (canonical) {
    // The combined reference keeps lookups only under the IDs of a version that loads on demand, read from its own reference.
    const army = canonical.datasheets.filter(isFull).filter((sheet) => sheet.catalogueId === data.catalogueId)
    const page = datasheetPageBySlug(army, data.slug, listedAs)
    return page && withArmyRuleKeywords(page, armyKeywords(army))
  }
  const loaded = sources.catalogue()
  return loaded ? vsReferenceDatasheet(loaded, data.catalogueId, data.slug, sources.rules()) : null
}

function referenceRuleDocuments(sources: ReferenceSources) {
  const canonical = sources.canonicalCatalogue()
  if (canonical) return coreRulesFirst(canonical.ruleDocuments)
  return sources.rules()?.ruleDocuments ?? null
}

export function referenceRuleIndex(sources: ReferenceSources) {
  const documents = referenceRuleDocuments(sources)
  return documents ? ruleIndexOf(documents) : null
}

export function referenceRuleSection(sources: ReferenceSources, data: { documentId: string; sectionId: string }) {
  const documents = referenceRuleDocuments(sources)
  return documents ? ruleSectionOf(documents, data.documentId, data.sectionId) : null
}

export async function referenceFactionDatasheets(
  catalogue: LoadedCatalogue,
  data: { catalogueId: string; query: string },
  known: Readonly<Record<string, AbilitySearchFields>> = {},
) {
  const options = { factionCards: true, nonMatchedPlay: true }
  await completeStepsCooperatively(stepThrough(unitSummaries(catalogue, data.catalogueId, options)))
  // Found by its VS Data unit's keywords and weapons, and by what its abilities do, as global search finds it.
  const read = new Map<string, DatasheetSearchFields | null>()
  const fieldsOf = (entryId: string) =>
    remember(read, entryId, () => {
      const fields = searchFieldsOf(catalogue, data.catalogueId, entryId)
      return fields && withAbilityFields(withVsReferenceSearchFields(catalogue, data.catalogueId, entryId, fields), known[entryId])
    })
  const listedAs = listedAsIn(catalogue, data.catalogueId)
  const units = unitSummaries(catalogue, data.catalogueId, options)
    .get()
    .filter((unit) => !listedAs.has(unit.id))
  return searchDatasheetEntries(units, data.query, (unit) => fieldsOf(unit.id)).flatMap((unit): FactionDatasheet[] =>
    isReferenceDatasheet(catalogue, data.catalogueId, unit.id) ? [{ ...unit, keywords: fieldsOf(unit.id)?.keywords ?? [] }] : [],
  )
}
