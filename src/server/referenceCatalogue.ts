import { completeStepsCooperatively } from './canonicalCatalogue'
import { stepThrough } from '../shared/steps'
import { searchFieldsOf, unitSummaries } from '../shared/cataloguePicker'
import { isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { coreRulesFirst } from '../shared/ruleDocuments'
import type { FactionDatasheet } from '../contracts/catalogue'
import { isFull, type ServingCatalogue } from './referenceLookups'
import { datasheetInBySlug } from '../shared/catalogue'
import { remember } from '../core/collections'
import { searchDatasheetEntries, type DatasheetSearchFields } from '../core/datasheetSearch'
import { datasheetPageBySlug } from '../core/datasheetSlug'
import { armyKeywords, withArmyRuleKeywords } from '../core/armyRuleKeywords'
import { describeDatasheetAbilities } from '../shared/datasheetDescriptions'
import { withVsReferenceKeywords, withVsReferenceProfiles, withVsReferenceSearchFields } from '../shared/vsReferenceSheet'
import type { LoadedRules } from '../shared/rules'
import { ruleIndexOf, ruleSectionOf } from './rulesCore'
import { holdsNoBsdataBooks } from '../shared/vsDataOffers'
import { vsReferenceSlugsIn } from './vsReferencePages'

type ReferenceSources = {
  canonicalCatalogue: () => ServingCatalogue | null
  catalogue: () => LoadedCatalogue | null
  rules: () => LoadedRules | null
}

export function referenceDatasheetBySlug(sources: ReferenceSources, data: { catalogueId: string; slug: string }) {
  const canonical = sources.canonicalCatalogue()
  if (canonical) {
    // The combined reference keeps lookups only under the IDs of a version that loads on demand, read from its own reference.
    const army = canonical.datasheets.filter(isFull).filter((sheet) => sheet.catalogueId === data.catalogueId)
    const page = datasheetPageBySlug(army, data.slug)
    return page && withArmyRuleKeywords(page, armyKeywords(army))
  }
  const loaded = sources.catalogue()
  const projected = loaded ? datasheetInBySlug(loaded, data.catalogueId, data.slug) : null
  // With its VS Data unit's profiles, described after so its weapon keyword rules are the printed weapons', and its
  // keywords, as the compiled page has (`canonicalCatalogueSteps`).
  const sheet =
    loaded && projected
      ? describeDatasheetAbilities(
          loaded,
          data.catalogueId,
          withVsReferenceProfiles(loaded, data.catalogueId, projected.id, projected),
          sources.rules(),
          { reference: true },
        )
      : null
  return loaded && sheet ? withVsReferenceKeywords(loaded, data.catalogueId, sheet.id, sheet) : sheet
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

export async function referenceFactionDatasheets(catalogue: LoadedCatalogue, data: { catalogueId: string; query: string }) {
  const options = { factionCards: true, nonMatchedPlay: true }
  await completeStepsCooperatively(stepThrough(unitSummaries(catalogue, data.catalogueId, options)))
  // Found by the keywords and weapons its page prints, its VS Data unit's, as global search finds it, and listed by its keywords.
  const read = new Map<string, DatasheetSearchFields | null>()
  const fieldsOf = (entryId: string) =>
    remember(read, entryId, () => {
      const fields = searchFieldsOf(catalogue, data.catalogueId, entryId)
      return fields && withVsReferenceSearchFields(catalogue, data.catalogueId, entryId, fields)
    })
  const units = unitSummaries(catalogue, data.catalogueId, options).get()
  // No catalogue tree slugs a page once the catalogue is gone, so each links the address its page prints at, as search does.
  const pages = holdsNoBsdataBooks(catalogue) ? vsReferenceSlugsIn(catalogue, data.catalogueId) : undefined
  return searchDatasheetEntries(units, data.query, (unit) => fieldsOf(unit.id)).flatMap((unit): FactionDatasheet[] =>
    isReferenceDatasheet(catalogue, data.catalogueId, unit.id)
      ? [{ ...unit, slug: pages?.get(unit.id) ?? unit.slug, keywords: fieldsOf(unit.id)?.keywords ?? [] }]
      : [],
  )
}
