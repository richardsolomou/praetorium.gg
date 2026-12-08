import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { compileCanonicalCatalogueFromSnapshot, loadCanonicalCatalogue } from '../src/server/canonicalCatalogue'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadRules } from '../src/server/rules'
import { recordIdsIn, textSourceFiles, textSourcePaths } from '../src/server/sourceTexts'
import { compiledGlobalSearchIndex, type GlobalSearchIndex } from '../src/server/globalSearch'
import type { ReferenceSearchResponse } from '../src/contracts/reference'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { factionsFor } from '../src/shared/factionReferences'
import { hasTextTokens, type TextPointer } from '../src/core/sourceText'
import { completeSteps } from '../src/shared/steps'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { namesIn, normal, sourceProse, stringsIn } from './lib/sourceProse.fixtures'
import { isFull } from '../src/server/referenceLookups'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const exists = fs.existsSync(source)
const root = exists ? fs.realpathSync(source) : source

// Agent tools and the reference API read through the app; here it serves the installed snapshot.
const snapshot = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }))
vi.mock('../src/server/app', () => ({ app: () => snapshot.value }))
vi.stubEnv('CATALOGUE_DIR', root)

const { createAgentTools } = await import('../src/server/createAgentTools')
const { referenceRecordResponse, referenceSearchResponse } = await import('../src/server/referenceApi')
const { TEXT_NOT_PUBLISHED } = await import('../src/server/referenceCorpus')
const { textLocationsIn } = await import('../src/server/publishedTextFiles')
const { REFERENCE_QUERY_MAX_LENGTH, REFERENCE_RESULT_MAX, searchReference } = await import('../src/server/referenceSearch')

/** The leading words of `text` that fit a search query. */
const leadingWords = (text: string) =>
  text
    .split(/\s+/)
    .reduce(
      (query, word) => (query && `${query} ${word}`.length > REFERENCE_QUERY_MAX_LENGTH ? query : query ? `${query} ${word}` : word),
      '',
    )

function pointersIn(value: unknown, found: TextPointer[] = []): TextPointer[] {
  if (Array.isArray(value)) for (const entry of value) pointersIn(entry, found)
  else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (Array.isArray(record.textSources)) found.push(...(record.textSources as TextPointer[]))
    for (const [key, entry] of Object.entries(record)) if (key !== 'textSources') pointersIn(entry, found)
  }
  return found
}

