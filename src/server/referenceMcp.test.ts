import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import { readFileSync, writeFileSync } from 'node:fs'
import { PostHog } from 'posthog-node'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import type { ReferenceCorpus } from './referenceCorpus'
import type { JWTPayload } from 'jose'
import type { McpGrant } from './auth'

const document = {
  id: 'rule:core:move',
  kind: 'rule' as const,
  title: 'Move Units',
  faction: 'Space Marines',
  url: '/rules/core/movement#move',
  sections: [{ id: 'move', title: 'Move Units', text: 'Move across the battlefield.', url: '/rules/core/movement#move' }],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
}
const absoluteDocument = {
  ...document,
  url: 'https://praetorium.gg/rules/core/movement#move',
  sections: [{ ...document.sections[0], url: 'https://praetorium.gg/rules/core/movement#move' }],
}
const catalogue: CanonicalCatalogue = {
  format: 'praetorium.canonical-catalogue.v1',
  compilerVersion: 1,
  revisions: { summaries: 'revision' },
  datasheets: [
    {
      id: 'move',
      catalogueId: 'marines',
      faction: 'Space Marines',
      referenceRoute: { catalogueId: 'space-marines', slug: 'move' },
    } as CanonicalCatalogue['datasheets'][number],
  ],
  detachments: [],
  ruleDocuments: [],
  issues: [],
}
const corpus: ReferenceCorpus = {
  catalogue,
  documents: [document],
  byId: new Map([[document.id, document]]),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

function tokenGrant(claims: JWTPayload): McpGrant | null {
  // The player holds one consent for the app; like the real check, a token naming any other, or none, gets no grant.
  if (claims.consent_id !== 'consent') return null
  return { consentId: 'consent', userId: String(claims.sub), clientId: String(claims.client_id) }
}

const { importCollection, mcpTokenGrant, ownRoster, rateLimit, recordMcpUse, reportFixtureResult } = vi.hoisted(() => ({
  importCollection: vi.fn(),
  reportFixtureResult: vi.fn(async () => {}),
  // The signed-in collector's one saved roster, which is private.
  ownRoster: async (userId: string, id: string) =>
    userId === 'collector' && id === 'collectors-roster'
      ? { name: 'Army', catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2000, prep: null, picks: [{ entryId: 'unit' }] }
      : null,
  mcpTokenGrant: vi.fn(async (claims: JWTPayload, _scope?: string): Promise<McpGrant | null> => tokenGrant(claims)),
  recordMcpUse: vi.fn(async () => {}),
  rateLimit: vi.fn(() => null as Response | null),
}))

vi.mock('./referenceApi', async () => {
  const { referenceRecord } = await import('./referenceService')
  return {
    activeReferenceCorpus: () => corpus,
    referenceDocumentFor: async (id: string) => ({ corpus, document: corpus.byId.get(id) }),
    referenceRecordFor: async (id: string) => ({ corpus, record: referenceRecord(corpus, null, id) }),
    referenceRateLimit: rateLimit,
    referenceUnitsFor: async (_faction: string, { query }: { query?: string }) => ({
      units: {
        faction: { id: 'marines', slug: 'space-marines', name: 'Space Marines', datasheets: 0, detachments: 0 },
        battleSize: null,
        nonMatchedPlay: false,
        query: query ?? null,
        detachment: null,
        detachments: [],
        crucibleUnitLimit: null,
        units: [],
        revisions: {},
      },
    }),
  }
})
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    searchIndexFor: async () => null,
    catalogueFor: async () => null,
    rulesFor: async () => null,
    service: {
      rosterService: { importCollection, rosterAccess: async () => null },
      sealedEventService: { ownRoster },
      reportFixtureResult,
    },
    telemetry: { posthog: { capture: vi.fn() } },
    auth: {
      $context: Promise.resolve({ baseURL: 'https://praetorium.gg/api/auth', internalAdapter: {}, getPlugin: () => undefined }),
      mcpResource: 'https://praetorium.gg/mcp',
      issuer: 'https://praetorium.gg/api/auth',
      mcpTokenGrant,
      recordMcpUse,
    },
  }),
}))

import { handleReferenceMcp, referenceMcpOptions } from './referenceMcp'
import { PRAETORIUM_GUIDE } from './referenceGuide'

