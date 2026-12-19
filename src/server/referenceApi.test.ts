import { hash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CanonicalDatasheet, CanonicalDetachment } from '../contracts/catalogue'
import type { ReferenceApiVersion } from '../contracts/reference'
import { GLOBAL_SEARCH_INDEX_VERSION } from './globalSearch'
import { referenceOpenApi } from './referenceOpenApi'
import { PRAETORIUM_GUIDE } from './referenceGuide'
import { fixedWindowRateLimit } from './rateLimit'

const { document, corpus, state } = vi.hoisted(() => {
  const record = {
    id: 'rule:core:move',
    kind: 'rule' as const,
    title: 'Move Units',
    faction: null,
    url: '/rules/core/movement#move',
    sections: [{ id: 'move', title: 'Move Units', text: 'Move across the battlefield.', url: '/rules/core/movement#move' }],
    revisions: { datacards: 'revision' },
    attribution: ['Community data'],
  }
  const mockState = { available: true, ready: true }
  return {
    document: record,
    corpus: {
      catalogue: {
        revisions: { datacards: 'revision' },
        datasheets: [],
        detachments: [
          {
            catalogueId: 'orks',
            faction: 'Orks',
            factionSlug: 'orks',
            id: 'war-horde-id',
            slug: 'war-horde',
            name: 'War Horde',
            points: null,
            dispositions: [],
            rules: [],
            enhancements: [],
            upgrades: [],
            stratagems: [],
            keywordRules: [],
            attribution: 'Community data',
          },
        ],
        ruleDocuments: ['legends-orks', 'legends-space-marines'].map((slug) => ({
          id: slug,
          slug,
          title: slug,
          sections: [{ id: 'warhammer-legends', slug: 'warhammer-legends', title: 'Warhammer Legends', entries: [] }],
          provenance: { summaries: { revision: 'revision' } },
        })),
      },
      documents: [record],
      byId: new Map([[record.id, record]]),
      revision: 'snapshot',
    },
    state: mockState,
  }
})

vi.mock('./referenceCorpus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./referenceCorpus')>()),
  referenceCorpusCooperatively: () => (state.available ? corpus : null),
}))
vi.mock('./app', () => ({
  app: () => ({
    searchIndexFor: async () => null,
    sync: () => ({ status: state.ready ? 'ready' : 'failed' }),
    catalogue: () => null,
    rules: () => null,
    rulesFor: async () => null,
    factionsFor: async () => null,
    vsDataSummaries: async () => null,
  }),
}))

import { ruleSummaryFinder } from './referenceSummaries'
import {
  parseReferenceSearch,
  referenceDatasheetHome,
  referenceDatasheetResponse,
  referenceDetachmentResponse,
  referenceDocumentResponse,
  referenceGuideResponse,
  referenceIndexResponse,
  referenceRecordResponse,
  referenceRuleSectionResponse,
  referenceSearchResponse,
  referenceUnitsResponse,
} from './referenceApi'

afterEach(() => {
  corpus.revision = 'snapshot'
  state.available = true
  state.ready = true
})

it('parses bounded reference search filters', () => {
  expect(parseReferenceSearch(new URL('https://praetorium.gg/api/reference/v1/search?q=rapid+fire&kind=rule,datasheet&limit=5'))).toEqual({
    query: 'rapid fire',
    kinds: ['rule', 'datasheet'],
    faction: undefined,
    pack: undefined,
    document: undefined,
    limit: 5,
    cursor: undefined,
  })
  expect(parseReferenceSearch(new URL('https://praetorium.gg/api/reference/v1/search?q=death+trap&kind=mission'))).toMatchObject({
    query: 'death trap',
    kinds: ['mission'],
  })
})

it.each([
  ['q=x', 'q must contain at least 2 characters'],
  ['q=movement&kind=unknown', 'kind is not supported'],
  ['q=movement&limit=100', 'limit must be an integer from 1 to 25'],
  ['q=movement&cursor=not-a-cursor', 'cursor is not valid'],
])('rejects an invalid search query', (query, error) => {
  expect(parseReferenceSearch(new URL(`https://praetorium.gg/api/reference/v1/search?${query}`))).toEqual({ error })
})

