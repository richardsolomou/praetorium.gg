import {
  DISPOSITION_PACK_SECTION,
  type ReferenceDocument,
  type ReferenceKind,
  type ReferenceSearchResponse,
  type ReferenceSearchResult,
  type ReferenceSection,
} from '../contracts/reference'
import { distance } from 'fastest-levenshtein'
import { capitalised, foldedText, searchedText, searchedWords } from '../core/text'
import { publishedRevisions, type ReferenceCorpus } from './referenceCorpus'
import { remember } from '../core/collections'
import { type Steps, type Stepwise, stepThrough, stepwise } from '../shared/steps'
import { referenceFaction } from './referenceService'
import { searchReference as searchCatalogue, type GlobalSearchIndex } from '../core/referenceSearch'

export const REFERENCE_QUERY_MAX_LENGTH = 120
export const REFERENCE_RESULT_MAX = 25
export const REFERENCE_FILTER_MAX_LENGTH = 160
/** Moves with how reference search ranks and excerpts, so a cached answer revalidates when they change but the data does not. */
export const REFERENCE_RANKING_VERSION = 'summary-excerpts-1'
/** The fewest words a query needs before a section's summary may match it, which is a phrase rather than a term. */
const SUMMARY_PHRASE_MIN_WORDS = 3
const EXCERPT_MAX_LENGTH = 320
/** An excerpt cut from inside a section carries an ellipsis at each end. */
export const REFERENCE_EXCERPT_MAX_LENGTH = EXCERPT_MAX_LENGTH + 2

export type ReferenceSearchInput = {
  query: string
  kinds?: readonly ReferenceKind[]
  faction?: string
  pack?: string
  document?: string
  limit?: number
  cursor?: string
}

type IndexedSection = {
  section: ReferenceSection
  id: string
  idWords: string[]
  heading: string
  headingWords: string[]
  text: string
  textWords: string[]
  /**
   * What the section's VS Data summary says, by its record's id. It ranks a section only where it holds a whole query of
   * SUMMARY_PHRASE_MIN_WORDS words or more: a rule's name or a word or two appear in thousands of summaries, and would
   * crowd out the rules they name.
   */
  summary: string
  searchableWords: string[]
}

type IndexedDocument = {
  document: ReferenceDocument
  id: string
  idWords: string[]
  title: string
  titleWords: string[]
  sections: IndexedSection[]
}

const indices = new WeakMap<ReferenceDocument[], Stepwise<IndexedDocument[]>>()

type RankedReferenceResult = ReferenceSearchResult & { score: number }

/**
 * Sections rank by their own VS Data summaries as by their text. `catalogue` adds the datasheets and detachments that the
 * server's index finds by what one of their abilities or cards does when the corpus does not match them, such as a core
 * ability the sheet shows only as a chip, with no section of its own.
 */
export function searchReference(
  corpus: ReferenceCorpus,
  input: ReferenceSearchInput,
  catalogue?: GlobalSearchIndex | null,
): ReferenceSearchResponse {
  const named = rankReferencePart(corpus, input)
  return finishReferenceSearch(
    input,
    corpus.catalogue.revisions,
    catalogue ? [...named, ...rankEffectPart(corpus, input, catalogue, named)] : named,
  )
}

const EFFECT_REASONS = new Set(['ability', 'detachment rule', 'enhancement', 'upgrade', 'stratagem'])
const documentsByUrl = new WeakMap<ReferenceDocument[], Map<string, ReferenceDocument>>()

/** The document whose page is at `url`, which is how a name found in the search index leads to its record. */
export const referenceDocumentAt = (corpus: Pick<ReferenceCorpus, 'documents'>, url: string) =>
  remember(documentsByUrl, corpus.documents, () => new Map(corpus.documents.map((document) => [document.url, document]))).get(url)

/**
 * Records the catalogue index finds by what one of their abilities or cards does but the corpus did not return, each
 * pointing at that ability's section. Ranked below every match the corpus made, its section summaries included.
 */
function rankEffectPart(
  corpus: ReferenceCorpus,
  input: ReferenceSearchInput,
  catalogue: GlobalSearchIndex,
  named: readonly RankedReferenceResult[],
): RankedReferenceResult[] {
  if (input.pack || input.document) return []
  const kinds = input.kinds?.length ? new Set(input.kinds) : null
  const faction = input.faction ? normalize(referenceFaction(corpus, input.faction)?.name ?? input.faction) : null
  const found = new Set(named.map((result) => result.id))
  return searchCatalogue(input.query.trim(), catalogue).flatMap((result) => {
    const reasons = (result.matchReasons ?? []).filter((reason) => EFFECT_REASONS.has(reason.kind))
    const document = reasons.length ? referenceDocumentAt(corpus, result.href) : undefined
    if (!document || found.has(document.id) || (kinds && !kinds.has(document.kind))) return []
    if (faction && normalize(document.faction ?? '') !== faction) return []
    found.add(document.id)
    const matched = new Set(reasons.map((reason) => normalize(reason.value)))
    const section = document.sections.find((candidate) => matched.has(normalize(candidate.title))) ?? document.sections[0]
    if (!section) return []
    return [
      {
        id: document.id,
        kind: document.kind,
        title: document.title,
        faction: document.faction,
        url: document.url,
        section: {
          id: section.id,
          title: section.title,
          url: section.url,
          ...(section.ruleSummary ? { ruleSummary: section.ruleSummary } : {}),
        },
        excerpt: `${reasons.map((reason) => `${capitalised(reason.kind)}: ${reason.value}`).join('; ')} says what was searched for.`,
        revisions: document.revisions,
        attribution: document.attribution,
        score: 0,
      },
    ]
  })
}