beforeEach(() => {
  rateLimit.mockReturnValue(null)
  mcpTokenGrant.mockImplementation(async (claims) => tokenGrant(claims))
  importCollection.mockReset()
  recordMcpUse.mockClear()
})

const mcpRequest = (body: unknown) =>
  new Request('https://praetorium.gg/mcp', {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify(body),
  })

const rpcRequest = (method: string, params?: object) => mcpRequest({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) })

const toolRequest = (name: string, args: object = {}) => rpcRequest('tools/call', { name, arguments: args })

/** What the server sends PostHog in production while it answers `request`, with its answer. */
async function capturedAnswering(request: Request) {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://us.i.posthog.com')
  const capture = vi.spyOn(PostHog.prototype, 'capture').mockImplementation(() => undefined)
  try {
    const response = await handleReferenceMcp(request)
    return { response, toolCall: capture.mock.calls.map(([event]) => event).find(({ event }) => event === '$mcp_tool_call') }
  } finally {
    capture.mockRestore()
    vi.unstubAllEnvs()
  }
}

it('serves the same reference document through MCP', async () => {
  const response = await handleReferenceMcp(toolRequest('get_reference', { id: document.id }))

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ result: { structuredContent: absoluteDocument } })
})

it('supplies an absolute canonical citation in MCP document text', async () => {
  const response = await handleReferenceMcp(toolRequest('get_reference', { id: document.id }))
  const payload = await response.json()

  expect(payload.result.content[0].text).toContain('Canonical URL: https://praetorium.gg/rules/core/movement#move')
})

it('supplies absolute section citations in MCP search results', async () => {
  const response = await handleReferenceMcp(toolRequest('search_reference', { query: 'Move Units' }))
  const payload = await response.json()

  expect(payload.result.structuredContent.results[0].section.url).toBe('https://praetorium.gg/rules/core/movement#move')
})

it('uses the configured public origin for MCP citations', async () => {
  vi.stubEnv('APP_URL', 'https://pr-123.praetorium.gg')
  try {
    const response = await handleReferenceMcp(toolRequest('get_reference', { id: document.id }))
    const payload = await response.json()

    expect(payload.result.structuredContent.url).toBe('https://pr-123.praetorium.gg/rules/core/movement#move')
  } finally {
    vi.unstubAllEnvs()
  }
})

describe('an account tool called without signing in', () => {
  beforeEach(() => vi.stubEnv('APP_URL', 'https://praetorium.gg'))
  afterEach(() => vi.unstubAllEnvs())

  // A transport 401 makes clients such as Claude Code drop the whole server, public tools included.
  it('answers with a tool error rather than a transport challenge', async () => {
    const response = await handleReferenceMcp(toolRequest('get_my_roster', { id: 'roster-1' }))
    expect([response.status, (await response.json()).result.isError]).toEqual([200, true])
  })

  it('carries the sign-in challenge on the tool error', async () => {
    const response = await handleReferenceMcp(toolRequest('list_my_battles'))
    const payload = await response.json()
    expect(payload.result._meta['mcp/www_authenticate'][0]).toContain(
      'resource_metadata="https://praetorium.gg/.well-known/oauth-protected-resource/mcp"',
    )
  })
})

it('declares which tools need an account', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list', {}))
  const tools: { name: string; _meta?: { securitySchemes?: unknown } }[] = (await response.json()).result.tools
  const schemes = Object.fromEntries(tools.map((tool) => [tool.name, tool._meta?.securitySchemes]))
  // The roster tools are public, and read the caller's own private roster once signed in.
  const readsOwn = [{ type: 'noauth' }, { type: 'oauth2', scopes: ['mcp:read'] }]
  expect([
    schemes.get_my_roster,
    schemes.get_reference,
    schemes.check_roster,
    schemes.compare_rosters,
    schemes.simulate_combat,
    schemes.simulate_focus_fire,
  ]).toEqual([[{ type: 'oauth2', scopes: ['mcp:read'] }], [{ type: 'noauth' }], readsOwn, readsOwn, readsOwn, readsOwn])
})

