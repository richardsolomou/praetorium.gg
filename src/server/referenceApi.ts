import { hash } from 'node:crypto'
import { withRuleSummaries, withoutText } from '../core/sourceText'
import { REFERENCE_KINDS, type ReferenceApiVersion, type ReferenceDocument, type ReferenceKind } from '../contracts/reference'
import { app } from './app'
import { completeStepsCooperatively } from './canonicalCatalogue'
import {
  datasheetRoute,
  listedEntriesAt,
  publishedRevisions,
  referenceCorpusCooperatively,
  referenceDocument,
  referenceDocumentMarkdown,
  type ReferenceCorpus,
  versionRecords,
} from './referenceCorpus'
import {
  REFERENCE_FILTER_MAX_LENGTH,
  REFERENCE_QUERY_MAX_LENGTH,
  REFERENCE_RANKING_VERSION,
  REFERENCE_RESULT_MAX,
  prepareIndex,
  searchReference,
  validReferenceCursor,
  type ReferenceSearchInput,
} from './referenceSearch'
import {
  datasheetCitation,
  datasheetPageElsewhere,
  factionDatasheets,
  factionDetachmentNames,
  missionMatchup,
  type MissionMatchupQuery,
  referenceFaction,
  referenceFactions,
  referenceIndex,
  referenceRecord,
  referenceRecordCatalogueId,
  referenceUnits,
  type ReferenceUnitsQuery,
} from './referenceService'
import { VS_DATA_ATTRIBUTION } from '../shared/vsData'
import { currentRulePage } from '../core/legacyRuleIds'
import { detachmentBySlug, listedDetachmentPage } from '../core/detachmentName'
import { ifNoneMatch } from './ifNoneMatch'
import { fixedWindowRateLimit } from './rateLimit'
import { catalogueEditionId } from '../core/catalogueEdition'
import { datasheetPageBySlug } from '../core/datasheetSlug'
import { unitsIn } from '../shared/cataloguePicker'
import { listedAsIn } from '../shared/vsDataOffers'
import { currentFactionIdsOf } from '../shared/factionReferences'
import { GLOBAL_SEARCH_INDEX_VERSION } from './globalSearch'
import { RecentlyUsed } from '../core/collections'
import { datasheetWithSummaries, detachmentWithSummaries, sectionWithSummaries } from './referenceSummaries'

export const referenceRateLimit = fixedWindowRateLimit('too many reference requests', 120)
const unitsRateLimit = fixedWindowRateLimit('too many reference requests', 60)
/** Moves with what a units answer carries, so a cached answer revalidates when that changes but the data does not. */
const UNITS_ANSWER_VERSION = 'enhancement-summaries-1'

function rateLimited<A extends unknown[]>(respond: (request: Request, ...args: A) => Promise<Response>, limit = referenceRateLimit) {
  return async (request: Request, ...args: A) => limit(request) ?? respond(request, ...args)
}

type ReferenceRecord = {
  kind: ReferenceKind
  canonicalUrl: string
  revisions: Record<string, string>
  attribution: string[]
  data: unknown
}

/**
 * Version 1 requires the `provenance.definitions` and `provenance.datacards` version 2 drops; no snapshot pins Game
 * Datacards, so a Detachment's datacards revision reads `unknown` and a datasheet has none.
 */
function asVersion(version: ReferenceApiVersion, kind: string, data: unknown, revisions: Record<string, string>) {
  if (version === 2 || !data || typeof data !== 'object' || !('id' in data)) return data
  const definitions = revisions.definitions ?? 'unknown'
  if (kind === 'datasheet' && 'provenance' in data && data.provenance && typeof data.provenance === 'object')
    return { ...data, provenance: { definitions: { revision: definitions, entryId: data.id }, datacards: null, ...data.provenance } }
  if (kind === 'detachment')
    return { ...data, provenance: { definitions: { revision: definitions, detachmentId: data.id }, datacards: { revision: 'unknown' } } }
  return data
}

export async function currentFactionIds() {
  return currentFactionIdsOf((await app().factionsFor())?.factions ?? [])
}