export function finishReferenceSearch(
  input: ReferenceSearchInput,
  revisions: ReferenceCorpus['catalogue']['revisions'],
  parts: readonly RankedReferenceResult[],
): ReferenceSearchResponse {
  const limit = Math.min(Math.max(input.limit ?? 10, 1), REFERENCE_RESULT_MAX)
  const offset = decodeCursor(input.cursor)
  const ranked = parts.toSorted(
    (left, right) =>
      right.score - left.score ||
      Number(archived(left)) - Number(archived(right)) ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id),
  )
  const results = ranked.slice(offset, offset + limit).map(({ score: _score, ...result }) => result)
  return {
    query: input.query.trim(),
    results,
    revisions: publishedRevisions(revisions),
    nextCursor: offset + limit < ranked.length ? encodeCursor(offset + limit) : null,
  }
}

export function rankReferencePart(corpus: ReferenceCorpus, input: ReferenceSearchInput): RankedReferenceResult[] {
  const query = input.query.trim()
  // Folding can lengthen what was typed, so it is cut again before every section is compared with it.
  const wanted = normalize(searchedText(query))
  const tokens = searchedWords([...new Set(words(wanted))])
  const kinds = input.kinds?.length ? new Set(input.kinds) : null
  const faction = input.faction ? normalize(referenceFaction(corpus, input.faction)?.name ?? input.faction) : null
  const pack = input.pack ? normalize(input.pack) : null
  const ruleDocument = input.document ? normalize(input.document) : null
  return indexFor(corpus)
    .flatMap((indexed) => {
      const { document } = indexed
      if (kinds && !kinds.has(document.kind)) return []
      if (faction && normalize(document.faction ?? '') !== faction) return []
      // A chapter's copy of its parent's army rule answers a search for the chapter alone; the parent's answers any other.
      if (!faction && corpus.repeatedArmyRules?.has(document.id)) return []
      if (pack && !missionPackOf(document).some((candidate) => normalize(candidate) === pack)) return []
      if (ruleDocument && !(document.id.startsWith('rule:') && normalize(document.id.split(':')[1] ?? '') === ruleDocument)) return []
      const match = bestSection(indexed, wanted, tokens)
      return match ? [{ document, ...match }] : []
    })
    .map(({ document, section, score }): RankedReferenceResult => ({
      id: document.id,
      kind: document.kind,
      title: document.title,
      faction: document.faction,
      url: document.url,
      section: {
        id: section.id,
        title: section.title,
        url: section.url,
        ...(section.ruleSummary ? { ruleSummary: section.ruleSummary } : {}),
      },
      // A rule's section says only its numbers, such as an Enhancement's points, or nothing where its words are withheld, so
      // its excerpt is VS Data's summary of it, as its page shows.
      excerpt: excerpt(section.ruleSummary?.text || section.text, query, tokens),
      revisions: document.revisions,
      attribution: document.attribution,
      score,
    }))
}

/** Retired rules versions stay searchable for the lists that keep them, behind current rules of equal relevance. */
const archived = (result: ReferenceSearchResult) => Boolean(result.faction?.includes(' · Archived'))

function missionPackOf(document: ReferenceDocument) {
  if (document.id.startsWith('mission-pack:')) return [document.id.slice('mission-pack:'.length)]
  if (document.id.startsWith('mission:') && !document.id.startsWith('mission:secondary:')) return [document.id.split(':')[1] ?? '']
  if (document.kind === 'disposition')
    return document.sections.flatMap((section) =>
      section.id.startsWith(DISPOSITION_PACK_SECTION) ? [section.id.slice(DISPOSITION_PACK_SECTION.length)] : [],
    )
  const segments = document.url.split('#')[0]!.split('/')
  const packAt = segments.indexOf('missions')
  return packAt >= 0 ? [segments[packAt + 1] ?? ''] : []
}

function encodeCursor(offset: number) {
  return Buffer.from(String(offset)).toString('base64url')
}

export function validReferenceCursor(cursor: string | undefined) {
  if (!cursor) return true
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8')
  return /^\d+$/.test(decoded) && Number(decoded) <= 10_000 && encodeCursor(Number(decoded)) === cursor
}

