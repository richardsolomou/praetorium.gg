import { CANONICAL_RESOLUTION_STRATEGIES, CANONICAL_SOURCE_NAMES } from '../contracts/catalogue'
import { REFERENCE_KINDS, type ReferenceApiVersion, type ReferenceKind } from '../contracts/reference'
import { z } from 'zod'
import { REFERENCE_FILTER_MAX_LENGTH, REFERENCE_QUERY_MAX_LENGTH, REFERENCE_RESULT_MAX } from './referenceSearch'
import {
  documentSummarySchema,
  factionSummarySchema,
  referenceDocumentSchema,
  referenceIndexSchema,
  referenceSearchResponseSchema,
  referenceSearchResultSchema,
  referenceSectionSchema,
  ruleSummarySchema,
  unitIndexDetachmentSchema,
  unitSummarySchema,
} from './referenceSchemas'

/** Version 1's history, which version 2 starts from. */
const VERSION_1 =
  'Read-only search and retrieval for the verified Warhammer 40,000 community reference used by Praetorium. Version 1.1.0 adds each rule summary’s optional source, citations and provisional marker, and grouped for a summary of several rules. Version 1.2.0 adds the optional record each summary, and each rule grouped in one, is in VS Data. Version 1.3.0 leaves every answer object open: a minor version only adds optional fields, so ignore properties you don’t know. It also deprecates textSources, which a later version removes, and names the datasheet and unit index fields answers already carried. Version 1.4.0 removes textSources: a rule with no VS Data summary carries no pointer in its place. Version 1.5.0 states a datasheet’s transport from VS Data and adds its optional transportRule, whether its card prints a transport rule. Version 1.6.0 deprecates provenance.definitions and provenance.datacards on datasheets and detachments, the upstream catalogue and datacard revisions a record was compiled from: version 1 keeps publishing them with the same values, and /api/reference/v2 drops them once the reference reads VS Data alone. Version 1.7.0 adds each keyword rule’s optional vsDataId, the VS Data army or Detachment rule record of its name.'

/** What 1.9.0 and 2.1.0 each name: the fields answers already carried that the document left out, and what may be null. */
const namesServedFields = (version: string) =>
  `Version ${version} names the fields answers already carried: an Enhancement’s bearer, the vsDataId of a Detachment’s rules, Enhancements and Upgrades, a rule’s bsdataId, a datasheet’s modelKeywords and leadsBeside, and a granted ability’s models and condition. It states that a rule’s ruleSummary is null where VS Data has no summary, and a Stratagem’s cp null where VS Data does not publish it yet, and deprecates a datasheet’s wargearGroups, which no answer carries.`

/** What 1.10.0 and 2.2.0 each add. */
const enhancementSummaries = (version: string) =>
  `Version ${version} adds the optional ruleSummary of each Enhancement a unit index lists for a detachment it compares, as the detachment's own record gives it.`

const DESCRIPTIONS: Record<ReferenceApiVersion, string> = {
  1: `${VERSION_1} Version 1.8.0 follows the reference’s compile from VS Data: a datasheet’s provenance.datacards is null, as no datacard is joined by name any more, and revisions name VS Data where a record reads it, never the upstream catalogue or datacards. A detachment’s provenance lists only the definitions and datacards it publishes. /api/reference/v2 drops provenance.definitions and provenance.datacards. ${namesServedFields('1.9.0')} ${enhancementSummaries('1.10.0')}`,
  2:
    'Read-only search and retrieval for the verified Warhammer 40,000 community reference used by Praetorium. Version 2.0.0 answers as version 1.8.0 under /api/reference/v1 does, without a datasheet’s and a detachment’s provenance.definitions and provenance.datacards, the upstream catalogue and datacard revisions the reference no longer compiles from. A minor version only adds optional fields, so ignore properties you don’t know.' +
    ` ${namesServedFields('2.1.0')} ${enhancementSummaries('2.2.0')}`,
}