describe('a signed-in call while the signing keys cannot be read', () => {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const signedIn = () => {
    const request = toolRequest('get_my_roster', { id: 'roster-1' })
    request.headers.set('Authorization', `Bearer ${encode({ alg: 'ES256', kid: 'key' })}.${encode({})}.signature`)
    return request
  }
  const unreachable = vi.fn(async () => {
    throw new TypeError('fetch failed')
  })
  beforeEach(() => vi.stubGlobal('fetch', unreachable))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('asks the client to retry', async () => {
    const response = await handleReferenceMcp(signedIn())
    expect([response.status, response.headers.get('retry-after')]).toEqual([503, '5'])
  })

  it('reads the keys from this server rather than its public address', async () => {
    vi.stubEnv('PORT', '8123')
    await handleReferenceMcp(signedIn())
    expect(String((unreachable.mock.calls[0] as unknown[])[0])).toBe('http://127.0.0.1:8123/api/auth/jwks')
  })

  it('reads the keys through the public address under Vite dev, which has no PORT', async () => {
    vi.stubEnv('PORT', undefined)
    await handleReferenceMcp(signedIn())
    expect(String((unreachable.mock.calls[0] as unknown[])[0])).toBe('https://praetorium.gg/api/auth/jwks')
  })
})

it('treats an inherited object name as an unknown tool', async () => {
  const response = await handleReferenceMcp(toolRequest('__proto__'))
  expect(response.status).toBe(200)
})

it('captures only anonymous MCP usage in production without changing the result', async () => {
  const request = toolRequest('search_reference', { query: 'battlefield' })
  request.headers.set('User-Agent', 'claude-user/1.0 (+https://www.anthropic.com)')
  const { response, toolCall } = await capturedAnswering(request)

  expect({ result: await response.json(), event: toolCall }).toMatchObject({
    result: { result: { structuredContent: { results: [{ id: document.id }] } } },
    event: {
      event: '$mcp_tool_call',
      properties: {
        $mcp_tool_name: 'search_reference',
        $mcp_tool_category: 'reference',
        $mcp_client_name: 'claude-user',
      },
      options: { process_person_profile: false },
    },
  })
  expect(toolCall?.properties).not.toHaveProperty('$mcp_parameters')
})

it.each([
  ['an unknown reference id', 'get_reference', { id: 'Move Units' }, 'not_found'],
  ['arguments the schema rejects', 'search_reference', { query: 'x' }, 'validation'],
])('reports %s as a bounded failure type', async (_case, tool, args, type) => {
  const { toolCall } = await capturedAnswering(toolRequest(tool, args))
  expect(toolCall?.properties).toMatchObject({ $mcp_is_error: true, $mcp_error_type: type })
})

// A roster object whose third pick names its unit `unitId`: a call refused for that alone must say where to look.
const misnamedPick = {
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  prep: null,
  picks: [{ entryId: 'unit' }, { entryId: 'unit' }, { unitId: 'unit' }],
}
it.each([
  ['check_roster', { roster: misnamedPick }, 'roster'],
  ['compare_rosters', { attacker: 'collectors-roster', defender: misnamedPick }, 'defender'],
])('names the wrong field inside a roster %s refuses', async (tool, args, side) => {
  const response = await handleReferenceMcp(toolRequest(tool, args))
  const { result } = (await response.json()) as { result: { isError: boolean; content: { text: string }[] } }
  expect(result.isError).toBe(true)
  expect(result.content[0]!.text).toContain(`${side}.picks.2.entryId`)
  expect(result.content[0]!.text).toContain('"unitId"')
})

// A choice takes an option id or '', so a number fits neither and the refusal must not ask for ''.
it('names a wrong choice inside a roster without picking one of its options', async () => {
  const roster = { ...misnamedPick, picks: [{ entryId: 'unit', choices: { group: 42 } }] }
  const response = await handleReferenceMcp(toolRequest('check_roster', { roster }))
  const text = ((await response.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text
  expect(text).toContain('roster.picks.0.choices.group: Invalid input')
  expect(text).not.toContain('expected ""')
})

it('records no tool call for a tool the server does not register', async () => {
  const { toolCall } = await capturedAnswering(toolRequest('__mcpcheckup_probe_nonexistent_tool__'))
  expect(toolCall).toBeUndefined()
})

it('serves search and faction discovery through the shared corpus', async () => {
  const search = await handleReferenceMcp(toolRequest('search_reference', { query: 'battlefield' }))
  const factions = await handleReferenceMcp(toolRequest('list_factions'))

  expect(await search.json()).toMatchObject({ result: { structuredContent: { results: [{ id: document.id }] } } })
  expect(await factions.json()).toMatchObject({
    result: { structuredContent: { factions: [{ name: 'Space Marines' }], revisions: catalogue.revisions } },
  })
})

it('repeats each tool title in its annotations for directory listings', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = ((await response.json()) as { result: { tools: { title: string; annotations: { title?: string } }[] } }).result

  expect(tools.filter((tool) => tool.annotations.title !== tool.title)).toEqual([])
})

it('leaves every tool output open, so a client holding an older listing accepts the optional fields a later version adds', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = ((await response.json()) as { result: { tools: { name: string; outputSchema?: unknown }[] } }).result
  const closedObjects = (schema: unknown, at: string): string[] =>
    schema && typeof schema === 'object'
      ? [
          ...('additionalProperties' in schema && schema.additionalProperties === false ? [at] : []),
          ...Object.entries(schema).flatMap(([key, value]) => closedObjects(value, `${at}/${key}`)),
        ]
      : []

  expect(tools.some((tool) => tool.outputSchema)).toBe(true)
  expect(tools.flatMap((tool) => closedObjects(tool.outputSchema, tool.name))).toEqual([])
})