function decodeCursor(cursor: string | undefined) {
  return cursor && validReferenceCursor(cursor) ? Number(Buffer.from(cursor, 'base64url').toString('utf8')) : 0
}

const stepwiseIndex = (corpus: ReferenceCorpus) => remember(indices, corpus.documents, () => stepwise(() => indexSteps(corpus.documents)))
const indexFor = (corpus: ReferenceCorpus) => stepwiseIndex(corpus).get()
/** Builds the index a search reads, some documents at a time. */
export const prepareIndex = (corpus: ReferenceCorpus): Steps<unknown> => stepThrough(stepwiseIndex(corpus))

/** How many documents are indexed between two steps: a few milliseconds' work. */
const DOCUMENTS_PER_STEP = 20

function* indexSteps(documents: readonly ReferenceDocument[]): Steps<IndexedDocument[]> {
  const indexed: IndexedDocument[] = []
  for (const document of documents) {
    if (indexed.length && indexed.length % DOCUMENTS_PER_STEP === 0) yield
    indexed.push(indexedDocument(document))
  }
  return indexed
}

function indexedDocument(document: ReferenceDocument): IndexedDocument {
  const id = normalize(document.id)
  const idWords = words(id)
  const title = normalize(document.title)
  const titleWords = words(title)
  return {
    document,
    id,
    idWords,
    title,
    titleWords,
    sections: document.sections.map((section) => {
      const sectionId = normalize(section.id)
      const sectionIdWords = words(sectionId)
      const heading = normalize(section.title)
      const headingWords = words(heading)
      const text = normalize(section.text)
      const textWords = words(text)
      const summary = normalize(section.ruleSummary?.text ?? '')
      return {
        section,
        id: sectionId,
        idWords: sectionIdWords,
        heading,
        headingWords,
        text,
        textWords,
        summary,
        searchableWords: [...idWords, ...sectionIdWords, ...titleWords, ...headingWords, ...textWords],
      }
    }),
  }
}

function bestSection(document: IndexedDocument, query: string, tokens: readonly string[]) {
  const candidates = document.sections.flatMap((indexed) => {
    const { section, id, idWords, heading, headingWords, text, textWords, summary, searchableWords } = indexed
    const summarised = tokens.length >= SUMMARY_PHRASE_MIN_WORDS && summary.includes(query)
    if (!summarised && !tokens.every((token) => searchableWords.some((candidate) => wordMatches(candidate, token)))) return []
    let score = 0
    if (document.id === query) score += 30_000 + (section.url === document.document.url ? 5_000 : 0)
    if (id === query) score += 25_000
    if (document.title === query) score += 20_000
    else if (document.title.startsWith(query)) score += 12_000
    else if (document.title.includes(query)) score += 8_000
    if (heading === query) score += 10_000
    else if (heading.startsWith(query)) score += 6_000
    else if (heading.includes(query)) score += 4_000
    if (text.includes(query) || summarised) score += 2_000
    for (const token of tokens) {
      if (document.idWords.some((word) => word === token)) score += 1_200
      if (idWords.some((word) => word === token)) score += 1_000
      if (document.titleWords.some((word) => word === token)) score += 800
      else if (document.titleWords.some((word) => wordMatches(word, token))) score += 600
      if (headingWords.some((word) => word === token)) score += 400
      else if (headingWords.some((word) => wordMatches(word, token))) score += 300
      score += Math.min(textWords.filter((word) => wordMatches(word, token)).length, 10) * 20
    }
    return [{ section, score }]
  })
  return candidates.toSorted((left, right) => right.score - left.score || left.section.id.localeCompare(right.section.id))[0] ?? null
}

function excerpt(text: string, query: string, tokens: readonly string[]) {
  const lower = text.toLocaleLowerCase()
  const direct = lower.indexOf(query.toLocaleLowerCase())
  const token = direct >= 0 ? direct : Math.max(0, ...tokens.map((word) => lower.indexOf(word)))
  const start = Math.max(0, token - Math.floor(EXCERPT_MAX_LENGTH / 3))
  const end = Math.min(text.length, start + EXCERPT_MAX_LENGTH)
  return `${start ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}

const words = (value: string) => normalize(value).split(' ').filter(Boolean)

function wordMatches(candidate: string, query: string) {
  if (candidate.includes(query)) return true
  if (singular(candidate) === singular(query)) return true
  return candidate.length >= 5 && query.length >= 5 && Math.abs(candidate.length - query.length) <= 1 && distance(candidate, query) <= 1
}

const singular = (value: string) => {
  if (value.endsWith('ies') && value.length > 4) return `${value.slice(0, -3)}y`
  return value.endsWith('s') && value.length > 3 ? value.slice(0, -1) : value
}

const normalize = (value: string) =>
  foldedText(value)
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