export function referenceOpenApi(request: Request, version: ReferenceApiVersion) {
  const origin = new URL(request.url).origin
  const base = `/api/reference/v${version}`
  return {
    openapi: '3.1.0',
    info: { title: 'Praetorium game reference API', version: version === 1 ? '1.10.0' : '2.2.0', description: DESCRIPTIONS[version] },
    servers: [{ url: origin }],
    paths: withFormat(base, {
      '/about': {
        get: {
          operationId: 'getPraetoriumGuide',
          summary: 'Describe Praetorium and the agent workflow',
          responses: responseSchemas('Praetorium guide', schemaRef('ProductGuide')),
        },
      },
      '/': {
        get: {
          operationId: 'getReferenceIndex',
          summary: 'List reference kinds, factions, mission packs, rule documents, and revisions',
          responses: responseSchemas('Reference index', schemaRef('ReferenceIndex')),
        },
      },
      '/search': {
        get: {
          operationId: 'searchReference',
          summary: 'Search missions, rules, detachments, and datasheets',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: REFERENCE_QUERY_MAX_LENGTH } },
            {
              name: 'kind',
              in: 'query',
              schema: { type: 'string', description: `Comma-separated ${REFERENCE_KINDS.join(', ')} filters.` },
            },
            { name: 'faction', in: 'query', schema: { type: 'string', maxLength: REFERENCE_FILTER_MAX_LENGTH } },
            { name: 'pack', in: 'query', schema: { type: 'string', maxLength: REFERENCE_FILTER_MAX_LENGTH } },
            { name: 'document', in: 'query', schema: { type: 'string', maxLength: REFERENCE_FILTER_MAX_LENGTH } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: REFERENCE_RESULT_MAX, default: 10 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: responseSchemas('Search results', schemaRef('ReferenceSearchResponse')),
        },
      },
      '/factions': {
        get: {
          operationId: 'listFactions',
          summary: 'List factions in the reference',
          responses: responseSchemas('Faction index', schemaRef('FactionIndex')),
        },
      },
      '/factions/{catalogueId}/units': {
        get: {
          operationId: 'listFactionUnits',
          summary: 'List compact roster-planning unit summaries in one bounded read',
          parameters: [
            ...pathParameters('catalogueId'),
            { name: 'battleSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10_000 } },
            { name: 'detachment', in: 'query', schema: { type: 'string', maxLength: REFERENCE_FILTER_MAX_LENGTH } },
            {
              name: 'nonMatchedPlay',
              in: 'query',
              description: 'Also list Legends and Crucible datasheets.',
              schema: { type: 'boolean', default: false },
            },
            {
              name: 'query',
              in: 'query',
              description: 'List only units whose name or keywords contain this text.',
              schema: { type: 'string', maxLength: REFERENCE_FILTER_MAX_LENGTH },
            },
          ],
          responses: responseSchemas('Faction units', schemaRef('UnitIndex')),
        },
      },
      '/datasheets/{catalogueId}/{slug}': {
        get: {
          operationId: 'getDatasheet',
          summary: 'Get one datasheet',
          parameters: pathParameters('catalogueId', 'slug'),
          responses: responseSchemas('Datasheet', schemaRef('DatasheetRecord')),
        },
      },
      '/detachments/{catalogueId}/{slug}': {
        get: {
          operationId: 'getDetachment',
          summary: 'Get one detachment',
          parameters: pathParameters('catalogueId', 'slug'),
          responses: responseSchemas('Detachment', schemaRef('DetachmentRecord')),
        },
      },
      '/rules/{documentId}/{sectionId}': {
        get: {
          operationId: 'getRuleSection',
          summary: 'Get one rules section',
          parameters: pathParameters('documentId', 'sectionId'),
          responses: responseSchemas('Rules section', schemaRef('RuleSectionRecord')),
        },
      },
      '/documents/{id}': {
        get: {
          operationId: 'getReferenceDocument',
          summary: 'Get one search result document',
          parameters: pathParameters('id'),
          responses: responseSchemas('Reference document', schemaRef('ReferenceDocument')),
        },
      },
      '/records/{id}': {
        get: {
          operationId: 'getReferenceRecord',
          summary: 'Get the structured record behind a reference document',
          parameters: pathParameters('id'),
          responses: responseSchemas('Structured reference record', schemaRef('ReferenceRecord')),
        },
      },
    }),
    components: {
      schemas: {
        Error: objectSchema({ error: { type: 'string' } }, ['error']),
        Revisions: { type: 'object', additionalProperties: { type: 'string' } },
        Attribution: { type: 'array', items: { type: 'string' } },
        ProductGuide: objectSchema(
          {
            product: { type: 'string' },
            capabilities: stringArray(),
            boundaries: stringArray(),
            dataModel: stringArray(),
            agentWorkflow: stringArray(),
          },
          ['product', 'capabilities', 'boundaries', 'dataModel', 'agentWorkflow'],
        ),
        ReferenceDocumentSummary: jsonSchema(documentSummarySchema),
        FactionSummary: jsonSchema(factionSummarySchema),
        ReferenceIndex: jsonSchema(referenceIndexSchema),
        RuleSummary: jsonSchema(ruleSummarySchema),
        ReferenceSection: jsonSchema(referenceSectionSchema),
        ReferenceDocument: jsonSchema(referenceDocumentSchema),
        ReferenceSearchResult: jsonSchema(referenceSearchResultSchema),
        ReferenceSearchResponse: jsonSchema(referenceSearchResponseSchema),
        FactionIndex: objectSchema(
          {
            factions: { type: 'array', items: schemaRef('FactionSummary') },
            revisions: schemaRef('Revisions'),
          },
          ['factions', 'revisions'],
        ),
        UnitSummary: jsonSchema(unitSummarySchema),
        UnitIndex: objectSchema(
          {
            faction: schemaRef('FactionSummary'),
            battleSize: nullable({ type: 'integer', minimum: 1 }),
            nonMatchedPlay: { type: 'boolean' },
            query: nullable({ type: 'string' }),
            detachment: nullable(schemaRef('Detachment')),
            detachments: nullable({ type: 'array', items: jsonSchema(unitIndexDetachmentSchema) }),
            crucibleUnitLimit: nullable({
              type: 'integer',
              minimum: 0,
              description:
                'How many Crucible units a list holds in all, across every Crucible datasheet; null when no Crucible datasheet is listed.',
            }),
            units: { type: 'array', items: schemaRef('UnitSummary') },
            revisions: schemaRef('Revisions'),
          },
          ['faction', 'battleSize', 'nonMatchedPlay', 'query', 'detachment', 'crucibleUnitLimit', 'units', 'revisions'],
        ),
        ReferenceRecord: objectSchema(
          {
            document: schemaRef('ReferenceDocument'),
            data: { type: 'object', additionalProperties: true },
          },
          ['document', 'data'],
        ),
        CanonicalFieldResolution: objectSchema(
          {
            sources: { type: 'array', items: { type: 'string', enum: CANONICAL_SOURCE_NAMES } },
            strategy: { type: 'string', enum: CANONICAL_RESOLUTION_STRATEGIES },
          },
          ['sources', 'strategy'],
        ),
        DatasheetProfile: objectSchema(
          {
            id: { type: 'string' },
            name: { type: 'string' },
            type: { type: 'string' },
            kind: { type: 'string', enum: ['unit', 'ranged-weapon', 'melee-weapon', 'transport', 'rule', 'other'] },
            count: { type: 'integer' },
            equipmentName: { type: 'string' },
            values: {
              type: 'array',
              items: objectSchema(
                {
                  name: { type: 'string' },
                  value: { type: 'string' },
                  baseValue: { type: 'string' },
                  modifiers: { type: 'array', items: { type: 'string' } },
                  kind: { type: 'string' },
                },
                ['name', 'value', 'kind'],
              ),
            },
          },
          ['id', 'name', 'type', 'kind', 'values'],
        ),
        Datasheet: objectSchema(
          {
            id: { type: 'string' },
            vsUnitId: { type: 'string', description: 'The VS Data unit the datasheet is, where known.' },
            slug: { type: 'string' },
            referenceRoute: nullable(objectSchema({ catalogueId: { type: 'string' }, slug: { type: 'string' } }, ['catalogueId', 'slug'])),
            name: { type: 'string' },
            points: nullable({ type: 'number' }),
            keywords: stringArray(),
            modelKeywords: {
              type: 'array',
              description: 'Keywords only some models have, such as a command squad’s CHARACTER officer; keywords also lists them.',
              items: objectSchema({ models: stringArray(), keywords: stringArray() }, ['models', 'keywords']),
            },
            profiles: { type: 'array', items: schemaRef('DatasheetProfile') },
            abilities: {
              type: 'array',
              items: objectSchema(
                {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  source: { type: 'string' },
                  description: nullable({ type: 'string' }),
                  kind: { type: 'string', enum: ['core', 'faction', 'datasheet', 'rule', 'upgrade', 'wargear'] },
                  vsDataId: { type: 'string', description: 'The VS Data ability whose summary this ability reads.' },
                  models: { type: 'string', description: 'The keyword a granted ability is limited to, when only some models have it.' },
                  condition: { type: 'string', description: 'When a granted ability holds, such as "against Psychic Attacks".' },
                  ...ruleWords,
                },
                ['id', 'name', 'description', 'kind'],
              ),
            },
            composition: stringArray(),
            loadout: nullable({ type: 'string' }),
            wargearOptions: {
              ...stringArray(),
              description:
                'Each wargear option with its limits, in Praetorium’s words from VS Data where it records the unit’s options; empty where no source states one in words it can publish. A limit several options share is said once, after the options, as a line starting “Shared limit” (numbered where there are several), and each option in it says which it counts towards.',
            },
            wargearGroups: {
              type: 'array',
              items: objectSchema({ instruction: { type: 'string' }, options: stringArray() }, ['instruction', 'options']),
              deprecated: true,
              description: 'Deprecated in 1.9.0: no answer carries it, as wargearOptions holds a datasheet’s wargear.',
            },
            baseSize: nullable({ type: 'string' }),
            transport: {
              ...nullable({ type: 'string' }),
              description: 'What the transport carries, in Praetorium’s words from VS Data; null where VS Data records no capacity.',
            },
            transportRule: { type: 'boolean', description: 'Whether the datasheet prints a transport rule.' },
            modelCount: { type: 'string', description: 'How many models the composition prints, such as "1 model".' },
            costs: {
              type: 'array',
              items: objectSchema(
                {
                  models: { type: 'string' },
                  cost: { type: 'string' },
                  keyword: nullable({ type: 'string' }),
                  faction: nullable({ type: 'string' }),
                  detachment: nullable({ type: 'string' }),
                  allied: { type: 'string' },
                  mix: { type: 'string' },
                  copies: { type: 'string' },
                },
                ['models', 'cost', 'keyword', 'faction', 'detachment'],
              ),
            },
            attachments: { type: 'array', items: schemaRef('DatasheetRelationship') },
            leadsBeside: {
              type: 'array',
              description:
                'Bodyguards it leads even with one other Leader attached, by the names attachments gives them; beside names what that other Leader must be, where the rule limits it.',
              items: objectSchema({ hosts: stringArray(), beside: stringArray() }, ['hosts']),
            },
            leaders: { type: 'array', items: schemaRef('DatasheetRelationship') },
            supporters: { type: 'array', items: schemaRef('DatasheetRelationship') },
            keywordRules: { type: 'array', items: schemaRef('KeywordRule') },
            catalogueId: { type: 'string' },
            faction: { type: 'string' },
            attribution: nullable({ type: 'string' }),
            provenance: schemaRef('DatasheetProvenance'),
          },
          [
            'id',
            'slug',
            'referenceRoute',
            'name',
            'points',
            'keywords',
            'profiles',
            'abilities',
            'composition',
            'loadout',
            'wargearOptions',
            'baseSize',
            'transport',
            'costs',
            'attachments',
            'leaders',
            'supporters',
            'keywordRules',
            'catalogueId',
            'faction',
            'attribution',
            'provenance',
          ],
        ),
        DatasheetRelationship: objectSchema(
          {
            kind: { type: 'string', enum: ['leader', 'support'] },
            nonMatchedPlay: nullable({ type: 'string', enum: ['legends', 'crucible'] }),
            name: { type: 'string' },
            entryId: nullable({ type: 'string' }),
            route: nullable(objectSchema({ catalogueId: { type: 'string' }, slug: { type: 'string' } }, ['catalogueId', 'slug'])),
          },
          ['name', 'entryId', 'route'],
        ),
        KeywordRule: objectSchema(
          {
            name: { type: 'string' },
            description: { type: 'string' },
            vsDataId: {
              type: 'string',
              description: 'The VS Data army or Detachment rule record of this name, whose summary explains it.',
            },
            ...ruleWords,
          },
          ['name', 'description'],
        ),
        DatasheetProvenance: objectSchema(
          {
            ...version1(version, {
              definitions: deprecatedSource(
                objectSchema({ revision: { type: 'string' }, entryId: { type: 'string' } }, ['revision', 'entryId']),
              ),
              datacards: deprecatedSource(
                nullable(
                  objectSchema(
                    { revision: { type: 'string' }, resolution: { type: 'string', enum: ['external-reference', 'normalized-name'] } },
                    ['revision', 'resolution'],
                  ),
                ),
              ),
            }),
            rules: nullable(
              objectSchema(
                {
                  revision: { type: 'string' },
                  unitId: { type: 'string' },
                  resolution: { type: 'string', const: 'external-reference' },
                },
                ['revision', 'unitId', 'resolution'],
              ),
            ),
            fields: {
              type: 'object',
              additionalProperties: schemaRef('CanonicalFieldResolution'),
            },
          },
          [...(version === 1 ? ['definitions', 'datacards'] : []), 'rules', 'fields'],
        ),
        Detachment: objectSchema(
          {
            catalogueId: { type: 'string' },
            faction: { type: 'string' },
            factionSlug: { type: 'string' },
            id: { type: 'string' },
            slug: { type: 'string' },
            name: { type: 'string' },
            points: nullable({ type: 'number' }),
            dispositions: stringArray(),
            rules: { type: 'array', items: schemaRef('NamedRule') },
            enhancements: { type: 'array', items: schemaRef('PointedRule') },
            upgrades: { type: 'array', items: schemaRef('PointedRule') },
            stratagems: { type: 'array', items: schemaRef('Stratagem') },
            keywordRules: { type: 'array', items: schemaRef('KeywordRule') },
            attribution: { type: 'string' },
            ...version1(version, {
              provenance: objectSchema(
                {
                  definitions: deprecatedSource(
                    objectSchema({ revision: { type: 'string' }, detachmentId: { type: 'string' } }, ['revision', 'detachmentId']),
                  ),
                  datacards: deprecatedSource(objectSchema({ revision: { type: 'string' } }, ['revision'])),
                },
                ['definitions', 'datacards'],
              ),
            }),
          },
          [
            'catalogueId',
            'faction',
            'factionSlug',
            'id',
            'slug',
            'name',
            'points',
            'dispositions',
            'rules',
            'enhancements',
            'upgrades',
            'stratagems',
            'keywordRules',
            'attribution',
            ...(version === 1 ? ['provenance'] : []),
          ],
        ),
        NamedRule: objectSchema(
          {
            name: { type: 'string' },
            description: nullable({ type: 'string' }),
            vsDataId: RECORD_ID,
            bsdataId: {
              type: 'string',
              description: 'For a rule only the upstream catalogue prints, its id there, by which VS Data’s alias names its record.',
            },
            ...ruleWords,
          },
          ['name', 'description'],
        ),
        PointedRule: objectSchema(
          {
            name: { type: 'string' },
            points: nullable({ type: 'number' }),
            description: nullable({ type: 'string' }),
            vsDataId: RECORD_ID,
            bearer: {
              type: 'string',
              description:
                'For an Enhancement, who may take it beyond the keywords its summary’s Bearer line names, such as a CHARACTER that is not an EPIC HERO.',
            },
            ...ruleWords,
          },
          ['name', 'points', 'description'],
        ),
        Stratagem: objectSchema(
          {
            id: { type: 'string' },
            name: { type: 'string' },
            cp: {
              ...nullable({ type: 'integer' }),
              description: 'Null for a Stratagem its rules print that VS Data does not publish yet.',
            },
            type: nullable({ type: 'string' }),
            phases: stringArray(),
            turn: nullable({ type: 'string' }),
            ...ruleWords,
          },
          ['id', 'name', 'cp', 'type', 'phases', 'turn'],
        ),
        RuleSectionData: objectSchema(
          {
            document: objectSchema({ id: { type: 'string' }, slug: { type: 'string' }, title: { type: 'string' } }, [
              'id',
              'slug',
              'title',
            ]),
            section: objectSchema(
              {
                id: { type: 'string' },
                slug: { type: 'string' },
                title: { type: 'string' },
                entries: {
                  type: 'array',
                  items: objectSchema(
                    {
                      id: { type: 'string' },
                      code: nullable({ type: 'string' }),
                      anchor: { type: 'string' },
                      formerAnchors: stringArray(),
                      title: { type: 'string' },
                      clarifications: {
                        type: 'array',
                        items: objectSchema(
                          {
                            id: { type: 'string' },
                            code: nullable({ type: 'string' }),
                            anchor: { type: 'string' },
                            title: { type: 'string' },
                            ...ruleWords,
                          },
                          ['id', 'code', 'anchor', 'title'],
                        ),
                      },
                      cost: nullable({ type: 'number' }),
                      ...ruleWords,
                    },
                    ['id', 'code', 'anchor', 'formerAnchors', 'title', 'clarifications', 'cost'],
                  ),
                },
              },
              ['id', 'slug', 'title', 'entries'],
            ),
          },
          ['document', 'section'],
        ),
        DatasheetRecord: recordSchema('datasheet', schemaRef('Datasheet')),
        DetachmentRecord: recordSchema('detachment', schemaRef('Detachment')),
        RuleSectionRecord: recordSchema('rule', schemaRef('RuleSectionData')),
      },
    },
  }
}