it('serves bounded JSON search with snapshot caching', async () => {
  const request = new Request('https://praetorium.gg/api/reference/v1/search?q=battlefield')
  const response = await referenceSearchResponse(request)
  const etag = response.headers.get('etag')

  expect({ status: response.status, cache: response.headers.get('cache-control'), body: await response.json() }).toMatchObject({
    status: 200,
    cache: 'public, max-age=3600',
    body: { query: 'battlefield', results: [{ id: document.id }] },
  })
  expect((await referenceSearchResponse(new Request(request, { headers: { 'If-None-Match': etag! } }))).status).toBe(304)
})

it('answers a search cached before its ranking changed anew, though the catalogue did not change', async () => {
  const url = 'https://praetorium.gg/api/reference/v1/search?q=battlefield'
  // The validator a search answered with before its ranking had a version of its own: the same corpus revision and query.
  const key = `search:${GLOBAL_SEARCH_INDEX_VERSION}:${JSON.stringify(parseReferenceSearch(new URL(url)))}`
  const cached = `"${hash('sha256', `${corpus.revision}\0${key}\0json`)}"`
  const response = await referenceSearchResponse(new Request(url, { headers: { 'If-None-Match': cached } }))
  const etag = response.headers.get('etag')

  expect({ status: response.status, changed: etag !== cached }).toEqual({ status: 200, changed: true })
  expect((await referenceSearchResponse(new Request(url, { headers: { 'If-None-Match': etag! } }))).status).toBe(304)
})

it('serves the same document as source-attributed Markdown', async () => {
  const response = await referenceDocumentResponse(
    new Request(`https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}`, {
      headers: { Accept: 'text/markdown' },
    }),
    document.id,
  )

  expect(await response.text()).toContain('# Move Units\n\nrule\n\n## Move Units\n\nMove across the battlefield.')
})

it('serves Markdown to a plain link that asks for it by name', async () => {
  const response = await referenceDocumentResponse(
    new Request(`https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}?format=markdown`),
    document.id,
  )

  expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
})

it('names the Markdown representation in its own cache entry', async () => {
  const url = `https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}`
  const json = (await referenceDocumentResponse(new Request(url), document.id)).headers.get('etag')

  expect((await referenceDocumentResponse(new Request(`${url}?format=markdown`), document.id)).headers.get('etag')).not.toBe(json)
})

it('serves product guidance, discovery, and the structured record behind a document', async () => {
  const guide = await (await referenceGuideResponse(new Request('https://praetorium.gg/api/reference/v1/about'))).json()
  const index = await (await referenceIndexResponse(new Request('https://praetorium.gg/api/reference/v1/'))).json()
  const record = await (
    await referenceRecordResponse(
      new Request(`https://praetorium.gg/api/reference/v1/records/${encodeURIComponent(document.id)}`),
      document.id,
    )
  ).json()

  expect(guide).toMatchObject({ agentWorkflow: expect.arrayContaining([expect.stringContaining('list_units')]) })
  expect(index).toMatchObject({ corpusRevision: 'snapshot', kinds: { rule: 1 } })
  expect(record).toMatchObject({ document, data: document })
})

describe('a Detachment read by API version', () => {
  const read = async (version: 1 | 2) =>
    (
      await referenceDetachmentResponse(
        new Request(`https://praetorium.gg/api/reference/v${version}/factions/orks/detachments/war-horde`, {
          headers: { 'X-Forwarded-For': '203.0.113.44' },
        }),
        'orks',
        'war-horde',
        version,
      )
    ).json()
  const revisions = corpus.catalogue.revisions
  beforeEach(() => {
    // No snapshot pins a Game Datacards revision any more, and a Detachment's answer reads its rules' summaries.
    Object.assign(corpus.catalogue, { revisions: { definitions: 'definitions-revision', summaries: 'summaries-revision' } })
    Object.assign(corpus, { summaries: ruleSummaryFinder(null) })
  })
  afterEach(() => {
    Object.assign(corpus.catalogue, { revisions })
    Reflect.deleteProperty(corpus, 'summaries')
  })

  // OpenAPI 1.8.0 requires both sources on a Detachment, its datacards an object with a revision; 2.0.0 drops them.
  it('publishes its upstream provenance sources under version 1 only, its datacards revision unknown', async () => {
    const [one, two] = await Promise.all([read(1), read(2)])
    expect({ one: one.data.provenance, two: two.data.provenance }).toEqual({
      one: { definitions: { revision: 'definitions-revision', detachmentId: 'war-horde-id' }, datacards: { revision: 'unknown' } },
      two: undefined,
    })
  })
})