export async function activeReferenceCorpus(catalogueId?: string) {
  // Readers are all taken before the first wait, from one catalogue generation; a read a refresh overtook is made once
  // more, and twice is unavailable.
  for (let attempt = 0; attempt < 2; attempt++) {
    const instance = app()
    if (instance.sync().status !== 'ready') return null
    const { catalogueGeneration, catalogue, rules, canonicalCatalogue, fullCanonicalCatalogue, versionReference } = instance
    const { catalogueFor, rulesFor, canonicalCatalogueFor } = instance
    const factions = (await instance.factionsFor())?.factions
    // The shared reference holds every current faction's pages in full, so only another rules version is read from its
    // own.
    const current = catalogueId !== undefined && currentFactionIdsOf(factions ?? []).has(catalogueId)
    const edition = catalogueId && !current && catalogueEditionId(catalogueId) ? catalogueId : null
    const [summaries, editionReads] = await Promise.all([
      instance.vsDataSummaries(),
      edition ? Promise.all([catalogueFor(edition), rulesFor(edition), canonicalCatalogueFor(edition)]) : null,
    ])
    if (app().catalogueGeneration !== catalogueGeneration) continue
    const reads = editionReads
      ? {
          catalogue: () => editionReads[0],
          rules: () => editionReads[1],
          canonicalCatalogue: () => editionReads[2],
          baseCatalogue: canonicalCatalogue,
        }
      : { catalogue, rules, canonicalCatalogue, fullCatalogue: fullCanonicalCatalogue, versionReference }
    return referenceCorpusCooperatively({ ...reads, factions, summaries })
  }
  return null
}

/** Builds the corpus and its search index, so no read after a deploy has to. */
export async function prepareReference() {
  const corpus = await activeReferenceCorpus()
  if (corpus) await completeStepsCooperatively(prepareIndex(corpus))
}

export async function referenceUnitsFor(faction: string, query: ReferenceUnitsQuery = {}) {
  const corpus = await activeReferenceCorpus(faction)
  const instance = app()
  const selected = corpus && referenceFaction(corpus, faction)
  const loaded = await instance.catalogueFor(selected?.id ?? faction)
  if (!corpus || !loaded) return null
  return {
    corpus,
    faction: selected ?? null,
    detachments: selected ? factionDetachmentNames(loaded, selected.id) : [],
    units: referenceUnits(corpus, loaded, faction, query, await currentFactionIds()),
  }
}

type DatasheetHome = ReturnType<typeof datasheetCitation>
const datasheetHomes = new WeakMap<ReferenceCorpus, RecentlyUsed<string, Promise<DatasheetHome | null>>>()
/** A read a catalogue refresh overtook is never kept, and each caller turns it into its own 503. */
const overtaken = new Error('a catalogue refresh overtook the read')
const datasheetHomeUnavailable = () => new Response('Reference data is unavailable. Try again shortly.', { status: 503 })

/**
 * The page of a unit a faction fields from another faction's catalogue, as `list_units` cites it, or null when it has
 * none; throws a plain error rather than a memoized `Response`, whose body only the first waiting caller could read.
 */
export async function referenceDatasheetHome(catalogueId: string, slug: string) {
  return (await datasheetHomePage(catalogueId, slug))?.url ?? null
}

async function datasheetHomePage(catalogueId: string, slug: string) {
  // Noted before the corpus is read, so an answer a refresh overtook anywhere between the corpus, catalogue and
  // factions reads is refused rather than kept.
  const generation = app().catalogueGeneration
  const corpus = await corpusFor(catalogueId)
  if (corpus === 'unavailable') throw datasheetHomeUnavailable()
  if (corpus === 'no book') return null
  // Keyed to the corpus the answer was read from, so a snapshot swapping meanwhile can't file an old answer under the
  // new revision.
  let homes = datasheetHomes.get(corpus)
  if (!homes) datasheetHomes.set(corpus, (homes = new RecentlyUsed(300)))
  const key = `${catalogueId}\0${slug}`
  let pending = homes.get(key)
  if (!pending) {
    const read: Promise<DatasheetHome | null> = datasheetHomeIn(corpus, catalogueId, slug)
      .then((home) => {
        if (app().catalogueGeneration !== generation) throw overtaken
        return home
      })
      .catch((error: unknown) => {
        // Only this read's own entry: a newer read may hold the key by now.
        if (homes.get(key) === read) homes.delete(key)
        throw error
      })
    homes.set(key, (pending = read))
  }
  return pending.catch((error: unknown) => {
    throw error === overtaken ? datasheetHomeUnavailable() : error
  })
}