describe.skipIf(!exists)('what agents get from Praetorium', () => {
  const answers: { name: string; value: unknown }[] = []
  let prose: Set<string>
  let localFile: Map<string, string>
  /** A search only what one ability's VS Data summary says answers, and the section of its datasheet that summary is on. */
  let summarised: { answer: string; document: string; ability: string } | null = null

  beforeAll(async () => {
    const catalogue = loadCatalogue(root)!
    const rules = loadRules(root, { iconDirectory: path.join(root, 'faction-icons'), catalogue })
    const canonical = loadCanonicalCatalogue(root) ?? compileCanonicalCatalogueFromSnapshot(catalogue, rules, root)
    // Built once, as the app's catalogue loader does: the corpus is cached only while these stay the same objects.
    const summaries = completeSteps(vsDataSummariesSteps(root, canonical?.ruleDocuments ?? rules?.ruleDocuments ?? []))
    const textLocations = textLocationsIn(root)
    // Searched by what abilities and cards do, as the app's index is compiled from the same summaries.
    const searchIndex: GlobalSearchIndex = compiledGlobalSearchIndex(catalogue, rules, summaries)
    snapshot.value = {
      sync: () => ({ status: 'ready' }),
      catalogue: () => catalogue,
      rules: () => rules,
      canonicalCatalogue: () => canonical,
      factionsFor: async () => factionsFor(catalogue, rules),
      catalogueFor: async () => catalogue,
      rulesFor: async () => rules,
      canonicalCatalogueFor: async () => canonical,
      combatUnitsFor: async () => combatUnitsFor(catalogue, rules),
      searchIndexFor: async () => searchIndex,
      vsDataSummaries: async () => summaries,
      textLocations: async () => textLocations,
    }
    prose = sourceProse(root, ['definitions', 'datacards'])
    localFile = new Map(textSourcePaths(root, readCatalogueComposition(root)).map((file) => [file.url, file.path]))

    const tools = createAgentTools(null)
    const call = async (name: string, input: Record<string, unknown>) =>
      answers.push({ name: `${name} ${JSON.stringify(input)}`, value: await tools.execute(name, input) })
    answers.push({ name: 'list_reference', value: await tools.execute('list_reference', {}) })
    await call('list_factions', {})
    // The last finds units by what their abilities say, which the search reads but never publishes.
    for (const query of ['movement', 'stratagem', 'leader', 'deep strike', 'objective', 'reanimation', 'remains under your control'])
      await call('search_reference', { query, limit: 25 })
    const { activeReferenceCorpus } = await import('../src/server/referenceApi')
    const corpus = (await activeReferenceCorpus())!
    // Words an ability's summary says, read from the snapshot, that no name or section text of the reference answers, so
    // only the summary-built index finds its datasheet within one page of results.
    const byUrl = new Map(corpus.documents.map((document) => [document.url, document]))
    const candidate = searchIndex.datasheets
      .flatMap((sheet) =>
        (sheet.fields.abilityDescriptions ?? []).map((ability) => {
          const document = byUrl.get(sheet.result.href)
          const section = document?.sections.find((entry) => entry.title.toLowerCase() === ability.name.toLowerCase())
          return { document, section, ability: ability.name, query: leadingWords(ability.description) }
        }),
      )
      .find(({ document, section, query }) => {
        if (!document || !section?.ruleSummary || query.length < 2 || query.length > REFERENCE_QUERY_MAX_LENGTH) return false
        const input = { query, kinds: [document.kind], limit: REFERENCE_RESULT_MAX }
        const finds = (catalogueIndex?: GlobalSearchIndex) =>
          searchReference(corpus, input, catalogueIndex).results.some((result) => result.id === document.id)
        return !finds() && finds(searchIndex)
      })
    if (candidate?.document) {
      const input = { query: candidate.query, kinds: [candidate.document.kind], limit: REFERENCE_RESULT_MAX }
      await call('search_reference', input)
      summarised = { answer: `search_reference ${JSON.stringify(input)}`, document: candidate.document.id, ability: candidate.ability }
    }
    for (const document of corpus.documents) {
      await call('get_reference', { id: document.id })
      await call('get_reference_record', { id: document.id })
      const api = await referenceRecordResponse(
        new Request(`https://praetorium.gg/api/reference/v1/records/${encodeURIComponent(document.id)}`),
        document.id,
      )
      answers.push({ name: `api record ${document.id}`, value: await api.json() })
    }
    for (const faction of corpus.catalogue.datasheets
      .map((sheet) => sheet.catalogueId)
      .filter((id, index, all) => all.indexOf(id) === index)) {
      const detachment = corpus.catalogue.detachments.find((entry) => entry.catalogueId === faction)?.id
      await call('list_units', { faction, ...(detachment ? { detachment } : {}) })
    }
    const dispositions = corpus.documents.filter((document) => document.kind === 'disposition')
    for (const pack of corpus.documents.filter((document) => document.id.startsWith('mission-pack:')))
      await call('get_mission_matchup', {
        pack: pack.title,
        yourDisposition: dispositions[0]!.title,
        opponentDisposition: dispositions.at(-1)!.title,
      })
    const [attacker, defender] = corpus.catalogue.datasheets.filter(isFull)
    await call('simulate_combat', {
      attacker: { faction: attacker!.catalogueId, unit: attacker!.name },
      defender: { faction: defender!.catalogueId, unit: defender!.name },
    })
    const search = await referenceSearchResponse(new Request('https://praetorium.gg/api/reference/v1/search?q=movement'))
    answers.push({ name: 'api search', value: await search.json() })
  }, 600_000)

  it('answers rules with Praetorium’s own summaries', () => {
    const detachment = answers.find(({ name }) => name.startsWith('get_reference {') && name.includes('detachment:'))
    expect(JSON.stringify(detachment?.value)).toContain('"ruleSummary"')
  })

  it('finds a datasheet by what its ability’s summary says, at that ability’s section with the summary', () => {
    expect(summarised).not.toBeNull()
    const answer = answers.find(({ name }) => name === summarised!.answer)?.value as { structuredContent: ReferenceSearchResponse }
    const found = answer.structuredContent.results.find((result) => result.id === summarised!.document)
    expect(found?.section.title.toLowerCase()).toBe(summarised!.ability.toLowerCase())
    expect(found?.section.ruleSummary).toBeDefined()
  })

  it('carries no rules text and no token', { timeout: 120_000 }, () => {
    const names = new Set(answers.flatMap(({ value }) => [...namesIn(value)]))
    const leaks = answers.flatMap(({ name, value }) =>
      stringsIn(value)
        .filter((text) => hasTextTokens(text) || (prose.has(normal(text)) && !names.has(normal(text))))
        .map((text) => `${name}: ${text.slice(0, 120)}`),
    )
    expect(leaks.slice(0, 20)).toEqual([])
  })

  it('points every withheld text at a pinned upstream file that holds its record', { timeout: 120_000 }, () => {
    const files = Object.values(textSourceFiles(root, readCatalogueComposition(root)))
    const known = new Set(files.map((file) => file.url))
    const pointers = answers.flatMap(({ value }) => pointersIn(value))
    expect(pointers.length).toBeGreaterThan(0)
    const ids = new Map<string, ReadonlySet<string>>()
    const wrong = pointers.filter((pointer) => {
      if (!known.has(pointer.url) || !/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//.test(pointer.url)) return true
      const file = localFile.get(pointer.url)
      if (!file) return true
      if (!ids.has(file)) ids.set(file, recordIdsIn(file))
      return pointer.id !== undefined && !ids.get(file)!.has(pointer.id)
    })
    expect(wrong.slice(0, 20)).toEqual([])
  })

  it('says where to read every section it withholds', { timeout: 120_000 }, () => {
    const bare = answers.flatMap(({ name, value }) =>
      stringsIn(value).includes(TEXT_NOT_PUBLISHED) && pointersIn(value).length === 0 ? [name] : [],
    )
    expect(bare.slice(0, 20)).toEqual([])
  })
})