const responseSchemas = (description: string, schema: object) => ({
  '200': {
    description,
    content: {
      'application/json': { schema },
      'text/markdown': { schema: { type: 'string' } },
    },
  },
  '400': problemResponse('Invalid request'),
  '404': problemResponse('Not found'),
  '429': problemResponse('Rate limit exceeded'),
  '503': problemResponse('Reference data is unavailable'),
})

const problemResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: schemaRef('Error') } },
})

const jsonSchema = (schema: z.ZodType) => {
  const { $schema: _, ...component } = z.toJSONSchema(schema, { io: 'output' })
  return component
}

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] })
const stringArray = () => ({ type: 'array', items: { type: 'string' } })

/** What a rule an endpoint returns carries in place of its words: VS Data's summary, or null where it has none. */
const ruleWords = { ruleSummary: nullable(schemaRef('RuleSummary')) }

/** The VS Data record a detachment's rule is, whose summary its ruleSummary is. */
const RECORD_ID = { type: 'string', description: 'The VS Data record of the rule, whose summary ruleSummary is.' }

/** An answer object, open to properties it doesn't name, as every reference schema is (see `referenceSchemas.ts`). */
const objectSchema = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  properties,
  required,
})

const recordSchema = (kind: ReferenceKind, data: object) =>
  objectSchema(
    {
      kind: { type: 'string', const: kind },
      canonicalUrl: { type: 'string' },
      revisions: schemaRef('Revisions'),
      attribution: schemaRef('Attribution'),
      data,
    },
    ['kind', 'canonicalUrl', 'revisions', 'attribution', 'data'],
  )

/**
 * A provenance source the reference no longer compiles from. It stays required in version 1, because dropping a required
 * field needs a new API path, so only /api/reference/v2 leaves it out.
 */
const deprecatedSource = (schema: object) => ({
  ...schema,
  deprecated: true,
  description: 'Deprecated in 1.6.0: an upstream source revision that /api/reference/v2 drops.',
})

/** Properties only version 1 publishes. */
const version1 = (version: ReferenceApiVersion, properties: Record<string, unknown>) => (version === 1 ? properties : {})

/** Every read answers Markdown for `format=markdown` as it does for `Accept: text/markdown`. */
const FORMAT_PARAMETER = { name: 'format', in: 'query', schema: { type: 'string', enum: ['markdown'] } }

/** Each path under the version's base, with the Markdown parameter. */
const withFormat = <Operation extends { parameters?: object[] }>(base: string, paths: Record<string, { get: Operation }>) =>
  Object.fromEntries(
    Object.entries(paths).map(([path, { get }]) => [
      `${base}${path}`,
      { get: { ...get, parameters: [...(get.parameters ?? []), FORMAT_PARAMETER] } },
    ]),
  )

const pathParameters = (...names: string[]) => names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } }))
