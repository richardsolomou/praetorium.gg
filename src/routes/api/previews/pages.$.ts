import { createFileRoute } from '@tanstack/react-router'
import {
  dataUpdatesPreview,
  dispositionPreview,
  docPreview,
  factionDatasheetsPreview,
  factionPreview,
  isSitePath,
  matchupPreview,
  missionPackPreview,
  ruleDocumentPreview,
  rosterLibraryPreview,
  ruleSectionPreview,
  secondaryMissionPreview,
  sitePagePreview,
  type LinkPreview,
} from '../../../client/linkPreview'
import { PRODUCT_DOCS } from '../../../contracts/productDocs'
import { gameReferencesFor, matchupMission } from '../../../shared/gameReferences'
import { app } from '../../../server/app'
import { referenceRuleIndex, referenceRuleSection } from '../../../server/referenceCatalogue'
import { previewFactions } from '../../../server/previewFaction'
import { previewResponse } from '../../../server/previewResponse'

async function ruleSources() {
  const [rules, canonical] = await Promise.all([app().rulesFor(), app().canonicalCatalogueFor()])
  return { catalogue: () => null, canonicalCatalogue: () => canonical, rules: () => rules }
}

async function gameReferences() {
  const rules = await app().rulesFor()
  return rules ? gameReferencesFor(rules) : null
}

async function rulesPage([documentId, sectionId, ...rest]: string[]) {
  if (!documentId || rest.length) return null
  const sources = await ruleSources()
  if (!sectionId) {
    const document = referenceRuleIndex(sources)?.documents.find((candidate) => candidate.slug === documentId)
    return document ? ruleDocumentPreview(document.title) : null
  }
  const found = referenceRuleSection(sources, { documentId, sectionId })
  return found ? ruleSectionPreview(found.document.title, found.section.title) : null
}

async function missionsPage([packId, kind, ...ids]: string[]) {
  const data = await gameReferences()
  if (!kind && data?.detachmentPacks.some((candidate) => candidate.id === packId))
    return missionPackPreview(data.detachmentPacks.find((candidate) => candidate.id === packId)!.name)
  const pack = data?.packs.find((candidate) => candidate.id === packId)
  if (!data || !pack) return null
  if (!kind) return missionPackPreview(pack.name)
  if (kind === 'secondaries' && ids.length === 1) {
    const card = data.secondaries.find((candidate) => candidate.slug === ids[0])
    return card ? secondaryMissionPreview(pack.name, card.name) : null
  }
  if (kind !== 'matchups' || ids.length !== 2) return null
  const [youId, opponentId] = ids as [string, string]
  const you = data.dispositions.find((entry) => entry.id === youId)
  const opponent = data.dispositions.find((entry) => entry.id === opponentId)
  const yours = matchupMission(pack, youId, opponentId)
  const theirs = matchupMission(pack, opponentId, youId)
  if (!you || !opponent || !yours || !theirs) return null
  return matchupPreview({ pack: pack.name, you: you.name, opponent: opponent.name, yours: yours.name, theirs: theirs.name })
}

async function factionPage([catalogueId, list, ...rest]: string[]) {
  if (!catalogueId || rest.length || (list !== undefined && list !== 'datasheets')) return null
  const faction = await app().factionFor(catalogueId)
  if (!faction) return null
  const mark = (await previewFactions())(faction)
  return list ? factionDatasheetsPreview(faction.displayName, mark) : factionPreview(faction.displayName, mark)
}

/**
 * The card for a reference page, by the page's own address, or null for any address that is not one.
 *
 * Each card is rebuilt from the same data and builder as the page's head, so nothing
 * in the address but its ids reaches the picture.
 */
async function referencePagePreview(path: string): Promise<LinkPreview | null> {
  const [area, ...rest] = path.split('/').filter(Boolean)
  const address = `/${[area, ...rest].join('/')}`
  if (isSitePath(address)) return sitePagePreview(address)
  if (area === 'rules') return rulesPage(rest)
  if (area === 'missions') return missionsPage(rest)
  if (area === 'factions') return factionPage(rest)
  if (area === 'rosters') {
    if (rest.length > 1) return null
    const preview = rosterLibraryPreview(rest[0])
    return preview.view === (rest[0] ?? null) ? preview : null
  }
  if (rest.length !== 1) return null
  const [id] = rest as [string]
  if (area === 'docs') {
    const doc = PRODUCT_DOCS.find((candidate) => candidate.slug === id)
    return doc ? docPreview(doc) : null
  }
  if (area === 'force-dispositions') {
    const disposition = (await gameReferences())?.dispositions.find((entry) => entry.id === id)
    return disposition ? dispositionPreview(disposition.name) : null
  }
  if (area === 'data-updates') {
    const faction = await app().factionFor(id)
    return faction ? dataUpdatesPreview(faction.displayName, (await previewFactions())(faction)) : null
  }
  return null
}

/** Reference text moves only when a release installs another snapshot. */
const REFERENCE_SECONDS = 3600

export const Route = createFileRoute('/api/previews/pages/$')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          const preview = await referencePagePreview(params._splat ?? '')
          return preview ? { card: preview.card, maxAge: REFERENCE_SECONDS } : null
        }),
    },
  },
})