it('marks every write tool open-world because its results can be visible to other players', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = (
    (await response.json()) as { result: { tools: { name: string; annotations: { readOnlyHint?: boolean; openWorldHint?: boolean } }[] } }
  ).result

  expect(
    tools.filter((tool) => !tool.annotations.readOnlyHint && tool.annotations.openWorldHint !== true).map((tool) => tool.name),
  ).toEqual([])
})

it('advertises product instructions, read-only tools, resources, and prompts', async () => {
  const initialized = await handleReferenceMcp(
    rpcRequest('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1.0.0' },
    }),
  )
  const tools = await handleReferenceMcp(rpcRequest('tools/list'))
  const resources = await handleReferenceMcp(rpcRequest('resources/list'))
  const prompts = await handleReferenceMcp(rpcRequest('prompts/list'))

  expect(await initialized.json()).toMatchObject({ result: { instructions: expect.stringContaining('list_units') } })
  expect(await tools.json()).toMatchObject({
    result: {
      tools: expect.arrayContaining([
        expect.objectContaining({
          name: 'list_units',
          annotations: {
            title: 'List compact faction units for roster planning',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
          },
          outputSchema: expect.any(Object),
        }),
        expect.objectContaining({ name: 'get_reference_record' }),
        expect.objectContaining({ name: 'list_reference' }),
        expect.objectContaining({ name: 'simulate_combat', annotations: expect.objectContaining({ readOnlyHint: true }) }),
      ]),
    },
  })
  expect(await resources.json()).toMatchObject({
    result: { resources: expect.arrayContaining([expect.objectContaining({ uri: 'praetorium://guide' })]) },
  })
  expect(await prompts.json()).toMatchObject({
    result: { prompts: expect.arrayContaining([expect.objectContaining({ name: 'explain_mission_matchup' })]) },
  })
})