async function datasheetHomeIn(corpus: ReferenceCorpus, catalogueId: string, slug: string) {
  const loaded = await app().catalogueFor(catalogueId)
  if (!loaded) return null
  const listedAs = Object.fromEntries(listedAsIn(loaded, catalogueId))
  const unit = datasheetPageBySlug(unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }), slug, listedAs)
  const current = await currentFactionIds()
  // A unit the faction no longer fields, as one whose copy VS Data files under another faction alone.
  const sheet = unit
    ? factionDatasheets(corpus, loaded, catalogueId, current).get(unit.id)
    : datasheetPageElsewhere(corpus, catalogueId, slug, current)
  // The page's name can take an id suffix the address lacks: Salamanders print two Watch Captain Artemis pages, and the
  // address opens the one the faction fields.
  return sheet ? datasheetCitation(corpus, sheet) : null
}

/**
 * The id of the page the site opens at the address an id spells, `/factions/<faction>/<kind>s/<slug>`: the current rules
 * file Space Marines' pages under `mfm-1-7~<book>`, though `datasheet:space-marines:chaplain` spells the address of one.
 * Null where the address finds no faction or no one page, as the site answers 404 there. A Detachment's VS Data id, which
 * its rules' and Enhancements' ids begin with, opens the page of the faction listing it: its faction part needn't be an
 * address, as `imperial-agents` isn't, nor its slug the page's, as `leagues-of-votann.delve-assault-shift` isn't.
 */
async function servedReferenceId(id: string): Promise<string | null> {
  const vsDataId = /^(?:detachment:)?([^:.]+\.[^:.]+)$/.exec(id)?.[1]
  if (vsDataId) {
    for (const faction of (await app().factionsFor())?.factions ?? []) {
      const listed = faction.detachments.find((detachment) => detachment.vsDataId === vsDataId)
      if (listed) return servedReferenceId(`detachment:${faction.slug}:${listed.slug}`)
    }
    return null
  }
  const [kind, address = '', slug = '', ...rest] = id.split(':')
  if ((kind !== 'datasheet' && kind !== 'detachment') || !slug || rest.length) return null
  const faction = await app().factionFor(address)
  if (!faction) return null
  if (kind === 'detachment') {
    const page = listedDetachmentPage(faction, slug) ?? { catalogueId: faction.slug, slug }
    // A successor chapter lists its codex's by the codex's address, which the site follows in turn.
    const publisher = page.catalogueId === faction.slug ? faction : await app().factionFor(page.catalogueId)
    return publisher && `detachment:${publisher.slug}:${page.slug}`
  }
  const corpus = await activeReferenceCorpus(faction.id)
  const own = corpus && datasheetPage(corpus, faction.id, slug)
  return own ? datasheetCitation(corpus, own).referenceId : ((await datasheetHomePage(faction.id, slug))?.referenceId ?? null)
}

/** What `read` finds by `id`, or else by the id of the page its address opens, so an id that answers keeps its answer. */
async function orAtItsAddress<T>(id: string, read: (id: string) => Promise<T | null>, answered: (found: T) => boolean) {
  const found = await read(id)
  const served = found && !answered(found) ? await servedReferenceId(id) : null
  return served && served !== id ? read(served) : found
}

export async function referenceRecordFor(id: string) {
  return orAtItsAddress(id, recordFor, (found) => Boolean(found.record))
}

async function recordFor(id: string) {
  const catalogueId = referenceRecordCatalogueId(id)
  const corpus = await activeReferenceCorpus(catalogueId)
  if (!corpus) return null
  const [rules, factions] = await Promise.all([app().rulesFor(catalogueId), app().factionsFor()])
  return { corpus, record: referenceRecord(corpus, rules, id, factions?.factions) }
}

export async function referenceMissionMatchupFor(query: MissionMatchupQuery) {
  const [corpus, rules] = await Promise.all([activeReferenceCorpus(), app().rulesFor()])
  return corpus && rules ? missionMatchup(corpus, rules, query) : null
}