it('changes an ETag when the active snapshot changes', async () => {
  const request = new Request(`https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}`)
  const before = (await referenceDocumentResponse(request, document.id)).headers.get('etag')
  corpus.revision = 'replacement-snapshot'

  expect((await referenceDocumentResponse(request, document.id)).headers.get('etag')).not.toBe(before)
})

it.each(['json', 'markdown'])('refreshes cached %s product guidance when the product changes', async (format) => {
  const request = new Request(`https://praetorium.gg/api/reference/v1/about?format=${format}`)
  const etag = (await referenceGuideResponse(request)).headers.get('etag')!
  const product = PRAETORIUM_GUIDE.product
  try {
    Object.assign(PRAETORIUM_GUIDE, { product: 'Updated product guidance' })
    const response = await referenceGuideResponse(new Request(request, { headers: { 'If-None-Match': etag } }))
    expect({ status: response.status, hasUpdate: (await response.text()).includes('Updated product guidance') }).toEqual({
      status: 200,
      hasUpdate: true,
    })
  } finally {
    Object.assign(PRAETORIUM_GUIDE, { product })
  }
})

it('explains the simulator and visitor access in the HTTP product guide', async () => {
  const guide = await (await referenceGuideResponse(new Request('https://praetorium.gg/api/reference/v1/about'))).json()

  expect({
    simulator: guide.capabilities.some((text: string) => text.includes('shooting and melee')),
    visitorAccess: guide.boundaries.some((text: string) => text.includes('standalone combat simulator without an account')),
    docs: guide.capabilities.some((text: string) => text.includes('/docs')),
  }).toEqual({ simulator: true, visitorAccess: true, docs: true })
})

it('keeps an ETag stable while the active snapshot is unchanged', async () => {
  const request = new Request(`https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}`)

  expect((await referenceDocumentResponse(request, document.id)).headers.get('etag')).toBe(
    (await referenceDocumentResponse(request, document.id)).headers.get('etag'),
  )
})

it('returns not found for an unknown reference document', async () => {
  expect((await referenceDocumentResponse(new Request('https://praetorium.gg/api/reference/v1/documents/missing'), 'missing')).status).toBe(
    404,
  )
})

it('returns unavailable rather than an empty reference', async () => {
  state.available = false

  expect((await referenceSearchResponse(new Request('https://praetorium.gg/api/reference/v1/search?q=movement'))).status).toBe(503)
})

it('refuses a shared datasheet address while the corpus is unavailable rather than answering it has no page', async () => {
  state.available = false

  // A null here would be memoized for the snapshot, so the address would keep its 404 after the refresh finished.
  await expect(referenceDatasheetHome('dark-angels', 'aggressor-squad')).rejects.toMatchObject({ status: 503 })
})

it('stops serving a memoized corpus when authoritative sync fails', async () => {
  expect((await referenceSearchResponse(new Request('https://praetorium.gg/api/reference/v1/search?q=movement'))).status).toBe(200)
  state.ready = false

  expect((await referenceSearchResponse(new Request('https://praetorium.gg/api/reference/v1/search?q=movement'))).status).toBe(503)
})

it('bounds unique rate-limit buckets and recovers after the window', () => {
  const limiter = fixedWindowRateLimit('too many reference requests', 1)
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
  try {
    for (let index = 0; index < 10_000; index += 1) {
      expect(limiter(new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': `192.0.2.${index}` } }))).toBeNull()
    }

    expect(limiter(new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '198.51.100.1' } }))?.status).toBe(429)
    vi.advanceTimersByTime(60_000)
    expect(limiter(new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '198.51.100.1' } }))).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('does not trust caller-controlled Cloudflare client headers', () => {
  const limiter = fixedWindowRateLimit('too many reference requests', 1)
  const request = (cloudflareAddress: string) =>
    limiter(
      new Request('https://praetorium.gg', {
        headers: { 'CF-Connecting-IP': cloudflareAddress, 'X-Forwarded-For': '192.0.2.1' },
      }),
    )

  expect(request('198.51.100.1')).toBeNull()
  expect(request('198.51.100.2')?.status).toBe(429)
})