it('serves reference discovery and structured records through MCP', async () => {
  const index = await handleReferenceMcp(toolRequest('list_reference'))
  const record = await handleReferenceMcp(toolRequest('get_reference_record', { id: document.id }))
  const guide = await handleReferenceMcp(rpcRequest('resources/read', { uri: 'praetorium://guide' }))

  expect(await index.json()).toMatchObject({
    result: { structuredContent: { corpusRevision: 'snapshot', factions: [{ name: 'Space Marines' }] } },
  })
  expect(await record.json()).toMatchObject({ result: { structuredContent: { document: absoluteDocument, data: absoluteDocument } } })
  expect(await guide.json()).toMatchObject({
    result: {
      contents: [
        { text: expect.stringMatching(/shooting and melee.*\/docs.*standalone combat simulator without an account.*## Agent workflow/s) },
      ],
    },
  })
})

it('returns only the record sections asked for, still citing the record, and refuses an unknown one with the options', async () => {
  const filtered = await handleReferenceMcp(toolRequest('get_reference_record', { id: document.id, sections: ['faction'] }))
  const refused = await handleReferenceMcp(toolRequest('get_reference_record', { id: document.id, sections: ['profiles'] }))

  // The SDK checks structuredContent against the published outputSchema, so this also guards that a filtered answer stays valid.
  const answer = await filtered.json()
  expect(answer.result.structuredContent.data).not.toHaveProperty('sections')
  expect(answer).toMatchObject({
    result: {
      structuredContent: {
        document: { ...absoluteDocument, sections: [] },
        data: { id: document.id, url: absoluteDocument.url, faction: 'Space Marines', attribution: document.attribution },
        filter: { sections: ['id', 'kind', 'title', 'faction', 'url', 'revisions', 'attribution'], omitted: ['sections'], layout: null },
      },
    },
  })
  expect(await refused.json()).toMatchObject({
    result: {
      isError: true,
      content: [{ text: expect.stringContaining('Its sections are: id, kind, title, faction, url, sections, revisions, attribution.') }],
    },
  })
})

it('answers the asked sections a record has and names the ones it lacks with the valid ones', async () => {
  const response = await handleReferenceMcp(toolRequest('get_reference_record', { id: document.id, sections: ['faction', 'wargear'] }))

  expect(await response.json()).toMatchObject({
    result: {
      structuredContent: {
        data: { id: document.id, faction: 'Space Marines' },
        filter: {
          sections: ['id', 'kind', 'title', 'faction', 'url', 'revisions', 'attribution'],
          missing: ['wargear'],
          note: expect.stringContaining('Its sections are: id, kind, title, faction, url, sections, revisions, attribution.'),
        },
      },
    },
  })
})

it('tells every client to load the matching skill before planning a list', async () => {
  const initialized = await handleReferenceMcp(
    rpcRequest('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } }),
  )
  expect(await initialized.json()).toMatchObject({ result: { instructions: expect.stringMatching(/get_skill.*build-a-roster/) } })
})

it('serves a skill through a tool for clients that never read prompts', async () => {
  const response = await handleReferenceMcp(toolRequest('get_skill', { name: 'build-a-roster' }))
  expect(await response.json()).toMatchObject({ result: { content: [{ text: expect.stringContaining('# Build a roster') }] } })
})

it('offers each skill as a prompt', async () => {
  const response = await handleReferenceMcp(rpcRequest('prompts/get', { name: 'compare-units' }))
  expect(await response.json()).toMatchObject({
    result: { messages: [{ content: { text: expect.stringContaining('# Compare units') } }] },
  })
})

it('rejects JSON-RPC batches', async () => {
  const response = await handleReferenceMcp(
    mcpRequest([
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ]),
  )

  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 400,
    body: { error: { code: -32600 } },
  })
})

it('rejects MCP request bodies over the byte limit', async () => {
  const response = await handleReferenceMcp(mcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', padding: 'x'.repeat(64 * 1024) }))

  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status: 413,
    body: { error: { code: -32000 } },
  })
})

const requestSigningKeys = generateKeyPair('ES256')

async function signedRequest(request: Request, scope: string) {
  const { privateKey, publicKey } = await requestSigningKeys
  const key = await exportJWK(publicKey)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ keys: [{ ...key, kid: 'collection-import' }] })),
  )
  const token = await new SignJWT({ scope, azp: 'review-client', client_id: 'review-client', consent_id: 'consent' })
    .setProtectedHeader({ alg: 'ES256', kid: 'collection-import' })
    .setIssuer('https://praetorium.gg/api/auth')
    .setAudience('https://praetorium.gg/mcp')
    .setSubject('collector')
    .setExpirationTime('5m')
    .sign(privateKey)
  request.headers.set('authorization', `Bearer ${token}`)
  return request
}

it('accepts a large collection replacement in one management call', async () => {
  const rows = Array.from({ length: 800 }, (_, i) => ({
    entryId: `70f49209-98f3-4307-9ced-${String(i).padStart(12, '0')}`,
    models: 5,
    built: 3,
    painted: 2,
    wanted: 1,
  }))
  importCollection.mockResolvedValueOnce({ imported: 800 })
  try {
    const response = await handleReferenceMcp(await signedRequest(toolRequest('import_collection', { rows, replace: true }), 'mcp:manage'))
    expect(response.status).toBe(200)
    expect(importCollection).toHaveBeenCalledWith('collector', rows, true)
    // Connected apps shows when the app last called, so a granted call records its use.
    expect(recordMcpUse).toHaveBeenCalledWith({ consentId: 'consent', userId: 'collector', clientId: 'review-client' })
  } finally {
    vi.unstubAllGlobals()
  }
})