export async function referenceDocumentFor(id: string) {
  return orAtItsAddress(id, documentFor, (found) => Boolean(found.document))
}

async function documentFor(id: string) {
  const corpus = await activeReferenceCorpus(referenceRecordCatalogueId(id))
  return corpus && { corpus, document: referenceDocument(corpus, id) }
}

export const referenceSearchResponse = rateLimited(async (request: Request) => {
  const parsed = parseReferenceSearch(new URL(request.url))
  if ('error' in parsed) return problem(parsed.error, 400)
  const corpus = await activeReferenceCorpus()
  if (!corpus) return referenceUnavailable()
  const result = searchReference(corpus, parsed, await app().searchIndexFor())
  const markdown = [
    `# Search results for ${result.query}`,
    ...result.results.map(
      (entry) =>
        `## [${entry.title}](${entry.section.url})\n\n${[entry.faction, entry.kind, entry.section.title].filter(Boolean).join(' · ')}\n\n${entry.excerpt}`,
    ),
  ].join('\n\n')
  // The corpus revision moves with the data, the index version with what the catalogue index reads, and the ranking
  // version with how the corpus ranks.
  const key = `search:${GLOBAL_SEARCH_INDEX_VERSION}:${REFERENCE_RANKING_VERSION}:${JSON.stringify(parsed)}`
  return referenceResponse(request, corpus.revision, key, result, markdown)
})

export const referenceFactionsResponse = rateLimited(async (request: Request) => {
  const corpus = await activeReferenceCorpus()
  if (!corpus) return referenceUnavailable()
  const data = { factions: referenceFactions(corpus), revisions: publishedRevisions(corpus.catalogue.revisions) }
  const markdown = `# Factions\n\n${data.factions.map((faction) => `- [${faction.name}](/factions/${faction.slug}) (${faction.datasheets} datasheets, ${faction.detachments} detachments)`).join('\n')}\n`
  return referenceResponse(request, corpus.revision, 'factions', data, markdown)
})

export const referenceIndexResponse = rateLimited(async (request: Request) => {
  const corpus = await activeReferenceCorpus()
  if (!corpus) return referenceUnavailable()
  const data = referenceIndex(corpus)
  const markdown = [
    '# Praetorium reference index',
    `Corpus revision: ${data.corpusRevision}`,
    '## Mission packs',
    ...data.missionPacks.map((pack) => `- [${pack.title}](${pack.url})`),
    '## Rule documents',
    ...data.ruleDocuments.map((document) => `- [${document.title}](${document.url}) (${document.sections} sections)`),
    '## Factions',
    ...data.factions.map((faction) => `- ${faction.name} (${faction.datasheets} datasheets, ${faction.detachments} detachments)`),
  ].join('\n\n')
  return referenceResponse(request, data.corpusRevision, 'index', data, markdown)
})

export const referenceGuideResponse = rateLimited(async (request: Request) => {
  const corpus = await activeReferenceCorpus()
  if (!corpus) return referenceUnavailable()
  // The guide lists the agent skills, which only a Vite build can load, so a script fielding reference units never reads it.
  const { PRAETORIUM_GUIDE, praetoriumGuideMarkdown } = await import('./referenceGuide')
  return referenceResponse(
    request,
    corpus.revision,
    `guide:${JSON.stringify(PRAETORIUM_GUIDE)}`,
    PRAETORIUM_GUIDE,
    praetoriumGuideMarkdown(),
  )
})