/** Reaching the limit takes 120 reads, which outlast the default timeout on a loaded machine. */
const RATE_LIMIT_TIMEOUT = 30_000

it(
  'rate limits individual reference reads',
  async () => {
    const read = () =>
      referenceDocumentResponse(
        new Request(`https://praetorium.gg/api/reference/v1/documents/${encodeURIComponent(document.id)}`, {
          headers: { 'X-Forwarded-For': '203.0.113.42' },
        }),
        document.id,
      )

    for (let request = 0; request < 120; request += 1) expect((await read()).status).toBe(200)
    expect((await read()).status).toBe(429)
  },
  RATE_LIMIT_TIMEOUT,
)

it(
  'limits unit lists apart from other reference reads',
  async () => {
    const headers = { 'X-Forwarded-For': '203.0.113.43' }
    for (let request = 0; request < 121; request += 1)
      await referenceDocumentResponse(new Request('https://praetorium.gg/api/reference/v1/documents/any', { headers }), document.id)
    const units = await referenceUnitsResponse(
      new Request('https://praetorium.gg/api/reference/v1/units?battleSize=0', { headers }),
      'faction',
      1,
    )
    expect(units.status).toBe(400)
  },
  RATE_LIMIT_TIMEOUT,
)

it('opens a rules section by the Game Datacards ids of its document and section', async () => {
  const response = await referenceRuleSectionResponse(
    new Request('https://praetorium.gg/api/reference/v1/rules/86d19c98-0257-4c09-b4a4-20f53302a7dd/27d28f39-39a6-4868-9b2a-08e406d46690'),
    '86d19c98-0257-4c09-b4a4-20f53302a7dd',
    '27d28f39-39a6-4868-9b2a-08e406d46690',
  )
  expect((await response.json()).canonicalUrl).toBe('/rules/legends-orks/warhammer-legends')
})

it('opens no section by the id of another document’s section of the same name', async () => {
  const response = await referenceRuleSectionResponse(
    new Request('https://praetorium.gg/api/reference/v1/rules/86d19c98-0257-4c09-b4a4-20f53302a7dd/36963d73-22e2-4e50-b523-e6ae29b9ca22'),
    '86d19c98-0257-4c09-b4a4-20f53302a7dd',
    '36963d73-22e2-4e50-b523-e6ae29b9ca22',
  )
  expect(response.status).toBe(404)
})

/**
 * Version `version`'s OpenAPI schema `name`, with every object it declares closed, so a field an answer carries that the
 * document doesn't name fails as a wrong type does.
 */
function documented(version: ReferenceApiVersion, name: string) {
  const { components } = referenceOpenApi(new Request(`https://praetorium.gg/api/reference/v${version}/openapi.json`), version)
  const schemas = JSON.parse(JSON.stringify(components.schemas).replaceAll('#/components/schemas/', '#/$defs/'), (_, value) =>
    value?.type === 'object' && value.properties && !('additionalProperties' in value) ? { ...value, additionalProperties: false } : value,
  )
  return z.fromJSONSchema({ $defs: schemas, $ref: `#/$defs/${name}` })
}

// A record holding each optional field the reference stores, and fields left to null where VS Data has nothing.
const servedSheet = {
  catalogueId: 'served',
  faction: 'Served',
  attribution: null,
  id: 'captain',
  vsUnitId: 'vs-captain',
  slug: 'captain',
  referenceRoute: { catalogueId: 'served', slug: 'captain' },
  name: 'Captain',
  points: 80,
  keywords: ['INFANTRY', 'CHARACTER'],
  modelKeywords: [{ models: ['Captain'], keywords: ['CHARACTER'] }],
  profiles: [],
  abilities: [
    { id: 'aura', name: 'Aura', source: 'Ability', description: null, kind: 'datasheet', vsDataId: 'vs-aura' },
    { id: 'ward', name: 'Ward', description: null, kind: 'wargear', models: 'CHARACTER', condition: 'against Psychic Attacks' },
  ],
  composition: ['1 Captain'],
  modelCount: '1 model',
  loadout: null,
  wargearOptions: [],
  baseSize: null,
  transport: null,
  transportRule: false,
  costs: [],
  attachments: [{ kind: 'leader', nonMatchedPlay: null, name: 'Squad', entryId: 'squad', route: null }],
  leadsBeside: [{ hosts: ['Squad'], beside: ['Lieutenant'] }],
  leaders: [],
  supporters: [],
  keywordRules: [{ name: 'Lethal Hits', description: 'Critical Hits wound automatically.', vsDataId: 'vs-lethal-hits' }],
  provenance: {
    rules: null,
    fields: Object.fromEntries(
      [
        'identity',
        'points',
        'keywords',
        'profiles',
        'abilities',
        'composition',
        'loadout',
        'wargear',
        'baseSize',
        'transport',
        'costs',
        'relationships',
      ].map((field) => [field, { sources: ['summaries'], strategy: 'single-source' }]),
    ) as CanonicalDatasheet['provenance']['fields'],
  },
} satisfies CanonicalDatasheet