// The roster's army data is unavailable here, so a roster that was read answers with that instead.
it.each([
  { scope: 'mcp:read', consent: true, read: true },
  { scope: 'mcp:write', consent: true, read: false },
  { scope: 'mcp:read', consent: false, read: false },
])("reads the caller's own private roster by id only under a read grant: $scope, consent $consent", async ({ scope, consent, read }) => {
  mcpTokenGrant.mockImplementation(async (claims, asked) => (consent || asked !== 'mcp:read' ? tokenGrant(claims) : null))
  try {
    const response = await handleReferenceMcp(await signedRequest(toolRequest('check_roster', { roster: 'collectors-roster' }), scope))
    const text = ((await response.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text
    expect(text.startsWith(read ? 'Praetorium army data is temporarily unavailable.' : 'No roster you can read')).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('challenges an existing read and write grant for management access on top of the scopes it holds', async () => {
  try {
    const rows = [{ entryId: 'marines', models: 1, built: 0, painted: 0, wanted: 0 }]
    const response = await handleReferenceMcp(
      await signedRequest(toolRequest('import_collection', { rows, replace: false }), 'mcp:read mcp:write offline_access'),
    )
    // Approving again replaces the consent's scopes, so a challenge without the held ones would cost the player that access.
    expect({
      status: response.status,
      challenge: response.headers.get('www-authenticate'),
      cors: response.headers.get('access-control-allow-origin'),
      expose: response.headers.get('access-control-expose-headers'),
      cache: response.headers.get('cache-control'),
      body: await response.json(),
    }).toEqual({
      status: 403,
      challenge:
        'Bearer error="insufficient_scope", scope="mcp:read mcp:write offline_access mcp:manage", resource_metadata="https://praetorium.gg/.well-known/oauth-protected-resource/mcp", error_description="access token is missing required scope: mcp:manage"',
      cors: '*',
      expose: 'WWW-Authenticate',
      cache: 'no-store',
      body: { jsonrpc: '2.0', error: { code: -32000, message: 'access token is missing required scope: mcp:manage' }, id: null },
    })
    expect(importCollection).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses a management token when the required grant is gone', async () => {
  mcpTokenGrant.mockResolvedValue(null)
  try {
    const rows = [{ entryId: 'marines', models: 1, built: 0, painted: 0, wanted: 0 }]
    const response = await handleReferenceMcp(await signedRequest(toolRequest('import_collection', { rows, replace: false }), 'mcp:manage'))
    expect(response.status).toBe(401)
    expect(importCollection).not.toHaveBeenCalled()
    expect(recordMcpUse).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('rejects stateful MCP methods', async () => {
  const response = await handleReferenceMcp(new Request('https://praetorium.gg/mcp', { method: 'GET' }))

  expect({
    status: response.status,
    allow: response.headers.get('allow'),
    cors: response.headers.get('access-control-allow-origin'),
  }).toEqual({
    status: 405,
    allow: 'POST',
    cors: '*',
  })
})

it('adds MCP CORS headers to rate-limit responses', async () => {
  rateLimit.mockReturnValueOnce(Response.json({ error: 'too many reference requests' }, { status: 429 }))

  const response = await handleReferenceMcp(new Request('https://praetorium.gg/mcp', { method: 'POST' }))

  expect({ status: response.status, cors: response.headers.get('access-control-allow-origin') }).toEqual({ status: 429, cors: '*' })
})

it('advertises only stateless MCP methods', () => {
  expect(referenceMcpOptions().headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
})

it('keeps browser resource adapters out of MCP discovery metadata', async () => {
  const response = await handleReferenceMcp(rpcRequest('resources/list'))
  const payload = await response.json()
  expect(payload.result.resources.map((resource: Record<string, unknown>) => Object.keys(resource).sort())).toEqual([
    ['description', 'mimeType', 'name', 'title', 'uri'],
    ['description', 'mimeType', 'name', 'title', 'uri'],
  ])
})

it('offers battle invites, organizer actions and collection edits as signed-in tools', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = (await response.json()).result
  expect(
    tools
      .filter((tool: { name: string }) =>
        ['get_battle_invite', 'join_battle', 'report_league_result', 'reveal_event_rosters', 'set_collection_models'].includes(tool.name),
      )
      .map((tool: { name: string; _meta: { securitySchemes: { scopes: string[] }[] } }) => [
        tool.name,
        tool._meta.securitySchemes[0]?.scopes[0],
      ])
      .sort(),
  ).toEqual([
    ['get_battle_invite', 'mcp:read'],
    ['join_battle', 'mcp:manage'],
    ['report_league_result', 'mcp:manage'],
    ['reveal_event_rosters', 'mcp:manage'],
    ['set_collection_models', 'mcp:manage'],
  ])
})

it('publishes no tuple-form items, which ChatGPT refuses for the whole server', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = (await response.json()).result as { tools: { name: string; inputSchema: unknown; outputSchema?: unknown }[] }
  const tuples = (node: unknown, path: string): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node).flatMap(([key, value]) => [
          ...((key === 'items' && Array.isArray(value)) || key === 'prefixItems' || key === 'additionalItems' ? [`${path}.${key}`] : []),
          ...tuples(value, `${path}.${key}`),
        ])
      : []
  expect(tools.flatMap((tool) => [...tuples(tool.inputSchema, tool.name), ...tuples(tool.outputSchema, tool.name)])).toEqual([])
})

// Tools publish a pair as one `items` schema, so only the parse holds a score to two numbers.
it.each([
  { vp: [80], accepted: false },
  { vp: [80, 45], accepted: true },
  { vp: [80, 45, 10], accepted: false },
])('accepts a league result only for a score of two numbers: $vp', async ({ vp, accepted }) => {
  try {
    const call = { token: 'league', fixture: 'round-1', vp, missionPackId: null }
    const response = await handleReferenceMcp(await signedRequest(toolRequest('report_league_result', call), 'mcp:manage'))
    const { result } = (await response.json()) as { result: Record<string, unknown> }
    expect(result).toMatchObject(
      accepted ? { structuredContent: { ok: true } } : { isError: true, content: [{ text: expect.stringContaining('vp') }] },
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps every published tool and argument', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = ((await response.json()) as { result: { tools: { name: string; inputSchema: { properties?: object } }[] } }).result
  const served = new Map(tools.map((tool) => [tool.name, Object.keys(tool.inputSchema.properties ?? {})]))
  if (process.env.WRITE_MCP_SURFACE)
    writeFileSync(
      'src/server/mcpSurface.json',
      `${JSON.stringify(Object.fromEntries([...served].toSorted(([left], [right]) => left.localeCompare(right))), null, 2)}\n`,
    )
  const published = JSON.parse(readFileSync('src/server/mcpSurface.json', 'utf8')) as Record<string, string[]>

  expect(
    Object.entries(published).flatMap(([name, args]) =>
      served.has(name) ? args.filter((arg) => !served.get(name)!.includes(arg)).map((arg) => `${name}.${arg}`) : [name],
    ),
  ).toEqual([])
})

it('describes an argument both sides take once, keeping every field of the second side', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  type Schema = { description?: string; properties: Record<string, Schema> }
  const { tools } = ((await response.json()) as { result: { tools: { name: string; inputSchema: Schema }[] } }).result
  const { attacker, defender } = tools.find((tool) => tool.name === 'simulate_combat')!.inputSchema.properties

  expect(attacker!.properties.roster!.description).toBeTruthy()
  expect(defender!.properties.roster).toEqual({ ...attacker!.properties.roster, description: undefined })
  expect(Object.keys(defender!.properties)).toEqual(Object.keys(attacker!.properties))
})

it.each([
  [{}, []],
  [{ query: 'Intercessor' }, null],
  [{ query: 'Intercessor', listDetachments: true }, []],
])('lists detachments unless a query looks up a unit: %j', async (input, detachments) => {
  const response = await handleReferenceMcp(toolRequest('list_units', { faction: 'Space Marines', ...input }))
  expect(await response.json()).toMatchObject({ result: { structuredContent: { detachments } } })
})

// Roster grades were removed, so an assistant reading the tools or the guide must not be told it can grade a list.
it('offers no roster grading in any tool description or the guide', async () => {
  const response = await handleReferenceMcp(rpcRequest('tools/list'))
  const { tools } = ((await response.json()) as { result: { tools: { name: string; description?: string }[] } }).result
  const grading = /\bgrad(e|es|ed|ing)\b/i
  expect(tools.filter((tool) => grading.test(tool.description ?? '')).map((tool) => tool.name)).toEqual([])
  expect(JSON.stringify(PRAETORIUM_GUIDE)).not.toMatch(grading)
})