export const referenceUnitsResponse = rateLimited(async (request: Request, catalogueId: string, version: ReferenceApiVersion) => {
  const url = new URL(request.url)
  const rawBattleSize = url.searchParams.get('battleSize')
  const battleSize = rawBattleSize === null ? undefined : Number(rawBattleSize)
  if (battleSize !== undefined && (!Number.isInteger(battleSize) || battleSize < 1 || battleSize > 10_000)) {
    return problem('battleSize must be an integer from 1 to 10000', 400)
  }
  const oversized = oversizedFilter(url, ['detachment', 'query'])
  if (oversized) return problem(oversized, 400)
  const detachment = filterParam(url, 'detachment')
  const query = filterParam(url, 'query')
  const nonMatchedPlay = url.searchParams.get('nonMatchedPlay') === 'true'
  const found = await referenceUnitsFor(catalogueId, { battleSize, detachment, nonMatchedPlay, query })
  if (!found) return referenceUnavailable()
  const { corpus, units } = found
  if (!units) return problem('faction or detachment not found', 404)
  const data = units.detachment
    ? { ...units, detachment: asVersion(version, 'detachment', units.detachment, corpus.catalogue.revisions) as typeof units.detachment }
    : units
  const markdown = [
    `# ${data.faction.name} roster planning`,
    data.detachment ? `Detachment: ${data.detachment.name}` : null,
    data.battleSize ? `Battle size: ${data.battleSize} points` : null,
    data.crucibleUnitLimit === null
      ? null
      : `A list holds at most ${data.crucibleUnitLimit} Crucible units across all Crucible datasheets.`,
    ...(data.detachments ?? []).map(
      (option) =>
        `- Detachment ${option.name}: ${option.points ?? '?'} DP · ${option.dispositions.join(', ') || 'no Force disposition'} · rules ${option.rules.join(', ') || 'none'} · enhancements ${option.enhancements.map((enhancement) => `${enhancement.name} (${enhancement.points ?? '?'} pts)`).join(', ') || 'none'}`,
    ),
    ...data.units.map(
      (unit) =>
        `- ${unit.name}: ${unit.points ?? 'points unavailable'}${unit.limit === null ? '' : `, limit ${unit.limit}`} · ${unit.group}${unit.keywords.length ? ` · ${unit.keywords.join(', ')}` : ''}${unit.url ? ` · ${unit.url}` : ''}`,
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  return referenceResponse(
    request,
    corpus.revision,
    `v${version}:units:${UNITS_ANSWER_VERSION}:${catalogueId}:${battleSize ?? ''}:${detachment ?? ''}:${nonMatchedPlay}:${query ?? ''}`,
    data,
    markdown,
  )
}, unitsRateLimit)

export const referenceRecordResponse = rateLimited(async (request: Request, id: string, version: ReferenceApiVersion = 2) => {
  const found = await referenceRecordFor(id)
  if (!found) return referenceUnavailable()
  const { corpus, record } = found
  if (!record) return problem('reference record not found', 404)
  const data = asVersion(version, record.document.kind, record.data, corpus.catalogue.revisions)
  const markdown = referenceDocumentMarkdown(record.document)
  return referenceResponse(request, corpus.revision, `v${version}:record:${id}`, { ...record, data }, markdown)
})

/** By its book's ID or the one its page's id names. */
const datasheetPage = (corpus: ReferenceCorpus, catalogueId: string, slug: string) =>
  datasheetPageBySlug(
    versionRecords(corpus, catalogueId).datasheets.filter(
      (sheet) => sheet.catalogueId === catalogueId || sheet.referenceRoute?.catalogueId === catalogueId,
    ),
    slug,
    listedEntriesAt(corpus, catalogueId),
  )

function detachmentPage(corpus: ReferenceCorpus, catalogueId: string, slug: string) {
  const offered = versionRecords(corpus, catalogueId).detachments.filter(
    (detachment) => detachment.catalogueId === catalogueId || detachment.factionSlug === catalogueId,
  )
  return detachmentBySlug(offered, slug)
}

/** The page the site opens at an address no record answers (`servedReferenceId`), which its rules version holds too. */
async function atServedPage<T>(
  corpus: ReferenceCorpus,
  kind: 'datasheet' | 'detachment',
  catalogueId: string,
  slug: string,
  page: (corpus: ReferenceCorpus, catalogueId: string, slug: string) => T | null | undefined,
) {
  const asked = `${kind}:${catalogueId}:${slug}`
  const served = await servedReferenceId(asked)
  const [, servedCatalogueId = '', servedSlug = ''] = served && served !== asked ? served.split(':') : []
  return servedSlug ? page(corpus, servedCatalogueId, servedSlug) : null
}

export const referenceDatasheetResponse = rateLimited(
  async (request: Request, catalogueId: string, slug: string, version: ReferenceApiVersion = 2) => {
    const corpus = await corpusOrProblem(catalogueId, 'datasheet not found')
    if (corpus instanceof Response) return corpus
    const data = datasheetPage(corpus, catalogueId, slug) ?? (await atServedPage(corpus, 'datasheet', catalogueId, slug, datasheetPage))
    if (!data) return problem('datasheet not found', 404)
    const route = datasheetRoute(data)
    const document = corpus.byId.get(`datasheet:${route.catalogueId}:${route.slug}`)
    return recordResponse(request, corpus, document, version, {
      kind: 'datasheet',
      canonicalUrl: document?.url ?? `/factions/${route.catalogueId}/datasheets/${route.slug}`,
      revisions: document?.revisions ?? publishedRevisions(corpus.catalogue.revisions),
      attribution: document?.attribution ?? [],
      data: datasheetWithSummaries(corpus.summaries, data),
    })
  },
)

export const referenceDetachmentResponse = rateLimited(
  async (request: Request, catalogueId: string, slug: string, version: ReferenceApiVersion = 2) => {
    const corpus = await corpusOrProblem(catalogueId, 'detachment not found')
    if (corpus instanceof Response) return corpus
    const data = detachmentPage(corpus, catalogueId, slug) ?? (await atServedPage(corpus, 'detachment', catalogueId, slug, detachmentPage))
    if (!data) return problem('detachment not found', 404)
    const document = corpus.byId.get(`detachment:${data.factionSlug}:${data.slug}`)
    return recordResponse(request, corpus, document, version, {
      kind: 'detachment',
      canonicalUrl: document?.url ?? `/factions/${data.factionSlug}/detachments/${data.slug}`,
      revisions: document?.revisions ?? publishedRevisions(corpus.catalogue.revisions),
      attribution: document?.attribution ?? [data.attribution],
      data: detachmentWithSummaries(corpus.summaries, data, corpus.bearers),
    })
  },
)

export const referenceRuleSectionResponse = rateLimited(async (request: Request, documentId: string, sectionId: string) => {
  const corpus = await activeReferenceCorpus()
  if (!corpus) return referenceUnavailable()
  // A page linked by its Game Datacards ids answers to the slugs those ids now name.
  const documentSlug = currentRulePage(documentId)
  const [sectionDocument, sectionSlug] = currentRulePage(sectionId).includes('/')
    ? currentRulePage(sectionId).split('/')
    : [documentSlug, sectionId]
  const document = corpus.catalogue.ruleDocuments.find((entry) => entry.slug === documentSlug)
  const section = sectionDocument === documentSlug ? document?.sections.find((entry) => entry.slug === sectionSlug) : undefined
  if (!document || !section) return problem('rules section not found', 404)
  const canonicalUrl = `/rules/${document.slug}/${section.slug}`
  const record: ReferenceRecord = {
    kind: 'rule',
    canonicalUrl,
    revisions: { summaries: document.provenance.summaries.revision },
    attribution: [VS_DATA_ATTRIBUTION],
    data: {
      document: { id: document.id, slug: document.slug, title: document.title },
      section: sectionWithSummaries(corpus.summaries, section),
    },
  }
  const markdown = section.entries
    .map((entry) => {
      const found = corpus.byId.get(`rule:${document.slug}:${entry.anchor}`)
      return found ? referenceDocumentMarkdown(found) : `# ${entry.title}`
    })
    .join('\n')
  return referenceResponse(request, corpus.revision, `rule:${document.slug}:${section.slug}`, record, markdown)
})

export const referenceDocumentResponse = rateLimited(async (request: Request, id: string) => {
  const found = await referenceDocumentFor(id)
  if (!found) return referenceUnavailable()
  const { corpus, document } = found
  if (!document) return problem('reference document not found', 404)
  return referenceResponse(request, corpus.revision, id, document, referenceDocumentMarkdown(document))
})

function recordResponse(
  request: Request,
  corpus: ReferenceCorpus,
  document: ReferenceDocument | undefined,
  version: ReferenceApiVersion,
  record: ReferenceRecord,
) {
  return referenceResponse(
    request,
    corpus.revision,
    `v${version}:${document?.id ?? record.canonicalUrl}`,
    { ...record, data: asVersion(version, record.kind, record.data, corpus.catalogue.revisions) },
    document ? referenceDocumentMarkdown(document) : '',
  )
}

export function parseReferenceSearch(url: URL): ReferenceSearchInput | { error: string } {
  const query = url.searchParams.get('q')?.trim() ?? ''
  if (query.length < 2) return { error: 'q must contain at least 2 characters' }
  if (query.length > REFERENCE_QUERY_MAX_LENGTH) return { error: `q must contain at most ${REFERENCE_QUERY_MAX_LENGTH} characters` }
  const rawKinds = url.searchParams
    .getAll('kind')
    .flatMap((value) => value.split(','))
    .filter(Boolean)
  const kinds = [...new Set(rawKinds)]
  if (kinds.some((kind) => !(REFERENCE_KINDS as readonly string[]).includes(kind))) return { error: 'kind is not supported' }
  const oversized = oversizedFilter(url, ['faction', 'pack', 'document'])
  if (oversized) return { error: oversized }
  const faction = filterParam(url, 'faction')
  const pack = filterParam(url, 'pack')
  const document = filterParam(url, 'document')
  const cursor = url.searchParams.get('cursor')?.trim() || undefined
  if (!validReferenceCursor(cursor)) return { error: 'cursor is not valid' }
  const rawLimit = url.searchParams.get('limit')
  const limit = rawLimit === null ? undefined : Number(rawLimit)
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > REFERENCE_RESULT_MAX)) {
    return { error: `limit must be an integer from 1 to ${REFERENCE_RESULT_MAX}` }
  }
  return { query, kinds: kinds.length ? (kinds as ReferenceKind[]) : undefined, faction, pack, document, limit, cursor }
}