const servedDetachment = {
  catalogueId: 'served',
  faction: 'Served',
  factionSlug: 'served',
  id: 'host',
  slug: 'host',
  name: 'Host',
  points: null,
  dispositions: [],
  rules: [{ name: 'Oath', description: null, vsDataId: 'vs-oath', bsdataId: 'bs-oath' }],
  // Served only: added as the reference is read, by withEnhancementBearers, which detachmentReference.test.ts covers.
  enhancements: [{ name: 'Banner', points: 15, description: null, vsDataId: 'vs-banner', bearer: 'a CHARACTER that is not an EPIC HERO' }],
  upgrades: [{ name: 'Relic', points: 10, description: null, vsDataId: 'vs-relic' }],
  // A Stratagem the rules print that VS Data does not publish yet has no cost.
  stratagems: [{ id: 'host.unpublished', name: 'Unpublished', cp: null, type: null, phases: [], turn: null }],
  keywordRules: [{ name: 'Lethal Hits', description: 'Critical Hits wound automatically.', vsDataId: 'vs-lethal-hits' }],
  attribution: 'Community data',
} satisfies CanonicalDetachment

const servedSection = {
  id: 'battle-rounds',
  slug: 'battle-rounds',
  title: 'Battle Rounds',
  entries: [
    {
      id: 'vs-command-phase',
      code: null,
      anchor: 'command-phase',
      formerAnchors: [],
      title: 'Command Phase',
      clarifications: [{ id: 'vs-command-phase-faq', code: null, anchor: 'command-phase-faq', title: 'Command Phase FAQ' }],
      cost: null,
    },
  ],
}

it.each([1, 2] as const)(
  'answers datasheets, Detachments and rules sections as version %i’s OpenAPI document describes them',
  async (version) => {
    const original = corpus.catalogue
    const ruleDocument = {
      id: 'core-rules',
      slug: 'core-rules',
      title: 'Core Rules',
      sections: [servedSection],
      provenance: { summaries: { revision: 'revision' } },
    }
    Object.assign(corpus, {
      catalogue: { ...original, datasheets: [servedSheet], detachments: [servedDetachment], ruleDocuments: [ruleDocument] },
      summaries: ruleSummaryFinder(null),
    })
    try {
      const at = (path: string) =>
        new Request(`https://praetorium.gg/api/reference/v${version}/${path}`, {
          headers: { 'X-Forwarded-For': '203.0.113.44' },
        })
      const answers = [
        ['DatasheetRecord', await referenceDatasheetResponse(at('factions/served/datasheets/captain'), 'served', 'captain', version)],
        ['DetachmentRecord', await referenceDetachmentResponse(at('factions/served/detachments/host'), 'served', 'host', version)],
        [
          'RuleSectionRecord',
          await referenceRuleSectionResponse(at(`rules/${ruleDocument.slug}/${servedSection.slug}`), ruleDocument.slug, servedSection.slug),
        ],
      ] as const
      const mismatches = await Promise.all(
        answers.map(async ([name, response]) => {
          const checked = documented(version, name).safeParse(await response.json())
          return [response.status, ...(checked.error?.issues.map((issue) => `${name} ${issue.path.join('.')}: ${issue.message}`) ?? [])]
        }),
      )

      expect(mismatches).toEqual([[200], [200], [200]])
    } finally {
      Object.assign(corpus, { catalogue: original })
      Reflect.deleteProperty(corpus, 'summaries')
    }
  },
)
