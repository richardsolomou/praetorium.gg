import { expect, it } from 'vitest'
import { CANONICAL_SOURCE_NAMES } from '../contracts/catalogue'
import { referenceOpenApi } from './referenceOpenApi'

it('publishes concrete OpenAPI response contracts', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1)

  expect(openApi).toMatchObject({
    paths: {
      '/api/reference/v1/search': {
        get: {
          responses: {
            '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ReferenceSearchResponse' } } } },
            '400': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
            '429': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
            '503': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          },
        },
      },
    },
    components: {
      schemas: {
        ProductGuide: { required: ['product', 'capabilities', 'boundaries', 'dataModel', 'agentWorkflow'] },
        ReferenceIndex: { required: ['corpusRevision', 'revisions', 'kinds', 'factions', 'missionPacks', 'ruleDocuments'] },
        ReferenceSearchResponse: { required: ['query', 'results', 'revisions', 'nextCursor'] },
        UnitIndex: {
          required: ['faction', 'battleSize', 'nonMatchedPlay', 'query', 'detachment', 'crucibleUnitLimit', 'units', 'revisions'],
        },
        ReferenceRecord: { required: ['document', 'data'] },
        DatasheetRecord: {
          properties: { data: { $ref: '#/components/schemas/Datasheet' } },
          required: ['kind', 'canonicalUrl', 'revisions', 'attribution', 'data'],
        },
        RuleSectionData: { required: ['document', 'section'] },
        Error: { required: ['error'] },
      },
    },
  })
})

it('documents the Markdown format parameter on every read', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1)

  expect(
    Object.values(openApi.paths).every(({ get }) => get.parameters.some((parameter) => 'name' in parameter && parameter.name === 'format')),
  ).toBe(true)
})

it('documents the official source, citations and provisional marker of every rule summary', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1) as {
    components: { schemas: Record<string, { properties?: Record<string, unknown> }> }
  }
  expect(Object.keys(openApi.components.schemas.RuleSummary?.properties ?? {})).toEqual(
    expect.arrayContaining(['text', 'source', 'citations', 'provisional']),
  )
})

/** Where a JSON Schema forbids properties it doesn't name, which a later minor version's optional field would break. */
const closedObjects = (schema: unknown, at: string): string[] =>
  schema && typeof schema === 'object'
    ? [
        ...('additionalProperties' in schema && schema.additionalProperties === false ? [at] : []),
        ...Object.entries(schema).flatMap(([key, value]) => closedObjects(value, `${at}/${key}`)),
      ]
    : []

it.each([1, 2] as const)(
  'leaves every response object of version %i open, so an older client accepts the optional fields a later minor version adds',
  (version) => {
    const openApi = referenceOpenApi(new Request(`https://praetorium.gg/api/reference/v${version}/openapi.json`), version)

    expect(closedObjects(openApi.components.schemas, '#/components/schemas')).toEqual([])
  },
)

it('publishes no pointers to upstream rules text', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1)

  expect(openApi.info.version).toBe('1.10.0')
  expect(JSON.stringify(openApi.components)).not.toContain('TextSources')
  expect(JSON.stringify(openApi.components)).not.toContain('textSources')
})

it('accepts every source a datasheet field can cite in its provenance, VS Data summaries included', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1) as {
    components: { schemas: Record<string, { properties?: Record<string, { items?: { enum?: string[] } }> }> }
  }
  // A hand-copied list once lacked `summaries`, so 1.2.0 rejected every datasheet whose base size or loadout VS Data gave.
  expect(openApi.components.schemas.CanonicalFieldResolution?.properties?.sources?.items?.enum).toEqual(
    expect.arrayContaining([...CANONICAL_SOURCE_NAMES, 'summaries']),
  )
})

it('deprecates the upstream provenance sources while version 1 still publishes them', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v1/openapi.json'), 1)
  const deprecated = { deprecated: true }

  // Dropping a required field needs a new API path, so 1.x marks them and keeps them required until /api/reference/v2.
  expect(openApi.components.schemas).toMatchObject({
    DatasheetProvenance: {
      required: expect.arrayContaining(['definitions', 'datacards']),
      properties: { definitions: deprecated, datacards: deprecated },
    },
    Detachment: {
      properties: {
        provenance: {
          required: expect.arrayContaining(['definitions', 'datacards']),
          properties: { definitions: deprecated, datacards: deprecated },
        },
      },
    },
  })
})

it('publishes version 2 under its own path, without the upstream provenance sources', () => {
  const openApi = referenceOpenApi(new Request('https://praetorium.gg/api/reference/v2/openapi.json'), 2) as {
    info: { version: string }
    paths: Record<string, unknown>
    components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> }
  }
  const { DatasheetProvenance, Detachment } = openApi.components.schemas

  expect({
    version: openApi.info.version,
    paths: Object.keys(openApi.paths).every((path) => path.startsWith('/api/reference/v2/')),
    datasheet: { required: DatasheetProvenance?.required, properties: Object.keys(DatasheetProvenance?.properties ?? {}) },
    detachment: { provenance: 'provenance' in (Detachment?.properties ?? {}) || Detachment?.required?.includes('provenance') },
  }).toEqual({
    version: '2.2.0',
    paths: true,
    datasheet: { required: ['rules', 'fields'], properties: ['rules', 'fields'] },
    detachment: { provenance: false },
  })
})