async function referenceResponse(request: Request, revision: string, key: string, published: unknown, withTokens: string) {
  // Programs get facts and VS Data's summaries, never the printed rules text.
  const data = withRuleSummaries(published)
  const markdown = withoutText(withTokens)
  // A query parameter as well as the header, so a plain link can name the Markdown representation.
  const asMarkdown =
    new URL(request.url).searchParams.get('format') === 'markdown' ||
    (request.headers.get('accept')?.toLocaleLowerCase().includes('text/markdown') ?? false)
  const etag = `"${hash('sha256', `${revision}\0${key}\0${asMarkdown ? 'markdown' : 'json'}`)}"`
  const headers = {
    'Cache-Control': 'public, max-age=3600',
    ETag: etag,
    Vary: 'Accept',
  }
  if (ifNoneMatch(request, etag)) return new Response(null, { status: 304, headers })
  return asMarkdown
    ? new Response(markdown, { headers: { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' } })
    : Response.json(data, { headers })
}

const referenceUnavailable = () => problem('reference data is unavailable', 503)

/**
 * `'no book'` when the ID names none, `'unavailable'` while no snapshot can answer or a refresh overtook the read; only
 * a qualified ID notes the generation, because each `app()` reads the live catalogue's pointer from disk.
 */
async function corpusFor(catalogueId: string): Promise<ReferenceCorpus | 'no book' | 'unavailable'> {
  const generation = catalogueEditionId(catalogueId) ? app().catalogueGeneration : null
  const corpus = await activeReferenceCorpus(catalogueId)
  if (corpus) return corpus
  if (generation === null) return 'unavailable'
  const instance = app()
  return instance.sync().status === 'ready' && instance.catalogueGeneration === generation ? 'no book' : 'unavailable'
}

async function corpusOrProblem(catalogueId: string, notFound: string) {
  const corpus = await corpusFor(catalogueId)
  if (corpus === 'no book') return problem(notFound, 404)
  return corpus === 'unavailable' ? referenceUnavailable() : corpus
}

const filterParam = (url: URL, name: string) => url.searchParams.get(name)?.trim() || undefined

function oversizedFilter(url: URL, names: readonly string[]) {
  const name = names.find((candidate) => (filterParam(url, candidate)?.length ?? 0) > REFERENCE_FILTER_MAX_LENGTH)
  return name && `${name} must contain at most ${REFERENCE_FILTER_MAX_LENGTH} characters`
}

function problem(error: string, status: number) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
}
